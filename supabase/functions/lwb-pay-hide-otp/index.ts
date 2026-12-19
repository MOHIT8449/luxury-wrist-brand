/**
 * Luxury Wrist Brand — WhatsApp OTP for the secret "Payment hide" switch (Mohit, 7 Dec 2026).
 *
 * pay-hide.html calls this with the Admin's login session and the code word. It sends a 6-digit
 * code on WhatsApp to the OWNER's Login Mobile (public.lwb_pay_hide.owner_id = main Admin), never
 * to the caller's, so another Admin who knows the code word still cannot change the switch alone.
 * The code is kept only as a hash in public.lwb_pay_hide; lwb_pay_hide_set() checks it.
 *
 * Function name: lwb-pay-hide-otp   (Verify JWT ON)
 * Same Meta secrets + template as login-whatsapp-otp:
 *   WA_ACCESS_TOKEN, WA_PHONE_NUMBER_ID, optional WA_GRAPH_VERSION, WA_OTP_TEMPLATE_NAME, WA_OTP_TEMPLATE_LANG
 * Needs lwb_pay_hide_setup.sql.
 */
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const allowedOrigins = ["https://luxurywristbrand.com", "https://www.luxurywristbrand.com", "https://luxury-wrist-brand.pages.dev"];
const corsFor = (origin, asked) => ({
  "Access-Control-Allow-Origin":
    allowedOrigins.includes(origin) || /^https:\/\/[a-z0-9-]+\.luxury-wrist-brand\.pages\.dev$/.test(origin)
      ? origin : allowedOrigins[0],
  "Access-Control-Allow-Headers": /^[a-z0-9,\s-]{1,500}$/i.test(asked || "")
    ? asked : "authorization, x-client-info, apikey, content-type, x-region",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Vary": "Origin",
});
const CODE_MINUTES = 5, RESEND_SECONDS = 45, MAX_SENDS_PER_HOUR = 6;

const clean = (x) => String(x ?? "").trim();
function mobile10(raw) {
  let d = clean(raw).replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
}
async function sha256(text) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function sixDigits() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, "0");
}

Deno.serve(async (req) => {
  const cors = corsFor(req.headers.get("origin") || "", req.headers.get("access-control-request-headers") || "");
  const reply = (status, value) => new Response(JSON.stringify(value), { status, headers: cors });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST required" });
  try {
    const token = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return reply(401, { error: "Login required" });
    const serverUrl = Deno.env.get("SUPABASE_URL");
    let projectSecret = "";
    try {
      projectSecret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || "";
    } catch { /* older hosted projects may use only the legacy service key */ }
    const serverSecret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
      Deno.env.get("LWB_DB_SECRET_KEY") || projectSecret;
    if (!serverUrl || !serverSecret)
      return reply(503, { error: "Backend Supabase credentials are not configured" });
    const server = createClient(serverUrl, serverSecret, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: authData, error: authError } = await server.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return reply(401, { error: "Invalid or expired login session" });
    const { data: me } = await server.from("user_profiles").select("role,active").eq("id", user.id).maybeSingle();
    if (!me?.active || clean(me.role).toLowerCase() !== "admin") return reply(403, { error: "Not allowed" });

    let body;
    try { body = await req.json(); } catch { return reply(400, { error: "Expected JSON body" }); }
    const { data: row, error: rowError } = await server.from("lwb_pay_hide").select("*").eq("id", 1).maybeSingle();
    if (rowError || !row) return reply(503, { error: "Payment hide is not set up yet" });
    // Code word (same check as lwb_pay_hide_word_ok); none set yet = first setup.
    if (row.word_hash && await sha256(clean(body?.word).toLowerCase()) !== row.word_hash)
      return reply(403, { error: "Not allowed" });
    if (!row.owner_id) return reply(409, { error: "Owner login not found" });
    const { data: owner } = await server.from("user_profiles").select("mobile").eq("id", row.owner_id).maybeSingle();
    const mobile = mobile10(owner?.mobile);
    if (!mobile) return reply(409, { error: "Owner's Login Mobile is not saved in Manage Users" });
    const waToken = Deno.env.get("WA_ACCESS_TOKEN"), phoneId = Deno.env.get("WA_PHONE_NUMBER_ID");
    if (!waToken || !phoneId) return reply(503, { error: "WhatsApp is not configured" });

    const now = Date.now(), to = "******" + mobile.slice(-4);
    const sentAt = row.otp_sent_at ? Date.parse(row.otp_sent_at) : 0;
    const wait = Math.ceil((sentAt + RESEND_SECONDS * 1000 - now) / 1000);
    if (wait > 0) return reply(200, { sent: false, wait, to });
    const windowStart = row.otp_window && now - Date.parse(row.otp_window) < 3600e3 ? row.otp_window : new Date(now).toISOString();
    const sends = windowStart === row.otp_window ? (row.otp_sends || 0) : 0;
    if (sends >= MAX_SENDS_PER_HOUR) return reply(429, { error: "Too many OTPs. Try again after an hour." });

    const code = sixDigits();
    const graph = Deno.env.get("WA_GRAPH_VERSION") || "v26.0";
    const response = await fetch("https://graph.facebook.com/" + graph + "/" + phoneId + "/messages", {
      method: "POST",
      headers: { Authorization: "Bearer " + waToken, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: "91" + mobile,
        type: "template",
        template: {
          name: Deno.env.get("WA_OTP_TEMPLATE_NAME") || "lwb_login_otp",
          language: { code: Deno.env.get("WA_OTP_TEMPLATE_LANG") || "en_US" },
          components: [
            { type: "body", parameters: [{ type: "text", text: code }] },
            { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
          ],
        },
      }),
      signal: AbortSignal.timeout(16000),
    });
    let result = {};
    try { result = await response.json(); } catch { /* ignore */ }
    if (!response.ok || !result?.messages?.[0]?.id) {
      const m = clean(result?.error?.message || "Unknown Meta error").slice(0, 300);
      return reply(502, { error: "WhatsApp could not send the OTP: " + m });
    }
    const { error: saveError } = await server.from("lwb_pay_hide").update({
      otp_hash: await sha256("payhide:" + code),
      otp_expires: new Date(now + CODE_MINUTES * 60e3).toISOString(),
      otp_tries: 0,
      otp_sent_at: new Date(now).toISOString(),
      otp_window: windowStart,
      otp_sends: sends + 1,
    }).eq("id", 1);
    if (saveError) return reply(500, { error: "OTP could not be saved" });
    return reply(200, { sent: true, to, wait: RESEND_SECONDS });
  } catch (e) {
    return reply(500, { error: "OTP service error: " + clean(e?.message).slice(0, 200) });
  }
});

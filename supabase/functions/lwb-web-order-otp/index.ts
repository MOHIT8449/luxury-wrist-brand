/**
 * Luxury Wrist Brand — WhatsApp code for website orders (order.html, no login).
 *
 *   { action: "send", mobile }  -> 6-digit code on WhatsApp to that mobile
 * order.html then calls the RPC lwb_web_order_submit with { ...order, code }. The database checks the
 * code there (lwb_web_order_otp_setup.sql), so a fake order can not be put on a real party's number.
 *
 * The limits are kept in the database (lwb_web_otp_reserve, one send at a time): 45 s between codes,
 * 4 an hour and 10 a day per mobile, 60 mobiles an hour for the whole site. Only the hash of the code
 * is saved, never the code. Same Meta template and secrets as login-whatsapp-otp (WA_ACCESS_TOKEN,
 * WA_PHONE_NUMBER_ID, WA_OTP_TEMPLATE_NAME, WA_OTP_TEMPLATE_LANG).
 *
 * Function name: lwb-web-order-otp   (Verify JWT OFF: website buyers have no login; the code is the check)
 */
import { createClient } from "npm:@supabase/supabase-js@2";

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
const RESEND_SECONDS = 45;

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
    let body;
    try { body = await req.json(); } catch { return reply(400, { error: "Expected JSON body" }); }
    if (clean(body?.action) !== "send") return reply(400, { error: "Unknown action" });
    const mobile = mobile10(body?.mobile);
    if (!mobile) return reply(400, { error: "Enter a valid 10-digit mobile number." });
    const to = "******" + mobile.slice(-4);

    const serverUrl = Deno.env.get("SUPABASE_URL");
    let projectSecret = "";
    try { projectSecret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { /* legacy */ }
    const serverSecret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("LWB_DB_SECRET_KEY") || projectSecret;
    const waToken = Deno.env.get("WA_ACCESS_TOKEN"), phoneId = Deno.env.get("WA_PHONE_NUMBER_ID");
    if (!serverUrl || !serverSecret || !waToken || !phoneId)
      return reply(503, { error: "Website orders are not set up right now. Please call us or order on WhatsApp." });
    const server = createClient(serverUrl, serverSecret, { auth: { autoRefreshToken: false, persistSession: false } });

    // Reserve first (limits are checked and the code hash saved in one step), then send.
    const code = sixDigits();
    const { data: reserved, error: reserveError } = await server.rpc("lwb_web_otp_reserve", {
      p_mobile: mobile,
      p_hash: await sha256("web:" + mobile + ":" + code),
    });
    if (reserveError) return reply(503, { error: "The code could not be sent. Please try again." });
    if (!reserved?.ok) {
      if (reserved?.wait) return reply(200, { sent: false, wait: Number(reserved.wait) || RESEND_SECONDS, to });
      return reply(429, { error: clean(reserved?.error) || "Too many codes. Please try again later." });
    }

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
      // The saved hash is for a code nobody got; it runs out in 10 minutes. Meta's text stays in the logs only.
      console.error("lwb-web-order-otp: Meta error", clean(result?.error?.message || response.status).slice(0, 300));
      return reply(502, { error: "WhatsApp could not send the code to this number. Check the number is on WhatsApp and try again." });
    }
    return reply(200, { sent: true, to, wait: RESEND_SECONDS });
  } catch (e) {
    console.error("lwb-web-order-otp failed", clean(e?.message || e).slice(0, 200));
    return reply(500, { error: "The code could not be sent. Please try again." });
  }
});

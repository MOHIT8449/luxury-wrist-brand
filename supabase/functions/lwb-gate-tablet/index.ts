/**
 * Luxury Wrist Brand — shared Gate Pass tablet: OTP on WhatsApp and the login it opens.
 *
 * gate-tablet.html calls this with the tablet's secret key (Admin added the tablet, lwb_gate_tablet_setup.sql):
 *   { action: "send", key, user, auto }           6-digit code to that person's OWN WhatsApp. auto = the tablet sends it
 *                                                 by itself, once for one duty.
 *   { action: "open", key, user, code, forgot }   right code -> a login of that person, only for Gate Pass work
 *   { action: "open", key, user, allow: true }    Admin / Sales Head pressed "Open tablet" (no code)
 * The database decides who may open it now and keeps every limit (45 s, 12 an hour, 5 minutes, 5 tries). The code is never
 * sent back to the tablet or written to a log.
 *
 * Function name: lwb-gate-tablet   (Verify JWT OFF: nobody is logged in on the tablet yet)
 * Uses the login OTP secrets and template: WA_ACCESS_TOKEN, WA_PHONE_NUMBER_ID, WA_OTP_TEMPLATE_NAME, WA_OTP_TEMPLATE_LANG.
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
const clean = (x) => String(x ?? "").trim();
async function sha256(text) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function sessionIdOf(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return clean(JSON.parse(atob(part + "===".slice((part.length + 3) % 4))).session_id);
  } catch { return ""; }
}
function callerIp(req) {
  return clean(req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") ||
    (req.headers.get("x-forwarded-for") || "").split(",")[0]).slice(0, 64);
}

Deno.serve(async (req) => {
  const cors = corsFor(req.headers.get("origin") || "", req.headers.get("access-control-request-headers") || "");
  const reply = (status, value) => new Response(JSON.stringify(value), { status, headers: cors });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST required" });
  try {
    let body;
    try { body = await req.json(); } catch { return reply(400, { error: "Expected JSON body" }); }
    const action = clean(body?.action), key = clean(body?.key), user = clean(body?.user).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key) || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(user) || !["send", "open"].includes(action))
      return reply(400, { error: "Bad request" });

    const serverUrl = Deno.env.get("SUPABASE_URL");
    let projectSecret = "";
    try { projectSecret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { /* legacy */ }
    const serverSecret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("LWB_DB_SECRET_KEY") || projectSecret;
    if (!serverUrl || !serverSecret) return reply(503, { error: "The gate tablet is not configured." });
    const noStore = { auth: { autoRefreshToken: false, persistSession: false } };
    const server = createClient(serverUrl, serverSecret, noStore);
    const ip = callerIp(req);
    if (ip) {
      const hit = await server.rpc("lwb_ip_hit_ok", { p_bucket: "gate-tablet", p_ip: ip, p_max: 60, p_seconds: 900 });
      if (!hit.error && hit.data === false) return reply(429, { error: "Too many tries. Wait a few minutes." });
    }
    // The hash holds the tablet key and the person too, so a code works only on this tablet for this person.
    const hashOf = (code) => sha256(key + ":" + user + ":" + code);

    if (action === "send") {
      const waToken = Deno.env.get("WA_ACCESS_TOKEN"), phoneId = Deno.env.get("WA_PHONE_NUMBER_ID");
      if (!waToken || !phoneId) return reply(503, { error: "WhatsApp is not configured. Ask Admin or Sales Head to open." });
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
      const put = await server.rpc("lwb_gate_tablet_otp_put", { p_key: key, p_user: user, p_auto: body?.auto === true, p_hash: await hashOf(code) });
      if (put.error) return reply(503, { error: "The gate tablet is not set up yet." });
      if (!put.data?.mobile) return reply(200, { sent: false, skip: put.data?.skip === true, error: put.data?.error });
      let why = "";
      try {
        const response = await fetch("https://graph.facebook.com/" + (Deno.env.get("WA_GRAPH_VERSION") || "v26.0") + "/" + phoneId + "/messages", {
          method: "POST",
          headers: { Authorization: "Bearer " + waToken, "Content-Type": "application/json" },
          body: JSON.stringify({
            messaging_product: "whatsapp", to: "91" + put.data.mobile, type: "template",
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
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result?.messages?.[0]?.id) why = clean(result?.error?.message || "no answer").slice(0, 200);
      } catch (e) { why = clean(e?.message || e).slice(0, 200); }
      if (why) {
        await server.rpc("lwb_gate_tablet_otp_fail", { p_key: key });
        return reply(200, { sent: false, error: "WhatsApp could not send the OTP: " + why });
      }
      return reply(200, { sent: true });
    }

    // open
    const code = clean(body?.code), allow = body?.allow === true;
    if (!allow && !/^\d{6}$/.test(code)) return reply(400, { error: "Enter the 6-digit OTP." });
    const { data: got } = await server.auth.admin.getUserById(user);
    const email = got?.user?.email;
    const check = await server.rpc("lwb_gate_tablet_check", { p_key: key, p_user: user, p_hash: allow ? null : await hashOf(code) });
    if (check.error) return reply(503, { error: "The gate tablet is not set up yet." });
    if (!check.data?.ok) return reply(200, { ok: false, error: check.data?.error || "The tablet could not be opened." });
    if (!email) return reply(200, { ok: false, error: "This login has no e-mail in the ERP. Ask Admin." });

    // A one-time sign-in link made and used here at once (nothing is e-mailed), as lwb-mpin-login does.
    const { data: link, error: linkError } = await server.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = link?.properties?.hashed_token;
    if (linkError || !tokenHash) return reply(502, { error: "The login could not be opened. Tap Resend OTP." });
    const opener = createClient(serverUrl, serverSecret, noStore);
    const { data: opened, error: openError } = await opener.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
    const session = opened?.session, sessionId = session ? sessionIdOf(session.access_token) : "";
    if (openError || !sessionId || opened?.user?.id !== user) return reply(502, { error: "The login could not be opened. Tap Resend OTP." });

    // First the tablet mark (only Gate Pass work), then the OTP mark: the login can do nothing before both are there.
    const mark = await server.rpc("lwb_gate_tablet_open", { p_key: key, p_user: user, p_session: sessionId, p_how: check.data.how, p_new_pin: body?.forgot === true });
    const otp = mark.error ? mark : await server.from("lwb_login_otp_sessions")
      .upsert({ session_id: sessionId, user_id: user, verified_at: new Date().toISOString() });
    if (otp.error) {
      await opener.auth.signOut({ scope: "local" }).catch(() => {});
      return reply(200, { ok: false, error: mark.error ? clean(mark.error.message).slice(0, 200) : "The login could not be opened. Tap Resend OTP." });
    }
    return reply(200, { ok: true, access_token: session.access_token, refresh_token: session.refresh_token });
  } catch (e) {
    console.error("lwb-gate-tablet failed", clean(e?.message || e).slice(0, 200));
    return reply(500, { error: "The gate tablet could not be opened. Try again." });
  }
});

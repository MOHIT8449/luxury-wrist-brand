/**
 * Luxury Wrist Brand — "View as user" for Admin (Mohit, 7 Dec 2026).
 *
 * view-as.js (Manage Users > 👁 View) calls this with the Admin's own login. Body: { target: <user id> }.
 * Only an active Admin may call it, and only for an active non-Admin login. It opens a new login
 * session for that person (same one-time link as lwb-mpin-login, nothing is emailed or sent),
 * records it with lwb_view_as_open (lwb_view_as_setup.sql) and returns its tokens.
 * The database makes every call of that session READ ONLY (lwb_maintenance_gate) and refuses it
 * after Exit or 2 hours. The person's own logins are not touched and he is not told.
 *
 * Function name: lwb-view-as   (Verify JWT ON: the Admin's login is the check)
 */
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const allowedOrigins = ["https://luxurywristbrand.com", "https://www.luxurywristbrand.com", "https://luxury-wrist-brand.pages.dev"];
const corsFor = (origin: string, asked: string) => ({
  "Access-Control-Allow-Origin":
    allowedOrigins.includes(origin) || /^https:\/\/[a-z0-9-]+\.luxury-wrist-brand\.pages\.dev$/.test(origin)
      ? origin : allowedOrigins[0],
  "Access-Control-Allow-Headers": /^[a-z0-9,\s-]{1,500}$/i.test(asked || "")
    ? asked : "authorization, x-client-info, apikey, content-type, x-region",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Vary": "Origin",
});
const clean = (x: unknown) => String(x ?? "").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function sessionIdOf(token: string) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return clean(JSON.parse(atob(part + "===".slice((part.length + 3) % 4))).session_id);
  } catch { return ""; }
}

Deno.serve(async (req) => {
  const cors = corsFor(req.headers.get("origin") || "", req.headers.get("access-control-request-headers") || "");
  const reply = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: cors });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST required" });
  try {
    let body;
    try { body = await req.json(); } catch { return reply(400, { error: "Expected JSON body" }); }
    const target = clean(body?.target);
    if (!UUID.test(target)) return reply(400, { error: "Pick a user." });

    const serverUrl = Deno.env.get("SUPABASE_URL");
    let projectSecret = "";
    try { projectSecret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { /* legacy */ }
    const serverSecret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("LWB_DB_SECRET_KEY") || projectSecret;
    if (!serverUrl || !serverSecret) return reply(503, { error: "View as user is not configured." });
    const server = createClient(serverUrl, serverSecret, { auth: { autoRefreshToken: false, persistSession: false } });

    // The caller: an active Admin, on a normal login (not itself a view session).
    const token = clean(req.headers.get("authorization")).replace(/^Bearer\s+/i, "");
    const { data: me, error: meError } = await server.auth.getUser(token);
    const adminId = me?.user?.id;
    if (meError || !adminId) return reply(401, { error: "Login required" });
    const { data: adminProfile } = await server.from("user_profiles").select("role,active").eq("id", adminId).maybeSingle();
    if (!adminProfile?.active || clean(adminProfile.role).toLowerCase() !== "admin")
      return reply(403, { error: "Only Admin can view as another user." });

    const { data: profile } = await server.from("user_profiles").select("role,active,full_name").eq("id", target).maybeSingle();
    const role = clean(profile?.role).toLowerCase();
    if (!profile?.active) return reply(200, { ok: false, error: "This login is not active." });
    if (!role || role === "admin") return reply(200, { ok: false, error: "Pick a non-Admin login." });

    const { data: got, error: userError } = await server.auth.admin.getUserById(target);
    const email = got?.user?.email, lastSignIn = got?.user?.last_sign_in_at || null;
    if (userError || !email) return reply(200, { ok: false, error: "This login has no email / mobile login yet." });

    // A one-time sign-in link made and used here at once (nothing is emailed).
    const { data: link, error: linkError } = await server.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = link?.properties?.hashed_token;
    if (linkError || !tokenHash) return reply(502, { error: "View could not be opened. Try again." });
    // Own client for the sign-in: verifyOtp keeps the new session inside the client it runs on, and the
    // calls after it (lwb_view_as_open) must still go with the server key, not as the person.
    const opener = createClient(serverUrl, serverSecret, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: opened, error: openError } = await opener.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
    const session = opened?.session, sessionId = session ? sessionIdOf(session.access_token) : "";
    if (openError || !session || !UUID.test(sessionId) || opened?.user?.id !== target)
      return reply(502, { error: "View could not be opened. Try again." });

    const { data: rec, error: recError } = await server.rpc("lwb_view_as_open",
      { p_session: sessionId, p_admin: adminId, p_target: target, p_last_sign_in: lastSignIn });
    if (recError || !rec?.ok) {
      // Not recorded = not read only: close that session again at once.
      try { await server.auth.admin.signOut(session.access_token, "local"); } catch { /* best effort */ }
      return reply(502, { error: "View could not be opened: " + clean(recError?.message || "not recorded").slice(0, 160) });
    }
    return reply(200, {
      ok: true, session_id: sessionId,
      session: { access_token: session.access_token, refresh_token: session.refresh_token, expires_in: session.expires_in,
        expires_at: session.expires_at, token_type: session.token_type || "bearer", user: session.user },
      target_name: rec.target_name, target_role: rec.target_role, admin_name: rec.admin_name,
    });
  } catch (e) {
    console.error("lwb-view-as failed", clean((e as Error)?.message || e).slice(0, 200));
    return reply(500, { error: "View as user failed. Try again." });
  }
});

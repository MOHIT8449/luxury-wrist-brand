// Google Maps browser key for ERP map pages (Mohit, 16 Dec 2026): https://luxurywristbrand.com/api/maps-key
// Same key as /api/gps returns (Cloudflare env GOOGLE_MAPS_KEY, locked to luxurywristbrand.com in
// Google Cloud), but for any active ERP login, so the Driver's "My Trip" map can use the Google map.
// No GPS company data here.
const SB = "https://qstgwhbgbznxemajtave.supabase.co";
const SB_KEY = "sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const jwt = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return json({ error: "Login needed" }, 401);
  const r = await fetch(SB + "/auth/v1/user", { headers: { apikey: SB_KEY, authorization: "Bearer " + jwt } }).catch(() => null);
  if (!r || !r.ok) return json({ error: "Login expired. Please log in again." }, 401);
  // Only an active ERP login (16 Dec 2026): a switched-off staff login still had a valid token.
  const me = await r.json().catch(() => null);
  const id = me && me.id;
  if (!id) return json({ error: "Login expired. Please log in again." }, 401);
  const p = await fetch(SB + "/rest/v1/user_profiles?select=active&id=eq." + encodeURIComponent(id), {
    headers: { apikey: SB_KEY, authorization: "Bearer " + jwt },
  }).catch(() => null);
  const rows = p && p.ok ? await p.json().catch(() => []) : [];
  if (!rows.length || rows[0].active !== true) return json({ error: "This login is not active." }, 403);
  return json({ maps_key: env.GOOGLE_MAPS_KEY || null });
}

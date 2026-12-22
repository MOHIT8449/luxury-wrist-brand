// Google Maps link -> exact point (22 Dec 2026): https://luxurywristbrand.com/api/map-link?u=<link>
// WhatsApp / Google Maps share short links (maps.app.goo.gl); the browser cannot open them to read the point.
// Only an active ERP login, only Google Maps hosts, only the redirect addresses are read (never the page).
const SB = "https://qstgwhbgbznxemajtave.supabase.co";
const SB_KEY = "sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

export const allowed = u => u.protocol === "https:" && !u.port && !u.username && (/^(maps\.app\.goo\.gl|goo\.gl)$/.test(u.hostname) || /^(www\.|maps\.)?google\.(com|co\.in)$/.test(u.hostname));

// Same rules as LWBPartyPlace.parse (party-place.js): the place's own pin first, the map centre (@) last.
export function point(text) {
  let t = String(text || "");
  try { t = decodeURIComponent(t); } catch (e) {}
  const n = "(-?\\d{1,3}\\.\\d+)";
  for (const re of ["!3d" + n + "!4d" + n, "[?&/](?:q|query|ll|destination|daddr|search|place)[=/](?:loc:)?" + n + ",[+\\s]*" + n, "@" + n + "," + n]) {
    const m = t.match(new RegExp(re));
    if (m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180) return { lat: Number(m[1]), lng: Number(m[2]) };
  }
  return null;
}

export async function onRequest({ request }) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const auth = { apikey: SB_KEY, authorization: "Bearer " + (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim() };
  if (auth.authorization === "Bearer ") return json({ error: "Login needed" }, 401);
  const r = await fetch(SB + "/auth/v1/user", { headers: auth }).catch(() => null);
  const me = r && r.ok ? await r.json().catch(() => null) : null;
  if (!me || !me.id) return json({ error: "Login expired. Please log in again." }, 401);
  const p = await fetch(SB + "/rest/v1/user_profiles?select=active&id=eq." + encodeURIComponent(me.id), { headers: auth }).catch(() => null);
  const rows = p && p.ok ? await p.json().catch(() => []) : [];
  if (!rows.length || rows[0].active !== true) return json({ error: "This login is not active." }, 403);

  let u;
  try { u = new URL(new URL(request.url).searchParams.get("u")); } catch (e) { return json({ error: "Paste a Google Maps link." }, 400); }
  for (let i = 0; i < 5; i++) {
    if (!allowed(u)) return json({ error: "Paste a Google Maps link." }, 400);
    const at = point(u.href);
    if (at) return json(at);
    const x = await fetch(u.href, { redirect: "manual" }).catch(() => null);
    const next = x && x.status >= 300 && x.status < 400 && x.headers.get("location");
    if (!next) break;
    try { u = new URL(next, u); } catch (e) { break; }
    // Google's cookie page carries the real address in "continue"
    if (u.hostname === "consent.google.com" && u.searchParams.get("continue")) { try { u = new URL(u.searchParams.get("continue")); } catch (e) { break; } }
  }
  return json({ error: "This link has no exact point. Pick the shop on the map." }, 422);
}

// GPS history collector (Mohit, 9 Dec 2026): https://luxurywristbrand.com/api/gps-collect
// Supabase pg_cron (lwb_gps_tick) calls this every minute with the random secret that lives only in the
// database (lwb_gps_config). We check the secret with Supabase first, then read all vehicles from the
// GPS company (token = Cloudflare secret REFLECT_GPS_TOKEN) and save them with lwb_gps_save.
import { fetchVehicles, normalise } from "./gps.js";

const SB = "https://qstgwhbgbznxemajtave.supabase.co";
const SB_KEY = "sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o";
const rpc = (name, args) => fetch(SB + "/rest/v1/rpc/" + name, {
  method: "POST", headers: { apikey: SB_KEY, "content-type": "application/json" }, body: JSON.stringify(args),
});
const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return out({ error: "Method not allowed" }, 405);
  const secret = request.headers.get("x-lwb-gps-secret") || "";
  if (!/^[0-9a-f]{64}$/.test(secret)) return out({ error: "Not allowed" }, 403);
  const ok = await rpc("lwb_gps_collect_ok", { p_secret: secret }).then(r => r.ok ? r.json() : false).catch(() => false);
  if (ok !== true) return out({ error: "Not allowed" }, 403);
  if (!env.REFLECT_GPS_TOKEN) return out({ error: "GPS token is not set" }, 500);

  const got = await fetchVehicles(env);
  if (got.error) return out({ error: got.error }, 502);
  const now = new Date().toISOString();
  const points = got.list.map(normalise).filter(v => v.lat != null && v.lng != null).map(v => ({
    key: v.name || v.id, at: v.at || now, lat: v.lat, lng: v.lng, speed: v.speed, course: v.course,
    ignition: v.ignition, odometer_km: v.odometer_km, address: v.address,
  }));
  const r = await rpc("lwb_gps_save", { p_secret: secret, p_points: points });
  return out({ saved: r.ok ? await r.json() : 0, vehicles: points.length }, r.ok ? 200 : 500);
}

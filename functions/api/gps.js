// GPS Vehicles proxy (Mohit, 9 Dec 2026): https://luxurywristbrand.com/api/gps
// The Reflect Tracker (app1.multitrackvts.com) API token is a Cloudflare Pages secret
// (REFLECT_GPS_TOKEN). It is never sent to the browser and never stored in this public repo.
// The caller must send its ERP login (Supabase access token); Supabase decides whether this
// login may see GPS (lwb_gps_can_view: Admin, Sales Head, Godown Manager only).
const SB = "https://qstgwhbgbznxemajtave.supabase.co";
const SB_KEY = "sb_publishable_YA2Pow327REqgrWPzVCZiA_nw1F32_o";
const GPS = "https://app1.multitrackvts.com:8087/positionsByToken?token=";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

async function canView(jwt) {
  const r = await fetch(SB + "/rest/v1/rpc/lwb_gps_can_view", {
    method: "POST",
    headers: { apikey: SB_KEY, authorization: "Bearer " + jwt, "content-type": "application/json" },
    body: "{}",
  });
  if (!r.ok) return null;
  return r.json();
}

// ---- Turn any tracker record into one simple shape ----
const lc = o => { const m = {}; for (const k of Object.keys(o || {})) m[k.toLowerCase()] = o[k]; return m; };
function pick(m, names) { for (const n of names) { const v = m[n]; if (v !== undefined && v !== null && v !== "") return v; } return null; }
function num(v) { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; }
function bool(v) {
  if (v == null || v === "") return null;
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (["1", "true", "on", "yes", "y", "ign on", "acc on"].includes(s)) return true;
  if (["0", "false", "off", "no", "n", "ign off", "acc off"].includes(s)) return false;
  return null;
}
function when(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number" || /^\d{10,13}$/.test(String(v))) { const n = Number(v); return new Date(n < 1e12 ? n * 1000 : n).toISOString(); }
  const s = String(v).trim();
  // "09-12-2026 18:20:11" / "09/12/2026 18:20" (Indian day first, IST)
  const d = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (d) return new Date(`${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}T${d[4].padStart(2, "0")}:${d[5]}:${d[6] || "00"}+05:30`).toISOString();
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  const t = Date.parse(hasZone ? s : s.replace(" ", "T") + "+05:30");
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
function normalise(rec) {
  const top = lc(rec), attr = lc(rec.attributes || rec.attribute || {}), dev = lc(rec.device || {});
  const m = { ...dev, ...attr, ...top };
  const traccar = rec.attributes && ("fixTime" in rec || "deviceTime" in rec);
  let speed = num(pick(m, ["speedkmph", "speed_kmph", "speed", "spd", "gpsspeed"]));
  if (speed != null && traccar) speed = speed * 1.852;              // Traccar sends knots
  let odo = num(pick(m, ["totaldistance", "odometer", "odo", "total_km", "totalkm", "km"]));
  if (odo != null && (traccar || "totaldistance" in m) && odo > 100000) odo = odo / 1000; // metres -> km
  return {
    id: String(pick(m, ["deviceid", "device_id", "imei", "uniqueid", "id", "vehicleid"]) ?? ""),
    name: String(pick(m, ["devicename", "device_name", "vehicleno", "vehicle_no", "vehiclenumber", "vehicle_number",
      "registrationno", "regno", "vehiclename", "vehicle_name", "vehicle", "name", "label"]) ?? ""),
    lat: num(pick(m, ["latitude", "lat"])),
    lng: num(pick(m, ["longitude", "lng", "lon", "long"])),
    speed: speed != null ? Math.round(speed) : null,
    course: num(pick(m, ["course", "heading", "direction", "angle"])),
    at: when(pick(m, ["fixtime", "devicetime", "gpstime", "gps_time", "datetime", "date_time", "lastupdate", "last_update", "time", "timestamp", "servertime"])),
    ignition: bool(pick(m, ["ignition", "ign", "acc", "ignitionstatus", "ignition_status", "engine"])),
    motion: bool(pick(m, ["motion", "moving"])),
    status: pick(m, ["status", "vehiclestatus", "vehicle_status", "state"]),
    address: pick(m, ["address", "location", "loc", "place"]),
    odometer_km: odo != null ? Math.round(odo * 10) / 10 : null,
    today_km: num(pick(m, ["todaykm", "today_km", "todaydistance", "today_distance", "distancetoday", "daykm"])),
    power: num(pick(m, ["power", "battery", "batterylevel", "voltage", "externalvoltage"])),
    fuel: num(pick(m, ["fuel", "fuellevel", "fuel_level"])),
    driver: pick(m, ["drivername", "driver_name", "driver"]),
  };
}
function records(body) {
  if (Array.isArray(body)) return body;
  for (const k of ["data", "positions", "result", "results", "vehicles", "devices", "list", "items", "response"]) {
    if (Array.isArray(body?.[k])) return body[k];
    if (body?.[k] && typeof body[k] === "object") { const inner = records(body[k]); if (inner.length) return inner; }
  }
  return body && typeof body === "object" && ("latitude" in body || "lat" in body) ? [body] : [];
}
// Show keys and one sample to Admin (for setup), with anything that looks like a token hidden.
function sample(rec) {
  const out = {};
  for (const [k, v] of Object.entries(rec || {})) out[k] = /token|password|key|secret/i.test(k) ? "•••" : v;
  return out;
}

// Shared with /api/gps-collect: read every vehicle from the GPS company.
export async function fetchVehicles(env) {
  let r, text;
  try {
    r = await fetch(GPS + encodeURIComponent(env.REFLECT_GPS_TOKEN), {
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(20000),
    });
    text = await r.text();
  } catch (e) {
    return { error: "GPS company server did not answer. Try again in a minute." };
  }
  if (!r.ok) return { error: "GPS company server error " + r.status };
  let body;
  try { body = JSON.parse(text); } catch { return { error: "GPS company sent data we could not read", raw: text.slice(0, 1500) }; }
  return { list: records(body) };
}
export { normalise };

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const jwt = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return json({ error: "Login needed" }, 401);
  const who = await canView(jwt).catch(() => null);
  if (!who) return json({ error: "Login expired. Please log in again." }, 401);
  if (!who.ok) return json({ error: "GPS Vehicles is only for Admin, Sales Head and Godown Manager" }, 403);
  if (!env.REFLECT_GPS_TOKEN) return json({ error: "GPS token is not set on the server" }, 500);

  const got = await fetchVehicles(env);
  if (got.error) return json({ error: got.error, admin_sample: who.role === "admin" ? got.raw : undefined }, 502);
  const list = got.list;
  return json({
    fetched_at: new Date().toISOString(),
    vehicles: list.map(normalise),
    maps_key: env.GOOGLE_MAPS_KEY || undefined,   // browser key, locked to luxurywristbrand.com in Google Cloud
    admin_sample: who.role === "admin" && list.length ? sample(list[0]) : undefined,
  });
}

// GPS Vehicles proxy (functions/api/gps.js): login check, token stays on the server, records normalised.
import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../../functions/api/gps.js";

const TOKEN = "SECRET-TOKEN-123";
function run(upstream, { role = "admin", ok = true, auth = "Bearer jwt" } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("/rpc/lwb_gps_can_view")) {
      if (init.headers.authorization !== "Bearer jwt") return new Response("{}", { status: 401 });
      return new Response(JSON.stringify({ ok, role }), { status: 200 });
    }
    return new Response(typeof upstream === "string" ? upstream : JSON.stringify(upstream), { status: 200 });
  };
  const headers = new Headers(auth ? { authorization: auth } : {});
  return onRequest({ request: new Request("https://luxurywristbrand.com/api/gps", { headers }), env: { REFLECT_GPS_TOKEN: TOKEN } })
    .then(async r => ({ status: r.status, body: await r.json(), calls }));
}

test("no login / not allowed role is refused and the GPS company is not called", async () => {
  let r = await run([], { auth: "" });
  assert.equal(r.status, 401); assert.equal(r.calls.length, 0);
  r = await run([], { auth: "Bearer bad" });
  assert.equal(r.status, 401); assert.equal(r.calls.length, 1);
  r = await run([], { ok: false, role: "sales" });
  assert.equal(r.status, 403); assert.equal(r.calls.length, 1);
});

test("Traccar style positions: knots to km/h, metres to km, ignition from attributes; token never returned", async () => {
  const rec = { id: 9, deviceId: 101, deviceName: "GJ05 BX 4471", latitude: 21.2, longitude: 72.8, speed: 27,
    course: 90, fixTime: "2026-12-09T10:00:00.000+00:00", address: "Sachin GIDC, Surat",
    attributes: { ignition: true, motion: true, totalDistance: 123456789, token: "x" } };
  const r = await run([rec]);
  assert.equal(r.status, 200);
  const v = r.body.vehicles[0];
  assert.equal(v.name, "GJ05 BX 4471"); assert.equal(v.id, "101");
  assert.equal(v.speed, 50); assert.equal(v.ignition, true); assert.equal(v.motion, true);
  assert.equal(v.odometer_km, 123456.8); assert.equal(v.at, "2026-12-09T10:00:00.000Z");
  assert.equal(r.body.admin_sample.deviceName, "GJ05 BX 4471");
  assert.ok(!JSON.stringify(r.body).includes(TOKEN));
  assert.ok(r.calls[1].url.includes(TOKEN));          // token only on the server-to-GPS call
});

test("Indian VTS style: wrapped list, IST day-first time, ACC ON/OFF strings, km/h speed", async () => {
  const r = await run({ status: "success", data: [
    { vehicleNo: "GJ05FW9821", lat: "21.15", lng: "72.77", speed: "42", datetime: "09-12-2026 15:30:00", ignition: "ON", location: "Udhna" },
    { vehicle_no: "GJ06AB0001", latitude: 22.3, longitude: 73.1, speed: 0, gpsTime: 1765274400, acc: "0" }] }, { role: "manager" });
  const [a, b] = r.body.vehicles;
  assert.equal(a.name, "GJ05FW9821"); assert.equal(a.speed, 42); assert.equal(a.ignition, true);
  assert.equal(a.at, "2026-12-09T10:00:00.000Z"); assert.equal(a.address, "Udhna");
  assert.equal(b.ignition, false); assert.equal(b.at, new Date(1765274400 * 1000).toISOString());
  assert.equal(r.body.admin_sample, undefined);        // raw sample only for Admin
});

test("GPS company error or bad data gives a clear message", async () => {
  const r = await run("<html>down</html>");
  assert.equal(r.status, 502); assert.match(r.body.error, /could not read/);
});

// gps-report.js: km, running / idle / stopped time, stops, trips, ignition and over speed from saved points.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const G = createRequire(import.meta.url)("../../gps-report.js");

const T0 = Date.parse("2026-12-09T03:00:00Z");
const row = (m, lat, speed, ign, addr) => ["GJ05CY1702", new Date(T0 + m * 60000).toISOString(), lat, 72.8, speed, ign, null, addr || null];
// 0-10 standing engine OFF at godown, 10-20 driving north ~1 km/min (one point at 75 km/h), 20-35 idle at party, 35-40 drive back
const rows = [];
for (let m = 0; m < 10; m++) rows.push(row(m, 21.0, 0, false, "Godown"));
for (let m = 10; m < 20; m++) rows.push(row(m, 21.0 + (m - 9) * 0.009, m === 15 ? 75 : 50, true));
for (let m = 20; m < 35; m++) rows.push(row(m, 21.09, 0, true, "Party A"));
for (let m = 35; m <= 40; m++) rows.push(row(m, 21.09 - (m - 34) * 0.009, 45, true));

test("summary, stops, trips, ignition and over speed", () => {
  const R = G.analyse(rows, { overspeed: 60 });
  assert.equal(R.points, rows.length);
  assert.ok(R.km > 14 && R.km < 18, "km " + R.km);
  assert.equal(R.stop, 10); assert.equal(R.idle, 15); assert.equal(R.run, 15);
  assert.equal(R.maxSpeed, 75);
  assert.equal(R.stops.length, 2);
  assert.equal(R.stops[0].addr, "Godown"); assert.equal(R.stops[0].engine, "OFF"); assert.equal(R.stops[0].min, 10);
  assert.equal(R.stops[1].addr, "Party A"); assert.equal(R.stops[1].engine, "ON"); assert.equal(R.stops[1].min, 15);
  assert.equal(R.trips.length, 2);
  assert.equal(R.ignition.length, 2); assert.equal(R.ignition[0].on, false); assert.equal(R.ignition[1].on, true);
  assert.equal(R.overspeed.length, 1); assert.equal(R.overspeed[0].maxSpeed, 75);
  assert.equal(R.firstRun, rows[10][1]);
});

test("a gap of more than 15 minutes is no data, not running", () => {
  const R = G.analyse([row(0, 21, 40, true), row(60, 21.5, 40, true)], {});
  assert.equal(R.run, 0); assert.equal(R.nodata, 60);
  assert.equal(G.analyse([], {}).km, 0);
  assert.equal(G.hm(75), "1 h 15 min");
});

test("Porter-style round: godown -> party -> back to godown", () => {
  const r = [...rows];
  for (let m = 41; m <= 50; m++) r.push(row(m, 21.09 - (m - 34) * 0.009 < 21.0 ? 21.0 : 21.09 - (m - 34) * 0.009, 40, true));
  for (let m = 51; m <= 55; m++) r.push(row(m, 21.0, 0, false, "Godown"));
  const L = G.legs(r, { godown: { lat: 21.0, lng: 72.8 }, parties: [{ name: "Party A", lat: 21.09, lng: 72.8 }, { name: "Far party", lat: 22, lng: 72.8 }], reach: 250 });
  assert.equal(L.rounds.length, 1);
  const x = L.rounds[0];
  assert.equal(x.back, true);
  assert.equal(x.from, r[9][1]);                 // left the godown after minute 9
  assert.deepEqual(x.drops.map(d => d.name), ["Party A"]);
  assert.equal(x.drops[0].at, r[19][1]);
  assert.ok(x.outKm > 9 && x.outKm < 11, "out " + x.outKm);
  assert.ok(x.backKm > 9 && x.backKm < 11, "back " + x.backKm);
  assert.ok(x.to);
  // Still out (no return yet): open round, km from godown shown.
  const open = G.legs(rows, { godown: { lat: 21.0, lng: 72.8 }, parties: [], reach: 250 }).rounds[0];
  assert.equal(open.back, false); assert.equal(open.to, null); assert.ok(open.nowKm > 3 && open.nowKm < 5, "now " + open.nowKm);
  assert.equal(G.legs(rows, { godown: null }).rounds.length, 0);
});

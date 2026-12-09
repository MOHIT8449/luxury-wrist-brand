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

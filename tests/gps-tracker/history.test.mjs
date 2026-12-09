// lwb_gps_tracker_setup.sql + lwb_gps_history_setup.sql on PGlite: secret check, saving points, who may read,
// party reached time from saved points.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const ids = { admin: "00000000-0000-4000-8000-000000000001", tr: "00000000-0000-4000-8000-000000000002", sales: "00000000-0000-4000-8000-000000000003", transport: "00000000-0000-4000-8000-000000000004" };
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE SCHEMA extensions;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key, role text, active boolean, full_name text);
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text, status text, order_date date default current_date);
CREATE TABLE public.dispatch_assignments(id uuid primary key default gen_random_uuid(), order_id uuid, vehicle_no text, loading_completed_at timestamptz default now());
CREATE TABLE public.lwb_delivery_reports(id uuid primary key default gen_random_uuid(), order_id uuid unique, delivery_status text, reported_at timestamptz);
CREATE TABLE public.lwb_customer_master(customer_code text, customer_name text, city text, geo_lat double precision, geo_lng double precision);
CREATE TABLE public.lwb_vehicles(id uuid primary key default gen_random_uuid(), vehicle_no text, vehicle_type text, ownership text default 'OWN', is_active boolean default true);
CREATE TABLE public.lwb_drivers(id uuid primary key default gen_random_uuid(), driver_name text, mobile text, default_vehicle_id uuid, is_active boolean default true, updated_at timestamptz default now());
CREATE TABLE public.lwb_tracking_settings(id int primary key, godown_lat double precision, godown_lng double precision, godown_radius_m int);
INSERT INTO public.lwb_tracking_settings VALUES (1, 21.0, 72.0, 200);
CREATE FUNCTION public.lwb_geo_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $$ SELECT 2*6371000*asin(least(1,sqrt(power(sin(radians(lat2-lat1)/2),2)+cos(radians(lat1))*cos(radians(lat2))*power(sin(radians(lng2-lng1)/2),2)))) $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
INSERT INTO public.user_profiles VALUES ('${ids.admin}','Admin',true,'A'),('${ids.tr}','Warehouse',true,'GM'),('00000000-0000-4000-8000-000000000004','transport',true,'TR'),('${ids.sales}','sales',true,'S');
INSERT INTO public.lwb_vehicles(vehicle_no) VALUES ('GJ05CY1702');
INSERT INTO public.lwb_customer_master VALUES ('C1','Party A','Surat',21.045,72.0),('C2','Party B','Surat',null,null);
INSERT INTO public.orders VALUES ('10000000-0000-4000-8000-000000000001','PO-1','Party A','loaded'),('10000000-0000-4000-8000-000000000002','PO-2','Party B','invoiced');
INSERT INTO public.dispatch_assignments(order_id, vehicle_no) VALUES ('10000000-0000-4000-8000-000000000001','GJ05 CY 1702'),('10000000-0000-4000-8000-000000000002','GJ05CY1702');
`);
for (const f of ["lwb_gps_tracker_setup.sql", "lwb_gps_history_setup.sql", "lwb_gps_history_setup.sql"])
  await db.exec(await readFile(new URL("../../" + f, import.meta.url), "utf8"));

const as = async who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || ""]);
async function call(role, q, args = []) { await db.exec("SET ROLE " + role); try { return (await db.query(q, args)).rows } finally { await db.exec("RESET ROLE") } }
const secret = (await db.query("select secret from lwb_gps_config")).rows[0].secret;
const ago = m => new Date(Date.now() - m * 60000).toISOString();

test("secret is random, collect_ok / save refuse a wrong secret", async () => {
  assert.match(secret, /^[0-9a-f]{64}$/);
  assert.equal((await call("anon", "select lwb_gps_collect_ok($1) ok", ["x".repeat(64)]))[0].ok, false);
  assert.equal((await call("anon", "select lwb_gps_collect_ok($1) ok", [secret]))[0].ok, true);
  await assert.rejects(call("anon", "select lwb_gps_save($1,'[]'::jsonb)", ["bad"]), /Not allowed/);
  await assert.rejects(call("anon", "select * from lwb_gps_points"), /permission denied/);
});

test("points are saved once, cleaned key, and the party is reached within 250 m", async () => {
  const pts = [
    { key: "GJ05 CY 1702", at: ago(30), lat: 21.0, lng: 72.0, speed: 0, ignition: true },
    { key: "GJ05CY1702", at: ago(20), lat: 21.02, lng: 72.0, speed: 40, ignition: true },
    { key: "GJ05CY1702", at: ago(10), lat: 21.0445, lng: 72.0, speed: 5, ignition: true, address: "Party A road" },
    { key: "GJ05CY1702", at: ago(10), lat: 21.0445, lng: 72.0, speed: 5 },          // same time again: skipped
    { key: "GJ05CY1702", at: ago(5), lat: 0, lng: 0 },                              // 0,0 = no fix: skipped
  ];
  assert.equal((await call("anon", "select lwb_gps_save($1,$2::jsonb) n", [secret, JSON.stringify(pts)]))[0].n, 3);
  assert.equal((await call("anon", "select lwb_gps_collect_ok($1) ok", [secret]))[0].ok, false); // too soon after a save
  await as("tr");
  const t = (await call("authenticated", "select lwb_gps_trips(null) j"))[0].j;
  const a = t.trips.find(x => x.party_name === "Party A"), b = t.trips.find(x => x.party_name === "Party B");
  assert.equal(a.vehicle_key, "GJ05CY1702"); assert.ok(a.reached_at); assert.equal(b.reached_at, null);
  assert.equal(t.godown.lat, 21);
  const p = (await call("authenticated", "select lwb_gps_points_day(null,'gj05-cy-1702') j"))[0].j;
  assert.equal(p.length, 3); assert.equal(p[2][7], "Party A road");
});

test("only Admin, Sales Head, Godown Manager: salesman and transport are refused", async () => {
  for (const who of ["sales", "transport"]) {
    await as(who);
    assert.equal((await call("authenticated", "select lwb_gps_can_view() j"))[0].j.ok, false);
    await assert.rejects(call("authenticated", "select lwb_gps_points_day(null,null)"), /only for Admin, Sales Head and Godown Manager/);
    await assert.rejects(call("authenticated", "select lwb_gps_trips(null)"), /only for Admin/);
    await assert.rejects(call("authenticated", "select lwb_gps_vehicles()"), /only for Admin/);
  }
  for (const who of ["admin", "tr"]) { await as(who); assert.equal((await call("authenticated", "select lwb_gps_can_view() j"))[0].j.ok, true); }
});

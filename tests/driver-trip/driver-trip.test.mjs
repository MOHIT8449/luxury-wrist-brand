// lwb_driver_trip_setup.sql on PGlite: READY trip from loaded POs, gate OTP start, return + close (no party OTP).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const ids = { drv: "00000000-0000-4000-8000-000000000009", admin: "00000000-0000-4000-8000-000000000001", gm: "00000000-0000-4000-8000-000000000002", gate: "00000000-0000-4000-8000-000000000005", sales: "00000000-0000-4000-8000-000000000003" };
const A = "10000000-0000-4000-8000-000000000001", B = "10000000-0000-4000-8000-000000000002", C = "10000000-0000-4000-8000-000000000003", OLD = "10000000-0000-4000-8000-000000000004";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
CREATE TABLE public.user_profiles(id uuid primary key, role text, active boolean, full_name text, mobile text);
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text, status text, order_date date default current_date);
CREATE TABLE public.order_items(order_id uuid, loaded_qty numeric, rate numeric);
CREATE TABLE public.dispatch_assignments(id uuid primary key default gen_random_uuid(), order_id uuid, vehicle_no text, driver_mobile text, loading_completed_at timestamptz default now());
CREATE TABLE public.lwb_delivery_reports(id uuid primary key default gen_random_uuid(), order_id uuid unique, delivery_status text, reported_at timestamptz default now(), cash_reported numeric, payment_mode text);
CREATE TABLE public.lwb_admin_order_marks(order_id uuid, kind text);
CREATE TABLE public.lwb_customer_master(customer_code text, customer_name text, city text, billing_address text, mobile text, geo_lat double precision, geo_lng double precision);
CREATE TABLE public.lwb_tracking_settings(id int primary key, godown_lat double precision, godown_lng double precision, godown_radius_m int, godown_address text);
CREATE TABLE public.lwb_staff_location(user_id uuid primary key, lat double precision, lng double precision, speed_kmph real, updated_at timestamptz default now());
CREATE TABLE public.lwb_driver_reached(order_id uuid primary key, at timestamptz);
CREATE TABLE public.lwb_gps_events(id bigserial primary key, vehicle_key text, at timestamptz default now(), kind text);
CREATE FUNCTION public.lwb_gate_is_holder(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p = '${ids.gate}'::uuid $$;
CREATE FUNCTION public.lwb_gate_can(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p IN ('${ids.gate}'::uuid, '${ids.admin}'::uuid) $$;
CREATE FUNCTION public.lwb_geo_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $$ SELECT 2*6371000*asin(least(1,sqrt(power(sin(radians(lat2-lat1)/2),2)+cos(radians(lat1))*cos(radians(lat2))*power(sin(radians(lng2-lng1)/2),2)))) $$;
CREATE FUNCTION public.lwb_driver_phone_matches(a text, b text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT right(regexp_replace(coalesce(a,''),'\\D','','g'),10) = right(regexp_replace(coalesce(b,''),'\\D','','g'),10) AND coalesce(a,'') <> '' $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
INSERT INTO public.lwb_tracking_settings VALUES (1, 21.0, 72.0, 50, 'Godown');
INSERT INTO public.user_profiles VALUES ('${ids.drv}','driver',true,'DIVYESH','9876500001'),('${ids.admin}','Admin',true,'A',null),('${ids.gm}','warehouse',true,'GM',null),('${ids.gate}','warehouse',true,'GATE',null),('${ids.sales}','sales',true,'S',null);
INSERT INTO public.lwb_customer_master VALUES ('C1','FAR PARTY','Surat','Road 1','9800000001',21.10,72.0),('C2','NEAR PARTY','Surat','Road 2','9800000002',21.01,72.0),('C3','NO PIN PARTY','Surat','Road 3',null,null,null);
INSERT INTO public.orders VALUES ('${A}','PO-1','FAR PARTY','loaded'),('${B}','PO-2','NEAR PARTY','loaded'),('${C}','PO-3','NO PIN PARTY','invoiced'),('${OLD}','PO-OLD','NEAR PARTY','loaded');
INSERT INTO public.order_items VALUES ('${A}',10,100),('${B}',5,200),('${C}',2,50);
INSERT INTO public.dispatch_assignments(order_id, vehicle_no, driver_mobile, loading_completed_at) VALUES
 ('${C}','GJ05 CY 1702','+91 98765 00001', now() - interval '3 hours'),('${A}','GJ05 CY 1702','9876500001', now() - interval '2 hours'),
 ('${B}','GJ05 CY 1702','9876500001', now() - interval '1 hour'),('${OLD}','GJ05 CY 1702','9876500001', now() - interval '5 days');
`);
await db.exec(await readFile(new URL("../../lwb_driver_trip_setup.sql", import.meta.url), "utf8"));
await db.exec(await readFile(new URL("../../lwb_driver_trip_setup.sql", import.meta.url), "utf8"));   // safe to run again

const as = async who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || ""]);
async function call(q, args = []) { await db.exec("SET ROLE authenticated"); try { return (await db.query(q, args)).rows } finally { await db.exec("RESET ROLE") } }
const one = async (q, a) => (await call(q, a))[0].j;
let tripId;

test("driver gets a READY trip: nearest pinned first, no pin last, old load left out", async () => {
  await as("sales"); await assert.rejects(call("select lwb_dtrip_my()"), /Driver login only/);
  await as("drv");
  const r = await one("select lwb_dtrip_my() j");
  assert.equal(r.trip.status, "READY"); tripId = r.trip.id;
  assert.deepEqual(r.trip.stops.map(s => s.order_no), ["PO-2", "PO-1", "PO-3"]);
  assert.equal(r.trip.stops[0].mobile, "9800000002"); assert.equal(r.trip.stops[2].mobile, null);
  assert.equal(r.trip.stops[1].value, 1000);
  assert.equal(r.godown.radius_m, 300);
  assert.equal((await one("select lwb_dtrip_my() j")).trip.id, tripId);   // same trip again
});

test("gate OTP: only the gate holder / Admin gives it; wrong code counted; right code starts", async () => {
  await as("drv"); await assert.rejects(call("select lwb_dtrip_start('1111')"), /Ask the gate/);
  await as("gm"); await assert.rejects(call("select lwb_dtrip_gate_code($1)", [tripId]), /gate duty holder/);
  const live = await one("select lwb_dtrip_live() j");
  assert.equal(live.trips.length, 1); assert.equal(live.can_admin, false);
  await as("gate"); const g = await one("select lwb_dtrip_gate_code($1) j", [tripId]);
  assert.match(g.code, /^\d{4}$/);
  await as("drv");
  const bad = await one("select lwb_dtrip_start($1) j", [g.code === "0000" ? "0001" : "0000"]);
  assert.equal(bad.ok, false);
  const ok = await one("select lwb_dtrip_start($1, 21.0, 72.0) j", [g.code]);
  assert.equal(ok.ok, true); assert.equal(ok.trip.status, "STARTED");
  const bells = (await db.query("select count(*)::int n from erp_notifications where notification_type='TRIP_START'")).rows[0].n;
  assert.equal(bells, 3);   // admin + 2 godown managers
});

test("all delivered -> RETURNING; phone far = not closed; inside circle = CLOSED", async () => {
  await db.exec(`insert into lwb_delivery_reports(order_id, delivery_status) values ('${A}','DELIVERED'),('${B}','DELIVERED'); insert into lwb_admin_order_marks values ('${C}','DELIVERED')`);
  await as("drv");
  const r = await one("select lwb_dtrip_my() j");
  assert.equal(r.trip.status, "RETURNING");
  assert.equal((await one("select lwb_dtrip_back(21.05, 72.0) j")).ok, false);
  const b = await one("select lwb_dtrip_back(21.001, 72.0) j");
  assert.equal(b.ok, true); assert.equal(b.trip.status, "CLOSED"); assert.equal(b.trip.close_how, "PHONE");
  const after = await one("select lwb_dtrip_my() j");
  assert.equal(after.trip, null); assert.equal(after.last.id, tripId);
});

test("vehicle GPS BACK_GODOWN closes a returning trip; Admin can start without OTP", async () => {
  await db.exec(`insert into orders values ('10000000-0000-4000-8000-000000000005','PO-5','NEAR PARTY','loaded'); insert into dispatch_assignments(order_id, vehicle_no, driver_mobile) values ('10000000-0000-4000-8000-000000000005','GJ05CY1702','9876500001')`);
  await as("drv"); const t = (await one("select lwb_dtrip_my() j")).trip;
  assert.equal(t.status, "READY"); assert.equal(t.stops.length, 1);
  await as("gm"); await assert.rejects(call("select lwb_dtrip_admin($1,'START')", [t.id]), /Admin only/);
  await as("admin"); assert.equal((await one("select lwb_dtrip_admin($1,'START') j", [t.id])).status, "STARTED");
  await db.exec("insert into lwb_gps_events(vehicle_key, kind) values ('GJ05CY1702','BACK_GODOWN')");
  assert.equal((await db.query("select status from lwb_dtrip where id=$1", [t.id])).rows[0].status, "STARTED");   // stop not done: stays
  await db.exec(`insert into lwb_delivery_reports(order_id, delivery_status) values ('10000000-0000-4000-8000-000000000005','DELIVERED')`);
  await db.exec("insert into lwb_gps_events(vehicle_key, kind) values ('GJ05CY1702','BACK_GODOWN')");
  const x = (await db.query("select status, close_how from lwb_dtrip where id=$1", [t.id])).rows[0];
  assert.equal(x.status, "CLOSED"); assert.equal(x.close_how, "GPS");
});

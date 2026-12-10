// lwb_driver_reached_setup.sql on PGlite: driver taps Reached -> saved, empty party pin set, trip event + bell.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const ids = { drv: "00000000-0000-4000-8000-000000000009", admin: "00000000-0000-4000-8000-000000000001", tr: "00000000-0000-4000-8000-000000000002", sales: "00000000-0000-4000-8000-000000000003", transport: "00000000-0000-4000-8000-000000000004" };
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE SCHEMA extensions;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
CREATE TABLE public.user_profiles(id uuid primary key, role text, active boolean, full_name text);
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text, status text, order_date date default current_date);
CREATE TABLE public.dispatch_assignments(id uuid primary key default gen_random_uuid(), order_id uuid, vehicle_no text, loading_completed_at timestamptz default now());
CREATE TABLE public.lwb_delivery_reports(id uuid primary key default gen_random_uuid(), order_id uuid unique, delivery_status text, reported_at timestamptz);
CREATE TABLE public.lwb_customer_master(customer_code text, customer_name text, city text, geo_lat double precision, geo_lng double precision, geo_set_at timestamptz);
CREATE TABLE public.lwb_vehicles(id uuid primary key default gen_random_uuid(), vehicle_no text, vehicle_type text, ownership text default 'OWN', is_active boolean default true);
CREATE TABLE public.lwb_drivers(id uuid primary key default gen_random_uuid(), driver_name text, mobile text, default_vehicle_id uuid, is_active boolean default true, updated_at timestamptz default now());
CREATE TABLE public.lwb_tracking_settings(id int primary key, godown_lat double precision, godown_lng double precision, godown_radius_m int);
INSERT INTO public.lwb_tracking_settings VALUES (1, 21.0, 72.0, 200);
CREATE FUNCTION public.lwb_geo_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $$ SELECT 2*6371000*asin(least(1,sqrt(power(sin(radians(lat2-lat1)/2),2)+cos(radians(lat1))*cos(radians(lat2))*power(sin(radians(lng2-lng1)/2),2)))) $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
INSERT INTO public.user_profiles VALUES ('00000000-0000-4000-8000-000000000009','driver',true,'D'),('${ids.admin}','Admin',true,'A'),('${ids.tr}','Warehouse',true,'GM'),('00000000-0000-4000-8000-000000000004','transport',true,'TR'),('${ids.sales}','sales',true,'S');
INSERT INTO public.lwb_vehicles(vehicle_no) VALUES ('GJ05CY1702');
INSERT INTO public.lwb_customer_master VALUES ('C1','Party A','Surat',21.045,72.0),('C2','Party B','Surat',null,null);
INSERT INTO public.orders VALUES ('10000000-0000-4000-8000-000000000001','PO-1','Party A','loaded'),('10000000-0000-4000-8000-000000000002','PO-2','Party B','invoiced');
INSERT INTO public.dispatch_assignments(order_id, vehicle_no) VALUES ('10000000-0000-4000-8000-000000000001','GJ05 CY 1702'),('10000000-0000-4000-8000-000000000002','GJ05CY1702');
CREATE FUNCTION public.lwb_driver_list_delivery_orders() RETURNS SETOF jsonb LANGUAGE sql SECURITY DEFINER AS $$
  SELECT jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'party_name', o.customer_name, 'vehicle_no', a.vehicle_no)
  FROM public.orders o JOIN public.dispatch_assignments a ON a.order_id = o.id
  WHERE auth.uid() = '00000000-0000-4000-8000-000000000009' $$;
`);
for (const f of ["lwb_gps_tracker_setup.sql", "lwb_gps_history_setup.sql", "lwb_gps_trip_events_setup.sql", "lwb_driver_reached_setup.sql", "lwb_driver_reached_setup.sql"])
  await db.exec(await readFile(new URL("../../" + f, import.meta.url), "utf8"));

const as = async who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || ""]);
async function call(q, args = []) { await db.exec("SET ROLE authenticated"); try { return (await db.query(q, args)).rows } finally { await db.exec("RESET ROLE") } }
const A = "10000000-0000-4000-8000-000000000001", B = "10000000-0000-4000-8000-000000000002";

test("only the driver, only his own order, and a real location", async () => {
  await as("tr");
  await assert.rejects(call("select lwb_driver_reached($1,21.1,72.1,10)", [A]), /Only the driver/);
  await as("drv");
  await assert.rejects(call("select lwb_driver_reached($1,0,0,10)", [A]), /location not found/);
  await assert.rejects(call("select lwb_driver_reached($1,21.1,72.1,10)", ["10000000-0000-4000-8000-0000000000ff"]), /not in your delivery list/);
});

test("party without pin gets pinned; pinned party is not moved, far tap is flagged; event + bell once", async () => {
  await as("drv");
  const b = (await call("select lwb_driver_reached($1,21.2,72.3,20) j", [B]))[0].j;
  assert.equal(b.pinned, true);
  const pb = (await db.query("select geo_lat, geo_lng from lwb_customer_master where customer_name='Party B'")).rows[0];
  assert.equal(pb.geo_lat, 21.2); assert.equal(pb.geo_lng, 72.3);
  const a = (await call("select lwb_driver_reached($1,21.06,72.0,20) j", [A]))[0].j;   // Party A pin 21.045: ~1.7 km away
  assert.equal(a.pinned, false); assert.ok(a.far_m > 1500 && a.far_m < 1800, "far " + a.far_m);
  const pa = (await db.query("select geo_lat from lwb_customer_master where customer_name='Party A'")).rows[0];
  assert.equal(pa.geo_lat, 21.045);
  await call("select lwb_driver_reached($1,21.2,72.3,20)", [B]);                          // second tap: no new event
  const ev = (await db.query("select order_no, source from lwb_gps_events where kind='REACHED_PARTY' order by id")).rows;
  assert.deepEqual(ev.map(e => e.order_no), ["PO-2", "PO-1"]); assert.equal(ev[0].source, "driver");
  const bl = (await db.query("select title, message, user_id from erp_notifications where notification_type='GPS_REACHED'")).rows;
  assert.equal(bl.length, 4);                                                              // 2 parties x admin + godown manager
  assert.ok(bl.some(x => /party location saved/.test(x.message)));
  assert.ok(bl.some(x => /m away from the party pin/.test(x.message)));
  const mine = (await call("select lwb_driver_my_reached() j"))[0].j;
  assert.equal(mine.length, 2);
  await as("tr"); assert.equal((await call("select lwb_driver_my_reached() j"))[0].j.length, 0);
});

test("weak phone fix (accuracy 400 m) does not set a pin", async () => {
  await db.exec("insert into lwb_customer_master values ('C3','Party C','Surat',null,null,null); insert into orders values ('10000000-0000-4000-8000-000000000003','PO-3','Party C','loaded'); insert into dispatch_assignments(order_id, vehicle_no) values ('10000000-0000-4000-8000-000000000003','GJ05CY1702')");
  await as("drv");
  const c = (await call("select lwb_driver_reached($1,21.3,72.3,400) j", ["10000000-0000-4000-8000-000000000003"]))[0].j;
  assert.equal(c.pinned, false);
  assert.equal((await db.query("select geo_lat from lwb_customer_master where customer_name='Party C'")).rows[0].geo_lat, null);
});

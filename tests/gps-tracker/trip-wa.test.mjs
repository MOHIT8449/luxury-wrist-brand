// lwb_driver_trip_wa_setup.sql on PGlite: vehicle leaves godown -> one WhatsApp per loaded PO to its driver; Admin test.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const ids = { admin: "00000000-0000-4000-8000-000000000001", gm: "00000000-0000-4000-8000-000000000002", nomob: "00000000-0000-4000-8000-000000000005" };
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE SCHEMA net;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE net.calls(id serial, url text, body jsonb, headers jsonb);
CREATE FUNCTION net.http_post(url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds integer) RETURNS bigint LANGUAGE sql AS
  $$ INSERT INTO net.calls(url, body, headers) VALUES (url, body, headers) RETURNING id $$;
CREATE TABLE public.lwb_wa_seen(msg_id text primary key, mobile text, at timestamptz default now());
CREATE TABLE public.lwb_daily_wa_config(id int primary key, project_url text, webhook_secret text);
INSERT INTO public.lwb_daily_wa_config VALUES (1, 'https://x.supabase.co', 'sec');
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
CREATE TABLE public.user_profiles(id uuid primary key, role text, active boolean, full_name text, mobile text);
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text, status text, order_date date default current_date, created_at timestamptz default now());
CREATE TABLE public.order_items(order_id uuid, ordered_qty numeric, approved_qty numeric);
CREATE TABLE public.dispatch_assignments(id uuid primary key default gen_random_uuid(), order_id uuid, vehicle_no text, driver_name text, driver_mobile text, loading_completed_at timestamptz default now());
CREATE TABLE public.lwb_delivery_reports(id uuid primary key default gen_random_uuid(), order_id uuid unique, delivery_status text, reported_at timestamptz);
CREATE TABLE public.lwb_customer_master(customer_code text, customer_name text, city text, geo_lat double precision, geo_lng double precision);
CREATE TABLE public.lwb_vehicles(id uuid primary key default gen_random_uuid(), vehicle_no text, vehicle_type text, ownership text default 'OWN', is_active boolean default true);
CREATE TABLE public.lwb_drivers(id uuid primary key default gen_random_uuid(), driver_name text, mobile text, default_vehicle_id uuid, is_active boolean default true, updated_at timestamptz default now());
CREATE TABLE public.lwb_tracking_settings(id int primary key, godown_lat double precision, godown_lng double precision, godown_radius_m int);
INSERT INTO public.lwb_tracking_settings VALUES (1, 21.0, 72.0, 200);
CREATE FUNCTION public.lwb_geo_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $$ SELECT 2*6371000*asin(least(1,sqrt(power(sin(radians(lat2-lat1)/2),2)+cos(radians(lat1))*cos(radians(lat2))*power(sin(radians(lng2-lng1)/2),2)))) $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
INSERT INTO public.user_profiles VALUES ('${ids.admin}','Admin',true,'Mohit','+91 98250 12345'),('${ids.gm}','warehouse',true,'GM','9999999999'),('${ids.nomob}','admin',true,'A2',null);
INSERT INTO public.lwb_customer_master VALUES ('C1','Party A','Surat',21.045,72.0),('C2','Party B','Surat',null,null);
INSERT INTO public.orders(id,order_no,customer_name,status) VALUES
 ('10000000-0000-4000-8000-000000000001','PO-1','Party A','loaded'),
 ('10000000-0000-4000-8000-000000000002','PO-2','Party B','invoiced'),
 ('10000000-0000-4000-8000-000000000003','PO-3','Party B','loaded'),
 ('10000000-0000-4000-8000-000000000004','PO-4','Party B','loaded');
INSERT INTO public.order_items VALUES ('10000000-0000-4000-8000-000000000001',10,8),('10000000-0000-4000-8000-000000000001',5,null);
INSERT INTO public.dispatch_assignments(order_id, vehicle_no, driver_name, driver_mobile) VALUES
 ('10000000-0000-4000-8000-000000000001','GJ05 CY 1702','Ramesh','98765 43210'),
 ('10000000-0000-4000-8000-000000000002','GJ05CY1702','Ramesh','9876543210'),
 ('10000000-0000-4000-8000-000000000003','GJ05CY1702','NoPhone',null),
 ('10000000-0000-4000-8000-000000000004','GJ05AB0001','Other','9876500000');
INSERT INTO public.lwb_delivery_reports(order_id, delivery_status) VALUES ('10000000-0000-4000-8000-000000000002','DELIVERED');
`);
for (const f of ["lwb_gps_tracker_setup.sql", "lwb_gps_history_setup.sql", "lwb_gps_trip_events_setup.sql", "lwb_driver_trip_wa_setup.sql", "lwb_driver_trip_wa_status_setup.sql", "lwb_driver_trip_wa_setup.sql", "lwb_driver_trip_wa_status_setup.sql"])
  await db.exec(await readFile(new URL("../../" + f, import.meta.url), "utf8"));

const as = async who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || ""]);
async function call(q, args = []) { await db.exec("SET ROLE authenticated"); try { return (await db.query(q, args)).rows } finally { await db.exec("RESET ROLE") } }
const calls = async () => (await db.query("select url, body, headers from net.calls order by id")).rows;

test("message has PO, party, vehicle, cases and party map", async () => {
  const m = (await db.query("select lwb_trip_wa_msg('10000000-0000-4000-8000-000000000001') j")).rows[0].j;
  assert.equal(m.order_no, "PO-1"); assert.equal(m.party, "Party A"); assert.equal(m.vehicle, "GJ05CY1702");
  assert.equal(m.cases, "13"); assert.equal(m.map, "https://maps.google.com/?q=21.045000,72.000000");
});

test("left godown: one WhatsApp per undelivered loaded PO with a driver mobile, only once", async () => {
  await db.exec("insert into lwb_gps_events(vehicle_key, at, kind) values ('GJ05CY1702', now(), 'LEFT_GODOWN')");
  let c = await calls();
  assert.equal(c.length, 1);
  assert.equal(c[0].url, "https://x.supabase.co/functions/v1/lwb-driver-trip-wa");
  assert.equal(c[0].headers["x-lwb-wa-secret"], "sec");
  assert.equal(c[0].body.template, "lwb_driver_out_for_delivery");
  const msgs = c[0].body.messages;
  assert.equal(msgs.length, 1);                       // PO-2 delivered, PO-3 no mobile, PO-4 other vehicle
  assert.equal(msgs[0].order_no, "PO-1"); assert.equal(msgs[0].to, "919876543210"); assert.equal(msgs[0].test, false);
  assert.equal(msgs[0].driver_mobile, undefined);
  await db.exec("insert into lwb_gps_events(vehicle_key, at, kind) values ('GJ05CY1702', now(), 'LEFT_GODOWN')");   // second round
  assert.equal((await calls()).length, 1);
  await db.exec("insert into lwb_gps_events(vehicle_key, at, kind) values ('GJ05AB0001', now(), 'REACHED_PARTY')");
  assert.equal((await calls()).length, 1);
  const log = (await db.query("select order_no, mobile, status, test from lwb_trip_wa_log")).rows;
  assert.deepEqual(log, [{ order_no: "PO-1", mobile: "3210", status: "QUEUED", test: false }]);
});

test("Edge Function marks the result", async () => {
  const id = (await db.query("select id from lwb_trip_wa_log where order_no='PO-1'")).rows[0].id;
  await db.query("select lwb_trip_wa_mark($1, false, 'template', null, 'not approved')", [id]);
  assert.equal((await db.query("select status, error from lwb_trip_wa_log where id=$1", [id])).rows[0].status, "FAILED");
  await as("admin"); await assert.rejects(call("select lwb_trip_wa_mark(1, true)"), /permission denied/);
});

test("Admin test goes to his Login Mobile; others cannot", async () => {
  await as("gm"); await assert.rejects(call("select lwb_trip_wa_test()"), /Only Admin/);
  await assert.rejects(call("select lwb_trip_wa_last()"), /Only Admin/);
  await as("nomob"); await assert.rejects(call("select lwb_trip_wa_test()"), /no Login Mobile/);
  await as("admin");
  const r = (await call("select lwb_trip_wa_test() j"))[0].j;
  assert.equal(r.mobile, "2345");
  const last = (await calls()).at(-1).body.messages[0];
  assert.equal(last.to, "919825012345"); assert.equal(last.test, true);
  const rows = (await call("select lwb_trip_wa_last() j"))[0].j;
  assert.equal(rows[0].id, r.id); assert.equal(rows[0].test, true); assert.equal(rows[0].name, "Mohit (test)");
  await call("select lwb_trip_wa_test()");          // tests can repeat (not once-only)
  assert.equal((await call("select lwb_trip_wa_last() j"))[0].j.length, 3);  // + 1 real send earlier
});

test("test send knows the 24 h window; webhook writes delivered / failed", async () => {
  await as("admin");
  let r = (await call("select lwb_trip_wa_test() j"))[0].j;
  assert.equal(r.window, false); assert.equal((await calls()).at(-1).body.messages[0].window, false);
  await db.exec("insert into lwb_wa_seen values ('wamid.in1', '9825012345', now() - interval '2 hours')");
  r = (await call("select lwb_trip_wa_test() j"))[0].j;
  assert.equal(r.window, true); assert.equal((await calls()).at(-1).body.messages[0].window, true);
  await db.query("select lwb_trip_wa_mark($1, true, 'text', 'wamid.out1', null)", [r.id]);
  await db.query("select lwb_trip_wa_status('wamid.out1', 'read', null)");
  await db.query("select lwb_trip_wa_status('wamid.out1', 'delivered', null)");     // late delivered keeps read
  let row = (await call("select lwb_trip_wa_last() j"))[0].j[0];
  assert.equal(row.status, "SENT"); assert.equal(row.wa_status, "read"); assert.equal(row.window, true);
  await db.query("select lwb_trip_wa_status('wamid.out1', 'failed', '131047: Re-engagement message')");
  row = (await call("select lwb_trip_wa_last() j"))[0].j[0];
  assert.equal(row.status, "FAILED"); assert.match(row.error, /131047/);
  await assert.rejects(call("select lwb_trip_wa_status('x', 'read')"), /permission denied/);
});

// lwb_trip_start_at_gate_setup.sql on PGlite (TEMPORARY, 21 Dec 2026): Out for delivery at the gate starts the trip, no OTP.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const ids = { drv: "00000000-0000-4000-8000-000000000009", drv2: "00000000-0000-4000-8000-000000000008", admin: "00000000-0000-4000-8000-000000000001", gm: "00000000-0000-4000-8000-000000000002", sales: "00000000-0000-4000-8000-000000000003" };
const A = "10000000-0000-4000-8000-000000000001", B = "10000000-0000-4000-8000-000000000002", OLDA = "10000000-0000-4000-8000-000000000006", OLDB = "10000000-0000-4000-8000-000000000007";
const P1 = "20000000-0000-4000-8000-000000000001", P2 = "20000000-0000-4000-8000-000000000002", P3 = "20000000-0000-4000-8000-000000000003";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE storage.objects(id bigserial primary key, bucket_id text, name text, owner_id text default auth.uid()::text);
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
CREATE FUNCTION storage.filename(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name,'/'))[array_length(string_to_array(name,'/'),1)] $$;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
CREATE TABLE public.user_profiles(id uuid primary key, role text, active boolean, full_name text, mobile text);
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text, status text, order_date date default current_date);
CREATE TABLE public.order_items(order_id uuid, sku_name text, loaded_qty numeric, rate numeric);
CREATE TABLE public.dispatch_assignments(id uuid primary key default gen_random_uuid(), order_id uuid, vehicle_no text, driver_mobile text, loading_completed_at timestamptz default now());
CREATE TABLE public.lwb_delivery_reports(id uuid primary key default gen_random_uuid(), order_id uuid unique, delivery_status text, reported_at timestamptz default now(), cash_reported numeric, payment_mode text,
  cash_amount numeric, online_amount numeric, online_mode text, office_received boolean not null default false);
CREATE TABLE public.lwb_driver_delivery_returns(id uuid primary key default gen_random_uuid(), order_id uuid, status text not null default 'PENDING_OFFICE');
CREATE TABLE public.lwb_driver_delivery_return_items(id uuid primary key default gen_random_uuid(), return_id uuid, qty_cases numeric, return_amount numeric);
CREATE TABLE public.lwb_admin_order_marks(order_id uuid, kind text);
CREATE TABLE public.lwb_customer_master(id uuid primary key, customer_code text, customer_name text, city text, area text, billing_address text, mobile text, is_active boolean default true, merged_into uuid,
  geo_lat double precision, geo_lng double precision, geo_set_at timestamptz);
CREATE TABLE public.lwb_tracking_settings(id int primary key, godown_lat double precision, godown_lng double precision, godown_radius_m int, godown_address text);
CREATE TABLE public.lwb_staff_location(user_id uuid primary key, lat double precision, lng double precision, speed_kmph real, updated_at timestamptz default now());
CREATE TABLE public.lwb_driver_reached(order_id uuid primary key, driver_id uuid, at timestamptz default now(), lat double precision, lng double precision, accuracy_m numeric, party_name text, vehicle_key text, pinned boolean default false, far_m int);
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key, out_at timestamptz default now(), out_by uuid, out_by_name text);
CREATE TABLE public.lwb_gps_events(id bigserial primary key, vehicle_key text, at timestamptz default now(), kind text);
-- Like the live driver guard: a driver cannot read orders / dispatch_assignments directly.
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY; ALTER TABLE public.dispatch_assignments ENABLE ROW LEVEL SECURITY; ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.lwb_pay_hide(id int primary key, is_on boolean);
CREATE FUNCTION public.lwb_pay_hidden() RETURNS boolean LANGUAGE sql AS $$ SELECT coalesce((SELECT is_on FROM public.lwb_pay_hide WHERE id = 1), false) $$;
CREATE FUNCTION public.lwb_gate_is_holder(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p = '${ids.admin}'::uuid $$;
CREATE FUNCTION public.lwb_gate_can(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p = '${ids.admin}'::uuid $$;
CREATE FUNCTION public.lwb_geo_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $$ SELECT 2*6371000*asin(least(1,sqrt(power(sin(radians(lat2-lat1)/2),2)+cos(radians(lat1))*cos(radians(lat2))*power(sin(radians(lng2-lng1)/2),2)))) $$;
CREATE FUNCTION public.lwb_driver_phone_matches(a text, b text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT right(regexp_replace(coalesce(a,''),'\\D','','g'),10) = right(regexp_replace(coalesce(b,''),'\\D','','g'),10) AND coalesce(a,'') <> '' $$;
GRANT USAGE ON SCHEMA public, auth, storage TO authenticated, anon;
GRANT SELECT, INSERT ON storage.objects TO authenticated; GRANT USAGE ON SEQUENCE storage.objects_id_seq TO authenticated;
GRANT SELECT ON public.orders, public.dispatch_assignments, public.user_profiles, public.lwb_customer_master TO authenticated;
GRANT UPDATE ON public.lwb_customer_master TO authenticated;
CREATE POLICY own_profile ON public.user_profiles FOR SELECT TO authenticated USING (id = auth.uid());
INSERT INTO public.lwb_tracking_settings VALUES (1, 21.0, 72.0, 50, 'Godown');
INSERT INTO public.user_profiles VALUES ('${ids.drv}','driver',true,'DIVYESH','9876500001'),('${ids.drv2}','driver',true,'UMESH','9876500002'),
 ('${ids.admin}','Admin',true,'A',null),('${ids.gm}','warehouse',true,'GM',null),('${ids.sales}','sales',true,'S',null);
INSERT INTO public.lwb_customer_master(id, customer_code, customer_name, city, billing_address, mobile, geo_lat, geo_lng) VALUES
 ('${P1}','C1','FAR PARTY','Surat','Road 1','9800000001',21.10,72.0),('${P2}','C2','NEAR PARTY','Surat','Road 2','9800000002',null,null),
 ('${P3}','C3','OLD PARTY','Surat','Road 3',null,null,null);
INSERT INTO public.orders VALUES ('${A}','PO-1','FAR PARTY','loaded'),('${B}','PO-2','NEAR PARTY','invoiced'),
 ('${OLDA}','PO-OA','OLD PARTY','dispatched'),('${OLDB}','PO-OB','OLD PARTY','dispatched');
INSERT INTO public.order_items VALUES ('${A}','LWB PREMIUM 1L',10,100),('${A}','LWB 500ML',4,60),('${A}','NOT LOADED',0,10),('${B}','LWB 250ML',5,200);
INSERT INTO public.dispatch_assignments(order_id, vehicle_no, driver_mobile, loading_completed_at) VALUES
 ('${A}','GJ05 CY 1702','9876500001', now() - interval '2 hours'),('${B}','GJ05 CY 1702','9876500001', now() - interval '1 hour'),
 ('${OLDA}','GJ05 CY 3870','9876500002', now() - interval '2 days'),('${OLDB}','GJ05 CY 3870','9876500002', now() - interval '2 days');
`);
for (const f of ["lwb_driver_trip_setup.sql", "lwb_driver_trip_phone_only.sql", "lwb_driver_trip_fixes_setup.sql", "lwb_driver_trip_v2_setup.sql", "lwb_trip_start_at_gate_setup.sql", "lwb_trip_start_at_gate_setup.sql"])
  await db.exec(await readFile(new URL("../../" + f, import.meta.url), "utf8"));   // gate file twice: safe to run again

const as = async who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || ""]);
async function call(q, args = []) { await db.exec("SET ROLE authenticated"); try { return (await db.query(q, args)).rows } finally { await db.exec("RESET ROLE") } }
const trip = async name => (await db.query("select id, status, start_how from lwb_dtrip where driver_name=$1 and status<>'CANCELLED' order by id desc limit 1", [name])).rows[0];

test("a waiting trip starts when its PO goes Out for delivery (no OTP)", async () => {
  await as("drv"); await call("select lwb_dtrip_my()");
  assert.equal((await trip("DIVYESH")).status, "READY");
  await db.exec(`insert into lwb_po_out_delivery(order_id, out_by_name) values ('${A}','GATE')`);
  const t = await trip("DIVYESH");
  assert.deepEqual([t.status, t.start_how], ["STARTED", "GATE"]);
  const bell = (await db.query("select message from erp_notifications where notification_type='TRIP_START' order by id desc limit 1")).rows[0];
  assert.match(bell.message, /no OTP/);
});

test("a trip made after the gate-out starts at once; a driver with no app login changes nothing", async () => {
  await db.exec(`update lwb_dtrip set status='CANCELLED'; insert into orders values ('10000000-0000-4000-8000-000000000011','PO-11','FAR PARTY','loaded'),('10000000-0000-4000-8000-000000000012','PO-12','NEAR PARTY','loaded');
    insert into dispatch_assignments(order_id, vehicle_no, driver_mobile) values ('10000000-0000-4000-8000-000000000011','GJ05CY3870','9876500002'),('10000000-0000-4000-8000-000000000012','GJ19Y9416','8421173309');
    insert into lwb_po_out_delivery(order_id) values ('10000000-0000-4000-8000-000000000011'),('10000000-0000-4000-8000-000000000012')`);
  const t = await trip("UMESH");
  assert.deepEqual([t.status, t.start_how], ["STARTED", "GATE"]);
  assert.equal((await db.query("select count(*)::int n from lwb_dtrip where '10000000-0000-4000-8000-000000000012' = any(stops)")).rows[0].n, 0);
});

test("switched off: the trip waits for the gate OTP again", async () => {
  await db.exec(`update lwb_dtrip set status='CANCELLED'; update lwb_trip_gate_settings set auto_start=false;
    insert into orders values ('10000000-0000-4000-8000-000000000013','PO-13','FAR PARTY','loaded');
    insert into dispatch_assignments(order_id, vehicle_no, driver_mobile) values ('10000000-0000-4000-8000-000000000013','GJ05CY1702','9876500001');
    delete from lwb_delivery_reports; insert into lwb_delivery_reports(order_id, delivery_status) values ('${A}','DELIVERED'),('${B}','DELIVERED');
    insert into lwb_po_out_delivery(order_id) values ('10000000-0000-4000-8000-000000000013')`);
  await as("drv"); await call("select lwb_dtrip_my()");
  assert.equal((await trip("DIVYESH")).status, "READY");
});

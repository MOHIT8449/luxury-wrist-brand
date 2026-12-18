// lwb_driver_trip_v2_setup.sql on PGlite: old trips close at day end, load check (goods + photo),
// POD / load photo upload rules, party pin log / list / reset / move.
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
for (const f of ["lwb_driver_trip_setup.sql", "lwb_driver_trip_phone_only.sql", "lwb_driver_trip_fixes_setup.sql", "lwb_driver_trip_v2_setup.sql", "lwb_driver_trip_v2_setup.sql"])
  await db.exec(await readFile(new URL("../../" + f, import.meta.url), "utf8"));   // v2 twice: safe to run again

const as = async who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || ""]);
async function call(q, args = []) { await db.exec("SET ROLE authenticated"); try { return (await db.query(q, args)).rows } finally { await db.exec("RESET ROLE") } }
const one = async (q, a) => (await call(q, a))[0].j;
let tripId;

test("a trip left on the road from an earlier day closes by itself; the driver gets today's trip", async () => {
  // UMESH: trip of 2 days ago, one stop delivered, one not.
  await db.exec(`insert into lwb_dtrip(day, driver_id, driver_name, vehicle_no, status, stops, started_at, created_at)
    values (current_date - 2, '${ids.drv2}', 'UMESH', 'GJ05CY3870', 'STARTED', array['${OLDA}','${OLDB}']::uuid[], now() - interval '2 days', now() - interval '2 days');
    insert into lwb_delivery_reports(order_id, delivery_status) values ('${OLDA}','DELIVERED')`);
  await as("drv2");
  const r = await one("select lwb_dtrip_my() j");
  const old = (await db.query("select status, close_how from lwb_dtrip where driver_name='UMESH' order by id limit 1")).rows[0];
  assert.deepEqual(old, { status: "CLOSED", close_how: "DAY_END" });
  const bell = (await db.query("select title, message from erp_notifications where notification_type='TRIP_AUTO_CLOSE' limit 1")).rows[0];
  assert.match(bell.title, /closed \(day over\)/); assert.match(bell.message, /1 of 2 stops have no delivery entry/);
  // The PO with no delivery entry (still dispatched, loaded 2 days ago) goes on today's new trip.
  assert.equal(r.trip.status, "READY"); assert.deepEqual(r.trip.stops.map(s => s.order_no), ["PO-OB"]);
});

test("a trip started today is not closed", async () => {
  await db.exec("update lwb_dtrip set status='STARTED', started_at = now() - interval '1 hour' where driver_name='UMESH' and status='READY'");
  await as("drv2"); await one("select lwb_dtrip_my() j");
  assert.equal((await db.query("select count(*)::int n from lwb_dtrip where driver_name='UMESH' and status='STARTED'")).rows[0].n, 1);
  await db.exec("update lwb_dtrip set status='CANCELLED' where driver_name='UMESH' and status='STARTED'");
});

test("driver sees the goods per stop (loaded SKUs only); others cannot", async () => {
  await as("sales"); await assert.rejects(call("select lwb_dtrip_goods()"), /Driver login only/);
  await as("drv");
  const t = (await one("select lwb_dtrip_my() j")).trip; tripId = t.id;
  assert.equal(t.status, "READY"); assert.equal(t.load_ok_at, null);
  const g = await one("select lwb_dtrip_goods() j");
  assert.equal(g.trip_id, tripId);
  const a = g.stops.find(s => s.order_id === A);
  assert.deepEqual(a.items, [{ sku: "LWB 500ML", cases: 4 }, { sku: "LWB PREMIUM 1L", cases: 10 }]);
});

test("load photo: own trip folder only; load check saved; a new load asks again", async () => {
  await as("drv");
  const path = `${ids.drv}/trip-${tripId}/load-abc12345.jpg`;
  await assert.rejects(call("insert into storage.objects(bucket_id, name) values ('lwb-delivery-pod', $1)", [`${ids.drv}/trip-999/load-abc12345.jpg`]), /row-level security/);
  await assert.rejects(call("insert into storage.objects(bucket_id, name) values ('lwb-delivery-pod', $1)", [`${ids.drv2}/trip-${tripId}/load-abc12345.jpg`]), /row-level security/);
  await call("insert into storage.objects(bucket_id, name) values ('lwb-delivery-pod', $1)", [path]);
  await assert.rejects(call("select lwb_dtrip_load_check($1)", [`${ids.drv}/trip-999/load-abc12345.jpg`]), /photo of the loaded vehicle again/);
  await assert.rejects(call("select lwb_dtrip_load_check($1)", [`${ids.drv}/trip-${tripId}/load-zz999999.jpg`]), /photo was not uploaded/);
  const t = await one("select lwb_dtrip_load_check($1) j", [path]);
  assert.ok(t.load_ok_at); assert.equal(t.load_photo, path);
  // same goods: check stays
  assert.ok((await one("select lwb_dtrip_my() j")).trip.load_ok_at);
  // one more PO loaded on the vehicle: check again
  await db.exec(`insert into orders values ('10000000-0000-4000-8000-000000000009','PO-9','NEAR PARTY','loaded'); insert into dispatch_assignments(order_id, vehicle_no, driver_mobile) values ('10000000-0000-4000-8000-000000000009','GJ05CY1702','9876500001')`);
  const t2 = (await one("select lwb_dtrip_my() j")).trip;
  assert.equal(t2.stops.length, 3); assert.equal(t2.load_ok_at, null);
});

test("shop photo (POD) upload works for the driver's own loaded / invoiced / dispatched order only", async () => {
  await as("drv");
  await call("insert into storage.objects(bucket_id, name) values ('lwb-delivery-pod', $1)", [`${ids.drv}/${B}/pod-1.jpg`]);
  await assert.rejects(call("insert into storage.objects(bucket_id, name) values ('lwb-delivery-pod', $1)", [`${ids.drv}/${OLDA}/pod-1.jpg`]), /row-level security/);   // UMESH's order
  await assert.rejects(call("insert into storage.objects(bucket_id, name) values ('lwb-delivery-pod', $1)", [`${ids.drv2}/${B}/pod-1.jpg`]), /row-level security/);   // other folder
});

test("party pins: log of who set it, list, far Reached point, reset and move", async () => {
  // Driver's Reached pins the empty party (like lwb_driver_reached does).
  await as("drv"); await db.exec("SET ROLE authenticated");
  try { await db.query(`update lwb_customer_master set geo_lat = 21.02, geo_lng = 72.01, geo_set_at = now() where id = '${P2}'`) } finally { await db.exec("RESET ROLE") }
  const log = (await db.query("select how, by_id from lwb_party_pin_log where customer_id=$1", [P2])).rows;
  assert.deepEqual(log, [{ how: "DRIVER", by_id: ids.drv }]);
  // A Reached far from FAR PARTY's pin.
  await db.exec(`insert into lwb_driver_reached(order_id, driver_id, lat, lng, party_name, far_m) values ('${A}', '${ids.drv}', 21.2, 72.0, 'FAR PARTY', 11000)`);
  await as("drv"); await assert.rejects(call("select lwb_party_pins()"), /Admin, Sales Head or Godown Manager only/);
  await as("gm");
  const L = await one("select lwb_party_pins() j");
  assert.equal(L.can_edit, false);
  const far = L.parties.find(p => p.party === "FAR PARTY"), near = L.parties.find(p => p.party === "NEAR PARTY");
  assert.equal(far.far.far_m, 11000); assert.equal(far.far.driver, "DIVYESH");
  assert.equal(near.how, "DRIVER"); assert.equal(near.by, "DIVYESH");
  await assert.rejects(call("select lwb_party_pin_reset($1)", [P1]), /Admin or Sales Head only/);
  await as("admin");
  await assert.rejects(call("select lwb_party_pin_move($1, 21.0005, 72.0)", [P1]), /inside the godown circle/);
  await one("select lwb_party_pin_move($1, 21.2, 72.0) j", [P1]);
  const moved = (await one("select lwb_party_pins() j")).parties.find(p => p.party === "FAR PARTY");
  assert.equal(moved.lat, 21.2); assert.equal(moved.how, "OFFICE"); assert.equal(moved.far, null);   // older far point no longer shown
  await one("select lwb_party_pin_reset($1) j", [P2]);
  assert.equal((await db.query("select geo_lat from lwb_customer_master where id=$1", [P2])).rows[0].geo_lat, null);
  assert.equal((await db.query("select how from lwb_party_pin_log where customer_id=$1 order by id desc limit 1", [P2])).rows[0].how, "RESET");
  await assert.rejects(call("select lwb_party_pin_reset($1)", [P2]), /no location saved/);
});

test("trip JSON: money per stop (cash / cheque / office received) and return cases; first-time shop photo + landmark", async () => {
  await db.exec(`insert into lwb_delivery_reports(order_id, delivery_status, cash_amount, online_amount, online_mode) values ('${B}','DELIVERED',1500,700,'CHEQUE')
    on conflict (order_id) do update set cash_amount = 1500, online_amount = 700, online_mode = 'CHEQUE';
    insert into lwb_driver_delivery_returns(id, order_id) values ('30000000-0000-4000-8000-000000000001','${B}'),('30000000-0000-4000-8000-000000000002','${B}');
    update lwb_driver_delivery_returns set status = 'REJECTED' where id = '30000000-0000-4000-8000-000000000002';
    insert into lwb_driver_delivery_return_items(return_id, qty_cases, return_amount) values ('30000000-0000-4000-8000-000000000001',2,400),('30000000-0000-4000-8000-000000000002',9,900)`);
  const tid = (await db.query("select id from lwb_dtrip where '" + B + "'::uuid = any(stops) order by id desc limit 1")).rows[0].id;
  let st = (await db.query("select lwb_dtrip_json($1) j", [tid])).rows[0].j.stops.find(s => s.order_id === B);
  assert.deepEqual(st.money, { cash: 1500, online: 700, online_mode: "CHEQUE", office_received: false });
  assert.deepEqual(st.ret, { cases: 2, amount: 400 });          // rejected return not counted
  const a = (await db.query("select lwb_dtrip_json($1) j", [tid])).rows[0].j.stops.find(s => s.order_id === A);
  assert.equal(a.money, null); assert.equal(a.ret, null);

  // Shop save: driver only, own trip photo path only, fills empty fields only.
  await as("sales");
  await assert.rejects(call("select lwb_dtrip_shop_save($1,null,'x') j", [B]), /Only the driver/);
  await as("drv");
  await assert.rejects(call("select lwb_dtrip_shop_save($1,$2,null) j", [B, ids.drv2 + "/trip-1/shop-abcdef1.jpg"]), /Wrong photo/);
  await assert.rejects(call("select lwb_dtrip_shop_save($1,null,$2) j", [B, "x".repeat(121)]), /120 letters/);
  const path = ids.drv + "/trip-" + tid + "/shop-abc123x.jpg";
  assert.equal((await one("select lwb_dtrip_shop_save($1,$2,' Near temple ') j", [B, path])).saved, 1);
  assert.equal((await one("select lwb_dtrip_shop_save($1,$2,'Other') j", [B, ids.drv + "/trip-" + tid + "/shop-zzz999z.jpg"])).saved, 0);
  st = (await db.query("select lwb_dtrip_json($1) j", [tid])).rows[0].j.stops.find(s => s.order_id === B);
  assert.equal(st.landmark, "Near temple"); assert.equal(st.shop_photo, path);
  // Shop front (second photo) fills its own empty field.
  const front = ids.drv + "/trip-" + tid + "/shop-front01.jpg";
  assert.equal((await one("select lwb_dtrip_shop_save($1,null,null,$2) j", [B, front])).saved, 1);
  st = (await db.query("select lwb_dtrip_json($1) j", [tid])).rows[0].j.stops.find(s => s.order_id === B);
  assert.equal(st.shop_photo2, front);
  // Payment-hide switch ON: no money in the trip JSON.
  await db.exec("insert into lwb_pay_hide values (1, true)");
  st = (await db.query("select lwb_dtrip_json($1) j", [tid])).rows[0].j.stops.find(s => s.order_id === B);
  assert.equal(st.money, null);
  await db.exec("update lwb_pay_hide set is_on = false");
  // 📍 Check: a Reached far from the pin after it was set.
  await db.exec(`insert into lwb_driver_reached(order_id, driver_id, party_name, far_m) values ('${A}', '${ids.drv}', 'FAR PARTY', 900)
    on conflict (order_id) do update set far_m = 900, at = now()`);
  const fa = (await db.query("select lwb_dtrip_json($1) j", [tid])).rows[0].j.stops.find(s => s.order_id === A);
  assert.equal(fa.far_m, 900);
  // Upload rule lets the driver put shop-*.jpg in his own open trip folder.
  await call("insert into storage.objects(bucket_id, name) values ('lwb-delivery-pod', $1)", [ids.drv + "/trip-" + tid + "/shop-upl0001.jpg"]);
});

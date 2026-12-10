// lwb_gps_trip_events_setup.sql on PGlite: left godown -> reached party -> left party -> back at godown, bells.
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
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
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
for (const f of ["lwb_gps_tracker_setup.sql", "lwb_gps_history_setup.sql", "lwb_gps_trip_events_setup.sql", "lwb_gps_trip_events_setup.sql"])
  await db.exec(await readFile(new URL("../../" + f, import.meta.url), "utf8"));

const as = async who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || ""]);
async function call(role, q, args = []) { await db.exec("SET ROLE " + role); try { return (await db.query(q, args)).rows } finally { await db.exec("RESET ROLE") } }
const secret = (await db.query("select secret from lwb_gps_config")).rows[0].secret;
const ago = m => new Date(Date.now() - m * 60000).toISOString();
const save = async pts => { await db.query("update lwb_gps_config set last_collect_at=null"); return (await call("anon", "select lwb_gps_save($1,$2::jsonb) n", [secret, JSON.stringify(pts)]))[0].n };
const P = (m, lat, ign = true) => ({ key: "GJ05CY1702", at: ago(m), lat, lng: 72.0, speed: 30, ignition: ign });
const bells = async () => (await db.query("select notification_type t, title, user_id from erp_notifications order by id")).rows;

test("godown -> Party A -> back: events, minutes, km and bells to the 3 GPS roles only", async () => {
  // At the godown, engine off then on.
  await save([P(100, 21.0, false), P(95, 21.0, true)]);
  // Leaves, drives 5 km north to Party A (21.045), stands there, comes back.
  const out = [];
  for (let m = 90, lat = 21.005; lat <= 21.045001; m -= 2, lat += 0.005) out.push(P(m, Math.round(lat * 1000) / 1000));
  await save(out);
  await save([P(50, 21.045), P(40, 21.045), P(30, 21.045)]);
  await save([P(28, 21.03), P(20, 21.01), P(15, 21.0)]);
  const ev = (await db.query("select kind, order_no, party_name, minutes, km from lwb_gps_events order by at, id")).rows;
  assert.deepEqual(ev.map(e => e.kind), ["START", "LEFT_GODOWN", "REACHED_PARTY", "LEFT_PARTY", "BACK_GODOWN"]);
  const r = ev.find(e => e.kind === "REACHED_PARTY");
  assert.equal(r.order_no, "PO-1"); assert.equal(r.party_name, "Party A");
  const l = ev.find(e => e.kind === "LEFT_PARTY");
  assert.ok(l.minutes >= 44 && l.minutes <= 48, "at party " + l.minutes);   // reached at -74, left at -28
  const b = ev.find(e => e.kind === "BACK_GODOWN");
  assert.ok(Number(b.km) > 8 && Number(b.km) < 12, "km " + b.km);
  assert.ok(b.minutes >= 70 && b.minutes <= 85, "trip " + b.minutes);
  const bl = await bells();
  assert.deepEqual([...new Set(bl.map(x => x.t))], ["GPS_START", "GPS_OUT", "GPS_REACHED", "GPS_BACK"]);
  assert.deepEqual([...new Set(bl.map(x => x.user_id))].sort(), [ids.admin, ids.tr].sort()); // not transport, not sales
  assert.match(bl.find(x => x.t === "GPS_REACHED").title, /GJ05CY1702 reached Party A/);
});

test("same party not reached twice in a day; engine start bell once a day; report is for GPS roles only", async () => {
  const n0 = (await bells()).length;
  await save([P(12, 21.01), P(10, 21.03), P(8, 21.045), P(6, 21.03), P(4, 21.0)]);
  const ev = (await db.query("select kind from lwb_gps_events order by at, id")).rows.map(e => e.kind);
  assert.equal(ev.filter(k => k === "REACHED_PARTY").length, 1);
  assert.equal(ev.filter(k => k === "START").length, 1);
  assert.equal(ev.filter(k => k === "BACK_GODOWN").length, 2);
  assert.ok((await bells()).length > n0);
  await as("tr");
  const j = (await call("authenticated", "select lwb_gps_events_day(null) j"))[0].j;
  assert.ok(j.events.length >= 7);
  assert.equal(j.state[0].phase, "godown");
  await as("sales");
  await assert.rejects(call("authenticated", "select lwb_gps_events_day(null)"), /only for Admin/);
});

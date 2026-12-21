// lwb_driver_later_setup.sql on PGlite (with lwb_loading_close_rule_setup.sql + lwb_transport_change_lock_setup.sql):
// a vehicle is saved with "Driver: assign later", loading goes on, only a FREE driver can be picked (Loading / Gate),
// and Out for delivery is refused while the driver is pending. Vehicle and driver are busy separately.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const U = { admin: "00000000-0000-4000-8000-000000000001", tr: "00000000-0000-4000-8000-000000000002", gm: "00000000-0000-4000-8000-000000000003",
  sales: "00000000-0000-4000-8000-000000000004", drv: "00000000-0000-4000-8000-000000000009" };
const O = n => "10000000-0000-4000-8000-0000000000" + String(n).padStart(2, "0");
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
CREATE TABLE public.user_profiles(id uuid primary key, role text, active boolean, full_name text, mobile text);
CREATE FUNCTION public.lwb_role_in(r text[]) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active AND lower(p.role) = ANY (r)) $$;
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text, status text, transportation text);
CREATE TABLE public.lwb_quick_slips(order_id uuid);
CREATE TABLE public.dispatch_assignments(id uuid primary key default gen_random_uuid(), order_id uuid, driver_name text, driver_mobile text, vehicle_no text,
  transporter_name text, loading_person text, loading_manager_id uuid,
  trip_id bigint, assigned_at timestamptz default now(), loading_started_at timestamptz, loading_completed_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now());
GRANT SELECT, INSERT, UPDATE ON public.dispatch_assignments TO authenticated;
CREATE TABLE public.lwb_delivery_reports(order_id uuid primary key, delivery_status text, payment_saved_at timestamptz, payment_status text);
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key, out_by uuid, out_by_name text);
GRANT SELECT, INSERT ON public.lwb_po_out_delivery TO authenticated;
CREATE TABLE public.lwb_dtrip(id bigserial primary key, stops uuid[], status text);
CREATE TABLE public.lwb_admin_order_marks(order_id uuid, kind text);
CREATE TABLE public.lwb_vehicle_trips(id bigint primary key, vehicle_no text, driver_name text, driver_mobile text);
CREATE TABLE public.lwb_acc_staff(id bigserial primary key, name text, mobile text, designation text, active boolean);
INSERT INTO public.user_profiles VALUES ('${U.admin}','admin',true,'Mohit',null),('${U.tr}','transport',true,'T',null),
  ('${U.gm}','warehouse',true,'GM',null),('${U.sales}','sales',true,'S',null),('${U.drv}','driver',true,'MEHUL','8200283357');
INSERT INTO public.lwb_acc_staff(name, mobile, designation, active) VALUES ('MEHUL','+91 82002 83357','Driver',true),
  ('RAJU','9111111111','Driver',true),('PRINCE','8980842074','  driver ',true),('OLD','9000000009','Driver',false),('CLERK','9000000010','Accounts',true);
`);
const closeRule = await readFile(new URL("../../lwb_loading_close_rule_setup.sql", import.meta.url), "utf8");
await db.exec(closeRule.replace(/^SELECT public\.lwb_load_close_task_sync[\s\S]*$/m, "").replace(/DO \$do\$[\s\S]*?END \$do\$;/, ""));
await db.exec("UPDATE lwb_load_rule SET count_from = now() - interval '1 day'");
await db.exec(await readFile(new URL("../../lwb_transport_change_lock_setup.sql", import.meta.url), "utf8"));
const sql = await readFile(new URL("../../lwb_driver_later_setup.sql", import.meta.url), "utf8");
await db.exec(sql);
await db.exec(sql); // safe to run again

const as = who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [U[who] || ""]);
async function run(who, q, args = []) { await as(who); await db.exec("SET ROLE authenticated"); try { return (await db.query(q, args)).rows } finally { await db.exec("RESET ROLE") } }
const pick = (who, ids, name, mob) => run(who, "select lwb_load_set_driver($1::uuid[],$2,$3) j", [ids, name, mob]).then(r => r[0].j);
const out = (who, id) => run(who, "insert into lwb_po_out_delivery(order_id) values ($1)", [id]);

// MEHUL is out with GJ05CY1702 (trip 1), delivery not entered. GJ06LL0001 is empty and gets loaded with no driver (trip 5).
await db.exec(`INSERT INTO orders VALUES ('${O(1)}','LXY-1','RAM TRADERS','loaded',null),
  ('${O(2)}','LXY-2','NEW PARTY','approved',null),('${O(3)}','LXY-3','NEW PARTY 2','approved',null),('${O(4)}','LXY-4','OTHER','approved',null);
  INSERT INTO dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no, trip_id, loading_completed_at) VALUES
  ('${O(1)}','MEHUL','8200283357','GJ05CY1702',1, now() - interval '3 hours');
  INSERT INTO lwb_po_out_delivery(order_id) VALUES ('${O(1)}');
  INSERT INTO lwb_vehicle_trips VALUES (1,'GJ05CY1702','MEHUL','8200283357'),(5,'GJ06LL0001',null,null);`);

test("Transport saves a vehicle with no driver while every driver is out; loading goes on", async () => {
  // Old way: the busy driver is refused.
  await assert.rejects(run("tr", "insert into dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no, trip_id) values ($1,'MEHUL','8200283357','GJ06LL0001',5)", [O(2)]),
    /Close the earlier delivery first.*LXY-1/);
  // Driver: assign later -> vehicle only is checked, and it is free.
  await run("tr", "insert into dispatch_assignments(order_id, vehicle_no, trip_id) values ($1,'GJ06LL0001',5),($2,'GJ06LL0001',5)", [O(2), O(3)]);
  await as(""); await db.exec(`UPDATE orders SET status='loading' WHERE id IN ('${O(2)}','${O(3)}')`);
  await run("gm", `update dispatch_assignments set loading_started_at = now() where order_id in ('${O(2)}','${O(3)}')`);
  await as(""); await db.exec(`UPDATE orders SET status='loaded' WHERE id IN ('${O(2)}','${O(3)}')`);
  await run("gm", `update dispatch_assignments set loading_completed_at = now() where order_id in ('${O(2)}','${O(3)}')`);
  // The vehicle is busy by itself: another trip's PO cannot go on it; another driver / vehicle is fine.
  await assert.rejects(run("tr", "insert into dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no) values ($1,'RAJU','9111111111','GJ06LL0001')", [O(4)]),
    /Vehicle busy in loading.*LXY-2/);
  await run("tr", "insert into dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no) values ($1,'RAJU','9111111111','GJ01ZZ0001')", [O(4)]);
  await as(""); await db.exec(`DELETE FROM dispatch_assignments WHERE order_id='${O(4)}'`);
});

test("no Out for delivery while the driver is pending", async () => {
  await assert.rejects(out("admin", O(2)), /LXY-2: Driver pending on GJ06LL0001\. Pick a free driver first/);
  // Self Pickup never needs a driver.
  await as(""); await db.exec(`INSERT INTO orders VALUES ('${O(9)}','LXY-9','PICKUP','loaded','SELF PICKUP'); INSERT INTO dispatch_assignments(order_id, vehicle_no) VALUES ('${O(9)}','GJ09PK0001')`);
  await out("admin", O(9));
});

test("driver list: free first, busy with the reason", async () => {
  const list = (await run("gm", "select lwb_load_driver_choices() j"))[0].j;
  assert.deepEqual(list.map(d => [d.name, d.state]), [["PRINCE", "FREE"], ["RAJU", "FREE"], ["MEHUL", "OUT"]]);
  assert.match(list[2].why, /LXY-1 delivery not entered/);
  await assert.rejects(run("sales", "select lwb_load_driver_choices()"), /Not allowed/);
});

test("only a free driver can be picked; Godown Manager fills the blank driver after loading is confirmed", async () => {
  await assert.rejects(pick("gm", [O(2), O(3)], "MEHUL", "8200283357"), /Driver busy\. MEHUL has 1 PO not closed: LXY-1 RAM TRADERS \(delivery not entered\)/);
  await assert.rejects(pick("sales", [O(2)], "RAJU", "9111111111"), /Only Admin, Sales Head, Transport or the Godown Manager/);
  await assert.rejects(pick("gm", [O(2)], "RAJU", "123"), /valid 10-digit mobile/);
  await assert.rejects(pick("gm", [O(2), O(1)], "RAJU", "9111111111"), /only before Out for delivery.*LXY-1/);
  // MEHUL enters the delivery + payment -> free -> takes the loaded vehicle.
  await as(""); await db.exec(`INSERT INTO lwb_delivery_reports VALUES ('${O(1)}','DELIVERED', now(), 'PENDING')`);
  const r = await pick("gm", [O(2), O(3)], "MEHUL", "+91 82002 83357");
  assert.equal(r.n, 2);
  const rows = (await db.query(`select driver_name, driver_mobile from dispatch_assignments where order_id in ('${O(2)}','${O(3)}')`)).rows;
  assert.deepEqual(rows, [{ driver_name: "MEHUL", driver_mobile: "8200283357" }, { driver_name: "MEHUL", driver_mobile: "8200283357" }]);
  assert.equal((await db.query("select driver_name from lwb_vehicle_trips where id = 5")).rows[0].driver_name, "MEHUL");
  // The lock after loading still holds for a plain edit (only Admin) ...
  await assert.rejects(run("gm", `update dispatch_assignments set driver_name='RAJU', driver_mobile='9111111111' where order_id='${O(2)}'`), /Only Admin can change/);
  // ... and for the Pick driver call once a driver is given.
  await assert.rejects(pick("gm", [O(2)], "RAJU", "9111111111"), /Only Admin can change the driver now/);
  // Now the vehicle can go out.
  await out("admin", O(2));
});

test("Admin can swap the driver of a loaded vehicle, still only to a free driver; Allow once counts", async () => {
  // MEHUL now holds GJ06LL0001 (LXY-2 out, LXY-3 loaded). RAJU is free.
  const r = await pick("admin", [O(3)], "RAJU", "9111111111");
  assert.equal(r.driver_name, "RAJU");
  // A driver with a load on another vehicle is busy for this one.
  await as(""); await db.exec(`INSERT INTO orders VALUES ('${O(5)}','LXY-5','P5','loaded',null),('${O(6)}','LXY-6','P6','loaded',null);
    INSERT INTO dispatch_assignments(order_id, vehicle_no, loading_completed_at) VALUES ('${O(5)}','GJ07AA0001', now()),('${O(6)}','GJ08BB0002', now())`);
  await pick("gm", [O(5)], "PRINCE", "8980842074");
  await assert.rejects(pick("gm", [O(6)], "PRINCE", "8980842074"), /Driver busy\. PRINCE has 1 PO not closed: LXY-5 P5 \(in loading, not out for delivery yet\)/);
  assert.equal((await run("admin", "select lwb_load_rule_allow(array[$1]::uuid[],'8980842074',null,'two short trips') n", [O(6)]))[0].n, 1);
  await pick("gm", [O(6)], "PRINCE", "8980842074");
  // POs of two vehicles at once are refused.
  await assert.rejects(pick("admin", [O(5), O(6)], "RAJU", "9111111111"), /one vehicle at a time/);
});

test("Gate Pass list: which POs still wait for a driver", async () => {
  await as(""); await db.exec(`INSERT INTO orders VALUES ('${O(7)}','LXY-7','P7','loaded',null); INSERT INTO dispatch_assignments(order_id, vehicle_no, transporter_name, loading_completed_at) VALUES ('${O(7)}','GJ10CC0003','OWN', now())`);
  const r = (await run("gm", "select lwb_driver_pending_list($1::uuid[]) ids", [[O(7), O(5), O(9)]]))[0].ids;
  assert.deepEqual(r, [O(7)]);
  await assert.rejects(run("sales", "select lwb_driver_pending_list($1::uuid[])", [[O(7)]]), /Not allowed/);
});

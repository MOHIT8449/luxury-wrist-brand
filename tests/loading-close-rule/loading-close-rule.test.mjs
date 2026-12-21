// lwb_loading_close_rule_setup.sql on PGlite: no new loading for a driver / vehicle while an earlier PO that left the
// godown has no delivery or payment entry; same trip is fine; Admin "Allow once"; auto tasks open and close.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const U = { admin: "00000000-0000-4000-8000-000000000001", tr: "00000000-0000-4000-8000-000000000002", gm: "00000000-0000-4000-8000-000000000003", drv: "00000000-0000-4000-8000-000000000009", driver: "00000000-0000-4000-8000-000000000009" };
const O = n => "10000000-0000-4000-8000-0000000000" + String(n).padStart(2, "0");
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
CREATE TABLE public.user_profiles(id uuid primary key, role text, active boolean, full_name text, mobile text);
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text, status text, transportation text);
CREATE TABLE public.lwb_quick_slips(order_id uuid);
CREATE TABLE public.dispatch_assignments(id uuid primary key default gen_random_uuid(), order_id uuid, driver_name text, driver_mobile text, vehicle_no text,
  trip_id bigint, assigned_at timestamptz default now(), loading_started_at timestamptz, loading_completed_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now());
GRANT SELECT, INSERT, UPDATE ON public.dispatch_assignments TO authenticated;
CREATE TABLE public.lwb_delivery_reports(order_id uuid primary key, delivery_status text, payment_saved_at timestamptz, payment_status text);
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key);
CREATE TABLE public.lwb_dtrip(id bigserial primary key, stops uuid[], status text);
CREATE TABLE public.lwb_admin_order_marks(order_id uuid, kind text);
CREATE SEQUENCE public.lwb_task_batch_seq;
CREATE TABLE public.lwb_tasks(id bigserial primary key, batch_id bigint, title text, details text, due_date date, priority text, status text default 'OPEN',
  assigned_to uuid, assigned_to_name text, assigned_to_role text, assigned_by uuid, assigned_by_name text, assigned_by_role text, auto_key text, auto_data jsonb,
  checklist jsonb, allow_pass boolean, link_type text, link_id text, link_label text, done_at timestamptz, closed_by uuid, closed_by_name text,
  last_activity_at timestamptz, reminded_on date);
CREATE TABLE public.lwb_task_updates(id bigserial primary key, task_id bigint, body text, by_user uuid, by_name text, status_after text);
CREATE TABLE public.notes(user_id uuid, title text);
CREATE FUNCTION public.lwb_task_notify(u uuid, t text, m text, k text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notes VALUES (u, t) $$;
INSERT INTO public.user_profiles VALUES ('${U.admin}','admin',true,'Mohit',null),('${U.tr}','transport',true,'T',null),
  ('${U.gm}','warehouse',true,'GM',null),('${U.drv}','driver',true,'MEHUL','8200283357');
`);
const auto = await readFile(new URL("../../lwb_task_auto_links_setup.sql", import.meta.url), "utf8");
const a0 = auto.indexOf("CREATE OR REPLACE FUNCTION public.lwb_task_auto_put");
await db.exec(auto.slice(a0, auto.indexOf("$fn$;", a0) + 5));
const sql = await readFile(new URL("../../lwb_loading_close_rule_setup.sql", import.meta.url), "utf8");
await db.exec(sql.replace(/^SELECT public\.lwb_load_close_task_sync[\s\S]*$/m, ""));
await db.exec(sql); // safe to run again
await db.exec("UPDATE lwb_load_rule SET count_from = now() - interval '1 day'");

const as = who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [U[who] || ""]);
async function run(who, q, args = []) { await as(who); await db.exec("SET ROLE authenticated"); try { return (await db.query(q, args)).rows } finally { await db.exec("RESET ROLE") } }
const assign = (who, ord, mob, veh, trip = null) => run(who, "insert into dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no, trip_id) values ($1,'MEHUL',$2,$3,$4)", [ord, mob, veh, trip]);

// PO 1: loaded today on GJ05CY1702 / Mehul, trip 1, went out at the gate.
await db.exec(`INSERT INTO orders VALUES ('${O(1)}','LXY-1','RAM TRADERS','loaded'),('${O(2)}','LXY-2','SHYAM STORES','loaded'),
  ('${O(3)}','LXY-3','NEW PARTY','approved'),('${O(4)}','LXY-4','NEW PARTY 2','approved'),('${O(9)}','LXY-9','OLD PARTY','loaded'),
  ('${O(5)}','LXY-5','OTHER','approved');
  INSERT INTO dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no, trip_id, loading_completed_at) VALUES
  ('${O(1)}','MEHUL','+91 82002 83357','GJ05 CY 1702',1, now() - interval '3 hours'),
  ('${O(2)}','MEHUL','8200283357','GJ05CY1702',1, now() - interval '3 hours'),
  ('${O(9)}','MEHUL','8200283357','GJ05CY1702',null, now() - interval '5 days');
  INSERT INTO lwb_po_out_delivery VALUES ('${O(1)}'),('${O(2)}'),('${O(9)}');`);

test("a PO that left the godown with no delivery / payment entry blocks the next loading of that driver and vehicle", async () => {
  await assert.rejects(assign("tr", O(3), "8200283357", "GJ01AA0001"), /Close the earlier delivery first\. .*LXY-1 RAM TRADERS \(delivery not entered\).*LXY-2/);
  await assert.rejects(assign("tr", O(3), "9999999999", "gj-05-cy-1702"), /LXY-1/, "same vehicle, other driver");
  // Old PO from before the count start date does not block (only today onwards was chosen).
  await assert.rejects(assign("tr", O(3), "8200283357", null), e => !/LXY-9/.test(e.message));
  // A Self Pickup PO that went out on the same vehicle number never blocks.
  await as(""); await db.exec(`INSERT INTO orders VALUES ('${O(11)}','LXY-11','PICKUP PARTY','loaded','SELF PICKUP');
    INSERT INTO dispatch_assignments(order_id, vehicle_no, loading_completed_at) VALUES ('${O(11)}','GJ05PP0001', now()); INSERT INTO lwb_po_out_delivery VALUES ('${O(11)}')`);
  await assign("tr", O(5), null, "GJ05PP0001"); await as(""); await db.exec(`DELETE FROM dispatch_assignments WHERE order_id='${O(5)}'`);
  // Another driver and vehicle: fine.
  await assign("tr", O(5), "9000000001", "GJ05ZZ0001");
});

test("same trip does not block; delivery + payment (or Rs 0 / not delivered / Admin mark) closes it", async () => {
  await db.exec("UPDATE lwb_load_rule SET need_payment = true");  // driver payment entry switched back on
  await db.exec(`INSERT INTO orders VALUES ('${O(6)}','LXY-6','TRIP MATE','approved')`);
  await assign("tr", O(6), "8200283357", "GJ05CY1702", 1);  // joins trip 1
  await db.exec(`INSERT INTO lwb_delivery_reports VALUES ('${O(1)}','DELIVERED',null,null),('${O(2)}','NOT_DELIVERED',null,null)`);
  await assert.rejects(assign("tr", O(3), "8200283357", "GJ05CY1702"), /LXY-1 RAM TRADERS \(payment not entered\)/);
  await db.exec(`UPDATE lwb_delivery_reports SET payment_saved_at = now(), payment_status = 'REJECTED' WHERE order_id = '${O(1)}'`);
  await assert.rejects(assign("tr", O(3), "8200283357", "GJ05CY1702"), /payment sent back/);
  await db.exec(`UPDATE lwb_delivery_reports SET payment_status = 'PENDING' WHERE order_id = '${O(1)}'`);
  await assign("tr", O(3), "8200283357", "GJ05CY1702");
  await db.exec("UPDATE lwb_load_rule SET need_payment = false");
});

test("payment on hold (default): a delivered PO with no payment does not block; the message points to Driver Trip", async () => {
  await as("");
  assert.equal((await db.query("select need_payment from lwb_load_rule")).rows[0].need_payment, false);
  await db.exec(`INSERT INTO orders VALUES ('${O(30)}','LXY-30','S R TRADERS','loaded',null),('${O(31)}','LXY-31','NAKODA','approved',null);
    INSERT INTO dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no, loading_completed_at) VALUES ('${O(30)}','DIVYESH','9909452165','GJ05CY3712', now());
    INSERT INTO lwb_po_out_delivery VALUES ('${O(30)}');`);
  await assert.rejects(assign("tr", O(31), "9909452165", "GJ05CY3870"),
    /LXY-30 S R TRADERS \(delivery not entered\)\. The driver presses Deliver on the Driver Trip page/);
  await db.exec(`INSERT INTO lwb_delivery_reports VALUES ('${O(30)}','DELIVERED',null,null)`);
  await assign("tr", O(31), "9909452165", "GJ05CY3870");   // delivered, no payment: not blocked
  await as(""); await db.exec(`DELETE FROM dispatch_assignments WHERE order_id='${O(31)}'`);
});

test("Start loading is checked too; a trip started with the gate OTP counts as out; Admin can allow once", async () => {
  // PO 3 (now on the vehicle) goes out on a trip started with OTP, no Gate Pass mark.
  await as("");
  await db.exec(`UPDATE orders SET status='loaded' WHERE id='${O(3)}'; UPDATE dispatch_assignments SET loading_completed_at = now(), trip_id = 2 WHERE order_id='${O(3)}';
    INSERT INTO lwb_dtrip(stops, status) VALUES (ARRAY['${O(3)}']::uuid[], 'STARTED');
    INSERT INTO dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no) VALUES ('${O(4)}','MEHUL','8200283357','GJ05CY1702');`);
  await assert.rejects(run("gm", `update dispatch_assignments set loading_started_at = now() where order_id = '${O(4)}'`), /LXY-3 NEW PARTY \(delivery not entered\)/);
  const chk = (await run("tr", "select lwb_load_rule_check('8200283357','GJ05CY1702',array[$1]::uuid[],null) j", [O(4)]))[0].j;
  assert.equal(chk.open.length, 1); assert.equal(chk.admin, false);
  await assert.rejects(run("tr", "select lwb_load_rule_allow(array[$1]::uuid[],'8200283357','GJ05CY1702','urgent order')", [O(4)]), /Only Admin/);
  assert.equal((await run("admin", "select lwb_load_rule_allow(array[$1]::uuid[],'8200283357','GJ05CY1702','party waiting, Mohit OK') n", [O(4)]))[0].n, 1);
  await run("gm", `update dispatch_assignments set loading_started_at = now() where order_id = '${O(4)}'`);
  // Confirm loaded without Start loading is checked too.
  await as(""); await db.exec(`INSERT INTO orders VALUES ('${O(10)}','LXY-10','Y','transport_allocated'); INSERT INTO dispatch_assignments(order_id, driver_mobile, vehicle_no) VALUES ('${O(10)}','8200283357','GJ05CY1702')`);
  await assert.rejects(run("gm", `update dispatch_assignments set loading_completed_at = now() where order_id = '${O(10)}'`), /LXY-3/);
  // Admin's own save is checked too (no silent bypass).
  await db.exec(`INSERT INTO orders VALUES ('${O(7)}','LXY-7','X','approved')`);
  await assert.rejects(assign("admin", O(7), "8200283357", null), /Admin can Allow once/);
});

test("tasks: driver with a login gets his list, others go to Admin; task closes by itself", async () => {
  await as("");
  await db.exec(`INSERT INTO orders VALUES ('${O(8)}','LXY-8','HIRED PARTY','loaded');
    INSERT INTO dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no, loading_completed_at) VALUES ('${O(8)}','PRINCE','8980842074','GJ05XX9999', now());
    INSERT INTO lwb_po_out_delivery VALUES ('${O(8)}');`);
  await as("");
  await db.query("select lwb_load_close_task_sync()");
  const t = (await db.query("select auto_key, assigned_to, title, checklist from lwb_tasks where status='OPEN' order by auto_key")).rows;
  assert.equal(t.length, 2);
  assert.equal(t[0].auto_key, "LOAD_CLOSE"); assert.equal(t[0].assigned_to, U.drv);
  assert.match(t[0].title, /Close 2 deliveries before your next loading/);   // LXY-3 + LXY-9 (5 days old: before the block start, inside the 7 task days)
  assert.equal(t[1].auto_key, "LOAD_CLOSE_OFFICE"); assert.equal(t[1].assigned_to, U.admin);
  assert.match(t[1].checklist[0].t, /LXY-8 · HIRED PARTY · PRINCE GJ05XX9999 · delivery not entered/);
  await db.exec(`INSERT INTO lwb_admin_order_marks VALUES ('${O(8)}','DELIVERED'),('${O(3)}','DELIVERED'),('${O(9)}','DELIVERED')`);
  await db.query("select lwb_load_close_task_sync()");
  assert.equal((await db.query("select count(*)::int n from lwb_tasks where status='OPEN'")).rows[0].n, 0);
});

test("a vehicle in loading (not out yet) is busy too: no other trip's PO until it goes out and the delivery is entered", async () => {
  await as("");
  await db.exec(`INSERT INTO orders VALUES ('${O(20)}','LXY-20','LOAD PARTY','loading',null),('${O(21)}','LXY-21','NEXT PARTY','approved',null),
      ('${O(22)}','LXY-22','ROUND TWO','transport_allocated',null),('${O(23)}','LXY-23','PICKUP 2','loading','SELF PICKUP'),('${O(24)}','LXY-24','Z','approved',null);
    INSERT INTO dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no, trip_id, loading_started_at) VALUES
      ('${O(20)}','RAJU','9111111111','GJ06 LL 0001',30, now()),('${O(23)}','PARTY','9222222222','GJ06PK0001',null, now());
    INSERT INTO dispatch_assignments(order_id, driver_name, driver_mobile, vehicle_no, trip_id) VALUES ('${O(22)}','RAJU','9111111111','GJ06LL0001',31);`);
  // Transport: same vehicle, another driver, new trip -> refused.
  await assert.rejects(assign("tr", O(21), "9333333333", "GJ06LL0001"), /Vehicle busy in loading\. .*LXY-20 LOAD PARTY \(in loading, not out for delivery yet\)/);
  // Same trip (same load) is fine.
  await assign("tr", O(21), "9111111111", "GJ06LL0001", 30); await as(""); await db.exec(`DELETE FROM dispatch_assignments WHERE order_id='${O(21)}'`);
  // Godown Manager cannot start, or confirm, another trip's loading on it.
  await assert.rejects(run("gm", `update dispatch_assignments set loading_started_at = now() where order_id = '${O(22)}'`), /Vehicle busy in loading.*LXY-20/);
  await assert.rejects(run("gm", `update dispatch_assignments set loading_completed_at = now() where order_id = '${O(22)}'`), /LXY-20/);
  // Self Pickup in loading never blocks.
  await assign("tr", O(24), "9444444444", "GJ06PK0001"); await as(""); await db.exec(`DELETE FROM dispatch_assignments WHERE order_id='${O(24)}'`);
  // Page list marks it; driver tasks do not count a PO still in the godown.
  let busy = (await run("tr", "select lwb_load_busy_list() j"))[0].j;
  assert.deepEqual(busy.filter(b => b.vkey === "GJ06LL0001").map(b => [b.state, b.orders]), [["LOADING", ["LXY-20"]]]);
  await db.query("select lwb_load_close_task_sync()");
  assert.equal((await db.query("select count(*)::int n from lwb_tasks where status='OPEN'")).rows[0].n, 0);
  // Loaded and still at the gate: still busy.
  await db.exec(`UPDATE orders SET status='loaded' WHERE id='${O(20)}'; UPDATE dispatch_assignments SET loading_completed_at = now() WHERE order_id='${O(20)}'`);
  await assert.rejects(assign("tr", O(21), "9333333333", "GJ06LL0001"), /Vehicle busy in loading/);
  // Out for delivery: the earlier rule takes over until delivery + payment.
  await as(""); await db.exec(`INSERT INTO lwb_po_out_delivery VALUES ('${O(20)}')`);
  await assert.rejects(assign("tr", O(21), "9333333333", "GJ06LL0001"), /Close the earlier delivery first\. .*LXY-20 LOAD PARTY \(delivery not entered\)/);
  busy = (await run("tr", "select lwb_load_busy_list() j"))[0].j;
  assert.equal(busy.find(b => b.vkey === "GJ06LL0001").state, "OUT");
  await assert.rejects(run("driver", "select lwb_load_busy_list()"), /Not allowed/);
  await as(""); await db.exec(`INSERT INTO lwb_delivery_reports VALUES ('${O(20)}','DELIVERED', now(), 'PENDING')`);
  await assign("tr", O(21), "9333333333", "GJ06LL0001");
  await run("gm", `update dispatch_assignments set loading_started_at = now() where order_id = '${O(22)}'`);
});

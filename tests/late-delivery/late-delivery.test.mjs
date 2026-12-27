// lwb_late_delivery_ask_setup.sql on PGlite: who is asked and when, what each answer does, Admin confirm, tasks, rights.
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

const id = (a, n) => `${a}0000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const U = {admin: id(0, 1), harsh: id(0, 2), vinas: id(0, 3), bimal: id(0, 4), gm: id(0, 5)}, O = n => id(1, n);
const file = n => readFile(new URL("../../" + n, import.meta.url), "utf8");
const cut = (s, name) => { const a = s.indexOf("CREATE OR REPLACE FUNCTION public." + name); return s.slice(a, s.indexOf("$fn$;", a) + 5); };
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
CREATE TABLE public.user_profiles(id uuid primary key, role text, active boolean, full_name text, mobile text);
CREATE TABLE public.lwb_salesmen(user_id uuid, head_id uuid);
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text, status text, transportation text, order_date timestamptz default now() - interval '20 days', created_by uuid);
CREATE TABLE public.lwb_quick_slips(order_id uuid);
CREATE TABLE public.dispatch_assignments(id uuid primary key default gen_random_uuid(), order_id uuid, driver_name text, driver_mobile text, vehicle_no text, trip_id bigint,
  assigned_at timestamptz, loading_started_at timestamptz, loading_completed_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
CREATE TABLE public.lwb_delivery_reports(order_id uuid primary key, delivery_status text, payment_saved_at timestamptz, payment_status text);
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key, out_at timestamptz);
CREATE TABLE public.lwb_dtrip(id bigserial primary key, stops uuid[], status text, started_at timestamptz);
CREATE TABLE public.lwb_admin_order_marks(order_id uuid, kind text, mark_date date, note text, marked_by uuid);
CREATE SEQUENCE public.lwb_task_batch_seq;
CREATE TABLE public.lwb_tasks(id bigserial primary key, batch_id bigint, title text, details text, due_date date, priority text, status text default 'OPEN',
  assigned_to uuid, assigned_to_name text, assigned_to_role text, assigned_by uuid, assigned_by_name text, assigned_by_role text, auto_key text, auto_data jsonb,
  checklist jsonb CHECK (jsonb_array_length(checklist) <= 30), allow_pass boolean, link_type text, link_id text, link_label text, done_at timestamptz, closed_by uuid, closed_by_name text,
  last_activity_at timestamptz, reminded_on date);
CREATE TABLE public.lwb_task_updates(id bigserial primary key, task_id bigint, body text, by_user uuid, by_name text, status_after text);
CREATE FUNCTION public.lwb_task_notify(u uuid, t text, m text, k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
-- stand-in for the live function: Admin only, writes the Delivered mark
CREATE FUNCTION public.lwb_admin_mark_order(p_order_id uuid, p_loaded boolean, p_delivered boolean, p_date date, p_note text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE id = auth.uid() AND role = 'admin') THEN RAISE EXCEPTION 'Only Admin can mark'; END IF;
  IF (SELECT order_no FROM public.orders WHERE id = p_order_id) = 'LXY-BAD' THEN RAISE EXCEPTION 'PO LXY-BAD has no vehicle'; END IF;
  INSERT INTO public.lwb_admin_order_marks VALUES (p_order_id, 'DELIVERED', p_date, p_note, auth.uid()); RETURN '{}'; END $$;
INSERT INTO public.user_profiles VALUES ('${U.admin}','admin',true,'MOHIT'),('${U.harsh}','manager',true,'HARSH'),('${U.vinas}','manager',true,'VINAS'),('${U.bimal}','sales',true,'BIMAL'),('${U.gm}','warehouse',true,'GM');
INSERT INTO public.lwb_salesmen VALUES ('${U.bimal}','${U.harsh}');
`);
await db.exec(cut(await file("lwb_task_auto_links_setup.sql"), "lwb_task_auto_put"));
await db.exec(cut(await file("lwb_rate_ask_head_only_setup.sql"), "lwb_rate_ask_head("));
await db.exec(await file("lwb_loading_close_rule_setup.sql"));
await db.exec("UPDATE lwb_load_rule SET count_from = '2026-01-01'");
const sql = await file("lwb_late_delivery_ask_setup.sql");
await db.exec(sql); await db.exec(sql); // safe to run again

const as = who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [U[who] || ""]);
async function run(who, q, args = [], role = "authenticated") { await as(who); await db.exec("SET ROLE " + role); try { return Object.values((await db.query(q, args)).rows[0])[0]; } finally { await db.exec("RESET ROLE"); await as(""); } }
const board = who => run(who, "select lwb_late_dlv_board()");
const answer = (who, ...items) => run(who, "select lwb_late_dlv_answer($1)", [JSON.stringify(items)]);
const confirm = (who, ids, ok, note = null) => run(who, "select lwb_late_dlv_confirm($1,$2,$3)", [ids, ok, note]);
const nos = a => a.map(r => r.order_no).sort();
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA", {timeZone: "Asia/Kolkata"});
const tasks = async key => (await db.query("select assigned_to, title, jsonb_array_length(checklist) n from lwb_tasks where auto_key=$1 and status='OPEN' order by title", [key])).rows;
// a PO loaded `d` days ago; out = also marked Out for delivery then
async function po(n, by, d, out, {no = "LXY-" + n, tr = "DELIVERY", at = `now() - interval '${d} days'`} = {}) {
  await db.exec(`INSERT INTO orders(id,order_no,customer_name,status,transportation,created_by) VALUES ('${O(n)}','${no}','PARTY ${n}','loaded','${tr}',${by ? `'${U[by]}'` : "NULL"});
    INSERT INTO dispatch_assignments(order_id,driver_name,driver_mobile,vehicle_no,loading_completed_at) VALUES ('${O(n)}','MAHESH','9876543210','GJ38TA1757',${at});
    ${out ? `INSERT INTO lwb_po_out_delivery VALUES ('${O(n)}',${at});` : ""}`);
}

test("limit: out = 8 PM the same day, loaded only = 8 PM the next day, a start after 8 PM = one day later", async () => {
  await po(90, "harsh", 0, true, {at: "'2026-02-10 09:30+05:30'"}); await po(91, "harsh", 0, true, {at: "'2026-02-10 20:05+05:30'"}); await po(92, "harsh", 0, false, {at: "'2026-02-10 18:25+05:30'"});
  const r = (await db.query("select order_no, to_char(due at time zone 'Asia/Kolkata','DD HH24:MI') d from lwb_late_dlv_rows() order by 1")).rows.map(x => x.d);
  assert.deepEqual(r, ["10 20:00", "11 20:00", "11 20:00"]);
  await db.exec("DELETE FROM dispatch_assignments; DELETE FROM lwb_po_out_delivery; DELETE FROM orders");
});

test("each late PO goes to its own Sales Head; no head = Admin; not late, pickup and direct POs are not asked", async () => {
  await po(1, "harsh", 1, true); await po(2, "bimal", 2, false); await po(3, "vinas", 1, true); await po(4, null, 1, true);
  await po(5, "harsh", 0, true); await po(6, "harsh", 1, false); await po(7, "harsh", 3, true, {tr: "SELF PICKUP"}); await po(8, "harsh", 3, true, {tr: "DIRECT VEHICLE"});
  assert.deepEqual(nos((await board("harsh")).ask), ["LXY-1", "LXY-2"]);
  assert.deepEqual(nos((await board("vinas")).ask), ["LXY-3"]);
  assert.deepEqual(nos((await board("admin")).ask), ["LXY-4"]);
  await db.query("select lwb_late_dlv_task_sync()");
  assert.deepEqual((await tasks("LATE_DELIVERY")).map(t => [t.assigned_to, t.n]).sort(), [[U.admin, 1], [U.harsh, 2], [U.vinas, 1]].sort());
});

test("Delivered by the Sales Head does not close the PO; Admin confirm does", async () => {
  await assert.rejects(answer("vinas", {order_id: O(1), answer: "DELIVERED", date: day(0)}), /another Sales Head/);
  await assert.rejects(answer("harsh", {order_id: O(1), answer: "DELIVERED", date: day(1)}), /from the PO date to today/);
  await answer("harsh", {order_id: O(1), answer: "DELIVERED", date: day(-1), note: "party confirmed"});
  assert.equal((await db.query("select count(*)::int n from lwb_admin_order_marks")).rows[0].n, 0);
  assert.deepEqual(nos((await board("harsh")).ask), ["LXY-2"]);
  const c = (await board("admin")).confirm; assert.deepEqual(nos(c), ["LXY-1"]);
  assert.equal((await tasks("LATE_DELIVERY_OK")).length, 1);
  await assert.rejects(confirm("harsh", [c[0].upd_id], true), /Only Admin/);
  await confirm("admin", [c[0].upd_id], false, "party says no");
  assert.equal((await board("harsh")).ask.find(r => r.order_no === "LXY-1").back_note, "party says no");
  await answer("harsh", {order_id: O(1), answer: "DELIVERED", date: day(-1)});
  assert.deepEqual(await confirm("admin", [(await board("admin")).confirm[0].upd_id], true), {done: 1, errors: []});
  const m = (await db.query("select mark_date::text d, note, marked_by from lwb_admin_order_marks")).rows;
  assert.equal(m.length, 1); assert.equal(m[0].d, day(-1)); assert.match(m[0].note, /HARSH said delivered/); assert.equal(m[0].marked_by, U.admin);
  assert.equal((await tasks("LATE_DELIVERY_OK")).length, 0);
});

test("other answers wait until 8 PM of the chosen day, then ask again; driver's Deliver ends it", async () => {
  await assert.rejects(answer("harsh", {order_id: O(2), answer: "ON_WAY", date: day(-1)}), /coming day/);
  await assert.rejects(answer("vinas", {order_id: O(3), answer: "NOT_SENT", date: day(1)}), /already out/);
  await answer("harsh", {order_id: O(2), answer: "NOT_SENT", date: day(1)});
  let b = await board("harsh"); assert.deepEqual([b.ask.length, nos(b.told)], [0, ["LXY-2"]]);
  assert.ok(!(await tasks("LATE_DELIVERY")).some(t => t.assigned_to === U.harsh), "task closed by itself");
  await db.exec(`UPDATE lwb_late_dlv_updates SET on_date = '${day(-1)}' WHERE order_id = '${O(2)}'`);
  b = await board("harsh"); assert.equal(b.ask[0].answer, "NOT_SENT");
  await db.exec(`INSERT INTO lwb_delivery_reports VALUES ('${O(2)}','DELIVERED')`);
  assert.equal((await board("harsh")).ask.length, 0);
  assert.deepEqual(await answer("harsh", {order_id: O(2), answer: "ON_WAY", date: day(1)}), {saved: 0}, "delivered in the meantime");
});

test("Admin's own Delivered closes at once; one PO that cannot be marked does not stop the others", async () => {
  await answer("admin", {order_id: O(4), answer: "DELIVERED", date: day(0)});
  assert.equal((await db.query("select count(*)::int n from lwb_admin_order_marks where order_id=$1", [O(4)])).rows[0].n, 1);
  await po(10, "vinas", 1, true, {no: "LXY-BAD"});
  await answer("vinas", ...[3, 10].map(n => ({order_id: O(n), answer: "DELIVERED", date: day(0)})));
  const r = await confirm("admin", (await board("admin")).confirm.map(x => x.upd_id), true);
  assert.deepEqual(r, {done: 1, errors: ["PO LXY-BAD has no vehicle"]});
  assert.deepEqual(nos((await board("admin")).confirm), ["LXY-BAD"]);
});

test("40 late POs still make one task (30 steps); other roles and guests are refused", async () => {
  for (let n = 11; n <= 50; n++) await po(n, "harsh", 1, true);
  await db.query("select lwb_late_dlv_task_sync()");
  const t = (await tasks("LATE_DELIVERY")).find(x => x.assigned_to === U.harsh); assert.match(t.title, /: 40$/); assert.equal(t.n, 30);
  await assert.rejects(board("gm"), /Only Admin/); await assert.rejects(board("bimal"), /Only Admin/);
  await assert.rejects(run("", "select lwb_late_dlv_board()", [], "anon"), /permission denied/);
  await assert.rejects(run("harsh", "select count(*) from lwb_late_dlv_updates"), /permission denied/);
  await assert.rejects(run("harsh", "select count(*) from lwb_late_dlv_rows()"), /permission denied/);
});

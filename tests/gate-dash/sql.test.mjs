import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_gate_dash_setup.sql on a small copy of the tables it reads (column names and types as in the live database).
const db = new PGlite(), U = n => '00000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0');
const admin = U(1), head = U(2), gm = U(3), gm2 = U(4), CC = U(51), RJ = U(52);
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION public.lwb_gate_today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE TABLE public.user_profiles(id uuid, role text);
CREATE FUNCTION public.lwb_gate_role(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT role FROM public.user_profiles WHERE id = p $$;
CREATE FUNCTION public.lwb_gate_is_holder(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p = '${gm}'::uuid $$;
CREATE TABLE public.orders(id uuid, order_no text, customer_name text, status text, sp_pallets int, sp_sheets int);
CREATE TABLE public.order_items(order_id uuid, sku_name text, ordered_qty numeric, approved_qty numeric, loaded_qty numeric, rate numeric, amount numeric);
CREATE TABLE public.dispatch_assignments(order_id uuid, vehicle_no text, driver_name text, driver_mobile text, assigned_at timestamptz, loading_started_at timestamptz, loading_completed_at timestamptz, loaded_from text);
CREATE TABLE public.lwb_po_out_delivery(order_id uuid, out_at timestamptz);
CREATE TABLE public.lwb_delivery_reports(order_id uuid, delivery_status text, reported_at timestamptz);
CREATE TABLE public.lwb_admin_order_marks(order_id uuid, kind text);
CREATE TABLE public.lwb_goods_inward(id uuid, invoice_no text, supplier_name text, received_date date, vehicle_no text, driver_name text, driver_mobile text, time_in timestamptz, time_out timestamptz, created_at timestamptz default now());
CREATE TABLE public.lwb_goods_inward_items(inward_id uuid, sku_id uuid, cases int, loose_pcs int, pcs_per_case_snapshot int);
CREATE TABLE public.lwb_purchase_checks(id uuid default gen_random_uuid(), inward_id uuid, has_damage boolean, created_at timestamptz default now());
CREATE TABLE public.lwb_companies(id uuid, name text, pack_unit text);
CREATE TABLE public.sku_master(id uuid, sku_name text, pcs_per_case int, is_active boolean default true, company_id uuid, pack_unit text, seq_no int);
CREATE TABLE public.lwb_live_stock(sku_id uuid, sku_name text, pcs_per_case int, saleable_pcs bigint);
CREATE TABLE public.lwb_driver_delivery_returns(id uuid default gen_random_uuid(), status text, created_at timestamptz default now(), goods_received_at timestamptz, count_status text, count_at timestamptz);
CREATE TABLE public.lwb_gate_returns(status text, count_at timestamptz);
CREATE TABLE public.lwb_gate_pallet_checks(check_day date, back_pallets int, back_sheets int);
CREATE TABLE public.lwb_gate_pallet_ins(day date, pallets int, sheets int, status text);
CREATE TABLE public.lwb_gate_cash_sales(day date, status text);
CREATE TABLE public.lwb_gate_visitors(day date, out_at timestamptz);
CREATE TABLE public.lwb_stock_audits(audit_date date, status text);
CREATE TABLE public.lwb_tasks(assigned_to uuid, status text, due_date date, priority text);
CREATE TABLE public.lwb_labour(day date, removed_at timestamptz);
INSERT INTO user_profiles VALUES ('${admin}','admin'),('${head}','manager'),('${gm}','warehouse'),('${gm2}','warehouse');
INSERT INTO lwb_companies VALUES ('${CC}','Coca-Cola','CASE'),('${RJ}','RAJNIGANDHA','BOX');
INSERT INTO sku_master(id,sku_name,pcs_per_case,company_id,seq_no) VALUES ('${U(61)}','COKE 250',24,'${CC}',2),('${U(62)}','KINLEY 1L',12,'${CC}',1),('${U(63)}','RAJNI 4G',10,'${RJ}',null);
INSERT INTO lwb_live_stock VALUES ('${U(61)}','COKE 250',24,250),('${U(63)}','RAJNI 4G',10,500);`);
const day = n => `((lwb_gate_today() - ${n})::timestamp + interval '10 hours') AT TIME ZONE 'Asia/Kolkata'`;
let oid = 100;
const O = async (no, st, {assigned = 0, loaded = null, out = null, rep = null, repDay = 0, veh = 'gj-05 ab 1', again = false} = {}) => {
  const id = '00000000-0000-4000-8000-000000000' + (++oid);
  await db.exec(`INSERT INTO orders VALUES ('${id}','${no}','PARTY ${no}','${st}',4,2);
  INSERT INTO order_items VALUES ('${id}','COKE 250',10,9,${loaded == null ? 'NULL' : 8},300,3000),('${id}','RAJNI 4G',5,5,${loaded == null ? 'NULL' : 5},900,4500);
  INSERT INTO dispatch_assignments VALUES ('${id}','${veh}','RAMESH','9800000001',${day(assigned)},NULL,${loaded == null ? 'NULL' : day(loaded)},'Shutter A');
  ${again ? `INSERT INTO dispatch_assignments VALUES ('${id}','OLD','X','1',${day(assigned + 1)},NULL,NULL,NULL);` : ''}
  ${out == null ? '' : `INSERT INTO lwb_po_out_delivery VALUES ('${id}',${day(out)});`} ${rep ? `INSERT INTO lwb_delivery_reports VALUES ('${id}','${rep}',${day(repDay)});` : ''}`);
};
await O('PEND', 'transport_allocated', {assigned: 2, again: true}); await O('LOAD', 'loading'); await O('GATE', 'loaded', {loaded: 1, assigned: 1});
await O('ROAD', 'dispatched', {loaded: 1, out: 0, assigned: 1}); await O('DONE', 'dispatched', {loaded: 0, out: 0, rep: 'DELIVERED'});
await O('Y1', 'dispatched', {assigned: 1, loaded: 1, out: 1, rep: 'PARTIAL', repDay: 0}); await O('W6', 'dispatched', {assigned: 6, loaded: 6, out: 6, rep: 'NOT_DELIVERED', repDay: 5});
await O('W7', 'delivered', {assigned: 7, loaded: 7, out: 7}); await O('CAN', 'cancelled'); await O('OLDPEND', 'transport_allocated', {assigned: 40});
await db.exec(`
INSERT INTO lwb_goods_inward VALUES ('${U(71)}','26-1','CO','${'2000-01-01'}','x',null,null,null,null),('${U(72)}','26-2','CO',lwb_gate_today(),'gj 6 x 1','B','98',now(),null),('${U(73)}','~old','CO',lwb_gate_today(),'z',null,null,null,null),('${U(74)}','26-3','CO',lwb_gate_today()-1,'y',null,null,null,null);
INSERT INTO lwb_goods_inward_items VALUES ('${U(72)}','${U(61)}',100,12,24); INSERT INTO lwb_purchase_checks(inward_id,has_damage) VALUES ('${U(74)}',true);
INSERT INTO lwb_driver_delivery_returns(status,count_status,count_at) VALUES ('APPROVED',null,null),('APPROVED','WAITING',now()),('PENDING_OFFICE',null,null);
INSERT INTO lwb_gate_returns VALUES ('DRIVER',now()),('VERIFIED',now()),('CANCELLED',now());
INSERT INTO lwb_gate_pallet_checks VALUES (lwb_gate_today(),3,1); INSERT INTO lwb_gate_pallet_ins VALUES (lwb_gate_today(),2,0,'PENDING'),(lwb_gate_today(),9,9,'REJECTED');
INSERT INTO lwb_gate_cash_sales VALUES (lwb_gate_today(),'WAITING'),(lwb_gate_today()-1,'OUT'); INSERT INTO lwb_gate_visitors VALUES (lwb_gate_today(),null),(lwb_gate_today()-1,now());
INSERT INTO lwb_stock_audits VALUES (lwb_gate_today()-1,'SUBMITTED'),(lwb_gate_today()-2,'SUBMITTED'),(lwb_gate_today(),'DRAFT');
INSERT INTO lwb_tasks VALUES ('${gm}','OPEN',lwb_gate_today()-1,'URGENT'),('${gm}','DONE',lwb_gate_today(),'NORMAL'),('${gm2}','OPEN',lwb_gate_today(),'NORMAL');
INSERT INTO lwb_labour VALUES (lwb_gate_today(),null),(lwb_gate_today(),now()),(lwb_gate_today()-3,null);`);
const sql = await readFile(new URL('../../lwb_gate_dash_setup.sql', import.meta.url), 'utf8');
await db.exec(sql); await db.exec(sql);
const dash = async (u, r) => { await db.query("select set_config('request.jwt.claim.sub',$1,false)", [u]); return (await db.query('select lwb_gate_dash($1) d', [r])).rows[0].d; };
const nos = d => Object.fromEntries(d.sales.map(s => [s.no, s.state]));

test('each PO is in one day only; open POs are under Today', async () => {
  const t = await dash(gm, 'TODAY');
  assert.deepEqual(nos(t), {PEND: 'PENDING', LOAD: 'LOADING', GATE: 'GATE', ROAD: 'ROAD', DONE: 'DELIVERED'});
  assert.equal(t.sales.find(s => s.no === 'PEND').veh, 'GJ05AB1', 'latest vehicle of the PO');
  assert.deepEqual(t.sales.find(s => s.no === 'LOAD').items, [{s: 'COKE 250', q: 9, u: 'CASE'}, {s: 'RAJNI 4G', q: 5, u: 'BOX'}]);
  assert.equal(t.sales.find(s => s.no === 'GATE').items[0].q, 8, 'loaded quantity once loaded');
  assert.deepEqual(nos(await dash(gm, 'YDAY')), {Y1: 'DELIVERED'});
  assert.deepEqual(nos(await dash(gm, 'WEEK')), {...nos(t), Y1: 'DELIVERED', W6: 'NOT_DELIVERED'}, 'nothing older than 7 days');
});
test('purchase, returns, pallets and the other boxes', async () => {
  const t = await dash(gm, 'TODAY'), y = await dash(gm, 'YDAY'), w = await dash(gm, 'WEEK');
  assert.deepEqual(t.purchase.map(p => [p.inv, p.veh, p.checked_at, p.items]), [['26-2', 'GJ6X1', null, [{s: 'COKE 250', q: 100.5, u: 'CASE'}]]]);
  assert.equal(y.purchase[0].damage, true); assert.equal(w.purchase.length, 2);
  assert.deepEqual(t.returns, {todo: 2, done: 2});
  assert.deepEqual(t.pallet, {out_p: 8, out_s: 4, back_p: 5, back_s: 1});
  assert.deepEqual([t.cash, y.cash.done, t.guest, y.guest.n], [{wait: 1, ok: 0, done: 0}, 1, {inside: 1, n: 1}, 1]);
  assert.deepEqual([t.audit, y.audit.done, w.audit], [{done: 0, draft: 1, nights: 1}, 1, {done: 2, draft: 1, nights: 7}]);
  assert.deepEqual([t.task, t.labour, w.labour], [{open: 1, late: 1, urgent: 1}, 1, 2]);
  assert.deepEqual(t.stock, [{s: 'COKE 250', c: 10, p: 10}], 'Coca-Cola only');
});
test('no rate or amount leaves the function; only holder, Sales Head and Admin; no other range', async () => {
  assert.doesNotMatch(JSON.stringify(await dash(gm, 'WEEK')), /rate|amount|3000|4500|₹/i);
  await dash(head, 'TODAY'); await dash(admin, 'YDAY');
  await assert.rejects(dash(gm2, 'TODAY'), /Only today's gate duty holder/); await assert.rejects(dash(gm, 'MONTH'), /Last 7 days/);
  assert.equal((await db.query("select has_function_privilege('anon','public.lwb_gate_dash(text)','execute') v")).rows[0].v, false);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_gate_bill_once_setup.sql (Mohit, 24 Dec 2026) on top of lwb_gate_bill_check_setup.sql, on a tiny copy of what they read.
const db = new PGlite(), U = n => '00000000-0000-4000-8000-00000000000' + n;
const admin = U(1), gm = U(3), gm2 = U(4), acc = U(6), A = U(7), C = U(8), K = U(9), K2 = U(5);
const read = f => readFile(new URL('../../' + f, import.meta.url), 'utf8');
const key = (await read('lwb_tally_invoice_no_rules_setup.sql')).match(/CREATE OR REPLACE FUNCTION public\.lwb_tally_no_key[\s\S]*?\$fn\$;/)[0];
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key, full_name text, role text, active boolean);
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text);
CREATE TABLE public.lwb_customer_master(customer_name text, is_cash_sale boolean);
CREATE TABLE public.lwb_tally_invoices(order_id uuid primary key, invoice_no text NOT NULL, invoice_date date NOT NULL, note text, entered_by uuid NOT NULL,
  amount numeric, bills jsonb NOT NULL DEFAULT '[]', made_by_role text, verify_needed boolean NOT NULL DEFAULT false);
CREATE TABLE public.erp_notifications(user_id uuid, title text, message text, notification_type text, order_id uuid, is_read boolean NOT NULL DEFAULT false);
CREATE TABLE public.sent(id uuid, checks jsonb);
CREATE TABLE public.bells(u uuid, typ text, title text, msg text, ref text);
CREATE FUNCTION public.lwb_is_cash_sale_party(p_name text) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE c.is_cash_sale AND upper(btrim(c.customer_name)) = upper(btrim(coalesce(p_name,'')))) $$;
CREATE FUNCTION public.lwb_gate_today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION public.lwb_gate_role(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT role FROM public.user_profiles WHERE id = p $$;
CREATE FUNCTION public.lwb_gate_name(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT full_name FROM public.user_profiles WHERE id = p $$;
CREATE FUNCTION public.lwb_gate_is_holder(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p = '${gm}'::uuid $$;
CREATE FUNCTION public.lwb_gate_bell(p uuid[], t text, a text, m text, rt text, r text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.bells SELECT x, t, a, m, r FROM unnest(p) x $$;
-- like the live lwb_gate_out: refuses a PO without its Tally bill
CREATE FUNCTION public.lwb_gate_out(p_ids uuid[], p_vehicle text, p_checks jsonb, p_note text DEFAULT NULL) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN IF EXISTS (SELECT 1 FROM unnest(p_ids) x WHERE NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = x)) THEN RAISE EXCEPTION 'Tally bill not made yet'; END IF;
  INSERT INTO public.sent SELECT x, p_checks FROM unnest(p_ids) x; RETURN cardinality(p_ids); END $$;
${key}
INSERT INTO public.user_profiles VALUES ('${admin}','MOHIT','admin',true),('${gm}','MAHESH','warehouse',true),('${gm2}','SURESH','warehouse',true),('${acc}','YOGESH','accounts',true);
INSERT INTO public.lwb_customer_master VALUES ('CASH SALE', true), ('SHREE STORE', false);
INSERT INTO public.orders VALUES ('${A}','LXY-1','SHREE STORE'),('${C}','LXY-3','SHREE STORE'),('${K}','LXY-4','CASH SALE'),('${K2}','LXY-5','Cash Sale ');
INSERT INTO public.lwb_tally_invoices(order_id, invoice_no, invoice_date, entered_by, amount, made_by_role) VALUES ('${A}','LWB/26-27/0371',current_date,'${acc}',12000.40,'cashier');`);
for (const f of ['lwb_gate_bill_check_setup.sql', 'lwb_gate_bill_once_setup.sql', 'lwb_gate_bill_once_setup.sql']) await db.exec(await read(f)); // safe to run again
const as = u => db.query("select set_config('request.jwt.claim.sub',$1,false)", [u]);
const val = async (q, p) => Object.values((await db.query(q, p)).rows[0])[0];
const out = (ids, bills) => val('select lwb_gate_out_bills($1,$2,$3,null,$4)', [ids, 'GJ05AB1234', {}, JSON.stringify(bills)]);
const L = (no, amount) => ({no, amount});

test('what the gate must type: nothing for a made bill, the bill for a Cash Sale without one', async () => {
  await as(gm);
  assert.deepEqual(await val('select lwb_gate_bill_need($1)', [[A, C, K]]), {[A]: 'made', [K]: 'cash'});
  await as(gm2); await assert.rejects(val('select lwb_gate_bill_need($1)', [[A]]), /Only today's gate duty holder/);
});

test('a bill the Cashier made goes out without typing; another party without a bill waits', async () => {
  await as(gm);
  await assert.rejects(out([A, C], {}), /Tally bill not made yet: LXY-3/);
  assert.equal(await out([A], {}), 1);
  assert.deepEqual((await db.query("select order_id, lines from lwb_gate_bill_entries where kind='OUT'")).rows, [{order_id: A, lines: []}]);
});

test('Cash Sale: the typed bill is saved, to verify, and Accounts gets a bell', async () => {
  await as(gm);
  await assert.rejects(out([K], {}), /Enter the bill number and amount of LXY-4/);
  for (const bad of ['', '0', 'abc', '-5']) await assert.rejects(out([K], {[K]: [L('C/88', bad)]}), /Enter the amount/);
  await assert.rejects(out([K], {[K]: [L('C/88', '100'), L('c/88', '200')]}), /entered twice/);
  assert.equal(await val('select count(*)::int from lwb_tally_invoices where order_id=$1', [K]), 0, 'nothing saved when refused');
  assert.equal(await out([K], {[K]: [L(' C/88 ', '1,170')]}), 1);
  const t = (await db.query('select * from lwb_tally_invoices where order_id=$1', [K])).rows[0];
  assert.equal(t.invoice_no, 'C/88'); assert.equal(Number(t.amount), 1170); assert.equal(t.made_by_role, 'gate'); assert.equal(t.verify_needed, true);
  assert.equal(t.entered_by, gm); assert.deepEqual(t.bills, [{firm: 'CASH SALE', no: 'C/88', amount: 1170}]);
  const n = (await db.query("select user_id, title, message from erp_notifications where notification_type='TALLY_BILL_VERIFY' order by user_id")).rows;
  assert.deepEqual(n.map(x => x.user_id), [admin, acc]); assert.match(n[0].title, /LXY-4/); assert.match(n[0].message, /gate entered the Tally bill C\/88 \(₹1170/);
  assert.equal(await val("select lines::text from lwb_gate_bill_entries where order_id=$1", [K]), '[{"no": " C/88 ", "amount": "1,170"}]');
  // the cash sale name is matched without case or spaces; a typed bill for a made bill is ignored
  assert.equal(await out([K2, A], {[K2]: [L('C/89', '910')], [A]: [L('wrong', '1')]}), 2);
  assert.equal(await val('select invoice_no from lwb_tally_invoices where order_id=$1', [A]), 'LWB/26-27/0371');
});

test('rights', async () => {
  const may = (r, f) => val(`select has_function_privilege('${r}','${f}','execute')`);
  assert.equal(await may('authenticated', 'public.lwb_gate_cash_bill(uuid,jsonb)'), false);
  assert.equal(await may('authenticated', 'public.lwb_gate_bill_need(uuid[])'), true);
  assert.equal(await may('anon', 'public.lwb_gate_bill_need(uuid[])'), false);
  assert.equal(await may('authenticated', 'public.lwb_gate_out_bills(uuid[],text,jsonb,text,jsonb)'), true);
});

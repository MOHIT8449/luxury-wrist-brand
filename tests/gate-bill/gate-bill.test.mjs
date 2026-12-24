import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_gate_bill_check_setup.sql on a tiny copy of what it reads. The number key is the live function's own text.
const db = new PGlite(), U = n => '00000000-0000-4000-8000-00000000000' + n;
const admin = U(1), gm = U(3), gm2 = U(4), acc = U(6), A = U(7), B = U(8), C = U(9);
const read = f => readFile(new URL('../../' + f, import.meta.url), 'utf8');
const key = (await read('lwb_tally_invoice_no_rules_setup.sql')).match(/CREATE OR REPLACE FUNCTION public\.lwb_tally_no_key[\s\S]*?\$fn\$;/)[0];
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key, full_name text, role text, active boolean);
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text);
CREATE TABLE public.lwb_tally_invoices(order_id uuid primary key, invoice_no text, amount numeric(14,2), bills jsonb NOT NULL DEFAULT '[]');
CREATE TABLE public.sent(id uuid, checks jsonb);
CREATE TABLE public.bells(u uuid, typ text, title text, msg text, ref text);
CREATE FUNCTION public.lwb_gate_today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION public.lwb_gate_role(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT role FROM public.user_profiles WHERE id = p $$;
CREATE FUNCTION public.lwb_gate_name(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT full_name FROM public.user_profiles WHERE id = p $$;
CREATE FUNCTION public.lwb_gate_is_holder(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p = '${gm}'::uuid $$;
CREATE FUNCTION public.lwb_gate_bell(p uuid[], t text, a text, m text, rt text, r text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.bells SELECT x, t, a, m, r FROM unnest(p) x $$;
CREATE FUNCTION public.lwb_gate_out(p_ids uuid[], p_vehicle text, p_checks jsonb, p_note text DEFAULT NULL) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN IF (p_checks->>'count')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'Tick both'; END IF; INSERT INTO public.sent SELECT x, p_checks FROM unnest(p_ids) x; RETURN cardinality(p_ids); END $$;
GRANT EXECUTE ON FUNCTION public.lwb_gate_out(uuid[],text,jsonb,text) TO authenticated;
${key}
INSERT INTO public.user_profiles VALUES ('${admin}','MOHIT','admin',true),('${gm}','MAHESH','warehouse',true),('${gm2}','SURESH','warehouse',true),('${acc}','YOGESH','accounts',true);
INSERT INTO public.orders VALUES ('${A}','LXY-1','SHREE STORE'),('${B}','LXY-2','TWO FIRMS'),('${C}','LXY-3','NO BILL');
INSERT INTO public.lwb_tally_invoices VALUES ('${A}','LWB/26-27/0371',12000.40,'[]'),
  ('${B}','55, 56',3000,'[{"firm":"X","no":"55","amount":1000},{"firm":"Y","no":"56","amount":2000}]');`);
const sql = await read('lwb_gate_bill_check_setup.sql');
await db.exec(sql); await db.exec(sql); // safe to run again
const as = u => db.query("select set_config('request.jwt.claim.sub',$1,false)", [u]);
const val = async (q, p) => Object.values((await db.query(q, p)).rows[0])[0];
const check = (o, l) => val('select lwb_gate_bill_check($1,$2)', [o, JSON.stringify(l)]);
const out = (ids, bills, checks = {}) => val('select lwb_gate_out_bills($1,$2,$3,null,$4)', [ids, 'GJ05AB1234', checks, JSON.stringify(bills)]);
const L = (no, amount) => ({no, amount});

test('number and amount are matched, and the right values are never told', async () => {
  await as(gm);
  assert.deepEqual(await val('select lwb_gate_bill_info($1)', [[A, B, C]]), {[A]: 1, [B]: 2});
  assert.deepEqual(await check(A, [L('lwb/26-27/0371', '12,000')]), {ok: true, lines: [L(true, true)]});
  assert.equal((await check(A, [L('371', '12000.40')])).ok, true, 'last digits are enough');
  assert.deepEqual(await check(A, [L('371', '12500')]), {ok: false, lines: [L(true, false)]});
  assert.deepEqual(await check(A, [L('71', '12000')]), {ok: false, lines: [L(false, false)]});
  for (const bad of ['', '0', 'abc', '-5']) assert.equal((await check(A, [L('371', bad)])).ok, false, bad);
  assert.equal((await check(A, [])).ok, false);
  assert.equal((await check(B, [L('56', '2000'), L('55', '1000')])).ok, true, 'any order');
  assert.equal((await check(B, [L('55', '1000')])).ok, false, 'one bill missing');
  assert.equal((await check(B, [L('55', '1000'), L('55', '1000')])).ok, false, 'same bill twice');
  await assert.rejects(check(C, [L('1', '1')]), /not entered the bill/);
  await as(gm2); await assert.rejects(check(A, [L('371', '12000')]), /Only today's gate duty holder/);
});

test('round off: exactly Rs 1 more or less still matches, more does not', async () => {
  await as(gm);
  for (const a of ['1001', '999', '1000.60']) assert.equal((await check(B, [L('55', a), L('56', '2000')])).ok, true, a);
  for (const a of ['1001.01', '998.99', '1002', '998']) assert.equal((await check(B, [L('55', a), L('56', '2000')])).ok, false, a);
});

test('out only when every bill matches; the old call is closed to logins', async () => {
  await as(gm);
  await assert.rejects(out([A, B], {[A]: [L('371', '12000')]}), /LXY-2 does not match/);
  await assert.rejects(out([C], {}), /Tally bill not made yet: LXY-3/);
  assert.equal(await val('select count(*)::int from lwb_gate_bill_entries'), 0);
  assert.equal(await out([A, B], {[A]: [L('371', '12000')], [B]: [L('55', '1000'), L('56', '2000')]}), 2);
  assert.equal(await val("select count(*)::int from sent where (checks->>'bill')::boolean"), 2);
  assert.equal(await val("select count(*)::int from lwb_gate_bill_entries where kind='OUT' and by_name='MAHESH'"), 2);
  await as(gm2); await assert.rejects(out([A], {[A]: [L('371', '12000')]}), /Only today's gate duty holder/);
  const may = f => val(`select has_function_privilege('authenticated','${f}','execute')`);
  assert.equal(await may('public.lwb_gate_out(uuid[],text,jsonb,text)'), false);
  assert.equal(await may('public.lwb_gate_bill_match(uuid,jsonb)'), false);
  assert.equal(await may('public.lwb_gate_bill_lines(uuid)'), false);
  assert.equal(await may('public.lwb_gate_out_bills(uuid[],text,jsonb,text,jsonb)'), true);
  assert.equal(await val("select has_function_privilege('anon','public.lwb_gate_bill_check(uuid,jsonb)','execute')"), false);
  assert.equal(await val("select has_table_privilege('authenticated','public.lwb_gate_bill_entries','select')"), false);
});

test('Tell Accounts: one bell for the same entry', async () => {
  await as(gm);
  const tell = l => val('select lwb_gate_bill_tell($1,$2,$3)', [A, JSON.stringify(l), 'GJ05AB1234']);
  await assert.rejects(tell([L('371', '12000')]), /matches/);
  assert.equal(await tell([L('371', '12500')]), true);
  assert.equal(await tell([L('371', '12500')]), false);
  const b = (await db.query('select * from bells order by u')).rows;
  assert.deepEqual(b.map(x => x.u), [admin, acc]);
  assert.match(b[0].title, /LXY-1 SHREE STORE/); assert.match(b[0].msg, /371 ₹12500.*GJ05AB1234/); assert.equal(b[0].ref, A);
});

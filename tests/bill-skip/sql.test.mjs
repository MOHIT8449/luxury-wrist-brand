import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_bill_skip_setup.sql on a tiny copy of the tables it reads (no live database).
const db = new PGlite(), U = n => `00000000-0000-4000-8000-00000000000${n}`;
const NB = 'NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id)';
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key, full_name text, role text, active boolean);
CREATE FUNCTION public.lwb_tally_staff() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role IN ('accounts','admin')) $$;
CREATE FUNCTION public.lwb_bill_cashier() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
CREATE FUNCTION public.lwb_acc_cashier() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
CREATE FUNCTION public.lwb_admin_po_blind() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
CREATE FUNCTION public.lwb_admin_po_makers() RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT '{}'::uuid[] $$;
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key, order_no text, customer_name text, status text, created_by uuid, created_at timestamptz);
CREATE TABLE public.lwb_tally_invoices(order_id uuid primary key, invoice_no text);
CREATE FUNCTION public.lwb_task_acc_late_sync() RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.orders o WHERE o.status='loaded' AND ${NB}; $$;
CREATE FUNCTION public.lwb_my_verify_queue() RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.orders o WHERE o.status='loaded' AND ${NB}; $$;
INSERT INTO public.user_profiles VALUES ('${U(1)}','ADMIN','admin',true),('${U(2)}','ACC','accounts',true),('${U(3)}','SALES','salesman',true);`);
const J = 'SHREE JAGDISH TRADER (BARDOLI)';
const po = async (no, party, at, st = 'loaded') => (await db.query('insert into orders(order_no,customer_name,status,created_at) values($1,$2,$3,$4) returning id', [no, party, st, at])).rows[0].id;
const a = await po('LXY-00109', J, '2026-11-05'), b = await po('LXY-00113', J, '2026-11-05'), billed = await po('LXY-00127', J, '2026-11-05'),
  other = await po('LXY-00151', 'SOMEBODY ELSE', '2026-11-05'), later = await po('LXY-01593', J, '2026-12-28', 'loading'), x = await po('LXY-00114', 'ANKIT', '2026-11-05');
await db.query("insert into lwb_tally_invoices values($1,'1')", [billed]);
const sql = await readFile(new URL('../../lwb_bill_skip_setup.sql', import.meta.url), 'utf8');
await db.exec(sql);
const as = n => db.query("select set_config('request.jwt.claim.sub',$1,false)", [n ? U(n) : '']);
const list = async () => (await db.query('select lwb_bill_skip_list() j')).rows[0].j.map(r => r.order_id);
const set = (ids, off, why = null) => db.query('select lwb_bill_skip_set($1,$2,$3) n', [ids, off, why]).then(r => r.rows[0].n);
const n = async f => Number((await db.query(`select ${f}() n`)).rows[0].n);

test('only the chosen POs with the right party and no bill go off; counts follow', async () => {
  await as(2); assert.deepEqual(await list(), [a, b]);
  for (const f of ['lwb_task_acc_late_sync', 'lwb_my_verify_queue']) assert.equal(await n(f), 2); // other + x
});
test('Admin puts back; running the file again keeps it back', async () => {
  await as(1); assert.equal(await set([a], false), 1); await db.exec(sql);
  assert.deepEqual(await list(), [b]); assert.equal(await n('lwb_my_verify_queue'), 3);
  assert.equal(await set([a], true, 'old PO'), 1); assert.deepEqual(await list(), [a, b]);
});
test('refused: no reason, billed PO, PO not loaded, other roles, not signed in', async () => {
  await as(1);
  await assert.rejects(set([x], true), /reason/); await assert.rejects(set([billed], true, 'old PO'), /already made/); await assert.rejects(set([later], true, 'old PO'), /Not loaded/);
  for (const u of [2, 3, 0]) { await as(u); await assert.rejects(set([x], true, 'old PO'), /Admin only/); }
  await as(3); await assert.rejects(list(), /required/); await as(0); await assert.rejects(list(), /required/);
  const g = (await db.query("select has_table_privilege('authenticated','lwb_bill_skips','select') t, has_function_privilege('anon','lwb_bill_skip_list()','execute') f")).rows[0];
  assert.deepEqual(g, {t: false, f: false});
});

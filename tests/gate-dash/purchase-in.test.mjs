import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_gate_purchase_in_setup.sql (Mohit, 28 Dec 2026) on a tiny copy of what it reads.
const db = new PGlite(), U = n => '00000000-0000-4000-8000-00000000000' + n, admin = U(1), head = U(2), gm = U(3), gm2 = U(4);
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.people(id uuid, name text, role text); INSERT INTO people VALUES ('${admin}','MOHIT','admin'),('${head}','VISHAL','manager'),('${gm}','MAHESH','warehouse'),('${gm2}','SURESH','warehouse');
CREATE FUNCTION public.lwb_gate_today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION public.lwb_gate_role(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT role FROM public.people WHERE id = p $$;
CREATE FUNCTION public.lwb_gate_name(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT name FROM public.people WHERE id = p $$;
CREATE FUNCTION public.lwb_gate_is_holder(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p IS NOT DISTINCT FROM '${gm}'::uuid $$;
CREATE TABLE public.lwb_gate_log(id bigserial, kind text CHECK (kind IN ('OTHER_IN')), title text, vehicle_no text, detail jsonb, note text);
CREATE FUNCTION public.lwb_gate_add_log(k text, t text, v text, o uuid[], i uuid, d jsonb, n text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO public.lwb_gate_log(kind,title,vehicle_no,detail,note) VALUES (k,t,v,d,n) RETURNING id $$;
CREATE TABLE public.lwb_goods_inward(invoice_no text, vehicle_no text, driver_name text, driver_mobile text, received_date date, created_at timestamptz default now());
INSERT INTO public.lwb_goods_inward VALUES ('7012','GJ05 BU 4860','BHARAT','9800000002',current_date);`);
const sql = await readFile(new URL('../../lwb_gate_purchase_in_setup.sql', import.meta.url), 'utf8'); await db.exec(sql); await db.exec(sql);
const as = u => db.query("select set_config('request.jwt.claim.sub',$1,false)", [u]);
const val = async (q, p) => Object.values((await db.query(q, p)).rows[0])[0];
const add = (...a) => val('select lwb_gate_purchase_in_add($1,$2,$3,$4)', a), list = (r = 'TODAY') => val('select lwb_gate_purchase_in_list($1)', [r]);

test('holder adds; cleaned, listed, bill found by invoice number, last driver known', async () => {
  await as(gm); await add(' 7012 ', 'gj05 bu 4860', 'Bharat', '+91 98000 00002'); await add('7013a', 'DD01E9706', '', '');
  const l = await list(); assert.deepEqual(l.rows.map(x => [x.inv, x.veh, x.driver, x.mobile, x.bill]), [['7013A', 'DD01E9706', null, null, false], ['7012', 'GJ05BU4860', 'Bharat', '9800000002', true]]);
  assert.equal(l.known.find(k => k.v === 'GJ05BU4860').m, '9800000002'); assert.equal((await list('YDAY')).rows.length, 0);
  assert.equal(await val('select count(*)::int from lwb_gate_log'), 2);
});
test('wrong or double entries are refused', async () => {
  await as(gm); await assert.rejects(add('', 'GJ05BU4860', null, null), /invoice number/); await assert.rejects(add('1', 'GJ', null, null), /full vehicle/);
  await assert.rejects(add('1', 'GJ05BU4860', null, '98'), /10 digits/); await assert.rejects(add('7012', 'GJ05-BU-4860', null, null), /already added/);
});
test('remove takes it off the list, then it can be added again', async () => {
  await as(gm); const id = (await list()).rows[1].id; await val('select lwb_gate_purchase_in_remove($1)', [id]); assert.equal((await list()).rows.length, 1);
  await assert.rejects(val('select lwb_gate_purchase_in_remove($1)', [id]), /today/); assert.ok(await add('7012', 'GJ05BU4860', null, null));
  assert.match(await val("select note from lwb_gate_log where note is not null"), /removed/);
});
test('rights: another Godown Manager nothing, Sales Head only looks, Admin all', async () => {
  await as(gm2); await assert.rejects(list(), /holder/); await assert.rejects(add('9', 'GJ05BU4860', null, null), /holder/);
  await as(head); assert.ok((await list()).rows.length); await assert.rejects(add('9', 'GJ05BU4860', null, null), /holder/); await as(admin); assert.ok(await add('9', 'GJ05BU4860', null, null));
  assert.equal(await val("select has_function_privilege('anon','public.lwb_gate_purchase_in_add(text,text,text,text)','execute')"), false);
  assert.equal(await val("select has_table_privilege('authenticated','public.lwb_gate_purchase_in','select')"), false);
});

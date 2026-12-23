// lwb_driver_party_return_setup.sql on PGlite: driver's optional return entry, the godown's count, one entry per party, driver's box.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const id = n => '00000000-0000-4000-8000-00000000000' + n, ids = {drv: id(9), drv2: id(8), admin: id(1), gm: id(2), gm2: id(4), sales: id(3), acc: id(5)};
const root = f => readFile(new URL('../../' + f, import.meta.url), 'utf8');
const src = await readFile(new URL('./stage.test.mjs', import.meta.url), 'utf8');
const old = await readFile(new URL('../driver-trip/driver-trip-v2.test.mjs', import.meta.url), 'utf8');
const fill = s => s.replace(/\$\{ids\.(\w+)\}/g, (_, k) => ids[k]).replace(/\\\\/g, '\\');
const db = new PGlite();
await db.exec(fill(old.slice(old.indexOf('await db.exec(`') + 15, old.indexOf('`);\nfor (const f of')).replace(/INSERT INTO[\s\S]*$/, '')));
await db.exec(fill(src.slice(src.indexOf('await db.exec(`\nALTER') + 15, src.indexOf('`);\nfor (const f of'))));
await db.exec(`
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS is_active boolean DEFAULT true;
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key, salesman_id uuid);
CREATE TABLE IF NOT EXISTS public.erp_notifications(id serial primary key, user_id uuid, title text, message text, notification_type text, order_id uuid, is_read boolean default false);
ALTER TABLE public.erp_notifications ADD COLUMN IF NOT EXISTS ref_type text, ADD COLUMN IF NOT EXISTS ref_id text, ADD COLUMN IF NOT EXISTS is_read boolean DEFAULT false;
CREATE TABLE IF NOT EXISTS public.sku_master(id uuid default gen_random_uuid() primary key, sku_name text, pcs_per_case int, is_active boolean);
CREATE TABLE public.lwb_stock_moves(id serial primary key, batch_id uuid, kind text, from_bucket text, to_bucket text, sku_id uuid, sku_name text, pcs_per_case int, qty_pcs bigint, requested_pcs bigint, move_date date,
  reason text, note text, source text, status text, requested_by uuid, requested_at timestamptz, decided_by uuid, decided_at timestamptz, decision_note text, order_id uuid, return_item_id uuid unique);
CREATE FUNCTION public.lwb_stx_today() RETURNS date LANGUAGE sql AS $$ SELECT current_date $$;
CREATE FUNCTION public.lwb_rc_qty(p_pcs bigint, p_per integer) RETURNS text LANGUAGE sql AS $$ SELECT p_pcs::text || ' pcs' $$;
CREATE FUNCTION public.lwb_return_gm(p uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT '${ids.gm}'::uuid $$;
CREATE FUNCTION public.lwb_my_verify_queue() RETURNS TABLE (item text, label text, cnt integer, amount numeric, page text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE v_role text; v_all boolean;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  v_all := v_role = 'admin';

  -- Accounts: loaded vehicles without a Tally bill
  IF v_all OR v_role = 'accounts' THEN NULL; END IF;
END $fn$;
CREATE FUNCTION public.lwb_return_count(a uuid,b jsonb,c text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"exp_cs":0}'::jsonb $$;
CREATE FUNCTION public.lwb_return_verify(a uuid,b boolean,c text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"x":"EXPIRY"}'::jsonb $$;
INSERT INTO public.user_profiles VALUES ('${ids.gm2}','warehouse',true,'G2',null),('${ids.acc}','accounts',true,'AC',null);
INSERT INTO public.sku_master(sku_name, pcs_per_case, is_active) VALUES ('COLA 1L',12,true),('WATER',24,true),('OLD ITEM',10,false);`);
for (const f of ['lwb_driver_trip_setup.sql', 'lwb_driver_trip_phone_only.sql', 'lwb_driver_trip_fixes_setup.sql', 'lwb_driver_trip_v2_setup.sql', 'lwb_driver_stage_view_setup.sql', 'lwb_return_no_bill_setup.sql', 'lwb_return_expiry_setup.sql', 'lwb_driver_party_return_setup.sql', 'lwb_driver_party_return_setup.sql']) await db.exec(await root(f));
const O = n => '30000000-0000-4000-8000-00000000000' + n;
for (const [n, party, mob] of [[1, 'FAR SHOP', '9876500001'], [2, 'NEAR SHOP', '9876500001'], [3, 'LATER SHOP', '9876500001'], [4, 'OTHER SHOP', '9876500002']]) await db.exec(`INSERT INTO lwb_customer_master(id, customer_name, city) VALUES ('20000000-0000-4000-8000-00000000000${n}','${party}','Surat');
  INSERT INTO lwb_party_salesman VALUES ('20000000-0000-4000-8000-00000000000${n}','${ids.sales}'); INSERT INTO orders VALUES ('${O(n)}','PO-${n}','${party}','loaded');
  INSERT INTO dispatch_assignments(order_id, vehicle_no, driver_mobile, driver_name, loading_completed_at) VALUES ('${O(n)}','GJ05AB1234','${mob}','TEST DRIVER',now());`);
await db.exec(`INSERT INTO lwb_dtrip(driver_id, status, stops, started_at) VALUES ('${ids.drv}','STARTED',ARRAY['${O(1)}','${O(2)}']::uuid[],now())`);
async function call(who, q, args = []) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || '']);
  await db.exec(who === 'anon' ? 'SET ROLE anon' : 'SET ROLE authenticated');
  try { return (await db.query(q, args)).rows[0]?.j; } finally { await db.exec('RESET ROLE'); }
}
const save = (who, n, lines, note) => call(who, 'select lwb_driver_return_save($1,$2::jsonb,$3) j', [O(n), JSON.stringify(lines), note || null]);
const form = (who, n) => call(who, 'select lwb_driver_return_form($1) j', [O(n)]), list = who => call(who, 'select lwb_gate_return_list() j');
const add = (who, p) => call(who, 'select lwb_gate_return_add($1::jsonb) j', [JSON.stringify(p)]), box = async () => (await call('drv', 'select lwb_dtrip_today() j')).returns;
const bells = async (u, t) => (await db.query('select count(*)::int n from erp_notifications where user_id=$1 and notification_type=$2 and not is_read', [ids[u], t])).rows[0].n;
const L = [{sku_name: 'cola 1l', kind: 'EXPIRY', cs: 2, pcs: 3}, {sku_name: 'COLA 1L', kind: 'LEAKAGE', pcs: 5}, {sku_name: 'WATER', kind: 'DAMAGE', cs: 1}];
let first;

test('only the driver, only his PO that is out or delivered today', async () => {
  const f = await form('drv', 1); assert.deepEqual(f, {mine: null, skus: [{per: 12, sku: 'COLA 1L'}, {per: 24, sku: 'WATER'}], counted: null});
  for (const [w, n] of [['drv', 3], ['drv', 4], ['drv2', 1], ['gm', 1], ['admin', 1]]) { await assert.rejects(form(w, n), /your delivery of today/); await assert.rejects(save(w, n, L), /your delivery of today/); }
  await assert.rejects(save('anon', 1, L), /permission denied/); await assert.rejects(call('drv', 'select lwb_driver_return_ok($1) j', [O(1)]), /permission denied/);
  await assert.rejects(call('drv', 'select count(*) j from lwb_gate_returns'), /permission denied/);
});
test('wrong lines are refused and nothing is saved', async () => {
  for (const [l, re] of [[[{sku_name: 'NOPE', kind: 'EXPIRY', cs: 1}], /from the list/], [[{sku_name: 'WATER', kind: 'X', cs: 1}], /why the goods/], [[{sku_name: 'WATER', kind: 'GOOD'}], /quantity/], [[{sku_name: 'WATER', kind: 'GOOD', cs: -1}], /whole cases/], [[{sku_name: 'WATER', kind: 'GOOD', cs: 1.5}], /whole cases/], [[L[0], L[0]], /twice/], [[], /at least one/], [{}, /Check the items/]]) await assert.rejects(save('drv', 1, l), re);
  assert.deepEqual(await box(), []);
});
test('saved: his box shows it, his godown manager gets one bell, no stock moves; he can change it', async () => {
  first = await save('drv', 1, [L[0]]); assert.equal((await save('drv', 1, L, 'old stock')).return_no, first.return_no);
  const r = await box(); assert.equal(r.length, 1); assert.equal(r[0].mine, true); assert.equal(r[0].party, 'FAR SHOP');
  assert.deepEqual(r[0].items, [{sku: 'COLA 1L', cases: 2, pcs: 3, reason: 'Expiry'}, {sku: 'COLA 1L', cases: 0, pcs: 5, reason: 'Leakage'}, {sku: 'WATER', cases: 1, pcs: 0, reason: 'Damage'}]);
  assert.deepEqual([await bells('gm', 'DRIVER_RETURN_ENTRY'), await bells('gm2', 'DRIVER_RETURN_ENTRY'), await bells('sales', 'RETURN_VERIFY')], [1, 0, 0]);
  assert.equal((await form('drv', 1)).mine.lines.length, 3);
  assert.equal((await db.query('select count(*)::int n from lwb_stock_moves')).rows[0].n, 0);
  const g = (await list('gm'))[0]; assert.deepEqual([g.status, g.can_count, g.can_cancel, g.can_verify, g.po_no], ['DRIVER', true, true, false, 'PO-1']); assert.equal((await list('admin'))[0].can_verify, false);
  await assert.rejects(call('admin', 'select lwb_gate_return_verify($1,true) j', [g.id]), /not waiting/);
});
test('godown cannot add it a second time; it counts the same entry, sales verifies, stock moves once', async () => {
  const g = (await list('gm'))[0];
  await assert.rejects(add('gm', {party: 'FAR SHOP', lines: [{sku_name: 'WATER', dmg_cs: 1}]}), /already entered/);
  assert.equal((await call('gm', "select lwb_gate_return_driver('far shop') j"))[0].entry, first.return_no);
  await add('gm', {id: g.id, party: 'FAR SHOP', lines: [{sku_name: 'COLA 1L', exp_cs: 2}, {sku_name: 'WATER', dmg_cs: 1}]});
  assert.deepEqual([await bells('gm', 'DRIVER_RETURN_ENTRY'), await bells('sales', 'RETURN_VERIFY')], [0, 1]);
  assert.deepEqual((await box()).map(x => [x.mine, x.items.map(i => [i.sku, i.cases, i.pcs])]), [[false, [['COLA 1L', 2, 0], ['WATER', 1, 0]]]]);
  await assert.rejects(save('drv', 1, L), /already counted/); assert.equal((await form('drv', 1)).counted, first.return_no);
  await call('sales', 'select lwb_gate_return_verify($1,true) j', [g.id]);
  assert.deepEqual((await db.query('select to_bucket b, qty_pcs::int q from lwb_stock_moves order by id')).rows, [{b: 'EXPIRY', q: 24}, {b: 'DAMAGE', q: 24}]);
  assert.equal((await list('gm'))[0].driver_lines.length, 3);
});
test('driver wrote nothing: the godown adds it and links his PO; the office credit note does not count it twice', async () => {
  const d = await call('gm', "select lwb_gate_return_driver('NEAR SHOP') j"); assert.deepEqual([d.length, d[0].order_no, d[0].entry], [1, 'PO-2', null]);
  assert.deepEqual(await call('gm', "select lwb_gate_return_driver('LATER SHOP') j"), []); await assert.rejects(call('sales', "select lwb_gate_return_driver('NEAR SHOP') j"), /Not allowed/);
  await assert.rejects(add('gm', {party: 'NEAR SHOP', order_id: O(1), lines: [{sku_name: 'WATER', good_cs: 1}]}), /not of NEAR SHOP/);
  await add('gm', {party: 'NEAR SHOP', order_id: O(2), lines: [{sku_name: 'WATER', good_cs: 1}]});
  await db.exec(`INSERT INTO lwb_party_returns(id, order_id, return_date) VALUES (50,'${O(2)}',(now() AT TIME ZONE 'Asia/Kolkata')::date); INSERT INTO lwb_party_return_items VALUES (50,'WATER',1,0)`);
  assert.deepEqual((await box()).map(x => x.party).sort(), ['FAR SHOP', 'NEAR SHOP']); await assert.rejects(save('drv', 2, L), /already counted/);
  await add('gm', {party: 'LATER SHOP', lines: [{sku_name: 'WATER', good_cs: 1}]}); assert.equal((await box()).length, 2, 'not linked to a driver');
});
test('driver takes his entry back; the godown can cancel a wrong one', async () => {
  await db.exec(`INSERT INTO lwb_dtrip(driver_id, status, stops) VALUES ('${ids.drv2}','STARTED',ARRAY['${O(4)}']::uuid[])`);
  await save('drv2', 4, L); assert.equal((await save('drv2', 4, [])).status, 'CANCELLED'); assert.equal((await form('drv2', 4)).mine, null); assert.equal(await bells('gm', 'DRIVER_RETURN_ENTRY'), 0);
  await save('drv2', 4, L); const g = (await list('gm')).find(x => x.status === 'DRIVER'); await call('gm', 'select lwb_gate_return_cancel($1,$2) j', [g.id, 'wrong party']);
  assert.ok(!(await list('gm')).some(x => x.status === 'DRIVER')); await save('drv2', 4, L);
  await assert.rejects(call('acc', 'select lwb_gate_return_cancel($1,$2) j', [(await list('gm')).find(x => x.status === 'DRIVER').id, 'no no']), /can cancel/);
});

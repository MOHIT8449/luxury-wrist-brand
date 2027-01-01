// lwb_party_goods_returns_setup.sql on a tiny copy of the tables it reads (no live database). Made-up names only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db = new PGlite(), U = n => '00000000-0000-4000-8000-00000000000' + n;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE user_profiles(id uuid primary key, role text, active boolean);
CREATE FUNCTION lwb_gr_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT role FROM public.user_profiles WHERE id = auth.uid() AND active $$;
CREATE FUNCTION lwb_admin_po_blind() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(public.lwb_gr_role() <> 'admin', true) $$;
CREATE FUNCTION lwb_admin_po_makers() RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT ARRAY['${U(1)}']::uuid[] $$;
CREATE TABLE orders(id uuid primary key, order_no text, customer_name text, created_by uuid);
CREATE TABLE lwb_gate_returns(id uuid default gen_random_uuid() primary key, return_no text, party text, lines jsonb, status text, created_at timestamptz);
CREATE TABLE lwb_driver_delivery_returns(id uuid default gen_random_uuid() primary key, order_id uuid, count_status text, count_lines jsonb, created_at timestamptz);
INSERT INTO user_profiles VALUES('${U(1)}','admin',true),('${U(2)}','manager',true),('${U(3)}','warehouse',true),('${U(4)}','accounts',true),('${U(5)}','sales',true),('${U(6)}','driver',true),('${U(7)}','admin',false);
INSERT INTO orders VALUES('${U(8)}','PO-1','party b','${U(2)}'),('${U(9)}','PO-2','PARTY ADMIN','${U(1)}');
INSERT INTO lwb_gate_returns(return_no,party,lines,status,created_at) VALUES
 ('GR-1','PARTY A ','[{"sku_id":"s1","sku_name":"COLA","per":24,"damage":12,"leak":0,"gasless":24,"expiry":0,"good":0},{"sku_name":"SODA","per":12,"leak":3}]','VERIFIED','2026-12-15T18:29:00Z'),
 ('GR-2','PARTY A','[{"sku_name":"SODA","per":12,"expiry":12,"dates":[{"k":"expiry","pcs":12,"on":"2026-12-10"}]}]','VERIFIED','2026-12-15T18:31:00Z'),
 ('GR-3','PARTY A','[{"sku_name":"SODA","per":12,"good":12}]','WAITING','2026-12-15T05:00:00Z'),
 ('GR-4','PARTY A','[{"sku_name":"SODA","per":12,"good":12}]','CANCELLED','2026-12-15T05:00:00Z');
INSERT INTO lwb_driver_delivery_returns(order_id,count_status,count_lines,created_at) VALUES
 ('${U(8)}','VERIFIED','[{"sku_name":"COLA","per":24,"damage":24}]','2026-12-15T05:00:00Z'),
 ('${U(9)}','VERIFIED','[{"sku_name":"COLA","per":24,"damage":24}]','2026-12-15T05:00:00Z'),
 ('${U(8)}',null,null,'2026-12-15T05:00:00Z');`);
const sql = await readFile(new URL('../../lwb_party_goods_returns_setup.sql', import.meta.url), 'utf8');
await db.exec(sql); await db.exec(sql);
const call = async (u, a = '2026-12-15', b = '2026-12-15') => { await db.query("select set_config('request.jwt.claim.sub',$1,false)", [u]); return (await db.query('select lwb_party_goods_returns($1,$2) v', [a, b])).rows[0].v; };

test('one row per SKU, India day, cancelled and not counted left out', async () => {
  const r = await call(U(1));
  assert.deepEqual(r.map(x => [x.no, x.party, x.sku_name, x.status]).sort(), [['GR-1', 'PARTY A', 'COLA', 'VERIFIED'], ['GR-1', 'PARTY A', 'SODA', 'VERIFIED'], ['GR-3', 'PARTY A', 'SODA', 'WAITING'], ['PO-1', 'PARTY B', 'COLA', 'VERIFIED'], ['PO-2', 'PARTY ADMIN', 'COLA', 'VERIFIED']]);
  const c = r.find(x => x.no === 'GR-1' && x.sku_name === 'COLA');
  assert.deepEqual([c.per, c.damage, c.leak, c.gasless, c.expiry, c.good, c.day], [24, 12, 0, 24, 0, 0, '2026-12-15']);
  assert.deepEqual((await call(U(1), '2026-12-16', '2026-12-16')).map(x => [x.no, x.dates]), [['GR-2', [{k: 'expiry', pcs: 12, on: '2026-12-10'}]]]);   // 12:01 AM in India
  assert.deepEqual(await call(U(1), '2026-11-01', '2026-11-02'), []);
});
test('roles: the Inventory page roles only; admin PO stays hidden from others', async () => {
  for (const u of [U(2), U(3), U(4)]) assert.ok(!(await call(u)).some(x => x.no === 'PO-2'));
  for (const u of [U(5), U(6), U(7), '']) await assert.rejects(call(u), /Not allowed/);
  await assert.rejects(call(U(1), '2026-12-16', '2026-12-15'), /valid From/);
  const g = (await db.query("select has_function_privilege('anon','lwb_party_goods_returns(date,date)','execute') a, has_function_privilege('authenticated','lwb_party_goods_returns(date,date)','execute') b")).rows[0];
  assert.deepEqual([g.a, g.b], [false, true]);
});

// lwb_driver_stage_view_setup.sql on PGlite: what a driver gets at each stage, office drop order, goods returned today.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ids = {drv: '00000000-0000-4000-8000-000000000009', drv2: '00000000-0000-4000-8000-000000000008', admin: '00000000-0000-4000-8000-000000000001', gm: '00000000-0000-4000-8000-000000000002', sales: '00000000-0000-4000-8000-000000000003'};
const root = f => readFile(new URL('../../' + f, import.meta.url), 'utf8');
const src = await readFile(new URL('../driver-trip/driver-trip-v2.test.mjs', import.meta.url), 'utf8');
const base = src.slice(src.indexOf('await db.exec(`') + 15, src.indexOf('`);\nfor (const f of')).replace(/INSERT INTO[\s\S]*$/, '').replace(/\$\{ids\.(\w+)\}/g, (_, k) => ids[k]).replace(/\\\\/g, '\\');
const db = new PGlite();
await db.exec(base);
await db.exec(`
ALTER TABLE public.order_items ADD ordered_qty numeric, ADD approved_qty numeric, ADD created_at timestamptz DEFAULT now();
ALTER TABLE public.dispatch_assignments ALTER loading_completed_at DROP DEFAULT, ADD driver_name text, ADD loading_person text, ADD transporter_name text, ADD loaded_from text, ADD trip_id bigint,
  ADD assigned_at timestamptz DEFAULT now(), ADD created_at timestamptz DEFAULT now(), ADD loading_started_at timestamptz;
ALTER TABLE public.lwb_admin_order_marks ADD marked_at timestamptz DEFAULT now(), ADD mark_date date DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date;
ALTER TABLE public.lwb_customer_master ADD state text, ADD pincode text;
ALTER TABLE public.lwb_delivery_reports ADD received_by text, ADD pod_path text, ADD delivery_note text, ADD payment_reference text, ADD collection_review_status text;
ALTER TABLE public.lwb_driver_delivery_returns ADD driver_user_id uuid, ADD created_at timestamptz DEFAULT now();
ALTER TABLE public.lwb_driver_delivery_return_items ADD sku_name text, ADD qty numeric, ADD uom text, ADD reason text;
CREATE TABLE public.lwb_party_returns(id bigserial primary key, order_id uuid, return_date date, cancelled_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.lwb_party_return_items(return_id bigint, sku_name text, cases numeric, pcs numeric);
CREATE FUNCTION public.lwb_role_in(p text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles u WHERE u.id = auth.uid() AND lower(u.role) = ANY (p)) $$;
CREATE FUNCTION public.lwb_driver_keep() RETURNS interval LANGUAGE sql AS $$ SELECT interval '3 days' $$;
INSERT INTO public.lwb_tracking_settings VALUES (1, 21.0, 72.0, 50, 'Godown');
INSERT INTO public.user_profiles VALUES ('${ids.drv}','driver',true,'TEST DRIVER','9876500001'),('${ids.drv2}','driver',true,'SECOND','9876500002'),('${ids.admin}','Admin',true,'A',null),('${ids.gm}','warehouse',true,'G',null),('${ids.sales}','sales',true,'S',null);`);
for (const f of ['lwb_driver_trip_setup.sql', 'lwb_driver_trip_phone_only.sql', 'lwb_driver_trip_fixes_setup.sql', 'lwb_driver_trip_v2_setup.sql', 'lwb_driver_stage_view_setup.sql', 'lwb_driver_stage_view_setup.sql']) await db.exec(await root(f));
const O = n => '30000000-0000-4000-8000-00000000000' + n;
async function po(n, party, lat, status, trip, extra = '') {
  await db.exec(`INSERT INTO lwb_customer_master(id, customer_name, city, billing_address, mobile, geo_lat, geo_lng) VALUES ('20000000-0000-4000-8000-00000000000${n}','${party}','Surat','Secret Road ${n}','980000000${n}',${lat},72.0);
    INSERT INTO orders VALUES ('${O(n)}','PO-${n}','${party}','${status}');
    INSERT INTO order_items(order_id, sku_name, ordered_qty, approved_qty, loaded_qty, rate) VALUES ('${O(n)}','COLA 1L',12,10,${status === 'loaded' ? 9 : 0},100),('${O(n)}','WATER ${n}',5,5,${status === 'loaded' ? 5 : 0},20);
    INSERT INTO dispatch_assignments(order_id, vehicle_no, driver_mobile, driver_name, trip_id, loading_completed_at) VALUES ('${O(n)}','GJ05AB1234','9876500001','TEST DRIVER',${trip},${status === 'loaded' ? 'now()' : 'null'});${extra}`);
}
async function call(who, q, args = []) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || '']);
  await db.exec(who === 'anon' ? 'SET ROLE anon' : 'SET ROLE authenticated');
  try { return (await db.query(q, args)).rows[0]?.j; } finally { await db.exec('RESET ROLE'); }
}
const today = () => call('drv', 'select lwb_dtrip_today() j'), my = () => call('drv', 'select lwb_dtrip_my() j');
const pod = async () => (await call('drv', "select coalesce(jsonb_agg(x),'[]') j from lwb_driver_list_delivery_orders() x"));
const drops = (who, ...n) => call(who, 'select lwb_trip_drops_set($1) j', [n.map(O)]);
const SECRET = /Secret Road|98000000|"value"|"cases"|COLA|WATER|PO-\d/;

test('allocated only: party and city, nothing else; loading started: one SKU total for the vehicle', async () => {
  await po(1, 'FAR SHOP', 21.3, 'transport_allocated', 5); await po(2, 'NEAR SHOP', 21.1, 'transport_allocated', 5);
  let t = await today();
  assert.deepEqual(t.orders.map(x => [x.party, x.city, x.stage, x.trip]).sort(), [['FAR SHOP', 'Surat', 'NEXT', '5'], ['NEAR SHOP', 'Surat', 'NEXT', '5']]);
  assert.doesNotMatch(JSON.stringify(t), SECRET); assert.deepEqual(t.load, []);
  await assert.rejects(call('drv', 'select lwb_dtrip_order($1) j', [O(1)]), /open when this trip goes out/);
  assert.equal((await call('drv', 'select lwb_driver_list_assigned_orders() j')).reduce((a, x) => a + Number(x.planned_cases) + x.loaded_skus.length, 0), 0);
  await db.exec('update dispatch_assignments set loading_started_at = now()');
  t = await today();
  assert.deepEqual(t.load, [{sku: 'COLA 1L', cases: 20}, {sku: 'WATER 1', cases: 5}, {sku: 'WATER 2', cases: 5}]);
  assert.doesNotMatch(JSON.stringify(t.orders), SECRET);
});
test('office sets who is delivered 1st, 2nd; waiting vehicle follows it; roles and mixed trips are checked', async () => {
  await db.exec(`update orders set status='loaded'; update order_items set loaded_qty = approved_qty; update dispatch_assignments set loading_completed_at = now()`);
  let t = (await my()).trip;
  assert.equal(t.status, 'READY'); assert.deepEqual(t.stops.map(s => s.party), ['NEAR SHOP', 'FAR SHOP'], 'not set: nearest first');
  assert.doesNotMatch(JSON.stringify(t.stops), /Secret Road|98000000|"value"|"lat"/);
  await assert.rejects(drops('sales', 1, 2), /Only Admin/); await assert.rejects(drops('drv', 1, 2), /Only Admin/); await assert.rejects(drops('anon', 1, 2), /permission denied/);
  await assert.rejects(drops('gm', 1, 1), /Check the orders/); await assert.rejects(drops('gm', 1, 7), /no vehicle yet/);
  assert.equal(await drops('gm', 1, 2), 2); assert.equal(await drops('gm', 1, 2), 0);
  assert.deepEqual((await my()).trip.stops.map(s => s.party), ['FAR SHOP', 'NEAR SHOP']);
});
test('trip out: everything of its own stops; the next trip still shows party and city only', async () => {
  await db.exec("update lwb_dtrip set status='STARTED', started_at=now()");
  await po(3, 'LATER SHOP', 21.2, 'loaded', 6); await po(4, 'LATER TWO', 21.2, 'transport_allocated', 6, `update dispatch_assignments set loading_started_at=now() where order_id='${O(4)}'`);
  await assert.rejects(drops('admin', 1, 3), /not on the same trip/); await drops('admin', 4, 3);
  const s = (await my()).trip.stops[0], t = await today(), by = n => t.orders.find(x => x.order_id === O(n));
  assert.deepEqual([s.party, s.address, s.mobile, Number(s.value), s.lat], ['FAR SHOP', 'Secret Road 1', '9800000001', 1100, 21.3]);
  assert.equal(Number(by(1).value), 1100); assert.equal(by(1).stage, undefined);
  assert.deepEqual(t.orders.filter(x => x.stage).map(x => [x.party, x.stage]).sort(), [['LATER SHOP', 'NEXT'], ['LATER TWO', 'NEXT']]);
  assert.doesNotMatch(JSON.stringify(t.orders.filter(x => x.stage)), SECRET); assert.deepEqual(t.load, []);
  assert.equal((await call('drv', 'select lwb_dtrip_order($1) j', [O(1)])).mobile, '9800000001');
  await assert.rejects(call('drv', 'select lwb_dtrip_order($1) j', [O(3)]), /open when this trip goes out/);
  const P = await pod(), p3 = P.find(x => x.order_id === O(3)), p1 = P.find(x => x.order_id === O(1));
  assert.deepEqual([p3.party_address, p3.loaded_skus, Number(p3.loaded_goods_value)], [null, [], 0]); assert.equal(Number(p1.loaded_goods_value), 1100);
  const off = await call('admin', "select jsonb_agg(x) j from lwb_driver_list_delivery_orders() x");
  assert.equal(Number(off.find(x => x.order_id === O(3)).loaded_goods_value), 1000, 'the office still sees all');
});
test('today return: goods of the party only, today only, never twice, never of another driver', async () => {
  await db.exec(`INSERT INTO lwb_party_returns(order_id, return_date, cancelled_at) VALUES ('${O(1)}', (now() AT TIME ZONE 'Asia/Kolkata')::date, null),('${O(2)}', (now() AT TIME ZONE 'Asia/Kolkata')::date - 1, null),('${O(2)}', (now() AT TIME ZONE 'Asia/Kolkata')::date, now());
    INSERT INTO lwb_party_return_items VALUES (1,'COLA 1L',2,3),(2,'OLD',1,0),(3,'CANCELLED',1,0);
    INSERT INTO lwb_driver_delivery_returns(id, order_id, driver_user_id) VALUES ('${O(8)}','${O(1)}','${ids.drv}'),('${O(9)}','${O(2)}','${ids.drv}');
    INSERT INTO lwb_driver_delivery_return_items(return_id, sku_name, qty, uom, reason) VALUES ('${O(8)}','COLA 1L',2,'CS','Damaged'),('${O(9)}','WATER 2',6,'PCS','Leakage');`);
  const r = (await today()).returns;
  assert.deepEqual(r.map(x => [x.party, x.items]).sort(), [['FAR SHOP', [{sku: 'COLA 1L', cases: 2, pcs: 3}]], ['NEAR SHOP', [{sku: 'WATER 2', cases: 0, pcs: 6, reason: 'Leakage'}]]]);
  assert.deepEqual((await call('drv2', 'select lwb_dtrip_today() j')).returns, []);
  await assert.rejects(call('drv', 'select * from lwb_dtrip_held($1) j', [ids.drv]), /permission denied/);
});

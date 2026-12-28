// Rajnigandha: any Godown Manager picks the PO and marks it Loaded. SQL on an empty PGlite database, page on a fake one.
// SHOTS=<folder> also saves screenshots.
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PGlite} from '@electric-sql/pglite';
import {serve, REPO} from '../driver-app/harness.mjs';
const {chromium} = createRequire(import.meta.url)('playwright');

const U = n => '00000000-0000-4000-8000-00000000000' + n, HEAD = U(2), GM1 = U(6), GM2 = U(7);
const RG = '10000000-0000-4000-8000-000000000001', CC = '10000000-0000-4000-8000-000000000002';
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE FUNCTION lwb_active_role() RETURNS text LANGUAGE sql AS $$ SELECT lower(role) FROM public.user_profiles WHERE id=auth.uid() AND active $$;
CREATE TABLE lwb_companies(id uuid primary key,name text);
CREATE TABLE orders(id uuid default gen_random_uuid() primary key,order_no text,company uuid,status text);
CREATE FUNCTION lwb_order_company(p uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT company FROM public.orders WHERE id=p $$;
CREATE TABLE order_items(order_id uuid,ordered_qty numeric,approved_qty numeric,loaded_qty numeric);
CREATE TABLE dispatch_assignments(id uuid default gen_random_uuid() primary key,order_id uuid,vehicle_no text,driver_mobile text,trip_id bigint,loading_manager_id uuid,loading_person text,loading_started_at timestamptz,loading_completed_at timestamptz,loaded_from text);
CREATE TABLE erp_notifications(user_id uuid,order_id uuid,notification_type text);
CREATE TABLE lwb_load_rule_allow(order_id uuid,allowed_at timestamptz);
CREATE FUNCTION lwb_load_block_text(m text,v text,skip uuid[],trip bigint) RETURNS text LANGUAGE sql AS $$
  SELECT 'Close the earlier delivery first: '||min(o.order_no) FROM public.orders o JOIN public.dispatch_assignments a ON a.order_id=o.id
  WHERE o.status='loaded' AND a.vehicle_no=v AND NOT o.id=ANY(skip) AND a.trip_id IS DISTINCT FROM trip HAVING count(*)>0 $$;
CREATE FUNCTION bell() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF NEW.loading_manager_id IS DISTINCT FROM OLD.loading_manager_id THEN INSERT INTO public.erp_notifications VALUES (OLD.loading_manager_id,NEW.order_id,'LOADING_ASSIGNMENT_DISPATCH'); END IF; RETURN NEW; END $$;
CREATE TRIGGER bell AFTER UPDATE ON dispatch_assignments FOR EACH ROW EXECUTE FUNCTION bell();
CREATE FUNCTION lwb_my_verify_queue() RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.orders o JOIN public.dispatch_assignments a ON a.order_id=o.id
  WHERE o.status IN ('transport_allocated','loading') AND (public.lwb_active_role() <> 'warehouse' OR a.loading_manager_id = auth.uid()) $$;
INSERT INTO user_profiles VALUES ('${HEAD}','Vinas','manager',true),('${GM1}','Dhruv','warehouse',true),('${GM2}','Harsh','warehouse',true);
INSERT INTO lwb_companies VALUES ('${RG}','RAJNIGANDHA'),('${CC}','COCA-COLA');`);
const sql = await readFile(new URL('../../lwb_self_load_setup.sql', import.meta.url), 'utf8');
await db.exec(sql); await db.exec(sql);
const as = u => db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [u]);
const val = async (q, p) => Object.values((await db.query(q, p)).rows[0])[0];
let n = 0;
async function po(co, {status = 'transport_allocated', gm = HEAD, veh = 'GJ05DT4014', trip = 1} = {}) {
  const id = await val(`insert into orders(order_no,company,status) values($1,$2,$3) returning id`, ['LXY-' + ++n, co, status]);
  await db.query(`insert into order_items values($1,10,8,null)`, [id]);
  await db.query(`insert into dispatch_assignments(order_id,vehicle_no,trip_id,loading_manager_id,loading_person) values($1,$2,$3,$4,'x')`, [id, veh, trip, gm]);
  return id;
}
const row = async id => (await db.query(`select o.status,i.loaded_qty::int q,a.loading_person p,a.loaded_from f,a.loading_completed_at is not null done from orders o join order_items i on i.order_id=o.id join dispatch_assignments a on a.order_id=o.id where o.id=$1`, [id])).rows[0];

test('every Godown Manager sees the Rajnigandha PO, not the Coca-Cola PO of another', async () => {
  const r = await po(RG), c = await po(CC, {gm: GM1});
  for (const g of [GM1, GM2]) { await as(g); assert.deepEqual(await val('select lwb_self_load_orders()'), [r]); }
  await as(GM2); assert.equal(Number(await val('select lwb_my_verify_queue()')), 1);
  await as(HEAD); assert.deepEqual(await val('select lwb_self_load_orders()'), []);
  await as(GM2); await assert.rejects(db.query('select lwb_self_load($1,$2)', [[c], 'Rajnigandha']), /cannot be taken/);
  await db.exec('delete from orders');
});
test('two POs of one trip are Loaded together, on the name of who did it, no extra bell', async () => {
  const a = await po(RG), b = await po(RG); await as(GM1);
  assert.equal(await val('select lwb_self_load($1,$2)', [[a, b], 'Rajnigandha']), 2);
  for (const x of [a, b]) assert.deepEqual(await row(x), {status: 'loaded', q: 8, p: 'Dhruv', f: 'Rajnigandha', done: true});
  assert.equal(Number(await val('select count(*) from erp_notifications')), 0);
  // a second press, or the vehicle's next trip while this one is open
  await assert.rejects(db.query('select lwb_self_load($1,$2)', [[a], 'Rajnigandha']), /cannot be marked Loaded/);
  const c = await po(RG, {trip: 2}); await assert.rejects(db.query('select lwb_self_load($1,$2)', [[c], 'Rajnigandha']), /earlier delivery/);
  assert.equal((await row(c)).status, 'transport_allocated');
});
test('all or none; no vehicle, no shutter, Sales Head and a PO in another manager\'s loading are refused', async () => {
  const a = await po(RG, {veh: 'GJ01'}), b = await po(RG, {veh: null}), c = await po(RG, {status: 'loading', gm: GM2, veh: 'GJ02'}); await as(GM1);
  await assert.rejects(db.query('select lwb_self_load($1,$2)', [[a, b], 'Rajnigandha']), /has no vehicle/); assert.equal((await row(a)).status, 'transport_allocated');
  await assert.rejects(db.query('select lwb_self_load($1,$2)', [[a], '']), /shutter/);
  await assert.rejects(db.query('select lwb_self_load_take($1)', [[c]]), /cannot be taken/);
  await db.query('select lwb_self_load_take($1)', [[a]]); assert.equal((await row(a)).p, 'Dhruv');
  await as(HEAD); await assert.rejects(db.query('select lwb_self_load($1,$2)', [[a], 'Rajnigandha']), /Only a Godown Manager/);
});

const FAKE = await readFile(new URL('../driver-office-ui/fake-supabase.js', import.meta.url), 'utf8');
const srv = await serve(REPO), br = await chromium.launch();
after(async () => { await br.close(); await srv.close(); await db.close(); });
const P = [['SAMPLE TOBACCO (NANA VARACHHA)', 60, 53880], ['TEST SALES (GOPI PURA)', 480, 99840], ['DEMO STORES (KATARGAM)', 240, 52560], ['COLDRINKS TEST (ADAJAN)', 90, 21000]];
const oid = i => '30000000-0000-4000-8000-00000000000' + i;
const orders = P.map((x, i) => ({id: oid(i), order_no: 'LXY-0900' + i, customer_name: x[0], order_date: '2026-12-28T05:00:00Z', status: 'transport_allocated', total_qty: x[1], total_amount: x[2], total_weight: 0, transportation: 'DELIVERY',
  dispatch_assignments: [{id: 'a' + i, order_id: oid(i), vehicle_no: 'GJ05DT0000', driver_name: 'TEST DRIVER', driver_mobile: '9800000001', loading_person: 'SALES HEAD', loading_manager_id: HEAD, trip_id: 5}], lwb_order_pickup: null, lwb_loading_qty_checks: null}));
for (const k of ['web', 'phone']) test('Loading & Dispatch on ' + k, async () => {
  const fx = {user: {id: GM1}, profile: {role: 'warehouse', active: true, full_name: 'TEST GODOWN'}, tables: {orders, order_items: [{id: 'i1', order_id: oid(0), sku_name: 'RG 2.2GM', ordered_qty: 60, approved_qty: 60}]},
    rpc: {lwb_self_load_orders: {data: [oid(0), oid(1), oid(2)]}, lwb_self_load: {data: 2}, lwb_load_busy_list: {data: []}, lwb_load_rule_check: {data: {on: true, open: [], allowed: []}}}};
  const ctx = await br.newContext({viewport: k === 'phone' ? {width: 390, height: 844} : {width: 1440, height: 900}, deviceScaleFactor: process.env.SHOTS ? 2 : 1, isMobile: k === 'phone'}), errors = [];
  await ctx.route('**/*', r => { const q = new URL(r.request().url()); if (q.hostname !== '127.0.0.1') return r.abort();
    return q.pathname.startsWith('/vendor/supabase-js') ? r.fulfill({contentType: 'text/javascript', body: `window.__FX=${JSON.stringify(fx)};\n${FAKE}`}) : r.continue(); });
  const p = await ctx.newPage(); p.on('pageerror', e => /reading 'total'/.test(e.message) || errors.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(srv.base + 'loading-dispatch.html'); await p.waitForSelector('[data-pick]'); await p.waitForTimeout(800);
  assert.equal(await p.locator('[data-pick]').count(), 3, 'the Coca-Cola PO of another is not there');
  assert.ok(await p.locator('#pickLoad').isDisabled()); assert.equal(await p.inputValue('#pickFrom'), 'Rajnigandha');
  await p.check(`[data-pick="${oid(0)}"]`); await p.check(`[data-pick="${oid(1)}"]`);
  assert.match(await p.innerText('#pickCount'), k === 'web' ? /^2 PO · 540 qty$/ : /^2 PO$/); assert.match(await p.innerText('#pickLoad'), /Loaded \(2\)/);
  if (process.env.SHOTS) { await p.locator('#pickBar').scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await p.screenshot({path: `${process.env.SHOTS}/pick-${k}.png`}); }
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await p.evaluate(() => { window.confirm = async () => true; }); await p.click('#pickLoad');
  await p.waitForFunction(() => __CALLS.some(c => c.name === 'lwb_self_load'));
  assert.deepEqual(await p.evaluate(() => __CALLS.find(c => c.name === 'lwb_self_load').params), {p_ids: [oid(0), oid(1)], p_from: 'Rajnigandha'});
  assert.deepEqual(errors, []); await ctx.close();
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_sales_day_whatsapp_setup.sql on a tiny copy of the tables.
const root = new URL('../../', import.meta.url);
const daily = await readFile(new URL('lwb_daily_whatsapp_setup.sql', root), 'utf8');
const sql = await readFile(new URL('lwb_sales_day_whatsapp_setup.sql', root), 'utf8');
const fn = name => daily.match(new RegExp('CREATE OR REPLACE FUNCTION public\\.' + name + '\\([\\s\\S]*?\\$fn\\$[\\s\\S]*?\\$fn\\$;'))[0];
const tbl = name => daily.match(new RegExp('CREATE TABLE IF NOT EXISTS public\\.' + name + '[\\s\\S]*?\\n\\);'))[0];
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const [ADMIN, HARSH, WILLIAM, MAYUR, VINAS] = [1, 2, 3, 4, 5].map(id), COKE = id(11), RG = id(12);
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE SCHEMA net;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION extensions.gen_random_bytes(n int) RETURNS bytea LANGUAGE sql AS $$ SELECT decode(md5('x') || md5('y'), 'hex') $$;
CREATE TABLE net.calls(id bigserial primary key, body jsonb);
CREATE FUNCTION net.http_post(url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds integer) RETURNS bigint
  LANGUAGE sql AS $$ INSERT INTO net.calls(body) VALUES (body) RETURNING id $$;
CREATE TABLE user_profiles(id uuid primary key, full_name text, role text, active boolean, mobile text);
CREATE TABLE lwb_companies(id uuid primary key, name text, pack_unit text);
CREATE TABLE lwb_user_companies(user_id uuid, company_id uuid);
CREATE TABLE lwb_salesmen(user_id uuid, head_id uuid);
CREATE TABLE sku_master(sku_name text, company_id uuid);
CREATE TABLE orders(id uuid primary key default gen_random_uuid(), order_no text, order_date timestamptz, created_at timestamptz, status text, sales_person text, created_by uuid, total_amount numeric, total_qty numeric, customer_name text, transportation text);
CREATE TABLE lwb_delivery_reports(order_id uuid, delivery_status text);
CREATE TABLE lwb_admin_order_marks(order_id uuid, kind text);
CREATE FUNCTION lwb_is_direct(p text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT upper(btrim(split_part(coalesce(p,''),'|',1))) LIKE 'DIRECT%' $$;
CREATE FUNCTION lwb_order_pending(p text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(lower(btrim(p)),'') IN ('','pending','submitted','pending_approval','new') $$;
CREATE TABLE order_items(order_id uuid, sku_name text, ordered_qty numeric, approved_qty numeric, rate numeric);
${tbl('lwb_daily_wa_config')} INSERT INTO lwb_daily_wa_config(id) VALUES (1);
ALTER TABLE lwb_daily_wa_config ADD COLUMN template_doc text DEFAULT 'pdf';
${tbl('lwb_daily_wa_log')}
CREATE UNIQUE INDEX lwb_daily_wa_log_once ON lwb_daily_wa_log (report_date, kind, report_key, user_id) WHERE NOT test;
${['lwb_wa_num', 'lwb_wa_inr', 'lwb_daily_wa_mobile', 'lwb_daily_wa_admin'].map(fn).join('\n')}
INSERT INTO user_profiles VALUES ('${ADMIN}','Mohit','admin',true,'9512297456'),('${HARSH}','Harsh','manager',true,'9724000001'),
 ('${WILLIAM}','William','sales',true,'9724000002'),('${MAYUR}','Mayur','sales',true,'9724000003'),('${VINAS}','Vinas','manager',true,'9724000004');
INSERT INTO lwb_companies VALUES ('${COKE}','COCA-COLA','CASE'),('${RG}','RAJNIGANDHA','BOX'),('${id(13)}','OTHER','CASE');
INSERT INTO lwb_user_companies VALUES ('${WILLIAM}','${COKE}'),('${MAYUR}','${COKE}');
INSERT INTO lwb_salesmen VALUES ('${WILLIAM}','${HARSH}'),('${MAYUR}','${HARSH}'),('${HARSH}',null);
INSERT INTO sku_master VALUES ('250ML SPRITE MRP 20','${COKE}'),('740ML THUMS UP MRP 35','${COKE}'),('300ML THUMS UP MRP 20','${COKE}'),('RG 2.2GM 10/- (BOX MRP 540)','${RG}'),('SOAP','${id(13)}');
`);
const apart = await readFile(new URL('lwb_direct_vehicle_apart_setup.sql', root), 'utf8');
await db.exec(apart.match(/CREATE OR REPLACE FUNCTION public\.lwb_direct_pending_rows\([\s\S]*?\$fn\$[\s\S]*?\$fn\$;/)[0]);
await db.exec(sql); await db.exec(sql);   // safe to run again
const v = async (s, a = []) => Object.values((await db.query(s, a)).rows[0])[0];
let no = 0;
async function order(day, hm, who, status, items, by = null) {
  const total = items.reduce((s, [, q, a, r]) => s + (a ?? q) * r, 0), ts = `${day} ${hm}+05:30`;
  const o = await v(`insert into orders(order_no,order_date,created_at,status,sales_person,created_by,total_amount) values ($1,$2,$2,$3,$4,$5,$6) returning id`, ['P' + ++no, ts, status, who, by, total]);
  for (const [k, q, a, r] of items) await db.query('insert into order_items values ($1,$2,$3,$4,$5)', [o, k, q, a, r]);
}
const D = '2026-12-23';
await order(D, '09:00', 'Harsh', 'loaded', [['300ML THUMS UP MRP 20', 80, 67, 445], ['740ML THUMS UP MRP 35', 20, null, 665]]);
await order(D, '10:00', null, 'pending_approval', [['250ML SPRITE MRP 20', 50, null, 440]], MAYUR);
await order(D, '11:00', 'Vinas', 'approved', [['RG 2.2GM 10/- (BOX MRP 540)', 96, 96, 445.5], ['250ML SPRITE MRP 20', 10, 10, 450], ['SOAP', 5, 5, 100]]);
await order(D, '12:00', 'Harsh', 'cancelled', [['250ML SPRITE MRP 20', 999, null, 440]]);
await order('2026-12-22', '18:00', 'Harsh', 'loaded', [['250ML SPRITE MRP 20', 7, 7, 440]]);     // before the last report
await order('2026-12-22', '20:18', 'Mayur', 'loaded', [['250ML SPRITE MRP 20', 100, 100, 440]]);  // after it
const docs = () => v('select lwb_sales_day_docs($1)', [D]);
const tr = d => d.doc.rows.filter(r => r[0] === 'tr').map(r => r[1]);
const kv = d => Object.fromEntries(d.doc.rows.filter(r => r[0] === 'kv').map(r => [r[1], r[2]]));

test('by person: order taker, everyone of the team listed, both totals agree, cancelled left out', async () => {
  const d = await docs();
  assert.deepEqual(d.map(x => x.key), ['coca-people', 'coca-sku', 'rajnigandha-people', 'rajnigandha-sku']);
  assert.deepEqual(tr(d[0]), [['HARSH (SALES HEAD)', '1', '87', '43,115'], ['MAYUR', '1', '50', '22,000'], ['VINAS', '1', '10', '4,500'],
    ['WILLIAM', '0', '0', 'No sale'], ['TOTAL', '3', '147', '₹ 69,615']]);
  assert.equal(kv(d[0])['Not approved yet'], '1 order · ₹ 22,000 (in total)');
  assert.equal(kv(d[0])['After last report'], '1 order · ₹ 44,000 (not in total)');
  assert.deepEqual(tr(d[1]), [['THUMS UP', '300ML', '67', '29,815'], ['THUMS UP', '740ML', '20', '13,300'], ['SPRITE', '250ML', '60', '26,500'], ['TOTAL', '', '147', '₹ 69,615']]);
  assert.deepEqual(tr(d[2]), [['VINAS', '1', '96', '42,768'], ['TOTAL', '1', '96', '₹ 42,768']]);
  assert.deepEqual(tr(d[3])[0], ['RG 2.2GM 10/-', '540', '96', '42,768']);
});

test('SKU names: product and size', async () => {
  for (const [k, box, p, s] of [['ZERO 250ML SPRITE MRP 10', false, 'SPRITE ZERO', '250ML'], ['CAN 350ML MONSTER ULTRA MRP 125', false, 'MONSTER ULTRA (CAN)', '350ML'],
    ['1L KINLEY MRP 20', false, 'KINLEY WATER', '1L'], ['2.25L COKE MRP 90', false, 'COKE', '2.25L'], ['600ML COKE 1 X 24 MRP : 30', false, 'COKE', '600ML'],
    ['250ML SALTY LEMON SODA  MRP 10/-', false, 'SALTY LEMON SODA', '250ML'], ['4GM 20/- ( BOX MRP 1040 )', true, '4GM 20/-', '1040'],
    ['00 0.25GM RS.4.5/- (BOX MRP-216/-)', true, '00 0.25GM RS.4.5/-', '216'], ['TEEN 100 GM BOX MRP 350/-', true, 'TEEN 100 GM', '350'],
    ['MEETHA PAAN - 1.5GM (MRP 150)', true, 'MEETHA PAAN - 1.5GM', '150'], ['TULSI ROYAL KHHAJOOR PLUS 30G CAN', true, 'TULSI ROYAL KHHAJOOR PLUS 30G CAN', '']])
    assert.deepEqual(await v('select lwb_sales_day_sku($1,$2)', [k, box]), {p, s}, k);
});

test('a day with no sale: one image per brand', async () => {
  const d = await v(`select lwb_sales_day_docs('2026-12-10')`);
  assert.deepEqual(d.map(x => x.key), ['coca-people', 'rajnigandha-people']);
  assert.equal(tr(d[1])[0][0], 'No sale today');
});

test('tick: only from the set time for one hour, once; failed goes again; only Admin gets it', async () => {
  const tick = t => v(`select lwb_sales_day_tick('${D} ${t}+05:30')`);
  assert.equal(await tick('18:55'), false); assert.equal(await tick('20:00'), false);
  assert.equal(await tick('19:00'), true);
  assert.deepEqual(await v('select body from net.calls'), {sales: D});
  const m = (await v('select lwb_sales_day_claim($1)', [D])).messages;
  assert.equal(m.length, 4); assert.deepEqual([...new Set(m.map(x => x.to))], ['919512297456']);
  assert.equal((await v('select lwb_sales_day_claim($1)', [D])).messages.length, 0);
  assert.equal(await tick('19:05'), false);
  await db.query(`update lwb_daily_wa_log set status='FAILED' where id=$1`, [m[1].id]);
  assert.equal(await tick('19:10'), true);
  assert.deepEqual((await v('select lwb_sales_day_claim($1)', [D])).messages.map(x => x.title), ['Coca-Cola SKU-wise sales']);
  assert.equal((await v('select lwb_sales_day_claim($1,$2)', [D, ADMIN])).messages.length, 4);   // test send
});

test('page: Admin only; time and switch are saved', async () => {
  const as = u => db.exec(`select set_config('request.jwt.claim.sub','${u}',false)`);
  await as(HARSH);
  await assert.rejects(() => db.query('select lwb_sales_day_page()'), /Admin only/);
  await assert.rejects(() => db.query(`select lwb_sales_day_save(true,'21:00')`), /Only Admin/);
  await as(ADMIN);
  await assert.rejects(() => db.query(`select lwb_sales_day_save(true,'23:30')`), /10:55 PM/);
  await db.query(`select lwb_sales_day_save(false,'21:00')`);
  const p = await v('select lwb_sales_day_page($1)', [D]);
  assert.equal(p.on, false); assert.equal(p.time, '21:00'); assert.equal(p.docs.length, 4);
  assert.equal(await v(`select lwb_sales_day_tick('${D} 21:01+05:30')`), false);
});

test('Direct Vehicle: in no salesman and not in the brand totals; own image for Admin with what is pending', async () => {
  const before = await docs();
  assert.ok(!before.some(x => x.key === 'direct-vehicle'));
  const dv = async (day, hm, party, status, q) => {
    const ts = `${day} ${hm}+05:30`;
    const o = await v(`insert into orders(order_no,order_date,created_at,status,sales_person,total_amount,total_qty,customer_name,transportation) values ($1,$2,$2,$3,'Harsh',$4,$5,$6,'DIRECT VEHICLE') returning id`, ['D' + ++no, ts, status, q * 440, q, party]);
    await db.query('insert into order_items values ($1,$2,$3,$3,440)', [o, '250ML SPRITE MRP 20', q]);
    return o;
  };
  await dv(D, '13:00', 'Sample Trading', 'pending_approval', 1572);
  const done = await dv('2026-12-20', '13:00', 'Old Party', 'loaded', 900);
  await db.query("insert into lwb_admin_order_marks values ($1,'DELIVERED')", [done]);
  await dv('2026-12-21', '13:00', 'Waiting Party', 'approved', 1000);
  const d = await docs();
  assert.deepEqual(tr(d[0]), tr(before[0])); assert.deepEqual(tr(d[1]), tr(before[1]));
  assert.equal(kv(d[0])['Direct Vehicle'], '1 order · ₹ 6,91,680 (not in total)');
  const x = d.at(-1);
  assert.equal(x.key, 'direct-vehicle');
  assert.deepEqual(tr(x).map(r => [r[0], r[2]]), [['SAMPLE TRADING', '1,572'], ['TOTAL', '1,572'], ['21/12 · WAITING PARTY', '1,000'], ['23/12 · SAMPLE TRADING', '1,572'], ['TOTAL PENDING', '2,572']]);
  assert.equal(kv(x)['Not approved yet'], '1 order · ₹ 6,91,680 (in total)');
});

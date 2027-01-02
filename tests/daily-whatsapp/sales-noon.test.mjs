import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_sales_noon_whatsapp_setup.sql (1 PM, Coca-Cola only) on top of the night report.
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
INSERT INTO user_profiles VALUES ('${ADMIN}','Mohit','admin',true,'9700000001'),('${HARSH}','Harsh','manager',true,'9724000001'),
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

const noonSql = await readFile(new URL('lwb_sales_noon_whatsapp_setup.sql', root), 'utf8');
await db.exec(noonSql); await db.exec(noonSql);   // safe to run again
const noon = (day = D, at = D + ' 13:02+05:30') => v('select lwb_sales_noon_docs($1,$2)', [day, at]);

test('two images, Coca-Cola only; totals agree with the night report', async () => {
  const d = await noon(), night = await docs();
  assert.deepEqual(d.map(x => x.key), ['coca-salesmen', 'coca-people']);
  assert.deepEqual(tr(d[0]), [['MAYUR', '1', '50', '22,000'], ['WILLIAM', '0', '0', 'No sale'], ['SALESMEN TOTAL', '1', '50', '₹ 22,000']]);
  assert.deepEqual(tr(d[1]), [['MAYUR', '1', '50', '22,000'], ['WILLIAM', '0', '0', 'No sale'], ['SALESMEN TOTAL', '1', '50', '₹ 22,000'],
    ['HARSH (SALES HEAD)', '1', '87', '43,115'], ['VINAS', '1', '10', '4,500'], ['OFFICE TOTAL', '2', '97', '₹ 47,615'], ['TOTAL', '3', '147', '₹ 69,615']]);
  assert.equal(kv(d[0]).Date, '23/12/2026 · up to 1:02 PM');
  assert.ok(!kv(d[0])['Not approved yet']);
  assert.equal(kv(d[1])['Not approved yet'], kv(night[0])['Not approved yet']);
  assert.ok(!/RAJNI|RG 2/.test(JSON.stringify(d)));
  assert.equal(kv((await noon(D, '2026-12-24 13:00+05:30'))[0]).Date, '23/12/2026');
});

test('no sale yet: both images, all zero', async () => {
  const d = await noon('2026-12-10');
  assert.equal(d.length, 2);
  for (const x of d) assert.deepEqual(tr(x).at(-1).slice(1, 3), ['0', '0']);
});

test('1 PM and 6:30 PM: each once, failed again, only Admin; night report not affected', async () => {
  const tick = t => v(`select lwb_sales_noon_tick('${D} ${t}+05:30')`);
  const claim = async (t, u = null) => (await v('select lwb_sales_noon_claim($1,$2,$3)', [D, u, `${D} ${t}+05:30`])).messages;
  const before = JSON.stringify(await docs());
  assert.equal(await tick('12:55'), false); assert.equal(await tick('14:00'), false); assert.equal(await tick('13:00'), true);
  assert.deepEqual(await v('select body from net.calls'), {noon: D});
  const m = await claim('13:00');
  assert.equal(m.length, 2); assert.deepEqual([...new Set(m.map(x => x.to))], ['919700000001']);
  assert.equal((await claim('13:05')).length, 0); assert.equal(await tick('13:05'), false);
  await db.query(`update lwb_daily_wa_log set status='FAILED' where id=$1`, [m[1].id]);
  assert.equal(await tick('13:10'), true); assert.equal((await claim('13:10')).length, 1);
  assert.equal(await tick('18:25'), false); assert.equal(await tick('18:30'), true);
  const e = await claim('18:30');
  assert.equal(e.length, 2); assert.equal(kv(e[0]).Date, '23/12/2026 · up to 6:30 PM');
  assert.equal((await claim('18:35')).length, 0); assert.equal(await tick('18:35'), false); assert.equal(await tick('19:30'), false);
  await db.query(`update lwb_daily_wa_log set status='FAILED' where id=$1`, [e[0].id]);
  assert.equal(await tick('13:30'), false); assert.equal(await tick('18:40'), true);
  assert.equal((await claim('15:00', ADMIN)).length, 2);   // test send
  assert.equal((await v('select lwb_sales_noon_claim(p_date => $1, p_test_user => $2)', [D, ADMIN])).messages.length, 2);   // as the Edge Function calls it
  assert.equal(JSON.stringify(await docs()), before);
  assert.equal((await v('select lwb_sales_day_claim($1)', [D])).messages.length, 4);
});

test('page: Admin only; not signed in and other roles refused', async () => {
  const as = u => db.exec(`select set_config('request.jwt.claim.sub','${u}',false)`);
  for (const u of ['', HARSH, WILLIAM]) {
    await as(u);
    await assert.rejects(() => db.query('select lwb_sales_noon_page()'), /Admin only/);
    await assert.rejects(() => db.query(`select lwb_sales_noon_save(true,'14:00','18:00')`), /Only Admin/);
    await assert.rejects(() => db.query('select lwb_sales_noon_test()'), /Only Admin/);
  }
  await as(ADMIN);
  assert.deepEqual(await v('select lwb_sales_noon_page()'), {on: true, time: '13:00', time2: '18:30'});
  await assert.rejects(() => db.query(`select lwb_sales_noon_save(true,'23:30','')`), /10:55 PM/);
  await assert.rejects(() => db.query(`select lwb_sales_noon_save(true,'14:00','13:00')`), /later than the first/);
  await db.query(`select lwb_sales_noon_save(true,'14:00','')`);
  assert.deepEqual(await v('select lwb_sales_noon_page()'), {on: true, time: '14:00', time2: null});
  assert.equal(await v(`select lwb_sales_noon_tick('2026-12-24 18:31+05:30')`), false);
  assert.equal(await v(`select lwb_sales_noon_tick('2026-12-24 14:01+05:30')`), true);
  await db.query(`select lwb_sales_noon_save(false,'14:00','18:00')`);
  assert.equal(await v(`select lwb_sales_noon_tick('2026-12-24 18:01+05:30')`), false);
  assert.equal((await v('select lwb_sales_day_page($1)', [D])).time, '19:00');
  for (const f of ['lwb_sales_noon_docs(date,timestamptz)', 'lwb_sales_noon_claim(date,uuid,timestamptz)', 'lwb_sales_noon_slot(timestamptz)', 'lwb_sales_noon_call(date,uuid)'])
    assert.equal(await v(`select has_function_privilege('authenticated','public.${f}','execute')`), false);
});

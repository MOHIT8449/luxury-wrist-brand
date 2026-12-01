import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {initWasm, Resvg} from '@resvg/resvg-wasm';
import {renderSvg} from '../../supabase/functions/lwb-daily-whatsapp/render.mjs';

// lwb_acc_handover_whatsapp_setup.sql on a tiny copy of the tables it uses (no live database).
// Split handover Yogesh -> Mohit (Admin) + Vishal (Cashier): nothing goes until every part is done,
// then one image to all three (once), failed ones may go again, the off switch, and the image (OUT=dir keeps it).
const U = {yogesh: '00000000-0000-4000-8000-000000000001', mohit: '00000000-0000-4000-8000-000000000002',
  vishal: '00000000-0000-4000-8000-000000000003', nomob: '00000000-0000-4000-8000-000000000004'};
const root = new URL('../../', import.meta.url);
const daily = await readFile(new URL('lwb_daily_whatsapp_setup.sql', root), 'utf8');
const shift = await readFile(new URL('lwb_acc_shift_handover_setup.sql', root), 'utf8');
const fn = (src, name) => { const m = src.match(new RegExp('CREATE OR REPLACE FUNCTION public\\.' + name + '\\([\\s\\S]*?\\$fn\\$[\\s\\S]*?\\$fn\\$;')); if (!m) throw Error(name); return m[0]; };
const cfgTable = daily.match(/CREATE TABLE IF NOT EXISTS public\.lwb_daily_wa_config[\s\S]*?\);/)[0];
const logTable = daily.match(/CREATE TABLE IF NOT EXISTS public\.lwb_daily_wa_log[\s\S]*?\);/)[0];

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE SCHEMA net;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION extensions.gen_random_bytes(n int) RETURNS bytea LANGUAGE sql AS $$ SELECT decode(md5(random()::text) || md5(random()::text), 'hex') $$;
CREATE TABLE net.calls(id bigserial primary key, url text, body jsonb);
CREATE FUNCTION net.http_post(url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds integer) RETURNS bigint
  LANGUAGE sql AS $$ INSERT INTO net.calls(url, body) VALUES (url, body) RETURNING id $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text,mobile text);
CREATE TABLE public.lwb_acc_shift_handovers(id bigserial primary key,batch_id bigint,given_by uuid,given_to uuid,given_at timestamptz default '2026-12-01 16:12:00+00',
  book_cash numeric,counted numeric,counted_notes jsonb,note text,bag_no text,status text default 'PENDING',received_amount numeric,received_at timestamptz,receive_note text);
CREATE TABLE public.lwb_acc_shift_extra(id bigserial primary key,batch_id bigint,kind text,name text,amount numeric,cancelled_at timestamptz);
${cfgTable}
INSERT INTO public.lwb_daily_wa_config(id) VALUES (1);
ALTER TABLE public.lwb_daily_wa_config ADD COLUMN IF NOT EXISTS template_doc text NOT NULL DEFAULT 'lwb_daily_report_pdf';
${logTable}
CREATE UNIQUE INDEX lwb_daily_wa_log_once ON public.lwb_daily_wa_log (report_date, kind, report_key, user_id) WHERE NOT test;
${fn(daily, 'lwb_wa_num')} ${fn(daily, 'lwb_wa_inr')} ${fn(daily, 'lwb_daily_wa_mobile')}
${fn(shift, 'lwb_acc_shift_name')} ${fn(shift, 'lwb_acc_shift_role')}
`);
await db.exec(`insert into user_profiles values
  ('${U.yogesh}','accounts',true,'Yogesh Patel','98250 11111'),('${U.mohit}','admin',true,'Mohit Vaghela','+91 9512297456'),
  ('${U.vishal}','cashier',true,'Vishal','9724000003'),('${U.nomob}','cashier',true,'Ravi',null);`);
const notes = JSON.stringify({500: 900, 200: 120, 100: 50, 50: 10, 10: 3, coins: 20});   // 4,79,550
await db.exec(`insert into lwb_acc_shift_handovers(id,batch_id,given_by,given_to,book_cash,counted,counted_notes,note) values
  (11,11,'${U.yogesh}','${U.mohit}',485000,250000,'${notes}','Rs 500 kept in office for diesel'),
  (12,11,'${U.yogesh}','${U.vishal}',485000,229550,'${notes}','Rs 500 kept in office for diesel');
  insert into lwb_acc_shift_extra(batch_id,kind,amount) values(11,'OFFICE',5000);`);

const sql = await readFile(new URL('lwb_acc_handover_whatsapp_setup.sql', root), 'utf8');
await db.exec(sql);
await db.exec(sql);               // safe to run again
const q1 = async (s, a = []) => (await db.query(s, a)).rows[0];
const calls = async () => (await q1('select count(*)::int n from net.calls')).n;

test('nothing goes while a part is still waiting', async () => {
  await db.exec(`update lwb_acc_shift_handovers set status='RECEIVED', received_amount=250000, received_at=now() where id=11`);
  assert.equal(await calls(), 0);
  const c = (await q1('select public.lwb_handover_wa_claim(11) v')).v;
  assert.deepEqual(c.messages, []);
});

let C;
test('last part received -> one send to giver + both receivers', async () => {
  await db.exec(`update lwb_acc_shift_handovers set status='RECEIVED', received_amount=229550, received_at=now() where id=12`);
  assert.equal(await calls(), 1);
  const call = await q1('select url, body from net.calls');
  assert.match(call.url, /\/functions\/v1\/lwb-daily-whatsapp$/);
  assert.deepEqual(call.body, {handover: 11});
  C = (await q1('select public.lwb_handover_wa_claim(11) v')).v;
  assert.equal(C.date, '2026-12-01');
  assert.equal(C.template, 'lwb_daily_report');
  assert.deepEqual(C.messages.map(m => m.to), ['919825011111', '919512297456', '919724000003']);
  assert.ok(C.messages.every(m => m.kind === 'HANDOVER' && m.title === 'Cash handover' && m.pdf === false));
  const rows = C.messages[0].doc.rows;
  const kv = Object.fromEntries(rows.filter(r => r[0] === 'kv').map(r => [r[1], r[2]]));
  assert.equal(kv['Given by'], 'YOGESH PATEL (Accounts)');
  assert.equal(kv['Cash handed'], '₹ 4,79,550');
  assert.equal(kv['Office / other'], '₹ 5,000');
  assert.equal(kv['Cash as per book'], '₹ 4,85,000');
  assert.equal(kv['Difference'], '₹ 450 short');
  assert.equal(kv['Date'], '01/12/2026 · 09:42 PM');
  const tr = rows.filter(r => r[0] === 'tr').map(r => r[1]);
  assert.deepEqual(tr[0], ['MOHIT VAGHELA (Admin)', '2,50,000', '2,50,000', 'Received']);
  assert.deepEqual(tr[1], ['VISHAL (Cashier)', '2,29,550', '2,29,550', 'Received']);
  assert.deepEqual(tr[2], ['OFFICE / GODOWN', '5,000', '—', 'Kept']);
  assert.deepEqual(tr[3], ['₹ 500', '900', '×', '4,50,000']);
  assert.deepEqual(tr.at(-1), ['TOTAL', '', '', '₹ 4,79,550']);
});

test('each person only once; a failed one goes again', async () => {
  assert.deepEqual((await q1('select public.lwb_handover_wa_claim(11) v')).v.messages, []);
  await db.query(`update lwb_daily_wa_log set status='FAILED', error='x' where id=$1`, [C.messages[2].id]);
  const again = (await q1('select public.lwb_handover_wa_claim(11) v')).v.messages;
  assert.deepEqual(again.map(m => m.to), ['919724000003']);
});

test('no mobile = skipped; a cancelled part does not get it; off switch', async () => {
  await db.exec(`insert into lwb_acc_shift_handovers(id,batch_id,given_by,given_to,book_cash,counted,counted_notes) values
    (21,21,'${U.vishal}','${U.nomob}',1000,500,'{"500":1}'),(22,21,'${U.vishal}','${U.mohit}',1000,500,'{"500":1}')`);
  await db.exec(`update lwb_acc_shift_handovers set status='CANCELLED' where id=22`);
  assert.equal(await calls(), 1);          // still one part waiting
  await db.exec(`update lwb_acc_shift_handovers set status='RECEIVED', received_amount=500 where id=21`);
  assert.equal(await calls(), 2);
  const m = (await q1('select public.lwb_handover_wa_claim(21) v')).v.messages;
  assert.deepEqual(m.map(x => x.to), ['919724000003']);   // Vishal (giver); Ravi has no mobile, Mohit cancelled
  await db.exec(`update lwb_daily_wa_config set handover_on=false;
    insert into lwb_acc_shift_handovers(id,batch_id,given_by,given_to,book_cash,counted) values(31,31,'${U.vishal}','${U.mohit}',0,0);
    update lwb_acc_shift_handovers set status='RECEIVED' where id=31;`);
  assert.equal(await calls(), 2);
});

test('all cancelled = nothing', async () => {
  await db.exec(`update lwb_daily_wa_config set handover_on=true;
    insert into lwb_acc_shift_handovers(id,batch_id,given_by,given_to,book_cash,counted) values(41,41,'${U.vishal}','${U.mohit}',0,0);
    update lwb_acc_shift_handovers set status='CANCELLED' where id=41;`);
  assert.equal(await calls(), 2);
});

test('image draws', async () => {
  const wasm = await readFile(new URL('node_modules/@resvg/resvg-wasm/index_bg.wasm', import.meta.url));
  await initWasm(wasm);
  const font = f => readFile(new URL('node_modules/@expo-google-fonts/roboto/' + f, import.meta.url));
  const fonts = [new Uint8Array(await font('Roboto_400Regular.ttf')), new Uint8Array(await font('Roboto_700Bold.ttf'))];
  const png = new Resvg(renderSvg(C.messages[0].doc), {font: {fontBuffers: fonts, defaultFontFamily: 'Roboto', loadSystemFonts: false}, fitTo: {mode: 'zoom', value: 1.5}}).render().asPng();
  assert.ok(png.length > 10000);
  if (process.env.OUT) { await mkdir(process.env.OUT, {recursive: true}); await writeFile(process.env.OUT + '/handover.png', png); }
});

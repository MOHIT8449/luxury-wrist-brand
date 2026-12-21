import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {initWasm, Resvg} from '@resvg/resvg-wasm';
import {renderSvg} from '../../supabase/functions/lwb-daily-whatsapp/render.mjs';

// lwb_acc_tijori_no_receive_setup.sql on a tiny copy of the tables (no live database).
// Night cash to Admin = received at once, no count; Admin's WhatsApp goes at once with his own notes;
// the cashier part still waits for Received ✓; old waiting Admin parts are closed; substitute cashier.
const U = {yogesh: '00000000-0000-4000-8000-000000000001', mohit: '00000000-0000-4000-8000-000000000002',
  vishal: '00000000-0000-4000-8000-000000000003', rakesh: '00000000-0000-4000-8000-000000000004'};
const root = new URL('../../', import.meta.url);
const daily = await readFile(new URL('lwb_daily_whatsapp_setup.sql', root), 'utf8');
const shift = await readFile(new URL('lwb_acc_shift_handover_setup.sql', root), 'utf8');
const split = await readFile(new URL('lwb_acc_cash_split_handover_setup.sql', root), 'utf8');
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
CREATE TABLE public.lwb_acc_shift_handovers(id bigserial primary key,batch_id bigint,given_by uuid,given_to uuid,given_at timestamptz default '2026-12-08 14:29:00+00',
  book_cash numeric,counted numeric,counted_notes jsonb,note text,bag_no text,status text default 'PENDING',received_amount numeric,received_by uuid,received_at timestamptz,
  receive_note text,recv_notes jsonb, CHECK (given_by <> given_to));
CREATE TABLE public.lwb_acc_shift_extra(id bigserial primary key,batch_id bigint,kind text,name text,amount numeric,cancelled_at timestamptz);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,is_read boolean default false,created_at timestamptz default now());
${cfgTable}
INSERT INTO public.lwb_daily_wa_config(id) VALUES (1);
ALTER TABLE public.lwb_daily_wa_config ADD COLUMN IF NOT EXISTS template_doc text NOT NULL DEFAULT 'lwb_daily_report_pdf';
${logTable}
CREATE UNIQUE INDEX lwb_daily_wa_log_once ON public.lwb_daily_wa_log (report_date, kind, report_key, user_id) WHERE NOT test;
${fn(daily, 'lwb_wa_num')} ${fn(daily, 'lwb_wa_inr')} ${fn(daily, 'lwb_daily_wa_mobile')}
${fn(shift, 'lwb_acc_shift_name')} ${fn(shift, 'lwb_acc_shift_role')} ${fn(split, 'lwb_acc_shift_count')}
CREATE FUNCTION public.lwb_acc_admin() RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles WHERE id = auth.uid() AND role = 'admin') $$;
CREATE FUNCTION public.lwb_acc_shift_can_take(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p <> '00000000-0000-4000-8000-0000000000ff'::uuid $$;
CREATE FUNCTION public.lwb_acc_today() RETURNS date LANGUAGE sql AS $$ SELECT date '2026-12-09' $$;
CREATE FUNCTION public.lwb_acc_cash_at(d date) RETURNS TABLE(amount numeric) LANGUAGE sql AS $$ SELECT 259061::numeric $$;
-- give3 stand-in: one row per part + the "press Received" bell (like lwb_acc_shift_give_split)
CREATE FUNCTION public.lwb_acc_shift_give3(p_parts jsonb, p_notes jsonb, p_note text, p_extra jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE b bigint := nextval('public.lwb_acc_shift_handovers_id_seq'); e jsonb;
BEGIN
  FOR e IN SELECT x FROM jsonb_array_elements(p_parts) x LOOP
    INSERT INTO public.lwb_acc_shift_handovers(batch_id,given_by,given_to,book_cash,counted,counted_notes,note)
    VALUES (b, auth.uid(), (e->>'to')::uuid, 259061, (e->>'amount')::numeric, p_notes, p_note);
    INSERT INTO public.erp_notifications(user_id,title,message,notification_type) VALUES ((e->>'to')::uuid,'Cash handover','press Received ✓','ACC_SHIFT_HANDOVER');
  END LOOP;
  RETURN jsonb_build_object('batch', b, 'id', b);
END $$;
`);
await db.exec(`insert into user_profiles values
  ('${U.yogesh}','accounts',true,'Yogesh Patel','98250 11111'),('${U.mohit}','admin',true,'Mohit Vaghela','+91 9512297456'),
  ('${U.vishal}','manager',true,'Vishal Patel','9724000003'),('${U.rakesh}','manager',true,'Rakesh','9724000004');`);
// an Admin part still waiting from before (like the screenshot) + its bell
await db.exec(`select setval('lwb_acc_shift_handovers_id_seq', 100);
  insert into lwb_acc_shift_handovers(id,batch_id,given_by,given_to,book_cash,counted,counted_notes,status,received_amount) values
  (90,90,'${U.yogesh}','${U.mohit}',259061,200000,'{"500":500}','PENDING',null),
  (91,90,'${U.yogesh}','${U.vishal}',259061,59061,'{"500":500}','RECEIVED',59061);
  insert into erp_notifications(user_id,title,notification_type) values('${U.mohit}','old','ACC_SHIFT_HANDOVER');`);

const handover = await readFile(new URL('lwb_acc_handover_whatsapp_setup.sql', root), 'utf8');
const sql = await readFile(new URL('lwb_acc_tijori_no_receive_setup.sql', root), 'utf8');
await db.exec(handover);
await db.exec(sql);
await db.exec(sql);               // safe to run again
// English only (21 Dec 2026): the live database also has lwb_english_only_setup.sql ("Safe", not "Tijori").
await db.exec(await readFile(new URL('lwb_english_only_setup.sql', root), 'utf8'));
const q1 = async (s, a = []) => (await db.query(s, a)).rows[0];
const as = u => db.exec(`select set_config('request.jwt.claim.sub','${u}',false)`);
const calls = async () => (await q1('select count(*)::int n from net.calls')).n;
const claim = async b => (await q1('select public.lwb_handover_wa_claim($1) v', [b])).v.messages;

test('old waiting Admin part is closed, no popup left; WhatsApp goes', async () => {
  const r = await q1('select status, received_amount::int a, auto_tijori from lwb_acc_shift_handovers where id=90');
  assert.deepEqual(r, {status: 'RECEIVED', a: 200000, auto_tijori: true});
  assert.equal((await q1(`select count(*)::int n from erp_notifications where user_id='${U.mohit}' and not is_read`)).n, 0);
  assert.equal((await q1(`select count(*)::int n from lwb_acc_shift_handovers where status='PENDING'`)).n, 0);
  assert.ok(await calls() >= 1);
  assert.deepEqual((await claim(90)).map(m => m.to), ['919825011111', '919512297456', '919724000003']);
});

let B, M;
test('split night cash: Admin part received at once, his own notes; cashier part waits', async () => {
  await as(U.yogesh);
  const before = await calls();
  const notes = {500: 510, 100: 40, 50: 1, 10: 1, coins: 1};                          // 2,59,061
  const tj = {500: 400};                                                     // 2,00,000 to Admin
  const r = (await q1(`select public.lwb_acc_shift_give4($1::jsonb,$2::jsonb,null,'[]'::jsonb) v`,
    [JSON.stringify([{to: U.mohit, amount: 200000, notes: tj}, {to: U.vishal, amount: 59061}]), JSON.stringify(notes)])).v;
  B = Number(r.batch);
  assert.equal(r.tijori, 1);
  const rows = (await db.query('select given_to, status, part_notes, auto_tijori from lwb_acc_shift_handovers where batch_id=$1 order by id', [B])).rows;
  assert.deepEqual(rows.map(x => x.status), ['RECEIVED', 'PENDING']);
  assert.deepEqual(rows[0].part_notes, {500: 400});
  assert.equal(rows[1].auto_tijori, false);
  const bell = await q1(`select title, message from erp_notifications where user_id='${U.mohit}' order by id desc limit 1`);
  assert.match(bell.title, /Safe: Rs 200000 from Yogesh Patel/);
  assert.match(bell.message, /No Received needed/);
  assert.equal(await calls(), before + 1);
  M = await claim(B);
  assert.deepEqual(M.map(m => m.to), ['919512297456']);                      // only Admin, at once
  const tr = M[0].doc.rows.filter(x => x[0] === 'tr').map(x => x[1]);
  assert.deepEqual(tr[0], ['MOHIT VAGHELA (Admin)', '2,00,000', '2,00,000', 'Safe']);
  assert.deepEqual(tr[1], ['VISHAL PATEL (Sales Head)', '59,061', '—', 'Waiting']);
  assert.deepEqual(tr[2], ['₹ 500', '400', '×', '2,00,000']);
  assert.ok(M[0].doc.rows.some(x => x[0] === 'sec' && /Notes to MOHIT VAGHELA \(safe\)/.test(x[1])));
  assert.deepEqual(await claim(B), []);                                       // once
});

test('cashier receives -> giver + cashier get it, Admin not twice', async () => {
  await db.query(`update lwb_acc_shift_handovers set status='RECEIVED', received_amount=59061 where batch_id=$1 and status='PENDING'`, [B]);
  assert.deepEqual((await claim(B)).map(m => m.to), ['919825011111', '919724000003']);
});

test('Admin notes must add up and not be more than counted', async () => {
  await as(U.yogesh);
  const go = (tj, amt = 200000) => db.query(`select public.lwb_acc_shift_give4($1::jsonb,$2::jsonb,null,'[]'::jsonb)`,
    [JSON.stringify([{to: U.mohit, amount: amt, notes: tj}, {to: U.vishal, amount: 259061 - amt}]), JSON.stringify({500: 510, 100: 40, 50: 1, 10: 1, coins: 1})]);
  await assert.rejects(go({500: 300}), /add up to Rs 150000.00 but the part is Rs 200000.00/);
  await assert.rejects(go({100: 2000}), /more Rs 100 notes/);
  await assert.rejects(go(undefined), /Count the notes that go to Admin/);
});

test('Admin only (one part): received at once, giver + Admin get it at once', async () => {
  await as(U.vishal);
  const r = (await q1(`select public.lwb_acc_shift_give4($1::jsonb,$2::jsonb,null,'[]'::jsonb) v`,
    [JSON.stringify([{to: U.mohit, amount: 1000}]), JSON.stringify({500: 2})])).v;
  const b = Number(r.batch);
  assert.equal((await q1('select status from lwb_acc_shift_handovers where batch_id=$1', [b])).status, 'RECEIVED');
  assert.deepEqual((await claim(b)).map(m => m.to), ['919724000003', '919512297456']);
});

test('cashier -> cashier still waits for Received ✓', async () => {
  await as(U.vishal);
  const r = (await q1(`select public.lwb_acc_shift_give4($1::jsonb,$2::jsonb,null,'[]'::jsonb) v`,
    [JSON.stringify([{to: U.rakesh, amount: 1000}]), JSON.stringify({500: 2})])).v;
  assert.equal((await q1('select status from lwb_acc_shift_handovers where batch_id=$1', [Number(r.batch)])).status, 'PENDING');
  assert.deepEqual(await claim(Number(r.batch)), []);
  await db.query(`update lwb_acc_shift_handovers set status='RECEIVED', received_amount=1000 where batch_id=$1`, [Number(r.batch)]);
});

test('substitute cashier: Admin only, reason needed, from the absent holder, then Received as usual', async () => {
  await as(U.vishal);
  await assert.rejects(db.query(`select public.lwb_acc_shift_assign($1,'leave')`, [U.yogesh]), /Admin only/);
  await as(U.mohit);
  await assert.rejects(db.query(`select public.lwb_acc_shift_assign($1,' ')`, [U.yogesh]), /Write why/);
  await assert.rejects(db.query(`select public.lwb_acc_shift_assign($1,'late')`, [U.rakesh]), /already has the cash box/);
  const r = (await q1(`select public.lwb_acc_shift_assign($1,'Rakesh on leave') v`, [U.yogesh])).v;
  assert.equal(r.from_name, 'Rakesh');
  const h = await q1('select given_by, given_to, status, counted::int c, note from lwb_acc_shift_handovers where id=$1', [r.id]);
  assert.deepEqual([h.given_by, h.given_to, h.status, h.c], [U.rakesh, U.yogesh, 'PENDING', 259061]);
  assert.match(h.note, /^SUBSTITUTE: Rakesh on leave · set by Mohit Vaghela/);
  assert.match((await q1(`select title from erp_notifications where user_id='${U.yogesh}' order by id desc limit 1`)).title, /today's cashier \(in place of Rakesh\)/);
  assert.match((await q1(`select title from erp_notifications where user_id='${U.rakesh}' order by id desc limit 1`)).title, /Cash box given to Yogesh Patel/);
  await assert.rejects(db.query(`select public.lwb_acc_shift_assign($1,'late')`, [U.vishal]), /already waiting/);
});

test('WhatsApp image draws', async () => {
  const wasm = await readFile(new URL('node_modules/@resvg/resvg-wasm/index_bg.wasm', import.meta.url));
  await initWasm(wasm);
  const font = f => readFile(new URL('node_modules/@expo-google-fonts/roboto/' + f, import.meta.url));
  const fonts = [new Uint8Array(await font('Roboto_400Regular.ttf')), new Uint8Array(await font('Roboto_700Bold.ttf'))];
  const png = new Resvg(renderSvg(M[0].doc), {font: {fontBuffers: fonts, defaultFontFamily: 'Roboto', loadSystemFonts: false}, fitTo: {mode: 'zoom', value: 1.5}}).render().asPng();
  assert.ok(png.length > 10000);
  if (process.env.OUT) { await mkdir(process.env.OUT, {recursive: true}); await writeFile(process.env.OUT + '/tijori-admin-whatsapp.png', png); }
});

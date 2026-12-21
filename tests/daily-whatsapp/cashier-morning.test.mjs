import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {initWasm, Resvg} from '@resvg/resvg-wasm';
import {renderSvg} from '../../supabase/functions/lwb-daily-whatsapp/render.mjs';

// lwb_acc_cashier_morning_setup.sql (+ lwb_acc_tijori_no_receive_setup.sql) on a tiny copy of the tables.
// 9 AM tijori WhatsApp to Admin, 10 AM "no cashier yet" bell, cashier days report.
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
CREATE FUNCTION public.lwb_acc_today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION public.lwb_acc_shift_ok(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p IS NOT NULL $$;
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
// lwb_english_only_setup.sql last, as on the live database (21 Dec 2026: "Safe", not "Tijori").
for (const f of ['lwb_acc_handover_whatsapp_setup.sql', 'lwb_acc_tijori_no_receive_setup.sql', 'lwb_acc_cashier_morning_setup.sql', 'lwb_acc_cashier_morning_setup.sql', 'lwb_english_only_setup.sql'])
  await db.exec(await readFile(new URL(f, root), 'utf8'));
const q1 = async (s, a = []) => (await db.query(s, a)).rows[0];
const today = (await q1(`select (now() at time zone 'Asia/Kolkata')::date::text d`)).d;
const day = n => (`((now() at time zone 'Asia/Kolkata')::date + ${n})`);
// IST day n (0 = today) at hh:mm IST
const at = (n, hm) => `(((now() at time zone 'Asia/Kolkata')::date + ${n}) + time '${hm}') at time zone 'Asia/Kolkata'`;
const ins = (id, by, to, amt, n, hm, extra = {}) => db.exec(`insert into lwb_acc_shift_handovers(id,batch_id,given_by,given_to,given_at,book_cash,counted,counted_notes,note)
  values (${id},${extra.batch || id},'${by}','${to}',${at(n, hm)},${amt},${amt},'${JSON.stringify(extra.notes || {500: amt / 500})}',${extra.note ? `'${extra.note}'` : 'null'})`);
const recv = (id, n, hm) => db.exec(`update lwb_acc_shift_handovers set status='RECEIVED', received_amount=counted, received_at=${at(n, hm)} where id=${id}`);

test('cashier days: who was cashier, substitute, carried days, days with nobody', async () => {
  await db.exec(`select set_config('request.jwt.claim.sub','${U.mohit}',false)`);
  await ins(1, U.mohit, U.vishal, 100000, -4, '09:30'); await recv(1, -4, '09:40');           // Vishal day -4, -3 (carried)
  await ins(2, U.mohit, U.rakesh, 100000, -2, '09:30', {note: 'SUBSTITUTE: Vishal on leave · set by Mohit'}); await recv(2, -2, '09:45');
  await ins(3, U.rakesh, U.vishal, 100000, -2, '13:00'); await recv(3, -2, '13:05');          // Vishal came late the same day
  const r = (await q1(`select public.lwb_acc_cashier_days(${day(-5)}, ${day(-2)}) v`)).v;
  const P = Object.fromEntries(r.people.map(p => [p.name, p]));
  assert.equal(P['Vishal Patel'].days, 3);
  assert.equal(P['Vishal Patel'].sub_days, 0);
  assert.equal(P['Rakesh'].days, 1);
  assert.equal(P['Rakesh'].sub_days, 1);
  assert.equal(r.no_cashier.length, 1);                                                         // day -5: nobody yet
});

test('9 AM: cash in tijori from last night -> WhatsApp to Admin with the notes; once', async () => {
  await db.exec(`select set_config('request.jwt.claim.sub','${U.vishal}',false)`);
  await ins(5, U.vishal, U.mohit, 150000, -1, '20:10', {notes: {500: 200, 100: 500}});           // auto received (tijori)
  assert.equal((await q1('select status from lwb_acc_shift_handovers where id=5')).status, 'RECEIVED');
  const m = (await q1(`select public.lwb_tijori_wa_claim('${today}') v`)).v.messages;
  assert.deepEqual(m.map(x => x.to), ['919512297456']);
  assert.equal(m[0].kind, 'TIJORI');
  const kv = Object.fromEntries(m[0].doc.rows.filter(r => r[0] === 'kv').map(r => [r[1], r[2]]));
  assert.equal(kv['Cash in safe'], '₹ 1,50,000');
  assert.equal(kv['Given by'], 'VISHAL PATEL');
  const tr = m[0].doc.rows.filter(r => r[0] === 'tr').map(r => r[1]);
  assert.deepEqual(tr[0], ['₹ 500', '200', '×', '1,00,000']);
  assert.deepEqual(tr.at(-1), ['TOTAL', '', '', '₹ 1,50,000']);
  assert.deepEqual((await q1(`select public.lwb_tijori_wa_claim('${today}') v`)).v.messages, []);
  const wasm = await readFile(new URL('node_modules/@resvg/resvg-wasm/index_bg.wasm', import.meta.url));
  await initWasm(wasm);
  const font = f => readFile(new URL('node_modules/@expo-google-fonts/roboto/' + f, import.meta.url));
  const fonts = [new Uint8Array(await font('Roboto_400Regular.ttf')), new Uint8Array(await font('Roboto_700Bold.ttf'))];
  const png = new Resvg(renderSvg(m[0].doc), {font: {fontBuffers: fonts, defaultFontFamily: 'Roboto', loadSystemFonts: false}, fitTo: {mode: 'zoom', value: 1.5}}).render().asPng();
  assert.ok(png.length > 10000);
  if (process.env.OUT) { await mkdir(process.env.OUT, {recursive: true}); await writeFile(process.env.OUT + '/tijori-morning.png', png); }
  assert.equal((await q1('select public.lwb_tijori_morning() v')).v, true);
  assert.deepEqual((await q1('select body from net.calls order by id desc limit 1')).body, {tijori: today});
});

test('10 AM: nobody is cashier yet -> one bell to Admin; not again; not after the cashier took it', async () => {
  assert.equal((await q1('select public.lwb_cashier_reminder() v')).v, 1);
  const b = await q1(`select title, message from erp_notifications where notification_type='ACC_CASHIER_REMINDER'`);
  assert.match(b.title, /No cashier yet today · safe Rs 150000/);
  assert.match(b.message, /Substitute/);
  assert.equal((await q1('select public.lwb_cashier_reminder() v')).v, 0);
  await db.exec(`delete from erp_notifications where notification_type='ACC_CASHIER_REMINDER'`);
  await ins(6, U.mohit, U.vishal, 150000, 0, '00:05'); await recv(6, 0, '00:06');
  assert.equal((await q1('select public.lwb_cashier_reminder() v')).v, 0);
  assert.equal(await q1(`select public.lwb_tijori_wa_doc('${today}') v`).then(x => x.v), null);   // not in tijori any more
});

test('cash handed to tijori today (not last night) -> no morning message', async () => {
  await db.exec(`select set_config('request.jwt.claim.sub','${U.vishal}',false)`);
  await ins(7, U.vishal, U.mohit, 1000, 0, '00:10');
  assert.equal((await q1(`select public.lwb_tijori_wa_doc('${today}') v`)).v, null);
});

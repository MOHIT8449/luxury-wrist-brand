// lwb_cashier_sales_return_setup.sql on a tiny copy of the tables it reads (no live database).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const U = Object.fromEntries(['admin', 'accounts', 'cashbox', 'ticked', 'manager', 'warehouse'].map((k, i) => [k, `00000000-0000-4000-8000-00000000000${i + 1}`]));
const db = new PGlite(), sql = f => readFile(new URL('../../' + f, import.meta.url), 'utf8');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid primary key);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE user_profiles(id uuid primary key, role text, active boolean default true, full_name text);
CREATE TABLE erp_notifications(id bigserial primary key, user_id uuid, title text, message text, notification_type text, order_id uuid, ref_type text, ref_id text, is_read boolean default false);
CREATE TABLE orders(id uuid default gen_random_uuid() primary key, order_no text, customer_name text, cash_buyer_name text, cash_buyer_mobile text, billed_by text, order_date date default current_date, created_by uuid);
CREATE TABLE order_items(id bigserial primary key, order_id uuid, sku_name text, ordered_qty numeric, approved_qty numeric, loaded_qty numeric, rate numeric);
CREATE TABLE sku_master(sku_name text, is_active boolean, pcs_per_case int, company_id uuid);
CREATE TABLE lwb_customer_master(customer_name text);
CREATE TABLE lwb_tally_party_map(tally_key text, customer_name text);
CREATE TABLE lwb_tally_invoices(order_id uuid primary key, invoice_no text, invoice_date date, amount numeric);
CREATE TABLE lwb_tally_notes(id uuid default gen_random_uuid() primary key, order_id uuid, kind text, note_no text, note_date date, amount numeric, reason text, created_by uuid, cancelled_at timestamptz, cancelled_by uuid, is_kasar boolean default false);
CREATE TABLE lwb_driver_delivery_returns(id uuid default gen_random_uuid() primary key, order_id uuid, status text, total_return_amount numeric, created_at timestamptz default now());
CREATE TABLE lwb_driver_delivery_return_items(return_id uuid, sku_name text, qty int, uom text);
CREATE TABLE lwb_gate_returns(id uuid default gen_random_uuid() primary key, return_no text, party text, order_id uuid, lines jsonb, status text, created_at timestamptz default now());
CREATE FUNCTION lwb_rc_qty(a bigint, b int) RETURNS text LANGUAGE sql AS $$ SELECT concat_ws(' + ', CASE WHEN a/b>0 THEN a/b||' case' END, CASE WHEN a%b>0 THEN a%b||' pcs' END) $$;
CREATE TABLE lwb_user_page_access(user_id uuid, extra text[]);
CREATE FUNCTION lwb_party_parent(text) RETURNS text LANGUAGE sql AS $$ SELECT $1 $$;
CREATE FUNCTION lwb_party_key(text) RETURNS text LANGUAGE sql AS $$ SELECT upper(btrim($1)) $$;
CREATE FUNCTION lwb_order_party(a text, b text, c text, d text) RETURNS text LANGUAGE sql AS $$ SELECT coalesce(b, a) $$;
CREATE FUNCTION lwb_admin_po_blind() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION lwb_admin_po_makers() RETURNS uuid[] LANGUAGE sql AS $$ SELECT '{}'::uuid[] $$;
CREATE FUNCTION lwb_tally_staff() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active AND p.role IN ('accounts','admin')) $$;
CREATE FUNCTION lwb_acc_cashier() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() = '${U.cashbox}' $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;`);
for (const [k, id] of Object.entries(U)) { await db.query('insert into auth.users values($1)', [id]); await db.query('insert into user_profiles values($1,$2,true,$3)', [id, ['cashbox', 'ticked'].includes(k) ? 'manager' : k, k]); }
await db.query('insert into lwb_user_page_access values($1,$2),($3,$4)', [U.ticked, ['accounts-dashboard.html#cash'], U.manager, ['sales-return.html']]);
await db.exec(await sql('lwb_party_return_setup.sql'));
for (const _ of [1, 2]) await db.exec(await sql('lwb_cashier_sales_return_setup.sql'));   // safe to run again
await db.exec("insert into sku_master values ('MAAZA 250', true, 24, null); insert into lwb_customer_master values ('SHREE TRADERS'),('RAJ STORE')");
const oid = (await db.query("insert into orders(order_no, customer_name) values('LXY-1','SHREE TRADERS') returning id")).rows[0].id;
const item = String((await db.query("insert into order_items(order_id, sku_name, approved_qty, loaded_qty, rate) values($1,'MAAZA 250',10,10,480) returning id", [oid])).rows[0].id);
await db.query("insert into lwb_tally_invoices values($1,'T1',current_date,4800)", [oid]);
const today = (await db.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
const call = async (who, q, a = []) => { await db.query("select set_config('request.jwt.claim.sub',$1,false)", [U[who]]); await db.exec('SET ROLE authenticated'); try { return (await db.query('select ' + q + ' j', a)).rows[0].j; } finally { await db.exec('RESET ROLE'); } };
const add = (who, p) => call(who, 'public.lwb_acc_ret_add($1::jsonb)', [JSON.stringify({date: today, ...p})]);
const act = (who, id, a, note = null) => call(who, 'public.lwb_acc_ret_decide($1,$2,$3)', [id, a, note]);
const n = async q => Number((await db.query('select count(*) n from ' + q)).rows[0].n);
const onBill = {order_id: oid, items: [{item_id: item, cases: 2, pcs: 12}]}, noBill = {party: 'raj store', items: [{sku_name: 'MAAZA 250', cases: 1, pcs: 0, rate: 500}]};

test('who may use it: the cash box holder and a login with the Cashier page; not another Sales Head or the Godown', async () => {
  for (const [k, r] of [['admin', 'admin'], ['accounts', 'accounts'], ['cashbox', 'cashier'], ['ticked', 'cashier'], ['manager', null], ['warehouse', null]]) assert.equal(await call(k, 'public.lwb_acc_ret_role()'), r, k);
  for (const k of ['manager', 'warehouse']) for (const f of [() => add(k, onBill), () => call(k, 'public.lwb_acc_ret_list()'), () => call(k, 'public.lwb_acc_ret_bills()'), () => call(k, 'public.lwb_party_return_form(null,null)')]) await assert.rejects(f());
  assert.equal((await call('cashbox', 'public.lwb_acc_ret_bills()'))[0].invoice_no, 'T1');
  assert.equal(Number((await call('cashbox', 'public.lwb_party_return_form($1,null)', [oid])).items[0].rate), 480);
});

test('sent by the cashier: nothing on the party until Accounts verify; then return + credit note', async () => {
  const r = await add('cashbox', onBill);
  assert.deepEqual([r.req_no, Number(r.amount)], ['SR-0001', 1200]);
  assert.equal(await n('lwb_party_returns') + await n('lwb_tally_notes'), 0);
  assert.equal(await n("erp_notifications where notification_type='SALES_RETURN_REQ'"), 2);
  await assert.rejects(add('ticked', onBill), /SR-0001 of this bill is already waiting/);
  assert.equal((await call('ticked', 'public.lwb_acc_ret_list()')).length, 0, 'only his own');
  // the cashier has no way to make the credit note himself
  await assert.rejects(call('cashbox', 'public.lwb_party_return_save($1,null,$2,$3::jsonb)', [oid, today, JSON.stringify(onBill.items)]), /Only active Accounts or Admin/);
  await assert.rejects(act('cashbox', r.id, 'VERIFY'), /Only Accounts or Admin/);
  const v = await act('accounts', r.id, 'VERIFY');
  assert.equal(v.status, 'VERIFIED'); assert.ok(v.return_no && v.credit_note);
  const p = (await db.query('select amount::numeric a, created_by from lwb_party_returns')).rows;
  assert.deepEqual(p.map(x => [Number(x.a), x.created_by]), [[1200, U.cashbox]]);
  assert.equal(await n("lwb_tally_notes where kind='CREDIT' and amount=1200"), 1);
  await assert.rejects(act('admin', r.id, 'VERIFY'), /already verified/); await assert.rejects(act('cashbox', r.id, 'CANCEL'), /already verified/);
  assert.equal(await n("erp_notifications where notification_type='SALES_RETURN_REQ' and not is_read"), 0);
});

test('no bill, send back with a reason, cancel own, wrong entries', async () => {
  await assert.rejects(add('cashbox', {...noBill, party: 'NOT A PARTY'}), /Choose the party/);
  await assert.rejects(add('cashbox', {order_id: oid, items: [{item_id: item, cases: 9, pcs: 0}]}), /is left to return/);
  await assert.rejects(add('accounts', onBill), /Only the Cashier/);
  const a = await add('ticked', noBill); await assert.rejects(add('ticked', noBill), /already waiting/);
  await assert.rejects(act('accounts', a.id, 'REJECT'), /Write why/); await assert.rejects(act('cashbox', a.id, 'CANCEL'), /Only the one who sent it/);
  assert.equal((await act('accounts', a.id, 'REJECT', 'goods not received')).status, 'REJECTED');
  assert.equal(await n(`erp_notifications where notification_type='SALES_RETURN_DONE' and user_id='${U.ticked}'`), 1);
  const b = await add('ticked', noBill); assert.equal((await act('ticked', b.id, 'CANCEL')).status, 'CANCELLED');
  assert.equal(await n('lwb_party_returns'), 1);
  const c = await add('ticked', noBill); await db.query('update order_items set rate=rate'); assert.equal((await act('admin', c.id, 'VERIFY')).credit_note, null);
  assert.equal(await n('lwb_party_returns'), 2);
});

test('the PO rate changed after it was sent: Accounts cannot verify another amount than the one shown', async () => {
  const r = await add('cashbox', {order_id: oid, items: [{item_id: item, cases: 1, pcs: 0}]});
  await db.exec('update order_items set rate=470');
  await assert.rejects(act('accounts', r.id, 'VERIFY'), /rate changed/); assert.equal(await n('lwb_party_returns'), 2);
});

test('the same goods entered another way are shown before Verify: Accounts return, typed credit note, driver, Godown count', async () => {
  const w = (await call('accounts', 'public.lwb_acc_ret_list()')).find(x => x.status === 'WAITING');   // 1 CS on LXY-1 from the test before
  const nos = l => l.map(x => x.no);
  assert.deepEqual(nos(w.others), ['RET-0001'], 'the verified return of the same bill; not itself, not the other party');
  assert.deepEqual([w.others[0].money, w.others[0].same_bill, w.others[0].what], [true, true, 'MAAZA 250 2 CS + 12 PCS']);
  await db.query("insert into lwb_tally_notes(order_id,kind,note_no,note_date,amount,reason,is_kasar) values($1,'CREDIT','CN-9',current_date-60,300,'typed',false),($1,'CREDIT','KASAR',current_date,5,'k',true)", [oid]);
  await db.query("insert into lwb_driver_delivery_returns(order_id,status,total_return_amount) values($1,'APPROVED',480),($1,'REJECTED',99)", [oid]);
  await db.query("insert into lwb_gate_returns(return_no,party,lines,status) values('GR-1','shree traders',$1,'WAITING'),('GR-2','SHREE TRADERS',$1,'CANCELLED'),('GR-3','RAJ STORE',$1,'WAITING')", [JSON.stringify([{sku_name: 'MAAZA 250', per: 24, good: 20, leak: 5, short: 3, driver: 28}])]);
  await db.exec("insert into lwb_gate_returns(return_no,party,lines,status,created_at) values('GR-0','SHREE TRADERS','[]','WAITING',now()-interval '40 days')");
  const o = await call('cashbox', 'public.lwb_acc_ret_others($1,null,$2)', [oid, today]);
  assert.deepEqual(o.map(x => [x.no, x.money]).sort(), [['CN-9', true], ['Driver return', false], ['GR-1', false], ['RET-0001', true], [w.req_no, false]].sort());
  assert.equal(o.find(x => x.no === 'GR-1').what, 'MAAZA 250 1 case + 1 pcs', 'short pieces did not come back');
  // no bill: by party name, in 15 days
  assert.deepEqual(nos(await call('cashbox', "public.lwb_acc_ret_others(null,'Raj Store',$1)", [today])).sort(), ['GR-3', 'RET-0002']);
  assert.deepEqual(await call('cashbox', "public.lwb_acc_ret_others(null,'Raj Store',$1)", ['2026-01-01']), []);
  await db.query('delete from lwb_tally_invoices where order_id=$1', [oid]);
  assert.equal((await call('admin', 'public.lwb_acc_ret_others($1,null,$2)', [oid, today])).find(x => x.kind === 'DRIVER').money, true, 'no Tally bill: the driver return lowers the balance itself');
  await assert.rejects(call('warehouse', "public.lwb_acc_ret_others(null,'Raj Store',$1)", [today]), /Only the Cashier/);
});

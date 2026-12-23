import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
// lwb_acc_recon_setup.sql: every section's OK / WAIT / OPEN rule, who may read it, Checked + Undo.
const U = n => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const ids = {admin: U(1), accounts: U(2), manager: U(3), maker: U(4)};
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE FUNCTION lwb_acc_tally_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role IN ('admin','accounts')) $$;
CREATE FUNCTION lwb_acc_start_date() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date - 40 $$;
CREATE FUNCTION lwb_acc_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION lwb_admin_po_blind() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT auth.uid() IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.role='admin') $$;
CREATE FUNCTION lwb_admin_po_makers() RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT ARRAY['${ids.maker}'::uuid] $$;
CREATE FUNCTION lwb_inv_key(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT upper(regexp_replace(coalesce(p,''),'[^A-Za-z0-9]','','g')) $$;
CREATE TABLE orders(id uuid primary key,order_no text,order_date timestamptz,customer_name text,transportation text,status text,created_by uuid);
CREATE TABLE order_items(order_id uuid,loaded_qty numeric,rate numeric);
CREATE TABLE dispatch_assignments(order_id uuid,loading_completed_at timestamptz);
CREATE TABLE lwb_tally_invoices(order_id uuid primary key,invoice_no text,amount numeric,entered_by uuid,verify_needed boolean default false,verified_at timestamptz);
CREATE TABLE lwb_bill_changes(order_id uuid,status text);
CREATE TABLE lwb_party_returns(id uuid primary key default gen_random_uuid(),return_no text,party text,order_id uuid,return_date date,amount numeric,note_id uuid,tally_cn text,created_by uuid,cancelled_at timestamptz);
CREATE TABLE lwb_tally_notes(id uuid primary key,amount numeric,cancelled_at timestamptz);
CREATE TABLE lwb_driver_delivery_returns(id uuid primary key default gen_random_uuid(),order_id uuid,driver_user_id uuid,status text,count_status text,total_return_amount numeric,created_at timestamptz default now());
CREATE TABLE lwb_gate_returns(id uuid primary key default gen_random_uuid(),return_no text,party text,status text,count_by uuid,count_at timestamptz,created_at timestamptz,order_id uuid);
CREATE TABLE lwb_acc_banks(id bigint primary key,name text,active boolean);
CREATE TABLE lwb_bank_stmt_lines(id uuid primary key default gen_random_uuid(),bank_id bigint,txn_date date,narration text,ref_no text,debit numeric,credit numeric,status text,link_src text,link_id uuid);
CREATE TABLE lines(src text,id uuid,book_date date,at timestamptz,kind text,mode text,amount numeric,category text,party text,ref text,remark text,order_no text,bank_id bigint,cash_effect numeric,needs_verify boolean,created_by uuid);
CREATE FUNCTION lwb_acc_lines() RETURNS SETOF lines LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT * FROM public.lines $$;
CREATE TABLE lwb_acc_verify(src text,src_id uuid,status text,note text);
CREATE TABLE lwb_acc_cheques(src text,src_id uuid,deposited_on date);
CREATE TABLE lwb_payment_claims(id uuid primary key default gen_random_uuid(),party text,mode text,amount numeric,pay_date date,utr text,status text,created_by uuid);
CREATE TABLE lwb_acc_shift_handovers(id bigserial,batch_id bigint,given_by uuid,given_to uuid,given_at timestamptz,book_cash numeric,counted numeric,status text,received_amount numeric);
CREATE TABLE lwb_acc_shift_extra(batch_id bigint,amount numeric,cancelled_at timestamptz);
CREATE TABLE lwb_delivery_reports(id uuid primary key default gen_random_uuid(),order_id uuid,driver_user_id uuid,delivery_status text,cash_reported numeric,payment_status text,payment_saved_at timestamptz,reported_at timestamptz default now());
CREATE TABLE lwb_goods_inward(id uuid primary key,invoice_no text,supplier_name text,received_date date,created_by uuid);
CREATE TABLE lwb_goods_inward_items(inward_id uuid,total_amount numeric);
CREATE TABLE lwb_purchase_checks(id uuid primary key default gen_random_uuid(),inward_id uuid,verified_on date,has_damage boolean,claim_status text,created_by uuid);
CREATE TABLE lwb_purchase_check_items(check_id uuid,cases int,pcs int,pcs_per_case int);
CREATE TABLE lwb_purchase_stage(inward_id uuid,tally_at timestamptz);
CREATE TABLE lwb_purchase_missing(inv_key text,invoice_no text,invoice_date text,amount numeric,submitted_by uuid,submitted_at timestamptz default now(),removed_at timestamptz);
CREATE TABLE lwb_stock_moves(id bigint,kind text,to_bucket text,sku_name text,qty_pcs int,status text,move_date date,requested_by uuid);
CREATE TABLE lwb_loading_qty_checks(order_id uuid,status text,approved_cs numeric,loaded_cs numeric,loaded_by uuid,loaded_at timestamptz);
CREATE TABLE lwb_admin_order_marks(order_id uuid,kind text);
CREATE TABLE lwb_quick_slips(order_id uuid);
CREATE TABLE lwb_stock_audits(id bigint,audit_date date,status text,submitted_by uuid);
CREATE TABLE lwb_stock_audit_lines(id bigint,audit_id bigint,sku_name text,system_pcs int,pending_pcs int,physical_pcs int,diff_pcs int,status text);
`);
for (const [r, id] of Object.entries(ids)) await db.query('insert into user_profiles values($1,$2,true,$3)', [id, r === 'maker' ? 'admin' : r, 'Name ' + r]);
const setup = await readFile(new URL('../../lwb_acc_recon_setup.sql', import.meta.url), 'utf8');
await db.exec(setup); await db.exec(setup); // safe to run again
const T = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;

// PO n: loaded `ago` days ago, value 1000
async function po(n, ago, {bill, verify = false, by = ids.manager, change, tr = 'OWN', done = true} = {}) {
  await db.exec(`insert into orders values('${U(n)}','PO-${n}',now()-interval '${ago} days','PARTY ${n}','${tr}','loaded','${by}');insert into order_items values('${U(n)}',10,100),('${U(n)}',0,55);insert into dispatch_assignments values('${U(n)}',now()-interval '${ago} days');`);
  if (bill !== undefined) await db.query('insert into lwb_tally_invoices values($1,$2,$3,$4,$5)', [U(n), 'B' + n, bill, ids.accounts, verify]);
  if (change) await db.query("insert into lwb_bill_changes values($1,'WAITING')", [U(n)]);
  if (done) await db.query("insert into lwb_admin_order_marks values($1,'DELIVERED')", [U(n)]);
}
await po(10, 5, {bill: 1000}); await po(11, 5); await po(12, 0, {done: false}); await po(13, 5, {bill: 900}); await po(14, 5, {bill: 1200});
await po(15, 5, {bill: 1000, verify: true}); await po(16, 5, {bill: 700, change: true}); await po(17, 5, {bill: 950}); await po(18, 5, {by: ids.maker}); await po(19, 9, {bill: 1000, done: false}); await po(20, 9, {bill: 1000, tr: 'SELF PICKUP', done: false});
const line = (n, day, kind, mode, amt, bank, need, eff = 0) => `insert into lines values('ENTRY','${U(n)}',${T}-${day},now(),'${kind}','${mode}',${amt},'Cat','PARTY','R${n}',null,null,${bank},${eff},${need},'${ids.accounts}');`;
await db.exec(`
insert into lwb_party_returns(return_no,party,order_id,return_date,amount) values('R-50','PARTY 17','${U(17)}',${T},50),('R-OLD','X',null,${T}-9,70),('R-NEW','X',null,${T},80);
insert into lwb_party_returns(return_no,party,return_date,amount,tally_cn) values('R-CN','X',${T}-9,70,'CN1');
insert into lwb_gate_returns(return_no,party,status,count_at,created_at) values('G-OLD','X','WAITING',now()-interval '6 days',now()),('G-OK','X','VERIFIED',now(),now()),('G-NO','X','CANCELLED',now(),now());
insert into lwb_acc_banks values(1,'ICICI',true),(2,'VARACHHA',true);
insert into lwb_bank_stmt_lines(bank_id,txn_date,narration,debit,credit,status,link_src,link_id) values(1,${T}-30,'UPI A',0,500,'MATCHED','ENTRY','${U(30)}'),(1,${T}-5,'IN',0,250,'OPEN',null,null),(1,${T}-5,'OUT',80,0,'OPEN',null,null);
${line(30, 30, 'IN', 'UPI', 500, 'null', true)}${line(31, 20, 'IN', 'UPI', 600, 'null', true)}${line(32, 2, 'IN', 'UPI', 700, 'null', true)}
${line(33, 20, 'IN', 'BANK', 10, '1', true)}${line(34, 20, 'DEPOSIT', 'CASH', 900, '2', true, -900)}${line(35, 14, 'IN', 'CHEQUE', 40, 'null', true)}${line(36, 20, 'OUT', 'BANK', 60, '1', false)}${line(37, 20, 'OUT', 'CASH', 5, 'null', false, -5)}
insert into lwb_acc_verify values('ENTRY','${U(33)}','REJECTED','wrong slip');
insert into lwb_payment_claims(party,mode,amount,pay_date,status) values('P','BANK',99,${T}-5,'PENDING');
insert into lwb_acc_shift_handovers(batch_id,given_by,given_to,given_at,book_cash,counted,status,received_amount) values
 (1,'${ids.accounts}','${ids.admin}',now()-interval '20 days',1000,600,'RECEIVED',600),(1,'${ids.accounts}','${ids.manager}',now()-interval '20 days',1000,300,'CANCELLED',null),
 (2,'${ids.accounts}','${ids.admin}',now()-interval '3 days',1000,950,'RECEIVED',950),(3,'${ids.accounts}','${ids.admin}',now(),500,500,'GIVEN',null);
insert into lwb_acc_shift_extra values(1,100,null);
insert into lwb_delivery_reports(order_id,delivery_status,cash_reported,payment_status,reported_at) values('${U(19)}','FAILED',400,'PENDING',now()-interval '3 days');
insert into lwb_goods_inward values('${U(60)}','INV-1','HCCB',${T}-6,null),('${U(61)}','INV-2','HCCB',${T}-6,null),('${U(62)}','INV-3','HCCB','0001-02-20',null),('${U(63)}','INV-4','HCCB',${T},null);
insert into lwb_goods_inward_items select id,5000 from lwb_goods_inward;
insert into lwb_purchase_checks(inward_id,verified_on,has_damage,claim_status) values('${U(60)}',${T}-6,true,'PENDING');
insert into lwb_purchase_check_items select id,1,2,24 from lwb_purchase_checks;
insert into lwb_purchase_stage values('${U(60)}',now());
insert into lwb_purchase_missing(inv_key,invoice_no,invoice_date,amount) values('INV1','INV1',to_char(${T}-6,'DD/MM/YYYY'),5000),('INV9','INV9',to_char(${T}-6,'DD/MM/YYYY'),7000),('INV8','INV8','31/02/2026',1);
insert into lwb_stock_moves values(1,'TRANSFER','DAMAGE','COKE',24,'PENDING',${T}-4,null),(2,'BILL_CHANGE','PARTY','COKE',24,'APPROVED',${T},null);
insert into lwb_loading_qty_checks values('${U(10)}','PENDING',12,10,null,now()),('${U(11)}','APPROVED',12,10,null,now());
insert into lwb_stock_audits values(1,${T}-1,'SUBMITTED',null),(2,${T},'DRAFT',null);
insert into lwb_stock_audit_lines values(1,1,'COKE',100,0,90,-10,'OPEN'),(2,1,'SPRITE',100,0,100,0,'OK'),(3,2,'KINLEY',100,0,10,-90,'OPEN');
`);
const as = who => db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[who] || '']);
async function call(who, q, a = []) { await as(who); await db.exec('SET ROLE authenticated'); try { return (await db.query(q, a)).rows[0].r } finally { await db.exec('RESET ROLE') } }
const board = (who = 'accounts') => call(who, 'select lwb_acc_recon_board(null,null) r');
const get = (b, sec, k) => b.items.find(i => i.sec === sec && i.k === k);
const by = (b, sec, f) => b.items.find(i => i.sec === sec && f(i));

test('sale: matched, short, extra, no bill, cashier bill, waiting change, goods returned', async () => {
  const b = await board(), s = n => get(b, 'sale', U(n));
  assert.equal(s(10), undefined); assert.equal(s(17), undefined);
  assert.deepEqual([s(11).st, s(11).why], ['OPEN', 'No Tally bill']); assert.equal(s(12).st, 'WAIT');
  assert.match(s(13).why, /less/); assert.match(s(14).why, /more/); assert.deepEqual([s(14).a, s(14).b], [1000, 1200]);
  assert.deepEqual([s(15).st, s(15).act, s(15).sid], ['WAIT', 'BILL', U(15)]); assert.equal(s(16).st, 'WAIT');
  assert.equal(b.sections.sale.ok, 4);
});
test("Admin's private PO is not shown to Accounts", async () => {
  assert.equal(get(await board(), 'sale', U(18)), undefined); assert.equal(get(await board('admin'), 'sale', U(18)).st, 'OPEN');
});
test('bank side: statement line without entry, entry not found, statement not uploaded, rejected', async () => {
  const b = await board(), e = (sec, n) => get(b, sec, 'ENTRY:' + U(n));
  assert.deepEqual(b.items.filter(i => i.sec === 'bank').map(i => i.a).sort((x, y) => x - y), [-80, 250]); assert.equal(b.sections.bank.ok, 1);
  assert.equal(e('upi', 30), undefined); assert.equal(e('upi', 31).st, 'OPEN'); assert.equal(e('upi', 32).st, 'WAIT');
  assert.match(e('neft', 33).why, /not in bank · wrong slip/); assert.deepEqual([e('cdm', 34).st, e('cdm', 34).grp], ['WAIT', 'VARACHHA']);
  assert.match(e('cheque', 35).why, /in hand/); assert.equal(e('bankout', 36).st, 'OPEN'); assert.ok(by(b, 'neft', i => i.k.startsWith('CLAIM:')));
});
test('cash: extra and a cancelled part count, short handover, not received', async () => {
  const b = await board(), h = n => get(b, 'cash', 'H:' + n);
  assert.equal(h(1), undefined); assert.match(h(2).why, /short/); assert.equal(h(3).st, 'WAIT');
  assert.equal(b.items.filter(i => i.k.startsWith('DAY:')).length, 0); assert.ok(by(b, 'driver', i => i.a === 400 && i.st === 'OPEN'));
});
test('purchase, returns, damage, loading, delivery, stock', async () => {
  const b = await board(), p = n => get(b, 'purchase', U(n));
  assert.equal(p(60), undefined); assert.equal(p(61).why, 'Godown has not checked the vehicle · Not entered in Tally'); assert.match(p(62).why, /Wrong received date/); assert.equal(p(63).st, 'WAIT');
  assert.equal(get(b, 'purchase', 'MISS:INV1'), undefined); assert.equal(get(b, 'purchase', 'MISS:INV9').a, 7000);
  const r = Object.fromEntries(b.items.filter(i => i.sec === 'ret').map(i => [i.ref, i.st])); assert.deepEqual(r, {'R-50': 'WAIT', 'R-OLD': 'OPEN', 'R-NEW': 'WAIT', 'G-OLD': 'OPEN'});
  assert.deepEqual(b.items.filter(i => i.sec === 'damage').map(i => [i.a, i.st]).sort(), [[24, 'OPEN'], [26, 'OPEN']]);
  assert.deepEqual([b.sections.load.open, b.sections.load.ok], [1, 1]); assert.deepEqual(b.items.filter(i => i.sec === 'delivery').map(i => [i.ref, i.st]).sort(), [['PO-12', 'WAIT'], ['PO-19', 'OPEN']]);
  assert.deepEqual(b.items.filter(i => i.sec === 'stock').map(i => [i.party, i.a, i.b]), [['COKE', 100, 90]]);
});
test('checked with a reason, comes back when the amount changes, undo, roles', async () => {
  const x = get(await board(), 'sale', U(13)), items = JSON.stringify([{sec: 'sale', k: x.k, sig: x.sig}]);
  const mark = (who, n, it = items) => call(who, 'select lwb_acc_recon_mark($1::jsonb,$2) r', [it, n]);
  await assert.rejects(mark('accounts', ' '), /Write what/); await assert.rejects(mark('manager', 'fine'), /Only Accounts/); await assert.rejects(mark('admin', 'fine', '[{"sec":"zz","k":"1","sig":"1"}]'), /cannot be marked/);
  assert.equal(await mark('accounts', 'rate cut agreed'), 1); assert.equal(await mark('accounts', 'rate cut agreed 2'), 1);
  let b = await board(); assert.equal(get(b, 'sale', U(13)).note, 'rate cut agreed 2'); assert.equal(b.sections.sale.checked, 1);
  await db.query('update lwb_tally_invoices set amount=850 where order_id=$1', [U(13)]);
  b = await board(); assert.equal(get(b, 'sale', U(13)).note, undefined); assert.equal(b.sections.sale.checked, 0);
  await db.query('update lwb_tally_invoices set amount=900 where order_id=$1', [U(13)]);
  assert.equal(await call('admin', 'select lwb_acc_recon_unmark($1,$2) r', ['sale', U(13)]), true); assert.equal(get(await board(), 'sale', U(13)).note, undefined);
  await assert.rejects(board('manager'), /Accounts and Admin only/); await assert.rejects(call('admin', 'select count(*) r from lwb_acc_recon_rows(null,null)'), /permission denied/); await assert.rejects(call('admin', 'select count(*) r from lwb_acc_recon_marks'), /permission denied/);
});

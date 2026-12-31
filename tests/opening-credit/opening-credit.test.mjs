import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_opening_credit_adjust_setup.sql on the live functions with made-up data: an opening Cr pays bills first,
// kasar is only the real rest, and bills due = ledger balance.
const read=f=>readFile(new URL(f,import.meta.url),'utf8');
const db=new PGlite();
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'authenticated'::text $$;`);
await db.exec(await read('../speed-money-calls/live-structure-2.sql'));
await db.exec(await read('../../lwb_speed_money_calls_2_setup.sql'));
await db.exec(`CREATE TABLE lwb_acc_cheques(src text,src_id uuid,deposited_on date);
CREATE TABLE lwb_party_trim_log(order_id uuid,receipt_id uuid,old_alloc_id uuid,old_amount numeric,new_alloc_id uuid,new_amount numeric);
CREATE TABLE lwb_po_out_delivery(order_id uuid); CREATE TABLE lwb_dtrip(stops uuid[],status text); CREATE TABLE lwb_paid_deliver_skip(order_id uuid);
CREATE TABLE IF NOT EXISTS lwb_admin_order_marks(order_id uuid,kind text,mark_date date,old_status text,note text,marked_by uuid,marked_by_name text,marked_by_role text,UNIQUE(order_id,kind));
CREATE TABLE lwb_out_reports(order_id uuid,day date,answer text,by_user uuid,by_name text);
ALTER TABLE dispatch_assignments ADD COLUMN IF NOT EXISTS updated_at timestamptz;`);
await db.exec(await read('live-functions.sql'));
const ks=await read('../../lwb_kasar_setup.sql');
await db.exec(ks.slice(ks.indexOf('CREATE OR REPLACE FUNCTION public.lwb_kasar_save'),ks.indexOf('-- 2. Kasar ledger')));
const A='00000000-0000-4000-8000-000000000001',C='00000000-0000-4000-9000-00000000000b';
await db.exec(`INSERT INTO user_profiles(id,full_name,role,active) VALUES ('${A}','ADMIN','admin',true);
INSERT INTO lwb_companies(id,name,active,sort_no) VALUES ('${C}','BRAND C',true,1);
INSERT INTO sku_master(sku_name,company_id,is_active) VALUES ('DRINK','${C}',true);
INSERT INTO lwb_customer_master(customer_name,is_active) SELECT 'PARTY '||g,true FROM generate_series(1,9) g;`);
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[A]);
const q=async(s,p=[])=>(await db.query(s,p)).rows,one=async(s,p)=>Number(Object.values((await q(s,p))[0])[0]);
let n=0;
async function bill(party,amt,status='delivered'){
  const id=(await q('insert into orders(order_no,customer_name,status,created_by) values($1,$2,$3,$4) returning id',['T-'+(++n),party,status,A]))[0].id;
  await q("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,loaded_qty,rate) values($1,'DRINK',1,1,1,$2)",[id,amt]);
  await q("insert into lwb_tally_invoices(order_id,invoice_no,invoice_date,amount,entered_by,entered_at) values($1,$2,current_date-50+$3::int,$4,$5,now())",[id,'B'+n,n,amt,A]);
  return id;
}
async function pay(party,amt){
  await q("insert into lwb_tally_payments(receipt_id,party,pay_date,mode,amount,created_by,company_id) values(gen_random_uuid(),$1,current_date,'CASH',$2,$3,$4)",[party,amt,A,C]);
  await q('select lwb_party_apply_b($1,$2,null)',[party,C]);
}
const opening=(party,amt)=>q("insert into lwb_party_opening_balances(customer_name,as_of_date,amount,updated_by,company_id) values($1,'2026-11-01',$2,$3,$4) returning id",[party,amt,A,C]).then(r=>r[0].id);
const due=id=>one('select lwb_order_tally_due($1)',[id]);
const ledger=p=>one('select coalesce(sum(coalesce(debit,0)-coalesce(credit,0)),0) from lwb_party_ledger_b() where customer_name=$1',[p]);
const billing=async p=>{const j=(await q('select lwb_party_billing(400) j'))[0].j,s=(await q('select lwb_sales_outstanding(400) j'))[0].j;
  const f=d=>({due:d.orders.filter(o=>o.parent===p&&o.invoice_no).reduce((a,o)=>a+Number(o.due),0),open:d.openings_b.filter(o=>o.parent===p).reduce((a,o)=>a+Number(o.amount),0),adv:d.advance_b.filter(o=>o.parent===p).reduce((a,o)=>a+Number(o.amount),0)});
  const a=f(j);assert.deepEqual(f(s),a);return a};
// bills due + opening left - advance = ledger, in every screen
const same=async p=>{const b=await billing(p),l=await ledger(p);assert.ok(Math.abs(b.due+b.open-b.adv-l)<0.01,p+' '+JSON.stringify(b)+' ledger '+l);
  const c=(await q('select lwb_party_credit($1,$2) j',[p,C]))[0].j;assert.ok(Math.abs(Number(c.balance)-l)<0.01,'credit '+JSON.stringify(c)+' ledger '+l);return b};

// before the change: the reported case. Opening Cr 100; paid 90 less and 88.85 goods returned; kasar taken 101.15.
const P='PARTY 1',b1=await bill(P,10000);await opening(P,-100);
await pay(P,9810);
await q("insert into lwb_tally_notes(order_id,kind,note_no,note_date,amount,created_by) values($1,'CREDIT','RET-1',current_date,88.85,$2)",[b1,A]);
assert.equal(await due(b1),101.15);assert.equal(await ledger(P),1.15);
await q("insert into lwb_tally_notes(id,order_id,kind,note_no,note_date,amount,created_by,is_kasar) values('ffeca462-3f16-4918-a286-ad77fbba12ca',$1,'CREDIT','KASAR',current_date,101.15,$2,true)",[b1,A]);
assert.equal(await ledger(P),-100);
// opening Cr with a bill still due, and one given back as a refund with no payment behind it
const P2='PARTY 2',b2=await bill(P2,1000);await opening(P2,-830);
const P3='PARTY 3',b3=await bill(P3,500);await opening(P3,-400);
await q("insert into lwb_party_refunds(party,company_id,refund_date,amount,mode,created_by) values($1,$2,current_date,400,'CASH',$3)",[P3,C,A]);
const sql=await read('../../lwb_opening_credit_adjust_setup.sql');
const led0=[await ledger(P2),await ledger(P3)];
await db.exec(sql);
const allocs=()=>one('select count(*) from lwb_party_allocs where cancelled_at is null');
const once=await allocs();await db.exec(sql);

test('the wrong kasar becomes the real rest and the party is settled',async()=>{
  assert.equal(await due(b1),0);assert.equal(await ledger(P),0);await same(P);
  const k=await q('select amount,cancelled_at is null live from lwb_tally_notes where order_id=$1 and is_kasar order by amount',[b1]);
  assert.deepEqual(k.map(x=>[Number(x.amount),x.live]),[[1.15,true],[101.15,false]]);
});
test('opening Cr goes to the due bill; the ledger does not move; safe to run twice',async()=>{
  assert.equal(await allocs(),once);
  assert.equal(await due(b2),170);assert.deepEqual([await ledger(P2),await ledger(P3)],led0);await same(P2);
  const r=await q('select src,amount from lwb_order_payments($1)',[[b2]]);assert.deepEqual(r.map(x=>[x.src,Number(x.amount)]),[['OPENING',830]]);
});
test('opening already given back as a refund is not used again',async()=>{assert.equal(await due(b3),500);await same(P3)});
test('kasar can be only the real rest; undo brings only that back',async()=>{
  await assert.rejects(q('select lwb_kasar_save($1,1000)',[b2]),/at most|more than its due/);
  await assert.rejects(q('select lwb_kasar_save($1,171)',[b2]),/more than its due/);
  const id=(await q('select lwb_kasar_save($1,170) id',[b2]))[0].id;
  assert.equal(await ledger(P2),0);await same(P2);
  await q('select lwb_kasar_cancel($1)',[id]);assert.equal(await due(b2),170);await same(P2);
});
test('opening changed, removed, or entered before the bill',async()=>{
  await q('update lwb_party_opening_balances set amount=-300 where customer_name=$1',[P2]);assert.equal(await due(b2),700);await same(P2);
  await q('delete from lwb_party_opening_balances where customer_name=$1',[P2]);assert.equal(await due(b2),1000);await same(P2);
  const p='PARTY 4';await opening(p,-250);const x=await bill(p,200),y=await bill(p,200);
  assert.deepEqual([await due(x),await due(y)],[0,150]);await same(p);
  await pay(p,150);assert.equal(await due(y),0);await same(p);
  const d='PARTY 5';await opening(d,5000);await bill(d,100);await same(d);
});
test('a refund takes the opening Cr that is still free',async()=>{
  const p='PARTY 6';await opening(p,-600);
  const r=(await q("insert into lwb_party_refunds(party,company_id,refund_date,amount,mode,created_by) values($1,$2,current_date,200,'CASH',$3) returning id",[p,C,A]))[0].id;
  await q('select lwb_party_refund_take($1,$2,$3,200)',[r,p,C]);
  assert.equal(await one('select sum(free) from lwb_party_receipt_free_b($1,$2)',[p,C]),400);
  const x=await bill(p,1000);assert.equal(await due(x),600);await same(p);
});
test('a bill paid only by the opening is not marked Delivered by the payment job',async()=>{
  const p='PARTY 7';await opening(p,-500);const x=await bill(p,500,'dispatched');
  await q("insert into dispatch_assignments(order_id,loading_completed_at) values($1,now()-interval '3 days')",[x]);await q('insert into lwb_po_out_delivery values($1)',[x]);
  assert.equal(await due(x),0);assert.equal(await one('select lwb_paid_deliver_sweep()'),0);
});
test('the helper is closed to the app',async()=>{for(const r of ['anon','authenticated'])
  assert.equal((await q("select has_function_privilege($1,'public.lwb_opening_left(uuid)','execute') p",[r]))[0].p,false)});

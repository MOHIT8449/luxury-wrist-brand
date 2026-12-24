import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_cash_sale_dues_setup.sql: every Cash Sale buyer is a separate party (name + mobile) in dues, ledger and payments.
// Tables and most functions = live structure of tests/speed-money-calls; the payment functions come from their own setup files.
// Made-up buyers only (this repo is public).
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const setup=await read('lwb_cash_sale_dues_setup.sql');
const db=new PGlite();
const fn=async(file,name)=>{ // the CREATE FUNCTION block of one function
  const s=await read(file),i=s.lastIndexOf('CREATE OR REPLACE FUNCTION public.'+name+'(');assert.ok(i>=0,file+' '+name);
  const tag=s.slice(i).match(/AS\s+(\$\w*\$)/)[1],a=s.indexOf(tag,i)+tag.length,b=s.indexOf(tag,a);
  return s.slice(i,s.indexOf(';',b)+1);
};
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
await db.exec(await read('tests/speed-money-calls/live-structure.sql'));
for(const [f,ns] of [
  ['lwb_brand_money_setup.sql',['lwb_party_apply_b','lwb_party_only_company','lwb_party_brand_check','lwb_party_receive','lwb_party_receipt_free_b','lwb_party_auto_adjust']],
  ['lwb_party_overpaid_fix_setup.sql',['lwb_party_trim_over','lwb_party_refit','lwb_party_auto_adjust']],
  ['lwb_party_group_billing_setup.sql',['lwb_order_tally_due']],
  ['lwb_party_known_main_fix.sql',['lwb_party_known']],
  ['lwb_sales_head_outstanding_setup.sql',['lwb_outstanding_viewer']],
  ['lwb_cash_sale_party_setup.sql',['lwb_is_cash_sale_party','lwb_set_order_cash_buyer']]])for(const n of ns)await db.exec(await fn(f,n));
await db.exec(await read('lwb_speed_money_calls_setup.sql')); // the versions running on live
// functions this test does not use: small stand-ins that carry the line the file looks for
const stub=(n,body)=>db.exec(`CREATE OR REPLACE FUNCTION public.${n}() RETURNS text LANGUAGE sql AS $s$ ${body} $s$;`);
for(const n of ['lwb_party_bills','lwb_party_receive_kasar','lwb_kasar_list','lwb_party_return_form','lwb_party_return_save','lwb_payment_claim_same','lwb_bank_line_party'])
  await stub(n,'SELECT o.customer_name FROM public.orders o LIMIT 1');
await stub('lwb_payment_claim_save',"SELECT $$IF v_party = '' THEN RAISE EXCEPTION 'Choose the party'; END IF;$$::text");
await stub('lwb_acc_party_refund',"SELECT $$IF coalesce(v_parent,'') = '' THEN RAISE EXCEPTION 'Pick the party'; END IF;$$::text");
await stub('lwb_task_os_sync',"SELECT 'SET owner = public.lwb_appr_head(p.sm, p.party)'::text");
await db.exec(`CREATE OR REPLACE FUNCTION public.lwb_sales_outstanding() RETURNS bigint LANGUAGE sql AS $s$
  SELECT count(*) FROM public.lwb_tally_bill_rows(400) r JOIN public.orders o ON o.id = r.order_id WHERE r.invoice_no IS NOT NULL; $s$;
CREATE TABLE public.lwb_party_returns(id uuid,party text,order_id uuid,amount numeric);
CREATE TABLE public.lwb_party_trim_log(order_id uuid,receipt_id uuid,old_alloc_id uuid,old_amount numeric,new_alloc_id uuid,new_amount numeric);
ALTER TABLE public.lwb_party_allocs ALTER id SET DEFAULT gen_random_uuid(), ALTER created_at SET DEFAULT clock_timestamp();
ALTER TABLE public.lwb_tally_payments ALTER id SET DEFAULT gen_random_uuid(), ALTER created_at SET DEFAULT clock_timestamp();
ALTER TABLE public.lwb_tally_party_map ALTER updated_at SET DEFAULT now();
ALTER TABLE public.orders ALTER id SET DEFAULT gen_random_uuid();
CREATE TRIGGER auto AFTER INSERT OR UPDATE OF amount ON public.lwb_tally_invoices FOR EACH ROW EXECUTE FUNCTION public.lwb_party_auto_adjust();
CREATE FUNCTION public.u(t text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5(t)::uuid $$;
INSERT INTO user_profiles(id,full_name,role,active) VALUES (u('acc'),'ACC','accounts',true),(u('head'),'HEAD','manager',true),(u('adm'),'ADM','admin',true);
INSERT INTO lwb_admin_po_settings(id,maker_roles,viewer_roles) VALUES (true,'{}','{admin}');
INSERT INTO lwb_companies(id,name,active,sort_no) VALUES (u('c1'),'BRAND A',true,1),(u('c2'),'BRAND B',true,2);
INSERT INTO sku_master(id,sku_name,company_id,is_active) VALUES (u('s1'),'COLA',u('c1'),true),(u('s2'),'PAAN',u('c2'),true);
INSERT INTO lwb_customer_master(id,customer_name,is_active,is_cash_sale,party_type) VALUES (u('p0'),'CASH SALE',true,true,'WS'),(u('p1'),'SHOP ONE',true,false,'WS'),(u('p2'),'SHOP TWO',true,false,'WS');`);
const as=u=>db.query("select set_config('request.jwt.claim.sub',md5($1)::uuid::text,false)",[u]);
const one=async(q,p=[])=>(await db.query(q,p)).rows[0];
let day=0;
const po=async(no,party,amt,name,mobile,status='loaded')=>{day++;
  const o=await one(`INSERT INTO orders(order_no,order_date,customer_name,status,created_by,total_amount,cash_buyer_name,cash_buyer_mobile)
    VALUES ($1,now()-interval '20 day'+$2*interval '1 minute',$3,$4,u('head'),$5,$6,$7) RETURNING id`,[no,day,party,status,amt,name,mobile]);
  await db.query(`INSERT INTO order_items(id,order_id,sku_name,ordered_qty,approved_qty,loaded_qty,rate) VALUES (gen_random_uuid(),$1,'COLA',1,1,1,$2)`,[o.id,amt]);return o.id};
const bill=(id,no,amt)=>db.query(`INSERT INTO lwb_tally_invoices(order_id,invoice_no,invoice_date,amount,entered_at,bills) VALUES ($1,$2,current_date-10,$3,clock_timestamp(),'[]')`,[id,no,amt]);
const pay=async(party,amt)=>(await one(`SELECT lwb_party_receive($1,current_date,jsonb_build_array(jsonb_build_object('mode','CASH','amount',$2::numeric)),NULL,NULL,u('c1')) j`,[party,amt])).j;
const bal=async()=>Object.fromEntries((await one('select lwb_party_ledger_bal() j')).j.rows.map(r=>[r.parent,Number(r.bal)]).filter(r=>r[1]));

// before the file: as on live, one buyer's money closes the older bills of others
await as('acc');
const old={};
for(const [no,n,m,amt,inv] of [['LXY-01371','BUYER A','9000000001',11880,'1'],['LXY-01392','BUYER B','9000000002',1100,'2'],['LXY-01453','BUYER C','9000000003',330,'3'],['LXY-01486','BUYER D','9000000004',6800,null],
  ['LXY-00652','BUYER E','9000000005',2260,'4'],['LXY-00710','BUYER E','9000000006',1020,'5']]){old[no]=await po(no,'CASH SALE',amt,n,m);if(inv)await bill(old[no],inv,amt)}
const setRc=(r,p)=>db.query(`WITH a AS (UPDATE lwb_party_allocs SET receipt_id=$2 WHERE receipt_id=$1) UPDATE lwb_tally_payments SET receipt_id=$2 WHERE receipt_id=$1`,[r.receipt_id,p+'-0000-4000-8000-000000000000']);
await setRc(await pay('CASH SALE',11800),'1e6fffca');await setRc(await pay('CASH SALE',3280),'92c12277');await setRc(await pay('CASH SALE',6800),'2b746d86');
// as on live 24/12: buyer A returned goods of 6,600 and got the cash back, taken out of A's and D's receipts
await db.query("UPDATE lwb_tally_payments SET amount=11880 WHERE receipt_id::text like '1e6fffca%'");
await db.query("INSERT INTO lwb_tally_notes(id,order_id,kind,note_no,note_date,amount,created_at) VALUES (u('n'),$1,'CREDIT','R1',current_date,6600,now())",[old['LXY-01371']]);
await db.query("INSERT INTO lwb_party_returns VALUES (u('r'),'CASH SALE',$1,6600)",[old['LXY-01371']]);
await db.exec(`UPDATE lwb_party_allocs a SET cancelled_at=now() FROM orders o WHERE o.id=a.order_id AND o.order_no='LXY-01371';
INSERT INTO lwb_party_allocs(receipt_id,order_id,amount,created_by) SELECT '1e6fffca-0000-4000-8000-000000000000',id,5280,u('acc') FROM orders WHERE order_no='LXY-01371';
INSERT INTO lwb_party_refunds(id,party,company_id,refund_date,amount,mode,created_by,created_at) VALUES ('0904d7cf-0000-4000-8000-000000000000','CASH SALE',u('c1'),current_date,6600,'CASH',u('acc'),now());
INSERT INTO lwb_party_allocs(receipt_id,refund_id,amount,created_by) VALUES ('1e6fffca-0000-4000-8000-000000000000','0904d7cf-0000-4000-8000-000000000000',6520,u('acc')),('2b746d86-0000-4000-8000-000000000000','0904d7cf-0000-4000-8000-000000000000',80,u('acc'));`);
const br=await po('LXY-6','CASH SALE',50,'HARI (SHOP)','9000000011','approved');
const shop=await po('LXY-1','SHOP ONE',5000);await bill(shop,'9',5000);await pay('SHOP ONE',2000);
const before=await bal();
await db.exec(setup);
const src=async()=>(await one("select md5(string_agg(prosrc,'' order by proname)) m from pg_proc where proname like 'lwb%'")).m;
const h=await src(),b1=await bal();await db.exec(setup);

test('before: one CASH SALE balance hides who owes',()=>assert.deepEqual(before,{'CASH SALE':-5370,'SHOP ONE':3000}));
test('after: each buyer has own balance, old receipts are on the right buyer, total is the same',async()=>{
  assert.deepEqual(b1,{'BUYER B (9000000002)':1100,'BUYER C (9000000003)':330,'BUYER D (9000000004)':-6800,'SHOP ONE':3000});
  assert.equal(Object.values(b1).reduce((a,v)=>a+v),Object.values(before).reduce((a,v)=>a+v));
  assert.equal(Number((await one("select sum(x.amount) a from jsonb_to_recordset(lwb_party_billing(400)->'advance_b') x(parent text,amount numeric) where x.parent like 'BUYER D%'")).a),6800); // paid, bill not made: advance
  assert.equal((await one("select party_type t from lwb_customer_master where is_cash_sale")).t,'RT');
});
test('refund and return go to the same buyer, out of own receipt only',async()=>{
  assert.equal((await one("select party p from lwb_party_refunds")).p,'BUYER A (9000000001)');assert.equal((await one("select party p from lwb_party_returns")).p,'BUYER A (9000000001)');
  const a=(await db.query("select left(receipt_id::text,8) r,amount::int a from lwb_party_allocs where refund_id is not null and cancelled_at is null")).rows;assert.deepEqual(a,[{r:'1e6fffca',a:6600}]);
  assert.equal(Number((await one("select lwb_order_tally_due($1) d",[old['LXY-01371']])).d),0);
  assert.equal((await one("select cash_buyer_name n from orders where id=$1",[br])).n,'HARI SHOP');
});
test('safe to run again',async()=>{assert.equal(await src(),h);assert.deepEqual(await bal(),b1)});
test('bill made later is closed by the same buyer\'s advance only',async()=>{
  await bill(old['LXY-01486'],'6',6800);
  const b=await bal();assert.equal(b['BUYER D (9000000004)'],undefined);assert.equal(b['BUYER B (9000000002)'],1100);
});
test('payment: plain CASH SALE refused, buyer accepted, money stays with the buyer',async()=>{
  await assert.rejects(pay('CASH SALE',100),/pick the buyer/);
  await assert.rejects(pay('NOBODY (9000000099)',100),/not in the Party Master/);
  const r=await pay('buyer b (9000000002)',1500);assert.equal(Number(r.split),1100);assert.equal(Number(r.advance),400);
  assert.equal((await bal())['BUYER C (9000000003)'],330);
  await assert.rejects(one(`SELECT lwb_party_receive('BUYER B (9000000002)',current_date,'[{"mode":"CASH","amount":5}]',jsonb_build_array(jsonb_build_object('order_id',$1::text,'amount',5)),NULL,u('c1'))`,[old['LXY-01453']]),/is not under/);
});
test('billing list: buyers as parties, CASH SALE itself not offered, unbilled goods come with the buyer',async()=>{
  await po('LXY-2','CASH SALE',910,'BUYER F','9000000007');
  const j=(await one('select lwb_party_billing(400) j')).j;
  assert.ok(j.parties.includes('BUYER F (9000000007)')&&j.parties.includes('SHOP TWO')&&!j.parties.includes('CASH SALE'));
  const o=j.orders.find(x=>x.order_no==='LXY-2');assert.equal(o.parent,'BUYER F (9000000007)');assert.equal(o.invoice_no,null);assert.equal(Number(o.due),910);
  assert.equal((await one('select lwb_sales_outstanding() n')).n,8);
});
test('buyer put under a real party later: balance moves to it',async()=>{
  await db.query("INSERT INTO lwb_tally_party_map(tally_key,tally_name,customer_name) VALUES ('BUYER C 9000000003','BUYER C (9000000003)','SHOP TWO')");
  const b=await bal();assert.equal(b['SHOP TWO'],330);assert.equal(b['BUYER C (9000000003)'],undefined);
});
test('name and mobile compulsory: checked, needed before loading, fixed after money',async()=>{
  await assert.rejects(po('LXY-3','CASH SALE',10,'X','9000000008'),/buyer name and 10-digit/);
  await assert.rejects(po('LXY-3','CASH SALE',10,'RAMESH','12345'),/buyer name and 10-digit/);
  const id=await po('LXY-4','CASH SALE',10,null,null,'approved');
  await assert.rejects(db.query("update orders set status='loaded' where id=$1",[id]),/before loading/);
  await as('head');await db.query("select lwb_set_order_cash_buyer($1,'ramesh  (new)','+91 90000 00009')",[id]);
  const o=await one("update orders set status='loaded' where id=$1 returning cash_buyer_name n,cash_buyer_mobile m",[id]);assert.deepEqual(o,{n:'RAMESH NEW',m:'9000000009'});
  await assert.rejects(db.query("select lwb_set_order_cash_buyer($1,'OTHER','9000000010')",[old['LXY-01371']]),/already received/);
  await po('LXY-5','SHOP TWO',10,null,null); // other parties: nothing changes
  assert.equal((await one("select lwb_cash_buyer_head('RAMESH NEW (9000000009)')=u('head') ok")).ok,true);
});

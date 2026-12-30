import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_receipt_brand_change_setup.sql (Mohit, 29 Dec 2026) on a tiny copy of the tables (no live database).
// The real ledger edit, accounts dashboard, cash box handover and past-day edit SQL run first, as on the live database.
// The real Payment Collection and Accounts Dashboard SQL run first, as on the live database.
const ids={admin:'00000000-0000-4000-8000-000000000001',accounts:'00000000-0000-4000-8000-000000000002',manager:'00000000-0000-4000-8000-000000000003',driver:'00000000-0000-4000-8000-000000000005'};
const db=new PGlite();
const sql=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid primary key);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false,created_at timestamptz default now());
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,status text default 'loaded',order_date date default current_date);
CREATE TABLE public.order_items(order_id uuid,loaded_qty numeric,rate numeric,sku_name text);
CREATE TABLE public.lwb_companies(id uuid primary key,name text,color text default '#123456',active boolean default true,sort_no int default 0);
CREATE TABLE public.sku_master(sku_name text,company_id uuid);
CREATE TABLE public.dispatch_assignments(order_id uuid,loading_completed_at timestamptz);
CREATE TABLE public.lwb_tally_invoices(order_id uuid primary key references orders(id),invoice_no text not null,invoice_date date not null,note text,amount numeric(14,2),bills jsonb not null default '[]',entered_by uuid,entered_at timestamptz default now());
CREATE TABLE public.lwb_tally_notes(id uuid default gen_random_uuid() primary key,order_id uuid,kind text,note_no text,note_date date,amount numeric(14,2),reason text,created_at timestamptz default now(),cancelled_at timestamptz);
CREATE TABLE public.lwb_delivery_reports(id uuid default gen_random_uuid() primary key,order_id uuid,driver_user_id uuid,cash_reported numeric(14,2) default 0,delivery_status text,payment_mode text,payment_reference text,cash_amount numeric(14,2),online_amount numeric(14,2),online_mode text,online_reference text,bank_ref text,payment_status text,payment_reviewed_by uuid,payment_reviewed_at timestamptz,reported_at timestamptz default now());
CREATE TABLE public.lwb_driver_delivery_returns(order_id uuid,status text,total_return_amount numeric,reviewed_at timestamptz,created_at timestamptz default now());
CREATE TABLE public.sales_returns(order_id uuid,return_no text,return_date date,total_amount numeric,approval_status text);
CREATE TABLE public.lwb_internal_bills(id uuid default gen_random_uuid() primary key,order_id uuid,internal_bill_no text,bill_date date,order_no text,customer_name text,goods_amount numeric,created_at timestamptz default now());
CREATE TABLE public.tax_invoices(id uuid primary key,order_id uuid,invoice_no text,invoice_date date,grand_total numeric);
CREATE TABLE public.lwb_payment_collections(id uuid default gen_random_uuid() primary key,invoice_id uuid,internal_bill_id uuid,collection_date date,amount numeric(14,2),payment_mode text,reference_no text,remarks text,status text,submitted_by uuid,submitted_at timestamptz default now(),reviewed_at timestamptz);
CREATE TABLE public.lwb_party_opening_balances(id uuid default gen_random_uuid() primary key,customer_name text,as_of_date date,amount numeric(14,2),remarks text,updated_by uuid,updated_at timestamptz default now());
CREATE UNIQUE INDEX lwb_party_opening_balances_party_uidx ON public.lwb_party_opening_balances(upper(btrim(customer_name)));
CREATE FUNCTION public.lwb_set_party_opening_balance(text,numeric,date,text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE TABLE public.lwb_customer_master(customer_name text);
CREATE TABLE public.lwb_tally_party_map(tally_key text primary key,tally_name text not null,customer_name text,updated_at timestamptz default now(),updated_by uuid);
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(bucket_id text,name text);
CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS $$ SELECT (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
CREATE FUNCTION public.lwb_tally_staff() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role IN ('accounts','admin')) $$;
CREATE FUNCTION public.lwb_tally_check_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT public.lwb_tally_staff() $$;
CREATE FUNCTION public.lwb_ledger_viewer() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role IN ('accounts','admin','manager')) $$;
CREATE FUNCTION public.lwb_order_bill_numbers(p_order_id uuid) RETURNS TABLE(gross numeric, approved_return numeric, pending_return numeric, net numeric) LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(i.loaded_qty*i.rate),0), 0::numeric, 0::numeric, coalesce(sum(i.loaded_qty*i.rate),0) FROM public.order_items i WHERE i.order_id=p_order_id $$;
CREATE FUNCTION public.lwb_order_posted_collections(p uuid) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 0::numeric $$;
CREATE FUNCTION public.lwb_order_driver_received(p uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(d.cash_reported),0) FROM public.lwb_delivery_reports d WHERE d.order_id=p AND d.payment_status='VERIFIED' $$;
CREATE FUNCTION public.lwb_save_tally_invoice(p_order uuid,p_no text,p_date date,p_note text) RETURNS text LANGUAGE sql AS $$
  INSERT INTO public.lwb_tally_invoices(order_id,invoice_no,invoice_date,note,entered_by) VALUES (p_order,p_no,p_date,p_note,auth.uid())
  ON CONFLICT (order_id) DO UPDATE SET invoice_no=excluded.invoice_no, invoice_date=excluded.invoice_date RETURNING 'SAVED' $$;
CREATE FUNCTION public.lwb_order_return_credit(p uuid) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 0::numeric $$;
`);
// the real Tally party link function
const tc=await sql('lwb_cashbook_tally_check_setup.sql');
await db.exec(tc.slice(tc.indexOf('CREATE OR REPLACE FUNCTION public.lwb_tally_set_party_map'),tc.indexOf('REVOKE ALL ON FUNCTION public.lwb_tally_check_user()')));
for(const [role,id] of Object.entries(ids)){await db.query('insert into auth.users values($1)',[id]);await db.query('insert into user_profiles values($1,$2,true,$3)',[id,role,role+' user'])}
await db.exec(await sql('lwb_party_payment_collection_setup.sql'));
await db.exec(await sql('lwb_accounts_dashboard_setup.sql'));
await db.exec(await sql('lwb_party_group_billing_setup.sql'));
await db.exec(await sql('lwb_party_auto_adjust_setup.sql'));
const R='00000000-0000-4000-9000-00000000000a',C='00000000-0000-4000-9000-00000000000b';
await db.exec(`INSERT INTO lwb_companies(id,name,sort_no) VALUES ('${R}','RAJNIGANDHA',1),('${C}','COCA-COLA',2);
INSERT INTO sku_master VALUES ('RAJNI 4G','${R}'),('COKE 600','${C}');`);
await db.exec('GRANT USAGE ON SCHEMA public,auth TO authenticated');

const today=(await db.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
const dayAdd=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
async function as(role){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[role]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const data=async()=>(await call('select public.lwb_party_billing(400) j'))[0].j;
const receive=(party,lines,co,allocs=null,date=today)=>call('select public.lwb_party_receive($1,$2,$3::jsonb,$4::jsonb,null,$5) j',[party,date,JSON.stringify(lines),allocs==null?null:JSON.stringify(allocs),co]).then(r=>r[0].j);
const due=async id=>Number((await data()).orders.find(o=>o.order_id===id).due);


await db.exec(await sql('lwb_brand_money_setup.sql'));
await db.exec(`CREATE TABLE public.lwb_party_returns(id uuid primary key default gen_random_uuid(),return_no text,party text,order_id uuid,company_id uuid,return_date date,amount numeric(14,2),note text,note_id uuid,created_by uuid,created_at timestamptz default now(),cancelled_by uuid,cancelled_at timestamptz);
ALTER TABLE public.lwb_tally_notes ADD COLUMN IF NOT EXISTS cancelled_by uuid;`);
await db.exec(await sql('lwb_receipt_date_change_setup.sql'));
await db.exec(await sql('lwb_ledger_admin_edit_setup.sql'));
await db.exec(await sql('lwb_ledger_admin_edit_setup.sql'));  // safe to run again
await db.exec(await sql('lwb_ledger_accounts_edit_setup.sql'));
const P='TEST TRADERS (SURAT)';
await db.query("insert into lwb_customer_master values($1)",[P]);
async function po(no,amt,sku='COKE 600',who=P){
 const id=(await db.query('insert into orders(order_no,customer_name,order_date) values($1,$2,$3) returning id',[no,who,today])).rows[0].id;
 await db.query('insert into order_items values($1,1,$2,$3)',[id,amt,sku]);
 await db.query('insert into lwb_tally_invoices(order_id,invoice_no,invoice_date,amount,bills,entered_by) values($1,$2,$3,$4,$5,$6)',[id,'T-'+no,today,amt,JSON.stringify([{firm:P,no:'T-'+no,amount:amt}]),ids.accounts]);
 return id;
}
const lines=async rid=>(await db.query('select id,mode,amount::float8 a,ref_no,pay_date::text d,remark from lwb_tally_payments where receipt_id=$1 and cancelled_at is null order by amount desc,id',[rid])).rows;
const allocs=async rid=>(await db.query('select order_id,amount::float8 a from lwb_party_allocs where receipt_id=$1 and cancelled_at is null',[rid])).rows;
// cash box handover chain, as on live
await db.exec(`
ALTER TABLE public.user_profiles ADD CONSTRAINT user_profiles_role_check CHECK (lower(btrim(role)) IN ('admin','accounts','manager','sales','warehouse','transport','driver'));
CREATE FUNCTION public.lwb_admin_set_user_role(p_user_id uuid,p_role text,p_full_name text,p_active boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_role text := lower(btrim(coalesce(p_role,'')));
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active IS TRUE AND lower(btrim(p.role))='admin') THEN RAISE EXCEPTION 'Active ERP Admin required'; END IF;
  IF v_role NOT IN ('admin','accounts','manager','sales','warehouse','transport','driver') THEN
    RAISE EXCEPTION 'Invalid ERP Role: %', v_role; END IF;
  INSERT INTO public.user_profiles(id,full_name,role,active) VALUES(p_user_id,coalesce(p_full_name,'x'),v_role,p_active)
  ON CONFLICT(id) DO UPDATE SET full_name=excluded.full_name,role=excluded.role,active=excluded.active;
END $fn$;
CREATE FUNCTION public.lwb_hired_reader() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true AND lower(btrim(p.role)) IN ('accounts','admin','manager'));
$fn$;
CREATE TABLE IF NOT EXISTS public.lwb_goods_inward(id uuid default gen_random_uuid() primary key,invoice_no text,invoice_date date,received_date date);
CREATE TABLE IF NOT EXISTS public.lwb_goods_inward_items(inward_id uuid,taxable_amount numeric,total_amount numeric);
ALTER TABLE public.sku_master ADD COLUMN IF NOT EXISTS gst_rate numeric; ALTER TABLE public.sku_master ADD COLUMN IF NOT EXISTS cess_rate numeric;
`);
for(const f of ['lwb_cashier_role_setup.sql','lwb_gst_register_setup.sql','lwb_acc_shift_handover_setup.sql','lwb_acc_cash_split_handover_setup.sql',
  'lwb_acc_cash_diff_damaged_setup.sql'])await db.exec(await sql(f));
await db.exec('GRANT USAGE ON SCHEMA public,auth TO authenticated');
ids.vishal='00000000-0000-4000-8000-000000000020';
await db.query('insert into auth.users values($1)',[ids.vishal]);await db.query("insert into user_profiles values($1,'manager',true,'Vishal')",[ids.vishal]);
await as('admin');await call('select public.lwb_acc_cash_people_set($1)',[[ids.accounts,ids.vishal,ids.admin]]);
const one=async(q,a)=>Object.values((await call(q,a))[0])[0];
const book=async()=>Number((await one('select public.lwb_acc_dashboard($1,$2)',[today,today])).closing);
const r2=v=>Math.round(v*100)/100;
const give=async(counted,note)=>one('select public.lwb_acc_shift_give3($1::jsonb,$2::jsonb,$3,$4::jsonb)',
  [JSON.stringify([{to:ids.vishal,amount:counted}]),JSON.stringify({coins:counted}),note,'[]']);

// newer live parts this file needs: Viha (not live here), Cash Sale buyer, claims, the money lock trigger rule
await db.exec(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS cash_buyer_name text, ADD COLUMN IF NOT EXISTS cash_buyer_mobile text, ADD COLUMN IF NOT EXISTS billed_by text;
CREATE FUNCTION lwb_order_party(p_customer text,p_buyer text,p_mobile text,p_billed text) RETURNS text LANGUAGE sql AS $$ SELECT p_customer $$;
CREATE FUNCTION lwb_viha_live() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$; CREATE FUNCTION lwb_viha_is(text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE TABLE lwb_viha_margin(id bigserial,kind text,receipt_id uuid,order_id uuid,amount numeric);
CREATE TABLE IF NOT EXISTS lwb_payment_claims(id uuid default gen_random_uuid(),receipt_id uuid,company_id uuid);
ALTER TABLE lwb_party_allocs ADD COLUMN IF NOT EXISTS refund_id uuid; ALTER TABLE lwb_party_allocs ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE lwb_payment_claims ADD COLUMN IF NOT EXISTS party text;
CREATE TABLE IF NOT EXISTS lwb_dup_notes(id bigserial,party text,company_id uuid,receipt_id uuid,collect_receipt_id uuid,status text default 'PENDING');
CREATE TABLE lwb_bank_stmt_lines(id bigserial,narration text,credit numeric,status text,link_src text,link_id uuid,how text,receipt_id uuid,party text);
CREATE TABLE lwb_bank_payer_map(pkey text,party text,company_id uuid,n int default 1,last_at timestamptz,primary key(pkey,party));
CREATE FUNCTION lwb_bank_payer(t text) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('key',upper(t)) $$;
ALTER TABLE lwb_tally_payments ADD COLUMN IF NOT EXISTS for_party text;
CREATE FUNCTION lwb_is_cash_sale_party(t text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT upper(btrim(t))='CASH SALE' $$;
CREATE TABLE bank_ok(id uuid); CREATE FUNCTION lwb_money_bank_confirmed(text,p uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.bank_ok b WHERE b.id=p) $$;`);
for(const f of ['lwb_receipt_past_edit_setup.sql','lwb_receipt_brand_change_setup.sql','lwb_receipt_party_change_setup.sql','lwb_receipt_brand_change_setup.sql','lwb_receipt_party_change_setup.sql'])await db.exec(await sql(f)); // twice = safe to run again

const N=async rid=>Object.fromEntries((await db.query('select o.order_no n,sum(a.amount)::float8 a from lwb_party_allocs a join orders o on o.id=a.order_id where a.receipt_id=$1 and a.cancelled_at is null group by 1 order by 1',[rid])).rows.map(x=>[x.n,x.a]));
const brand=async rid=>(await db.query('select distinct company_id c from lwb_tally_payments where receipt_id=$1 and cancelled_at is null',[rid])).rows.map(x=>x.c);
const js=async rid=>JSON.stringify((await lines(rid)).map(l=>({id:l.id,mode:l.mode,amount:l.a,ref:l.ref_no})));
const save=async(rid,co,reason=null,L=null,fn='lwb_receipt_edit_brand')=>one(`select public.${fn}($1,$2,$3::jsonb,null,$4,$5)`,[rid,(await lines(rid))[0].d,L||await js(rid),reason,co]);
const check=(rid,co,t=null)=>one('select public.lwb_receipt_brand_check($1,$2,$3)',[rid,co,t]);
const log=async(rid,a)=>(await db.query('select * from lwb_ledger_edit_log where ref_id=$1 and action=$2 order by id',[rid,a])).rows;
const old=rid=>db.query("update lwb_tally_payments set created_at=now()-interval '3 days' where receipt_id=$1",[rid]);
const balance=async()=>{const r=(await db.query('select company_id c,sum(debit-credit)::float8 b from (select p.company_id,0 debit,p.amount credit from lwb_tally_payments p where cancelled_at is null union all select lwb_order_company(order_id),amount,0 from lwb_tally_invoices) x group by 1')).rows;return {C:r.find(x=>x.c===C)?.b||0,R:r.find(x=>x.c===R)?.b||0}};

let c1,c2,r1,rid;
test('the case of 22/12: money leaves both Coca-Cola bills, pays the oldest due Rajnigandha bill; party total same',async()=>{
 await as('accounts');c1=await po('LXY-01351',20);c2=await po('LXY-01452',97175);r1=await po('LXY-01559',10800,'RAJNI 4G');
 rid=(await receive(P,[{mode:'CASH',amount:10800}],C)).receipt_id;
 await db.query('insert into lwb_payment_claims(receipt_id,company_id) values($1,$2)',[rid,C]);
 assert.deepEqual(await N(rid),{'LXY-01351':20,'LXY-01452':10780});
 const b0=await balance(),k=await book(),K=await check(rid,R);
 assert.deepEqual(K.released.map(x=>[x.order_no,x.amount]),[['LXY-01351',20],['LXY-01452',10780]]);
 assert.deepEqual(K.sets.map(x=>[x.order_no,x.amount]),[['LXY-01559',10800]]);assert.equal(Number(K.advance),0);assert.equal(K.needs_admin,false);
 assert.deepEqual(await N(rid),{'LXY-01351':20,'LXY-01452':10780},'the check writes nothing');
 await save(rid,R,'wrong brand');
 assert.deepEqual(await N(rid),{'LXY-01559':10800});assert.deepEqual(await brand(rid),[R]);
 assert.equal(await due(c2),97175);assert.equal(await due(r1),0);
 const b1=await balance();assert.equal(b1.C,b0.C+10800);assert.equal(b1.R,b0.R-10800);
 assert.equal(await book(),k,'cash book does not move');
 assert.equal((await db.query('select company_id c from lwb_payment_claims')).rows[0].c,R);
 const g=await log(rid,'BRAND');assert.equal(g.length,1);assert.equal(g[0].before.brand,'COCA-COLA');assert.equal(g[0].after.brand,'RAJNIGANDHA');
 assert.equal(g[0].changed_by,ids.accounts);assert.equal(g[0].reason,'wrong brand');assert.equal(g[0].before.allocs.length,2);
 assert.equal((await log(rid,'EDIT')).length,0,'only the brand changed: no amount edit in the history');
 await save(rid,R);assert.equal((await log(rid,'BRAND')).length,1,'same brand again = nothing');
});

test('amount and brand together; what is more than the due bills stays as advance; and back again',async()=>{
 const L=JSON.parse(await js(rid));L[0].amount=5000;
 assert.deepEqual((await check(rid,C,5000)).sets.map(x=>[x.order_no,x.amount]),[['LXY-01351',20],['LXY-01452',4980]]);
 await save(rid,C,null,JSON.stringify(L));
 assert.deepEqual(await N(rid),{'LXY-01351':20,'LXY-01452':4980});assert.equal((await log(rid,'EDIT')).length,1);
 L[0].amount=12000;assert.equal(Number((await check(rid,R,12000)).advance),1200);
 await save(rid,R,null,JSON.stringify(L));assert.deepEqual(await N(rid),{'LXY-01559':10800});
});

test('entered on an old day: Accounts ask, Admin decides; Admin may change directly; bell to Accounts',async()=>{
 await old(rid);assert.match((await check(rid,C)).why,/Entered on an old day/);
 await assert.rejects(save(rid,C),/Needs Admin OK/);
 await assert.rejects(save(rid,C,null,null,'lwb_receipt_brand_ask'),/reason/);
 await save(rid,C,'really Coca-Cola',null,'lwb_receipt_brand_ask');
 await assert.rejects(save(rid,C,'again',null,'lwb_receipt_brand_ask'),/already waiting/);
 assert.deepEqual(await brand(rid),[R],'nothing moves before the OK');
 await as('admin');let a=(await one("select public.lwb_receipt_edit_asks('WAITING',60)"))[0];
 assert.equal(a.brand_old,'RAJNIGANDHA');assert.equal(a.brand_new,'COCA-COLA');
 await call('select public.lwb_receipt_edit_decide($1,true,null)',[a.id]);
 assert.deepEqual(await brand(rid),[C]);assert.match((await log(rid,'BRAND')).at(-1).reason,/asked by/);
 assert.ok((await db.query("select 1 from erp_notifications where user_id=$1 and notification_type='RECEIPT_EDIT_DONE' and message like '%RAJNIGANDHA -> COCA-COLA%'",[ids.accounts])).rows.length);
 // Admin directly; an ask whose brand was changed meanwhile is refused
 await as('accounts');await save(rid,R,'no, Rajnigandha',null,'lwb_receipt_brand_ask');
 await as('admin');await save(rid,R);a=(await one("select public.lwb_receipt_edit_asks('WAITING',60)"))[0];
 await assert.rejects(call('select public.lwb_receipt_edit_decide($1,true,null)',[a.id]),/changed after the ask/);
 await call("select public.lwb_receipt_edit_decide($1,false,'done already')",[a.id]);
});

test('bank match stays; confirmed in the bank needs Admin; old cash ask without brand still works',async()=>{
 await as('accounts');const b=(await receive(P,[{mode:'UPI',amount:100,ref:'U9'}],C)).receipt_id,l=(await lines(b))[0].id;
 await db.query('insert into bank_ok values($1)',[l]);await assert.rejects(save(b,R),/Confirmed in the bank/);
 await as('admin');await save(b,R);assert.equal((await lines(b))[0].id,l,'same line id, so the bank match holds');
 await as('accounts');const L=JSON.parse(await js(rid));L[0].amount=11000;
 await call('select public.lwb_receipt_edit_ask($1,$2,$3::jsonb,null,$4)',[rid,today,JSON.stringify(L),'counted wrong']);
 await as('admin');const a=(await one("select public.lwb_receipt_edit_asks('WAITING',60)"))[0];assert.equal(a.brand_new,null);
 await call('select public.lwb_receipt_edit_decide($1,true,null)',[a.id]);assert.equal((await lines(rid))[0].a,11000);assert.deepEqual(await brand(rid),[R]);
});

test('refused: refunded money, a bad brand, a cancelled payment, other roles, not signed in, helpers',async()=>{
 await as('accounts');const f=(await receive(P,[{mode:'CASH',amount:50}],R)).receipt_id;
 await db.query('update lwb_party_allocs set cancelled_at=now() where receipt_id=$1',[f]);
 await db.query('insert into lwb_party_allocs(receipt_id,refund_id,amount,created_by) values($1,gen_random_uuid(),50,$2)',[f,ids.accounts]);
 await assert.rejects(save(f,C),/given back to the party/);
 await assert.rejects(check(f,ids.admin),/Choose the brand/);
 await db.query('update lwb_tally_payments set cancelled_at=now() where receipt_id=$1',[f]);await assert.rejects(check(f,C),/not found or cancelled/);
 for(const r of ['manager','driver',''])
  {await as(r);await assert.rejects(check(rid,C),/Only Admin/);await assert.rejects(save(rid,C),/Only Admin/);await assert.rejects(save(rid,C,'please',null,'lwb_receipt_brand_ask'),/Only Admin/)}
 await as('admin');await assert.rejects(call('select public.lwb_receipt_move_core($1,$2,null,null,null,null)',[rid,C]),/permission denied/);
 await db.exec('SET ROLE anon');await assert.rejects(db.query('select public.lwb_receipt_brand_check($1,$2)',[rid,C]),/permission denied/);await db.exec('RESET ROLE');
});

// ---- party change (lwb_receipt_party_change_setup.sql)
const Q='AMBER STORES (SURAT)';
const mv=async(rid,party,co=R,reason=null,fn='lwb_receipt_edit_move')=>one(`select public.${fn}($1,$2,$3::jsonb,null,$4,$5,$6)`,[rid,(await lines(rid))[0].d,await js(rid),reason,co,party]);
const plan=(rid,party,co=R)=>one('select public.lwb_receipt_move_check($1,$2,null,$3)',[rid,co,party]);
const partyOf=async rid=>(await db.query('select distinct party p from lwb_tally_payments where receipt_id=$1 and cancelled_at is null',[rid])).rows.map(x=>x.p);
const poFor=(party,no,amt)=>po(no,amt,'RAJNI 4G',party);
let w,q1;
test('wrong party: money leaves its bills, pays the right party, rest advance; claim, note, bank payer follow; cash book same',async()=>{
 await as('accounts');await db.query('insert into lwb_customer_master values($1)',[Q]);
 q1=await poFor(Q,'LXY-02001',500);const p1=await po('LXY-02002',8,'RAJNI 4G');
 w=(await receive(P,[{mode:'UPI',amount:600,ref:'U1'}],R)).receipt_id;const l=(await lines(w))[0].id;
 await db.query('insert into lwb_payment_claims(receipt_id,company_id,party) values($1,$2,$3)',[w,R,P]);
 await db.query('insert into lwb_dup_notes(receipt_id,company_id,party) values($1,$2,$3)',[w,R,P]);
 await db.query("insert into lwb_bank_stmt_lines(narration,credit,status,link_src,link_id) values('payer one',600,'MATCHED','PAYMENT',$1)",[l]);
 await db.query("insert into lwb_bank_payer_map values('PAYER ONE',$1,$2,1,now())",[P,R]);
 const before=await N(w),k=await book(),K=await plan(w,Q);
 assert.equal(K.moved,true);assert.equal(K.to_party,Q);assert.deepEqual(K.sets.map(x=>[x.order_no,x.amount]),[['LXY-02001',500]]);assert.equal(Number(K.advance),100);
 assert.deepEqual(Object.fromEntries(K.released.map(x=>[x.order_no,x.amount])),before);assert.deepEqual(await N(w),before,'the check writes nothing');
 await mv(w,Q,R,'wrong party');
 assert.deepEqual(await partyOf(w),[Q]);assert.deepEqual(await N(w),{'LXY-02001':500});assert.equal(await due(q1),0);assert.equal(await book(),k);
 assert.equal((await lines(w))[0].id,l);
 for(const t of ['lwb_payment_claims','lwb_dup_notes'])assert.equal((await db.query(`select party p from ${t} where receipt_id=$1`,[w])).rows[0].p,Q);
 assert.deepEqual((await db.query('select party p,n from lwb_bank_payer_map')).rows,[{p:Q,n:1}]);
 const g=await log(w,'PARTY');assert.equal(g.length,1);assert.equal(g[0].before.party,P);assert.equal(g[0].after.party,Q);assert.equal(g[0].reason,'wrong party');
 assert.equal((await log(w,'EDIT')).length,0);
 await mv(w,Q);assert.equal((await log(w,'PARTY')).length,1,'same party again = nothing');
});
test('party and brand together, and back',async()=>{
 await mv(w,P,C);assert.deepEqual(await partyOf(w),[P]);assert.deepEqual(await brand(w),[C]);assert.equal(await due(q1),500);
 await mv(w,Q,R);assert.equal(await due(q1),0);
});
test('old day: Accounts ask, Admin approves; a payment moved after the ask is refused',async()=>{
 await old(w);await as('accounts');await assert.rejects(mv(w,P),/Needs Admin OK/);
 await mv(w,P,R,'other party',"lwb_receipt_move_ask");assert.deepEqual(await partyOf(w),[Q]);
 await as('admin');let a=(await one("select public.lwb_receipt_edit_asks('WAITING',60)"))[0];assert.equal(a.party_new,P);
 await call('select public.lwb_receipt_edit_decide($1,true,null)',[a.id]);assert.deepEqual(await partyOf(w),[P]);
 assert.ok((await db.query("select 1 from erp_notifications where user_id=$1 and message like '%AMBER STORES (SURAT) -> TEST TRADERS (SURAT)%'",[ids.accounts])).rows.length);
 await as('accounts');await mv(w,Q,R,'back',"lwb_receipt_move_ask");await as('admin');await mv(w,Q);
 a=(await one("select public.lwb_receipt_edit_asks('WAITING',60)"))[0];await assert.rejects(call('select public.lwb_receipt_edit_decide($1,true,null)',[a.id]),/changed after the ask/);
});
test('refused: unknown party, CASH SALE, a payment that replaced a note, other roles, anon',async()=>{
 await as('admin');await assert.rejects(plan(w,'NOBODY AT ALL'),/not in the Party Master/);await assert.rejects(plan(w,'CASH SALE'),/pick the buyer|not in the Party Master/);
 await db.query("insert into lwb_dup_notes(party,collect_receipt_id,status) values($1,$2,'COLLECTED')",[Q,w]);await assert.rejects(mv(w,P),/replaced a duplicate/);
 for(const r of ['manager','driver','']){await as(r);await assert.rejects(plan(w,P),/Only Admin/);await assert.rejects(mv(w,P),/Only Admin/);await assert.rejects(mv(w,P,R,'x y z','lwb_receipt_move_ask'),/Only Admin/)}
 await db.exec('SET ROLE anon');await assert.rejects(db.query('select public.lwb_receipt_move_check($1,$2,null,$3)',[w,R,P]),/permission denied/);await db.exec('RESET ROLE');
});

test('the one entry of 26/12: moved once by its own file, a second run changes nothing',async()=>{
 await as('accounts');await poFor(Q,'LXY-01558',53880);const x=(await receive(P,[{mode:'CASH',amount:53880}],R)).receipt_id;await old(x);await as('');
 const f=(await sql('lwb_receipt_party_move_29dec.sql')).replace('3dedf03f-3666-446e-bb34-dbc5f073e6b6',x);
 await db.exec(f);assert.deepEqual(await partyOf(x),[Q]);assert.ok((await N(x))['LXY-01558']>0);
 await as('admin');await mv(x,P);await as('');await db.exec(f);assert.deepEqual(await partyOf(x),[P],'a later change by hand is kept');
});

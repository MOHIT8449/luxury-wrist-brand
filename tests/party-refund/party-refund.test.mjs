import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_brand_money_setup.sql (after the party payment SQL) on a tiny copy of the tables it reads (no live database).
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
await db.exec('GRANT USAGE ON SCHEMA public,auth TO authenticated');
await db.exec(await sql('lwb_brand_money_setup.sql'));
await db.exec(await sql('lwb_party_ledger_brand_fix.sql'));
// Cash Out entry (the real one also writes the company payment; not needed here)
await db.exec(`CREATE OR REPLACE FUNCTION public.lwb_acc_add_entry5(p jsonb) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  INSERT INTO public.lwb_acc_entries(entry_date,kind,category_id,mode,bank_id,amount,party,ref_no,remark,created_by)
  VALUES ((p->>'date')::date,p->>'kind',(p->>'category_id')::bigint,p->>'mode',null,(p->>'amount')::numeric,p->>'party',nullif(p->>'ref',''),nullif(p->>'remark',''),auth.uid()) RETURNING id $$;`);
await db.exec(await sql('lwb_party_refund_setup.sql'));
await db.exec(await sql('lwb_party_refund_setup.sql')); // safe to run again

const today=(await db.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
async function as(role){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[role]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const data=async()=>(await call('select public.lwb_party_billing(400) j'))[0].j;
const receive=(party,lines,co)=>call('select public.lwb_party_receive($1,$2,$3::jsonb,null,null,$4) j',[party,today,JSON.stringify(lines),co]).then(r=>r[0].j);
const cat=async()=>(await db.query("select id from lwb_acc_categories where kind='OUT' and lower(name)='party refund'")).rows[0].id;
const refund=async(party,amt,co,mode='CASH')=>(await call('select public.lwb_acc_party_refund($1::jsonb) id',[JSON.stringify({date:today,kind:'OUT',category_id:await cat(),mode,amount:amt,party,refund_company_id:co||'',remark:'extra paid'})]))[0].id;
const adv=async(p,c)=>Number(((await data()).advance_b.find(a=>a.parent===p&&a.company_id===c)||{}).amount||0);
const ledger=async p=>(await call('select * from public.lwb_party_ledger_b() where customer_name=$1',[p]));
const bal=async(p,c)=>(await ledger(p)).filter(x=>x.company_id===c).reduce((a,x)=>a+Number(x.debit)-Number(x.credit),0);
const P='SHIV TOBECO';
let id1,o1;

test('refund = Cash Out entry + Debit in the party ledger + advance goes down',async()=>{
 await db.query("insert into lwb_customer_master values($1)",[P]);
 o1=(await db.query("insert into orders(order_no,customer_name) values('R-1',$1) returning id",[P])).rows[0].id;
 await db.query("insert into order_items values($1,1,10000,'RAJNI 4G')",[o1]);
 await db.query("insert into lwb_tally_invoices(order_id,invoice_no,invoice_date,amount,entered_by) values($1,'T-1',$2,10000,$3)",[o1,today,ids.accounts]);
 await as('accounts');
 await receive(P,[{mode:'BANK',amount:15000,ref:'U1'}],R);       // 5,000 extra
 assert.equal(await adv(P,R),5000);
 assert.equal(await bal(P,R),-5000);
 // more than the advance: Accounts blocked
 await assert.rejects(refund(P,6000,R),/Only Rs 5000.00 of RAJNIGANDHA money/);
 id1=await refund(P,3000,R,'BANK');
 const e=(await db.query('select kind,amount,party,mode from lwb_acc_entries where id=$1',[id1])).rows[0];
 assert.deepEqual([e.kind,Number(e.amount),e.party,e.mode],['OUT',3000,P,'BANK']);
 const row=(await ledger(P)).find(x=>x.entry_kind==='PARTY_REFUND');
 assert.equal(Number(row.debit),3000);assert.equal(Number(row.credit),0);assert.equal(row.company_id,R);
 assert.match(row.note,/Refund to party · extra paid/);
 assert.equal(await bal(P,R),-2000);
 assert.equal(await adv(P,R),2000);
 assert.equal(Number((await data()).orders.find(o=>o.order_id===o1).due),0); // bill still paid
});

test('a new bill can not take the refunded money',async()=>{
 const o2=(await db.query("insert into orders(order_no,customer_name) values('R-2',$1) returning id",[P])).rows[0].id;
 await db.query("insert into order_items values($1,1,4000,'RAJNI 4G')",[o2]);
 await call("insert into lwb_tally_invoices(order_id,invoice_no,invoice_date,amount,entered_by) values($1,'T-2',$2,4000,$3)",[o2,today,ids.accounts]).catch(()=>
   db.query("insert into lwb_tally_invoices(order_id,invoice_no,invoice_date,amount,entered_by) values($1,'T-2',$2,4000,$3)",[o2,today,ids.accounts]));
 await call('select public.lwb_party_adjust($1,null,$2)',[P,R]).catch(()=>{});
 assert.equal(Number((await data()).orders.find(o=>o.order_id===o2).due),2000); // only the 2,000 left is set
 assert.equal(await adv(P,R),0);
 assert.equal(await bal(P,R),2000);
});

test('cancel the Cash Out entry = refund cancelled, money back',async()=>{
 await db.query("update lwb_acc_entries set cancelled_at=now(),cancelled_by=$2 where id=$1",[id1,ids.accounts]);
 assert.equal((await ledger(P)).filter(x=>x.entry_kind==='PARTY_REFUND').length,0);
 assert.equal(await bal(P,R),-1000);
 const d=await data();
 assert.equal(Number(d.orders.find(o=>o.order_no==='R-2').due),0); // the money back paid the new bill
 assert.equal(await adv(P,R),1000);
});

test('Admin may give back more than the advance; amount change follows',async()=>{
 await as('admin');
 const id=await refund(P,1500,R);
 assert.equal(await bal(P,R),500);         // party now owes 500
 assert.equal(await adv(P,R),0);
 await db.query('update lwb_acc_entries set amount=800 where id=$1',[id]);
 assert.equal(await bal(P,R),-200);
 assert.equal(await adv(P,R),200);
 await as('driver');
 await assert.rejects(refund(P,100,R),/Only active Accounts/);
});

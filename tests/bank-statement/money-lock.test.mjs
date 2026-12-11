import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_money_lock_setup.sql: bank-confirmed payments and old cash book entries are locked (except Admin).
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
CREATE TABLE public.order_items(order_id uuid,loaded_qty numeric,rate numeric);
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
CREATE TABLE public.lwb_customer_master(customer_name text);
CREATE TABLE public.lwb_tally_party_map(tally_key text primary key,tally_name text not null,customer_name text,updated_at timestamptz default now(),updated_by uuid);
CREATE TABLE public.lwb_companies(id uuid default gen_random_uuid() primary key,name text not null,active boolean default true);
CREATE TABLE public.lwb_company_payments(id uuid default gen_random_uuid() primary key,company_id uuid not null references lwb_companies(id),pay_date date not null,amount numeric(14,2) not null,mode text not null default 'BANK' check (mode in ('BANK','UPI','CHEQUE','CASH','CREDIT_NOTE')),ref_no text,note text,created_by uuid,created_at timestamptz default now(),cancelled_at timestamptz,cancelled_by uuid,acc_entry_id uuid);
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
await db.exec(await sql('lwb_bank_statement_setup.sql'));
await db.exec('GRANT USAGE ON SCHEMA public,auth TO authenticated');

const today=(await db.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
const dayAdd=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const D=n=>dayAdd(today,-n);
async function as(role){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[role]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const one=async(q,args)=>Object.values((await call(q,args))[0])[0];
const imp=(rows,file='stmt.xlsx')=>one('select public.lwb_bank_stmt_import($1,$2,$3::jsonb)',[bank,file,JSON.stringify(rows)]);
const list=(from=D(30),to=today)=>one('select public.lwb_bank_stmt_list($1,$2,$3)',[bank,from,to]);
const assign=(ids_,p)=>one('select public.lwb_bank_stmt_assign($1::uuid[],$2::jsonb)',['{'+ids_.join(',')+'}',JSON.stringify(p)]);
const dash=async()=>one('select public.lwb_acc_dashboard($1,$2)',[D(30),today]);
const bankBal=async()=>Number((await dash()).banks.find(b=>b.id===bank).balance);
const partyDue=async p=>{const d=await one('select public.lwb_party_billing(400)');return d.orders.filter(o=>o.party===p||o.customer_name===p).reduce((a,o)=>a+Number(o.due),0)};
const P='SHREE JAGDISH TRADERS';
let bank,o1;
const row=(n,narr,cr,dr,ref='')=>({date:D(n),narration:narr,ref,credit:cr||0,debit:dr||0});
await db.exec('ALTER TABLE public.lwb_tally_payments ADD COLUMN IF NOT EXISTS company_id uuid');
const lock=await sql('lwb_money_lock_setup.sql');
await db.exec(lock);await db.exec(lock); // safe to run again
// the money RPCs run as the table owner with the login in the JWT: same here
const tryAs=async(role,q,a=[])=>{await as(role);try{await db.query(q,a);return 'ok'}catch(e){return e.message}};

test('bank-confirmed and old payments / entries: Accounts refused, Admin allowed, remarks always',async()=>{
 await db.query("insert into lwb_customer_master values($1)",[P]);
 await as('accounts');
 bank=await one("select public.lwb_acc_save_bank(null,'ICICI 0013','741651000013',0,null,true)");
 await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[P,D(1),JSON.stringify([{mode:'UPI',amount:5000,ref:'UTR1'}])]);
 await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[P,today,JSON.stringify([{mode:'UPI',amount:700}])]);
 await one('select public.lwb_acc_add_entry($1::jsonb)',[JSON.stringify({date:today,kind:'DEPOSIT',bank_id:bank,amount:20000})]);
 const pay=amt=>db.query('select id from lwb_tally_payments where amount=$1',[amt]).then(r=>r.rows[0].id);
 const p5=await pay(5000),p7=await pay(700);
 const ent=(await db.query('select id from lwb_acc_entries limit 1')).rows[0].id;
 // today, not in bank yet: Accounts may still fix
 assert.equal(await tryAs('accounts','update lwb_tally_payments set amount=701 where id=$1',[p7]),'ok');
 // Admin checks the 5,000 in the bank -> locked for Accounts
 await as('admin');await one("select public.lwb_acc_verify_line('PAYMENT',$1,true,$2,null)",[p5,bank]);
 assert.match(await tryAs('accounts','update lwb_tally_payments set amount=4000 where id=$1',[p5]),/confirmed in the bank/);
 assert.match(await tryAs('accounts','update lwb_tally_payments set cancelled_at=now() where id=$1',[p5]),/confirmed in the bank/);
 assert.match(await tryAs('accounts','delete from lwb_tally_payments where id=$1',[p5]),/confirmed in the bank/);
 assert.match(await tryAs('accounts',"select public.lwb_acc_unverify_line('PAYMENT',$1)",[p5]),/Only Admin/,'base file: Admin only; live: Accounts allowed by the function, refused by the lock');
 assert.equal(await tryAs('accounts',"update lwb_tally_payments set remark='note' where id=$1",[p5]),'ok','remark is fine');
 // next day: entered yesterday -> locked even without the bank check
 await db.query("update lwb_tally_payments set created_at=now()-interval '1 day' where id=$1",[p7]);
 await db.query("update lwb_acc_entries set created_at=now()-interval '1 day', entry_date=entry_date-1 where id=$1",[ent]);
 assert.match(await tryAs('accounts','update lwb_tally_payments set amount=70 where id=$1',[p7]),/entered on .*Send to Admin/);
 assert.match(await tryAs('accounts',"select public.lwb_acc_cancel_entry($1,'wrong')",[ent]),/next day/);
 // Admin may (choice: Admin only, with reason)
 assert.equal(await tryAs('admin','update lwb_tally_payments set amount=4999 where id=$1',[p5]),'ok');
 assert.equal(await tryAs('admin',"select public.lwb_acc_cancel_entry($1,'wrong')",[ent]),'ok');
 assert.equal(await tryAs('admin',"select public.lwb_acc_unverify_line('PAYMENT',$1)",[p5]),'ok');
 // system jobs (no login) are not stopped
 await db.query("select set_config('request.jwt.claim.sub','',false)");
 await db.query('update lwb_tally_payments set amount=702 where id=$1',[p7]);
});

test('a matched bank statement line: only Admin can undo it',async()=>{
 await as('admin');
 const id=(await one('select public.lwb_bank_stmt_import($1,$2,$3::jsonb)',[bank,'s.xlsx',JSON.stringify([{date:today,narration:'CASH DEP',credit:9000,debit:0}])])).import_id;
 const line=(await db.query('select id from lwb_bank_stmt_lines where import_id=$1',[id])).rows[0].id;
 assert.equal((await one('select public.lwb_bank_stmt_assign($1::uuid[],$2::jsonb)',['{'+line+'}',JSON.stringify({type:'DEPOSIT'})])).done,1);
 assert.match(await tryAs('accounts','select public.lwb_bank_stmt_undo($1)',[line]),/Only Admin can undo/);
 assert.equal(await tryAs('admin','select public.lwb_bank_stmt_undo($1)',[line]),'ok');
});

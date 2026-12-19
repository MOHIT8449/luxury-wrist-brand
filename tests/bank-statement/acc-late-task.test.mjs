import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_bank_daily_match_setup.sql (payer memory, second match pass, daily bank tasks) on the bank statement harness.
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
// task system stub: records what lwb_task_auto_put is asked to do
await db.exec(`
CREATE TABLE public.lwb_tasks(id bigserial primary key,auto_key text,assigned_to uuid,status text default 'OPEN',title text,due_date date,checklist jsonb,auto_data jsonb);
CREATE FUNCTION public.lwb_task_today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION public.lwb_task_auto_put(p_key text,p_to uuid,p_title text,p_details text,p_due date,p_link text,p_data jsonb,p_steps jsonb DEFAULT NULL,p_open boolean DEFAULT true) RETURNS text LANGUAGE plpgsql AS $$
DECLARE t record; BEGIN
  SELECT * INTO t FROM public.lwb_tasks WHERE auto_key=p_key AND assigned_to=p_to AND status='OPEN';
  IF NOT p_open THEN IF t.id IS NULL THEN RETURN 'none'; END IF; UPDATE public.lwb_tasks SET status='DONE' WHERE id=t.id; RETURN 'closed'; END IF;
  IF t.id IS NULL THEN INSERT INTO public.lwb_tasks(auto_key,assigned_to,title,due_date,checklist,auto_data) VALUES (p_key,p_to,p_title,p_due,p_steps,p_data); RETURN 'new'; END IF;
  UPDATE public.lwb_tasks SET title=p_title,due_date=p_due,checklist=p_steps,auto_data=p_data WHERE id=t.id; RETURN 'updated'; END $$;
`);
await db.exec(await sql('lwb_accounts_cheque_setup.sql'));
const late=await sql('lwb_acc_late_task_setup.sql');
const fnOnly=late.slice(0,late.indexOf('-- The 10-minute task job'))+'COMMIT;';   // the job itself calls parts that are not in this test db
await db.exec(fnOnly);await db.exec(fnOnly); // safe to run again
const q=async(s,a)=>(await db.query(s,a)).rows;
const sync=async()=>(await q('select public.lwb_task_acc_late_sync() r'))[0].r;

test('PO loaded 2 days ago with no Tally bill -> BILL_LATE task to Accounts; bill saved -> done by itself',async()=>{
 const [o]=await q("insert into orders(order_no,customer_name,status) values('LXY-9001','RADHEY TRADERS','loaded') returning id");
 const [n]=await q("insert into orders(order_no,customer_name,status) values('LXY-9002','NEW PARTY','loaded') returning id");
 await q("insert into dispatch_assignments values($1,now()-interval '50 hours'),($2,now()-interval '3 hours')",[o.id,n.id]);
 const r=await sync();assert.equal(r.bills,1);
 let T=await q("select * from lwb_tasks where auto_key='BILL_LATE'");
 assert.equal(T.length,1,'one task, the Accounts user');assert.equal(T[0].assigned_to,ids.accounts);
 assert.match(T[0].title,/Bills to make, late: 1/);assert.equal(T[0].checklist.length,1);assert.match(T[0].checklist[0].t,/LXY-9001 · RADHEY TRADERS · loaded .* · 2 d/);
 assert.equal((await q("select count(*)::int n from lwb_tasks where auto_key='CHQ_LATE'"))[0].n,0,'no late cheque, no task');
 await q("insert into lwb_tally_invoices(order_id,invoice_no,invoice_date) values($1,'T-1',current_date)",[o.id]);
 await sync();T=await q("select status from lwb_tasks where auto_key='BILL_LATE'");assert.deepEqual(T.map(x=>x.status),['DONE']);
});

test('no Accounts user -> Admin gets it',async()=>{
 await q("update user_profiles set active=false where role='accounts'");
 const [o]=await q("insert into orders(order_no,customer_name,status) values('LXY-9003','X','loaded') returning id");
 await q("insert into dispatch_assignments values($1,now()-interval '30 hours')",[o.id]);
 await sync();
 const T=await q("select assigned_to from lwb_tasks where auto_key='BILL_LATE' and status='OPEN'");assert.deepEqual(T.map(x=>x.assigned_to),[ids.admin]);
 await q("update user_profiles set active=true where role='accounts'");
 await sync();
 const U=await q("select assigned_to from lwb_tasks where auto_key='BILL_LATE' and status='OPEN'");assert.deepEqual(U.map(x=>x.assigned_to),[ids.accounts],'old owner closed');
});

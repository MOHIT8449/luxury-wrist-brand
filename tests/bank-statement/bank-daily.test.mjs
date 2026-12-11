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
// task system stub: records what lwb_task_auto_put is asked to do
await db.exec(`
ALTER TABLE public.lwb_tally_payments ADD COLUMN IF NOT EXISTS company_id uuid;
CREATE TABLE public.lwb_tasks(id bigserial primary key,auto_key text,assigned_to uuid,status text default 'OPEN',title text,due_date date,checklist jsonb,auto_data jsonb,done_at timestamptz,closed_by_name text,last_activity_at timestamptz);
CREATE FUNCTION public.lwb_acc_tally_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role IN ('accounts','admin')) $$;
CREATE FUNCTION public.lwb_task_today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION public.lwb_appr_inr(n numeric) RETURNS text LANGUAGE sql AS $$ SELECT '₹'||round(n)::text $$;
CREATE FUNCTION public.lwb_task_auto_put(p_key text,p_to uuid,p_title text,p_details text,p_due date,p_link text,p_data jsonb,p_steps jsonb DEFAULT NULL,p_open boolean DEFAULT true) RETURNS text LANGUAGE plpgsql AS $$
DECLARE t record; BEGIN
  SELECT * INTO t FROM public.lwb_tasks WHERE auto_key=p_key AND assigned_to=p_to AND status='OPEN';
  IF NOT p_open THEN IF t.id IS NULL THEN RETURN 'none'; END IF; UPDATE public.lwb_tasks SET status='DONE',checklist=coalesce(p_steps,checklist) WHERE id=t.id; RETURN 'closed'; END IF;
  IF t.id IS NULL THEN INSERT INTO public.lwb_tasks(auto_key,assigned_to,title,due_date,checklist,auto_data) VALUES (p_key,p_to,p_title,p_due,p_steps,p_data); RETURN 'new'; END IF;
  UPDATE public.lwb_tasks SET title=p_title,due_date=p_due,checklist=p_steps,auto_data=p_data WHERE id=t.id; RETURN 'updated'; END $$;
`);
const daily=await sql('lwb_bank_daily_match_setup.sql');
await db.exec(daily);await db.exec(daily); // safe to run again
const owner=async(q,a)=>(await db.query(q,a)).rows;

test('sender key from ICICI and other narrations',async()=>{
 const k=async n=>(await owner('select public.lwb_bank_payer($1) j',[n]))[0].j;
 assert.deepEqual(await k('UPI/668867797103/UPI/XX84-1@okaxis/THE SUTEX CO OP/AXI123e2d14f5de4'),{key:'UPI:XX84-1@OKAXIS|THESUTEXCOOP',name:null});
 assert.deepEqual(await k('NEFT-AXOMB31502126139-S B TRADING COMPANY--922020004110241-UTIB0002218'),{key:'AC:922020004110241',name:'S B TRADING COMPANY'});
 assert.deepEqual(await k('RTGS-VARAR52026110700007020-LUXURY WRIST BRAND-02641040000011-VARA0289026'),{key:'AC:02641040000011',name:'LUXURY WRIST BRAND'});
 assert.deepEqual(await k('MMT/IMPS/631812251967/Bill Payment/NEW JAGDIS/TheSurat Distr'),{key:'IMPS:NEWJAGDIS|THESURATDISTR',name:'NEW JAGDIS'});
 assert.deepEqual(await k('BY TRANSFER ramesh.k@oksbi 12/11'),{key:'VPA:RAMESH.K@OKSBI',name:null});
 assert.deepEqual(await k('CAM/34803HHR/CASH DEP-Other/18-11-26/1884'),{key:null,name:null});
});

const UPI1='UPI/111/UPI/XX77-1@okaxis/State Bank Of I/AAA',UPI2='UPI/222/UPI/XX77-1@okaxis/State Bank Of I/BBB';
test('booked party payment is remembered; undo forgets; hints name the party',async()=>{
 await db.query("insert into lwb_customer_master values($1)",[P]);
 const o=(await db.query("insert into orders(order_no,customer_name,order_date) values('LXY-1',$1,$2) returning id",[P,D(20)])).rows[0].id;
 await db.query('insert into order_items values($1,1,90000)',[o]);
 await db.query('insert into lwb_tally_invoices(order_id,invoice_no,invoice_date,amount,bills,entered_by) values($1,$2,$3,90000,$4,$5)',[o,'T-1',D(20),JSON.stringify([{name:P,no:'T-1',amount:90000}]),ids.accounts]);
 await as('admin');
 bank=await one("select public.lwb_acc_save_bank(null,'ICICI 0013','741651000013',0,null,true)");
 await imp([row(10,UPI1,4000),row(9,UPI2,6000),row(8,'NEFT-N1-SHREE JAGDISH TRADERS--5550001112-HDFC',7000)]);
 let L=await list();const id=a=>L.lines.find(l=>Number(l.credit)===a).id;
 assert.equal((await assign([id(4000)],{type:'PARTY',party:P})).done,1);
 let m=await owner('select pkey,party,n from lwb_bank_payer_map');
 assert.deepEqual(m,[{pkey:'UPI:XX77-1@OKAXIS|STATEBANKOFI',party:P,n:1}]);
 let H=await one('select public.lwb_bank_stmt_hints($1)',[bank]);
 const h6=H.find(h=>h.id===id(6000));
 assert.equal(h6.map[0].party,P);assert.equal(h6.sure,null,'one UPI payment is not sure yet');
 assert.equal(H.find(h=>h.id===id(7000)).name,'SHREE JAGDISH TRADERS');
 assert.equal((await assign([id(6000)],{type:'PARTY',party:P})).done,1);
 assert.equal((await owner('select n from lwb_bank_payer_map'))[0].n,2);
 assert.equal((await owner("select public.lwb_bank_payer_sure('UPI:XX77-1@OKAXIS|STATEBANKOFI') s"))[0].s,P);
 await call('select public.lwb_bank_stmt_undo($1)',[id(6000)]);
 assert.equal((await owner('select n from lwb_bank_payer_map'))[0].n,1);
 assert.equal((await assign([id(6000)],{type:'PARTY',party:P})).done,1);
 for(const r of ['manager','driver']){await as(r);await assert.rejects(one('select public.lwb_bank_stmt_hints($1)',[bank]),/Accounts or Admin only/)}
});

test('second pass: same amount twice near the date, the remembered party is matched',async()=>{
 await as('accounts');
 const Q='OTHER PARTY';await db.query("insert into lwb_customer_master values($1)",[Q]);
 await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[P,D(3),JSON.stringify([{mode:'UPI',amount:10000}])]);
 await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[Q,D(3),JSON.stringify([{mode:'UPI',amount:10000}])]);
 await as('admin');
 const r=await imp([row(3,'UPI/333/UPI/XX77-1@okaxis/State Bank Of I/CCC',10000)],'day.xlsx');
 assert.equal(r.matched,0,'two 10,000 payments: the first pass is not sure');
 assert.equal(await one('select public.lwb_bank_rematch($1)',[bank]),1);
 const L=await list();const ln=L.lines.find(l=>l.narration.includes('/333/'));
 assert.equal(ln.status,'MATCHED');assert.equal(ln.linked.party,P);
 assert.equal((await owner('select n from lwb_bank_payer_map'))[0].n,3);
 await as('driver');await assert.rejects(one('select public.lwb_bank_rematch($1)',[bank]),/Only Admin/);
});

test('daily tasks: upload task per bank, suspense task; both close by themselves; cron runs as Admin',async()=>{
 await db.query("update lwb_bank_stmt_imports set created_at=now()-interval '3 days'");
 await db.query("update lwb_bank_stmt_lines set txn_date=txn_date-5");
 const bank2=(await owner("insert into lwb_acc_banks(name,active) values('VARACHHA 0509',true) returning id"))[0].id;
 const r=(await owner('select public.lwb_bank_daily_sync() r'))[0].r;
 assert.equal(r.tasks.upload_new,1);assert.equal(r.tasks.suspense_new,2,'Accounts + Admin');
 let T=await owner("select * from lwb_tasks where auto_key='BANK_UPLOAD'");
 assert.equal(T[0].assigned_to,ids.accounts,'Accounts gets it');
 assert.match(T[0].title,/2 of 2 banks left/);
 const SS=await owner("select * from lwb_tasks where auto_key='BANK_SUSPENSE' order by assigned_to");const S=SS[0];
 assert.deepEqual(SS.map(x=>x.assigned_to).sort(),[ids.admin,ids.accounts].sort());
 assert.match(S.title,/Book bank lines: 1 in Suspense/);assert.equal(S.checklist.length,1);
 // upload today for both banks -> ticked -> closed
 await as('admin');
 await imp([row(1,'UPI/444/UPI/XX77-1@okaxis/State Bank Of I/DDD',500)]);
 await one('select public.lwb_bank_stmt_import($1,$2,$3::jsonb)',[bank2,'v.xlsx',JSON.stringify([row(1,'CHARGES',null,10)])]);
 (await owner('select public.lwb_bank_daily_sync() r'))[0].r;
 T=await owner("select status,checklist from lwb_tasks where auto_key='BANK_UPLOAD'");
 assert.equal(T[0].status,'DONE');assert.ok(T[0].checklist.every(s=>s.d));
 // book everything -> suspense task closes
 await as('admin');
 const open=(await list(D(60))).lines.filter(l=>l.status==='OPEN');
 for(const l of open)await assign([l.id],{type:'IGNORE'});
 const L2=await one('select public.lwb_bank_stmt_list($1,$2,$3)',[bank2,D(60),today]);
 for(const l of L2.lines.filter(l=>l.status==='OPEN'))await one('select public.lwb_bank_stmt_assign($1::uuid[],$2::jsonb)',['{'+l.id+'}',JSON.stringify({type:'IGNORE'})]);
 (await owner('select public.lwb_bank_daily_sync() r'))[0].r;
 assert.deepEqual((await owner("select status from lwb_tasks where auto_key='BANK_SUSPENSE'")).map(x=>x.status),['DONE','DONE']);
});

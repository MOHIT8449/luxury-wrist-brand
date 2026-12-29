import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_payment_claim_setup.sql: a bank payment entered by the Sales Head, checked by Accounts / cashier.
// The real Party payment, Accounts Dashboard, bank statement and task SQL run first, as on the live database.
const ids={admin:'00000000-0000-4000-8000-000000000001',accounts:'00000000-0000-4000-8000-000000000002',head:'00000000-0000-4000-8000-000000000003',
  head2:'00000000-0000-4000-8000-000000000004',driver:'00000000-0000-4000-8000-000000000005',cashier:'00000000-0000-4000-8000-000000000006',sales:'00000000-0000-4000-8000-000000000007'};
const roles={admin:'admin',accounts:'accounts',head:'manager',head2:'manager',driver:'driver',cashier:'cashier',sales:'sales'};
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
CREATE TABLE public.lwb_customer_master(id uuid default gen_random_uuid(),customer_name text);
CREATE TABLE public.lwb_tally_party_map(tally_key text primary key,tally_name text not null,customer_name text,updated_at timestamptz default now(),updated_by uuid);
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id bigserial primary key,bucket_id text,name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.lwb_salesmen(user_id uuid primary key,head_id uuid);
CREATE TABLE public.t_brand(user_id uuid,company_id uuid);
CREATE TABLE public.t_duty(user_id uuid);
CREATE FUNCTION public.lwb_my_companies() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT array_agg(company_id) FROM public.t_brand WHERE user_id=auth.uid() $$;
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
for(const [k,id] of Object.entries(ids)){await db.query('insert into auth.users values($1)',[id]);await db.query('insert into user_profiles values($1,$2,$3,$4)',[id,roles[k],k!=='cashier',k+' user'])}
for(const f of ['lwb_party_payment_collection_setup.sql','lwb_accounts_dashboard_setup.sql','lwb_party_group_billing_setup.sql','lwb_party_auto_adjust_setup.sql'])await db.exec(await sql(f));
const R='00000000-0000-4000-9000-00000000000a',C='00000000-0000-4000-9000-00000000000b';
await db.exec(`INSERT INTO lwb_companies(id,name,sort_no) VALUES ('${R}','RAJNIGANDHA',1),('${C}','COCA-COLA',2);
INSERT INTO sku_master VALUES ('RAJNI 4G','${R}'),('COKE 600','${C}');`);
await db.exec(await sql('lwb_brand_money_setup.sql'));
await db.exec(await sql('lwb_bank_statement_setup.sql'));
await db.exec(await sql('lwb_task_management_setup.sql'));
const links=await sql('lwb_task_auto_links_setup.sql');
const center=await sql('lwb_task_center_setup.sql');
await db.exec(center.match(/ALTER TABLE public\.lwb_tasks ADD COLUMN[^;]*;/g).join('\n')+links.match(/ALTER TABLE public\.lwb_tasks[^;]*;/g).join('\n'));
await db.exec(links.slice(links.indexOf('CREATE OR REPLACE FUNCTION public.lwb_task_auto_put'),links.indexOf('$fn$;',links.indexOf('CREATE OR REPLACE FUNCTION public.lwb_task_auto_put'))+5));
// today's cashier (lwb_acc_cashier_admin_safe_setup.sql) as a small list here; the money functions take the cashier as on live
await db.exec(`CREATE FUNCTION public.lwb_acc_duty_cashier(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.t_duty WHERE user_id=p_user) $$;
CREATE FUNCTION public.lwb_acc_cashier() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role='cashier') OR public.lwb_acc_duty_cashier(auth.uid()) $$;
DO $$ BEGIN EXECUTE replace(pg_get_functiondef('public.lwb_party_receive(text,date,jsonb,jsonb,text,uuid)'::regprocedure),'NOT public.lwb_tally_staff()','NOT (public.lwb_tally_staff() OR public.lwb_acc_cashier())'); END $$;
GRANT USAGE ON SCHEMA public,auth,storage TO authenticated;GRANT SELECT,INSERT ON storage.objects TO authenticated;GRANT USAGE ON SEQUENCE storage.objects_id_seq TO authenticated;`);
const claim=await sql('lwb_payment_claim_setup.sql');
await db.exec(claim);await db.exec(claim); // safe to run again

const today=(await db.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
const dayAdd=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const one=async(q,a)=>Object.values((await call(q,a))[0])[0];
let shotNo=0;
const shot=async who=>{await as(who);const n=ids[who]+'/shot-'+String(++shotNo).padStart(6,'0')+'.jpg';await call("insert into storage.objects(bucket_id,name) values('lwb-pay-shots',$1)",[n]);return n};
const P='SAMPLE TRADERS',Q='DEMO AGENCY';
const save=async(who,o={})=>{const shot_path=o.shot_path!==undefined?o.shot_path:await shot(who);await as(who);
  return one('select public.lwb_payment_claim_save($1::jsonb)',[JSON.stringify({party:P,mode:'UPI',amount:75000,pay_date:today,utr:'635612340987',...o,shot_path})])};
const list=async who=>{await as(who);return one('select public.lwb_payment_claim_list()')};
const decide=async(who,id,ok,bank=null,note=null,force=false)=>{await as(who);return one('select public.lwb_payment_claim_decide($1,$2,$3,$4,$5)',[id,ok,bank,note,force])};
const tasks=async()=>(await db.query("select u.role,u.id::text uid,t.title,t.auto_data from lwb_tasks t join user_profiles u on u.id=t.assigned_to where t.auto_key='PAY_CLAIM' and t.status in ('OPEN','IN_PROGRESS') order by u.role")).rows;
const pays=async()=>(await db.query('select * from lwb_tally_payments where cancelled_at is null order by created_at')).rows;
const bells=async(who,type)=>(await db.query('select title,message from erp_notifications where user_id=$1 and notification_type=$2 order by id',[ids[who],type])).rows;
let bank,o1,c1;

test('setup: party with a bill, a bank',async()=>{
 await db.query('insert into lwb_customer_master(customer_name) values($1),($2)',[P,Q]);
 for(const [no,p,amt,sku] of [['C-1',P,148200,'COKE 600'],['C-2',Q,50000,'COKE 600'],['R-2',Q,50000,'RAJNI 4G']]){
  const id=(await db.query('insert into orders(order_no,customer_name,order_date) values($1,$2,$3) returning id',[no,p,dayAdd(today,-5)])).rows[0].id;
  await db.query('insert into order_items values($1,1,$2,$3)',[id,amt,sku]);
  await db.query('insert into lwb_tally_invoices(order_id,invoice_no,invoice_date,amount,entered_by) values($1,$2,$3,$4,$5)',[id,'T-'+no,dayAdd(today,-5),amt,ids.accounts]);
  if(no==='C-1')o1=id;
 }
 bank=(await db.query("insert into lwb_acc_banks(name,active) values('ICICI BANK 0013',true) returning id")).rows[0].id;
});

test('only a Sales Head or Admin enters; only own folder; other roles see nothing',async()=>{
 for(const who of ['sales','driver','accounts'])await assert.rejects(save(who,{shot_path:'x'}),/Only a Sales Head or Admin/);
 await assert.rejects(shot('driver'),/row-level security/);
 await as('head');await assert.rejects(call("insert into storage.objects(bucket_id,name) values('lwb-pay-shots',$1)",[ids.head2+'/shot-1234567.jpg']),/row-level security/);
 for(const who of ['sales','driver'])await assert.rejects(list(who),/only/i);
 await as('head');await assert.rejects(call('select * from lwb_payment_claims'),/permission denied/);
 await assert.rejects(call('select lwb_payment_claim_task_sync()'),/permission denied/);
 await db.exec('SET ROLE anon');await assert.rejects(db.query('select public.lwb_payment_claim_list()'),/permission denied/);await db.exec('RESET ROLE');
});

test('bank money only; UTR, screenshot, amount, date, party and brand are checked',async()=>{
 await assert.rejects(save('head',{mode:'CASH'}),/Only UPI or NEFT/);
 await assert.rejects(save('head',{mode:'CHEQUE'}),/Only UPI or NEFT/);
 await assert.rejects(save('head',{utr:'12345'}),/12 digits/);
 await assert.rejects(save('head',{mode:'BANK',utr:'AB12'}),/10 to 22/);
 await assert.rejects(save('head',{shot_path:''}),/screenshot/);
 await assert.rejects(save('head',{shot_path:ids.head+'/not-uploaded-1.jpg'}),/screenshot/);
 await assert.rejects(save('head',{shot_path:await shot('head2')}),/screenshot/);
 await assert.rejects(save('head',{amount:0}),/amount/);
 await assert.rejects(save('head',{amount:'abc'}),/amount/);
 await assert.rejects(save('head',{pay_date:dayAdd(today,1)}),/after today/);
 await assert.rejects(save('head',{pay_date:dayAdd(today,-90)}),/60 days/);
 await assert.rejects(save('head',{party:'NOT A PARTY'}),/Party Master/);
 await assert.rejects(save('head',{party:Q}),/Choose the brand/);
 await db.query('insert into t_brand values($1,$2)',[ids.head,C]);
 await assert.rejects(save('head',{party:Q,company_id:R}),/not in your login/);
 assert.equal((await db.query('select count(*)::int n from lwb_payment_claims')).rows[0].n,0);
});

test('saved: pending in Tasks of Accounts, nothing in the ledger yet',async()=>{
 c1=(await save('head',{utr:'6356 1234 0987'})).id;
 assert.equal((await pays()).length,0);
 const t=await tasks();
 assert.deepEqual(t.map(x=>x.role),['accounts']);assert.match(t[0].title,/Bank payment to confirm: SAMPLE TRADERS · ₹75,000/);
 assert.equal((await bells('accounts','TASK_NEW')).length,1);assert.equal((await bells('accounts','PAYMENT_CLAIM_NEW')).length,0);
 // a second one while the task is open: its own bell
 const more=(await save('head',{utr:'900000000009',amount:500})).id;
 assert.equal((await bells('accounts','PAYMENT_CLAIM_NEW')).length,1);assert.match((await tasks())[0].title,/payments to confirm: 2 · ₹75,500/);
 await as('head');await call('select public.lwb_payment_claim_cancel($1)',[more]);
 const l=await list('accounts');assert.equal(l.can_check,true);assert.equal(l.can_enter,false);
 assert.equal(l.rows[0].utr,'635612340987');assert.equal(l.rows[1].status,'CANCELLED');assert.equal(l.rows[0].by,'head user');assert.equal(l.rows[0].mine,false);assert.equal(l.rows[0].stmt,null);
 assert.equal(l.banks.length,1);
 const h=await list('head');assert.equal(h.can_check,false);assert.equal(h.rows.length,2);assert.equal(h.banks.length,0);
 assert.equal((await list('head2')).rows.length,0);
 // Accounts can open the screenshot, another Sales Head can not
 await as('accounts');assert.ok((await call("select 1 from storage.objects where name=$1",[l.rows[0].shot])).length===1);
 await as('head2');assert.equal((await call("select 1 from storage.objects where name=$1",[l.rows[0].shot])).length,0);
});

test('the same UTR a second time is stopped',async()=>{
 await as('head2');assert.match(await one('select public.lwb_payment_claim_utr($1)',['6356-12340987']),/already entered for SAMPLE TRADERS by head user \(waiting\)/);
 assert.equal(await one('select public.lwb_payment_claim_utr($1)',['111122223333']),null);
 await as('sales');await assert.rejects(call('select public.lwb_payment_claim_utr($1)',['635612340987']),/Only a Sales Head/);
 await assert.rejects(save('head2'),/already entered for SAMPLE TRADERS/);
 await as('accounts');await call("select public.lwb_party_receive($1,$2,$3::jsonb,null,null,$4)",[P,dayAdd(today,-3),JSON.stringify([{mode:'BANK',amount:1000,ref:'ICIC-N52026-1234'}]),C]);
 await assert.rejects(save('head',{mode:'BANK',utr:'ICICN520261234'}),/already entered by Accounts/);
});

test('a Sales Head can not confirm; Accounts confirms with the bank: ledger, statement match, bell, task closed',async()=>{
 await assert.rejects(decide('head',c1,true,bank),/Only Accounts or the cashier/);
 await assert.rejects(decide('head2',c1,true,bank),/Only Accounts or the cashier/);
 await assert.rejects(decide('accounts',c1,true),/Choose the bank/);
 const imp=(await db.query("select column_name,is_nullable,column_default from information_schema.columns where table_name='lwb_bank_stmt_lines'")).rows;
 assert.ok(imp.length);
 await as('admin');await call('select public.lwb_bank_stmt_import($1,$2,$3::jsonb)',[bank,'s.csv',JSON.stringify([{date:today,narration:'UPI/635612340987/UPI/SAMPLE',ref:'',debit:0,credit:75000,balance:75000}])]);
 const s=(await list('accounts')).rows.find(x=>x.id===c1).stmt;assert.equal(s.bank,'ICICI BANK 0013');assert.equal(Number(s.amount),75000);
 const r=await decide('accounts',c1,true,bank);assert.equal(r.status,'CONFIRMED');
 const p=(await pays()).filter(x=>x.ref_no==='635612340987');
 assert.equal(p.length>=1,true);assert.equal(p.reduce((a,x)=>a+Number(x.amount),0),75000);
 assert.equal(p[0].created_by,ids.accounts);assert.match(p[0].remark,/Entered by head user · ICICI BANK 0013/);assert.equal(p[0].company_id,C);
 await as('accounts');const o=(await one('select public.lwb_party_billing(400)')).orders.find(x=>x.order_id===o1);assert.equal(Number(o.due),148200-1000-75000);
 assert.equal((await tasks()).length,0);
 assert.equal((await bells('head','PAYMENT_CLAIM_OK')).length,1);
 await assert.rejects(decide('accounts',c1,true,bank),/Already checked/);
 // the uploaded statement line now finds this payment by its UTR
 await db.query('select public.lwb_bank_automatch($1)',[bank]);
 assert.equal((await db.query("select status from lwb_bank_stmt_lines where narration like '%635612340987%'")).rows[0].status,'MATCHED');
});

test('reject needs a reason; the Sales Head sees it and the UTR can be entered again',async()=>{
 const id=(await save('head',{utr:'635498761234',amount:18500})).id;
 await assert.rejects(decide('accounts',id,false),/Write the reason/);
 await decide('accounts',id,false,null,'Money not in the bank');
 const x=(await list('head')).rows.find(r=>r.id===id);assert.equal(x.status,'REJECTED');assert.equal(x.reason,'Money not in the bank');
 assert.match((await bells('head','PAYMENT_CLAIM_NO'))[0].message,/Reason: Money not in the bank/);
 const again=(await save('head',{utr:'635498761234',amount:18500})).id;
 await assert.rejects((async()=>{await as('head2');await call('select public.lwb_payment_claim_cancel($1)',[again])})(),/own waiting/);
 await as('head');assert.equal(await one('select public.lwb_payment_claim_cancel($1)',[again]),'CANCELLED');
 await assert.rejects(decide('accounts',again,true,bank),/Already checked/);
 assert.equal((await tasks()).length,0);
});

test('a payment Accounts already typed without the UTR is caught before a double entry',async()=>{
 await as('accounts');await call("select public.lwb_party_receive($1,$2,$3::jsonb,null,null,$4)",[P,today,JSON.stringify([{mode:'UPI',amount:4000}]),C]);
 const id=(await save('head',{utr:'700000000001',amount:4000})).id;
 assert.equal((await list('accounts')).rows.find(r=>r.id===id).same.length,1);
 await assert.rejects(decide('accounts',id,true,bank),/SAME_PAYMENT/);
 const n=(await pays()).length;
 assert.equal((await decide('accounts',id,true,bank,null,true)).status,'CONFIRMED');assert.ok((await pays()).length>n);
 // two real payments of the same amount on one day, both told by the Sales Head: no false warning for the second
 await db.query("update lwb_tally_payments set cancelled_at=now() where ref_no is null and amount=4000");
 const id2=(await save('head',{utr:'700000000002',amount:4000})).id;
 assert.equal((await decide('accounts',id2,true,bank)).status,'CONFIRMED');
});

test("today's cashier (a Sales Head with the cash box) checks others' entries, never his own",async()=>{
 await db.query('insert into t_duty values($1)',[ids.head2]);
 const own=(await save('head2',{utr:'800000000001',amount:900})).id,other=(await save('head',{utr:'800000000002',amount:800})).id;
 let t=await tasks();assert.deepEqual(t.map(x=>[x.role,Number(x.auto_data.n)]),[['accounts',2],['manager',1]]);
 await assert.rejects(decide('head2',own,true,bank),/another person must check/);
 assert.equal((await decide('head2',other,true,bank)).status,'CONFIRMED');
 t=await tasks();assert.deepEqual(t.map(x=>x.role),['accounts']);
 // the cash box moves on: the task goes with it
 await save('head',{utr:'800000000003',amount:700});assert.equal((await tasks()).length,2);
 await db.query('delete from t_duty');await db.query('select lwb_payment_claim_task_sync()');assert.deepEqual((await tasks()).map(x=>x.role),['accounts']);
 await assert.rejects(decide('head2',own,false,null,'not mine to check'),/Only Accounts or the cashier/);
});

test('nobody else to check: Admin gets the task; a cashier login gets it too',async()=>{
 await db.query("update user_profiles set active=false where id=$1",[ids.accounts]);await db.query('select lwb_payment_claim_task_sync()');
 assert.deepEqual((await tasks()).map(x=>x.role),['admin']);
 await db.query("update user_profiles set active=true where id=$1",[ids.cashier]);await db.query('select lwb_payment_claim_task_sync()');
 assert.deepEqual((await tasks()).map(x=>x.role),['cashier']);
 const id=(await list('cashier')).rows.find(r=>r.status==='PENDING').id;assert.equal((await decide('cashier',id,true,bank)).status,'CONFIRMED');
});

test('no UTR (Mohit, 22 Dec 2026): saved without it; same party + amount is asked again; statement hint by amount',async()=>{
 await db.query("update user_profiles set active=true where id=$1",[ids.accounts]);
 const id=(await save('head',{utr:undefined,amount:6100})).id;
 assert.equal((await db.query('select utr from lwb_payment_claims where id=$1',[id])).rows[0].utr,null);
 const step=(await db.query("select checklist from lwb_tasks where auto_key='PAY_CLAIM' and assigned_to=$1 and status='OPEN'",[ids.accounts])).rows[0].checklist;
 assert.ok(step.some(x=>/SAMPLE TRADERS · ₹6,100 · UPI · paid/.test(x.t)&&!/UTR/.test(x.t)));
 await assert.rejects(save('head',{utr:'',amount:6100}),/SAME_ENTRY: SAMPLE TRADERS of ₹6,100 is already entered by head user/);
 await assert.rejects(save('head2',{utr:'',amount:6100,pay_date:dayAdd(today,-1)}),/SAME_ENTRY/);
 const id2=(await save('head',{utr:'',amount:6100,force:true})).id;
 assert.equal((await list('accounts')).rows.find(r=>r.id===id).stmt,null);
 await as('admin');await call('select public.lwb_bank_stmt_import($1,$2,$3::jsonb)',[bank,'n.csv',JSON.stringify([{date:today,narration:'UPI/999888777666/UPI/SAMPLE',ref:'',debit:0,credit:6100,balance:81100},{date:today,narration:'UPI/OTHER',ref:'',debit:0,credit:6200,balance:87300}])]);
 const st=(await list('accounts')).rows.find(r=>r.id===id).stmt;assert.equal(st.by,'AMOUNT');assert.equal(Number(st.n),1);assert.match(st.text,/SAMPLE/);
 assert.equal((await decide('accounts',id,true,bank)).status,'CONFIRMED');
 const p=(await pays()).find(x=>Number(x.amount)===6100);assert.equal(p.ref_no,null);
 // the second one of the same amount: Accounts is warned before it goes in the ledger too
 await assert.rejects(decide('accounts',id2,true,bank),/SAME_PAYMENT/);
 await decide('accounts',id2,false,null,'Same payment entered twice');
 assert.doesNotMatch((await bells('head','PAYMENT_CLAIM_NO')).at(-1).message,/UTR/);
 // the statement line is matched by amount and date
 await db.query('select public.lwb_bank_automatch($1)',[bank]);
 assert.equal((await db.query("select status from lwb_bank_stmt_lines where narration like '%SAMPLE' and credit=6100")).rows[0].status,'MATCHED');
});

test('party ledger (Mohit, 25 Dec 2026): only waiting entries, for ledger viewers, Sales Head in his brands',async()=>{
 await db.exec(await sql('lwb_payment_claim_ledger_setup.sql'));await db.exec(await sql('lwb_payment_claim_ledger_setup.sql'));
 const pend=async w=>{await as(w);return (await db.query('select lwb_payment_claim_pending() v')).rows[0].v};
 const id=(await save('head',{utr:undefined,amount:7300})).id;
 const all=(await db.query("select count(*)::int n from lwb_payment_claims where status='PENDING'")).rows[0].n;
 const L=await pend('accounts'),x=L.find(r=>r.id===id);assert.equal(L.length,all);
 assert.equal(Number(x.amount),7300);assert.equal(x.by,'head user');
 assert.ok((await pend('head')).some(r=>r.id===id));
 for(const w of ['driver','sales'])assert.deepEqual(await pend(w),[]);
 await db.query('insert into t_brand values ($1,$2)',[ids.head2,'00000000-0000-4000-8000-0000000000ff']);
 assert.ok(!(await pend('head2')).some(r=>r.id===id));
 await decide('accounts',id,true,bank);
 assert.ok(!(await pend('accounts')).some(r=>r.id===id));
 await save('head',{utr:undefined,amount:7400});
 assert.match((await db.query("select t::text v from lwb_tasks t where auto_key='PAY_CLAIM' and status='OPEN' and assigned_to=$1",[ids.accounts])).rows[0].v,/shows it as Verify pending from bank/);
});

test('bank statement (Mohit, 25 Dec 2026): a waiting payment found in the statement is confirmed and matched by itself; never a guess',async()=>{
 await db.exec(`DO $$ BEGIN
   IF to_regprocedure('public.lwb_acc_tally_user()') IS NULL THEN
     CREATE FUNCTION public.lwb_acc_tally_user() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT public.lwb_tally_staff()'; END IF;
   IF to_regprocedure('public.lwb_appr_inr(numeric)') IS NULL THEN
     CREATE FUNCTION public.lwb_appr_inr(n numeric) RETURNS text LANGUAGE sql AS 'SELECT ''₹''||round(n)::text'; END IF; END $$`);
 for(const f of ['lwb_bank_daily_match_setup.sql','lwb_money_lock_setup.sql','lwb_bank_reco_setup.sql'])await db.exec(await sql(f));
 const sure=(await save('head',{utr:undefined,amount:8800})).id;
 const a1=(await save('head',{utr:undefined,amount:5500})).id,a2=(await save('head',{utr:undefined,amount:5500,party:Q,company_id:C})).id;
 const neft=(await save('head',{utr:undefined,amount:12345})).id;
 await as('admin');await call('select public.lwb_bank_stmt_import($1,$2,$3::jsonb)',[bank,'s2.csv',JSON.stringify([
   {date:today,narration:'UPI/111222333444/UPI/XX12@oksbi/SBI/SAMPLE TRADERS',ref:'',debit:0,credit:8800},
   {date:today,narration:'UPI/555666777888/UPI/XX34@ybl/HDFC/K',ref:'',debit:0,credit:5500},
   {date:today,narration:'NEFT-HDFCN52026-SOMEONE-123-HDFC',ref:'',debit:0,credit:12345}])]);
 await as('head');await assert.rejects(one('select public.lwb_bank_reco_auto($1)',[bank]),/Accounts or Admin only/);
 await as('accounts');const r=await one('select public.lwb_bank_reco_auto($1)',[bank]);
 assert.equal(r.claims.done,1,'only the one clear payment');assert.equal(Number(r.claims.amount),8800);
 const st=async id=>(await db.query('select status,decide_note,bank_id,receipt_id from lwb_payment_claims where id=$1',[id])).rows[0];
 const s=await st(sure);assert.equal(s.status,'CONFIRMED');assert.match(s.decide_note,/Found in bank statement/);assert.equal(Number(s.bank_id),Number(bank));
 const line=(await db.query("select status,link_src,link_id from lwb_bank_stmt_lines where credit=8800")).rows[0];
 assert.equal(line.status,'MATCHED');assert.equal(line.link_src,'PAYMENT');
 assert.equal((await db.query('select receipt_id from lwb_tally_payments where id=$1',[line.link_id])).rows[0].receipt_id,s.receipt_id);
 assert.equal((await st(a1)).status,'PENDING','two waiting payments of 5,500 that day and one line: Accounts decides');
 assert.equal((await st(a2)).status,'PENDING');
 assert.equal((await st(neft)).status,'PENDING','entered as UPI, bank line is NEFT');
 assert.equal((await bells('head','PAYMENT_CLAIM_OK')).filter(b=>/8,800|8800/.test(b.message)).length,1,'the Sales Head gets the bell');
});

test('bank statement (Mohit, 28 Dec 2026): as many entries as lines = all confirmed; a double entry counts once; another mode = popup and a one-tap change',async()=>{
 await db.query('delete from t_brand where user_id=$1',[ids.head2]);
 const T='THIRD STORES';await db.query('insert into lwb_customer_master(customer_name) values($1)',[T]);
 const st=async id=>(await db.query('select status,decide_note,note,mode from lwb_payment_claims where id=$1',[id])).rows[0];
 const imp=async(name,rows)=>{await as('admin');await call('select public.lwb_bank_stmt_import($1,$2,$3::jsonb)',[bank,name,JSON.stringify(rows.map(([n,c])=>({date:today,narration:n,ref:'',debit:0,credit:c})))])};
 const auto=async()=>{await as('accounts');return (await one('select public.lwb_bank_reco_auto($1)',[bank])).claims};
 // three parties pay 25,000 the same day
 const g=[(await save('head',{utr:undefined,amount:25000})).id,(await save('head',{utr:undefined,amount:25000,party:Q,company_id:C})).id,
   (await save('head',{utr:undefined,amount:25000,party:T,company_id:C})).id];
 await imp('g1.csv',[['UPI/100000000001/UPI/XX01@oksbi/SBI/A',25000],['UPI/100000000002/UPI/XX02@ybl/HDFC/B',25000]]);
 let r=await auto();
 for(const id of g)assert.equal((await st(id)).status,'PENDING','three entries, two lines: all three wait');
 await imp('g2.csv',[['UPI/100000000003/UPI/XX03@ibl/BOB/C',25000]]);
 r=await auto();assert.ok(r.done>=3,JSON.stringify(r));
 for(const id of g){const s=await st(id);assert.equal(s.status,'CONFIRMED');assert.match(s.decide_note,/3 of this amount, all found/)}
 assert.equal((await db.query("select count(*)::int n from lwb_bank_stmt_lines where credit=25000 and status='MATCHED' and link_src='PAYMENT'")).rows[0].n,3);
 // the same payment entered by two people: never confirmed by itself, Accounts sees it
 const d1=(await save('head',{utr:undefined,amount:9100})).id;
 await assert.rejects(save('head2',{utr:undefined,amount:9100}),/SAME_ENTRY/);
 const d2=(await save('head2',{utr:undefined,amount:9100,force:true})).id;
 await imp('d.csv',[['UPI/100000000004/UPI/XX04@oksbi/SBI/D',9100],['UPI/100000000005/UPI/XX05@oksbi/SBI/E',9100]]);
 await auto();
 assert.equal((await st(d1)).status,'PENDING');assert.equal((await st(d2)).status,'PENDING','two lines but one is a double entry: a person decides');
 await as('accounts');
 const same=await one('select public.lwb_pay_same_day($1,$2,$3::date)',[P,9100,today]);
 assert.equal(same.length,2);assert.ok(same.every(x=>x.what==='waiting'));assert.ok(same.some(x=>x.by==='head2 user'));
 assert.deepEqual(await one('select public.lwb_pay_same_day($1,$2,$3::date)',[P,9101,today]),[]);
 assert.ok((await one('select public.lwb_pay_same_day($1,$2,$3::date)',[P,25000,today])).some(x=>x.what==='payment'),'a confirmed one is a payment now');
 await as('driver');await assert.rejects(call('select public.lwb_pay_same_day($1,$2,$3::date)',[P,9100,today]),/Not allowed/);
 // entered as UPI, the bank has it as NEFT: the one who entered it is told once and changes it with one tap
 const m=(await save('head',{utr:undefined,amount:4321})).id;
 await imp('m.csv',[['NEFT-HDFCN52026122800-SAMPLE TRADERS-PAYMENT',4321]]);
 r=await auto();assert.equal((await st(m)).status,'PENDING');
 let b=(await bells('head','PAYMENT_CLAIM_MODE')).filter(x=>/4,321/.test(x.message));
 assert.equal(b.length,1);assert.match(b[0].title,/Change the payment mode: SAMPLE TRADERS/);assert.match(b[0].message,/as NEFT \/ RTGS, but you entered UPI/);
 await auto();assert.equal((await bells('head','PAYMENT_CLAIM_MODE')).filter(x=>/4,321/.test(x.message)).length,1,'told once');
 await as('head');const h=(await one('select public.lwb_payment_claim_hints()')).find(x=>x.id===m);assert.equal(h.mode,'BANK');assert.match(h.text,/SAMPLE TRADERS/);
 await as('head2');assert.ok(!(await one('select public.lwb_payment_claim_hints()')).some(x=>x.id===m),'not his entry');
 await assert.rejects(call('select public.lwb_payment_claim_set_mode($1,$2)',[m,'BANK']),/Only the one who entered it/);
 await as('head');const x=await one('select public.lwb_payment_claim_set_mode($1,$2)',[m,'BANK']);
 assert.equal(x.status,'CONFIRMED','confirmed at once after the change');
 const s=await st(m);assert.equal(s.mode,'BANK');assert.match(s.note,/Mode UPI changed to NEFT \/ RTGS by head user/);
 assert.equal((await db.query("select status from lwb_bank_stmt_lines where credit=4321")).rows[0].status,'MATCHED');
 await assert.rejects(call('select public.lwb_payment_claim_set_mode($1,$2)',[m,'UPI']),/not waiting any more/);
});

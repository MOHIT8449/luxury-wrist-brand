import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
// lwb_bank_reco_setup.sql (Approvals: statement match preview, split cash deposits, "not in bank" task) on the bank statement harness.
// The real Payment Collection, Accounts Dashboard, bank statement, daily match and money lock SQL run first, as on the live database.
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
await db.exec(await sql('lwb_money_lock_setup.sql'));
const reco=await sql('lwb_bank_reco_setup.sql');
await db.exec(reco);await db.exec(reco); // safe to run again
const preview=(b=null)=>one('select public.lwb_bank_reco_preview($1)',[b]);
const apply=items=>one('select public.lwb_bank_reco_apply($1::jsonb)',[JSON.stringify(items)]);
const Q='OTHER PARTY',R='THIRD PARTY';
let bank2,dep,dep2;
const pending=async()=>(await dash()).pending.length;

test('setup: two banks, payments of the same amount, a split cash deposit',async()=>{
 for(const p of [P,Q,R])await db.query("insert into lwb_customer_master values($1)",[p]);
 await as('admin');
 bank=await one("select public.lwb_acc_save_bank(null,'ICICI 0013','741651000013',0,null,true)");
 bank2=await one("select public.lwb_acc_save_bank(null,'VARACHHA 0509','02630110000509',0,null,true)");
 dep=await one('select public.lwb_acc_add_entry($1::jsonb)',[JSON.stringify({date:D(6),kind:'DEPOSIT',bank_id:bank,amount:730500})]);
 dep2=await one('select public.lwb_acc_add_entry($1::jsonb)',[JSON.stringify({date:D(8),kind:'DEPOSIT',bank_id:bank2,amount:50000})]);
 await as('accounts');
 for(const p of [P,Q])await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[p,D(1),JSON.stringify([{mode:'UPI',amount:30000}])]);
 await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[R,D(8),JSON.stringify([{mode:'UPI',amount:12345}])]);
 await db.query("update lwb_tally_payments set created_at=now()-interval '8 days' where amount=12345");
 await as('admin');
 const r=await imp([row(10,'BANK CHARGES',0,118),
   row(6,'CAM/34802HHR/CASH DEP-Other/06',300000),row(6,'CAM/34802HHR/CASH DEP-Other/06',300000),row(6,'CAM/34801SRY/CASH DEP-Other/06',130500),
   row(1,'UPI/111/UPI/XX11@oksbi/State Bank Of I/A',30000),row(0,'UPI/222/UPI/XX22@okaxis/AXIS BANK/B',30000)]);
 assert.equal(r.matched,0,'nothing is sure: two 30,000s, deposit in 3 pieces');
 bank=bank; const keep=bank; bank=bank2;
 await imp([row(10,'OPENING CHARGES',0,10),row(0,'NEFT-X-SOMEONE ELSE-123456-HDFC',999)]);
 bank=keep;
});

test('preview: split cash deposit, same amount pairs; not in bank only when the statement covers the date',async()=>{
 await as('admin');
 const d=await preview();
 const cash=d.proposals.filter(p=>p.kind==='CASH'),same=d.proposals.filter(p=>p.kind==='SAME');
 assert.equal(cash.length,1);assert.equal(cash[0].id,dep);assert.equal(cash[0].lines.length,3);
 assert.equal(same.length,2);assert.ok(same.every(p=>p.many&&p.lines.length===1&&Number(p.amount)===30000));
 assert.notEqual(same[0].lines[0].id,same[1].lines[0].id,'one line for one entry');
 const miss=d.missing.items.map(m=>Number(m.amount)).sort((a,b)=>a-b);
 assert.deepEqual(miss,[12345,50000],'UPI of 8 days ago (all banks covered) and the Varachha deposit');
 assert.equal(d.banks.length,2);
 // one bank only: the no-bank UPI is still covered by that bank's own scan rule (all banks needed)
 const d1=await preview(bank2);assert.equal(d1.proposals.length,0);
 for(const r of ['manager','driver']){await as(r);await assert.rejects(preview(),/Accounts or Admin only/)}
 await as('accounts');assert.ok((await preview()).proposals.length===3);
});

test('apply: Admin only; ticked ones leave the bank check; no sender learning; undo of a piece puts the whole deposit back',async()=>{
 await as('admin');
 const before=await pending();
 const d=await preview();
 const items=d.proposals.map(p=>({src:p.src,id:p.id,lines:p.lines.map(l=>l.id)}));
 await as('accounts');await assert.rejects(apply(items),/Only Admin/);
 await as('admin');
 const bad=await apply([{src:items[0].src,id:items[0].id,lines:items[1].lines}]);
 assert.equal(bad.done,0);assert.match(bad.errors[0].error,/Amount is not the same|Many bank lines/);
 const r=await apply(items);
 assert.equal(r.done,3);assert.equal(Number(r.amount),790500);
 assert.equal(await pending(),before-3);
 const again=await apply(items);assert.equal(again.done,0,'second time: already matched');
 const L=await list();
 const hows=L.lines.filter(l=>l.status==='MATCHED').map(l=>l.how).sort();
 assert.deepEqual(hows,['PART','PART','SAME','SAME','SPLIT']);
 assert.equal((await owner('select count(*)::int n from lwb_bank_payer_map'))[0].n,0,'equal-amount guesses do not teach the sender memory');
 const part=L.lines.find(l=>l.how==='PART');
 await call('select public.lwb_bank_stmt_undo($1)',[part.id]);
 const L2=await list();
 assert.equal(L2.lines.filter(l=>/CASH DEP/.test(l.narration)&&l.status==='OPEN').length,3);
 assert.equal((await owner("select count(*)::int n from lwb_acc_verify where src='ENTRY' and src_id=$1",[dep]))[0].n,0);
 assert.equal(await pending(),before-2);
 // undo of the first piece works the same way
 const d2=await preview();const c=d2.proposals.find(p=>p.kind==='CASH');
 assert.equal((await apply([{src:c.src,id:c.id,lines:c.lines.map(l=>l.id)}])).done,1);
 const main=(await list()).lines.find(l=>l.how==='SPLIT');
 await call('select public.lwb_bank_stmt_undo($1)',[main.id]);
 assert.equal((await list()).lines.filter(l=>/CASH DEP/.test(l.narration)&&l.status==='OPEN').length,3);
 assert.equal(await pending(),before-2);
});

test('tasks: not in bank for Accounts + Admin with steps, matches to confirm for Admin; both close by themselves',async()=>{
 await db.exec('delete from lwb_tasks');
 const r=(await owner('select public.lwb_task_bank_reco_sync() r'))[0].r;
 assert.equal(r.missing_new,2);assert.equal(r.auto.done,1,'the cash deposit whose machine lines add up is done by itself');assert.equal(r.match,'none');
 const t=await owner("select auto_key,assigned_to,title,checklist from lwb_tasks where status='OPEN' order by auto_key,assigned_to");
 const nf=t.filter(x=>x.auto_key==='BANK_NOT_FOUND');
 assert.deepEqual(nf.map(x=>x.assigned_to).sort(),[ids.admin,ids.accounts].sort());
 assert.match(nf[0].title,/Not in bank statement: 2 entries/);assert.equal(nf[0].checklist.length,2);
 assert.match(nf[0].checklist[0].t,/THIRD PARTY|Cash deposit/);
 assert.equal(t.filter(x=>x.auto_key==='BANK_MATCH_OK').length,0,'nothing left to tick');
 // the missing ones come in the bank (statement upload) / the match is confirmed: tasks close
 await as('admin');
 const d=await preview();if(d.proposals.length)await apply(d.proposals.map(p=>({src:p.src,id:p.id,lines:p.lines.map(l=>l.id)})));
 await imp([row(8,'UPI/999/UPI/XX99@ybl/SBI/Z',12345)]);
 const keep=bank;bank=bank2;await imp([row(7,'CASH DEPOSIT BY SELF',50000)]);bank=keep;
 await db.exec("select set_config('request.jwt.claim.sub','',false)");
 const r2=(await owner('select public.lwb_task_bank_reco_sync() r'))[0].r;
 assert.equal(r2.missing_closed,2);assert.equal(r2.match,'none');
 assert.equal((await owner("select count(*)::int n from lwb_tasks where status='OPEN'"))[0].n,0);
});

test('cash machine took less: the rest is a pending remainder; it goes in with the next deposit or comes back as cash',async()=>{
 await as('admin');
 const keep=bank;bank=bank2;
 const e1=await one('select public.lwb_acc_add_entry($1::jsonb)',[JSON.stringify({date:D(5),kind:'DEPOSIT',bank_id:bank2,amount:200000})]);
 await imp([row(5,'CAM/11111AAA/CASH DEP-Other/05',100000),row(5,'CAM/11111AAA/CASH DEP-Other/05',95000)]);
 let d=await preview(bank2);let c=d.proposals.find(p=>p.id===e1);
 assert.equal(c.kind,'CASH');assert.equal(Number(c.short),5000);assert.equal(Number(c.bank_amount),195000);assert.ok(c.many,'not ticked by itself');
 const it={src:c.src,id:c.id,lines:c.lines.map(l=>l.id)};
 assert.match((await apply([it])).errors[0].error,/Amount is not the same/,'short only when asked');
 assert.equal((await apply([{...it,short:true}])).done,1);
 const rem=await owner("select id,amount,remark,cancelled_at from lwb_acc_entries where ref_no='CDM-SHORT'");
 assert.equal(rem.length,1);assert.equal(Number(rem[0].amount),5000);assert.match(rem[0].remark,/with admin user/);
 assert.equal(Number((await owner('select amount from lwb_acc_entries where id=$1',[e1]))[0].amount),195000);
 assert.ok((await dash()).pending.some(p=>p.id===rem[0].id),'remainder waits for the bank check');
 // next deposit 1,00,000 + the 5,000 remainder go in together: 1,05,000
 const e2=await one('select public.lwb_acc_add_entry($1::jsonb)',[JSON.stringify({date:D(3),kind:'DEPOSIT',bank_id:bank2,amount:100000})]);
 await imp([row(3,'CAM/11111AAA/CASH DEP-Other/03',105000)]);
 d=await preview(bank2);c=d.proposals.find(p=>p.id===e2);
 assert.equal(c.also.id,rem[0].id);
 assert.equal((await apply([{src:c.src,id:c.id,lines:c.lines.map(l=>l.id),also:c.also}])).done,1);
 assert.equal(Number((await owner('select amount from lwb_acc_entries where id=$1',[e2]))[0].amount),105000);
 assert.ok((await owner('select cancelled_at from lwb_acc_entries where id=$1',[rem[0].id]))[0].cancelled_at);
 // another short, then the cash comes back
 const e3=await one('select public.lwb_acc_add_entry($1::jsonb)',[JSON.stringify({date:D(2),kind:'DEPOSIT',bank_id:bank2,amount:50000})]);
 await imp([row(2,'CAM/11111AAA/CASH DEP-Other/02',45000)]);
 d=await preview(bank2);c=d.proposals.find(p=>p.id===e3);
 assert.equal((await apply([{src:c.src,id:c.id,lines:c.lines.map(l=>l.id),short:true}])).done,1);
 const r2=(await owner("select id from lwb_acc_entries where ref_no='CDM-SHORT' and cancelled_at is null"))[0].id;
 await as('accounts');await assert.rejects(one('select public.lwb_bank_short_back($1)',[r2]),/Only Admin/);
 await as('admin');assert.equal(await one('select public.lwb_bank_short_back($1)',[r2]),'BACK');
 assert.ok(!(await dash()).pending.some(p=>p.id===r2));
 bank=keep;
});

test('auto: a staff payment found in the statement is done by itself; same day wins among equal amounts; UPI with UPI',async()=>{
 const A='AUTO PARTY A',B='AUTO PARTY B',C='AUTO PARTY C';
 for(const p of [A,B,C])await db.query("insert into lwb_customer_master values($1)",[p]);
 await as('accounts');
 await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[A,D(5),JSON.stringify([{mode:'UPI',amount:10000}])]);
 await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[B,D(4),JSON.stringify([{mode:'UPI',amount:10000}])]);
 await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[C,D(4),JSON.stringify([{mode:'UPI',amount:7777}])]);
 await as('admin');
 await imp([row(5,'NEFT-HDFCN1-SOMEONE-123-HDFC',10000),row(4,'UPI/444/UPI/XX44@oksbi/SBI/Q',10000),row(5,'UPI/555/UPI/XX55@oksbi/SBI/R',10000),
   row(2,'UPI/777/UPI/XX77@oksbi/SBI/S',7777)]);
 const d=await preview(bank);
 const pa=d.proposals.find(p=>p.party===A),pb=d.proposals.find(p=>p.party===B);
 assert.match(pa.lines[0].narration,/UPI\/555/,'A paid on the 5th: the UPI line of the 5th (not the NEFT of the same day)');
 assert.match(pb.lines[0].narration,/UPI\/444/);
 assert.equal(pa.same_day,true);assert.equal(pa.mode_ok,true);
 await as('manager');await assert.rejects(one('select public.lwb_bank_reco_auto($1)',[bank]),/Accounts or Admin only/);
 await as('admin');
 const r=await one('select public.lwb_bank_reco_auto($1)',[bank]);
 assert.equal(r.done,2);
 const pend=(await dash()).pending.map(p=>p.party);
 assert.ok(!pend.includes(A)&&!pend.includes(B));
 const L=await list();assert.equal(L.lines.find(l=>/NEFT-HDFCN1/.test(l.narration)).status,'OPEN');
});

test('never guess (25 Dec 2026): two parties, one amount, one day = check by hand; own-account RTGS fits a bank deposit; exact cash first; Book warns',async()=>{
 const G1='GUESS PARTY ONE',G2='GUESS PARTY TWO';
 for(const p of [G1,G2])await db.query("insert into lwb_customer_master values($1)",[p]);
 await as('accounts');
 for(const p of [G1,G2])await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[p,D(3),JSON.stringify([{mode:'UPI',amount:20000}])]);
 await as('admin');
 const own=await one('select public.lwb_acc_add_entry($1::jsonb)',[JSON.stringify({date:D(2),kind:'DEPOSIT',bank_id:bank,amount:800000})]);
 const big=await one('select public.lwb_acc_add_entry($1::jsonb)',[JSON.stringify({date:D(1),kind:'DEPOSIT',bank_id:bank,amount:110000})]);
 const exact=await one('select public.lwb_acc_add_entry($1::jsonb)',[JSON.stringify({date:D(1),kind:'DEPOSIT',bank_id:bank,amount:95500})]);
 // an older deposit of each amount (not in this statement): the import's one-of-a-kind matcher leaves both
 for(const [n,a] of [[6,800000],[4,95500]])await one('select public.lwb_acc_add_entry($1::jsonb)',[JSON.stringify({date:D(n),kind:'DEPOSIT',bank_id:bank,amount:a})]);
 const im=await imp([row(3,'UPI/333/UPI/XX33@oksbi/SBI/G',20000),row(2,'RTGS-AANBR2026-LUXURY WRIST BRAND-1003202000005-AANB0000',800000),
   row(1,'CAM/72462SRY/CASH DEP-Other/01',95500),row(1,'INF/INFT/0468/NILKANTH ENTERP',294749)]);
 assert.equal(im.matched,0,'the old one-of-a-kind matcher has two of each amount here');
 const d=await preview(bank);
 const g=d.proposals.filter(p=>p.party===G1||p.party===G2);
 assert.equal(g.length,1,'one line: one proposal');assert.equal(g[0].same_day,true);assert.equal(g[0].clear,false,'two entries of 20,000 that day');
 const o=d.proposals.find(p=>p.id===own);assert.equal(o.kind,'SAME');assert.equal(o.mode_ok,true);assert.equal(o.clear,true);
 const c=d.proposals.find(p=>p.kind==='CASH'&&p.lines.some(l=>/72462SRY/.test(l.narration)));
 assert.equal(c.id,exact,'the exact ₹95,500 deposit gets the ₹95,500 line, not ₹1,10,000 as short');assert.equal(Number(c.short),0);
 assert.ok(!d.proposals.some(p=>p.id===big),'₹1,10,000 has no line of its own');
 const r=await one('select public.lwb_bank_reco_auto($1)',[bank]);
 assert.equal(r.done,2,'own transfer + exact cash; the 20,000 waits');
 const pend=(await dash()).pending;
 assert.ok(pend.some(p=>p.party===G1)&&pend.some(p=>p.party===G2),'neither party is checked by a guess');
 assert.ok(!pend.some(p=>p.id===own)&&!pend.some(p=>p.id===exact));
 // ✍ Book guard: same money already entered (any bank, in the bank or not) / never entered
 const L=(await list()).lines;
 const upi=L.find(l=>/UPI\/333/.test(l.narration)),nil=L.find(l=>/NILKANTH/.test(l.narration));
 const tw=await one('select public.lwb_bank_line_twins($1)',[upi.id]);
 assert.deepEqual(tw.map(t=>t.party).sort(),[G1,G2]);assert.ok(tw.every(t=>t.in_bank===false&&t.mode==='UPI'));
 const rtgs=L.find(l=>/AANBR/.test(l.narration));
 const tw2=await one('select public.lwb_bank_line_twins($1)',[rtgs.id]);assert.equal(tw2.length,2);assert.equal(tw2[0].in_bank,true,'nearest first: the one done in the bank');assert.equal(tw2[1].in_bank,false);
 assert.deepEqual(await one('select public.lwb_bank_line_twins($1)',[nil.id]),[]);
 await as('manager');await assert.rejects(one('select public.lwb_bank_line_twins($1)',[nil.id]),/Accounts or Admin only/);
});

test('all found (28 Dec 2026): three parties, one amount, one day, three lines = all three done; three entries and two lines = all wait',async()=>{
 const P3=['GROUP PARTY ONE','GROUP PARTY TWO','GROUP PARTY THREE'];
 for(const p of P3)await db.query("insert into lwb_customer_master values($1)",[p]);
 await as('accounts');
 for(const p of P3)await one('select public.lwb_party_receive($1,$2,$3::jsonb,null,null)',[p,D(2),JSON.stringify([{mode:'UPI',amount:31000}])]);
 await as('admin');
 await imp([row(2,'UPI/701/UPI/XX71@oksbi/SBI/A',31000),row(2,'UPI/702/UPI/XX72@ybl/HDFC/B',31000)]);
 await as('admin');
 let d=await preview(bank);
 assert.ok(d.proposals.filter(p=>P3.includes(p.party)).every(p=>p.clear===false),'two lines for three entries');
 let r=await one('select public.lwb_bank_reco_auto($1)',[bank]);
 assert.equal((await dash()).pending.filter(p=>P3.includes(p.party)).length,3,'all three wait');
 await imp([row(2,'UPI/703/UPI/XX73@ibl/BOB/C',31000)]);
 d=await preview(bank);
 const g=d.proposals.filter(p=>P3.includes(p.party));
 assert.equal(g.length,3);assert.ok(g.every(p=>p.clear===true),'three lines for three entries');
 assert.equal(new Set(g.map(p=>p.lines[0].id)).size,3,'one line each');
 r=await one('select public.lwb_bank_reco_auto($1)',[bank]);
 assert.equal((await dash()).pending.filter(p=>P3.includes(p.party)).length,0,'all three done');
});

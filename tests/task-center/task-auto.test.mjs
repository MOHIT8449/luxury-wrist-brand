import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// Part 3 (approvals + outstanding -> auto tasks). lwb_task_management_setup.sql + lwb_godown_manager_scope (visibility) + lwb_task_center_setup.sql on PGlite.
const ids={
  admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  godown:'00000000-0000-4000-8000-000000000003',acc:'00000000-0000-4000-8000-000000000004',
  sales:'00000000-0000-4000-8000-000000000005',sales2:'00000000-0000-4000-8000-000000000006',
  driver:'00000000-0000-4000-8000-000000000007'};
const roles={admin:'admin',head:'manager',godown:'warehouse',acc:'accounts',sales:'sales',sales2:'sales',driver:'driver'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id bigserial primary key,bucket_id text,name text);
CREATE FUNCTION storage.foldername(n text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array(n,'/') $$;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_salesmen(user_id uuid primary key,head_id uuid);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
GRANT USAGE ON SCHEMA public, auth, storage TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k].toUpperCase(),'Name '+k]);
await db.query('insert into lwb_salesmen values($1,$2)',[ids.sales,ids.head]);
const rd=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(await rd('lwb_task_management_setup.sql'));
const scope=(await rd('lwb_godown_manager_scope_setup.sql'));
await db.exec(scope.slice(0,scope.indexOf('-- 2, 3, 4'))+'COMMIT;');
const center=await rd('lwb_task_center_setup.sql');
await db.exec(center);
await db.exec(center); // safe to run again
const tree=await rd('lwb_task_tree_setup.sql');
await db.exec(tree);
await db.exec(`
CREATE TABLE public.orders(id uuid primary key default gen_random_uuid(),order_no text,order_date timestamptz default now(),created_at timestamptz default now(),customer_name text,sales_person text,total_amount numeric,status text,created_by uuid);
CREATE TABLE public.sales_returns(id uuid primary key default gen_random_uuid(),order_id uuid,return_no text,total_amount numeric,approval_status text,created_at timestamptz default now());
CREATE TABLE public.lwb_customer_master(id uuid primary key default gen_random_uuid(),customer_name text);
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);
CREATE TABLE public.t_rate(j jsonb); CREATE TABLE public.t_led(entry_date date,customer_name text,debit numeric,credit numeric);
CREATE FUNCTION public.lwb_rate_waiting() RETURNS jsonb LANGUAGE sql AS $$ SELECT coalesce(jsonb_agg(j),'[]') FROM public.t_rate $$;
CREATE FUNCTION public.lwb_bill_change_list(int) RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION public.lwb_hired_rate_list() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"groups":[]}'::jsonb $$;
CREATE FUNCTION public.lwb_acc_dashboard(date,date) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('who',auth.uid(),'pending',jsonb_build_array(jsonb_build_object('src','r','id',1,'amount',5000,'party','Bank A'))) $$;
CREATE FUNCTION public.lwb_office_list_driver_returns(text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION public.lwb_loading_qty_list() RETURNS TABLE(order_id uuid,order_no text,party text,sales_person text,value_diff numeric,loaded_at timestamptz,can_decide boolean) LANGUAGE sql AS $$ SELECT NULL::uuid,NULL,NULL,NULL,NULL::numeric,NULL::timestamptz,false WHERE false $$;
CREATE FUNCTION public.lwb_stx_moves(text,date,date) RETURNS TABLE(id bigint,sku_name text,requested_by uuid,requested_by_name text,requested_at timestamptz,can_decide boolean) LANGUAGE sql AS $$ SELECT NULL::bigint,NULL,NULL::uuid,NULL,NULL::timestamptz,false WHERE false $$;
CREATE FUNCTION public.lwb_labour_extra_list() RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION public.lwb_receipt_edit_asks(text,int) RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION public.lwb_rate_ask_head(p_by uuid,p_party text) RETURNS uuid LANGUAGE sql AS $$
  SELECT coalesce((SELECT head_id FROM public.lwb_salesmen WHERE user_id=p_by),
    (SELECT s.head_id FROM public.lwb_customer_master m JOIN public.lwb_party_salesman a ON a.customer_id=m.id JOIN public.lwb_salesmen s ON s.user_id=a.salesman_id WHERE upper(m.customer_name)=upper(p_party) LIMIT 1)) $$;
CREATE FUNCTION public.lwb_party_ledger_b() RETURNS TABLE(entry_date date,customer_name text,debit numeric,credit numeric) LANGUAGE sql AS $$ SELECT * FROM public.t_led $$;
`);
const links=await rd('lwb_task_auto_links_setup.sql');
await db.exec(links);await db.exec(links);
const rep=await rd('lwb_task_report_setup.sql');await db.exec(rep);await db.exec(rep);
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const today=async()=>(await db.query("select to_char(public.lwb_task_today(),'YYYY-MM-DD') d")).rows[0].d;
const give=async(who,to,extra={})=>{await as(who);
  return (await call('select lwb_task_add($1) ids',[{title:'Collect payment',due_date:await today(),assignees:to.map(k=>ids[k]),...extra}]))[0].ids.map(Number)};
const task=async id=>(await db.query('select * from lwb_tasks where id=$1',[id])).rows[0];


const open=async k=>(await db.query("select assigned_to::text who,title,auto_data,checklist,due_date from lwb_tasks where auto_key=$1 and status in ('OPEN','IN_PROGRESS') order by id",[k])).rows;
const sync=async()=>{await as('');return (await db.query('select lwb_task_auto_sync() r')).rows[0].r};

test('approvals: PO of a salesman goes to his Sales Head, low rate + bank to Admin; closes at 0', async()=>{
  await db.query("insert into orders(order_no,customer_name,sales_person,total_amount,status,created_by) values('LXY-1','Om Sai','Name sales',150000,'pending',$1),('LXY-2','Unknown Party','Nobody',20000,'pending',null)",[ids.sales]);
  await db.query(`insert into t_rate values('{"order_id":"x1","order_no":"LXY-9","party":"Ravi","sales_person":"Name sales","can_approve":true,"lines":[{"qty":10,"rate":390}]}')`);
  const r=await sync();
  assert.deepEqual(r.approvals.errors,[]);
  const po=await open('APPR_po');
  assert.equal(po.length,2);
  const h=po.find(t=>t.who===ids.head);assert.match(h.title,/New order approval: 1 waiting · ₹1.50 L/);
  assert.equal(po.find(t=>t.who===ids.admin).auto_data.count,1);
  const rate=await open('APPR_rate');assert.equal(rate[0].who,ids.admin);assert.equal(rate[0].auto_data.amount,3900);
  const bank=await open('APPR_bank');assert.equal(bank[0].who,ids.admin);
  assert.equal((await db.query("select current_setting('request.jwt.claim.sub',true) s")).rows[0].s,'');  // not left as Admin
  await db.query("update orders set status='approved' where order_no='LXY-1'");
  await sync();
  assert.equal((await open('APPR_po')).length,1);
  const c=(await db.query("select closed_by_name from lwb_tasks where auto_key='APPR_po' and assigned_to=$1",[ids.head])).rows[0];
  assert.equal(c.closed_by_name,'System');
  await sync(); // runs again without new tasks
  assert.equal((await db.query("select count(*)::int n from lwb_tasks where auto_key='APPR_po' and assigned_to=$1",[ids.head])).rows[0].n,1);
});

test('outstanding: party due -> Sales Head task with parties as steps; paid party ticked; no head -> Admin', async()=>{
  const m=(await db.query("insert into lwb_customer_master(customer_name) values('OM SAI'),('NO HEAD CO') returning id")).rows;
  await db.query('insert into lwb_party_salesman values($1,$2)',[m[0].id,ids.sales]);
  const d=await today();
  await db.query("insert into t_led values(($1::date-40),'Om Sai',80000,0),(($1::date-5),'Om Sai',20000,0),(($1::date-3),'No Head Co',5000,0)",[d]);
  await sync();
  let t=(await open('OUTSTANDING'))[0];
  assert.equal(t.who,ids.head);assert.match(t.title,/Collect payment: 1 parties · ₹1.00 L due/);
  assert.match(t.checklist[0].t,/^OM SAI · ₹1.00 L · 40 d · Name sales/);
  assert.equal(t.auto_data.over30,100000);
  assert.equal((await open('OUTSTANDING_NOHEAD'))[0].who,ids.admin);
  await db.query("insert into t_led values($1::date,'Om Sai',0,100000)",[d]);
  await sync();
  assert.equal((await open('OUTSTANDING')).length,0);
  const done=(await db.query("select checklist,status from lwb_tasks where auto_key='OUTSTANDING' order by id desc limit 1")).rows[0];
  assert.equal(done.status,'DONE');assert.equal(done.checklist[0].d,true);assert.match(done.checklist[0].t,/paid ✓/);
});

test('sync now: any task login, once in 3 minutes', async()=>{
  await as('sales');
  const r=(await call('select lwb_task_auto_sync_now() r'))[0].r;
  assert.equal(r.skipped,true);
  await as('');
  await assert.rejects(call('select lwb_task_auto_sync()'),/permission denied/);
});

test('reporting: Sales Head takes all drivers at 6 PM; task 1 h before; send -> done; boss summary at 6', async()=>{
  await as('head');
  await assert.rejects(call('select lwb_report_plan_save($1)',[{boss_id:ids.admin,who:'ROLE',roles:['driver']}]),/only for yourself/);
  const id=Number((await call('select lwb_report_plan_save($1) id',[{who:'ROLE',roles:['driver'],at_time:'18:00'}]))[0].id);
  await as('admin');
  const pid=Number((await call('select lwb_report_plan_save($1) id',[{boss_id:ids.admin,who:'NAMES',people:[ids.acc,ids.head],every:'DAILY',at_time:'18:00',questions:['Done today?','Problem?']}]))[0].id);
  const d=await today();
  const at=h=>new Date(d+'T'+h+':00+05:30').toISOString();
  await as('');
  assert.equal((await db.query('select lwb_task_report_tick($1) r',[at('16:30')])).rows[0].r.made,0);
  assert.equal((await db.query('select lwb_task_report_tick($1) r',[at('17:05')])).rows[0].r.made,3);
  assert.equal((await db.query('select lwb_task_report_tick($1) r',[at('17:20')])).rows[0].r.made,0); // once a day
  const t=(await db.query("select id,title from lwb_tasks where auto_key=$1 and assigned_to=$2",['REPORT_'+id,ids.driver])).rows[0];
  assert.match(t.title,/Daily report for Name head · by 6:00 PM/);
  await as('sales');
  await assert.rejects(call('select lwb_task_report_send($1,$2)',[t.id,['x']]),/Report not found/);
  await as('driver');
  await assert.rejects(call('select lwb_task_report_send($1,$2)',[t.id,['']]),/first question/);
  const f=(await call('select lwb_task_report_form($1) f',[t.id]))[0].f;assert.equal(f.questions.length,3);
  await call('select lwb_task_report_send($1,$2)',[t.id,['Delivered 6 parties','','Route 2']]);
  assert.equal((await task(t.id)).status,'DONE');
  await as('');
  const r=(await db.query('select lwb_task_report_tick($1) r',[at('18:05')])).rows[0].r;assert.equal(r.told,2);
  const b=(await db.query("select title,message from erp_notifications where user_id=$1 and notification_type='TASK_REPORT' order by id desc limit 1",[ids.head])).rows[0];
  assert.match(b.title,/1 \/ 1 sent/);
  const ba=(await db.query("select message from erp_notifications where user_id=$1 and notification_type='TASK_REPORT' order by id desc limit 1",[ids.admin])).rows[0];
  assert.match(ba.message,/Not sent: Name acc, Name head/);
  await as('head');
  const day=(await call('select lwb_task_report_day($1) d',[id]))[0].d;
  assert.equal(day.rows[0].answers[0],'Delivered 6 parties');assert.equal(day.rows[0].auto.done,0);
  assert.equal((await call('select lwb_task_report_plans() p'))[0].p.length,1);
  await as('admin');
  assert.equal((await call('select lwb_task_report_plans() p'))[0].p.length,2);
  await call('select lwb_report_plan_delete($1)',[pid]);
  assert.equal((await db.query("select count(*)::int n from lwb_tasks where auto_key=$1 and status='OPEN'",['REPORT_'+pid])).rows[0].n,0);
});

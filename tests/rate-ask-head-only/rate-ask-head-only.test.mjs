import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_rate_ask_head_only_setup.sql: a salesman's lower rate ask rings only his own Sales Head; Admin gets a quiet bell.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',head2:'00000000-0000-4000-8000-000000000003',
  sales:'00000000-0000-4000-8000-000000000004',lone:'00000000-0000-4000-8000-000000000005'};
const roles={admin:'admin',head:'manager',head2:'manager',sales:'sales',lone:'sales'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_companies(id uuid default gen_random_uuid() primary key,name text,pack_unit text);
CREATE TABLE public.lwb_user_companies(user_id uuid,company_id uuid);
CREATE TABLE public.sku_master(sku_name text,company_id uuid,cases_per_pallet integer);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,transportation text,order_date timestamptz default now(),
  customer_name text,sales_person text,status text,total_qty numeric,total_amount numeric,total_weight numeric,created_by uuid,approved_by uuid,approved_at timestamptz);
CREATE TABLE public.order_items(id uuid default gen_random_uuid() primary key,order_id uuid,sku_name text,ordered_qty numeric,ordered_pallet_qty integer,
  cases_per_pallet_snapshot integer,approved_qty numeric,loaded_qty numeric default 0,rate numeric,amount numeric);
CREATE TABLE public.dispatch_assignments(order_id uuid);
CREATE TABLE public.lwb_customer_master(id uuid default gen_random_uuid() primary key,customer_name text,mobile text,billing_address text,city text,pincode text,is_active boolean);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE TABLE public.lwb_tasks(id bigserial primary key,title text,details text,due_date date,priority text,status text default 'OPEN',assigned_to uuid,
  assigned_to_name text,assigned_to_role text,assigned_by uuid,assigned_by_name text,assigned_by_role text,last_activity_at timestamptz default now(),
  done_at timestamptz,closed_by uuid);
CREATE TABLE public.lwb_salesmen(user_id uuid primary key,kind text default 'FIELD',area text,head_id uuid);
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);
CREATE TABLE public.lwb_target_focus(id bigserial primary key,focus_date date,salesman_id uuid,party_name text);
CREATE FUNCTION public.lwb_my_companies() RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT NULL::uuid[] $$;
CREATE FUNCTION public.lwb_company_ok(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT, UPDATE ON public.lwb_customer_master TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.order_items, public.orders TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k],k.toUpperCase()]);
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
for(const f of ['lwb_quick_slip_setup.sql','lwb_rate_scheme_setup.sql','lwb_order_rates_setup.sql','lwb_rajni_rate_limit_setup.sql','lwb_cc_rate_limit_setup.sql',
  'lwb_rate_check_setup.sql','lwb_rate_slabs_setup.sql','lwb_party_slab_setup.sql','lwb_party_rate_offer_setup.sql','lwb_party_rate_offer_dates_setup.sql','lwb_party_rate_roi_setup.sql'])await db.exec(await read(f));
// Live today: the 4 old rule slabs (Shree Jagdish, Self pickup, Below 3 ton, 3 & 4 ton = Base).
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]])}
async function run(who,q,params){await as(who);await db.exec('SET ROLE authenticated');try{return await db.query(q,params)}finally{await db.exec('RESET ROLE')}}

await db.exec(await read('lwb_party_grade_setup.sql'));
await db.query('insert into lwb_salesmen(user_id,head_id) values($1,$2),($3,null)',[ids.sales,ids.head,ids.lone]);
await db.query(`insert into lwb_customer_master(customer_name) values('H M TRADERS'),('RAM STORES')`);
const ask=async(who,no,party)=>{
  const [o]=(await run(who,`insert into orders(order_no,customer_name,status,created_by,total_amount) values($1,$2,'pending_approval',$3,4000) returning id`,[no,party,ids[who]])).rows.map(r=>r.id);
  await as(who);await db.exec('BEGIN; SET LOCAL ROLE authenticated');
  await db.query(`insert into order_items(order_id,sku_name,ordered_qty,rate,amount,asked_rate,ask_note) values($1,'250ML SODA',20,200,4000,195,'please change rate')`,[o]);
  await db.exec('COMMIT');return o};
const open=async no=>(await db.query(`select assigned_to,priority,status from lwb_tasks where title like $1 order by assigned_to`,['%'+no])).rows;

test('old setup sent the siren to every Admin + Sales Head; the fix cancels the wrong ones', async()=>{
  await ask('sales','LXY-01','H M TRADERS');
  assert.deepEqual((await open('LXY-01')).map(t=>t.assigned_to),[ids.admin,ids.head,ids.head2]);
  const fix=await read('lwb_rate_ask_head_only_setup.sql');
  await db.exec(fix);await db.exec(fix); // safe to run again
  assert.deepEqual((await open('LXY-01')).map(t=>[t.assigned_to,t.status]),[[ids.admin,'CANCELLED'],[ids.head,'OPEN'],[ids.head2,'CANCELLED']]);
  assert.deepEqual((await db.query(`select user_id from erp_notifications where notification_type='RATE_ASK' and is_read=false`)).rows.map(r=>r.user_id),[ids.head]);
});

test('new ask: siren task + bell only for his own Sales Head, Admin a quiet info bell, other head nothing', async()=>{
  await ask('sales','LXY-02','H M TRADERS');
  assert.deepEqual((await open('LXY-02')).map(t=>[t.assigned_to,t.priority]),[[ids.head,'URGENT']]);
  const b=(await db.query(`select user_id,notification_type t,title,message from erp_notifications where order_id=(select id from orders where order_no='LXY-02') order by user_id`)).rows;
  assert.deepEqual(b.map(x=>[x.user_id,x.t]),[[ids.admin,'RATE_ASK_INFO'],[ids.head,'RATE_ASK']]);
  assert.match(b[0].title,/^Approval aaya: Lower rate asked: H M TRADERS · LXY-02/);
  assert.match(b[0].message,/^Sent to HEAD \(Sales Head\)\. Approve if you want/);
});

test('list + decide: other Sales Head can not see or approve; own head and Admin can', async()=>{
  const l2=(await run('head2','select lwb_rate_ask_list() l')).rows[0].l;
  assert.equal(l2.filter(x=>x.party==='H M TRADERS').length,0);
  const l1=(await run('head','select lwb_rate_ask_list() l')).rows[0].l;
  const la=(await run('admin','select lwb_rate_ask_list() l')).rows[0].l;
  assert.equal(l1.filter(x=>x.status==='PENDING').length,2);
  assert.equal(la.filter(x=>x.status==='PENDING').length,2);
  const id=l1.find(x=>x.order_no==='LXY-02').id;
  await assert.rejects(run('head2','select lwb_rate_ask_decide($1,true,false)',[id]),/another Sales Head/);
  await run('admin','select lwb_rate_ask_decide($1,true,false)',[id]);
  assert.deepEqual((await open('LXY-02')).map(t=>t.status),['DONE']);
  assert.equal((await db.query(`select count(*)::int n from erp_notifications where notification_type in ('RATE_ASK','RATE_ASK_INFO') and is_read=false and order_id=(select id from orders where order_no='LXY-02')`)).rows[0].n,0);
});

test('no Sales Head set: Admin gets a NORMAL task (no siren), every head may see it', async()=>{
  await ask('lone','LXY-03','RAM STORES');
  assert.deepEqual((await open('LXY-03')).map(t=>[t.assigned_to,t.priority]),[[ids.admin,'NORMAL']]);
  const l2=(await run('head2','select lwb_rate_ask_list() l')).rows[0].l;
  assert.equal(l2.filter(x=>x.order_no==='LXY-03').length,1);
});

test('party salesman head is used when the asker has no head', async()=>{
  const [c]=(await db.query(`select id from lwb_customer_master where customer_name='RAM STORES'`)).rows;
  await db.query('insert into lwb_party_salesman values($1,$2)',[c.id,ids.sales]);
  await ask('lone','LXY-04','RAM STORES');
  assert.deepEqual((await open('LXY-04')).map(t=>[t.assigned_to,t.priority]),[[ids.head,'URGENT']]);
});

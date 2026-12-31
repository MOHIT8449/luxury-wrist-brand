import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_grade_rates_only_setup.sql (Mohit, 31 Dec 2026) on an empty PGlite database, on top of the files it needs. Rates and parties are made up.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  sales:'00000000-0000-4000-8000-000000000004',rajni:'00000000-0000-4000-8000-000000000005',third:'00000000-0000-4000-8000-000000000006'};
const roles={admin:'admin',head:'manager',sales:'sales',rajni:'manager',third:'manager'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_companies(id uuid default gen_random_uuid() primary key,name text,pack_unit text);
CREATE TABLE public.lwb_user_companies(user_id uuid,company_id uuid);
CREATE TABLE public.sku_master(sku_name text,company_id uuid,cases_per_pallet integer,category text);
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
  'lwb_rate_check_setup.sql','lwb_rate_slabs_setup.sql','lwb_party_slab_setup.sql','lwb_party_rate_offer_setup.sql','lwb_party_rate_offer_dates_setup.sql','lwb_party_rate_roi_setup.sql',
  'lwb_party_grade_setup.sql','lwb_party_offer_grade_setup.sql','lwb_party_offer_reset_setup.sql','lwb_grade_roi_setup.sql','lwb_mepd_scheme_setup.sql','lwb_pack_terms_setup.sql','lwb_profit_view_setup.sql','lwb_profit_breakdown_setup.sql','lwb_roi_when_used_setup.sql','lwb_rate_card_setup.sql','lwb_rate_card_perm_setup.sql'])await db.exec(await read(f));
const one=async(q,p)=>(await db.query(q,p)).rows[0];
async function run(who,q,params){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);await db.exec('SET ROLE authenticated');try{return (await db.query(q,params)).rows}finally{await db.exec('RESET ROLE')}}

await db.exec(`CREATE TABLE IF NOT EXISTS public.lwb_salesmen(user_id uuid primary key,kind text default 'FIELD',area text,head_id uuid);
CREATE TABLE IF NOT EXISTS public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);
ALTER TABLE public.lwb_rate_packs ADD COLUMN IF NOT EXISTS mrp numeric;`);
await db.exec(await read('lwb_rate_ask_head_only_setup.sql'));
const sql=await read('lwb_rate_ask_party_rate_setup.sql');await db.exec(sql);await db.exec(sql);   // safe to run again
// What the live database has today and this file needs: channel of an offer, brands, tasks.
const fn=async(f,name)=>{const t=await read(f),m=t.match(new RegExp('CREATE OR REPLACE FUNCTION public\\.'+name+'\\([\\s\\S]*?AS (\\$\\w*\\$)[\\s\\S]*?\\1;'));if(!m)throw Error(name);await db.exec(m[0])};
await db.exec(`ALTER TABLE lwb_party_rate_offers ADD COLUMN IF NOT EXISTS channel text;DROP FUNCTION IF EXISTS public.lwb_party_offer_rate_rows(text,uuid) CASCADE;DROP FUNCTION IF EXISTS public.lwb_party_offer_rates(text,uuid);
ALTER TABLE lwb_customer_master ADD COLUMN IF NOT EXISTS brand_ids uuid[],ADD COLUMN IF NOT EXISTS is_cash_sale boolean,ADD COLUMN IF NOT EXISTS merged_into uuid;
ALTER TABLE lwb_tasks ADD COLUMN IF NOT EXISTS batch_id bigint,ADD COLUMN IF NOT EXISTS auto_key text,ADD COLUMN IF NOT EXISTS auto_data jsonb,ADD COLUMN IF NOT EXISTS checklist jsonb,ADD COLUMN IF NOT EXISTS allow_pass boolean,
  ADD COLUMN IF NOT EXISTS link_type text,ADD COLUMN IF NOT EXISTS link_id text,ADD COLUMN IF NOT EXISTS link_label text,ADD COLUMN IF NOT EXISTS reminded_on date,ADD COLUMN IF NOT EXISTS closed_by_name text;
ALTER TABLE lwb_tasks ADD CHECK (priority IN ('NORMAL','URGENT'));
CREATE SEQUENCE IF NOT EXISTS lwb_task_batch_seq;CREATE TABLE IF NOT EXISTS lwb_task_updates(id bigserial,task_id bigint,body text,by_user uuid,by_name text,status_after text);
INSERT INTO lwb_companies(name) VALUES('COCA-COLA'),('RAJNIGANDHA');`);
for(const [f,k] of [['lwb_direct_dispatch_setup.sql','lwb_is_direct'],['lwb_direct_dispatch_setup.sql','lwb_party_offer_rate_rows'],['lwb_direct_dispatch_setup.sql','lwb_party_offer_rates'],
  ['lwb_task_management_setup.sql','lwb_task_notify'],['lwb_task_auto_links_setup.sql','lwb_task_auto_put'],['lwb_party_brand_grade_task_setup.sql','lwb_party_brand_ids'],['lwb_party_brand_grade_task_setup.sql','lwb_party_brand_grade_save']])await fn(f,k);
const code=async n=>(await one('select code from lwb_rate_slabs where name=$1',[n])).code,A=await code('A'),B=await code('B'),C=await code('C');
const P={};for(const [k,name,list] of [['csd','T250 CSD',450],['water','T1L WATER',180]])P[k]=(await one(`insert into lwb_rate_packs(sort_no,pack_name,slab3_rate,gr,oms,case_config,active) values(1,$1,$2,600,30,24,true) returning id`,[name,list])).id;
await db.query(`insert into lwb_rate_pack_skus(sku_key,pack_id) values('T250 COLA',$1),('T250 LEMON',$1),('T1L',$2)`,[P.csd,P.water]);
for(const [p,c,r] of [['csd',A,440],['csd',B,445],['csd',C,450],['water',B,175]])await db.query('insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,$2,$3)',[P[p],c,r]);
{const p=(await one(`insert into lwb_rate_packs(sort_no,pack_name,slab3_rate,gr,oms,case_config,active) values(3,'T NO LIST',0,600,30,24,true) returning id`)).id;await db.query('insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,$2,300)',[p,C])}
const party=async(name,g,o={})=>(await one(`insert into lwb_customer_master(customer_name,is_active,rate_slab_code,rate_slab_at,is_cash_sale,brand_ids) values($1,true,$2,now(),$3,(select array_agg(id) from lwb_companies where name=any($4))) returning id`,[name,g,!!o.cash,o.brands||[]])).id;
const id={b:await party('B PARTY',B),a:await party('A PARTY',A),coke:await party('COKE NO GRADE',null,{brands:['COCA-COLA']}),raj:await party('RAJ ONLY',null,{brands:['RAJNIGANDHA']}),buys:await party('RAJ BUYS COKE',null,{brands:['RAJNIGANDHA']}),cash:await party('CASH SALE',null,{cash:true})};
const o=(await one(`insert into orders(order_no,customer_name,status) values('T-1','raj buys coke','delivered') returning id`)).id;await db.query(`insert into order_items(order_id,sku_name,ordered_qty,rate) values($1,'T1L',5,180)`,[o]);
const give=(who,name,lines,x={})=>run(who,'select lwb_party_rate_offer_save($1) j',[JSON.stringify({party_name:name,offer_type:'CONTINUOUS',lines,...x})]);
const own=async name=>Object.fromEntries((await run('admin','select lwb_party_offer_rates($1) j',[name]))[0].j.rates.map(r=>[r.sku_key,Number(r.rate)]));
const grade=(p,c,r)=>db.query('update lwb_rate_slab_rates set rate=$3 where pack_id=$1 and code=$2',[P[p],c,r]);
const tasks=k=>db.query(`select assigned_to_role r,title t,status s,details d from lwb_tasks where auto_key like $1 order by id`,[k]).then(r=>r.rows);
await give('head','B PARTY',[{item:'T250 CSD',rate:430},{item:'T1L WATER',rate:170}]);await give('head','A PARTY',[{item:'T250 CSD',rate:431}]);
const sql2=await read('lwb_grade_rates_only_setup.sql');await db.exec(sql2);await db.exec(sql2);   // safe to run again

test('a pack without a list rate takes the grade C rate; the others keep theirs',async()=>{
  assert.deepEqual((await db.query("select pack_name p,slab3_rate::int r from lwb_rate_packs where pack_name in ('T250 CSD','T1L WATER','T NO LIST') order by 1")).rows,[{p:'T NO LIST',r:300},{p:'T1L WATER',r:180},{p:'T250 CSD',r:450}])});
test('old rules off, own grade whatever the weight or transport',async()=>{
  assert.deepEqual((await db.query("select name from lwb_rate_slabs where kind='rule' and active")).rows,[{name:'LIST RATE'}]);
  for(const [t,kg] of [['DELIVERY',100],['SELF PICKUP',900],['DIRECT VEHICLE',9000]])for(const [n,g] of [['B PARTY','B'],['A PARTY','A']])
    assert.equal((await one('select (lwb_rate_slab_pick($1,$2,$3,0)).name n',[n,t,kg])).n,g);
  assert.deepEqual(await own('B PARTY'),{'T250 CSD':430,'T250 COLA':430,'T250 LEMON':430,'T1L WATER':170,'T1L':170})});   // nothing ends just by this file
test('grade rate changed: own rate of that grade ends for that pack only; the same rate saved again ends nothing',async()=>{
  await grade('csd',B,445);assert.equal((await own('B PARTY'))['T250 COLA'],430);
  await grade('csd',B,448);assert.deepEqual(await own('B PARTY'),{'T1L WATER':170,'T1L':170});assert.equal((await own('A PARTY'))['T250 COLA'],431);
  const l=(await run('admin',`select lwb_party_rate_offer_list(30,'B PARTY') j`))[0].j[0];assert.equal(l.state,'RUNNING');assert.deepEqual(l.lines.map(x=>[x.item,Number(x.rate),!!x.ended_at]),[['T250 CSD',430,true],['T1L WATER',170,false]]);
  assert.deepEqual((await run('admin','select lwb_pack_party_rates($1) j',[[P.csd]]))[0].j.map(x=>x.party),['A PARTY']);
  await grade('water',B,176);assert.deepEqual(await own('B PARTY'),{});
  assert.deepEqual(await one(`select status,cancel_note from lwb_party_rate_offers where party_name='B PARTY'`),{status:'CANCELLED',cancel_note:'Ended: new grade rate'})});
test('₹5 less given after the change is used, until the next change; a rate that starts later is not ended',async()=>{
  await give('head','B PARTY',[{item:'T250 CSD',grade:B,diff:-5,rate:0}]);assert.equal((await own('B PARTY'))['T250 LEMON'],443);
  const later=(await one(`select (now() at time zone 'Asia/Kolkata')::date+5 d`)).d.toISOString().slice(0,10);
  await give('head','A PARTY',[{item:'T250 CSD',grade:A,diff:-2,rate:0}],{valid_from:later});
  await grade('csd',B,452);assert.deepEqual(await own('B PARTY'),{});
  await grade('csd',A,444);assert.deepEqual(await own('A PARTY'),{});
  assert.equal(Number((await one(`select l.rate from lwb_party_rate_offer_lines l join lwb_party_rate_offers o on o.id=l.offer_id where o.party_name='A PARTY' and l.ended_at is null`)).rate),442)});
test('party without a grade: one open task for Admin and each Sales Head, closed by itself',async()=>{
  let t=await tasks('PARTY_GRADE_NEED');assert.deepEqual(t.map(x=>x.r).sort(),['admin','manager','manager','manager']);
  for(const x of t){assert.equal(x.t,'Set the grade of 2 parties');assert.match(x.d,/• COKE NO GRADE\n• RAJ BUYS COKE$/)}
  assert.equal((await run('sales','select lwb_party_grade_ask($1) r',[id.raj]))[0].r,true);assert.equal((await run('sales','select lwb_party_grade_ask($1) r',[id.b]))[0].r,false);assert.equal((await run('sales','select lwb_party_grade_ask($1) r',[id.cash]))[0].r,false);
  t=await tasks('PARTY_GRADE_NEED');assert.equal(t.length,4);assert.equal(t[0].t,'Set the grade of 3 parties');
  await assert.rejects(run('sales','select lwb_party_grade_need()'),/Only Admin or Sales Head/);await assert.rejects(run('sales','select lwb_party_grade_give($1,$2)',[id.raj,B]),/Only Admin or Sales Head/);await assert.rejects(run('sales','select * from lwb_party_grade_asks'),/permission denied/);
  const n=(await run('head','select lwb_party_grade_need() j'))[0].j;assert.deepEqual(n.parties.map(x=>x.name),['COKE NO GRADE','RAJ BUYS COKE','RAJ ONLY']);assert.ok(n.parties[1].last_order);assert.ok(n.grades.length>=6);
  assert.equal((await run('head','select lwb_party_grade_give($1,$2) r',[id.coke,B]))[0].r,2);await run('admin','select lwb_party_grade_give($1,$2)',[id.buys,C]);await run('admin','select lwb_party_grade_give($1,$2)',[id.raj,C]);
  assert.deepEqual((await one('select rate_slab_code c,cardinality(brand_ids) n from lwb_customer_master where id=$1',[id.buys])),{c:C,n:2});
  t=await tasks('PARTY_GRADE_NEED');assert.deepEqual(t.map(x=>x.s),['DONE','DONE','DONE','DONE']);
  await db.query('select lwb_party_grade_task_sync()');assert.equal((await tasks('PARTY_GRADE_NEED')).length,4)});
test('monthly task: Admin only, once a month, on the 1st (2nd or 3rd when missed)',async()=>{
  const f=(await read('lwb_grade_rates_only_setup.sql')).match(/CREATE OR REPLACE FUNCTION public\.lwb_rate_month_task\(\)[\s\S]*?\$fn\$;/)[0];
  const on=async d=>{await db.exec(f.replace("(now() AT TIME ZONE 'Asia/Kolkata')::date",`DATE '${d}'`));return (await one('select lwb_rate_month_task() n')).n};
  await db.exec("delete from lwb_tasks where auto_key like 'RATE_LIST%'");
  assert.equal(await on('2027-01-01'),1);assert.equal(await on('2027-01-02'),0);assert.equal(await on('2027-01-15'),0);
  await db.exec("update lwb_tasks set status='DONE' where auto_key='RATE_LIST_2027_01'");assert.equal(await on('2027-01-03'),0);assert.equal(await on('2027-02-02'),1);
  const t=await tasks('RATE_LIST%');assert.deepEqual(t.map(x=>[x.r,x.t]),[['admin','New grade-wise rate list: January 2027'],['admin','New grade-wise rate list: February 2027']]);
  await assert.rejects(run('sales','select lwb_rate_month_task()'),/permission denied/)});

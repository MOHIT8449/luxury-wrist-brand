import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_roi_when_used_setup.sql (Mohit, 23 Dec 2026) on an empty PGlite database, on top of the files it needs. Rates are made up.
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

// Approved rate request = the party's rate until the scheme / grade rate changes; Rate card From / Till date (29 Dec 2026).
await db.exec(`CREATE TABLE IF NOT EXISTS public.lwb_salesmen(user_id uuid primary key,kind text default 'FIELD',area text,head_id uuid);
CREATE TABLE IF NOT EXISTS public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);
ALTER TABLE public.lwb_rate_packs ADD COLUMN IF NOT EXISTS mrp numeric;`);
await db.exec(await read('lwb_rate_ask_head_only_setup.sql'));
const sql=await read('lwb_rate_ask_party_rate_setup.sql');await db.exec(sql);await db.exec(sql);   // safe to run again
const pack=(await one(`insert into lwb_rate_packs(sort_no,pack_name,slab3_rate,gr,oms,case_config,active) values(1,'T250 CSD',450,600,30,24,true) returning id`)).id;
const other=(await one(`insert into lwb_rate_packs(sort_no,pack_name,slab3_rate,gr,oms,case_config,active) values(2,'T1L WATER',180,250,5,12,true) returning id`)).id;
await db.query(`insert into lwb_rate_pack_skus(sku_key,pack_id) values('T250 COLA',$1),('T250 LEMON',$1),('T1L',$2)`,[pack,other]);
const [gA,gB]=(await db.query(`select code from lwb_rate_slabs where kind='grade' and active order by sort_no limit 2`)).rows.map(r=>r.code);
for(const [p,c,r] of [[pack,gA,445],[pack,gB,455],[other,gA,180]])await db.query(`insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,$2,$3) on conflict(pack_id,code) do update set rate=excluded.rate`,[p,c,r]);
await db.query(`insert into lwb_customer_master(customer_name,is_active,rate_slab_code,rate_slab_at) values('TEST PARTY',true,$1,now())`,[gA]);
let n=0;
async function approve(sku,fixed,asked,keep=true){
  const o=(await one(`insert into orders(order_no,customer_name,status,created_by) values($1,'TEST PARTY','pending',$2) returning id`,['T-'+(++n),ids.sales])).id;
  const i=(await one(`insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate,asked_rate,ask_note) values($1,$2,10,10,$3,$4,'please change') returning id`,[o,sku,fixed,asked])).id;
  await run('admin','select lwb_rate_ask_decide($1,true,$2)',[i,keep]);return i}
const offer=async sku=>{const r=(await run('sales',`select lwb_party_offer_rates('TEST PARTY') j`))[0].j.rates.find(x=>x.sku_key===sku);return r?Number(r.rate):null};

test('approved rate is the next order rate for every flavour of the pack; Only this PO is not',async()=>{
  await approve('T250 COLA',445,440,false);assert.equal(await offer('T250 COLA'),null);
  await approve('T250 COLA',445,442);assert.equal(await offer('T250 COLA'),442);assert.equal(await offer('T250 LEMON'),442);assert.equal(await offer('T1L'),null)});
test('same grade rate saved again, another grade or another pack: the approved rate stays',async()=>{
  await db.query(`update lwb_rate_slab_rates set rate=445 where pack_id=$1 and code=$2`,[pack,gA]);
  await db.query(`update lwb_rate_slab_rates set rate=460 where pack_id=$1 and code=$2`,[pack,gB]);
  await db.query(`update lwb_rate_packs set oms=6 where id=$1`,[other]);
  await db.query(`update lwb_rate_packs set slab3_rate=451,oms=30 where id=$1`,[pack]);assert.equal(await offer('T250 COLA'),442)});
test('OMS 30 to 35: back to the grade rate; approved again after that: counts again; new grade rate ends it too',async()=>{
  const g=(await run('admin','select lwb_pack_party_rates($1) j',[[pack]]))[0].j;assert.deepEqual(g.map(x=>[x.party,x.asked]),[['TEST PARTY',true]]);
  await db.query(`update lwb_rate_packs set oms=35 where id=$1`,[pack]);assert.equal(await offer('T250 COLA'),null);
  const c=await one(`select status,cancel_note from lwb_party_rate_offers order by id desc limit 1`);assert.deepEqual(c,{status:'CANCELLED',cancel_note:'Ended: company scheme changed'});
  await approve('T250 COLA',445,441);assert.equal(await offer('T250 COLA'),441);
  await run('admin','select lwb_grade_rates_change($1)',[JSON.stringify([{pack_id:pack,code:gA,rate:438}])]);assert.equal(await offer('T250 COLA'),null)});
test('Rate card dates: Till day counts, future From waits, wrong dates refused; a typed rate does not end with the scheme',async()=>{
  const day=k=>new Date(Date.now()+5.5*3600e3+k*864e5).toISOString().slice(0,10);
  const save=x=>run('admin','select lwb_rate_card_save($1) r',[JSON.stringify({party_name:'TEST PARTY',lines:[{item:'T250 CSD',rate:430}],...x})]);
  await assert.rejects(save({valid_from:day(-1)}),/before today/);await assert.rejects(save({valid_from:day(2),valid_to:day(1)}),/before the From/);
  await save({valid_from:day(1),valid_to:day(5)});assert.equal(await offer('T250 COLA'),null);
  await save({valid_from:day(0),valid_to:day(0)});assert.equal(await offer('T250 COLA'),430);
  const o=await one(`select offer_type t,valid_to::text v from lwb_party_rate_offers order by id desc limit 1`);assert.deepEqual(o,{t:'DATED',v:day(0)});
  await db.query(`update lwb_rate_packs set oms=40 where id=$1`,[pack]);assert.equal(await offer('T250 COLA'),430);
  await db.query(`update lwb_party_rate_offers set valid_from=valid_from-3,valid_to=valid_to-1 where offer_type='DATED' and valid_to=$1`,[day(0)]);assert.equal(await offer('T250 COLA'),null);
  await save({});assert.equal((await one(`select offer_type t from lwb_party_rate_offers order by id desc limit 1`)).t,'CONTINUOUS')});
test('100th offer of a day gets its own number',async()=>{
  const d=(await one(`select to_char(lwb_party_rate_today(),'DDMM') d`)).d;await db.exec(`delete from lwb_party_rate_offers`);
  for(let i=1;i<=99;i++)await db.query(`insert into lwb_party_rate_offers(offer_no,party_name,party_key,valid_from) values($1,'X','X',current_date)`,['RO-'+d+'-'+String(i).padStart(2,'0')]);
  await approve('T250 COLA',438,430);assert.equal((await one(`select offer_no n from lwb_party_rate_offers order by id desc limit 1`)).n,'RO-'+d+'-100');
  await db.exec(`delete from lwb_party_rate_offers`)});
test('requests approved earlier: newest per pack becomes the party rate, once; not after a scheme change or when not lower',async()=>{
  await db.exec(`CREATE TABLE IF NOT EXISTS public.lwb_change_log(id bigserial primary key,changed_at timestamptz default now(),table_name text,action text,row_id text,changes jsonb)`);
  await db.exec(`update order_items set ask_status='REJECTED'`);
  await approve('T250 COLA',438,432,false);await approve('T250 LEMON',438,434,false);await approve('T1L',180,175,false);
  await db.query(`insert into lwb_change_log(table_name,action,row_id,changes) values('lwb_rate_packs','UPDATE',$1,'{"oms":[5,6]}')`,[other]);
  await db.exec((await read('lwb_offer_vs_grade_setup.sql')).match(/CREATE OR REPLACE FUNCTION public\.lwb_party_grade_rate[\s\S]*?\$fn\$;/)[0]);
  const old=await read('lwb_rate_ask_past_approvals_setup.sql');await db.exec(old);await db.exec(old);
  const r=(await db.query(`select o.offer_no,l.item,l.rate::float rate,o.ask_grade_code g from lwb_party_rate_offers o join lwb_party_rate_offer_lines l on l.offer_id=o.id`)).rows;
  assert.deepEqual(r,[{offer_no:'RO-OLD-001',item:'T250 CSD',rate:434,g:gA}]);assert.equal(await offer('T250 COLA'),434);
  await db.query(`update lwb_rate_packs set oms=50 where id=$1`,[pack]);await db.exec(old);assert.equal(await offer('T250 COLA'),null)});

test('Rajnigandha below Min: goes to the head, the PO waits, only the head / Admin decides, then the party rate; others are free',async()=>{
  await db.exec(`CREATE TABLE IF NOT EXISTS public.lwb_task_boss(user_id uuid primary key,boss_id uuid)`);
  await db.query(`insert into lwb_task_boss values($1,$2)`,[ids.rajni,ids.head]);
  await db.exec(`insert into lwb_sku_price_limits(sku_key,landing,min_rate) values('RG BOX',444,447),('T250 COLA',400,440) on conflict(sku_key) do update set min_rate=excluded.min_rate`);
  const f=await read('lwb_rate_ask_team_head_setup.sql');await db.exec(f);await db.exec(f);
  assert.deepEqual((await run('rajni','select lwb_rate_ask_rule() r'))[0].r,{boss:'HEAD',min:{'RG BOX':447}});
  for(const w of ['head','third','admin','sales'])assert.equal((await run(w,'select lwb_rate_ask_rule() r'))[0].r,null);
  const mk=async by=>(await one(`insert into orders(order_no,customer_name,status,created_by) values($1,'RG PARTY','pending_approval',$2) returning id`,['R-'+(++n),ids[by]])).id;
  const add=(w,o,rate,ask)=>run(w,`insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate,asked_rate,ask_note) values($1,'RG Box',10,10,$2,$3,$4) returning id`,[o,rate,ask??null,ask?'party asks':null]).then(r=>r[0].id);
  const o=await mk('rajni');await assert.rejects(add('rajni',o,446),/RATE_BELOW_MIN: RG BOX ₹446 is below the Min rate ₹447. Send it to HEAD/);
  await add('head',await mk('head'),446);await add('third',await mk('third'),440);   // everybody else: only highlighted
  const old=await add('third',await mk('third'),445);await run('rajni','update order_items set rate=445,approved_qty=9 where id=$1',[old]);   // a rate already there stays
  await assert.rejects(run('rajni','update order_items set rate=444 where id=$1',[old]),/RATE_BELOW_MIN/);
  await db.exec(`delete from lwb_tasks`);
  const i=await add('rajni',o,447,446);
  assert.deepEqual((await db.query(`select assigned_to,priority from lwb_tasks`)).rows,[{assigned_to:ids.head,priority:'URGENT'}]);
  const seen=async w=>(await run(w,'select lwb_rate_ask_list(15) j'))[0].j.find(x=>x.id===i);
  assert.equal((await seen('rajni')).waits_for,'HEAD');assert.equal((await seen('head')).waits_for,null);assert.equal(await seen('third'),undefined);
  await assert.rejects(run('rajni',`update orders set status='approved' where id=$1`,[o]),/waiting for HEAD/);
  await assert.rejects(run('rajni','select lwb_rate_ask_decide($1,true,true)',[i]),/HEAD decides this rate request/);
  await assert.rejects(run('third','select lwb_rate_ask_decide($1,true,true)',[i]),/another Sales Head/);
  await run('head','select lwb_rate_ask_decide($1,true,true)',[i]);
  assert.equal(Number((await one('select rate from order_items where id=$1',[i])).rate),446);
  await run('rajni',`update orders set status='approved' where id=$1`,[o]);
  await run('rajni','update order_items set rate=446 where id=$1',[i]);
  await add('rajni',await mk('rajni'),446);await assert.rejects(add('rajni',await mk('rajni'),445),/RATE_BELOW_MIN/);   // next order: the party rate
  await db.exec(`update lwb_sku_price_limits set min_rate=448 where sku_key='RG BOX'`);
  await assert.rejects(add('rajni',await mk('rajni'),446),/RATE_BELOW_MIN/);   // new company rate: ask again
  const o2=await mk('rajni'),i2=await add('rajni',o2,448,440);await run('head','select lwb_rate_ask_decide($1,false,false)',[i2]);
  await run('rajni',`update orders set status='approved' where id=$1`,[o2]);assert.equal(Number((await one('select rate from order_items where id=$1',[i2])).rate),448)});

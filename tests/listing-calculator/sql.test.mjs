// lwb_listing_calculator_setup.sql on an empty PGlite database, on top of the files it needs. Rates are made up. Nothing goes to the live database.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PGlite} from '@electric-sql/pglite';
const {calculate}=createRequire(import.meta.url)('../../listing-calculator.js');
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  sales:'00000000-0000-4000-8000-000000000004'};
const roles={admin:'admin',head:'manager',sales:'sales'};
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
  'lwb_party_grade_setup.sql','lwb_party_offer_grade_setup.sql','lwb_party_offer_reset_setup.sql','lwb_grade_roi_setup.sql','lwb_mepd_scheme_setup.sql','lwb_pack_terms_setup.sql','lwb_profit_view_setup.sql','lwb_profit_breakdown_setup.sql'])await db.exec(await read(f));
const one=async(q,p)=>(await db.query(q,p)).rows[0];
async function run(who,q,params){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);await db.exec('SET ROLE authenticated');try{return (await db.query(q,params)).rows}finally{await db.exec('RESET ROLE')}}
await db.exec(`alter table sku_master add column if not exists is_active boolean default true; create role service_role;`);
await db.exec(await read('lwb_roi_when_used_setup.sql'));
await db.exec(`alter table lwb_rate_history add column if not exists valid_from date;
  create or replace function public.lwb_rate_ask_rate_end() returns trigger language plpgsql as $$ begin return new; end $$;
  update lwb_rate_settings set mepd_pct=1 where id=1;`);
const sql=await read('lwb_listing_calculator_setup.sql'),sql2=await read('lwb_free_bottle_oms_setup.sql'),sql3=await read('lwb_roi_per_listing_setup.sql');
const P={};
for(const [k,...x] of [['CASH',12,200,0,0,40,170],['BOTTLE',24,757,null,3.2,null,675],['MONSTER',24,2155,0,0,200,1950]]){
  P[k]=(await one(`insert into lwb_rate_packs(pack_name,case_config,gr,mepd_pct,free_bottle,oms,qps,slab3_rate) values($1,$2,$3,$4,$5,$6,0,$7) returning id`,[k,...x])).id;
  await db.query('insert into lwb_rate_pack_skus(pack_id,sku_key) values($1,$2)',[P[k],k+' SKU']);
  await db.query("insert into sku_master(sku_name,category) values($1,'CSD')",[k+' SKU'])}
const [g1,g2]=(await db.query(`select code from lwb_rate_slabs where name in ('A+','A') order by sort_no`)).rows.map(r=>r.code);
await db.query('insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,$2,165),($1,$3,168)',[P.CASH,g1,g2]);
const roi=0;   // no pack has its own ROI; the ₹5 Company ROI setting must not count
const pack=k=>one('select *,updated_at::text u from lwb_rate_packs where id=$1',[P[k]]);
// Same call as listings.html: the rate comes from listing-calculator.js, the database must agree with it.
async function apply(who,k,ch,rates=[]){
  const p=await pack(k),mepd=p.mepd_pct==null?1:Number(p.mepd_pct),fb=Number(p.free_bottle)>0;
  const v={mepd,mode:fb?'bottles':'cash',oms:Number(fb?p.free_bottle:p.oms),qps:Number(p.qps),wpl:Number(p.wpl),roi,...ch};
  const c=calculate({...v,gr:Number(p.gr),caseConfig:Number(p.case_config)});assert.ok(!c.error,c.error);
  const [x]=await run(who,'select lwb_listing_calc_apply($1,$2,$3,$4,$5,$6,$7) r',[P[k],k+' SKU',p.u,mepd,JSON.stringify({...v,old_roi:roi}),c.listRate,JSON.stringify(rates)]);
  return {c,r:x.r}}
const grades=async k=>(await db.query('select code,rate::float r from lwb_rate_slab_rates where pack_id=$1 order by code',[P[k]])).rows;

test('the file is accepted by the database, twice',async()=>{await db.exec(sql);await db.exec(sql);await db.exec(sql2);await db.exec(sql2);await db.exec(sql3);await db.exec(sql3)});
test('only Admin can save; nothing changes for others',async()=>{
  for(const who of ['head','sales'])await assert.rejects(apply(who,'CASH',{margin:10,wpl:6}),/Only Admin/);
  assert.equal(Number((await pack('CASH')).slab3_rate),170)});
test('WPL lowers landing and list rate; grade rates stay',async()=>{
  const {c,r}=await apply('admin','CASH',{margin:10,wpl:6}),p=await pack('CASH');
  assert.equal(r.landing,154);assert.equal(c.landing,154);assert.equal(Number(p.slab3_rate),164);assert.equal(Number(p.wpl),6);
  assert.deepEqual((await grades('CASH')).map(x=>x.r).sort(),[165,168]);
  assert.equal(Number((await one("select landing from lwb_sku_price_limits where sku_key='CASH SKU'")).landing),154)});
test('grade rates picked in the same step are saved and are in the ledger entry; a bad one stops the whole save',async()=>{
  const before=Number((await one('select count(*) n from lwb_rate_history')).n);
  await assert.rejects(apply('admin','CASH',{margin:10,wpl:8},[{code:g1,rate:0}]),/above 0/);
  await assert.rejects(apply('admin','CASH',{margin:10,wpl:8},[{code:'zz',rate:150}]),/Grade not found/);
  assert.equal(Number((await pack('CASH')).wpl),6);
  await apply('admin','CASH',{margin:10,wpl:8},[{code:g1,rate:160}]);
  assert.equal((await grades('CASH')).find(x=>x.code===g1).r,160);assert.equal((await grades('CASH')).find(x=>x.code===g2).r,168);
  assert.equal(Number((await one('select count(*) n from lwb_rate_history')).n),before+1);
  const L=(await one('select rows from lwb_rate_history order by id desc limit 1')).rows.find(x=>x.name==='CASH');
  assert.equal(L[g1],160);assert.equal(L.land,152);assert.equal(L.wpl,8)});
test('free bottle pack keeps ₹675 when nothing changes, and ₹670 with WPL 5',async()=>{
  assert.equal((await apply('admin','BOTTLE',{margin:20.56})).r.list_rate,675);
  assert.equal((await apply('admin','BOTTLE',{margin:20.56,wpl:5})).r.list_rate,670)});
test('pack sold under its landing can be saved',async()=>{
  const {r}=await apply('admin','MONSTER',{margin:-5,oms:205});assert.equal(r.landing,1950);assert.equal(r.list_rate,1945);
  await assert.rejects(run('admin','select lwb_listing_calc_apply($1,$2,$3,0,$4,1955)',[P.MONSTER,'MONSTER SKU',(await pack('MONSTER')).u,JSON.stringify({mepd:0,mode:'cash',oms:205,qps:-5,wpl:0,roi,old_roi:roi,margin:0})]),/valid pricing/)});

test("free bottle worth the bottle rate less ₹1: GR 496, 28 a case, 3.2 free, margin 10",async()=>{
  const id=P.EX=(await one("insert into lwb_rate_packs(pack_name,case_config,gr,mepd_pct,free_bottle,oms,qps,slab3_rate) values('EX',28,496,1,3,null,0,455) returning id")).id;
  await db.query("insert into lwb_rate_pack_skus(pack_id,sku_key) values($1,'EX SKU')",[id]);await db.query("insert into sku_master(sku_name,category) values('EX SKU','CSD')");
  const {c,r}=await apply('admin','EX',{margin:10,oms:3.2});assert.equal(c.omsAmount,52.34);assert.equal(r.oms,52.34);assert.equal(r.landing,438.7);assert.equal(Number((await pack('EX')).free_bottle),3.2)});
test('the calculator saves the landing only: list rate stays, also when it is not a whole rupee',async()=>{
  await db.query('update lwb_rate_packs set slab3_rate=455.5 where id=$1',[P.EX]);
  for(const [k,ch] of [['EX',{oms:3}],['EX',{oms:2.7,qps:1.5}],['CASH',{oms:44}],['MONSTER',{wpl:3}]]){
    const p=await pack(k),fb=Number(p.free_bottle)>0,mepd=Number(p.mepd_pct),keep=Number(p.slab3_rate),v={mepd,mode:fb?'bottles':'cash',oms:Number(fb?p.free_bottle:p.oms),qps:Number(p.qps),wpl:Number(p.wpl),...ch};
    const c=calculate({...v,gr:Number(p.gr),caseConfig:Number(p.case_config),roi:'',keep}),send=(x={})=>run('admin','select lwb_listing_calc_apply($1,$2,$3,$4,$5,$6) r',[P[k],k+' SKU',p.u,mepd,JSON.stringify({...v,roi,old_roi:roi,margin:c.margin,keep_rate:true,landing:c.landing,...x}),keep]);
    await assert.rejects(send({landing:c.landing+1}),/changed calculation/);
    const [{r}]=await send();assert.equal(r.landing,c.landing,k);assert.equal(r.margin,c.margin,k);assert.equal(Number((await pack(k)).slab3_rate),keep,k)}});
test('running the file again: stored landing follows the new sum, one ledger entry, then nothing more',async()=>{
  await db.exec("update lwb_sku_price_limits set landing=1 where sku_key='EX SKU'; update lwb_rate_history set rows=(select jsonb_agg(case when r->>'name'='EX' then r||'{\"land\":1}' else r end) from jsonb_array_elements(rows) r) where id=(select max(id) from lwb_rate_history)");
  const k=async()=>Number((await one('select count(*) n from lwb_rate_history')).n),a=await k();
  await db.exec(sql2);assert.equal(await k(),a+1);await db.exec(sql2);assert.equal(await k(),a+1);await db.exec(sql3);assert.equal(await k(),a+1);
  assert.equal(Number((await one("select landing from lwb_sku_price_limits where sku_key='EX SKU'")).landing),(await one('select lwb_calc_pack_parts($1) r',[P.EX])).r.landing)});

test('ROI typed in the calculator is saved on that pack only; blank ends it; the landing stays without ROI',async()=>{
  const own=async k=>{const r=(await pack(k)).roi;return r==null?null:Number(r)},send=async(ro,old)=>{
    const p=await pack('CASH'),mepd=Number(p.mepd_pct),keep=Number(p.slab3_rate),v={mepd,mode:'cash',oms:Number(p.oms),qps:Number(p.qps),wpl:Number(p.wpl)},c=calculate({...v,gr:Number(p.gr),caseConfig:Number(p.case_config),roi:ro,keep});
    return (await run('admin','select lwb_listing_calc_apply($1,$2,$3,$4,$5,$6) r',[P.CASH,'CASH SKU',p.u,mepd,JSON.stringify({...v,roi:ro,old_roi:old,margin:c.margin,keep_rate:true,landing:c.landing}),keep]))[0].r.landing};
  assert.equal(await own('CASH'),null);const a=await send(5,0);assert.equal(await own('CASH'),5);assert.equal(await own('MONSTER'),null);
  await assert.rejects(send(4,0),/ROI settings changed/);assert.equal(await send(0,5),a);assert.equal(await own('CASH'),0)});

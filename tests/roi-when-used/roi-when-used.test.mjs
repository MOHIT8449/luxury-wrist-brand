import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_roi_when_used_setup.sql (Mohit, 23 Dec 2026) on an empty PGlite database, on top of the files it needs. Rates are made up.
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
await db.exec(`update lwb_rate_settings set mepd_pct=1, roi_main=5 where id=1`);
await db.exec(`insert into sku_master(sku_name,category) values('1L WATER','WATER'),('250ML ORANGE','CSD')`);
const pk=async(n,x)=>(await one(`insert into lwb_rate_packs(pack_name,case_config,gr,mepd_pct,free_bottle,oms,qps,slab3_rate) values($1,$2,$3,$4,$5,$6,0,$7) returning id`,[n,...x])).id;
const W=await pk('WATER 1L',[12,200,0,0,40,170]),C=await pk('250ML CSD',[28,496,1,3,null,455]);
await db.query(`insert into lwb_rate_pack_skus(pack_id,sku_key) values($1,'1L WATER'),($2,'250ML ORANGE')`,[W,C]);
const [g1,g2]=(await db.query(`select code from lwb_rate_slabs where name in ('A+','A') order by sort_no`)).rows.map(r=>r.code);
await db.query(`insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,$3,165),($1,$4,168),($2,$3,440)`,[W,C,g1,g2]);
await db.query(`insert into lwb_rate_history(created_by,note,rows) values($1,'Opening',$2)`,[ids.admin,JSON.stringify([{name:'WATER 1L',gr:200,land:155,[g1]:165,[g2]:168},{name:'250ML CSD',gr:496,land:434.55,[g1]:440}])]);
await db.query(`insert into lwb_sku_price_limits(sku_key,landing) values('1L WATER',155),('250ML ORANGE',434.55),('OTHER BRAND',99)`);
await db.query(`insert into lwb_tasks(title,status,assigned_to) values('Verify rates: landing changed','OPEN',$1),('Call the bank','OPEN',$1)`,[ids.admin]);
await run('head','select lwb_party_rate_offer_save($1)',[JSON.stringify({party_name:'RAJ TRADERS',lines:[{item:'WATER 1L',rate:166}]})]);
const all=async()=>(await db.query('select pack_id,code,rate::float r from lwb_rate_slab_rates order by 1,2')).rows,before=await all();
const sql=await read('lwb_roi_when_used_setup.sql');
await db.exec(sql);await db.exec(sql); // safe to run again
const land=async()=>Object.fromEntries((await db.query('select sku_key k,landing::float l from lwb_sku_price_limits')).rows.map(x=>[x.k,x.l]));

test('landing kept per SKU goes back to without ROI; no grade, List or party rate moves',async()=>{
  assert.deepEqual(await land(),{'1L WATER':160,'250ML ORANGE':439.55,'OTHER BRAND':99});
  assert.deepEqual(await all(),before);assert.equal((await one('select slab3_rate::float r from lwb_rate_packs where id=$1',[W])).r,170);
  assert.equal((await one('select rate::float r from lwb_party_rate_offer_lines')).r,166);
  assert.equal((await run('admin','select lwb_profit_landing() v'))[0].v.parts['1L WATER'].roi,0);
});

test('the later "Verify rates" task is closed and never made again; the bell still rings; other tasks stay',async()=>{
  assert.deepEqual((await db.query('select title,status from lwb_tasks order by id')).rows.map(x=>x.status),['DONE','OPEN']);
  await db.query('delete from erp_notifications');
  await db.query(`insert into lwb_rate_history(created_by,note,rows) values($1,'OMS down',$2)`,[ids.admin,JSON.stringify([{name:'WATER 1L',gr:200,land:165,[g1]:165,[g2]:168},{name:'250ML CSD',gr:496,land:439.55,[g1]:440}])]);
  assert.equal((await one('select count(*)::int n from lwb_tasks')).n,2);
  const b=(await db.query('select user_id,title,message from erp_notifications')).rows;assert.deepEqual(b.map(x=>[x.user_id,x.title]),[[ids.head,'Rate changed']]);
});

test('keep = the price saves and every grade rate stays; fixed party rates get no Recheck mark',async()=>{
  const day=(await one(`select (now() at time zone 'Asia/Kolkata')::date::text d`)).d;
  await run('head','select lwb_pack_terms_save($1,$2)',[W,JSON.stringify([{field:'oms',mode:'cash',value:35,from:day}])]);
  assert.equal((await one('select oms::float o from lwb_rate_packs where id=$1',[W])).o,35);
  assert.deepEqual(await all(),before);assert.equal((await one('select recheck_at from lwb_party_rate_offer_lines')).recheck_at,null);
});

test('change = only the grade rates sent, in one go with the price, with a Rate Ledger entry',async()=>{
  const day=(await one(`select (now() at time zone 'Asia/Kolkata')::date::text d`)).d,n0=(await one('select count(*)::int n from lwb_rate_history')).n;
  const save=(who,rates,v=30)=>run(who,'select lwb_pack_terms_save_grades($1,$2,$3)',[W,JSON.stringify([{field:'oms',mode:'cash',value:v,from:day}]),JSON.stringify(rates)]);
  await assert.rejects(save('sales',[{pack_id:W,code:g1,rate:175}]),/Only Admin or Sales Head/);
  await assert.rejects(save('head',[{pack_id:C,code:g1,rate:175}]),/another pack/);
  await assert.rejects(save('head',[{pack_id:W,code:g1,rate:0}]),/above 0/);
  assert.equal((await one('select oms::float o from lwb_rate_packs where id=$1',[W])).o,35); // refused = the price is not saved either
  await save('head',[{pack_id:W,code:g1,rate:175}]);
  assert.deepEqual((await all()).filter((x,i)=>x.r!==before[i].r),[{pack_id:W,code:g1,r:175}]);
  const h=(await db.query('select rows from lwb_rate_history order by id')).rows;assert.ok(h.length>n0);
  const last=h.at(-1).rows;assert.equal(last.find(r=>r.name==='WATER 1L')[g1],175);assert.equal(last.find(r=>r.name==='WATER 1L')[g2],168);assert.equal(last.find(r=>r.name==='250ML CSD')[g1],440);
  const k=h.length;assert.equal((await run('head','select lwb_grade_rates_change($1) n',[JSON.stringify([{pack_id:W,code:g1,rate:175}])]))[0].n,0);
  assert.equal((await one('select count(*)::int n from lwb_rate_history')).n,k); // same rate = nothing written
});

test('parties with their own rate on the pack, for Admin / Sales Head only',async()=>{
  const p=(await run('head','select lwb_pack_party_rates($1) p',[[W,C]]))[0].p;
  assert.deepEqual(p.map(x=>[x.pack_id,x.party,x.rate,x.grade]),[[W,'RAJ TRADERS',166,null]]);
  await assert.rejects(run('sales','select lwb_pack_party_rates($1)',[[W]]),/Only Admin or Sales Head/);
});

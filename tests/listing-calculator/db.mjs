// The empty test database both SQL tests start from. Rates are made up. Nothing goes to the live database.
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
export const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
export const calcFiles=()=>Promise.all(['lwb_listing_calculator_setup.sql','lwb_free_bottle_oms_setup.sql','lwb_roi_per_listing_setup.sql'].map(read));
export async function setup(files=true){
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
const P={};
for(const [k,...x] of [['CASH',12,200,0,0,40,170],['BOTTLE',24,757,null,3.2,null,675],['MONSTER',24,2155,0,0,200,1950]]){
  P[k]=(await one(`insert into lwb_rate_packs(pack_name,case_config,gr,mepd_pct,free_bottle,oms,qps,slab3_rate) values($1,$2,$3,$4,$5,$6,0,$7) returning id`,[k,...x])).id;
  await db.query('insert into lwb_rate_pack_skus(pack_id,sku_key) values($1,$2)',[P[k],k+' SKU']);
  await db.query("insert into sku_master(sku_name,category) values($1,'CSD')",[k+' SKU'])}
const [g1,g2]=(await db.query(`select code from lwb_rate_slabs where name in ('A+','A') order by sort_no`)).rows.map(r=>r.code);
await db.query('insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,$2,165),($1,$3,168)',[P.CASH,g1,g2]);
if(files)for(const x of await calcFiles())await db.exec(x);
return {db,one,run,P,g1,g2};
}

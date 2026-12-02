import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_party_slab_setup.sql on an empty PGlite database, on top of the rate + slab setup files.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  sales:'00000000-0000-4000-8000-000000000004',sales2:'00000000-0000-4000-8000-000000000005'};
const roles={admin:'admin',head:'manager',sales:'sales',sales2:'sales'};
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
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,sku_name text,ordered_qty numeric,ordered_pallet_qty integer,cases_per_pallet_snapshot integer,approved_qty numeric,loaded_qty numeric default 0,rate numeric);
CREATE TABLE public.dispatch_assignments(order_id uuid);
CREATE TABLE public.lwb_customer_master(id uuid default gen_random_uuid() primary key,customer_name text,mobile text,billing_address text,city text,pincode text,is_active boolean);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE FUNCTION public.lwb_my_companies() RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT NULL::uuid[] $$;
CREATE FUNCTION public.lwb_company_ok(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT, UPDATE ON public.lwb_customer_master TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k],k.toUpperCase()]);
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
for(const f of ['lwb_quick_slip_setup.sql','lwb_rate_scheme_setup.sql'])await db.exec(await read(f));
await db.exec('alter table lwb_rate_history add column valid_from date');
const day=(await db.query(`select (now() at time zone 'Asia/Kolkata')::date::text d`)).rows[0].d;
const add=n=>(new Date(Date.parse(day+'T00:00:00Z')+n*864e5)).toISOString().slice(0,10);
const [csd,maaza]=(await db.query(`insert into lwb_rate_packs(pack_name,case_config,gr,oms,qps,slab3_rate) values('740ML CSD',24,400,80,0,330),('250ML MAAZA',30,525,12,62,470) returning id`)).rows.map(r=>r.id);
// Rate Ledger: one older entry with a different GR for 740ML CSD
await db.query(`insert into lwb_rate_history(created_at,created_by,rows,valid_from) values(now()-interval '20 days',$1,$2,$3)`,
  [ids.head,JSON.stringify([{name:'740ML CSD',gr:390,oms:80,fb:0,qps:0},{name:'250ML MAAZA',gr:525,oms:12,fb:0,qps:62}]),add(-20)]);
const sql=await read('lwb_pack_terms_setup.sql');
await db.exec(sql);await db.exec(sql); // safe to run again

async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]])}
async function run(who,q,params){await as(who);await db.exec('SET ROLE authenticated');try{return await db.query(q,params)}finally{await db.exec('RESET ROLE')}}
const terms=async(pack,field)=>(await db.query('select mode,value::float v,valid_from::text f,valid_to::text t,source from lwb_pack_terms where pack_id=$1 and field=$2 order by created_at,id',[pack,field])).rows;
const pack=async id=>(await db.query('select gr::float gr,oms::float oms,free_bottle::float fb,qps::float qps,mepd_pct::float mepd,roi::float roi,mrp::float mrp from lwb_rate_packs where id=$1',[id])).rows[0];

test('history starts from the Rate Ledger and today', async()=>{
  const g=await terms(csd,'gr');
  assert.deepEqual(g.map(x=>[x.v,x.f,x.source]),[[390,add(-20),'rate_ledger'],[400,day,'opening']]);
  const m=await terms(maaza,'gr');
  assert.deepEqual(m.map(x=>[x.v,x.source]),[[525,'rate_ledger']]); // same as today: no extra row
  assert.deepEqual((await terms(csd,'oms')).map(x=>[x.mode,x.v]),[['cash',80]]);
});

test('save: only Admin / Sales Head; today applied to the pack, future waits; bell rings', async()=>{
  const body=[{field:'oms',mode:'cash',value:95,from:day,to:add(6)},{field:'oms',mode:'bottles',value:3.2,from:add(7),to:add(10)},
    {field:'gr',value:410,from:day},{field:'roi',value:4,from:day},{field:'mepd',value:1.25,from:day},{field:'mrp',value:40,from:day}];
  await assert.rejects(run('sales','select lwb_pack_terms_save($1,$2)',[csd,JSON.stringify(body)]),/Only Admin or Sales Head/);
  assert.equal((await run('head','select lwb_pack_terms_save($1,$2) n',[csd,JSON.stringify(body)])).rows[0].n,6);
  assert.deepEqual(await pack(csd),{gr:410,oms:95,fb:0,qps:0,mepd:1.25,roi:4,mrp:40});
  const bell=(await db.query(`select user_id,message from erp_notifications where title='SKU price changed'`)).rows;
  assert.deepEqual(bell.map(b=>b.user_id),[ids.admin]);
  assert.match(bell[0].message,/740ML CSD: OMS ₹95 from .* to .*, OMS 3.2 free bottles from/);
  // the free-bottle week starts: the daily job (here: moved clock) switches OMS to bottles
  await db.query(`update lwb_pack_terms set valid_from=valid_from-7, valid_to=valid_to-7 where pack_id=$1 and field='oms' and mode='bottles'`,[csd]);
  await db.query(`update lwb_pack_terms set valid_from=valid_from-7, valid_to=$2 where pack_id=$1 and field='oms' and mode='cash' and value=95`,[csd,add(-1)]);
  assert.equal((await db.query('select lwb_pack_terms_apply(null) n')).rows[0].n,1);
  const p=await pack(csd);assert.equal(p.fb,3.2);assert.equal(p.oms,null);
  // the job does not log its own change as a Rate & Scheme edit
  assert.equal((await terms(csd,'oms')).filter(x=>x.source==='rate_page').length,0);
});

test('a dated value ends: QPS goes to 0, OMS keeps the last value', async()=>{
  await run('admin','select lwb_pack_terms_save($1,$2)',[maaza,JSON.stringify([{field:'qps',value:10,from:add(-5),to:add(-1)}])]);
  assert.equal((await pack(maaza)).qps,62); // 10 ended yesterday; 62 (open) covers today
  await db.query(`update lwb_pack_terms set valid_to=$2 where pack_id=$1 and field='qps' and valid_to is null`,[maaza,add(-1)]);
  await db.query('select lwb_pack_terms_apply($1)',[maaza]);
  assert.equal((await pack(maaza)).qps,0);
  await db.query(`update lwb_pack_terms set valid_to=$2 where pack_id=$1 and field='oms'`,[maaza,add(-1)]);
  await db.query('select lwb_pack_terms_apply($1)',[maaza]);
  assert.equal((await pack(maaza)).oms,12);
  await db.query(`update lwb_rate_packs set qps=62 where id=$1`,[maaza]);
});

test('Rate & Scheme save is written into the history', async()=>{
  await db.query(`update lwb_rate_packs set gr=530, qps=60 where id=$1`,[maaza]);
  const g=await terms(maaza,'gr'),q=await terms(maaza,'qps');
  assert.deepEqual([g.at(-1).v,g.at(-1).source,g.at(-1).f],[530,'rate_page',day]);
  assert.deepEqual([q.at(-1).v,q.at(-1).source],[60,'rate_page']);
  await assert.rejects(run('admin','select lwb_pack_terms_save($1,$2)',[maaza,JSON.stringify([{field:'qps',value:5,from:add(3),to:add(1)}])]),/before "From"/);
});

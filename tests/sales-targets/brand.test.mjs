import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_sales_targets_brand_setup.sql (brand-wise targets, Coca-Cola calendar) on a tiny copy of the tables it reads (no live database).
const U=n=>'00000000-0000-4000-8000-00000000000'+n;
const ids={admin:U(1),harsh:U(2),vishal:U(3),mayur:U(4),nadeem:U(5),vimal:U(6),accounts:U(7)};
const db=new PGlite();
const sql=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text,mobile text);
CREATE TABLE public.lwb_customer_master(id uuid default gen_random_uuid() primary key,customer_name text,city text,is_active boolean default true);
CREATE TABLE public.lwb_salesmen(user_id uuid primary key references user_profiles(id),kind text,area text,updated_at timestamptz,updated_by uuid);
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);
CREATE TABLE public.lwb_sales_targets(id bigserial primary key,month date,salesman_id uuid references lwb_salesmen(user_id),target_amount numeric(16,2) default 0,target_cases numeric(14,2) default 0,updated_at timestamptz,updated_by uuid);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,status text default 'approved',order_date timestamptz,total_amount numeric,total_qty numeric,sales_person text,created_by uuid);
CREATE TABLE public.order_items(order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,rate numeric);
CREATE TABLE public.lwb_companies(id uuid primary key,name text,pack_unit text);
CREATE TABLE public.sku_master(sku_name text,company_id uuid);
CREATE TABLE public.lwb_user_companies(user_id uuid,company_id uuid,updated_by uuid,primary key(user_id,company_id));
CREATE TABLE public.lwb_company_targets(id bigserial primary key,month date not null,company_id uuid not null,salesman_id uuid references user_profiles(id),target_amount numeric(16,2) default 0,target_cases numeric(14,2) default 0,updated_at timestamptz default now(),updated_by uuid);
CREATE UNIQUE INDEX ON lwb_company_targets(month,company_id,coalesce(salesman_id,'00000000-0000-0000-0000-000000000000'::uuid));
CREATE FUNCTION public.lwb_my_companies() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT CASE WHEN lower(p.role) IN ('manager','sales','salesman') THEN (SELECT array_agg(u.company_id) FROM public.lwb_user_companies u WHERE u.user_id=p.id) END
  FROM public.user_profiles p WHERE p.id=auth.uid() $$;
`);
const people=[['admin','admin','MOHIT'],['harsh','manager','HARSH'],['vishal','manager','VISHAL'],['mayur','sales','MAYUR'],['nadeem','sales','NADEEM'],['vimal','sales','VIMAL'],['accounts','accounts','ACC']];
for(const [k,r,n] of people)await db.query('insert into user_profiles values($1,$2,true,$3)',[ids[k],r,n]);
for(const k of ['mayur','nadeem','vimal'])await db.query("insert into lwb_salesmen(user_id,kind) values($1,'FIELD')",[ids[k]]);
await db.exec(`INSERT INTO lwb_companies VALUES ('00000000-0000-4000-9000-000000000001','COCA-COLA',null),('00000000-0000-4000-9000-000000000002','RAJNIGANDHA','BOX');
INSERT INTO sku_master VALUES ('600ML MAAZA','00000000-0000-4000-9000-000000000001'),('RAJNIGANDHA 9G','00000000-0000-4000-9000-000000000002');
GRANT USAGE ON SCHEMA public,auth TO authenticated;`);
const COKE='00000000-0000-4000-9000-000000000001',RAJ='00000000-0000-4000-9000-000000000002';
// a target saved before brands: Mayur works only for Coca-Cola -> copied to Coca-Cola; Nadeem has both -> Admin splits
await db.exec(await sql('lwb_sales_targets_plan_setup.sql'));
await db.query("insert into lwb_user_companies values($1,$2)",[ids.mayur,COKE]);
await db.query("insert into lwb_user_companies values($1,$2),($1,$3)",[ids.nadeem,COKE,RAJ]);
await db.query("insert into lwb_sales_targets(month,salesman_id,target_amount,target_cases) values('2026-12-01',$1,700000,100),('2026-12-01',$2,900000,0)",[ids.mayur,ids.nadeem]);
await db.exec(await sql('lwb_sales_targets_brand_setup.sql'));
await db.exec(await sql('lwb_sales_targets_brand_setup.sql')); // safe to run again

async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const data=async(f='2026-11-20',t='2026-12-31')=>(await call('select public.lwb_target_data($1::date,$2::date) j',[f,t]))[0].j;
const save=p=>call('select public.lwb_target_save($1::jsonb) j',[JSON.stringify(p)]).then(r=>r[0].j);
async function po(party,at,lines,{sp=null,by=null,total=null}={}){
  const amt=total??lines.reduce((a,[,q,r])=>a+q*r,0);
  const id=(await db.query("insert into orders(customer_name,order_date,total_amount,sales_person,created_by) values($1,$2::timestamptz,$3,$4,$5) returning id",[party,at,amt,sp,by])).rows[0].id;
  for(const [sku,q,r] of lines)await db.query('insert into order_items values($1,$2,$3,null,$4)',[id,sku,q,r]);
}
// 29 Nov (in Coca-Cola December, not in Rajnigandha December), and a PO with both brands on 1 Dec (value with tax)
await po('OM SAI MART','2026-11-29T11:00:00+05:30',[['600ML MAAZA',10,1000]],{sp:'MAYUR'});
await po('OM SAI MART','2026-11-29T12:00:00+05:30',[['RAJNIGANDHA 9G',2,1000]],{sp:'MAYUR'});
await po('SHREE GANESH','2026-12-01T10:00:00+05:30',[['600ML MAAZA',3,1000],['RAJNIGANDHA 9G',1,1000]],{sp:'NADEEM',total:4400});

test('Coca-Cola calendar 2026 is filled: December = 28 Nov to 31 Dec',async()=>{
  const r=(await db.query("select from_day::text f,to_day::text t from lwb_brand_calendar where company_id=$1 and month='2026-12-01'",[COKE])).rows[0];
  assert.deepEqual(r,{f:'2026-11-28',t:'2026-12-31'});
  assert.equal((await db.query('select count(*)::int n from lwb_brand_calendar')).rows[0].n,12);
  const m=(await db.query("select from_day::text f,to_day::text t from lwb_brand_month($1,'2026-12-01')",[RAJ])).rows[0];
  assert.deepEqual(m,{f:'2026-12-01',t:'2026-12-31'}); // Rajnigandha: normal month
});

test('old target of a one-brand person moves to that brand only',async()=>{
  const r=(await db.query("select company_id,salesman_id,target_amount::int a from lwb_company_targets")).rows;
  assert.deepEqual(r,[{company_id:COKE,salesman_id:ids.mayur,a:700000}]);
});

test('PO value split by brand of its lines; brands, calendar and brand targets are sent',async()=>{
  await as('admin');const d=await data();
  const by=(id,c)=>d.o.filter(x=>x[0]===id&&x[5]===c).reduce((a,x)=>a+Number(x[3]),0);
  assert.equal(by(ids.nadeem,COKE),3300);assert.equal(by(ids.nadeem,RAJ),1100);
  assert.equal(by(ids.mayur,COKE),10000);assert.equal(by(ids.mayur,RAJ),2000);
  assert.deepEqual(d.brands.map(b=>[b.name,b.unit]),[['COCA-COLA','cs'],['RAJNIGANDHA','IC']]);
  assert.ok(d.cal.some(c=>c.c===COKE&&c.from==='2026-11-28'&&c.to==='2026-12-31'));
  assert.deepEqual(d.sku_info['RAJNIGANDHA 9G'],['RAJNIGANDHA','IC',RAJ]);
  assert.ok(d.bt.some(x=>x.id===ids.mayur&&x.c===COKE));
  assert.ok(d.old.some(x=>x.id===ids.nadeem&&Number(x.amount)===900000));
});

const ppl=[{id:ids.harsh},{id:ids.mayur,head_id:ids.harsh},{id:ids.nadeem,head_id:ids.harsh},{id:ids.vimal,head_id:ids.vishal}];
test('Admin saves brand-wise; each brand team total = its company target; old total = sum of brands',async()=>{
  await as('admin');
  await assert.rejects(save({month:'2026-12-01',people:ppl,brands:[{company_id:COKE,company:{amount:1000000},people:[{id:ids.mayur,amount:600000}]}]}),/COCA-COLA : team total/);
  const r=await save({month:'2026-12-01',people:ppl,brands:[
    {company_id:COKE,company:{amount:1000000,cases:500},people:[{id:ids.mayur,amount:600000,cases:300},{id:ids.nadeem,amount:400000,cases:200}],
     days_for:[ids.mayur],days:[{id:ids.mayur,day:'2026-11-28',amount:50000},{id:ids.mayur,day:'2026-11-30',off:true}]},
    {company_id:RAJ,company:{amount:200000},people:[{id:ids.nadeem,amount:150000},{id:ids.vimal,amount:50000}]}],
    skus:[{sku:'600ML MAAZA',company:100,per:{[ids.mayur]:60}}]});
  assert.equal(r.brands,2);
  const t=Object.fromEntries((await db.query('select coalesce(salesman_id::text,$1) k,target_amount::int a from lwb_sales_targets where month=$2',['co','2026-12-01'])).rows.map(x=>[x.k,x.a]));
  assert.deepEqual(t,{co:1200000,[ids.mayur]:600000,[ids.nadeem]:550000,[ids.vimal]:50000});
  assert.equal((await db.query('select count(*)::int n from lwb_target_days_b where company_id=$1',[COKE])).rows[0].n,2);
  // a Rajnigandha day of 28 Nov is not in Rajnigandha December
  await assert.rejects(save({month:'2026-12-01',people:[],brands:[{company_id:RAJ,company:{amount:200000},people:[],days_for:[ids.vimal],days:[{id:ids.vimal,day:'2026-11-28',amount:1}]}]}),/not in this month/);
  // calendar dates that run into November's Coca-Cola month are refused
  await assert.rejects(save({month:'2026-12-01',people:[],brands:[{company_id:COKE,cal:{from:'2026-11-20',to:'2026-12-31'},company:{amount:1000000},people:[]}]}),/cross another month/);
  // Rajnigandha given its own dates, then back to the normal month
  await save({month:'2026-12-01',people:[],brands:[{company_id:RAJ,cal:{from:'2026-12-01',to:'2026-12-27'},company:{amount:200000},people:[]}]});
  assert.equal((await db.query('select count(*)::int n from lwb_brand_calendar where company_id=$1',[RAJ])).rows[0].n,1);
  await save({month:'2026-12-01',people:[],brands:[{company_id:RAJ,cal:{from:'2026-12-01',to:'2026-12-31'},company:{amount:200000},people:[]}]});
  assert.equal((await db.query('select count(*)::int n from lwb_brand_calendar where company_id=$1',[RAJ])).rows[0].n,0);
});

test('only Admin saves',async()=>{
  for(const w of ['harsh','nadeem','accounts']){await as(w);await assert.rejects(save({month:'2026-12-01',people:[],brands:[]}),/Only Admin/)}
});

test('a Coca-Cola-only salesman sees only Coca-Cola; no company target for salesmen',async()=>{
  await as('mayur');const d=await data();
  assert.deepEqual(d.brands.map(b=>b.name),['COCA-COLA']);
  assert.ok(d.o.every(x=>x[5]===COKE));
  assert.ok(d.bt.every(x=>x.id===ids.mayur&&x.c===COKE));
  assert.deepEqual(d.old,[]);
  assert.ok(!('RAJNIGANDHA 9G' in d.sku_info));
  assert.ok(d.l.every(x=>x[2]!=='RAJNIGANDHA 9G'));
});

test('tables are not readable directly',async()=>{
  await as('admin');
  await assert.rejects(call('select * from lwb_brand_calendar'),/permission denied/);
  await assert.rejects(call('select * from lwb_target_days_b'),/permission denied/);
});

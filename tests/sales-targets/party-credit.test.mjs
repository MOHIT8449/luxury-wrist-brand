import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_sales_targets_party_credit_setup.sql (sale counts for the party's salesman) on a tiny copy of the tables it reads (no live database).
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
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid,assigned_at timestamptz default now());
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
await db.exec(await sql('lwb_sales_targets_plan_setup.sql'));
await db.exec(await sql('lwb_sales_targets_brand_setup.sql'));
await db.exec(await sql('lwb_sales_targets_party_credit_setup.sql'));
await db.exec(await sql('lwb_sales_targets_party_credit_setup.sql')); // safe to run again
// Harsh = Coca-Cola Sales Head; Vishal = Rajnigandha Sales Head; Vimal works under Harsh
await db.query("insert into lwb_user_companies values($1,$2),($3,$4)",[ids.harsh,COKE,ids.vishal,RAJ]);
await db.query("insert into lwb_salesmen(user_id,kind,head_id) values($1,'OFFICE',null) on conflict do nothing",[ids.harsh]);
await db.query("update lwb_salesmen set head_id=$1 where user_id=$2",[ids.harsh,ids.vimal]);
const party=async n=>(await db.query('insert into lwb_customer_master(customer_name) values($1) returning id',[n])).rows[0].id;
const pV=await party('VIMAL PARTY');await party('NEW PARTY');
await db.query('insert into lwb_party_salesman(customer_id,salesman_id) values($1,$2)',[pV,ids.vimal]);

async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const data=async()=>(await call("select public.lwb_target_data('2026-11-28'::date,'2026-12-31'::date) j"))[0].j;
async function po(party,lines,{sp=null,by=null}={}){
  const amt=lines.reduce((a,[,q,r])=>a+q*r,0);
  const id=(await db.query("insert into orders(customer_name,order_date,total_amount,sales_person,created_by) values($1,'2026-12-01T10:00:00+05:30',$2,$3,$4) returning id",[party,amt,sp,by])).rows[0].id;
  for(const [sku,q,r] of lines)await db.query('insert into order_items values($1,$2,$3,null,$4)',[id,sku,q,r]);
}
await po('VIMAL PARTY',[['600ML MAAZA',5,1000]],{by:ids.harsh});      // Harsh took it for Vimal's party
await po('vimal party ',[['600ML MAAZA',2,1000]],{sp:'VIMAL'});       // Vimal himself
await po('NEW PARTY',[['600ML MAAZA',3,1000]],{sp:'NADEEM'});         // not assigned, Coca-Cola -> Harsh
await po('NEW PARTY',[['RAJNIGANDHA 9G',1,1000]],{by:ids.harsh});     // not assigned, Rajnigandha -> Vishal

test("assigned party: value counts for the salesman, taker shown",async()=>{
  await as('admin');const d=await data();
  const v=d.o.filter(x=>x[0]===ids.vimal);
  assert.equal(v.reduce((a,x)=>a+Number(x[3]),0),7000);
  assert.equal(v.filter(x=>x[6]===ids.harsh).reduce((a,x)=>a+Number(x[3]),0),5000);
  assert.equal(d.takers[ids.harsh],'HARSH');
  assert.ok(d.l.some(x=>x[0]===ids.vimal&&x[2]==='600ML MAAZA'&&Number(x[3])===7));
});

test("party not assigned: the brand's Sales Head gets it",async()=>{
  await as('admin');const d=await data();
  const by=(id,c)=>d.o.filter(x=>x[0]===id&&x[5]===c).reduce((a,x)=>a+Number(x[3]),0);
  assert.equal(by(ids.harsh,COKE),3000);assert.equal(by(ids.nadeem,COKE),0);
  assert.equal(by(ids.vishal,RAJ),1000);
});

test("salesman sees his own credited sale and who took it",async()=>{
  await as('vimal');const d=await data();
  assert.ok(d.o.every(x=>x[0]===ids.vimal));
  assert.equal(d.o.reduce((a,x)=>a+Number(x[3]),0),7000);
  assert.equal(d.rank.range.r,1);
});

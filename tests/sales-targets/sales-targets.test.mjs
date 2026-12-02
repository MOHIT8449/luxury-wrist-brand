import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_sales_targets_plan_setup.sql on a tiny copy of the tables it reads (no live database).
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
`);
const people=[['admin','admin','MOHIT'],['harsh','manager','HARSH'],['vishal','manager','VISHAL'],['mayur','sales','MAYUR'],['nadeem','sales','NADEEM'],['vimal','sales','VIMAL'],['accounts','accounts','ACC']];
for(const [k,r,n] of people)await db.query('insert into user_profiles values($1,$2,true,$3)',[ids[k],r,n]);
for(const k of ['mayur','nadeem','vimal'])await db.query("insert into lwb_salesmen(user_id,kind) values($1,'FIELD')",[ids[k]]);
await db.exec(`INSERT INTO lwb_companies VALUES ('00000000-0000-4000-9000-000000000001','COCA-COLA',null),('00000000-0000-4000-9000-000000000002','RAJNIGANDHA','BOX');
INSERT INTO sku_master VALUES ('600ML MAAZA','00000000-0000-4000-9000-000000000001'),('RAJNIGANDHA 9G','00000000-0000-4000-9000-000000000002');
GRANT USAGE ON SCHEMA public,auth TO authenticated;`);
await db.exec(await sql('lwb_sales_targets_plan_setup.sql'));
await db.exec(await sql('lwb_sales_targets_plan_setup.sql')); // safe to run again
await db.exec(await sql('lwb_target_focus_many_setup.sql'));await db.exec(await sql('lwb_target_focus_many_setup.sql'));

const today=(await db.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
const month=today.slice(0,8)+'01';
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const data=async()=>(await call('select public.lwb_target_data($1::date,$2::date) j',[month,today]))[0].j;
const save=p=>call('select public.lwb_target_save($1::jsonb) j',[JSON.stringify(p)]).then(r=>r[0].j);

// orders today: Nadeem (by sales person name) 2 POs, Mayur (made by his login) 1 PO, a cancelled PO
const party=async n=>(await db.query('insert into lwb_customer_master(customer_name) values($1) returning id',[n])).rows[0].id;
const pA=await party('SHREE GANESH TRADERS'),pB=await party('NAVKAR TRADING'),pC=await party('OM SAI MART');
await db.query('insert into lwb_party_salesman values($1,$2),($3,$2),($4,$5)',[pA,ids.nadeem,pB,pC,ids.mayur]);
async function po(party,amt,{sp=null,by=null,status='approved',sku='600ML MAAZA',qty=10}={}){
  const id=(await db.query("insert into orders(customer_name,order_date,total_amount,sales_person,created_by,status) values($1,now(),$2,$3,$4,$5) returning id",[party,amt,sp,by,status])).rows[0].id;
  await db.query('insert into order_items values($1,$2,$3,null,$4)',[id,sku,qty,amt/qty]);
}
await po('shree ganesh traders ',30000,{sp:'Nadeem'});
await po('SHREE GANESH TRADERS',9000,{sp:'NADEEM',sku:'RAJNIGANDHA 9G',qty:3});
await po('OM SAI MART',20000,{by:ids.mayur});
await po('NAVKAR TRADING',50000,{sp:'NADEEM',status:'cancelled'});

test('admin saves the chain; total must equal the company target',async()=>{
  await as('admin');
  await assert.rejects(save({month,company:{amount:1000000},people:[{id:ids.nadeem,head_id:ids.harsh,amount:500000}]}),/not equal to the company target/);
  const r=await save({month,company:{amount:1500000,cases:900},people:[
    {id:ids.harsh,amount:0},{id:ids.vishal,amount:0},
    {id:ids.mayur,head_id:ids.harsh,amount:500000,cases:300},{id:ids.nadeem,head_id:ids.harsh,amount:600000,cases:400},
    {id:ids.vimal,head_id:ids.vishal,amount:400000,cases:200}],
    skus:[{sku:'600ml maaza',company:1000,per:{[ids.mayur]:300,[ids.nadeem]:400}}],
    days_for:[ids.nadeem],days:[{id:ids.nadeem,day:month,amount:50000},{id:ids.nadeem,day:today.slice(0,8)+'02',off:true}]});
  assert.equal(r.people,5);
  const t=(await db.query('select count(*)::int n, sum(target_amount)::numeric s from lwb_sales_targets where month=$1 and salesman_id is not null',[month])).rows[0];
  assert.equal(t.n,3);assert.equal(Number(t.s),1500000);
  assert.equal((await db.query('select head_id from lwb_salesmen where user_id=$1',[ids.vimal])).rows[0].head_id,ids.vishal);
  assert.equal((await db.query("select qty from lwb_target_skus where sku_key='600ML MAAZA' and salesman_id is null")).rows[0].qty,'1000.00');
  assert.equal((await db.query('select count(*)::int n from lwb_target_days')).rows[0].n,2);
  // SKU given to team more than the company target
  await assert.rejects(save({month,company:{amount:1500000},people:[],skus:[{sku:'600ML MAAZA',company:100,per:{[ids.mayur]:300}}]}),/more than the company target/);
});

test('only Admin saves targets',async()=>{
  for(const w of ['harsh','nadeem','accounts']){await as(w);await assert.rejects(save({month,company:{amount:0},people:[]}),/Only Admin/)}
});

test('Admin sees everyone, sales credited by sales person / login, cancelled left out',async()=>{
  await as('admin');const d=await data();
  assert.equal(d.people.length,5);
  const sum=id=>d.o.filter(x=>x[0]===id).reduce((a,x)=>a+Number(x[3]),0);
  assert.equal(sum(ids.nadeem),39000);assert.equal(sum(ids.mayur),20000);
  assert.equal(d.company[0].amount,1500000);
  assert.deepEqual(d.sku_info['RAJNIGANDHA 9G'],['RAJNIGANDHA','IC']);
  assert.ok(d.l.some(x=>x[0]===ids.nadeem&&x[2]==='RAJNIGANDHA 9G'&&Number(x[3])===3));
});

test('Sales Head sees himself + his team only',async()=>{
  await as('harsh');const d=await data();
  assert.deepEqual(d.people.map(p=>p.name).sort(),['HARSH','MAYUR','NADEEM']);
  assert.ok(d.company.length===1);
  assert.ok(!d.o.some(x=>x[0]===ids.vimal));
});

test('Salesman sees only himself, his rank, no company target',async()=>{
  await as('nadeem');const d=await data();
  assert.deepEqual(d.people.map(p=>p.name),['NADEEM']);
  assert.deepEqual(d.company,[]);
  assert.ok(d.skus_t.every(x=>x.id===ids.nadeem));
  assert.ok(d.o.every(x=>x[0]===ids.nadeem));
  assert.deepEqual(d.rank.today,{r:1,n:3});
  assert.equal(d.parties.length,2);
  await assert.rejects(call("select public.lwb_target_focus_save(current_date,$1,'X')",[ids.nadeem]),/Admin or Sales Head/);
});

test('focus parties: Sales Head for his team only, done when the party ordered that day',async()=>{
  await as('harsh');
  await call("select public.lwb_target_focus_save($1::date,$2,'shree ganesh traders','Push Maaza')",[today,ids.nadeem]);
  await call("select public.lwb_target_focus_save($1::date,$2,'NAVKAR TRADING')",[today,ids.nadeem]);
  await assert.rejects(call("select public.lwb_target_focus_save($1::date,$2,'X')",[today,ids.vimal]),/not in your team/);
  await as('nadeem');const d=await data();
  const f=Object.fromEntries(d.focus.map(x=>[x.party,x]));
  assert.equal(f['SHREE GANESH TRADERS'].done,true);assert.equal(Number(f['SHREE GANESH TRADERS'].amount),39000);
  assert.equal(f['NAVKAR TRADING'].done,false); // only a cancelled PO
  await as('harsh');await call('select public.lwb_target_focus_delete($1)',[f['NAVKAR TRADING'].id]);
  await as('nadeem');assert.equal((await data()).focus.length,1);
});

test('focus parties: many at once, From → Till, one row per party per day',async()=>{
  await as('harsh');
  const tomorrow=(await db.query("select ($1::date+2)::text d",[today])).rows[0].d;
  const n=(await call("select public.lwb_target_focus_save_many($1::date,$2::date,$3,array['p1',' P2 ','p1','P3','P4','P5','P6'],'daily')",[today,tomorrow,ids.mayur]))[0].lwb_target_focus_save_many;
  assert.equal(n,18); // 6 parties x 3 days, duplicate p1 once
  await call("select public.lwb_target_focus_save_many($1::date,$1::date,$2,array['P1'])",[today,ids.mayur]); // again: no double
  await assert.rejects(call("select public.lwb_target_focus_save_many($1::date,$1::date,$2,array['X'])",[today,ids.vimal]),/not in your team/);
  await assert.rejects(call("select public.lwb_target_focus_save_many($1::date,($1::date-1),$2,array['X'])",[today,ids.mayur]),/Till date/);
  await as('mayur');
  await assert.rejects(call("select public.lwb_target_focus_save_many($1::date,$1::date,$2,array['X'])",[today,ids.mayur]),/Admin or Sales Head/);
  await as('admin');
  const d=await data();const m=d.focus.filter(f=>f.sm===ids.mayur&&f.date===today);
  assert.equal(m.length,6);assert.equal(m.find(f=>f.party==='P1').note,'daily');
});

test('tables are not readable directly',async()=>{
  await as('admin');
  await assert.rejects(call('select * from lwb_target_focus'),/permission denied/);
});

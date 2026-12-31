import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_direct_vehicle_apart_setup.sql: Direct Vehicle in no salesman's sale or target, only in the company target;
// apart from Delivery pending; Loaded + Delivered by itself when the company truck is confirmed.
const U=n=>'00000000-0000-4000-8000-00000000000'+n;
const ids={admin:U(1),harsh:U(2),mayur:U(3),acc:U(4)},COKE=U(8),RAJ=U(9);
const sql=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const fnOf=(s,n)=>s.match(new RegExp('CREATE OR REPLACE FUNCTION public\\.'+n+'\\([\\s\\S]*?\\$fn\\$[\\s\\S]*?\\$fn\\$;'))[0];
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE user_profiles(id uuid primary key,role text,active boolean,full_name text,mobile text);
CREATE TABLE lwb_customer_master(id uuid default gen_random_uuid() primary key,customer_name text,city text,is_active boolean default true);
CREATE TABLE lwb_salesmen(user_id uuid primary key references user_profiles(id),kind text,area text,updated_at timestamptz,updated_by uuid);
CREATE TABLE lwb_party_salesman(customer_id uuid primary key,salesman_id uuid,assigned_at timestamptz default now());
CREATE TABLE lwb_sales_targets(id bigserial primary key,month date,salesman_id uuid references lwb_salesmen(user_id),target_amount numeric default 0,target_cases numeric default 0,updated_at timestamptz,updated_by uuid);
CREATE TABLE orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,status text default 'approved',transportation text,order_date timestamptz,created_at timestamptz default now(),total_amount numeric,total_qty numeric,sales_person text,created_by uuid);
CREATE TABLE order_items(id uuid default gen_random_uuid() primary key,order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric,rate numeric);
CREATE TABLE lwb_companies(id uuid primary key,name text,pack_unit text);
CREATE TABLE sku_master(sku_name text,company_id uuid);
CREATE TABLE lwb_user_companies(user_id uuid,company_id uuid,updated_by uuid,primary key(user_id,company_id));
CREATE TABLE lwb_company_targets(id bigserial primary key,month date not null,company_id uuid not null,salesman_id uuid references user_profiles(id),target_amount numeric default 0,target_cases numeric default 0,updated_at timestamptz default now(),updated_by uuid);
CREATE UNIQUE INDEX ON lwb_company_targets(month,company_id,coalesce(salesman_id,'00000000-0000-0000-0000-000000000000'::uuid));
CREATE FUNCTION lwb_my_companies() RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT NULL::uuid[] $$;
CREATE FUNCTION lwb_is_direct(p_tr text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT upper(btrim(split_part(coalesce(p_tr,''),'|',1))) LIKE 'DIRECT%' $$;
CREATE FUNCTION lwb_order_pending(p text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(lower(btrim(p)),'') IN ('','pending','submitted','pending_approval','new') $$;
CREATE FUNCTION lwb_order_has_company(o uuid,c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM public.order_items i JOIN public.sku_master s ON s.sku_name=i.sku_name WHERE i.order_id=o AND s.company_id=c) $$;
CREATE FUNCTION lwb_active_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT lower(role) FROM public.user_profiles WHERE id=auth.uid() $$;
CREATE TABLE lwb_delivery_reports(order_id uuid,delivery_status text,reported_at timestamptz);
CREATE TABLE lwb_admin_order_marks(id uuid primary key default gen_random_uuid(),order_id uuid not null,kind text not null,mark_date date not null,old_status text,note text,marked_by uuid not null,marked_by_name text,marked_by_role text,marked_at timestamptz not null default now(),unique(order_id,kind));
CREATE TABLE lwb_loading_qty_checks(order_id uuid primary key,status text not null,lines jsonb not null default '[]',approved_cs numeric,loaded_cs numeric,loaded_by uuid,loaded_by_name text,loaded_at timestamptz default now(),decided_by uuid,decided_by_name text,decided_at timestamptz,note text,times int not null default 1);
CREATE TABLE lwb_direct_vehicle(order_id uuid primary key,truck_id bigint,truck_label text,final_lines jsonb not null default '[]',final_amount numeric,final_cases numeric,final_at timestamptz,note text,closed boolean not null default false,updated_at timestamptz default now(),updated_by uuid,updated_by_name text);
CREATE TABLE erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE TABLE dispatch_assignments(id bigserial primary key,order_id uuid,vehicle_no text);
CREATE FUNCTION lwb_payment_head_me() RETURNS text LANGUAGE sql AS $$ SELECT 'ADMIN' $$;
CREATE FUNCTION lwb_payment_head_brands() RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
INSERT INTO lwb_companies VALUES ('${COKE}','COCA-COLA','CASE'),('${RAJ}','RAJNIGANDHA','BOX');
INSERT INTO sku_master VALUES ('MAAZA','${COKE}'),('SPRITE','${COKE}'),('RG','${RAJ}');
GRANT USAGE ON SCHEMA public,auth TO authenticated;`);
for(const [k,r,n] of [['admin','admin','MOHIT'],['harsh','manager','HARSH'],['mayur','sales','MAYUR'],['acc','accounts','ACC']])await db.query('insert into user_profiles values($1,$2,true,$3)',[ids[k],r,n]);
await db.query("insert into lwb_salesmen(user_id,kind) values($1,'FIELD')",[ids.mayur]);
for(const f of ['lwb_sales_targets_plan_setup.sql','lwb_sales_targets_brand_setup.sql','lwb_sales_targets_party_credit_setup.sql'])await db.exec(await sql(f));
await db.exec(fnOf(await sql('lwb_payment_head_setup.sql'),'lwb_payment_head_sales'));
await db.exec(fnOf(await sql('lwb_rajni_direct_out_setup.sql'),'lwb_orders_step_role_guard'));
await db.exec(fnOf(await sql('lwb_loading_qty_ok_setup.sql'),'lwb_loading_qty_check'));
await db.exec(`CREATE TRIGGER trg_lwb_orders_step_role_guard BEFORE UPDATE OF status ON orders FOR EACH ROW EXECUTE FUNCTION lwb_orders_step_role_guard();
CREATE TRIGGER trg_lwb_loading_qty_check AFTER UPDATE OF status ON orders FOR EACH ROW EXECUTE FUNCTION lwb_loading_qty_check();`);
const mine=await sql('lwb_direct_vehicle_apart_setup.sql');
await db.exec(mine);
const snap=async()=>(await db.query("select md5(string_agg(pg_get_functiondef(oid),'' order by oid)) h from pg_proc where pronamespace='public'::regnamespace")).rows[0].h;
const h1=await snap();await db.exec(mine);assert.equal(await snap(),h1,'second run changes nothing');

const one=async(q,a=[])=>Object.values((await db.query(q,a)).rows[0])[0];
const as=w=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[w]||'']);
const rpc=async(w,q)=>{await as(w);await db.exec('SET ROLE authenticated');try{return await one('select '+q)}finally{await db.exec('RESET ROLE')}};
let no=0;
const po=async(tr,lines,{st='approved',by='mayur',sp='MAYUR'}={})=>{
  const id=await one("insert into orders(order_no,customer_name,order_date,total_amount,total_qty,sales_person,created_by,status,transportation) values($1,'SAMPLE DIRECT PARTY','2026-12-10T10:00:00+05:30',$2,$3,$4,$5,$6,$7) returning id",
    ['LXY-'+ ++no,lines.reduce((a,[,q,r])=>a+q*r,0),lines.reduce((a,l)=>a+l[1],0),sp,ids[by],st,tr]);
  for(const [s,q,r] of lines)await db.query('insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values($1,$2,$3,$3,$4)',[id,s,q,r]);
  return id;
};
await po('DELIVERY',[['MAAZA',10,100]]);
const D1=await po('DIRECT VEHICLE',[['MAAZA',100,100],['SPRITE',50,200]]);
const D2=await po('DIRECT VEHICLE',[['MAAZA',30,100]],{st:'pending_approval',by:'harsh',sp:'HARSH'});
await po('DIRECT VEHICLE',[['MAAZA',999,100]],{st:'cancelled'});

test('target: in no person, only in the company (Admin) target',async()=>{
  const q="lwb_target_data('2026-12-01'::date,'2026-12-31'::date)";
  const a=await rpc('admin',q);
  assert.equal(a.o.reduce((s,x)=>s+Number(x[3]),0),1000);
  assert.equal(a.l.reduce((s,x)=>s+Number(x[3]),0),10);
  assert.deepEqual(a.direct.map(x=>[x[0],Number(x[2]),x[3]]),[[COKE,23000,2]]);
  assert.deepEqual(a.direct_l.map(x=>[x[1],Number(x[2])]).sort(),[['MAAZA',130],['SPRITE',50]]);
  for(const w of ['harsh','mayur'])assert.equal((await rpc(w,q)).direct,undefined);
});
test('sales of a day: no salesman gets it, its own line',async()=>{
  const s=await rpc('admin',"lwb_payment_head_sales('2026-12-10'::date)");
  assert.equal(Number(s.sum.amount),1000);assert.equal(s.orders.length,1);
  assert.deepEqual([s.direct.orders,Number(s.direct.amount)],[2,23000]);
  assert.equal(Number(s.people.find(p=>p.name==='HARSH').amount),0);
});
test('pending apart; only Admin / Sales Head read it',async()=>{
  const p=await rpc('harsh','lwb_direct_summary()');
  assert.deepEqual([p.count,Number(p.amount),Number(p.cases),p.waiting],[2,23000,180,1]);
  assert.equal(await one('select (lwb_direct_pending($1)->>\'count\')::int',[RAJ]),0);
  await assert.rejects(rpc('mayur','lwb_direct_summary()'),/Admin and Sales Head only/);
  await assert.rejects(rpc('acc','lwb_direct_summary()'),/Admin and Sales Head only/);
  await assert.rejects(rpc('admin','lwb_direct_pending()'),/permission denied/);
  await assert.rejects(rpc('admin',"lwb_direct_sales('2026-12-01','2026-12-31')"),/permission denied/);
  await as('admin');await db.exec('SET ROLE anon');await assert.rejects(db.query('select lwb_direct_summary()'),/permission denied/);await db.exec('RESET ROLE');
});
const confirmTruck=async(who,id,cs)=>{
  await as(who);
  const it=(await db.query('select id,sku_name from order_items where order_id=$1',[id])).rows;
  await db.query(`insert into lwb_direct_vehicle(order_id,truck_label,final_lines,final_amount,final_cases,final_at,updated_by,updated_by_name) values($1,'31 Dec 24P',$2,1,$3,now(),$4,'X')
    on conflict(order_id) do update set final_lines=excluded.final_lines,final_cases=excluded.final_cases,final_at=now()`,[id,JSON.stringify(it.map(i=>({item_id:i.id,cs:cs[i.sku_name]}))),Object.values(cs).reduce((a,b)=>a+b,0),ids[who]]);
};
const st=id=>one('select status from orders where id=$1',[id]);
const mark=id=>one("select count(*)::int from lwb_admin_order_marks where order_id=$1 and kind='DELIVERED'",[id]);
test('truck confirmed (short): loaded qty = what the company sent, Delivered, no qty OK needed',async()=>{
  await confirmTruck('acc',D1,{MAAZA:90,SPRITE:50});
  assert.equal(await st(D1),'loaded');assert.equal(await mark(D1),1);
  assert.equal(Number(await one("select loaded_qty from order_items where order_id=$1 and sku_name='MAAZA'",[D1])),90);
  assert.equal(await one('select status from lwb_loading_qty_checks where order_id=$1',[D1]),'APPROVED');
  assert.equal(await one("select count(*)::int from erp_notifications where notification_type='LOAD_QTY_CHECK'"),0);
  assert.equal((await rpc('admin','lwb_direct_summary()')).count,1);
});
test('truck confirmed before the PO is approved: Delivered on approval; a cancelled or godown PO is never touched',async()=>{
  await confirmTruck('harsh',D2,{MAAZA:30});
  assert.equal(await st(D2),'pending_approval');assert.equal(await mark(D2),0);
  await db.query("update orders set status='approved' where id=$1",[D2]);
  assert.equal(await st(D2),'loaded');assert.equal(await mark(D2),1);
  const g=await po('DELIVERY',[['MAAZA',5,100]]);await confirmTruck('harsh',g,{MAAZA:5});
  assert.equal(await st(g),'approved');assert.equal(await mark(g),0);
  await assert.rejects(db.query("update orders set status='loaded' where id=$1",[g]),/Only the Godown Manager/);
});

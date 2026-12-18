import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_direct_dispatch_setup.sql on PGlite, after lwb_ecrs_order_setup.sql + lwb_purchase_stages_setup.sql.
// Orders, stock, tasks, PagarGuru, pallets and party offers are small stand-ins with the live column names.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  head2:'00000000-0000-4000-8000-000000000006',godown:'00000000-0000-4000-8000-000000000003',
  acc:'00000000-0000-4000-8000-000000000004',sales:'00000000-0000-4000-8000-000000000005'};
const roles={admin:'admin',head:'manager',head2:'manager',godown:'warehouse',acc:'accounts',sales:'sales'};
const names={admin:'MOHIT VAGHELA',head:'HARSH HEAD',head2:'VISHAL HEAD',godown:'GODOWN',acc:'ACC',sales:'SALES'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text,mobile text);
CREATE FUNCTION public.lwb_rate_editor() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND lower(p.role) IN ('admin','manager')) $$;
CREATE TABLE public.sku_master(id uuid primary key default gen_random_uuid(),sku_name text,cases_per_pallet numeric,pcs_per_case int default 24,is_active boolean default true);
CREATE FUNCTION public.lwb_sku_id_of(p text) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE TABLE public.lwb_goods_inward(id uuid primary key default gen_random_uuid(),invoice_no text,supplier_name text,
  invoice_date date,received_date date,vehicle_no text,created_at timestamptz default now());
CREATE TABLE public.lwb_goods_inward_items(id bigserial primary key,inward_id uuid,sku_id uuid,cases numeric,pcs numeric,quantity_pcs int);
CREATE TABLE public.lwb_purchase_bill_log(id bigserial primary key,action text,inward_id uuid,new_inward_id uuid);
CREATE TABLE public.lwb_warehouses(id uuid primary key default gen_random_uuid(),warehouse_code text);
CREATE TABLE public.lwb_inventory_movements(id uuid primary key default gen_random_uuid(),warehouse_id uuid not null,sku_id uuid not null,
  movement_type text not null,stock_bucket text not null default 'SALEABLE',quantity_pcs int not null check (quantity_pcs<>0),
  reference_no text,remarks text,created_at timestamptz default now());
CREATE TABLE public.orders(id uuid primary key default gen_random_uuid(),order_no text,order_date date default current_date,customer_name text,
  status text,transportation text,total_qty numeric,total_amount numeric,total_weight numeric,priority text,created_at timestamptz default now(),created_by uuid);
CREATE TABLE public.order_items(id uuid primary key default gen_random_uuid(),order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,
  loaded_qty numeric,rate numeric,created_at timestamptz default now());
CREATE TABLE public.dispatch_assignments(id bigserial primary key,order_id uuid,loading_completed_at timestamptz);
CREATE TABLE public.lwb_admin_order_marks(order_id uuid,kind text,mark_date date,marked_at timestamptz);
CREATE TABLE public.lwb_quick_slips(order_id uuid,created_at timestamptz);
CREATE TABLE public.lwb_delivery_reports(order_id uuid,delivery_status text,reported_at timestamptz);
CREATE TABLE public.lwb_companies(id uuid primary key default gen_random_uuid(),name text);
CREATE TABLE public.lwb_order_co(order_id uuid,company_id uuid);
CREATE FUNCTION public.lwb_order_company(p_order_id uuid) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT company_id FROM public.lwb_order_co WHERE order_id=p_order_id $$;
CREATE TABLE public.lwb_direct_vehicle(order_id uuid primary key,truck_id bigint,truck_label text,final_lines jsonb not null default '[]',
  final_amount numeric,final_cases numeric,final_at timestamptz,note text,closed boolean not null default false,
  updated_at timestamptz not null default now(),updated_by uuid default auth.uid(),updated_by_name text);
CREATE TABLE public.lwb_customer_master(id bigserial primary key,customer_name text,mobile text,is_active boolean default true,merged_into bigint);
CREATE TABLE public.lwb_sp_entries(id uuid primary key default gen_random_uuid(),entry_date date not null,entry_type text not null,party_name text,
  pallets int not null default 0,sheets int not null default 0,order_id uuid,ref_no text,vehicle_no text,note text,source text,
  created_at timestamptz not null default now(),created_by uuid default auth.uid(),verified_at timestamptz,
  check (pallets+sheets>0), check (entry_type like 'COMPANY%' or length(btrim(coalesce(party_name,'')))>0));
CREATE FUNCTION public.lwb_sp_inv_key(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT nullif(upper(regexp_replace(coalesce(p,''),'[^A-Za-z0-9]','','g')),'') $$;
-- tasks (live lwb_task_auto_put)
CREATE SEQUENCE public.lwb_task_batch_seq;
CREATE TABLE public.lwb_tasks(id bigserial primary key,batch_id bigint,title text,details text,due_date date,priority text,status text default 'OPEN',
  assigned_to uuid,assigned_to_name text,assigned_to_role text,assigned_by uuid,assigned_by_name text,assigned_by_role text,
  done_at timestamptz,closed_by uuid,closed_by_name text,reminded_on date,auto_key text,auto_data jsonb,checklist jsonb,allow_pass boolean,
  link_type text,link_id text,link_label text,last_activity_at timestamptz,proof text default 'NONE',proof_path text);
CREATE TABLE public.lwb_task_updates(task_id bigint,body text,by_user uuid,by_name text,status_after text);
CREATE FUNCTION public.lwb_task_notify(a uuid,b text,c text,d text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE TABLE public.lwb_test_clock(id int primary key,at timestamptz);
CREATE FUNCTION public.lwb_task_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE TABLE public.lwb_task_auto_run(id int primary key,last_at timestamptz,last_result jsonb);
CREATE FUNCTION public.lwb_task_appr_sync() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION public.lwb_task_os_sync() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION public.lwb_task_pcheck_sync() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
-- PagarGuru
CREATE TABLE public.lwb_acc_staff(id bigserial primary key,name text,mobile text,active boolean default true,user_id uuid,pg_code text);
CREATE FUNCTION public.lwb_pg_code_of(p_staff bigint) RETURNS text LANGUAGE sql STABLE AS $$ SELECT pg_code FROM public.lwb_acc_staff WHERE id=p_staff $$;
CREATE TABLE public.lwb_pg_employee(employee_code text,employee_name text,mobile text,active text);
CREATE TABLE public.lwb_pg_attendance(empl_code text,att_date date,in_time timestamp);
-- party rate offers
CREATE TABLE public.lwb_party_rate_offers(id bigserial primary key,offer_no text,party_name text,party_key text,offer_date date default current_date,
  status text default 'ACTIVE',offer_type text default 'OPEN',valid_from date default current_date,valid_to date,used_order_id uuid);
CREATE TABLE public.lwb_party_rate_offer_lines(id bigserial primary key,offer_id bigint,line_no int,item text,item_key text,rate numeric);
CREATE TABLE public.lwb_rate_packs(id bigserial primary key,pack_name text,active boolean);
CREATE TABLE public.lwb_rate_pack_skus(pack_id bigint,sku_key text);
CREATE FUNCTION public.lwb_party_rate_key(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT upper(btrim(coalesce(p,''))) $$;
CREATE FUNCTION public.lwb_party_rate_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT current_date $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
const put=(await readFile(new URL('./task-auto-put.sql',import.meta.url),'utf8'));
await db.exec(put);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3,$4)',[id,roles[k],names[k],k==='head2'?'98250 11111':null]);
const file=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(await file('lwb_ecrs_order_setup.sql'));
await db.exec(await file('lwb_purchase_stages_setup.sql'));
const mine=await file('lwb_direct_dispatch_setup.sql');
await db.exec(mine);await db.exec(mine); // safe to run again

async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const one=async(q,a=[])=>(await db.query(q,a)).rows[0];
const today=(await one("select lwb_task_today()::text d")).d;
const dayAgo=n=>(new Date(Date.parse(today)-n*864e5)).toISOString().slice(0,10);
const wh=(await one("insert into lwb_warehouses(warehouse_code) values('MAIN') returning id")).id;
const coke=(await one("insert into lwb_companies(name) values('Coca-Cola HCCB') returning id")).id;
const rajni=(await one("insert into lwb_companies(name) values('Rajnigandha') returning id")).id;
const sku=async n=>(await one("insert into sku_master(sku_name,cases_per_pallet,pcs_per_case) values($1,60,24) returning id",[n])).id;
const TU=await sku('THUMS UP 250ML'),SP=await sku('SPRITE 600ML');
const po=async(party,tr,lines,co=coke,status='approved')=>{
  const o=(await one("insert into orders(order_no,customer_name,status,transportation,total_qty,total_amount) values($1,$2,$3,$4,$5,$6) returning id",
    ['PO-'+Math.random().toString(36).slice(2,7),party,status,tr,lines.reduce((s,l)=>s+l[1],0),lines.reduce((s,l)=>s+l[1]*l[2],0)])).id;
  for(const [n,q,r,ld] of lines)await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,loaded_qty,rate) values($1,$2,$3,$3,$4,$5)",[o,n,q,ld??null,r]);
  await db.query("insert into lwb_order_co values($1,$2)",[o,co]);
  return o;
};
const truck=async(day,rows=[{sku_id:TU,name:'TU',pal:2}],by=ids.head)=>(await one("insert into lwb_ecrs_trucks(day,cap,rows,created_by) values($1,24,$2,$3) returning id",[day,JSON.stringify(rows),by])).id;
const bill=async(inv,veh,lines)=>{
  const b=(await one("insert into lwb_goods_inward(invoice_no,supplier_name,invoice_date,received_date,vehicle_no) values($1,'HCCB',current_date,current_date,$2) returning id",[inv,veh])).id;
  for(const [s,pcs] of lines){
    await db.query("insert into lwb_goods_inward_items(inward_id,sku_id,cases,quantity_pcs) values($1,$2,$3,$4)",[b,s,pcs/24,pcs]);
    await db.query("insert into lwb_inventory_movements(warehouse_id,sku_id,movement_type,quantity_pcs,reference_no) values($1,$2,'PURCHASE_IN',$3,'GIN:'||$4)",[wh,s,pcs,b]);
  }
  return b;
};
const stock=async s=>Number((await one("select coalesce(sum(quantity_pcs),0) q from lwb_inventory_movements where sku_id=$1 and stock_bucket='SALEABLE'",[s])).q);
const tasks=async k=>(await db.query("select t.*,u.full_name who from lwb_tasks t join user_profiles u on u.id=t.assigned_to where auto_key like $1 order by id",[k])).rows;

test('Direct dispatch PO: not booked, not loaded out of the godown, not pending delivery', async()=>{
  // stock count cut so load-out after it counts
  await db.query("insert into lwb_inventory_movements(warehouse_id,sku_id,movement_type,quantity_pcs,reference_no,created_at) values($1,$2,'ADJUSTMENT',2400,'COUNT-1',now()-interval '1 day')",[wh,SP]);
  const g=await po('GODOWN PARTY','DELIVERY',[['SPRITE 600ML',10,400,10]],coke,'loaded');
  const d=await po('DIRECT PARTY','DIRECT VEHICLE',[['SPRITE 600ML',50,400,50]],coke,'loaded');
  await db.query("insert into dispatch_assignments(order_id,loading_completed_at) values($1,now()),($2,now())",[g,d]);
  const lo=await one("select out_pcs from lwb_count_load_out() where sku_id=$1",[SP]);
  assert.equal(Number(lo.out_pcs),10*24,'only the godown PO is a load-out');
  const p1=await po('DIRECT P2','DIRECT VEHICLE',[['THUMS UP 250ML',30,300]]);
  const p2=await po('GODOWN P2','DELIVERY',[['THUMS UP 250ML',7,300]]);
  await as('head');
  const s=(await call("select lwb_po_approval_summary(current_date-30,current_date) j"))[0].j;
  const pend=(await call("select id from lwb_po_summary_orders('pending',current_date-30,current_date)")).map(r=>r.id);
  assert.ok(pend.includes(p2)&&pend.includes(g));
  assert.ok(!pend.includes(p1)&&!pend.includes(d),'direct POs are not pending godown delivery');
  assert.equal(s.pending.count,pend.length);
  assert.equal((await one("select lwb_is_direct('direct vehicle|note') a")).a,true);
  assert.equal((await one("select lwb_is_direct('SELF PICKUP') a")).a,false);
});

test('ECRS list: a final below the company suggestion needs a reason', async()=>{
  const L=(cs,sug,why)=>JSON.stringify([{sku_id:TU,name:'THUMS UP 250ML',cs,sug,why}]);
  await assert.rejects(db.query("insert into lwb_ecrs_days(day,lines) values('2026-12-01',$1)",[L(100,120,'')]),/REASON_NEEDED/);
  await db.query("insert into lwb_ecrs_days(day,lines) values('2026-12-01',$1)",[L(100,120,'Godown full')]);
  await db.query("update lwb_ecrs_days set lines=$1 where day='2026-12-01'",[L(150,120,'')]); // more is fine
  await db.query("update lwb_ecrs_days set lines=$1 where day='2026-12-01'",[JSON.stringify([{sku_id:TU,cs:5}])]); // old line without sug
});

test('Truck: Direct party needs a Coca-Cola Direct dispatch PO, one truck per PO; Admin / Sales Head only', async()=>{
  const t=await truck(dayAgo(1)),t2=await truck(dayAgo(1));
  const d=await po('RAM TRADERS','DIRECT VEHICLE',[['THUMS UP 250ML',100,300]]);
  const g=await po('GODOWN ONE','DELIVERY',[['THUMS UP 250ML',5,300]]);
  const r=await po('RAJNI PARTY','DIRECT VEHICLE',[['RAJNIGANDHA',5,300]],rajni);
  await as('acc');
  await assert.rejects(call("select lwb_ecrs_truck_dest($1,'DIRECT',$2)",[t,d]),/Only Admin or Sales Head/);
  await as('head');
  await assert.rejects(call("select lwb_ecrs_truck_dest($1,'DIRECT',$2)",[t,g]),/not a Direct dispatch PO/);
  await assert.rejects(call("select lwb_ecrs_truck_dest($1,'DIRECT',$2)",[t,r]),/Coca-Cola POs only/);
  const j=(await call("select lwb_ecrs_truck_dest($1,'DIRECT',$2) j",[t,d]))[0].j;
  assert.equal(j.party,'RAM TRADERS');
  await assert.rejects(call("select lwb_ecrs_truck_dest($1,'DIRECT',$2)",[t2,d]),/already on truck/);
  const dv=await one("select * from lwb_direct_vehicle where order_id=$1",[d]);
  assert.equal(Number(dv.truck_id),Number(t));assert.match(dv.truck_label,/Order \d+/);
  await call("select lwb_ecrs_truck_dest($1,'GODOWN',null)",[t]);
  assert.equal((await one("select dest,order_id from lwb_ecrs_trucks where id=$1",[t])).order_id,null);
  assert.equal((await one("select truck_id from lwb_direct_vehicle where order_id=$1",[d])).truck_id,null);
});

test('Confirm a DIRECT truck: PO cut to what came, pallets to the party, godown stock does not move', async()=>{
  const t=await truck(dayAgo(1),[{sku_id:TU,name:'TU',pal:2},{sku_id:SP,name:'SP',pal:1}]);
  const d=await po('SHREE AGENCY','DIRECT VEHICLE',[['THUMS UP 250ML',120,300],['SPRITE 600ML',60,400]]);
  await db.query("insert into lwb_customer_master(customer_name,mobile) values('Shree Agency','98250 12345')");
  await as('head');
  await call("select lwb_ecrs_truck_dest($1,'DIRECT',$2)",[t,d]);
  const before=await stock(TU);
  // company sent TU 100 (short 20), SP 80 (more than PO: only 60 counts)
  const j=(await call("select lwb_ecrs_confirm($1,'GJ05AB1234','INV-77',current_date,$2,24,2) j",[t,JSON.stringify([{sku_id:TU,name:'TU',cs:100},{sku_id:SP,name:'SP',cs:80}])]))[0].j;
  assert.equal(j.mobile,'9825012345');assert.equal(Number(j.final_cases),160);assert.equal(Number(j.po_cases),180);
  const dv=await one("select * from lwb_direct_vehicle where order_id=$1",[d]);
  assert.equal(Number(dv.final_amount),100*300+60*400);
  assert.match(dv.note,/160 of 180/);
  const tr=await one("select * from lwb_ecrs_trucks where id=$1",[t]);
  assert.ok(tr.confirm_at&&tr.dispatched_at);assert.equal(tr.confirm_name,'HARSH HEAD');assert.equal(tr.pallets,24);
  const sp=(await db.query("select entry_type,party_name,pallets,sheets,order_id from lwb_sp_entries where source='ECRS_DIRECT' order by entry_type")).rows;
  assert.deepEqual(sp.map(x=>[x.entry_type,x.pallets,x.sheets]),[['COMPANY_IN',24,2],['PARTY_OUT',24,2]]);
  assert.equal(sp[1].party_name,'SHREE AGENCY');assert.equal(sp[1].order_id,d);
  // confirm again with other pallets: same 2 rows, changed
  await call("select lwb_ecrs_confirm($1,'GJ05AB1234','INV-77',current_date,$2,22,0)",[t,JSON.stringify([{sku_id:TU,cs:100},{sku_id:SP,cs:80}])]);
  assert.equal(Number((await one("select count(*) n, sum(pallets) p from lwb_sp_entries where source='ECRS_DIRECT'")).p),44);
  // Purchase Register popup sends no pallets: they stay
  await call("select lwb_ecrs_confirm($1,'GJ05AB1234','INV-77',current_date,$2)",[t,JSON.stringify([{sku_id:TU,cs:100},{sku_id:SP,cs:80}])]);
  assert.equal(Number((await one("select pallets from lwb_ecrs_trucks where id=$1",[t])).pallets),22);
  assert.equal(Number((await one("select sum(pallets) p from lwb_sp_entries where source='ECRS_DIRECT'")).p),44);
  // purchase bill of this truck: in and out together
  const b=await bill('INV-77','GJ05AB1234',[[TU,100*24],[SP,80*24]]);
  assert.equal(Number((await one("select ecrs_truck_id from lwb_purchase_stage where inward_id=$1",[b])).ecrs_truck_id),Number(t));
  assert.equal(await stock(TU),before,'godown stock unchanged');
  const dds=(await db.query("select quantity_pcs,remarks from lwb_inventory_movements where reference_no='DDS:'||$1",[b])).rows;
  assert.equal(dds.length,2);assert.match(dds[0].remarks,/SHREE AGENCY/);
  // truck set back to Godown (admin, before confirm only) -> the stock comes back: test via direct update
  await db.query("update lwb_ecrs_trucks set dest='GODOWN' where id=$1",[t]);
  assert.equal(await stock(TU),before+2400);
  await db.query("update lwb_ecrs_trucks set dest='DIRECT' where id=$1",[t]);
  assert.equal(await stock(TU),before);
  // after confirm the party cannot change
  await assert.rejects(call("select lwb_ecrs_truck_dest($1,'GODOWN',null)",[t]),/already confirmed/);
});

test('Godown truck bill stays godown stock', async()=>{
  const t=await truck(dayAgo(1));
  await as('head');
  await call("select lwb_ecrs_confirm($1,'GJ01GG0001','INV-G1',current_date,$2,0,0)",[t,JSON.stringify([{sku_id:TU,cs:120}])]);
  const before=await stock(TU);
  await bill('INV-G1','GJ01GG0001',[[TU,2880]]);
  assert.equal(await stock(TU),before+2880);
});

test('10 AM task: Sales Head; Admin when no punch / PagarGuru down / Admin says absent', async()=>{
  await db.exec("delete from lwb_tasks; update lwb_ecrs_trucks set dispatched_at=now() where dispatched_at is null");
  await db.query("update lwb_ecrs_confirm_cfg set since=$1",[dayAgo(5)]);
  const t=await truck(dayAgo(1));
  await truck(today); // today's truck: not yet
  const sync=async()=>(await one("select lwb_task_ecrs_confirm_sync() j")).j;
  const hour=(await one("select extract(hour from now() at time zone 'Asia/Kolkata')::int h")).h;
  if(hour<10){ // before 10 nothing is made
    await sync();assert.equal((await tasks('ECRS_CONFIRM:%')).length,0);return;
  }
  // PagarGuru works (someone punched); the Sales Head (maker of the truck) is not in PagarGuru: stays with him
  await db.query("insert into lwb_pg_attendance values('10001',$1,now())",[today]);
  await sync();
  let k=await tasks('ECRS_CONFIRM:'+t);assert.equal(k.length,1);assert.equal(k[0].who,'HARSH HEAD');assert.match(k[0].link_id,/ecrs\.html\?day=.*&truck=/);
  // PagarGuru: someone punched, the Sales Head (linked by staff row) not -> Admin
  await db.query("insert into lwb_acc_staff(name,user_id,pg_code) values('HARSH HEAD',$1,'10099')",[ids.head]);
  await sync();
  k=await tasks('ECRS_CONFIRM:'+t);
  assert.deepEqual(k.map(x=>[x.who,x.status]),[['HARSH HEAD','DONE'],['MOHIT VAGHELA','OPEN']]);
  assert.match(k[1].details,/no PagarGuru punch/);
  // he punches -> back to him
  await db.query("insert into lwb_pg_attendance values('10099',$1,now())",[today]);
  await sync();
  k=(await tasks('ECRS_CONFIRM:'+t)).filter(x=>x.status==='OPEN');assert.equal(k[0].who,'HARSH HEAD');
  const late=(await tasks('ECRS_CONFIRM_LATE')).filter(x=>x.status==='OPEN');
  if(hour>=12){assert.equal(late.length,1);assert.equal(late[0].who,'MOHIT VAGHELA');assert.match(late[0].checklist[0].t,/Godown/);}
  else assert.equal(late.length,0);
  // Admin: Sales Head absent today
  await as('head');
  await assert.rejects(call("select lwb_ecrs_confirm_set('ABSENT')"),/Only Admin/);
  await as('admin');
  const st=(await call("select lwb_ecrs_confirm_set('ABSENT') j"))[0].j;
  assert.equal(st.why,'ADMIN_ABSENT');assert.equal(st.owner_name,'MOHIT VAGHELA');
  k=(await tasks('ECRS_CONFIRM:'+t)).filter(x=>x.status==='OPEN');assert.equal(k[0].who,'MOHIT VAGHELA');
  await call("select lwb_ecrs_confirm_set('AUTO')");
  // PagarGuru down (no punch of anyone): Admin
  await db.query("delete from lwb_pg_attendance");
  const w=(await one("select lwb_ecrs_confirm_who($1,$2) j",[ids.head,today])).j;
  assert.equal(w.why,'PG_DOWN');assert.equal(w.owner,ids.admin);
  // fixed Sales Head picked by Admin (found in PagarGuru by mobile)
  await db.query("insert into lwb_pg_employee values('10044','Vishal P','9825011111','Yes')");
  await db.query("insert into lwb_pg_attendance values('10044',$1,now())",[today]);
  const st2=(await call("select lwb_ecrs_confirm_set('AUTO',$1,true) j",[ids.head2]))[0].j;
  assert.equal(st2.head_name,'VISHAL HEAD');assert.equal(st2.why,'PRESENT');assert.equal(st2.pg_code,'10044');
  k=(await tasks('ECRS_CONFIRM:'+t)).filter(x=>x.status==='OPEN');assert.equal(k[0].who,'VISHAL HEAD');
  // confirm closes it
  await as('head2');
  await call("select lwb_ecrs_confirm($1,'GJ01X','I-9',current_date,'[]',0,0)",[t]);
  assert.equal((await tasks('ECRS_CONFIRM:'+t)).filter(x=>x.status==='OPEN').length,0);
  await as('admin');await call("select lwb_ecrs_confirm_set('AUTO',null,true)");
  // auto sync job carries it
  const r=(await one("select lwb_task_auto_sync() j")).j;assert.ok(r.ecrs_confirm);
});

test('Party offer channel: direct rate for direct PO only; own channel first', async()=>{
  const off=async(ch,rate,date)=>{const o=(await one("insert into lwb_party_rate_offers(offer_no,party_name,party_key,offer_date) values('OF',$1,'GOPAL',$2) returning id",['Gopal',date])).id;
    await db.query("insert into lwb_party_rate_offer_lines(offer_id,line_no,item,item_key,rate) values($1,1,'THUMS UP 250ML','THUMS UP 250ML',$2)",[o,rate]);
    if(ch)await db.query("update lwb_party_rate_offers set channel=$1 where id=$2",[ch,o]);return o};
  await off(null,445,dayAgo(3));
  const dO=await off('DIRECT',438,dayAgo(5));
  await as('sales');
  const r=async(ch)=>(await call("select lwb_party_offer_rates('Gopal',null,$1) j",[ch]))[0].j.rates[0].rate;
  assert.equal(Number(await r('DIRECT')),438);
  assert.equal(Number(await r('GODOWN')),445);
  assert.equal(Number(await r(null)),445);
  const dpo=await po('GOPAL','DIRECT VEHICLE',[['THUMS UP 250ML',5,438]]);
  assert.equal(Number((await call("select lwb_party_offer_rates('Gopal',$1) j",[dpo]))[0].j.rates[0].rate),438);
  await assert.rejects(call("select lwb_party_rate_offer_channel_set($1,'GODOWN')",[dO]),/Only Admin or Sales Head/);
  await as('head');
  await call("select lwb_party_rate_offer_channel_set($1,'ANY')",[dO]);
  assert.deepEqual((await call("select lwb_party_rate_offer_channels($1) j",[[dO]]))[0].j,{[dO]:'ANY'});
});

test('Return letter printed: signed page task with photo; photo kept on the entry', async()=>{
  await as('head');
  const e=(await one("insert into lwb_sp_entries(entry_date,entry_type,pallets,sheets,ref_no,vehicle_no) values(current_date,'COMPANY_OUT',120,10,'LR-5','GJ05ZZ9') returning id,signed_task_id")).id;
  const k=await tasks('SP_SIGNED:'+e);
  assert.equal(k.length,1);assert.equal(k[0].proof,'PHOTO');assert.match(k[0].details,/120 pallets, 10 sheets/);
  assert.equal(Number((await one("select signed_task_id from lwb_sp_entries where id=$1",[e])).signed_task_id),Number(k[0].id));
  await db.query("update lwb_tasks set proof_path='u/sign.jpg', status='DONE' where id=$1",[k[0].id]);
  const s=await one("select signed_path,signed_at from lwb_sp_entries where id=$1",[e]);
  assert.equal(s.signed_path,'u/sign.jpg');assert.ok(s.signed_at);
  // other entry types: no task
  await db.query("insert into lwb_sp_entries(entry_date,entry_type,party_name,pallets) values(current_date,'PARTY_IN','X',3)");
  assert.equal((await tasks('SP_SIGNED:%')).length,1);
});

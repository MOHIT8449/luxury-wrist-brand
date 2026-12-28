import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_rajni_direct_out_setup.sql on an empty PGlite database (no live data).
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',accounts:'00000000-0000-4000-8000-000000000003',gm:'00000000-0000-4000-8000-000000000006'};
const RG='10000000-0000-4000-8000-000000000001', CC='10000000-0000-4000-8000-000000000002';
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE FUNCTION public.lwb_active_role() RETURNS text LANGUAGE sql AS $$ SELECT lower(role) FROM public.user_profiles WHERE id=auth.uid() $$;
CREATE TABLE public.lwb_companies(id uuid primary key,name text,quick_slip boolean default false);
CREATE TABLE public.sku_master(id uuid default gen_random_uuid() primary key,sku_name text,company_id uuid);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,status text,created_at timestamptz default now());
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric,rate numeric);
CREATE TABLE public.dispatch_assignments(id uuid default gen_random_uuid() primary key,order_id uuid,vehicle_no text,driver_name text,loading_started_at timestamptz,loading_completed_at timestamptz);
CREATE TABLE public.lwb_quick_slips(order_id uuid primary key,company_id uuid);
CREATE TABLE public.lwb_tally_invoices(order_id uuid);
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key,out_at timestamptz default now(),out_by uuid,out_by_name text);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE TABLE public.lwb_tasks(id bigserial primary key,auto_key text,assigned_to uuid,status text,title text,checklist jsonb);
CREATE FUNCTION public.lwb_task_auto_put(p_key text,p_to uuid,p_title text,p_details text,p_due date,p_link text,p_data jsonb,p_steps jsonb,p_open boolean)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF NOT p_open THEN UPDATE public.lwb_tasks SET status='DONE' WHERE auto_key=p_key AND assigned_to=p_to AND status='OPEN'; RETURN 'closed'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_tasks WHERE auto_key=p_key AND assigned_to=p_to AND status='OPEN') THEN
    UPDATE public.lwb_tasks SET title=p_title, checklist=p_steps WHERE auto_key=p_key AND assigned_to=p_to AND status='OPEN'; RETURN 'updated'; END IF;
  INSERT INTO public.lwb_tasks(auto_key,assigned_to,status,title,checklist) VALUES (p_key,p_to,'OPEN',p_title,p_steps); RETURN 'new';
END $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
await db.query(`insert into user_profiles values($1,'Mohit','admin',true),($2,'Vinas','manager',true),($3,'Yogesh','accounts',true),($4,'Godown','warehouse',true)`,[ids.admin,ids.head,ids.accounts,ids.gm]);
await db.query(`insert into lwb_companies values($1,'RAJNIGANDHA',true),($2,'COCA-COLA',false)`,[RG,CC]);
await db.query(`insert into sku_master(sku_name,company_id) values('RG 2.2GM',$1),('COKE 300',$2)`,[RG,CC]);
await db.exec(await readFile(new URL('../../lwb_rajni_direct_out_setup.sql',import.meta.url),'utf8'));
// Status guard as live (function from the setup file): only the Godown Manager (or Admin) marks loaded
await db.exec(`CREATE TRIGGER trg_lwb_orders_step_role_guard BEFORE UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.lwb_orders_step_role_guard();`);
const as=async u=>db.query(`select set_config('request.jwt.claim.sub',$1,false)`,[u||'']);

async function po(no,sku,{status='approved',vehicle='GJ05DT4014'}={}){
  const id=(await db.query(`insert into orders(order_no,customer_name,status) values($1,'MAHALAXMI',$2) returning id`,[no,status])).rows[0].id;
  await db.query(`insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values($1,$2,10,8,100)`,[id,sku]);
  if(vehicle)await db.query(`insert into dispatch_assignments(order_id,vehicle_no,driver_name) values($1,$2,'DIKEN SOLIYA')`,[id,vehicle]);
  return id;
}
const row=async id=>(await db.query(`select o.status,(select loaded_qty from order_items where order_id=o.id) loaded,
  (select loading_completed_at is not null from dispatch_assignments where order_id=o.id) lc,
  (select out_by_name from lwb_po_out_delivery where order_id=o.id) out_by from orders o where o.id=$1`,[id])).rows[0];
const give=id=>db.query(`update orders set status='transport_allocated' where id=$1`,[id]);

test('Rajnigandha is switched to direct out', async()=>{
  const r=(await db.query(`select name,direct_out from lwb_companies order by name`)).rows;
  assert.deepEqual(r.map(x=>[x.name,x.direct_out]),[['COCA-COLA',false],['RAJNIGANDHA',true]]);
});

test('Sales Head gives transport to a Rajnigandha PO: loaded + Out for delivery at once', async()=>{
  await as(ids.head);
  const id=await po('LXY-1','RG 2.2GM');
  await give(id);
  const r=await row(id);
  assert.equal(r.status,'loaded'); assert.equal(Number(r.loaded),8); assert.equal(r.lc,true);
  assert.match(r.out_by,/Vinas · with Transport/);
});

test('Coca-Cola PO keeps Loading (stays transport_allocated)', async()=>{
  await as(ids.head);
  const id=await po('LXY-2','COKE 300');
  await give(id);
  const r=await row(id);
  assert.equal(r.status,'transport_allocated'); assert.equal(r.out_by,null);
});

test('Rajnigandha PO without a vehicle does not go out', async()=>{
  await as(ids.head);
  const id=await po('LXY-3','RG 2.2GM',{vehicle:null});
  await give(id);
  assert.equal((await row(id)).status,'transport_allocated');
});

test('Sales Head still cannot mark a normal PO loaded by hand', async()=>{
  await as(ids.head);
  const id=await po('LXY-4','COKE 300',{status:'transport_allocated'});
  await assert.rejects(db.query(`update orders set status='loaded' where id=$1`,[id]),/Godown Manager/);
});

test('No new quick slip for Rajnigandha', async()=>{
  const id=await po('LXY-5','RG 2.2GM');
  await assert.rejects(db.query(`insert into lwb_quick_slips values($1,$2)`,[id,RG]),/No slip now/);
});

test('No "Load this vehicle" bell to the Godown Manager for a Rajnigandha PO', async()=>{
  const rg=await po('LXY-6','RG 2.2GM'), cc=await po('LXY-7','COKE 300');
  await db.query(`insert into erp_notifications(user_id,notification_type,order_id) values($1,'LOADING_ASSIGNMENT_DISPATCH',$2),($1,'LOADING_ASSIGNMENT_DISPATCH',$3),($4,'LOADING_ASSIGNMENT_DISPATCH',$2)`,[ids.gm,rg,cc,ids.head]);
  const r=(await db.query(`select user_id,order_id from erp_notifications where notification_type='LOADING_ASSIGNMENT_DISPATCH'`)).rows;
  assert.equal(r.length,2);
  assert.ok(!r.some(x=>x.user_id===ids.gm&&x.order_id===rg));
});

test('Night task lists Rajnigandha POs gone out with no bill; closes when billed', async()=>{
  await as('');
  await db.query(`update lwb_tasks set status='DONE'`);
  // the 9 PM opening is by IST clock; a task already open is refreshed at any time
  await db.query(`insert into lwb_tasks(auto_key,assigned_to,status) values('RG_BILL_NIGHT',$1,'OPEN')`,[ids.accounts]);
  let r=await db.query(`select public.lwb_task_rg_bill_sync() r`);
  assert.equal(r.rows[0].r.pos,1);
  let t=(await db.query(`select title,checklist from lwb_tasks where auto_key='RG_BILL_NIGHT' and status='OPEN'`)).rows[0];
  assert.match(t.title,/Rajnigandha bills to make: 1 · ₹800/);
  assert.match(t.checklist[0].t,/PO LXY-1 · MAHALAXMI/);
  const id=(await db.query(`select id from orders where order_no='LXY-1'`)).rows[0].id;
  await db.query(`insert into lwb_tally_invoices values($1)`,[id]);
  r=await db.query(`select public.lwb_task_rg_bill_sync() r`);
  assert.equal(r.rows[0].r.pos,0);
  assert.equal((await db.query(`select count(*)::int n from lwb_tasks where auto_key='RG_BILL_NIGHT' and status='OPEN'`)).rows[0].n,0);
});

test('28 Dec 2026: same flow as Coca-Cola. Transport no longer skips Loading; the Godown Manager loads it', async()=>{
  const f=await readFile(new URL('../../lwb_rajni_same_flow_setup.sql',import.meta.url),'utf8');
  await db.exec(f.slice(f.indexOf('UPDATE public.lwb_companies'),f.indexOf('CREATE OR REPLACE'))); // the switches (rate part: cc-rate-limit)
  assert.deepEqual((await db.query(`select quick_slip q,direct_out d from lwb_companies where id=$1`,[RG])).rows[0],{q:false,d:false});
  const id=await po('LXY-SAME','RG 2.2GM');await as(ids.head);await give(id);
  assert.deepEqual(await row(id),{status:'transport_allocated',loaded:null,lc:false,out_by:null});
  await assert.rejects(db.query(`update orders set status='loaded' where id=$1`,[id]),/Godown Manager/);
  await db.query(`insert into erp_notifications(user_id,title,notification_type,order_id) values($1,'Load','LOADING_ASSIGNMENT_DISPATCH',$2)`,[ids.gm,id]);
  assert.equal((await db.query(`select count(*)::int n from erp_notifications where order_id=$1 and user_id=$2`,[id,ids.gm])).rows[0].n,1);
  await as(ids.gm);await db.query(`update orders set status='loaded' where id=$1`,[id]);assert.equal((await row(id)).status,'loaded');
});

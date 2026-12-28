import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_self_pickup_loaded_delivered_setup.sql on an empty PGlite database (no live data).
const ids={admin:'00000000-0000-4000-8000-000000000001',gm:'00000000-0000-4000-8000-000000000002',head:'00000000-0000-4000-8000-000000000003'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,order_date timestamptz default now(),customer_name text,status text,transportation text default 'DELIVERY',updated_at timestamptz default now());
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric default 0,rate numeric);
CREATE TABLE public.dispatch_assignments(id uuid default gen_random_uuid() primary key,order_id uuid,vehicle_no text,loading_started_at timestamptz,loading_completed_at timestamptz);
CREATE TABLE public.lwb_delivery_reports(order_id uuid,delivery_status text,reported_at timestamptz default now());
CREATE TABLE public.lwb_tally_invoices(order_id uuid);
CREATE TABLE public.lwb_user_page_access(user_id uuid primary key,hidden text[] not null default '{}',updated_at timestamptz,updated_by uuid);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key references public.orders(id),out_at timestamptz not null default now(),out_by uuid,out_by_name text);
CREATE TABLE public.lwb_loading_qty_checks(order_id uuid primary key,status text not null default 'PENDING');
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
await db.query(`insert into user_profiles values($1,'Mohit','admin',true),($2,'Harsh Gajera','warehouse',true),($3,'Vinesh','manager',true)`,[ids.admin,ids.gm,ids.head]);
await db.exec(await readFile(new URL('../../lwb_admin_mark_load_deliver_setup.sql',import.meta.url),'utf8'));
// the "Order Delivered" bell on a new mark (lwb_order_updates_everyone_setup.sql), simplified
await db.exec(`
CREATE FUNCTION public.lwb_notify_order_mark_delivered() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN INSERT INTO public.erp_notifications(user_id,title,notification_type,order_id) VALUES (NULL,'Order Delivered','ORDER_DELIVERED',NEW.order_id); RETURN NULL; END $f$;
CREATE TRIGGER trg_lwb_notify_order_mark_delivered AFTER INSERT ON public.lwb_admin_order_marks FOR EACH ROW EXECUTE FUNCTION public.lwb_notify_order_mark_delivered();`);

async function order(no,status,tp,loadedDaysAgo=null){
  const id=(await db.query(`insert into orders(order_no,customer_name,status,transportation) values($1,'CASH SALE',$2,$3) returning id`,[no,status,tp])).rows[0].id;
  if(loadedDaysAgo!==null)await db.query(`insert into dispatch_assignments(order_id,loading_completed_at) values($1,now()-make_interval(days=>$2))`,[id,loadedDaysAgo]);
  return id;
}
const as=async(who)=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[who?ids[who]:'']);
const marks=id=>db.query(`select kind,marked_by_role r,marked_by_name n,mark_date::text d from lwb_admin_order_marks where order_id=$1`,[id]).then(x=>x.rows);
const outRow=id=>db.query(`select out_by_name n from lwb_po_out_delivery where order_id=$1`,[id]).then(x=>x.rows[0]);
const bells=id=>db.query(`select count(*)::int n from erp_notifications where order_id=$1 and notification_type='ORDER_DELIVERED'`,[id]).then(x=>x.rows[0].n);

// old POs before the file runs
const oldSelf=await order('OLD-1','loaded','SELF PICKUP',3);
const oldDv=await order('OLD-2','loaded','DIRECT VEHICLE | VEHICLE: GJ05AB1234',1);
const oldDel=await order('OLD-3','loaded','DELIVERY',1);
const oldOpen=await order('OLD-4','approved','SELF PICKUP');
const oldMarked=await order('OLD-5','loaded','SELF PICKUP',2);
await db.query(`insert into lwb_admin_order_marks(order_id,kind,mark_date,marked_by,marked_by_name,marked_by_role) values($1,'DELIVERED',current_date-5,$2,'Mohit','ADMIN')`,[oldMarked,ids.admin]);
const oldQty=await order('OLD-6','loaded','SELF PICKUP',1);
await db.query(`insert into lwb_loading_qty_checks values($1,'PENDING')`,[oldQty]);
const bellsBefore=(await db.query(`select count(*)::int n from erp_notifications`)).rows[0].n;

await db.exec(await readFile(new URL('../../lwb_self_pickup_loaded_delivered_setup.sql',import.meta.url),'utf8'));

test('catch-up: old loaded Self Pickup POs become delivered (Direct Dispatch untouched) on their loading day, no bells',async()=>{
  const m=await marks(oldSelf);
  assert.equal(m.length,1);assert.equal(m[0].kind,'DELIVERED');assert.equal(m[0].r,'AUTO');assert.equal(m[0].n,'Auto (Self pickup)');
  const d3=(await db.query(`select ((now()-interval '3 days') at time zone 'Asia/Kolkata')::date::text d`)).rows[0].d;
  assert.equal(m[0].d,d3);
  assert.equal((await outRow(oldSelf)).n,'Auto (Self pickup)');
  assert.equal((await marks(oldDv)).length,0,'Direct Dispatch PO is untouched');assert.equal(await outRow(oldDv),undefined);
  assert.equal((await marks(oldDel)).length,0,'Godown delivery is untouched');assert.equal(await outRow(oldDel),undefined);
  assert.equal((await marks(oldOpen)).length,0,'not loaded yet');
  const om=await marks(oldMarked);assert.equal(om.length,1);assert.equal(om[0].r,'ADMIN','Admin mark kept');
  assert.equal((await marks(oldQty)).length,0,'qty check open: waits');
  assert.equal((await db.query(`select count(*)::int n from erp_notifications`)).rows[0].n,bellsBefore,'no bells for old POs');
  assert.ok((await db.query(`select tgenabled from pg_trigger where tgname='trg_lwb_notify_order_mark_delivered'`)).rows[0].tgenabled!=='D','bell trigger back on');
});

test('Godown Manager marks a Self Pickup PO loaded: delivered at once, with the bell',async()=>{
  const o=await order('N-1','loading','SELF PICKUP');
  await as('gm');await db.query(`update orders set status='loaded' where id=$1`,[o]);
  const m=await marks(o);
  assert.equal(m.length,1);assert.equal(m[0].r,'AUTO');
  assert.equal((await outRow(o)).n,'Auto (Self pickup)');
  assert.equal(await bells(o),1);
  const dl=(await as('head'),await db.query('select * from lwb_po_delivered_orders($1)',[[o]])).rows;
  assert.equal(dl.length,1);
});

test('Delivery PO loaded: nothing automatic',async()=>{
  const o=await order('N-2','loading','DELIVERY');
  await as('gm');await db.query(`update orders set status='loaded' where id=$1`,[o]);
  assert.equal((await marks(o)).length,0);assert.equal(await outRow(o),undefined);
});

test('loaded qty differs: waits for the Sales Head OK, then delivered',async()=>{
  const o=await order('N-3','loading','SELF PICKUP');
  await db.query(`insert into lwb_loading_qty_checks values($1,'PENDING')`,[o]);
  await as('gm');await db.query(`update orders set status='loaded' where id=$1`,[o]);
  assert.equal((await marks(o)).length,0);
  await as('head');await db.query(`update lwb_loading_qty_checks set status='APPROVED' where order_id=$1`,[o]);
  assert.equal((await marks(o))[0].r,'AUTO');assert.ok(await outRow(o));
  // old one from the catch-up too
  await db.query(`update lwb_loading_qty_checks set status='APPROVED' where order_id=$1`,[oldQty]);
  assert.equal((await marks(oldQty)).length,1);
});

test('driver report Delivered is kept, no extra mark; file runs again safely',async()=>{
  const o=await order('N-4','loading','SELF PICKUP');
  await db.query(`insert into lwb_delivery_reports(order_id,delivery_status) values($1,'DELIVERED')`,[o]);
  await as('admin');await db.query(`update orders set status='loaded' where id=$1`,[o]);
  assert.equal((await marks(o)).length,0);
  await as(null);
  await db.exec(await readFile(new URL('../../lwb_self_pickup_loaded_delivered_setup.sql',import.meta.url),'utf8'));
  assert.equal((await marks(oldSelf)).length,1);
});

test('Admin marks Loaded + Delivered by hand on a Self Pickup PO: his mark wins',async()=>{
  const o=await order('N-5','approved','SELF PICKUP');
  await as('admin');
  const r=(await db.query(`select lwb_admin_mark_order($1,true,true,current_date,'by hand') r`,[o])).rows[0].r;
  assert.deepEqual(r.marked,['LOADED','DELIVERED']);
  const m=(await marks(o)).find(x=>x.kind==='DELIVERED');assert.equal(m.r,'ADMIN');
});

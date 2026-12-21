import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_admin_mark_load_deliver_setup.sql on an empty PGlite database (no live data).
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',accounts:'00000000-0000-4000-8000-000000000003',sales:'00000000-0000-4000-8000-000000000004',head2:'00000000-0000-4000-8000-000000000005'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,order_date timestamptz default now(),customer_name text,status text,transportation text default 'DELIVERY');
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric default 0,rate numeric);
CREATE TABLE public.dispatch_assignments(id uuid default gen_random_uuid() primary key,order_id uuid,vehicle_no text,loading_started_at timestamptz,loading_completed_at timestamptz);
CREATE TABLE public.lwb_delivery_reports(order_id uuid,delivery_status text,reported_at timestamptz default now());
CREATE TABLE public.lwb_tally_invoices(order_id uuid);
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key,out_at timestamptz default now());
CREATE TABLE public.lwb_user_page_access(user_id uuid primary key,hidden text[] not null default '{}',updated_at timestamptz,updated_by uuid);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
await db.query(`insert into user_profiles values($1,'Mohit','admin',true),($2,'Vinesh','manager',true),($3,'Yogesh','accounts',true),($4,'Ravi','sales',true),($5,'Old Head','manager',true)`,[ids.admin,ids.head,ids.accounts,ids.sales,ids.head2]);
await db.exec(await readFile(new URL('../../lwb_admin_mark_load_deliver_setup.sql',import.meta.url),'utf8'));
// Godown Delivery POs get a vehicle on Transport Assignment unless vehicle:null (24 Nov 2026: vehicle first).
async function order(no,status,{days=0,vehicle='GJ05AB1234',transportation='DELIVERY'}={}){
  const id=(await db.query(`insert into orders(order_no,customer_name,status,order_date,transportation) values($1,'SHREE KRISHNA',$2,now()-make_interval(days=>$3),$4) returning id`,[no,status,days,transportation])).rows[0].id;
  await db.query(`insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values($1,'COKE',10,8,100),($1,'FANTA',5,null,50)`,[id]);
  if(vehicle!==null)await db.query('insert into dispatch_assignments(order_id,vehicle_no) values($1,$2)',[id,vehicle]);
  return id;
}
async function as(who,q,params){
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);
  return db.query(q,params);
}
const today=(await db.query(`select (now() at time zone 'Asia/Kolkata')::date::text d`)).rows[0].d;
const mark=(who,id,l,d,date=today,note=null)=>as(who,'select lwb_admin_mark_order($1,$2,$3,$4::date,$5) r',[id,l,d,date,note]).then(x=>x.rows[0].r);

test('only Admin can mark (Sales Head too is view only since 30 Nov 2026)',async()=>{
  const o=await order('P-1','approved');
  await assert.rejects(mark('accounts',o,true,false),/Only Admin/);
  await assert.rejects(mark('sales',o,true,false),/Only Admin/);
  await assert.rejects(mark('head',o,true,false),/Only Admin/);
  await assert.rejects(mark('head',o,false,true),/Only Admin/);
  assert.equal((await as('head','select lwb_can_mark_po() ok')).rows[0].ok,false);
  assert.equal((await as('admin','select lwb_can_mark_po() ok')).rows[0].ok,true);
  // an old Sales Head mark still shows his role in the log
  const o2=await order('P-12','approved');
  await db.query(`insert into lwb_admin_order_marks(order_id,kind,mark_date,marked_by,marked_by_name,marked_by_role) values($1,'LOADED',current_date,$2,'Vinesh','MANAGER')`,[o2,ids.head]);
  assert.equal((await as('head','select * from lwb_admin_order_marks($1)',[[o2]])).rows[0].marked_by_role,'MANAGER');
});

test('Loaded: status, loaded qty, transport times, log, Accounts bell',async()=>{
  const o=await order('P-2','transport_allocated',{days:3});
  const d=(await db.query(`select ((now() at time zone 'Asia/Kolkata')::date-2)::text d`)).rows[0].d;
  const r=await mark('admin',o,true,false,d,'Godown did not press Loaded');
  assert.equal(r.status,'loaded');assert.deepEqual(r.marked,['LOADED']);
  assert.equal((await db.query('select status from orders where id=$1',[o])).rows[0].status,'loaded');
  assert.deepEqual((await db.query('select loaded_qty::int q from order_items where order_id=$1 order by id',[o])).rows.map(x=>x.q),[8,5]);
  const a=(await db.query(`select (loading_completed_at at time zone 'Asia/Kolkata')::text t from dispatch_assignments where order_id=$1`,[o])).rows[0];
  assert.equal(a.t,d+' 12:00:00');
  const m=(await as('accounts','select * from lwb_admin_order_marks($1)',[[o]])).rows;
  assert.equal(m.length,1);assert.equal(m[0].kind,'LOADED');assert.equal(m[0].marked_by_name,'Mohit');assert.equal(m[0].old_status,'transport_allocated');
  assert.equal((await db.query(`select count(*)::int n from erp_notifications where order_id=$1 and notification_type='TALLY_BILL_PENDING' and user_id=$2`,[o,ids.accounts])).rows[0].n,1);
  await assert.rejects(mark('admin',o,true,false),/already loaded/);
});

test('Delivered on an approved PO marks loaded + delivered; shows as delivered',async()=>{
  const o=await order('P-3','approved');
  const r=await mark('admin',o,true,true);
  assert.equal(r.status,'delivered');assert.deepEqual(r.marked,['LOADED','DELIVERED']);
  const dl=(await as('head','select * from lwb_po_delivered_orders($1)',[[o]])).rows;
  assert.equal(dl.length,1);
  await assert.rejects(mark('admin',o,false,true),/already delivered/);
});

test('Delivered only on a loaded PO; refused when the driver reported delivery',async()=>{
  const o=await order('P-4','loaded');
  const r=await mark('admin',o,false,true);
  assert.deepEqual(r.marked,['DELIVERED']);assert.equal(r.status,'delivered');
  const o2=await order('P-5','loaded');
  await db.query(`insert into lwb_delivery_reports(order_id,delivery_status) values($1,'DELIVERED')`,[o2]);
  await assert.rejects(mark('admin',o2,false,true),/already delivered/);
});

test('bad input: pending / cancelled, future date, date before PO, nothing chosen',async()=>{
  const p=await order('P-6','pending_approval');
  await assert.rejects(mark('admin',p,true,false),/not approved/);
  await assert.rejects(mark('admin',p,false,true),/not approved/);
  const c=await order('P-7','cancelled');
  await assert.rejects(mark('admin',c,true,true),/not approved/);
  const o=await order('P-8','approved');
  const fut=(await db.query(`select ((now() at time zone 'Asia/Kolkata')::date+1)::text d`)).rows[0].d;
  await assert.rejects(mark('admin',o,true,false,fut),/today or before/);
  const old=(await db.query(`select ((now() at time zone 'Asia/Kolkata')::date-5)::text d`)).rows[0].d;
  await assert.rejects(mark('admin',o,true,false,old),/before the PO date/);
  await assert.rejects(mark('admin',o,false,false),/Choose Loaded or Delivered/);
});

test('no Accounts bell when the Tally bill is made already',async()=>{
  const o=await order('P-9','approved');
  await db.query('insert into lwb_tally_invoices values($1)',[o]);
  await mark('admin',o,true,false);
  assert.equal((await db.query(`select count(*)::int n from erp_notifications where order_id=$1`,[o])).rows[0].n,0);
});

test('status check without delivered: keeps loaded, mark still counts',async()=>{
  await db.exec(`ALTER TABLE orders ADD CONSTRAINT st CHECK (status IN ('approved','loaded','pending_approval','cancelled','transport_allocated','delivered_x')) NOT VALID`);
  const o=await order('P-10','approved');
  const r=await mark('admin',o,true,true);
  assert.equal(r.status,'loaded');assert.deepEqual(r.marked,['LOADED','DELIVERED']);
  assert.equal((await db.query('select status from orders where id=$1',[o])).rows[0].status,'loaded');
  assert.equal((await as('admin','select * from lwb_po_delivered_orders($1)',[[o]])).rows.length,1);
});

test('Godown Delivery PO with no vehicle on Transport Assignment cannot be marked (Self Pickup / Direct can)',async()=>{
  const o=await order('P-20','approved',{vehicle:null});
  await assert.rejects(mark('admin',o,true,true),/has no vehicle/);
  const blank=await order('P-21','loaded',{vehicle:' '});
  await assert.rejects(mark('admin',blank,false,true),/has no vehicle/);
  assert.equal((await db.query('select count(*)::int n from lwb_admin_order_marks where order_id = any($1)',[[o,blank]])).rows[0].n,0);
  await db.query("update dispatch_assignments set vehicle_no='GJ05XY9999' where order_id=$1",[blank]);
  assert.deepEqual((await mark('admin',blank,false,true)).marked,['DELIVERED']);
  const sp=await order('P-22','approved',{vehicle:null,transportation:'SELF PICKUP'});
  assert.deepEqual((await mark('admin',sp,true,true)).marked,['LOADED','DELIVERED']);
  const dv=await order('P-23','approved',{vehicle:null,transportation:'DIRECT VEHICLE|ECRS'});
  assert.deepEqual((await mark('admin',dv,true,false)).marked,['LOADED']);
});

test('Out for delivery PO with no vehicle: Admin can still mark it Delivered (5 Dec 2026)',async()=>{
  const o=await order('P-24','loaded',{vehicle:null});
  await assert.rejects(mark('admin',o,false,true),/has no vehicle/);
  await db.query('insert into lwb_po_out_delivery(order_id) values($1)',[o]);
  assert.deepEqual((await mark('admin',o,false,true)).marked,['DELIVERED']);
  await assert.rejects(mark('head',await order('P-25','loaded',{vehicle:null}),false,true),/Only Admin/);
});

test('busy-vehicle rule does not stop Mark Delivered on an older PO of that vehicle (21 Dec 2026)',async()=>{
  // Same shape as live lwb_load_close_guard: refuses a new loading time while the PO is not loaded yet.
  await db.exec(`CREATE FUNCTION public.t_busy_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.loading_completed_at IS NOT NULL AND OLD.loading_completed_at IS NULL
         AND (SELECT status FROM public.orders WHERE id=NEW.order_id) NOT IN ('loaded','delivered') THEN
        RAISE EXCEPTION 'Close the earlier delivery first. Vehicle busy';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER t_busy_guard BEFORE UPDATE ON dispatch_assignments FOR EACH ROW EXECUTE FUNCTION public.t_busy_guard();`);
  try{
    const o=await order('PO-BUSY','transport_allocated');
    const r=await mark('admin',o,true,true);
    assert.deepEqual(r.marked,['LOADED','DELIVERED']);
  }finally{ await db.exec('DROP TRIGGER t_busy_guard ON dispatch_assignments; DROP FUNCTION t_busy_guard();'); }
});

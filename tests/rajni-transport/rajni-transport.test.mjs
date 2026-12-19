import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_rajni_transport_flow_setup.sql (after lwb_quick_slip_setup.sql) on an empty PGlite database (no live data).
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  harsh:'00000000-0000-4000-8000-000000000003',gm2:'00000000-0000-4000-8000-000000000004',harshHead:'00000000-0000-4000-8000-000000000005'};
const prof={admin:['admin','Mohit'],head:['manager','Vinesh'],harsh:['warehouse','Harsh Gajera'],gm2:['warehouse','Ramesh'],harshHead:['manager','Harsh']};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_companies(id uuid default gen_random_uuid() primary key,name text,pack_unit text);
CREATE TABLE public.sku_master(sku_name text,company_id uuid);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,order_date timestamptz default now(),
  customer_name text,sales_person text,status text,total_qty numeric,total_amount numeric,created_by uuid,approved_by uuid,approved_at timestamptz);
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric default 0,rate numeric);
CREATE TABLE public.dispatch_assignments(id bigserial primary key,order_id uuid,vehicle_no text,driver_name text,driver_mobile text,loading_person text,
  assigned_at timestamptz,loading_started_at timestamptz,loading_completed_at timestamptz,remarks text);
CREATE TABLE public.lwb_customer_master(customer_name text,mobile text,billing_address text,city text,pincode text,is_active boolean);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE TABLE public.lwb_acc_staff(id bigserial primary key,name text,mobile text,designation text,active boolean);
CREATE TABLE public.lwb_delivery_reports(order_id uuid,delivery_status text,reported_at timestamptz default now());
CREATE TABLE public.lwb_admin_order_marks(order_id uuid,kind text);
CREATE TABLE auth.users(id uuid primary key);
CREATE TABLE public.lwb_user_page_access(user_id uuid primary key,hidden text[] not null default '{}',extra text[] not null default '{}');
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key,out_at timestamptz not null default now(),out_by uuid,out_by_name text);
CREATE FUNCTION public.lwb_company_ok(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.lwb_emp_role(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT lower(regexp_replace(btrim(coalesce(p,'')), '\\s+', ' ', 'g')) $$;
CREATE FUNCTION public.lwb_emp_phone(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN d ~ '^[6-9][0-9]{9}$' THEN d WHEN d ~ '^(91|0)[6-9][0-9]{9}$' THEN right(d, 10) ELSE '' END
  FROM (SELECT regexp_replace(coalesce(p,''), '\\D', '', 'g') AS d) x $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids)){await db.query('insert into user_profiles values($1,$2,true,$3)',[id,prof[k][0],prof[k][1]]);await db.query('insert into auth.users values($1)',[id]);}
await db.exec(await readFile(new URL('../../lwb_quick_slip_setup.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../../lwb_quick_slip_edited_qty_fix.sql',import.meta.url),'utf8'));
const [rg]=(await db.query(`insert into lwb_companies(name,pack_unit,quick_slip) values('RAJNIGANDHA','BOX',true) returning id`)).rows.map(r=>r.id);
await db.query(`insert into sku_master values('RG PAN MASALA 10',$1)`,[rg]);
await db.query(`insert into lwb_acc_staff(name,mobile,designation,active) values('Suresh Driver','+91 98250 11111','Driver',true),('No Mobile','','Driver',true),('Old Driver','9825022222','Driver',false),('Office Boy','9825033333','Peon',true)`);
await db.exec(await readFile(new URL('../../lwb_rajni_transport_flow_setup.sql',import.meta.url),'utf8'));

const as=who=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);
async function order(no,status='approved'){
  const id=(await db.query(`insert into orders(order_no,customer_name,status,created_by) values($1,'SHREE KRISHNA',$2,$3) returning id`,[no,status,ids.head])).rows[0].id;
  await db.query(`insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values($1,'RG PAN MASALA 10',10,10,100)`,[id]);
  return id;
}
const slip=(id,p)=>db.query('select lwb_quick_slip_dispatch($1,$2) r',[id,p]).then(x=>x.rows[0].r);
const drvId=async n=>(await db.query('select id from lwb_acc_staff where name=$1',[n])).rows[0].id;

test('Harsh = the Godown Manager login named Harsh',async()=>{
  const r=(await db.query(`select slip_out_users u from lwb_companies where id=$1`,[rg])).rows[0].u;
  assert.deepEqual(r,[ids.harsh]);
  const pa=(await db.query(`select user_id,extra from lwb_user_page_access`)).rows;
  assert.equal(pa.length,1);assert.equal(pa[0].user_id,ids.harsh);assert.deepEqual(pa[0].extra,['quick-slip.html']);
});

test('no slip without a driver from Employee Master (with mobile)',async()=>{
  const o=await order('R-1');await as('head');
  await assert.rejects(slip(o,{driver_name:'Typed Name',vehicle_no:'GJ05AB1234'}),/Assign transport first/);
  await assert.rejects(slip(o,{driver_id:String(await drvId('No Mobile')),vehicle_no:'GJ05AB1234'}),/no 10-digit mobile/);
  await assert.rejects(slip(o,{driver_id:String(await drvId('Old Driver')),vehicle_no:'GJ05AB1234'}),/Assign transport first/);
  await assert.rejects(slip(o,{driver_id:String(await drvId('Office Boy')),vehicle_no:'GJ05AB1234'}),/Assign transport first/);
  await assert.rejects(slip(o,{driver_id:String(await drvId('Suresh Driver')),vehicle_no:'GJ'}),/vehicle number/);
  assert.equal((await db.query('select status from orders where id=$1',[o])).rows[0].status,'approved');
  await assert.rejects(db.query('select lwb_quick_slip_get($1)',[o]),/no slip/);
});

test('transport + slip: driver from master, transport row for the driver app, loaded',async()=>{
  const o=await order('R-2');await as('head');
  const r=await slip(o,{driver_id:String(await drvId('Suresh Driver')),vehicle_no:'gj-05 ab 1234'});
  assert.equal(r.driver_name,'Suresh Driver');assert.equal(r.driver_mobile,'9825011111');assert.equal(r.vehicle_no,'GJ05AB1234');
  assert.equal((await db.query('select status from orders where id=$1',[o])).rows[0].status,'loaded');
  const a=(await db.query('select driver_name,driver_mobile,vehicle_no,loading_completed_at is not null done from dispatch_assignments where order_id=$1',[o])).rows;
  assert.equal(a.length,1);assert.equal(a[0].driver_mobile,'9825011111');assert.equal(a[0].done,true);
  // by mobile (Admin rate OK replays {driver_mobile, vehicle_no}) on a pending PO
  const o2=await order('R-3','pending_approval');
  const r2=await slip(o2,{driver_mobile:'09825011111',vehicle_no:'GJ05AB9999'});
  assert.equal(r2.driver_name,'Suresh Driver');
  // change vehicle later: slip + transport row
  await slip(o,{driver_id:String(await drvId('Suresh Driver')),vehicle_no:'GJ05ZZ0001'});
  assert.equal((await db.query('select vehicle_no from dispatch_assignments where order_id=$1',[o])).rows[0].vehicle_no,'GJ05ZZ0001');
  assert.equal((await db.query('select count(*)::int n from dispatch_assignments where order_id=$1',[o])).rows[0].n,1);
});

test('Out for delivery: Harsh or Admin only; list shows it',async()=>{
  const o=await order('R-4');await as('head');
  await slip(o,{driver_id:String(await drvId('Suresh Driver')),vehicle_no:'GJ05AB1234'});
  await assert.rejects(db.query('select lwb_quick_slip_out($1)',[[o]]),/Only Harsh/);
  await as('gm2');await assert.rejects(db.query('select lwb_quick_slip_out($1)',[[o]]),/Only Harsh/);
  await as('harshHead');await assert.rejects(db.query('select lwb_quick_slip_out($1)',[[o]]),/Only Harsh/);
  await as('harsh');
  assert.equal((await db.query('select lwb_quick_slip_out($1) n',[[o]])).rows[0].n,1);
  assert.equal((await db.query('select lwb_quick_slip_out($1) n',[[o]])).rows[0].n,0,'twice = no change');
  const l=(await db.query('select lwb_quick_slip_list(null,null) l')).rows[0].l;
  assert.equal(l.can_out,true);
  const s=l.slips.find(x=>x.order_id===o);assert.equal(s.out_by,'Harsh Gajera');assert.equal(s.driver_mobile,'9825011111');
  await db.query('select lwb_quick_slip_out_undo($1)',[o]);
  await as('admin');assert.equal((await db.query('select lwb_quick_slip_out($1) n',[[o]])).rows[0].n,1);
  // delivered by the driver: no more undo / out
  await db.query(`insert into lwb_delivery_reports(order_id,delivery_status) values($1,'DELIVERED')`,[o]);
  await assert.rejects(db.query('select lwb_quick_slip_out_undo($1)',[o]),/already sent/);
  await as('head');assert.equal((await db.query('select lwb_quick_slip_list(null,null) l')).rows[0].l.can_out,false);
  const o5=await order('R-5');
  await as('harsh');await assert.rejects(db.query('select lwb_quick_slip_out($1)',[[o5]]),/no slip/);
});

test('file runs again safely and keeps the Harsh setting',async()=>{
  await as('admin');
  await db.query(`update lwb_companies set slip_out_users=$1 where id=$2`,[[ids.harshHead],rg]);
  await db.exec(await readFile(new URL('../../lwb_rajni_transport_flow_setup.sql',import.meta.url),'utf8'));
  assert.deepEqual((await db.query(`select slip_out_users u from lwb_companies where id=$1`,[rg])).rows[0].u,[ids.harshHead]);
  assert.deepEqual((await db.query(`select extra from lwb_user_page_access where user_id=$1`,[ids.harsh])).rows[0].extra,['quick-slip.html'],'no duplicate tick');
});

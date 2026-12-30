import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_admin_undo_cancel_setup.sql with the real undo and cancel functions, on an empty PGlite database.
const ids={admin:'00000000-0000-4000-8000-000000000001',manager:'00000000-0000-4000-8000-000000000002',accounts:'00000000-0000-4000-8000-000000000003',warehouse:'00000000-0000-4000-8000-000000000004'};
const db=new PGlite(),sql=async f=>(await readFile(new URL('../../'+f,import.meta.url),'utf8'));
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean,mobile text);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,order_date timestamptz default now(),customer_name text,status text,transportation text default 'DELIVERY',manager_note text,cancelled_by uuid,cancelled_at timestamptz,cancel_reason text);
-- live status list: no 'delivered', the mark alone says it
ALTER TABLE public.orders ADD CHECK (status IN ('approved','loaded','cancelled'));
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric default 0,rate numeric);
CREATE TABLE public.dispatch_assignments(id uuid default gen_random_uuid() primary key,order_id uuid,vehicle_no text,driver_mobile text,loading_manager_id uuid,loading_started_at timestamptz,loading_completed_at timestamptz);
CREATE TABLE public.lwb_delivery_reports(order_id uuid,delivery_status text,cash_reported numeric default 0,payment_status text,reported_at timestamptz default now());
CREATE TABLE public.lwb_tally_invoices(order_id uuid,invoice_no text,amount numeric);
CREATE TABLE public.lwb_user_page_access(user_id uuid primary key,hidden text[] not null default '{}',updated_at timestamptz,updated_by uuid);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false,created_at timestamptz default now());
CREATE TABLE public.lwb_order_audit(id bigserial primary key,order_id uuid,order_no text,action text,reason text,details jsonb,done_by uuid,done_by_name text);
CREATE TABLE public.lwb_driver_delivery_returns(order_id uuid,status text);
CREATE TABLE public.lwb_gate_returns(order_id uuid,status text);
CREATE TABLE public.lwb_party_returns(order_id uuid,cancelled_at timestamptz);
CREATE TABLE public.sales_returns(order_id uuid,approval_status text);
CREATE TABLE public.t_paid(order_id uuid,amount numeric);
CREATE FUNCTION public.lwb_order_office_paid(p uuid) RETURNS numeric LANGUAGE sql AS $$ SELECT coalesce((SELECT sum(amount) FROM public.t_paid WHERE order_id=p),0) $$;
CREATE FUNCTION public.lwb_order_tally_due(p uuid) RETURNS numeric LANGUAGE sql AS $$ SELECT amount-public.lwb_order_office_paid(p) FROM public.lwb_tally_invoices WHERE order_id=p $$;
CREATE FUNCTION public.lwb_order_actor_role() RETURNS text LANGUAGE sql AS $$ SELECT coalesce((SELECT lower(role) FROM public.user_profiles WHERE id=auth.uid() AND active),'') $$;
CREATE FUNCTION public.lwb_order_stage_name(s text) RETURNS text LANGUAGE sql AS $$ SELECT s $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
`);
for(const [r,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,$2,true)',[id,r]);
await db.exec(await sql('lwb_admin_mark_load_deliver_setup.sql'));
await db.exec(await sql('lwb_admin_undo_delivered_setup.sql'));
// the two real functions out of their files
const fn=(s,n)=>{const i=s.indexOf('CREATE OR REPLACE FUNCTION public.'+n);assert.ok(i>=0,n);const tag=/AS (\$\w*\$)/.exec(s.slice(i))[1],a=s.indexOf(tag,i)+tag.length;return s.slice(i,s.indexOf(tag,a)+tag.length)+';'};
await db.exec(`CREATE FUNCTION public.lwb_driver_phone_matches(a text,b text) RETURNS boolean LANGUAGE sql AS $$ SELECT a=b $$;`);
await db.exec(fn(await sql('lwb_order_delete_cancel_setup.sql'),'lwb_order_is_delivered'));
await db.exec(fn(await sql('lwb_order_delete_cancel_setup.sql'),'lwb_order_crew_notify'));
await db.exec(fn(await sql('lwb_order_payment_audit_fixes.sql'),'lwb_head_cancel_order'));
const file=await sql('lwb_admin_undo_cancel_setup.sql');
await db.exec(file);await db.exec(file); // safe to run again

let n=0;
const one=async(q,p)=>(await db.query(q,p)).rows[0];
const as=async(r,q,p)=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[r]||'']);await db.exec('SET ROLE '+(r==='none'?'anon':'authenticated'));try{return (await db.query(q,p)).rows[0]}finally{await db.exec('RESET ROLE')}};
const go=(r,o,why='Marked by mistake')=>as(r,'select lwb_admin_undo_cancel($1,$2) r',[o,why]).then(x=>x.r);
const today=(await one(`select (now() at time zone 'Asia/Kolkata')::date::text d`)).d;
async function delivered(){
  const o=(await one(`insert into orders(order_no,customer_name,status) values($1,'SAMPLE STORES','loaded') returning id`,['LXY-'+ ++n])).id;
  await db.query('insert into dispatch_assignments(order_id,vehicle_no,loading_manager_id) values($1,$2,$3)',[o,'GJ05AB1234',ids.warehouse]);
  await as('admin','select lwb_admin_mark_order($1,false,true,$2::date,null)',[o,today]);
  return o;
}
const marks=async o=>(await one(`select count(*)::int n from lwb_admin_order_marks where order_id=$1 and kind='DELIVERED'`,[o])).n;
const status=async o=>(await one('select status from orders where id=$1',[o])).status;

test('Admin: Delivered taken back and cancelled, both logs kept, crew told',async()=>{
  const o=await delivered();assert.equal(await marks(o),1);
  const r=await go('admin',o);
  assert.equal(r.status,'cancelled');assert.equal(await status(o),'cancelled');assert.equal(await marks(o),0);
  assert.equal((await one('select reason from lwb_po_undo_delivered where order_id=$1',[o])).reason,'Marked by mistake');
  assert.equal((await one('select action from lwb_order_audit where order_id=$1',[o])).action,'CANCEL');
  const b=(await db.query(`select u.role from erp_notifications e join user_profiles u on u.id=e.user_id where order_id=$1 and notification_type='ORDER_CANCELLED' and not is_read order by 1`,[o])).rows.map(x=>x.role);
  assert.deepEqual(b,['accounts','manager','warehouse']);
  await assert.rejects(go('admin',o),/cancelled now|not delivered/);
});

test('other roles and an empty reason are refused',async()=>{
  const o=await delivered();
  for(const r of ['manager','accounts','warehouse'])await assert.rejects(go(r,o),/Only Admin/);
  await assert.rejects(go('none',o),/permission denied/);
  await assert.rejects(go('admin',o,' '),/reason/);
  assert.equal(await marks(o),1);
});

test('bill, payment, driver money or a goods return: refused and the PO stays Delivered',async()=>{
  const put={
    'Credit Note':o=>db.query(`insert into lwb_tally_invoices values($1,'99',500)`,[o]),
    'already received':o=>db.query('insert into t_paid values($1,500)',[o]),
    'driver money':o=>db.query(`insert into lwb_delivery_reports(order_id,delivery_status,cash_reported) values($1,'DELIVERED',500)`,[o]),
    'goods return':o=>db.query(`insert into lwb_driver_delivery_returns values($1,'APPROVED')`,[o])};
  for(const [msg,f] of Object.entries(put)){
    const o=await delivered();await f(o);
    await assert.rejects(go('admin',o),new RegExp(msg));
    assert.equal(await status(o),'loaded',msg);assert.equal(await marks(o),1,msg);
    assert.equal((await one('select count(*)::int n from lwb_po_undo_delivered where order_id=$1',[o])).n,0,msg);
  }
  for(const q of [`insert into lwb_gate_returns values($1,'PENDING')`,`insert into lwb_party_returns values($1,null)`,`insert into sales_returns values($1,'pending')`]){
    const o=await delivered();await db.query(q,[o]);await assert.rejects(go('admin',o),/goods return/)}
  const o=await delivered();await db.query(`insert into lwb_driver_delivery_returns values($1,'REJECTED')`,[o]);
  assert.equal((await go('admin',o)).status,'cancelled');
});

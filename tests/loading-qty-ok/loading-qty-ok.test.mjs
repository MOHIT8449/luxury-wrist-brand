import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_loading_qty_ok_setup.sql (+ lwb_po_out_for_delivery_setup.sql) on a tiny copy of the tables they read.
const db=new PGlite();
const gm='00000000-0000-4000-8000-000000000001',sh='00000000-0000-4000-8000-000000000002',acc='00000000-0000-4000-8000-000000000003',adm='00000000-0000-4000-8000-000000000004';
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE FUNCTION public.lwb_active_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active $$;
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,sales_person text,status text);
CREATE TABLE public.order_items(id uuid default gen_random_uuid() primary key,order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric,rate numeric);
CREATE TABLE public.dispatch_assignments(order_id uuid,vehicle_no text,loading_manager_id uuid,assigned_at timestamptz,loading_completed_at timestamptz);
CREATE TABLE public.lwb_tally_invoices(order_id uuid primary key,invoice_no text,amount numeric,bills jsonb,entered_at timestamptz default now(),updated_at timestamptz);
CREATE TABLE public.erp_notifications(id serial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false,created_at timestamptz default now());
`);
const file=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(await file('lwb_po_out_for_delivery_setup.sql'));
const sql=await file('lwb_loading_qty_ok_setup.sql');
await db.exec(sql);await db.exec(sql); // safe to run again
await db.query("insert into user_profiles values($1,'RAMESH','warehouse',true),($2,'SURESH','manager',true),($3,'YOGESH','accounts',true),($4,'MOHIT','admin',true)",[gm,sh,acc,adm]);
const as=u=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
const err=async(q,p,re)=>{await assert.rejects(db.query(q,p),re)};
const one=async(q,p)=>(await db.query(q,p)).rows[0];
async function po(no){
  await as(null);
  const o=(await one("insert into orders(order_no,customer_name,status) values($1,'SHREE TRADERS','loading') returning id",[no])).id;
  await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values($1,'TIRANGA 1L',50,50,100),($1,'NIMBU 2L',20,20,200)",[o]);
  await db.query("insert into dispatch_assignments values($1,'GJ01AB1234',$2,now(),null)",[o,gm]);
  return o;
}
async function load(o,q){ // Godown Manager confirms loading with these loaded qty
  await as(gm);
  for(const [sku,n] of Object.entries(q))await db.query('update order_items set loaded_qty=$3 where order_id=$1 and sku_name=$2',[o,sku,n]);
  await db.query("update orders set status='loaded' where id=$1",[o]);
}
const bells=async(u,t)=>(await one('select count(*)::int n from erp_notifications where user_id=$1 and notification_type=$2 and not is_read',[u,t])).n;

test('loaded as approved: no check, bill and Out for delivery as before',async()=>{
  const o=await po('A1');
  await load(o,{'TIRANGA 1L':50,'NIMBU 2L':20});
  assert.equal((await one('select count(*)::int n from lwb_loading_qty_checks where order_id=$1',[o])).n,0);
  await as(acc);
  await db.query("insert into lwb_tally_invoices(order_id,invoice_no,amount) values($1,'GST/1',9000)",[o]);
  await as(adm);
  assert.equal((await one('select lwb_mark_out_for_delivery($1) n',[[o]])).n,1);
});

test('Godown Manager cannot load more than approved',async()=>{
  const o=await po('A2');await as(gm);
  await err("update order_items set loaded_qty=51 where order_id=$1 and sku_name='TIRANGA 1L'",[o],/0 to 50.*Sales Head/);
});

test('less loaded: Sales Head OK pending blocks bill and Out; OK opens them',async()=>{
  const o=await po('A3');
  await load(o,{'TIRANGA 1L':48,'NIMBU 2L':20});
  const c=await one('select * from lwb_loading_qty_checks where order_id=$1',[o]);
  assert.equal(c.status,'PENDING');assert.equal(c.lines.length,1);assert.equal(c.lines[0].diff,-2);
  assert.equal(Number(c.loaded_cs),68);assert.equal(c.loaded_by_name,'RAMESH');
  assert.equal(await bells(sh,'LOAD_QTY_CHECK'),1);assert.equal(await bells(adm,'LOAD_QTY_CHECK'),1);
  await as(sh);
  const l=(await db.query('select * from lwb_loading_qty_list()')).rows.find(r=>r.order_id===o);
  assert.equal(l.can_decide,true);assert.equal(Number(l.value_diff),-200);
  await as(acc);
  assert.equal((await db.query('select * from lwb_loading_qty_list()')).rows.find(r=>r.order_id===o).can_decide,false);
  await err("insert into lwb_tally_invoices(order_id,invoice_no,amount) values($1,'GST/2',8800)",[o],/A3: loaded qty differs.*Sales Head OKs/);
  await err('select lwb_loading_qty_decide($1,true,null)',[o],/Only the Sales Head/);
  await as(gm);
  await err('select lwb_loading_qty_decide($1,true,null)',[o],/Only the Sales Head/);
  await as(sh);
  await db.query('select lwb_loading_qty_decide($1,true,$2)',[o,'2 CS short in godown']);
  assert.equal((await one('select status from lwb_loading_qty_checks where order_id=$1',[o])).status,'APPROVED');
  assert.equal(await bells(sh,'LOAD_QTY_CHECK'),0);
  assert.equal(await bells(acc,'LOAD_QTY_OK'),1);assert.equal(await bells(gm,'LOAD_QTY_OK'),1);
  await err('select lwb_loading_qty_decide($1,true,null)',[o],/Already decided/);
  await as(acc);
  await db.query("insert into lwb_tally_invoices(order_id,invoice_no,amount) values($1,'GST/2',8800)",[o]);
  await as(adm);
  assert.equal((await one('select lwb_mark_out_for_delivery($1) n',[[o]])).n,1);
});

test('bill made before loading: Out for delivery waits for the OK',async()=>{
  const o=await po('A4');
  await as(acc);
  await db.query("insert into lwb_tally_invoices(order_id,invoice_no,amount) values($1,'GST/4',9000)",[o]);
  await load(o,{'TIRANGA 1L':50,'NIMBU 2L':15});
  await as(adm);
  await err('select lwb_mark_out_for_delivery($1)',[[o]],/A4: loaded qty differs.*go out after/);
  await as(acc);
  await err("update lwb_tally_invoices set amount=8000 where order_id=$1",[o],/Sales Head OKs/);
  await db.query("update lwb_tally_invoices set updated_at=now() where order_id=$1",[o]); // nothing about the bill changes
  await as(adm);
  await db.query('select lwb_loading_qty_decide($1,true,null)',[o]);
  assert.match((await one("select title from erp_notifications where user_id=$1 and notification_type='LOAD_QTY_OK' and order_id=$2",[acc,o])).title,/check the bill/);
  assert.equal((await one('select lwb_mark_out_for_delivery($1) n',[[o]])).n,1);
});

test('Sales Head rejects: back to Loading, Godown Manager fixes and confirms again',async()=>{
  const o=await po('A5');
  await load(o,{'TIRANGA 1L':40,'NIMBU 2L':20});
  await as(sh);
  await err('select lwb_loading_qty_decide($1,false,null)',[o],/Write why/);
  await db.query('select lwb_loading_qty_decide($1,false,$2)',[o,'Stock is there, load all 50']);
  assert.equal((await one('select status from orders where id=$1',[o])).status,'loading');
  assert.equal((await one('select loading_completed_at from dispatch_assignments where order_id=$1',[o])).loading_completed_at,null);
  assert.equal((await one('select status from lwb_loading_qty_checks where order_id=$1',[o])).status,'REJECTED');
  assert.equal(await bells(gm,'LOAD_QTY_REJECTED'),1);
  await as(acc);
  await err("insert into lwb_tally_invoices(order_id,invoice_no,amount) values($1,'GST/5',9000)",[o],/Sales Head OKs/);
  // still less: asks again
  await load(o,{'TIRANGA 1L':45});
  let c=await one('select * from lwb_loading_qty_checks where order_id=$1',[o]);
  assert.equal(c.status,'PENDING');assert.equal(c.times,2);assert.equal(c.lines[0].loaded,45);
  assert.equal(await bells(gm,'LOAD_QTY_REJECTED'),0);
  await as(sh);
  await db.query('select lwb_loading_qty_decide($1,false,$2)',[o,'Load all']);
  // now loaded as approved: check closed
  await load(o,{'TIRANGA 1L':50});
  c=await one('select * from lwb_loading_qty_checks where order_id=$1',[o]);
  assert.equal(c.status,'MATCHED');
  await as(acc);
  await db.query("insert into lwb_tally_invoices(order_id,invoice_no,amount) values($1,'GST/5',9000)",[o]);
  await as(sh);
  assert.equal((await db.query('select * from lwb_loading_qty_list()')).rows.some(r=>r.order_id===o),false);
});

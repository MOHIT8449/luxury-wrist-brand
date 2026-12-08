import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_ecrs_order_edit_setup.sql on PGlite, after lwb_ecrs_order_setup.sql + lwb_purchase_stages_setup.sql.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  godown:'00000000-0000-4000-8000-000000000003',acc:'00000000-0000-4000-8000-000000000004'};
const roles={admin:'admin',head:'manager',godown:'warehouse',acc:'accounts'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE FUNCTION public.lwb_rate_editor() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND lower(p.role) IN ('admin','manager')) $$;
CREATE TABLE public.sku_master(id uuid primary key default gen_random_uuid(),sku_name text,cases_per_pallet numeric);
CREATE TABLE public.lwb_goods_inward(id uuid primary key default gen_random_uuid(),invoice_no text,supplier_name text,
  invoice_date date,received_date date,vehicle_no text,created_at timestamptz default now());
CREATE TABLE public.lwb_purchase_bill_log(id bigserial primary key,action text,inward_id uuid,new_inward_id uuid);
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k],'Name '+k]);
const file=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(await file('lwb_ecrs_order_setup.sql'));
await db.exec(await file('lwb_purchase_stages_setup.sql'));
const mine=await file('lwb_ecrs_order_edit_setup.sql');
await db.exec(mine);await db.exec(mine); // safe to run again

async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const sku=(await db.query("insert into sku_master(sku_name,cases_per_pallet) values('THUMS UP 250ML',60) returning id")).rows[0].id;
const sku2=(await db.query("insert into sku_master(sku_name,cases_per_pallet) values('COKE 750ML',80) returning id")).rows[0].id;
const truck=async()=>(await db.query("insert into lwb_ecrs_trucks(day,cap,rows) values('2026-12-08',24,$1) returning id",[JSON.stringify([{sku_id:sku,name:'TU',pal:24}])])).rows[0].id;
const get=async id=>(await db.query('select * from lwb_ecrs_trucks where id=$1',[id])).rows[0];
const log=async id=>(await db.query('select * from lwb_ecrs_truck_log where truck_id=$1 order by id',[id])).rows;

test('Update: Admin / Sales Head only, reason needed, SKU lines replaced and logged', async()=>{
  const t=await truck();
  const rows=JSON.stringify([{sku_id:sku,name:'TU',pal:10},{sku_id:sku2,name:'COKE',pal:14},{sku_id:sku2,name:'X',pal:0}]);
  await as('acc');
  await assert.rejects(call("select lwb_ecrs_truck_update($1,$2,24,'more coke')",[t,rows]),/Only Admin or Sales Head/);
  await as('head');
  await assert.rejects(call("select lwb_ecrs_truck_update($1,$2,24,'')",[t,rows]),/reason/);
  await assert.rejects(call("select lwb_ecrs_truck_update($1,'[]',24,'empty')",[t]),/at least one SKU/);
  await assert.rejects(call("select lwb_ecrs_truck_update($1,$2,24,'twice')",[t,JSON.stringify([{sku_id:sku,pal:1},{sku_id:sku,pal:2}])]),/twice/);
  await call("select lwb_ecrs_truck_update($1,$2,23,'more coke')",[t,rows]);
  const x=await get(t);
  assert.equal(x.cap,23);assert.equal(x.rows.length,2);assert.equal(Number(x.rows[1].pal),14);
  const l=await log(t);
  assert.equal(l.length,1);assert.equal(l[0].action,'UPDATE');assert.equal(l[0].reason,'more coke');assert.equal(l[0].done_by_name,'Name head');
  assert.equal(Number(l[0].old_row.rows[0].pal),24);
});

test('Cancel (Not coming) and Open again are logged with the reason', async()=>{
  const t=await truck();
  await as('acc');
  await call("select lwb_ecrs_close($1,true,'company short of stock')",[t]);
  await call("select lwb_ecrs_close($1,false,null)",[t]);
  const l=await log(t);
  assert.deepEqual(l.map(r=>r.action),['CANCEL','REOPEN']);assert.equal(l[0].reason,'company short of stock');
  const h=(await call('select lwb_ecrs_truck_log_list($1) j',[t]))[0].j;
  assert.equal(h[0].action,'REOPEN');assert.equal(h[1].by,'Name acc');
  await as('godown');
  await assert.rejects(call('select lwb_ecrs_truck_log_list($1)',[t]),/Not allowed/);
});

test('Delete: Admin only, reason needed, copy kept; a received order cannot be changed or deleted', async()=>{
  const t=await truck();
  await as('head');
  await assert.rejects(call("select lwb_ecrs_truck_delete($1,'entered twice')",[t]),/Only Admin/);
  await as('admin');
  await assert.rejects(call("select lwb_ecrs_truck_delete($1,'x')",[t]),/reason/);
  await call("select lwb_ecrs_truck_delete($1,'entered twice')",[t]);
  assert.equal(await get(t),undefined);
  const l=await log(t);assert.equal(l[0].action,'DELETE');assert.equal(l[0].reason,'entered twice');assert.equal(Number(l[0].old_row.rows[0].pal),24);
  await assert.rejects(call("select lwb_ecrs_truck_delete($1,'again')",[t]),/not found/);
  // received on a bill
  const r=await truck();
  const b=(await db.query("insert into lwb_goods_inward(invoice_no,supplier_name) values('INV-1','HCCB') returning id")).rows[0].id;
  await call('select lwb_purchase_link_ecrs($1,$2)',[b,r]);
  await assert.rejects(call("select lwb_ecrs_truck_delete($1,'entered twice')",[r]),/purchase bill/);
  await assert.rejects(call("select lwb_ecrs_truck_update($1,$2,24,'change it')",[r,JSON.stringify([{sku_id:sku,pal:5}])]),/purchase bill/);
});

test('A direct change on the ECRS page is logged too; no log when nothing changed', async()=>{
  const t=await truck();
  await db.query("update lwb_ecrs_trucks set updated_at=now() where id=$1",[t]);
  assert.equal((await log(t)).length,0);
  await db.query("update lwb_ecrs_trucks set rows=$2 where id=$1",[t,JSON.stringify([{sku_id:sku,pal:20}])]);
  const l=await log(t);assert.equal(l.length,1);assert.equal(l[0].action,'UPDATE');assert.equal(l[0].reason,null);
});

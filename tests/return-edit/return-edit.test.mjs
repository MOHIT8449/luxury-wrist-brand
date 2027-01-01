import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_return_edit_setup.sql: a return can be changed / cancelled until it is verified, and only the figures seen are verified.
const root=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const src=await readFile(new URL('../return-verify/return-verify.test.mjs',import.meta.url),'utf8');   // same small tables
const db=new PGlite(),U=n=>'00000000-0000-4000-8000-00000000000'+n;
const admin=U(1),head=U(2),gm1=U(3),gm2=U(4),sales=U(5),head2=U(7),acc=U(8);
const ret='30000000-0000-4000-8000-000000000001',order='10000000-0000-4000-8000-000000000001',li='20000000-0000-4000-8000-000000000001';
await db.exec(src.slice(src.indexOf('await db.exec(`')+15,src.indexOf('`);\nconst sql=')));
await db.exec(`ALTER TABLE public.erp_notifications ADD ref_type text, ADD ref_id text; CREATE TABLE public.lwb_customer_master(id uuid primary key,customer_name text,is_active boolean);
  CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);`);
for(const f of ['lwb_return_verify_setup.sql','lwb_return_no_bill_setup.sql','lwb_return_expiry_setup.sql'])await db.exec(await root(f));
// Of the driver file only what touches the no-bill return (its trip functions need the whole driver database).
const drv=await root('lwb_driver_party_return_setup.sql'),cut=(a,b)=>{const i=drv.indexOf(a);assert.ok(i>=0,a);const j=drv.indexOf(b,i);assert.ok(j>i,b);return drv.slice(i,j)};
await db.exec(cut('ALTER TABLE public.lwb_gate_returns ADD COLUMN','CREATE INDEX IF NOT EXISTS lwb_gate_returns_order')+cut('CREATE OR REPLACE FUNCTION public.lwb_gate_return_link','REVOKE ALL ON FUNCTION public.lwb_gate_return_link')
  +cut('DO $do$','END $do$;').replace(", 'public.lwb_dtrip_today()'",'')+'END $do$;'+cut('CREATE OR REPLACE FUNCTION public.lwb_gate_return_list()','REVOKE ALL ON FUNCTION public.lwb_gate_return_list()'));
const sql=await root('lwb_return_edit_setup.sql');await db.exec(sql);await db.exec(sql); // safe to run again
const dt=await root('lwb_return_exp_date_setup.sql');await db.exec(dt);await db.exec(dt);
await db.exec(`insert into user_profiles values('${admin}','MOHIT','admin',true),('${head}','VISHAL','manager',true),('${gm1}','HARSH','warehouse',true),('${gm2}','RAMESH','warehouse',true),
  ('${sales}','MEHUL','sales',true),('${head2}','VINAS','manager',true),('${acc}','YOGESH','accounts',true);
insert into lwb_customer_master values('40000000-0000-4000-8000-000000000001','ROYAL TRADERS',true),('40000000-0000-4000-8000-000000000002','OTHER SHOP',true);
insert into lwb_party_salesman values('40000000-0000-4000-8000-000000000001','${sales}');
insert into orders values('${order}','LXY-1','ROYAL TRADERS','${sales}');insert into dispatch_assignments(order_id,vehicle_no,loading_manager_id) values('${order}','GJ05CY3870','${gm1}');
insert into sku_master(sku_name,pcs_per_case,is_active) values('MAAZA',24,true),('SODA',12,true);
insert into lwb_driver_delivery_returns(id,order_id,status) values('${ret}','${order}','APPROVED');
insert into lwb_driver_delivery_return_items values('${li}','${ret}','MAAZA','DAMAGE','CASE',10,10,null);`);
const call=async(u,q,p=[])=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);await db.exec('SET ROLE authenticated');try{return (await db.query(q,p)).rows[0]?.j}finally{await db.exec('RESET ROLE')}};
const add=(u,p)=>call(u,'select lwb_gate_return_add($1::jsonb) j',[JSON.stringify({party:'ROYAL TRADERS',...p})]);
const get=async(u,id)=>(await call(u,'select lwb_gate_return_list() j')).find(x=>x.id===id),bill=async u=>(await call(u,'select lwb_return_verify_list() j'))[0];
const seen=(u,k,id,ok,at,note=null)=>call(u,'select lwb_return_verify_seen($1,$2,$3,$4,$5::timestamptz) j',[k,id,ok,note,at]);
const bells=async(u,t)=>(await db.query('select title from erp_notifications where user_id=$1 and notification_type=$2 and not is_read',[u,t])).rows.map(x=>x.title);
const stock=async()=>(await db.query('select sku_name s,to_bucket b,qty_pcs::int q from lwb_stock_moves order by id')).rows.map(x=>[x.s,x.b,x.q]);

test('no bill: godown changes a waiting return; one new bell; old figures kept; stale verify refused; locked after verify',async()=>{
  const {id}=await add(gm1,{order_id:order,lines:[{sku_name:'MAAZA',exp_cs:22}]}),v1=await get(gm2,id);
  assert.deepEqual([v1.can_edit,v1.can_cancel,v1.can_count,v1.edit_at],[true,true,false,null]);
  assert.deepEqual([(await get(admin,id)).can_edit,(await get(head,id)).can_edit,(await get(sales,id)).can_edit,(await get(acc,id)).can_edit],[true,false,false,false]);
  await assert.rejects(add(head,{id,lines:[{sku_name:'MAAZA',good_cs:1}]}),/send it back/);await assert.rejects(add(sales,{id,lines:[{sku_name:'MAAZA',good_cs:1}]}),/Only Godown/);
  await add(gm2,{id,seen:v1.seen,lines:[{sku_name:'MAAZA',exp_cs:20},{sku_name:'SODA',leak_pcs:2}]});
  const v2=await get(sales,id);assert.deepEqual([v2.status,v2.count_by,v2.edit_by,v2.count_at,v2.po_no,v2.edit_prev[0].expiry,v2.lines[0].expiry],['WAITING','HARSH','RAMESH',v1.count_at,'LXY-1',528,480]);
  assert.deepEqual(await bells(sales,'RETURN_VERIFY'),['Return changed, verify again: '+v1.return_no+' · ROYAL TRADERS']);
  await assert.rejects(add(gm1,{id,seen:v1.seen,lines:[{sku_name:'MAAZA',good_cs:1}]}),/changed by someone else/);
  await assert.rejects(seen(sales,'NB',id,true,v1.seen),/godown changed this return/);assert.deepEqual(await stock(),[]);
  await assert.rejects(seen(gm1,'NB',id,true,v2.seen),/salesman of this party/);
  await seen(sales,'NB',id,true,v2.seen);assert.deepEqual(await stock(),[['MAAZA','EXPIRY',480],['SODA','LEAKAGE',2]]);
  for(const u of [gm1,admin]){await assert.rejects(add(u,{id,lines:[{sku_name:'MAAZA',good_cs:1}]}),/already verified/);await assert.rejects(call(u,'select lwb_gate_return_cancel($1,$2) j',[id,'wrong']),/cannot be cancelled/)}
  assert.deepEqual([(await get(gm1,id)).can_edit,(await get(gm1,id)).can_cancel],[false,false]);
});
test('no bill: other party takes the PO off; send back and count again clears the change; any godown can cancel',async()=>{
  const {id}=await add(gm1,{order_id:order,lines:[{sku_name:'SODA',good_cs:1}]});
  await add(gm1,{id,party:'OTHER SHOP',lines:[{sku_name:'SODA',good_cs:1}]});let v=await get(gm1,id);assert.deepEqual([v.party,v.po_no,v.salesman],['OTHER SHOP',null,null]);assert.deepEqual(await bells(sales,'RETURN_VERIFY'),[]);
  await seen(head,'NB',id,false,v.seen,'count again');await add(gm2,{id,lines:[{sku_name:'SODA',good_cs:2}]});v=await get(gm1,id);assert.deepEqual([v.count_by,v.edit_at,v.edit_prev],['RAMESH',null,null]);
  await assert.rejects(call(acc,'select lwb_gate_return_cancel($1,$2) j',[id,'wrong one']),/can cancel/);assert.equal((await call(gm1,'select lwb_gate_return_cancel($1,$2) j',[id,'wrong one'])).status,'CANCELLED');
  await assert.rejects(add(gm1,{id,lines:[{sku_name:'SODA',good_cs:2}]}),/verified or cancelled/);
});
test('expiry date: optional, kept per reason, checked, no change to stock',async()=>{
  const n=(await stock()).length,D=(dates,o={})=>({lines:[{sku_name:'MAAZA',exp_cs:3,dmg_pcs:5,...o,dates}]});
  const {id}=await add(gm1,D([{k:'exp',cs:2,pcs:0,on:'2026-12-31'},{k:'exp',cs:1,on:'2027-01-15'},{k:'dmg',pcs:5,on:'2027-03-01'}]));
  let v=await get(gm1,id);assert.equal(v.lines.length,1);assert.equal(v.lines[0].expiry,72);
  assert.deepEqual(v.lines[0].dates,[{k:'expiry',on:'2026-12-31',pcs:48},{k:'expiry',on:'2027-01-15',pcs:24},{k:'damage',on:'2027-03-01',pcs:5}]);
  for(const d of [[{k:'exp',cs:4,on:'2026-12-31'}],[{k:'gas',cs:1,on:'2026-12-31'}]])await assert.rejects(add(gm1,D(d)),/more than the return of MAAZA/);
  for(const d of [[{k:'exp',cs:1,on:'2026-02-31'}],[{k:'exp',cs:1,on:'31/12/2026'}],[{k:'x',cs:1,on:'2026-12-31'}],'x'])await assert.rejects(add(gm1,D(d)),/Check the expiry date of MAAZA/);
  await add(gm1,{id,seen:v.seen,...D(undefined)});v=await get(gm1,id);assert.ok(!('dates' in v.lines[0]));assert.equal(v.edit_prev[0].dates.length,3);
  await seen(head,'NB',id,true,v.seen);assert.deepEqual((await stock()).slice(n),[['MAAZA','DAMAGE',5],['MAAZA','EXPIRY',72]]);
});
test('bill return: same rules; only the vehicle\'s own Godown Manager',async()=>{
  const n=(await stock()).length,count=(u,o)=>call(u,'select lwb_return_count($1,$2::jsonb) j',[ret,JSON.stringify([{item_id:li,...o}])]);
  await count(gm1,{good_cs:10});const v1=await bill(gm1);assert.deepEqual([v1.can_edit,(await bill(gm2)).can_edit,(await bill(head)).can_edit,(await bill(admin)).can_edit],[true,false,false,true]);
  await assert.rejects(count(gm2,{dmg_cs:10}),/another Godown Manager/);await assert.rejects(count(head,{dmg_cs:10}),/send it back/);
  await count(gm1,{good_cs:8,dmg_cs:2});const v2=await bill(sales);assert.deepEqual([v2.count_at,v2.edit_by,v2.edit_prev[0].good,v2.lines[0].good],[v1.count_at,'HARSH',240,192]);
  assert.deepEqual(await bells(sales,'RETURN_VERIFY'),['Return changed, verify again: LXY-1']);
  await assert.rejects(seen(sales,'BILL',ret,true,v1.seen),/godown changed this return/);await seen(sales,'BILL',ret,true,v2.seen);
  assert.deepEqual((await stock()).slice(n),[['MAAZA','SALEABLE',192],['MAAZA','DAMAGE',48]]);await assert.rejects(count(gm1,{good_cs:10}),/already in stock/);
  await assert.rejects(call(gm1,'select lwb_return_can_edit($1,$2) j',[order,gm1]),/permission denied/);
});

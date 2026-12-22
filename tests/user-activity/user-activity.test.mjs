import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_user_activity_setup.sql on top of the real change log, on an empty PGlite database (no live data).
const U=n=>'00000000-0000-4000-8000-00000000000'+n,ids={admin:U(1),sm:U(2),head:U(3),idle:U(4)};
const PO='10000000-0000-4000-8000-000000000001',PO2='10000000-0000-4000-8000-000000000002';
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.orders(id uuid primary key,order_no text,customer_name text,status text,total_amount numeric,approved_by uuid,cancelled_by uuid);
CREATE TABLE public.order_items(id uuid default gen_random_uuid() primary key,order_id uuid,sku_name text,loaded_qty numeric);
CREATE TABLE public.dispatch_assignments(id uuid default gen_random_uuid() primary key,order_id uuid,vehicle_no text);
GRANT USAGE ON SCHEMA public, auth TO authenticated;`);
await db.query("insert into user_profiles values($1,'admin',true,'Mohit'),($2,'sales',true,'Nadim'),($3,'manager',true,'Harsh'),($4,'driver',true,'Idle')",Object.values(ids));
await db.exec(await read('lwb_change_history_setup.sql'));
const sql=await read('lwb_user_activity_setup.sql');
await db.exec(sql);await db.exec(sql); // safe to run again

let n=0;
const log=(at,who,tbl,act,row,label,ch={})=>db.query("insert into lwb_change_log(id,changed_at,user_id,table_name,action,row_id,row_label,changes) values($1,$2,$3,$4,$5,$6,$7,$8)",[1000+ ++n,at,who&&ids[who],tbl,act,row,label,JSON.stringify(ch)]);
const item=(await db.query("insert into order_items(order_id,sku_name) values($1,'RG 10') returning id",[PO])).rows[0].id;
await db.query("insert into orders values($1,'LXY-1','Shree Traders','loaded',5000,$2,null),($3,'LXY-2','Om Stores','pending_approval',900,null,null)",[PO,ids.head,PO2]);
await db.exec("delete from lwb_change_log");
// Old start of recording, so 10-11 Dec can be compared with 8-9 Dec.
await log('2026-12-01T05:00:00Z','sm','sku_master','UPDATE','1','RG 10',{rate:[1,2]});
await log('2026-12-08T05:00:00Z','sm','sku_master','UPDATE','1','RG 10',{rate:[2,3]});
// 10 Dec 10:30 IST: new PO + its item in a second save the same minute = one action.
await log('2026-12-10T05:00:01Z','sm','orders','INSERT',PO,'LXY-1',{status:'pending_approval'});
await log('2026-12-10T05:00:02Z','sm','order_items','INSERT',item,'RG 10',{order_id:PO});
// Approved by the Sales Head, then loaded cases typed (an UPDATE has no order_id: found through the item).
await log('2026-12-10T06:00:00Z','head','orders','UPDATE',PO,'LXY-1',{status:['pending_approval','approved'],approved_by:[null,ids.head]});
await log('2026-12-10T07:00:00Z','head','order_items','UPDATE',item,'RG 10',{loaded_qty:[0,5]});
await log('2026-12-10T07:00:01Z','head','orders','UPDATE',PO,'LXY-1',{status:['approved','loaded']});
// Not work: GPS / no login, reminder, print.
await log('2026-12-10T07:00:00Z',null,'lwb_gps_points','INSERT','1','',{});
await log('2026-12-10T07:00:00Z','head','lwb_tasks','UPDATE','1','Task',{reminded_on:[null,'2026-12-10']});
await log('2026-12-10T07:00:00Z','head','lwb_po_prints','INSERT','1','',{order_id:PO});
// 3 nameless ticks in one minute = one; 2 party payments in one minute = two.
for(const s of [1,2,3])await log('2026-12-11T05:10:0'+s+'Z','head','lwb_purchase_stage','INSERT',String(s),'',{});
for(const s of [1,2])await log('2026-12-11T05:20:0'+s+'Z','head','lwb_tally_payments','INSERT',String(s),'Party '+s,{});
// Cancelled, deleted, rejected; and a request approved later by Admin.
await log('2026-12-11T06:00:00Z','head','lwb_tally_payments','UPDATE','1','Party 1',{cancelled_by:[null,ids.head]});
await log('2026-12-11T06:05:00Z','head','lwb_documents','DELETE','9','a.pdf',{});
await log('2026-12-11T06:10:00Z','head','lwb_rate_approvals','UPDATE','7','Om',{status:['PENDING','REJECTED'],approved_by:[null,ids.head]});
await log('2026-12-11T06:20:00Z','sm','lwb_bill_changes','INSERT','5','LXY-1',{});
await log('2026-12-11T06:30:00Z','admin','lwb_bill_changes','UPDATE','5','LXY-1',{status:['PENDING','APPROVED'],decided_by:[null,ids.admin]});
// 23:50 IST belongs to 11 Dec, 00:10 IST to 12 Dec.
await log('2026-12-11T18:20:00Z','sm','orders','INSERT',PO2,'LXY-2',{status:'pending_approval'});
await log('2026-12-11T18:40:00Z','sm','sku_master','UPDATE','1','RG 10',{rate:[3,4]});

async function as(who,q,p=[]){
  await db.exec('BEGIN');
  try{
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[ids[who]||'']);await db.exec('SET LOCAL ROLE authenticated');
    const r=await db.query(q,p);await db.exec('COMMIT');return {ok:true,j:r.rows[0]&&r.rows[0].j};
  }catch(e){await db.exec('ROLLBACK');return {ok:false,error:e.message}}
}
const summary=(who,a='2026-12-10',b='2026-12-11')=>as(who,'select public.lwb_user_activity_summary($1,$2) j',[a,b]);
const list=(o={},who='admin')=>as(who,'select public.lwb_user_activity_log($1,$2,$3,$4,$5,$6,$7,$8) j',['2026-12-10','2026-12-11',o.users||null,o.outcome||null,o.hour??null,o.q||null,o.limit||50,o.offset||0]);

test('summary counts actions by user, hour and day in India time',async()=>{
  const r=await summary('admin');assert.equal(r.ok,true,r.error);const s=r.j;
  const by=id=>Object.fromEntries(s.hours.filter(x=>x[0]===id).map(x=>[x[1]+x[2],x[3]]));
  assert.deepEqual(by(ids.sm),{'10ADDED':1,'11ADDED':1,'23ADDED':1});
  assert.deepEqual(by(ids.head),{'11APPROVED':1,'12EDITED':1,'10EDITED':1,'10ADDED':2,'11REMOVED':2,'11REJECTED':1});
  assert.deepEqual(by(ids.admin),{'12APPROVED':1});
  const days=s.days.filter(x=>x[0]===ids.head).map(x=>[x[1],x[2]]).sort();
  assert.deepEqual(days,[['2026-12-10',2],['2026-12-11',6]]);
  assert.equal(s.hours.reduce((a,x)=>a+x[3],0),s.days.reduce((a,x)=>a+x[2],0));
  assert.deepEqual(s.prev,[[ids.sm,'EDITED',1]]);assert.equal(s.prev_ok,true);
  assert.ok(s.users.some(u=>u.id===ids.idle)); // no work, still listed
});
test('no comparison when the earlier period was not recorded',async()=>{
  assert.equal((await summary('admin','2026-12-03','2026-12-11')).j.prev_ok,false);
});
test('log: total matches the summary; who approved, what is waiting',async()=>{
  const {j}=await list();
  const sum=(await summary('admin')).j.hours.reduce((a,x)=>a+x[3],0);
  assert.equal(Object.values(j.counts).reduce((a,b)=>a+b,0),sum);assert.equal(j.rows.length,sum);
  const po=j.rows.find(r=>r.po==='LXY-1'&&r.outcome==='ADDED'&&r.tbl==='orders');
  assert.equal(po.po_by,'Harsh');assert.equal(po.party,'Shree Traders');assert.equal(po.saves,2);
  assert.equal(j.rows.find(r=>r.po==='LXY-2').po_status,'pending_approval');
  const load=j.rows.find(r=>r.outcome==='EDITED'&&r.po==='LXY-1');assert.equal(load.tbl,'orders');assert.equal(load.st,'loaded');
  const ask=j.rows.find(r=>r.tbl==='lwb_bill_changes'&&r.act==='INSERT');assert.equal(ask.dec_by,'Mohit');assert.equal(ask.dec,'APPROVED');
  assert.equal(j.rows.find(r=>r.tbl==='lwb_purchase_stage').saves,3);
});
test('log filters and pages',async()=>{
  assert.equal((await list({users:[ids.sm]})).j.rows.length,3);
  assert.equal((await list({hour:12})).j.rows.length,2);
  assert.equal((await list({q:'shree'})).j.rows.length,3);
  const r=(await list({outcome:'REMOVED'})).j;assert.equal(r.rows.length,2);assert.equal(r.counts.ADDED,5);
  const a=(await list({limit:4})).j.rows,b=(await list({limit:4,offset:4})).j.rows;
  assert.equal(new Set([...a,...b].map(x=>x.id)).size,8);
});
test('only Admin can read; the helper is closed to everyone',async()=>{
  for(const w of ['sm','head','idle',''])for(const r of [await summary(w),await list({},w)]){assert.equal(r.ok,false);assert.match(r.error,/Admin only/)}
  assert.equal((await as('admin','select count(*) j from public.lwb_user_activity_base(now(),now())')).ok,false);
  assert.equal((await summary('admin','2026-12-11','2026-12-10')).ok,false);
});
test('page opens for Admin only and is in the Admin menu',async()=>{
  assert.match(await read('user-activity.html'),/S\.start\(\["admin"\]\)/);
  assert.match(await read('erp-shell.js'),/h:"user-activity\.html",i:"chart",r:"admin"/);
});

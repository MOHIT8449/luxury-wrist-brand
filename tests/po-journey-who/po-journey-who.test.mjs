import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_po_journey_who_setup.sql on a tiny copy of the tables it reads (no live database).
const U={admin:'00000000-0000-4000-8000-000000000001',manager:'00000000-0000-4000-8000-000000000002',sales:'00000000-0000-4000-8000-000000000003',
  godown:'00000000-0000-4000-8000-000000000004',accounts:'00000000-0000-4000-8000-000000000005',driver:'00000000-0000-4000-8000-000000000006',
  transport:'00000000-0000-4000-8000-000000000007'};
const names={admin:'MOHIT VAGHELA',manager:'RAVI HEAD',sales:'HARSH GOLAKIYA',godown:'HARSH GAJERA',accounts:'YOGESH',driver:'MILENDHRA VASAVA',transport:'TRANSPORT DESK'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,status text,created_by uuid,approved_by uuid);
CREATE TABLE public.dispatch_assignments(id uuid default gen_random_uuid() primary key,order_id uuid,assigned_at timestamptz,
  loading_started_at timestamptz,loading_completed_at timestamptz);
CREATE TABLE public.lwb_tally_invoices(id uuid default gen_random_uuid() primary key,order_id uuid unique,invoice_no text,entered_by uuid);
CREATE TABLE public.lwb_delivery_reports(id uuid default gen_random_uuid() primary key,order_id uuid,driver_user_id uuid,delivery_status text,reported_at timestamptz default now());
CREATE TABLE public.lwb_admin_order_marks(id uuid default gen_random_uuid() primary key,order_id uuid,kind text,marked_by uuid,marked_by_name text,marked_at timestamptz default now());
CREATE TABLE public.lwb_change_log(id bigserial primary key,changed_at timestamptz not null default now(),user_id uuid,user_role text,
  table_name text not null,action text not null,row_id text,row_label text,changes jsonb not null default '{}'::jsonb);
`);
for(const [k,id] of Object.entries(U))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,k==='sales'?'salesman':k==='godown'?'warehouse':k,names[k]]);
await db.exec(await readFile(new URL('../../lwb_po_journey_who_setup.sql',import.meta.url),'utf8'));
await db.exec('GRANT USAGE ON SCHEMA public,auth TO authenticated');
async function as(k){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[U[k]])}
async function call(list){await db.exec('SET ROLE authenticated');try{return (await db.query('select * from lwb_po_journey_who($1::uuid[])',[list])).rows}finally{await db.exec('RESET ROLE')}}
const log=(who,t,action,row,changes,ago)=>db.query(`insert into lwb_change_log(user_id,table_name,action,row_id,changes,changed_at) values($1,$2,$3,$4,$5,now()-($6||' minutes')::interval)`,
  [U[who],t,action,String(row),JSON.stringify(changes),String(ago)]);

// PO A: made by the salesman, approved by the Sales Head, full journey through the logs, delivered by the driver.
const a=(await db.query(`insert into orders(order_no,status,created_by,approved_by) values('LXY-1','delivered',$1,$2) returning id`,[U.sales,U.manager])).rows[0].id;
const da=(await db.query(`insert into dispatch_assignments(order_id,assigned_at) values($1,now()) returning id`,[a])).rows[0].id;
await log('transport','dispatch_assignments','INSERT',da,{order_id:a,vehicle_no:'GJ05CY3712'},300);
await log('godown','dispatch_assignments','UPDATE',da,{loading_started_at:[null,'2026-12-05T08:00:00Z']},200);
await log('godown','dispatch_assignments','UPDATE',da,{loading_completed_at:[null,'2026-12-05T08:20:00Z']},180);
await db.query(`insert into lwb_tally_invoices(order_id,invoice_no,entered_by) values($1,'11094',$2)`,[a,U.accounts]);
await db.query(`insert into lwb_delivery_reports(order_id,driver_user_id,delivery_status) values($1,$2,'DELIVERED')`,[a,U.driver]);

// PO B: entered by Admin from the office, approved_by empty (old row) -> name from the change log;
// loaded through Admin "Mark Loaded"; Tally bill name from the log; delivered by Admin mark.
const b=(await db.query(`insert into orders(order_no,status,created_by) values('LXY-2','delivered',$1) returning id`,[U.admin])).rows[0].id;
await log('manager','orders','UPDATE',b,{status:['pending_approval','Approved']},500);
const tb=(await db.query(`insert into lwb_tally_invoices(order_id,invoice_no) values($1,'11085') returning id`,[b])).rows[0].id;
await log('accounts','lwb_tally_invoices','INSERT',tb,{order_id:b,invoice_no:'11085'},100);
await db.query(`insert into lwb_admin_order_marks(order_id,kind,marked_by,marked_by_name) values($1,'LOADED',$2,'MOHIT VAGHELA'),($1,'DELIVERED',$2,'')`,[b,U.admin]);

// PO C: just made, nothing else.
const c=(await db.query(`insert into orders(order_no,status,created_by) values('LXY-3','pending_approval',$1) returning id`,[U.sales])).rows[0].id;

test('names for every step from the PO, the change log, the bill and the driver report', async()=>{
  await as('admin');
  const by=Object.fromEntries((await call([a,b,c,a])).map(r=>[r.order_id,r]));
  assert.equal(Object.keys(by).length,3);
  assert.deepEqual({...by[a],order_id:undefined},{order_id:undefined,made_by:'HARSH GOLAKIYA',approved_by:'RAVI HEAD',assigned_by:'TRANSPORT DESK',
    loading_by:'HARSH GAJERA',loaded_by:'HARSH GAJERA',bill_by:'YOGESH',delivered_by:'MILENDHRA VASAVA'});
  assert.deepEqual({...by[b],order_id:undefined},{order_id:undefined,made_by:'MOHIT VAGHELA',approved_by:'RAVI HEAD',assigned_by:null,
    loading_by:null,loaded_by:'MOHIT VAGHELA',bill_by:'YOGESH',delivered_by:'MOHIT VAGHELA'});
  assert.equal(by[c].made_by,'HARSH GOLAKIYA');assert.equal(by[c].approved_by,null);assert.equal(by[c].delivered_by,null);
});

test('Sales Head, Godown Manager, Accounts allowed; salesman refused; more than 50 refused', async()=>{
  for(const k of ['manager','godown','accounts']){await as(k);assert.equal((await call([a])).length,1);}
  await as('sales');await assert.rejects(call([a]),/Sales Head \/ Godown Manager \/ Accounts only/);
  await as('admin');await assert.rejects(call(Array.from({length:51},()=>a)),/50/);
});

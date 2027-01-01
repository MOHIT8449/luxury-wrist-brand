import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// Admin never gets a task siren (lwb_admin_no_siren_setup.sql on top of the siren files).
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',sales:'00000000-0000-4000-8000-000000000005'};
const roles={admin:'admin',head:'manager',sales:'sales'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k].toUpperCase(),'Name '+k]);
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(await read('lwb_task_management_setup.sql'));
await db.exec(await read('lwb_task_siren_setup.sql'));
await db.exec(await read('lwb_task_siren_native_setup.sql'));
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const today=async()=>(await db.query("select to_char(public.lwb_task_today(),'YYYY-MM-DD') d")).rows[0].d;
const give=async(who,to,extra={})=>{await as(who);
  return (await call('select lwb_task_add($1) ids',[{title:'Check the stock',due_date:await today(),assignees:to.map(k=>ids[k]),...extra}]))[0].ids.map(Number)};
// A task that lands with Admin (e.g. an auto / system task): inserted straight into the table.
const toAdmin=async()=>(await db.query("insert into lwb_tasks(title,due_date,priority,assigned_to,assigned_to_role,assigned_by,assigned_by_name,assigned_by_role) values('Approve lower rate',public.lwb_task_today(),'URGENT',$1,'admin',$2,'Name head','manager') returning id",[ids.admin,ids.head])).rows[0].id;
const task=async id=>(await db.query('select * from lwb_tasks where id=$1',[id])).rows[0];
const ist=async(h)=>(await db.query("select (public.lwb_task_today()::timestamp + make_interval(hours=>$1::int)) at time zone 'Asia/Kolkata' t",[h])).rows[0].t;
const tick=async at=>(await db.query('select public.lwb_task_siren_tick($1) n',[at])).rows[0].n;

// Before the fix: an urgent task with Admin rings, and Admin has a demo ring waiting.
const old=await toAdmin();
await db.query('update lwb_tasks set siren_next_at=$2 where id=$1',[old,await ist(10)]);
await tick(await ist(10));
await as('admin');await call('select lwb_task_siren_test()');
assert.equal((await task(old)).siren,true);

const fix=await read('lwb_admin_no_siren_setup.sql');
await db.exec(fix);await db.exec(fix); // safe to run again

test('clean-up: old Admin siren is off, its bells read, demo gone', async()=>{
  const t=await task(old);assert.equal(t.siren,false);assert.equal(t.siren_next_at,null);
  const unread=(await db.query("select count(*)::int n from erp_notifications where user_id=$1 and notification_type='TASK_SIREN' and not is_read",[ids.admin])).rows[0].n;
  assert.equal(unread,0);
  await as('admin');assert.equal((await call('select count(*)::int n from lwb_task_my_sirens()'))[0].n,0);
});

test('new urgent task to Admin never gets the siren; turning it on keeps it off; tick sends nothing', async()=>{
  const u=await toAdmin();
  assert.equal((await task(u)).siren,false);
  const [own]=await give('admin',['admin'],{priority:'URGENT'}).catch(()=>[null]);
  if(own)assert.equal((await task(own)).siren,false);
  await as('admin');await call('select lwb_task_siren_set($1,true)',[u]);
  assert.equal((await task(u)).siren,false);
  assert.equal(await tick(await ist(11)),0);
  assert.equal((await call('select count(*)::int n from lwb_task_my_sirens()'))[0].n,0);
});

test('Admin demo siren is off', async()=>{
  await as('admin');await assert.rejects(call('select lwb_task_siren_test()'),/off for Admin/);
});

test('everyone else keeps the siren as before', async()=>{
  const [u]=await give('admin',['sales'],{priority:'URGENT'});
  assert.equal((await task(u)).siren,true);
  await db.query('update lwb_tasks set siren_next_at=$2 where id=$1',[u,await ist(12)]);
  assert.equal(await tick(await ist(12)),1);
  await as('sales');const r=await call('select id from lwb_task_my_sirens()');
  assert.deepEqual(r.map(x=>Number(x.id)),[u]);
});

test('1 Jan 2027: old app list is empty for everyone, the popup list has the task, Admin none, texts without siren', async()=>{
  const sql=await read('lwb_task_popup_setup.sql');await db.exec(sql);await db.exec(sql); // safe to run again
  const [u]=await give('admin',['sales'],{priority:'URGENT'});
  await db.query('update lwb_tasks set siren_next_at=$2 where id=$1',[u,await ist(10)]);
  assert.ok(await tick(await ist(10))>=1);
  await db.query('update lwb_tasks set siren_last_at=now() where id=$1',[u]);
  await as('sales');
  assert.equal((await call('select count(*)::int n from lwb_task_my_sirens()'))[0].n,0);
  const mine=async()=>(await call('select id from lwb_task_my_sirens(p_popup=>true)')).map(r=>Number(r.id));
  assert.ok((await mine()).includes(u));
  await as('head');assert.ok(!(await mine()).includes(u));
  await as('admin');assert.deepEqual(await mine(),[]);
  await as('sales');await call('select lwb_task_siren_seen($1)',[u]);assert.ok(!(await mine()).includes(u)); // Later
  const n=(await db.query("select title,message from erp_notifications where message like $1 order by id desc limit 1",['TSK-'+u+' %'])).rows[0];
  assert.match(n.title,/^Urgent task · reminder 1: /);assert.doesNotMatch(n.title+n.message,/siren|🚨/i);
  assert.equal(await tick(await ist(10)),0); // still every 20 minutes
  await as('admin');await call('select lwb_task_siren_set($1,false)',[u]);
  assert.equal((await db.query('select body from lwb_task_updates where task_id=$1 order by id desc limit 1',[u])).rows[0].body,'Reminder popup turned off');
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_task_management_setup.sql + lwb_party_owner_pan_task_setup.sql on an empty PGlite database.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  s1:'00000000-0000-4000-8000-000000000005',s2:'00000000-0000-4000-8000-000000000006',gone:'00000000-0000-4000-8000-000000000008',
  acc:'00000000-0000-4000-8000-000000000004'};
const roles={admin:'ADMIN',head:'MANAGER',s1:'SALES',s2:'SALES',gone:'SALES',acc:'ACCOUNTS'};
const names={admin:'Mohit',head:'Head',s1:'Ravi',s2:'Amit',gone:'Old',acc:'Yogesh'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
CREATE TABLE public.lwb_customer_master(id uuid default gen_random_uuid() primary key,customer_code text,customer_name text,city text,contact_person text,pan text,gstin text,mobile text,is_active boolean default true,merged_into uuid);
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key references lwb_customer_master(id),salesman_id uuid not null);
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,$3,$4)',[id,roles[k],k!=='gone',names[k]]);
await db.exec(await readFile(new URL('../../lwb_task_management_setup.sql',import.meta.url),'utf8'));
const P={};
for(const [n,cp,pan,own,act] of [['A1',null,null,'s1',true],['A2','RAMESH','ABCDE1234F','s1',true],['B1','','','s2',true],
  ['O1',null,null,null,true],['G1',null,null,'gone',true],['X1',null,null,'s1',false]]){
  P[n]=(await db.query('insert into lwb_customer_master(customer_code,customer_name,contact_person,pan,is_active) values($1,$2,$3,$4,$5) returning id',[n,'Shop '+n,cp,pan,act])).rows[0].id;
  if(own)await db.query('insert into lwb_party_salesman values($1,$2)',[P[n],ids[own]]);
}
const setup=await readFile(new URL('../../lwb_party_owner_pan_task_setup.sql',import.meta.url),'utf8');
await db.exec(setup);
await db.exec(setup); // safe to run again
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,a=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,a)).rows}finally{await db.exec('RESET ROLE')}}
const tasks=async()=>(await db.query("select t.*,u.full_name who from lwb_tasks t join user_profiles u on u.id=t.assigned_to where auto_key='PARTY_OWNER_PAN' order by t.id")).rows;
const bells=async(k)=>(await db.query('select * from erp_notifications where user_id=$1 order by id',[ids[k]])).rows;

test('merge gives one task each, due today: Sales Head all 5 parties, salesmen their own; run again gives nothing new', async()=>{
  const t=await tasks();
  assert.deepEqual(t.map(x=>[x.who,x.title,x.status]),[
    ['Head','🪪 Fill owner name + PAN of 5 parties','OPEN'],
    ['Amit','🪪 Fill owner name + PAN of 1 parties','OPEN'],
    ['Ravi','🪪 Fill owner name + PAN of 2 parties','OPEN']]);
  const today=(await db.query('select lwb_task_today() d')).rows[0].d;
  assert.ok(t.every(x=>x.assigned_by===ids.admin&&String(x.due_date)===String(today)));
  assert.equal((await bells('s1')).filter(b=>b.notification_type==='TASK_NEW').length,1);
});

test('lists: salesman sees only his own (with saved name / PAN); Head sees all; Accounts nothing', async()=>{
  await as('s1');
  const r=await call('select customer_code,contact_person,pan from lwb_party_owner_pending()');
  assert.deepEqual(r.map(x=>[x.customer_code,x.contact_person,x.pan]),[['A1',null,null],['A2','RAMESH','ABCDE1234F']]);
  assert.equal((await call('select lwb_party_owner_pending_count() n'))[0].n,2);
  await as('head');
  const all=await call('select customer_code,owner_name from lwb_party_owner_pending()');
  assert.deepEqual(all.map(x=>x.customer_code).sort(),['A1','A2','B1','G1','O1']);
  assert.equal(all.find(x=>x.customer_code==='G1').owner_name,null);
  await as('acc');
  assert.equal((await call('select count(*)::int n from lwb_party_owner_pending()'))[0].n,0);
  await assert.rejects(call('select lwb_party_owner_set($1,$2,null)',[P.A1,'Suresh']),/Only Admin/);
});

test('save: name must, PAN optional + format, own party only, once', async()=>{
  await as('s1');
  await assert.rejects(call('select lwb_party_owner_set($1,$2,null)',[P.A1,' ']),/owner name/);
  await assert.rejects(call('select lwb_party_owner_set($1,$2,$3)',[P.A1,'Suresh','ABC12']),/PAN format/);
  await assert.rejects(call('select lwb_party_owner_set($1,$2,null)',[P.B1,'Suresh']),/not found in your list/);
  const r=(await call('select lwb_party_owner_set($1,$2,$3) r',[P.A1,'  suresh   patel ','abcde 1234 f']))[0].r;
  assert.equal(r.name,'SURESH PATEL');assert.equal(r.pan,'ABCDE1234F');assert.equal(r.pending,1);
  const m=(await db.query('select contact_person,pan from lwb_customer_master where id=$1',[P.A1])).rows[0];
  assert.deepEqual([m.contact_person,m.pan],['SURESH PATEL','ABCDE1234F']);
  await assert.rejects(call('select lwb_party_owner_set($1,$2,null)',[P.A1,'Other']),/already saved/);
});

test('blank PAN keeps the saved PAN; last party -> salesman task DONE + bell to Admin', async()=>{
  await as('s1');
  await call('select lwb_party_owner_set($1,$2,$3)',[P.A2,'Ramesh Shah','']);
  assert.equal((await db.query('select pan from lwb_customer_master where id=$1',[P.A2])).rows[0].pan,'ABCDE1234F');
  assert.equal((await tasks()).find(x=>x.who==='Ravi').status,'DONE');
  assert.ok((await bells('admin')).some(b=>b.notification_type==='TASK_DONE'&&b.message.includes('Ravi filled owner name')));
  assert.equal((await tasks()).find(x=>x.who==='Head').status,'OPEN');
});

test('Head fills the rest (also a salesman party); every task closes; progress; give again = nothing', async()=>{
  await as('head');
  for(const k of ['B1','O1','G1'])await call('select lwb_party_owner_set($1,$2,null)',[P[k],'Owner '+k]);
  assert.ok((await tasks()).every(x=>x.status==='DONE'));
  await as('admin');
  const p=await call('select person_name,pending,filled,task_status from lwb_party_owner_progress()');
  assert.deepEqual(p.map(r=>[r.person_name,r.pending,r.filled,r.task_status]),[['Head',0,3,'DONE'],['Amit',0,0,'DONE'],['Ravi',0,2,'DONE']]);
  assert.equal((await call('select lwb_party_owner_tasks_give() r'))[0].r.given,0);
  await as('s1');
  await assert.rejects(call('select lwb_party_owner_tasks_give()'),/Admin or Sales Head/);
});

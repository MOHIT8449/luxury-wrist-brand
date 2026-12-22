import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_party_pan_reason_setup.sql: PAN / GST is a must for the owner task, or a reason why there is none.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',acc:'00000000-0000-4000-8000-000000000004',
  s1:'00000000-0000-4000-8000-000000000005',s2:'00000000-0000-4000-8000-000000000006'};
const roles={admin:'ADMIN',head:'MANAGER',acc:'ACCOUNTS',s1:'SALES',s2:'SALES'};
const db=new PGlite();
const file=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
CREATE TABLE public.lwb_customer_master(id uuid default gen_random_uuid() primary key,customer_code text,customer_name text,city text,contact_person text,pan text,gstin text,mobile text,is_active boolean default true,merged_into uuid,is_cash_sale boolean not null default false);
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key references lwb_customer_master(id),salesman_id uuid not null);
CREATE TABLE public.lwb_tally_party_map(tally_key text primary key,tally_name text not null,customer_name text,updated_at timestamptz default now(),updated_by uuid);
CREATE FUNCTION public.lwb_party_key(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT btrim(regexp_replace(upper(coalesce(p,'')), '[^A-Z0-9]+', ' ', 'g')) $$;
CREATE FUNCTION public.lwb_party_parent(p_name text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT p_name $$;
CREATE FUNCTION public.lwb_tally_check_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.lwb_party_group_set(p_member text, p_parent text) RETURNS text LANGUAGE sql AS $$ SELECT 'SET'::text $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k],k]);
await db.exec(await file('lwb_task_management_setup.sql'));
const P={};
for(const [n,pan,own,cash] of [['A',null,'s1'],['B','ABCDE1234F','s1'],['OLD',null,'s2'],['OFF',null,null],['CASH',null,null,true]]){
  P[n]=(await db.query('insert into lwb_customer_master(customer_code,customer_name,pan,is_cash_sale) values($1,$2,$3,$4) returning id',[n,'SHOP '+n,pan,!!cash])).rows[0].id;
  if(own)await db.query('insert into lwb_party_salesman values($1,$2)',[P[n],ids[own]]);
}
await db.query("insert into lwb_tally_party_map(tally_key,tally_name,customer_name) values('ROHIT TRADERS','ROHIT TRADERS','SHOP B')");
await db.exec(await file('lwb_party_owner_pan_task_setup.sql'));
await db.exec(await file('lwb_party_gst_pan_type_setup.sql'));
await db.exec(await file('lwb_party_bill_name_pan_setup.sql'));
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,a=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,a)).rows}finally{await db.exec('RESET ROLE')}}
// Before this SQL: the owner name alone finished a party.
await as('head');
for(const n of ['OLD','CASH'])await call('select lwb_party_owner_set($1,$2)',[P[n],'Owner '+n]);
const setup=await file('lwb_party_pan_reason_setup.sql');
await db.exec(setup);await db.exec(setup);
const pend=async who=>{await as(who);return (await call('select customer_code c from lwb_party_owner_pending()')).map(x=>x.c).sort()};
const task=async who=>(await db.query("select status,details from lwb_tasks where auto_key='PARTY_OWNER_PAN' and assigned_to=$1 order by id desc limit 1",[ids[who]])).rows[0];
const why=(n,r,name)=>call('select lwb_party_pan_reason_set($1,$2,$3) r',[P[n],r,name??null]);
const NO='Party is not giving the PAN card';

test('a party with owner name but no PAN is pending again; cash sale is not; task text says must', async()=>{
  assert.deepEqual(await pend('head'),['A','B','OFF','OLD']);
  assert.deepEqual(await pend('s2'),['OLD']);
  const t=await task('s1');assert.match(t.details,/No PAN/);assert.doesNotMatch(t.details,/optional/);
  const g=(await db.query("select pg_get_functiondef('lwb_party_owner_tasks_give(date)'::regprocedure) d")).rows[0].d;
  assert.doesNotMatch(g,/optional/);
});

test('owner name alone is refused without PAN, accepted when the PAN is saved', async()=>{
  await as('s1');
  await assert.rejects(call('select lwb_party_owner_set($1,$2)',[P.A,'Ramesh']),/GST or PAN is a must/);
  await call('select lwb_party_owner_set($1,$2)',[P.B,'Suresh']);
  assert.deepEqual(await pend('s1'),['A']);
});

test('reason: rules, then the party leaves the list and the task closes', async()=>{
  await as('s1');
  await assert.rejects(why('A','no','Ramesh'),/Write why/);
  await assert.rejects(why('A',NO),/owner name/);
  await assert.rejects(why('B',NO),/already has its PAN/);
  await assert.rejects(why('OLD',NO),/not found in your list/);
  await as('acc');await assert.rejects(why('A',NO,'Ramesh'),/Only Admin/);
  await as('s1');
  const r=(await why('A','  '+NO+' ','ramesh bhai'))[0].r;
  assert.equal(r.reason,NO);assert.equal(r.by_name,'s1');
  assert.deepEqual(await pend('s1'),[]);assert.equal((await task('s1')).status,'DONE');
  assert.equal((await db.query('select contact_person c from lwb_customer_master where id=$1',[P.A])).rows[0].c,'RAMESH BHAI');
  assert.equal((await call('select count(*)::int n from lwb_party_pan_reasons_list()'))[0].n,1);
  await as('s2');assert.equal((await call('select count(*)::int n from lwb_party_pan_reasons_list()'))[0].n,0);
});

test('progress: a pending party is not counted as done', async()=>{
  await as('admin');
  const r=Object.fromEntries((await call('select person_name n,pending p,filled f from lwb_party_owner_progress()')).map(x=>[x.n,[x.p,x.f]]));
  assert.deepEqual(r.s1,[0,2]);assert.deepEqual(r.s2,[1,0]);assert.deepEqual(r.head,[1,1]); // head filled OLD (pending) and CASH
});

test('ask again: Head only, party pending again, bell to its salesman', async()=>{
  await as('s1');await assert.rejects(call('select lwb_party_pan_ask_again($1)',[P.A]),/Sales Head required/);
  await as('head');await call('select lwb_party_pan_ask_again($1)',[P.A]);
  assert.deepEqual(await pend('s1'),['A']);
  assert.equal((await db.query("select count(*)::int n from erp_notifications where notification_type='PARTY_PAN_ASK' and user_id=$1",[ids.s1])).rows[0].n,1);
  await as('head');await assert.rejects(call('select lwb_party_pan_ask_again($1)',[P.A]),/No reason/);
});

test('PAN saved on any page ends the reason and closes the task; removing it makes the party pending', async()=>{
  await as('s2');await why('OLD','Will give next week');
  await db.query("update lwb_tasks set status='OPEN' where auto_key='PARTY_OWNER_PAN' and assigned_to=$1",[ids.s2]);
  await db.query("update lwb_customer_master set pan='PQRST1234K' where id=$1",[P.OLD]);
  assert.equal((await db.query('select ended_why w from lwb_party_pan_reasons where customer_id=$1',[P.OLD])).rows[0].w,'GIVEN');
  assert.equal((await task('s2')).status,'DONE');
  await db.query('update lwb_customer_master set pan=null where id=$1',[P.OLD]);
  assert.deepEqual(await pend('s2'),['OLD']);
});

test('other bill name: PAN or a reason; ask again; a saved PAN hides the reason', async()=>{
  await as('s1');
  const set=(b,r)=>call('select lwb_party_pan_reason_set($1,$2,null,$3) r',[P.B,r,b]);
  await assert.rejects(set('NOBODY',NO),/is not a bill name/);
  await set('rohit traders',NO);
  const L=()=>call("select tally_key k,reason r from lwb_party_pan_reasons_list() where tally_key is not null");
  assert.deepEqual(await L(),[{k:'ROHIT TRADERS',r:NO}]);
  await as('head');await call('select lwb_party_pan_ask_again($1,$2)',[P.B,'ROHIT TRADERS']);assert.equal((await L()).length,0);
  await set('ROHIT TRADERS',NO);
  await call('select lwb_party_bill_name_set($1,$2,$3)',[P.B,'ROHIT TRADERS','ZZZZZ1111Z']);assert.equal((await L()).length,0);
});

test('tables are closed to the app', async()=>{
  await as('admin');
  await assert.rejects(call('select * from lwb_party_pan_reasons'),/permission denied/);
});

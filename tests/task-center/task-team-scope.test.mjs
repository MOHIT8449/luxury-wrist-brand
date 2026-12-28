import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// Every person sees only his own tasks + his team's (lwb_task_team_scope_setup.sql, Mohit 28 Dec 2026). PGlite, made-up people.
const id=n=>'00000000-0000-4000-8000-0000000000'+String(n).padStart(2,'0');
const P={admin:[1,'admin'],head:[2,'manager'],head2:[3,'manager'],godown:[4,'warehouse'],acc:[5,'accounts'],s1:[6,'sales'],s2:[7,'sales'],driver:[8,'driver']};
const ids=Object.fromEntries(Object.entries(P).map(([k,[n]])=>[k,id(n)])),who=Object.fromEntries(Object.entries(ids).map(([k,v])=>[v,k]));
const db=new PGlite(),rd=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id bigserial primary key,bucket_id text,name text);
CREATE FUNCTION storage.foldername(n text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array(n,'/') $$;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_salesmen(user_id uuid primary key,head_id uuid);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
CREATE TABLE lwb_customer_master(id int primary key,customer_name text,area text,city text,mobile text,is_active boolean,merged_into int);
CREATE TABLE lwb_party_salesman(customer_id int,salesman_id uuid);
CREATE TABLE lwb_party_shop_fills(id bigserial,customer_id int,filled_at timestamptz,filled_by uuid);
CREATE TABLE lwb_party_owner_fills(customer_id int,filled_at timestamptz,filled_by_name text);
CREATE TABLE lwb_party_mobile_fills(customer_id int,filled_at timestamptz,filled_by_name text);
CREATE FUNCTION lwb_party_shop_base() RETURNS TABLE(customer_id int,owner_id uuid,need_loc boolean,need_photo boolean) LANGUAGE sql AS $$ SELECT null::int,null::uuid,true,true WHERE false $$;
CREATE FUNCTION lwb_party_owner_base() RETURNS TABLE(customer_id int,contact_person text,pan text,gstin text) LANGUAGE sql AS $$ SELECT null::int,'','','' WHERE false $$;
CREATE FUNCTION lwb_party_mobile_base() RETURNS TABLE(customer_id int) LANGUAGE sql AS $$ SELECT id FROM public.lwb_customer_master $$;
CREATE FUNCTION lwb_party_dup_base() RETURNS TABLE(customer_id int,owner_id uuid,same_as text) LANGUAGE sql AS $$ SELECT null::int,null::uuid,'' WHERE false $$;
GRANT USAGE ON SCHEMA public, auth, storage TO authenticated;`);
for(const [k,[n,r]] of Object.entries(P))await db.query('insert into user_profiles values($1,$2,true,$3)',[id(n),r,k]);
await db.query('insert into lwb_salesmen values($1,$2),($3,$4)',[ids.s1,ids.head,ids.s2,ids.head2]);
await db.query("insert into lwb_customer_master select g,'PARTY '||g,'A','C',null,true,null from generate_series(1,3) g");
await db.query('insert into lwb_party_salesman values(1,$1),(2,$2)',[ids.s1,ids.s2]); // party 3 has no salesman
await db.exec(await rd('lwb_task_management_setup.sql'));
for(const f of ['lwb_task_center_setup.sql','lwb_task_tree_setup.sql','lwb_task_work_setup.sql'])await db.exec(await rd(f));
const sql=await rd('lwb_task_team_scope_setup.sql');await db.exec(sql);await db.exec(sql); // safe to run again
const as=async(k,q,a=[])=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[k]]);await db.exec('SET ROLE authenticated');try{return (await db.query(q,a)).rows}finally{await db.exec('RESET ROLE')}};
// One task from Admin for everyone.
await as('admin','select lwb_task_add($1)',[{title:'Work',assignees:Object.values(ids)}]);
const sees=async k=>(await as(k,'select distinct assigned_to a from lwb_tasks')).map(r=>who[r.a]).sort();
const center=async k=>(await as(k,'select lwb_task_center(7) c'))[0].c.people;
const names=async k=>(await center(k)).map(p=>who[p.id]).sort();
const work=async k=>(await as(k,"select lwb_task_work('PARTY_MOBILE') w"))[0].w.items.map(i=>i.id).sort();

test('rows, Task Center and party lists: own + team only; Admin all',async()=>{
  const all=Object.keys(P).sort();
  assert.deepEqual(await sees('admin'),all);assert.deepEqual(await names('admin'),all);assert.deepEqual(await work('admin'),[1,2,3]);
  assert.deepEqual(await sees('head'),['head','s1']);assert.deepEqual(await names('head'),['head','s1']);assert.deepEqual(await work('head'),[1,3]);
  assert.deepEqual(await sees('head2'),['head2','s2']);assert.deepEqual(await work('head2'),[2,3]);
  for(const k of ['godown','acc','s1','driver']){assert.deepEqual(await sees(k),[k]);assert.deepEqual(await names(k),[k])}
  assert.deepEqual(await work('s1'),[1]);assert.deepEqual(await work('acc'),[]);
});
test('notes of other people are closed too',async()=>{
  const t=(await db.query('select id from lwb_tasks where assigned_to=$1',[ids.godown])).rows[0].id;
  await as('godown',"select lwb_task_update($1,null,'my note')",[t]);
  assert.equal((await as('head','select * from lwb_task_updates where task_id=$1',[t])).length,0);
  assert.equal((await as('admin','select * from lwb_task_updates where task_id=$1',[t])).length,1);
  await assert.rejects(as('head',"select lwb_task_update($1,null,'x')",[t]),/Task not found/);
});
test("a task he gave stays visible; only that one, not the person's others",async()=>{
  await as('head','select lwb_task_add($1)',[{title:'Count stock',assignees:[ids.driver]}]);
  assert.deepEqual((await as('head','select title from lwb_tasks where assigned_to=$1',[ids.driver])).map(r=>r.title),['Count stock']);
  await as('godown','select lwb_task_add($1)',[{title:'Load',assignees:[ids.driver]}]);
  assert.equal((await center('godown')).find(p=>p.id===ids.driver).pending,1);
  assert.equal((await center('admin')).find(p=>p.id===ids.driver).pending,3);
});
test("Admin's Team tree wins over the Sales Head link, and goes down all levels",async()=>{
  await as('admin','select lwb_task_set_boss($1,$2)',[ids.s1,ids.head2]);
  assert.ok(!(await sees('head')).includes('s1'));assert.deepEqual(await names('head2'),['head2','s1','s2']);
  await as('admin','select lwb_task_set_boss($1,$2)',[ids.head2,ids.head]);
  assert.deepEqual(await names('head'),['head','head2','s1','s2']);
  await assert.rejects(as('admin','select lwb_task_set_boss($1,$2)',[ids.head,ids.s2]),/already in his team/);
});
test('a Sales Head who left has no team; his salesman still sees his own',async()=>{
  await db.query('update user_profiles set active=false where id=$1',[ids.head2]);
  assert.deepEqual(await sees('head2'),[]);assert.deepEqual(await sees('s2'),['s2']);
});
test('lwb_task_tree_head_sales_setup.sql: the head Sales Head sees the other two and all salesmen; they do not see him or each other',async()=>{
  await db.exec('delete from lwb_task_boss');
  await db.query("update user_profiles set active=true,full_name=case id when $1 then 'HARSH GOLAKIYA' when $2 then 'VISHAL PATEL' else full_name end",[ids.head,ids.head2]);
  const vin=id(9);who[vin]='vinas';ids.vinas=vin;await db.query("insert into user_profiles values($1,'manager',true,'VINAS ZALAVADIYA')",[vin]);
  await as('admin','select lwb_task_add($1)',[{title:'For Vinas',assignees:[vin]}]);
  const f=await rd('lwb_task_tree_head_sales_setup.sql');await db.exec(f);await db.exec(f);
  assert.deepEqual(await names('head'),['head','head2','s1','s2','vinas']);
  assert.deepEqual(await names('head2'),['head2','s2']);assert.deepEqual(await sees('vinas'),['vinas']);
  await as('admin','select lwb_task_set_boss($1,$2)',[vin,ids.head2]);await db.exec(f); // Admin's own choice stays
  assert.ok((await names('head2')).includes('vinas'));
});

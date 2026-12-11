import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// Part 2 (tree + request up). lwb_task_management_setup.sql + lwb_godown_manager_scope (visibility) + lwb_task_center_setup.sql on PGlite.
const ids={
  admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  godown:'00000000-0000-4000-8000-000000000003',acc:'00000000-0000-4000-8000-000000000004',
  sales:'00000000-0000-4000-8000-000000000005',sales2:'00000000-0000-4000-8000-000000000006',
  driver:'00000000-0000-4000-8000-000000000007'};
const roles={admin:'admin',head:'manager',godown:'warehouse',acc:'accounts',sales:'sales',sales2:'sales',driver:'driver'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id bigserial primary key,bucket_id text,name text);
CREATE FUNCTION storage.foldername(n text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array(n,'/') $$;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_salesmen(user_id uuid primary key,head_id uuid);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
GRANT USAGE ON SCHEMA public, auth, storage TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k].toUpperCase(),'Name '+k]);
await db.query('insert into lwb_salesmen values($1,$2)',[ids.sales,ids.head]);
const rd=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(await rd('lwb_task_management_setup.sql'));
const scope=(await rd('lwb_godown_manager_scope_setup.sql'));
await db.exec(scope.slice(0,scope.indexOf('-- 2, 3, 4'))+'COMMIT;');
const center=await rd('lwb_task_center_setup.sql');
await db.exec(center);
await db.exec(center); // safe to run again
const tree=await rd('lwb_task_tree_setup.sql');
await db.exec(tree);await db.exec(tree);
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const today=async()=>(await db.query("select to_char(public.lwb_task_today(),'YYYY-MM-DD') d")).rows[0].d;
const give=async(who,to,extra={})=>{await as(who);
  return (await call('select lwb_task_add($1) ids',[{title:'Collect payment',due_date:await today(),assignees:to.map(k=>ids[k]),...extra}]))[0].ids.map(Number)};
const task=async id=>(await db.query('select * from lwb_tasks where id=$1',[id])).rows[0];


test('request up: salesman gives Admin a REQUEST (Normal, no pass); down stays TASK', async()=>{
  await as('sales');
  const t=await call('select id::text,kind,is_me from lwb_task_targets()');
  const k=Object.fromEntries(t.map(r=>[r.id,r.kind]));
  assert.equal(k[ids.admin],'REQUEST');assert.equal(k[ids.head],'REQUEST');assert.equal(k[ids.sales2],'TASK');assert.equal(k[ids.sales],'TASK');
  const [id]=await give('sales',['admin'],{title:'Approve my party',priority:'URGENT'});
  const r=await task(id);
  assert.equal(r.kind,'REQUEST');assert.equal(r.priority,'NORMAL');assert.equal(r.allow_pass,false);
  const b=(await db.query('select title from erp_notifications where user_id=$1 order by id desc limit 1',[ids.admin])).rows[0];
  assert.match(b.title,/^⬆ Request from Name sales: Approve my party/);
  const [d]=await give('head',['sales'],{priority:'URGENT'});
  const x=await task(d);assert.equal(x.kind,'TASK');assert.equal(x.priority,'URGENT');
  // Admin can close the request; salesman (giver) still sees it
  await as('admin');assert.equal((await call("select lwb_task_update($1,'DONE','done') s",[id]))[0].s,'DONE');
  await as('sales');assert.equal((await call('select count(*)::int n from lwb_tasks where id=$1',[id]))[0].n,1);
});

test('tree: only Admin sets boss; no loops; boss can give tasks to his team and see them', async()=>{
  await as('godown');
  await assert.rejects(call('select lwb_task_set_boss($1,$2)',[ids.acc,ids.godown]),/Only Admin/);
  await as('admin');
  await assert.rejects(call('select lwb_task_set_boss($1,$2)',[ids.admin,ids.head]),/top of the tree/);
  await call('select lwb_task_set_boss($1,$2)',[ids.head,ids.godown]); // Sales Head under Godown Manager
  await call('select lwb_task_set_boss($1,$2)',[ids.sales2,ids.head]);
  await assert.rejects(call('select lwb_task_set_boss($1,$2)',[ids.godown,ids.sales2]),/already in his team/);
  await as('godown');
  const t=await call('select id::text,kind,in_team from lwb_task_targets()');
  const h=t.find(r=>r.id===ids.head);assert.equal(h.kind,'TASK');assert.equal(h.in_team,true);
  assert.equal(t.find(r=>r.id===ids.admin).kind,'REQUEST');
  const [id]=await give('admin',['sales2'],{title:'Admin to sales2'});
  await as('godown');
  assert.equal((await call('select count(*)::int n from lwb_tasks where id=$1',[id]))[0].n,1); // sees team task
  const c=(await call('select lwb_task_center(7) c'))[0].c;
  const by=Object.fromEntries(c.people.map(p=>[p.id,p]));
  assert.ok(by[ids.head]&&by[ids.sales2],'team in scope');
  assert.equal(by[ids.head].up_id,ids.godown);assert.equal(by[ids.head].up_manual,true);assert.equal(c.can_edit,false);
  await as('admin');
  const a=(await call('select lwb_task_center(7) c'))[0].c;
  assert.equal(a.can_edit,true);
  assert.equal(a.people.find(p=>p.id===ids.sales).up_id,ids.head); // auto: salesman -> Sales Head
  await call('select lwb_task_set_boss($1,null)',[ids.head]); // back to automatic
  await as('godown');
  assert.equal((await call('select lwb_task_targets() t')).map(r=>r.t).length>0,true);
  const k=(await call('select lwb_task_kind_for($1) k',[ids.head]))[0].k;assert.equal(k,'REQUEST');
  await as('admin');await call('select lwb_task_set_boss($1,null)',[ids.sales2]);
});

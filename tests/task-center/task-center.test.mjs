import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_task_management_setup.sql + lwb_godown_manager_scope (visibility) + lwb_task_center_setup.sql on PGlite.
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
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const today=async()=>(await db.query("select to_char(public.lwb_task_today(),'YYYY-MM-DD') d")).rows[0].d;
const give=async(who,to,extra={})=>{await as(who);
  return (await call('select lwb_task_add($1) ids',[{title:'Collect payment',due_date:await today(),assignees:to.map(k=>ids[k]),...extra}]))[0].ids.map(Number)};
const task=async id=>(await db.query('select * from lwb_tasks where id=$1',[id])).rows[0];

test('new fields are saved: steps, repeat, proof, link', async()=>{
  const [id]=await give('head',['sales'],{checklist:['Call party','  ','Visit + cheque'],repeat:'weekly',proof:'photo',allow_pass:false,link:{type:'PARTY',id:'p1',label:'Om Sai Traders'}});
  const t=await task(id);
  assert.deepEqual(t.checklist,[{t:'Call party',d:false},{t:'Visit + cheque',d:false}]);
  assert.equal(t.repeat_every,'WEEKLY');assert.equal(t.proof,'PHOTO');assert.equal(t.allow_pass,false);
  assert.equal(t.link_label,'Om Sai Traders');
  await as('head');
  await assert.rejects(call('select lwb_task_add($1)',[{title:'x',repeat:'HOURLY',assignees:[ids.sales]}]),/Invalid repeat/);
});

test('tick steps: first tick = Started; others cannot tick', async()=>{
  const [id]=await give('head',['sales'],{checklist:['A','B']});
  await as('sales2');
  await assert.rejects(call('select lwb_task_check($1,0,true)',[id]),/not found|Only the person/);
  await as('sales');
  const l=(await call('select lwb_task_check($1,1,true) l',[id]))[0].l;
  assert.equal(l[1].d,true);assert.equal(l[1].by,'Name sales');assert.equal(l[0].d,false);
  assert.equal((await task(id)).status,'IN_PROGRESS');
  await call('select lwb_task_check($1,1,false)',[id]);
  assert.equal((await task(id)).checklist[1].d,false);
  await assert.rejects(call('select lwb_task_check($1,5,true)',[id]),/Step not found/);
});

test('proof: note or photo needed when the person closes; giver can still close', async()=>{
  const [n]=await give('head',['sales'],{proof:'NOTE'});
  await as('sales');
  await assert.rejects(call("select lwb_task_update($1,'DONE',null)",[n]),/note needed/);
  assert.equal((await call("select lwb_task_update($1,'DONE','Got cheque 12345') s",[n]))[0].s,'DONE');
  const [p]=await give('head',['sales'],{proof:'PHOTO'});
  await as('sales');
  await assert.rejects(call("select lwb_task_update($1,'DONE','done')",[p]),/photo needed/);
  await assert.rejects(call('select lwb_task_proof($1,$2)',[p,ids.head+'/x.jpg']),/Photo not found/);
  await call('select lwb_task_proof($1,$2)',[p,ids.sales+'/t'+p+'.jpg']);
  assert.equal((await call("select lwb_task_update($1,'DONE',null) s",[p]))[0].s,'DONE');
  const [g]=await give('head',['sales'],{proof:'PHOTO'});
  await as('head');
  assert.equal((await call("select lwb_task_update($1,'DONE',null) s",[g]))[0].s,'DONE');
});

test('pass down: Sales Head passes to salesman + driver; main task closes when both are done', async()=>{
  const [id]=await give('admin',['head'],{title:'Clean godown',checklist:['Front','Back']});
  await as('sales');
  await assert.rejects(call('select lwb_task_pass($1,$2)',[id,[ids.driver]]),/not found|Only the person/);
  await as('head');
  const kids=(await call('select lwb_task_pass($1,$2,$3) k',[id,[ids.sales,ids.driver],'You two']))[0].k.map(Number);
  assert.equal(kids.length,2);
  const k=await task(kids[0]);
  assert.equal(Number(k.parent_id),id);assert.equal(k.assigned_by_name,'Name head');
  assert.match(k.details,/Name head: You two/);
  assert.deepEqual(k.checklist.map(s=>s.d),[false,false]);
  assert.equal((await task(id)).status,'IN_PROGRESS');
  await assert.rejects(call('select lwb_task_pass($1,$2)',[id,[ids.sales]]),/already has this task/);
  await assert.rejects(call('select lwb_task_pass($1,$2)',[id,[ids.admin]]),/level or below/);
  await as('sales');await call("select lwb_task_update($1,'DONE',null)",[kids[0]]);
  assert.equal((await task(id)).status,'IN_PROGRESS');
  await as('driver');await call("select lwb_task_update($1,'DONE',null)",[kids[1]]);
  const m=await task(id);
  assert.equal(m.status,'DONE');assert.equal(m.closed_by_name,'Team');
  const b=(await db.query("select notification_type t from erp_notifications where user_id=$1 and message like $2",[ids.admin,'TSK-'+id+' %'])).rows;
  assert.ok(b.some(x=>x.t==='TASK_DONE'));
});

test('main task done or cancelled -> pending passed-down copies close too', async()=>{
  const [id]=await give('admin',['head']);
  await as('head');
  const [c]=(await call('select lwb_task_pass($1,$2) k',[id,[ids.sales]]))[0].k.map(Number);
  await as('admin');await call("select lwb_task_update($1,'CANCELLED',null)",[id]);
  assert.equal((await task(c)).status,'CANCELLED');
  const [id2]=await give('admin',['head'],{allow_pass:false});
  await as('head');
  await assert.rejects(call('select lwb_task_pass($1,$2)',[id2,[ids.sales]]),/did not allow/);
});

test('repeat: daily task done -> next one for tomorrow, steps reset; only one open copy', async()=>{
  const [id]=await give('head',['godown'],{title:'Sweep loading bay',repeat:'DAILY',checklist:['Sweep']});
  await as('godown');
  await call('select lwb_task_check($1,0,true)',[id]);
  await call("select lwb_task_update($1,'DONE',null)",[id]);
  const n=(await db.query("select * from lwb_tasks where title='Sweep loading bay' and status='OPEN'")).rows;
  assert.equal(n.length,1);
  assert.equal(n[0].repeat_every,'DAILY');assert.equal(n[0].checklist[0].d,false);
  const d=(await db.query("select ($1::date - public.lwb_task_today()) n",[n[0].due_date])).rows[0].n;
  assert.equal(d,1);
});

test('task center: Admin sees everyone with tree and counts; salesman only himself', async()=>{
  await as('admin');
  const r=(await call('select lwb_task_center(7) r'))[0].r;
  const p=Object.fromEntries(r.people.map(x=>[x.id,x]));
  assert.equal(r.people.length,7);
  assert.equal(p[ids.sales].up_id,ids.head);           // salesman under his Sales Head
  assert.equal(p[ids.driver].up_id,ids.head);          // driver: Sales Head gave him tasks
  assert.equal(p[ids.admin].up_id,null);
  assert.equal(p[ids.acc].up_id,ids.admin);
  assert.ok(p[ids.sales].done_period>=3);
  assert.ok(p[ids.sales].pending>=1);
  assert.ok(p[ids.sales].done_pct>0&&p[ids.sales].done_pct<100);
  await as('sales');
  const s=(await call('select lwb_task_center(7) r'))[0].r;
  assert.deepEqual(s.people.map(x=>x.id),[ids.sales]);
  await as('godown');
  const g=(await call('select lwb_task_center(7) r'))[0].r;
  assert.deepEqual(g.people.map(x=>x.id),[ids.godown]);
  await give('godown',['driver']);
  await as('godown');
  assert.equal((await call('select lwb_task_center(7) r'))[0].r.people.length,2);
});

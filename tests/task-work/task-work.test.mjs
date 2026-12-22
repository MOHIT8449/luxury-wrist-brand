import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_task_work_setup.sql on an empty PGlite database. The *_base() functions are small stand-ins with the live column names:
// this test is about whose numbers and which list a person gets, not about the rules of each party task (they have their own tests).
const U=n=>'00000000-0000-4000-8000-00000000000'+n, C=n=>'20000000-0000-4000-8000-00000000000'+n;
const ids={admin:U(1),head:U(2),drv:U(3),ravi:U(5),amit:U(6),old:U(7)};
const roles={admin:'admin',head:'manager',drv:'driver',ravi:'sales',amit:'sales',old:'sales'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE TABLE public.lwb_customer_master(id uuid primary key,customer_name text,city text,area text,mobile text,contact_person text,pan text,gstin text,is_active boolean default true,merged_into uuid,geo boolean default false,photo boolean default false);
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);
CREATE TABLE public.lwb_salesmen(user_id uuid primary key,head_id uuid);
CREATE TABLE public.lwb_party_shop_fills(id bigserial primary key,customer_id uuid,filled_by uuid,filled_at timestamptz default now());
CREATE TABLE public.lwb_party_owner_fills(id bigserial primary key,customer_id uuid,filled_by_name text,filled_at timestamptz default now());
CREATE TABLE public.lwb_party_mobile_fills(id bigserial primary key,customer_id uuid,filled_by_name text,filled_at timestamptz default now());
CREATE FUNCTION public.lwb_task_my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT lower(role) FROM public.user_profiles WHERE id=auth.uid() AND active $$;
CREATE FUNCTION public.lwb_task_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION public.own(c uuid) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT p.id FROM public.lwb_party_salesman a JOIN public.user_profiles p ON p.id=a.salesman_id AND p.active WHERE a.customer_id=c $$;
CREATE FUNCTION public.lwb_party_shop_base() RETURNS TABLE(customer_id uuid,need_loc boolean,need_photo boolean,owner_id uuid) LANGUAGE sql STABLE AS $$
  SELECT id,NOT geo,NOT photo,coalesce(public.own(id),'${U(2)}'::uuid) FROM public.lwb_customer_master WHERE is_active AND merged_into IS NULL $$;
CREATE FUNCTION public.lwb_party_owner_base() RETURNS TABLE(customer_id uuid,contact_person text,pan text,gstin text,owner_id uuid) LANGUAGE sql STABLE AS $$
  SELECT id,contact_person,pan,gstin,public.own(id) FROM public.lwb_customer_master m WHERE is_active AND merged_into IS NULL AND NOT EXISTS(SELECT 1 FROM public.lwb_party_owner_fills f WHERE f.customer_id=m.id) $$;
CREATE FUNCTION public.lwb_party_mobile_base() RETURNS TABLE(customer_id uuid,owner_id uuid) LANGUAGE sql STABLE AS $$
  SELECT id,public.own(id) FROM public.lwb_customer_master WHERE is_active AND merged_into IS NULL AND mobile IS NULL $$;
CREATE FUNCTION public.lwb_party_dup_base() RETURNS TABLE(customer_id uuid,owner_id uuid,same_as text) LANGUAGE sql STABLE AS $$
  SELECT m.id,public.own(m.id),(SELECT string_agg(o.customer_name,', ') FROM public.lwb_customer_master o WHERE o.mobile=m.mobile AND o.id<>m.id)
  FROM public.lwb_customer_master m WHERE is_active AND merged_into IS NULL AND EXISTS(SELECT 1 FROM public.lwb_customer_master o WHERE o.mobile=m.mobile AND o.id<>m.id) $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,$3,$4)',[id,k,roles[k],k!=='old']);
await db.query('insert into lwb_salesmen values($1,$2),($3,$2)',[ids.ravi,ids.head,ids.amit]);
// A1 A2 Ravi · B1 Amit · O1 no salesman · G1 inactive salesman · X1 inactive party
for(const [n,name,own,o={}] of [[1,'A1','ravi',{geo:1,photo:1,mobile:'9000000001'}],[2,'A2','ravi',{geo:1,mobile:'9000000002',cp:'OM',pan:'P'}],[3,'B1','amit',{mobile:'9000000002',cp:'JAY'}],[4,'O1'],[5,'G1','old',{mobile:'9000000005'}],[6,'X1','ravi',{off:1}]]){
  await db.query('insert into lwb_customer_master(id,customer_name,city,area,mobile,contact_person,pan,is_active,geo,photo) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[C(n),name,'SURAT',n===3?'':'ADAJAN',o.mobile||null,o.cp||null,o.pan||null,!o.off,!!o.geo,!!o.photo]);
  if(own)await db.query('insert into lwb_party_salesman values($1,$2)',[C(n),ids[own]]);
}
await db.query('insert into lwb_party_shop_fills(customer_id,filled_by) values($1,$2)',[C(1),ids.ravi]);
await db.query("insert into lwb_party_owner_fills(customer_id,filled_by_name,filled_at) values($1,'head',now()-interval '3 days')",[C(1)]);
const setup=await readFile(new URL('../../lwb_task_work_setup.sql',import.meta.url),'utf8');
await db.exec(setup); await db.exec(setup);   // safe to run again
const work=async(who,kind=null,role='authenticated')=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||'']);await db.exec('SET ROLE '+role);try{return (await db.query('select lwb_task_work($1) r',[kind])).rows[0].r}finally{await db.exec('RESET ROLE')}};
const nums=(w,k)=>w.people.filter(p=>p.kind===k).map(p=>[p.name,p.total,p.pending,p.today,p.head_name]).sort((a,b)=>String(a[0]).localeCompare(b[0]));
const names=(w,done)=>w.items.filter(i=>i.done===done).map(i=>i.name).sort();

test('Admin and Sales Head: every person with total, pending, today and Sales Head',async()=>{
  for(const who of ['admin','head']){
    const w=await work(who);
    assert.deepEqual(nums(w,'PARTY_SHOP'),[['amit',1,1,0,'head'],['head',2,2,0,'head'],['ravi',2,1,1,'head']]);
    assert.deepEqual(nums(w,'PARTY_OWNER_PAN'),[['amit',1,1,0,'head'],[null,2,2,0,null],['ravi',2,1,0,'head']]);
    assert.deepEqual(nums(w,'PARTY_MOBILE'),[['amit',1,0,0,'head'],[null,2,1,0,null],['ravi',2,0,0,'head']]);
    assert.deepEqual(nums(w,'PARTY_DUP'),[['amit',null,1,0,'head'],['ravi',null,1,0,'head']]);
    assert.deepEqual(w.items,[]);
  }
});
test('One kind: the party list says what is missing, and who did it',async()=>{
  const w=await work('admin','PARTY_SHOP');
  assert.ok(w.people.every(p=>p.kind==='PARTY_SHOP'));
  assert.deepEqual(names(w,true),['A1']); assert.deepEqual(names(w,false),['A2','B1','G1','O1']);
  const by=n=>w.items.find(i=>i.name===n);
  assert.equal(by('A1').by,'ravi'); assert.ok(by('A1').at); assert.equal(by('A1').miss,null);
  assert.deepEqual(by('A2').miss,['No photo']); assert.deepEqual(by('O1').miss,['No location','No photo']);
  assert.equal(by('B1').area,'SURAT');   // no area: the city
  const o=await work('admin','PARTY_OWNER_PAN'),m=n=>o.items.find(i=>i.name===n).miss;
  assert.deepEqual(m('A2'),['Owner name to check']); assert.deepEqual(m('B1'),['No GST / PAN']); assert.deepEqual(m('O1'),['No owner name','No GST / PAN']);
  assert.deepEqual((await work('admin','PARTY_DUP')).items.map(i=>[i.name,i.miss[0]]),[['A2','Same number as B1'],['B1','Same number as A2']]);
});
test('The numbers and the list always agree',async()=>{
  for(const k of ['PARTY_SHOP','PARTY_OWNER_PAN','PARTY_MOBILE','PARTY_DUP'])for(const who of ['admin','ravi']){
    const w=await work(who,k);assert.equal(w.people.reduce((s,p)=>s+p.pending,0),w.items.filter(i=>!i.done).length,k+' '+who);
  }
});
test('Salesman: only his own parties. Driver, inactive user, guest: nothing',async()=>{
  const w=await work('ravi','PARTY_SHOP');
  assert.deepEqual(w.items.map(i=>i.name).sort(),['A1','A2']); assert.deepEqual(nums(w,'PARTY_SHOP'),[['ravi',2,1,1,'head']]);
  assert.ok((await work('ravi')).people.every(p=>p.id===ids.ravi));
  for(const who of ['drv','old',''])assert.deepEqual(await work(who,'PARTY_SHOP'),{people:[],items:[]});
  await assert.rejects(work('admin',null,'anon'),/permission denied/);
  assert.deepEqual(await work('admin','NOPE'),{people:[],items:[]});
});

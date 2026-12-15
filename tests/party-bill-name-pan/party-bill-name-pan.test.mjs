import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_party_bill_name_pan_setup.sql: PAN of every other bill name of a group party.
// The group link functions are small stand-ins with the same rules as the live ones.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  s1:'00000000-0000-4000-8000-000000000005',s2:'00000000-0000-4000-8000-000000000006'};
const roles={admin:'ADMIN',head:'MANAGER',s1:'SALES',s2:'SALES'};
const db=new PGlite();
const file=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
CREATE TABLE public.lwb_customer_master(id uuid default gen_random_uuid() primary key,customer_code text,customer_name text,city text,contact_person text,pan text,gstin text,mobile text,is_active boolean default true,merged_into uuid);
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key references lwb_customer_master(id),salesman_id uuid not null);
CREATE TABLE public.lwb_tally_party_map(tally_key text primary key,tally_name text not null,customer_name text,updated_at timestamptz default now(),updated_by uuid);
CREATE FUNCTION public.lwb_party_key(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT btrim(regexp_replace(upper(coalesce(p,'')), '[^A-Z0-9]+', ' ', 'g')) $$;
CREATE FUNCTION public.lwb_party_parent(p_name text) RETURNS text LANGUAGE plpgsql STABLE AS $f$
DECLARE v text := btrim(coalesce(p_name,'')); p text; i int := 0;
BEGIN LOOP p := NULL;
  SELECT btrim(m.customer_name) INTO p FROM public.lwb_tally_party_map m WHERE m.tally_key = public.lwb_party_key(v) AND nullif(btrim(m.customer_name),'') IS NOT NULL;
  EXIT WHEN p IS NULL OR public.lwb_party_key(p) = public.lwb_party_key(v) OR i >= 3; v := p; i := i + 1; END LOOP; RETURN v; END $f$;
CREATE FUNCTION public.lwb_tally_check_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND lower(p.role) IN ('accounts','admin')) $$;
CREATE FUNCTION public.lwb_party_group_set(p_member text, p_parent text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN IF NOT public.lwb_tally_check_user() THEN RAISE EXCEPTION 'Active Admin / Accounts role required.'; END IF;
  INSERT INTO public.lwb_tally_party_map(tally_key,tally_name,customer_name) VALUES (public.lwb_party_key(p_member),btrim(p_member),p_parent)
  ON CONFLICT (tally_key) DO UPDATE SET customer_name=excluded.customer_name; RETURN 'SET'; END $f$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k],k]);
await db.exec(await file('lwb_task_management_setup.sql'));
const P={};
for(const [n,name,pan,own] of [['J','SHREE JAGDISH TRADERS','DHEPA9038J','s1'],['V','VARIETY STORES',null,'s2'],['A','ALIAS PARTY','QQQQQ1111Q',null]]){
  P[n]=(await db.query('insert into lwb_customer_master(customer_code,customer_name,pan) values($1,$2,$3) returning id',[n,name,pan])).rows[0].id;
  if(own)await db.query('insert into lwb_party_salesman values($1,$2)',[P[n],ids[own]]);
}
for(const [t,c] of [['ROHIT TRADERS','SHREE JAGDISH TRADERS'],['ARATI TRADERS','Shree Jagdish Traders'],['ALIAS PARTY','VARIETY STORES'],['SKIP NAME',null]])
  await db.query('insert into lwb_tally_party_map(tally_key,tally_name,customer_name) values(lwb_party_key($1),$1,$2)',[t,c]);
await db.exec(await file('lwb_party_gst_pan_type_setup.sql'));
const setup=await file('lwb_party_bill_name_pan_setup.sql');
await db.exec(setup);await db.exec(setup);
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,a=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,a)).rows}finally{await db.exec('RESET ROLE')}}

test('list: names under main party (not Party Master parties, not skipped); salesman only own', async()=>{
  await as('head');
  const r=await call('select customer_id,bill_name,pan from lwb_party_bill_names()');
  assert.deepEqual(r.map(x=>[x.customer_id===P.J,x.bill_name,x.pan]),[[true,'ARATI TRADERS',null],[true,'ROHIT TRADERS',null]]);
  await as('s2');
  assert.equal((await call('select count(*)::int n from lwb_party_bill_names()'))[0].n,0);
  await as('s1');
  assert.equal((await call('select count(*)::int n from lwb_party_bill_names()'))[0].n,2);
});

test('save PAN: must + format; salesman own main only; same PAN in the group ok, other group refused', async()=>{
  await as('s1');
  await assert.rejects(call('select lwb_party_bill_name_set($1,$2,$3)',[P.J,'ROHIT TRADERS','']),/PAN is a must/);
  await assert.rejects(call('select lwb_party_bill_name_set($1,$2,$3)',[P.J,'ROHIT TRADERS','ABC1234']),/PAN is a must/);
  const r=(await call('select lwb_party_bill_name_set($1,$2,$3) r',[P.J,'rohit  traders','abcde 1234 f']))[0].r;
  assert.equal(r.pan,'ABCDE1234F');assert.equal(r.bill_name,'ROHIT TRADERS');
  await call('select lwb_party_bill_name_set($1,$2,$3)',[P.J,'ARATI TRADERS','DHEPA9038J']); // main's own PAN: same group
  await assert.rejects(call('select lwb_party_bill_name_set($1,$2,$3)',[P.J,'ARATI TRADERS','QQQQQ1111Q']),/already saved on ALIAS PARTY/);
  await as('s2');
  await assert.rejects(call('select lwb_party_bill_name_set($1,$2,$3)',[P.J,'ROHIT TRADERS','ABCDE1234F']),/not found in your list/);
  await as('head');
  await assert.rejects(call('select lwb_party_bill_name_set($1,$2,$3)',[P.V,'ROHIT TRADERS','ZZZZZ1111Z']),/already a bill name of SHREE JAGDISH TRADERS/);
});

test('new name: Admin only, linked under the main party; Party Master party / main itself refused', async()=>{
  await as('head');
  await assert.rejects(call('select lwb_party_bill_name_set($1,$2,$3)',[P.J,'PRIYA TRADERS','PRIYA1234P']),/Only Admin can add/);
  await assert.rejects(call('select lwb_party_bill_name_set($1,$2,$3)',[P.J,'ALIAS PARTY','PRIYA1234P']),/is a party in Party Master/);
  await assert.rejects(call('select lwb_party_bill_name_set($1,$2,$3)',[P.J,'Shree Jagdish Traders','PRIYA1234P']),/main party itself/);
  await as('admin');
  await call('select lwb_party_bill_name_set($1,$2,$3)',[P.J,' Priya  Traders ','priya1234p']);
  const m=(await db.query("select customer_name,pan from lwb_tally_party_map where tally_key='PRIYA TRADERS'")).rows[0];
  assert.deepEqual([m.customer_name,m.pan],['SHREE JAGDISH TRADERS','PRIYA1234P']);
  await as('head');
  assert.deepEqual((await call('select bill_name,pan from lwb_party_bill_names()')).map(x=>x.bill_name+' '+x.pan),
    ['ARATI TRADERS DHEPA9038J','PRIYA TRADERS PRIYA1234P','ROHIT TRADERS ABCDE1234F']);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_party_gst_pan_type_setup.sql: GST / PAN-only split of parties (after the owner name task SQL).
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  s1:'00000000-0000-4000-8000-000000000005',s2:'00000000-0000-4000-8000-000000000006',acc:'00000000-0000-4000-8000-000000000004'};
const roles={admin:'ADMIN',head:'MANAGER',s1:'SALES',s2:'SALES',acc:'ACCOUNTS'};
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
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k],k]);
await db.exec(await file('lwb_task_management_setup.sql'));
const P={};
for(const [n,pan,gst,own] of [['G1','','24AAACB1234F1Z5','s1'],['P1','ABCDE1234F',null,'s1'],['N1',null,null,'s2'],['N2','',' ',null],['BAD','ABC12','24XX',null]]){
  P[n]=(await db.query('insert into lwb_customer_master(customer_code,customer_name,pan,gstin) values($1,$2,$3,$4) returning id',[n,'Shop '+n,pan,gst])).rows[0].id;
  if(own)await db.query('insert into lwb_party_salesman values($1,$2)',[P[n],ids[own]]);
}
await db.exec(await file('lwb_party_owner_pan_task_setup.sql'));
const setup=await file('lwb_party_gst_pan_type_setup.sql');
await db.exec(setup);
await db.exec(setup); // safe to run again
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,a=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,a)).rows}finally{await db.exec('RESET ROLE')}}
const row=async n=>(await db.query('select tax_reg,gstin,pan,contact_person from lwb_customer_master where id=$1',[P[n]])).rows[0];

test('existing parties sorted once: valid GSTIN -> GST (PAN from GSTIN), valid PAN -> PAN, rest not given', async()=>{
  assert.deepEqual(await row('G1'),{tax_reg:'GST',gstin:'24AAACB1234F1Z5',pan:'AAACB1234F',contact_person:null});
  assert.equal((await row('P1')).tax_reg,'PAN');
  for(const n of ['N1','N2','BAD'])assert.equal((await row(n)).tax_reg,null);
});

test('list: Head sees all, salesman own, Accounts refused', async()=>{
  await as('head');
  assert.deepEqual((await call('select customer_code from lwb_party_tax_list()')).map(x=>x.customer_code).sort(),['BAD','G1','N1','N2','P1']);
  await as('s1');
  const r=await call('select customer_code,tax_reg,owner_pending from lwb_party_tax_list()');
  assert.deepEqual(r.map(x=>[x.customer_code,x.tax_reg,x.owner_pending]),[['G1','GST',true],['P1','PAN',true]]);
  await as('acc');
  await assert.rejects(call('select * from lwb_party_tax_list()'),/Only Admin/);
});

test('save: format checks, own party only, GST fills PAN, PAN clears GSTIN, same number refused', async()=>{
  await as('s2');
  await assert.rejects(call('select lwb_party_tax_set($1,$2,$3)',[P.N1,'GST','24AAACB1234F1Z']),/GSTIN must be 15/);
  await assert.rejects(call('select lwb_party_tax_set($1,$2,$3)',[P.N1,'PAN','ABCD1234F']),/PAN must be/);
  await assert.rejects(call('select lwb_party_tax_set($1,$2,$3)',[P.N1,'X','ABCDE1234F']),/Choose GST or PAN/);
  await assert.rejects(call('select lwb_party_tax_set($1,$2,$3)',[P.G1,'PAN','ABCDE1234F']),/not found in your list/);
  await assert.rejects(call('select lwb_party_tax_set($1,$2,$3)',[P.N1,'GST','24AAACB1234F1Z5']),/already saved on another party/);
  const r=(await call('select lwb_party_tax_set($1,$2,$3) r',[P.N1,'gst',' 24pqrst 6789k1z2 ']))[0].r;
  assert.deepEqual([r.tax_reg,r.gstin,r.pan],['GST','24PQRST6789K1Z2','PQRST6789K']);
  assert.equal((await row('N1')).pan,'PQRST6789K');
  await as('head');
  await call('select lwb_party_tax_set($1,$2,$3)',[P.N1,'PAN','PQRST6789K']);
  assert.deepEqual(await row('N1'),{tax_reg:'PAN',gstin:null,pan:'PQRST6789K',contact_person:null});
});

test('with owner name: saves name and the owner task entry once', async()=>{
  await as('admin');
  await call('select lwb_party_tax_set($1,$2,$3,$4)',[P.N2,'PAN','LMNOP1111Q','  ramesh  bhai ']);
  assert.equal((await row('N2')).contact_person,'RAMESH BHAI');
  assert.equal((await db.query('select count(*)::int n from lwb_party_owner_fills where customer_id=$1',[P.N2])).rows[0].n,1);
  assert.equal((await call('select owner_pending from lwb_party_tax_list() where customer_id=$1',[P.N2]))[0].owner_pending,false);
  await assert.rejects(call('select lwb_party_tax_set($1,$2,$3,$4)',[P.BAD,'PAN','LMNOQ1111Q','x']),/owner name/);
});

test('Party Master edits keep the type right (trigger)', async()=>{
  await db.query("update lwb_customer_master set gstin='24LMNOP1111Q1Z9' where id=$1",[P.N2]);
  assert.equal((await row('N2')).tax_reg,'GST');
  await db.query("update lwb_customer_master set gstin=null where id=$1",[P.N2]);
  assert.equal((await row('N2')).tax_reg,'PAN');
  await db.query("update lwb_customer_master set pan=null where id=$1",[P.N2]);
  assert.equal((await row('N2')).tax_reg,null);
  await db.query("update lwb_customer_master set pan='ZZZZZ9999Z' where id=$1",[P.BAD]);
  assert.equal((await row('BAD')).tax_reg,'PAN');
});

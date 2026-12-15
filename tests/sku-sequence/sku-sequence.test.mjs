import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_sku_sequence_setup.sql on PGlite with stand-in tables (no live data).
const ADMIN='00000000-0000-4000-8000-000000000001',SALES='00000000-0000-4000-8000-000000000002';
const S1='b0000000-0000-4000-8000-000000000001',S2='b0000000-0000-4000-8000-000000000002';
const sql=await readFile(new URL('../../lwb_sku_sequence_setup.sql',import.meta.url),'utf8');

async function setup(){
  const db=new PGlite();
  await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE TABLE public.sku_master(id uuid primary key,sku_name text,company_id uuid);
CREATE FUNCTION public.lwb_company_user_role() RETURNS text LANGUAGE sql AS $$ SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active $$;
CREATE FUNCTION public.lwb_company_ok(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE SEQUENCE public.lwb_task_batch_seq;
CREATE TABLE public.lwb_tasks(id bigserial primary key,batch_id bigint,title text,details text,due_date date,priority text CHECK (priority IN ('NORMAL','URGENT')),
  assigned_to uuid,assigned_to_name text,assigned_to_role text,assigned_by uuid,assigned_by_name text,assigned_by_role text,auto_key text);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text);
INSERT INTO user_profiles VALUES ('${ADMIN}','Mohit Vaghela','admin',true),('${SALES}','Mayur','salesman',true);
INSERT INTO sku_master VALUES ('${S1}','300ML THUMS UP',null),('${S2}','300ML SPRITE',null);
GRANT USAGE ON SCHEMA public, auth TO authenticated;`);
  await db.exec(sql);await db.exec(sql); // safe to run again
  return db;
}
const as=(db,who)=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[who]);

test('one task + one bell for Admin, even when run twice',async()=>{
  const db=await setup();
  const t=(await db.query('select assigned_to,priority,auto_key,details from lwb_tasks')).rows;
  assert.equal(t.length,1);assert.equal(t[0].assigned_to,ADMIN);assert.equal(t[0].auto_key,'SKU_SEQUENCE_SETUP');
  assert.match(t[0].details,/luxurywristbrand\.com\/sku-master\.html/);assert.doesNotMatch(t[0].details,/pages\.dev/);
  assert.equal((await db.query('select count(*)::int n from erp_notifications')).rows[0].n,1);
});

test('Admin saves sequence; blank clears; bad number refused; salesman refused',async()=>{
  const db=await setup();
  await as(db,ADMIN);
  const r=await db.query('select lwb_set_sku_seq($1::jsonb) n',[JSON.stringify([{id:S1,seq:1},{id:S2,seq:'2'}])]);
  assert.equal(r.rows[0].n,2);
  assert.deepEqual((await db.query('select sku_name,seq_no from sku_master order by seq_no')).rows.map(x=>[x.sku_name,x.seq_no]),[['300ML THUMS UP',1],['300ML SPRITE',2]]);
  assert.equal((await db.query('select lwb_set_sku_seq($1::jsonb) n',[JSON.stringify([{id:S1,seq:1},{id:S2,seq:null}])])).rows[0].n,1);
  assert.equal((await db.query('select seq_no from sku_master where id=$1',[S2])).rows[0].seq_no,null);
  await assert.rejects(db.query('select lwb_set_sku_seq($1::jsonb)',[JSON.stringify([{id:S1,seq:0}])]),/1 to 9999/);
  await assert.rejects(db.query('select lwb_set_sku_seq($1::jsonb)',[JSON.stringify([{id:S1,seq:'1.5'}])]),/1 to 9999/);
  await as(db,SALES);
  await assert.rejects(db.query('select lwb_set_sku_seq($1::jsonb)',[JSON.stringify([{id:S1,seq:3}])]),/Admin or Sales Head/);
});

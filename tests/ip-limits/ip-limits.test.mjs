import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

// lwb_security_ip_limits.sql (security checklist, 19 Dec 2026) on top of lwb_user_login_setup.sql,
// with a tiny copy of auth.users and the pg_cron job table (no live database).
const ADMIN='00000000-0000-4000-8000-000000000001';
const db=new PGlite({extensions:{pgcrypto}});
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE SCHEMA cron;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE auth.users(instance_id uuid,id uuid primary key,aud text,role text,email text,encrypted_password text,email_confirmed_at timestamptz,
  raw_app_meta_data jsonb,raw_user_meta_data jsonb,created_at timestamptz,updated_at timestamptz,last_sign_in_at timestamptz,
  confirmation_token text,recovery_token text,email_change_token_new text,email_change text);
CREATE UNIQUE INDEX ON auth.users(email);
CREATE TABLE auth.identities(id uuid primary key,provider_id text,user_id uuid,identity_data jsonb,provider text,last_sign_in_at timestamptz,created_at timestamptz,updated_at timestamptz);
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean,mobile text);
INSERT INTO auth.users(id,email) VALUES ('${ADMIN}','owner@example.com');
INSERT INTO public.user_profiles VALUES ('${ADMIN}','Owner','admin',true,null);
CREATE TABLE cron.job(jobid serial primary key,jobname text,command text);
CREATE FUNCTION cron.alter_job(job_id bigint, schedule text DEFAULT NULL, command text DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ UPDATE cron.job SET command = coalesce(alter_job.command, cron.job.command) WHERE jobid = job_id $$;
INSERT INTO cron.job(jobname,command) VALUES
 ('lwb-pg-punch','select net.http_post(url:=''https://x.supabase.co/functions/v1/lwb-pagarguru-sync'', headers:=jsonb_build_object(''Content-Type'',''application/json'',''Authorization'',''Bearer abc''), body:=jsonb_build_object(''action'',''punch''))'),
 ('other','select 1');
`);
await db.exec(await readFile(new URL('../../lwb_user_login_setup.sql',import.meta.url),'utf8'));
await db.exec(`SELECT set_config('request.jwt.claim.sub','${ADMIN}',false)`);
await db.query("select public.lwb_admin_create_user('Harsh','9081470585','harsh@example.com','secret1','sales')");
const sql=await readFile(new URL('../../lwb_security_ip_limits.sql',import.meta.url),'utf8');
await db.exec(sql);
await db.exec(sql); // safe to run again

const one=async(q,p=[])=>(await db.query(q,p)).rows[0];
const fromIp=async ip=>db.exec(`SELECT set_config('request.headers','${JSON.stringify(ip?{'x-forwarded-for':ip+', 10.0.0.1'}:{}).replace(/'/g,"''")}',false)`);
async function login(mob,pw){try{return {email:(await one('select public.lwb_login_email($1,$2) e',[mob,pw])).e}}catch(e){return {error:e.message}}}

test('right password still gives the login email',async()=>{
  await fromIp('1.1.1.1');
  assert.equal((await login('9081470585','secret1')).email,'harsh@example.com');
});
test('30 wrong tries from one IP block that IP, on any mobile; other IPs still log in',async()=>{
  await fromIp('2.2.2.2');
  for(let i=0;i<30;i++)await login(String(9000000000+i),'bad'); // 30 different numbers, no per-mobile lock
  assert.match((await login('9081470585','secret1')).error,/this network/);
  await fromIp('3.3.3.3');
  assert.equal((await login('9081470585','secret1')).email,'harsh@example.com');
});
test('no IP known: per-mobile limit only, as before',async()=>{
  await fromIp('');
  for(let i=0;i<40;i++)await login(String(8000000000+i),'bad');
  assert.equal((await login('9081470585','secret1')).email,'harsh@example.com');
  assert.equal((await one('select count(*)::int n from public.lwb_login_ip_attempts where ip=$1',[''])).n,0);
});
test('lwb_ip_hit_ok: max calls per IP in the window, per bucket',async()=>{
  for(let i=0;i<3;i++)assert.equal((await one("select public.lwb_ip_hit_ok('web-otp','9.9.9.9',3,3600) ok")).ok,true);
  assert.equal((await one("select public.lwb_ip_hit_ok('web-otp','9.9.9.9',3,3600) ok")).ok,false);
  assert.equal((await one("select public.lwb_ip_hit_ok('pw-send','9.9.9.9',3,3600) ok")).ok,true);
  assert.equal((await one("select public.lwb_ip_hit_ok('web-otp','8.8.8.8',3,3600) ok")).ok,true);
  assert.equal((await one("select public.lwb_ip_hit_ok('web-otp','',3,3600) ok")).ok,true);
});
test('browser roles cannot use the limit table, the function or the CAPTCHA secret',async()=>{
  const r=await one(`select has_function_privilege('anon','public.lwb_ip_hit_ok(text,text,integer,integer)','EXECUTE') f,
    has_table_privilege('authenticated','public.lwb_security_config','SELECT') c,
    has_table_privilege('anon','public.lwb_ip_hits','SELECT') h,
    has_function_privilege('service_role','public.lwb_ip_hit_ok(text,text,integer,integer)','EXECUTE') s,
    has_function_privilege('anon','public.lwb_login_email(text,text)','EXECUTE') l`);
  assert.deepEqual(r,{f:false,c:false,h:false,s:true,l:true});
});
test('config row: empty CAPTCHA secret, random cron key; attendance timer job sends it once',async()=>{
  const c=await one('select turnstile_secret, cron_secret from public.lwb_security_config where id=1');
  assert.equal(c.turnstile_secret,'');
  assert.match(c.cron_secret,/^[0-9a-f]{48}$/);
  const j=(await db.query("select jobname, command from cron.job order by jobid")).rows;
  assert.equal((j[0].command.match(/x-lwb-cron/g)||[]).length,1);
  assert.match(j[0].command,/'x-lwb-cron',\(SELECT c\.cron_secret FROM public\.lwb_security_config c WHERE c\.id = 1\),'Authorization'/);
  assert.equal(j[1].command,'select 1');
});
test('the check lines at the end of the file all say true',async()=>{
  const checks=sql.slice(sql.indexOf('-- Check:'));
  const rows=(await db.query(checks.replace(/^--.*$/m,''))).rows;
  assert.ok(rows.length>=4);
  for(const r of rows)assert.equal(r.ok,true,r.item);
});

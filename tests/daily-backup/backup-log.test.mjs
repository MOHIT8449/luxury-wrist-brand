import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_daily_backup_setup.sql: backup log rows, read only by Admin.
const ids={admin:'00000000-0000-4000-8000-000000000001',acc:'00000000-0000-4000-8000-000000000002'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE FUNCTION public.lwb_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active AND lower(btrim(p.role)) = 'admin') $fn$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
await db.query("insert into user_profiles values($1,'ADMIN',true,'Mohit'),($2,'accounts',true,'Acc')",[ids.admin,ids.acc]);
const sql=await readFile(new URL('../../lwb_daily_backup_setup.sql',import.meta.url),'utf8');
await db.exec(sql);await db.exec(sql); // safe to run again
// What the workflow writes (as postgres).
await db.query("insert into lwb_backup_log(started_at,status,trigger,db_bytes,db_tables,db_rows,restore_ok,restore_note,files_mode,files_count,files_bytes,files_total,supabase_backups,run_url) values (now()-interval '1 day','ok','schedule',1000,10,500,true,'All 10 tables restored','new',3,300,90,'0 daily copies (Free plan has none), PITR off','u1'),(now(),'failed','schedule',null,null,null,false,'not run',null,null,null,null,'unknown','u2')");
const as=async id=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
async function call(q){await db.exec('SET ROLE authenticated');try{return (await db.query(q)).rows}finally{await db.exec('RESET ROLE')}}

test('Admin sees the runs, newest first', async()=>{
  await as(ids.admin);
  const r=await call('select * from lwb_backup_status(10)');
  assert.deepEqual(r.map(x=>x.status),['failed','ok']);
  assert.equal(r[1].restore_ok,true);
});
test('others cannot read the log', async()=>{
  await as(ids.acc);
  await assert.rejects(call('select * from lwb_backup_status()'),/Only Admin/);
  await assert.rejects(call('select * from lwb_backup_log'),/permission/);
});

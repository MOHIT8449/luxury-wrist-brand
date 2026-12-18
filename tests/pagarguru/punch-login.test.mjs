import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_punch_login_setup.sql (ERP only while punched in on PagarGuru) on a small Supabase-shaped database.
const U=n=>`00000000-0000-4000-8000-00000000000${n}`;
const admin=U(1),sales=U(2),driver=U(3),gm=U(4),head=U(5),acc=U(6);
const today=new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA cron;
CREATE TABLE auth.users(id uuid primary key);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE cron.job(jobid serial primary key,jobname text unique,schedule text,command text);
CREATE FUNCTION cron.schedule(n text,s text,c text) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO cron.job(jobname,schedule,command) VALUES (n,s,c) ON CONFLICT (jobname) DO UPDATE SET schedule=excluded.schedule,command=excluded.command RETURNING jobid $$;
INSERT INTO cron.job(jobname,schedule,command) VALUES ('lwb-pg-attendance','30 5,9,15 * * *',
  $c$select net.http_post(url:='https://x.supabase.co/functions/v1/lwb-pagarguru-sync', headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer KEY'), body:=jsonb_build_object('action','attendance','from',to_char((now() at time zone 'Asia/Kolkata')::date - 1,'YYYY-MM-DD'),'to',to_char((now() at time zone 'Asia/Kolkata')::date,'YYYY-MM-DD')), timeout_milliseconds:=120000)$c$);
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,mobile text,active boolean);
INSERT INTO auth.users VALUES ('${admin}'),('${sales}'),('${driver}'),('${gm}'),('${head}'),('${acc}');
INSERT INTO public.user_profiles VALUES ('${admin}','Mohit','admin','9000000001',true),('${sales}','Sam','sales','9000000002',true),
  ('${driver}','Dinesh','driver',null,true),('${gm}','Gopal','warehouse',null,true),('${head}','Hari Bhai','manager','98250 22222',true),
  ('${acc}','Anil','accounts','9000000006',true);
CREATE FUNCTION public.lwb_acc_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.lwb_acc_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION public.lwb_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role='admin') $$;
CREATE FUNCTION public.lwb_view_as_mode() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('t.va',true),''),'none') $$;
CREATE FUNCTION public.lwb_login_otp_ok() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.lwb_maintenance_on() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.lwb_pay_hide_blocks(p text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE TABLE public.lwb_acc_staff(id bigserial primary key,name text,mobile text,designation text,monthly_salary numeric,emp_code text,
  active boolean default true,third_party boolean,user_id uuid);
CREATE TABLE public.lwb_acc_staff_salary(id bigserial primary key,staff_id bigint,month date,amount numeric);
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
INSERT INTO public.lwb_acc_staff(name,mobile,user_id) VALUES ('DINESH DRIVER','9825033333','${driver}'),('GOPAL','9825044444','${gm}');
`);
await db.exec((await readFile(new URL('../../lwb_pagarguru_attendance_setup.sql',import.meta.url),'utf8')).replace(/^NOTIFY .*$/gm,''));
const sql=(await readFile(new URL('../../lwb_punch_login_setup.sql',import.meta.url),'utf8')).replace(/^NOTIFY .*$/gm,'');
await db.exec(sql);await db.exec(sql);
await db.exec(`
INSERT INTO public.lwb_pg_employee(employee_code,employee_name,mobile,active) VALUES
 ('20','Dinesh D','9825033333','Yes'),('21','Gopal','9825044444','Yes'),('22','Hari Bhai','9825022222','Yes'),('23','Anil Kumar','','Yes');
`);
async function as(who,q,p=[],path='/rest/v1/rpc/x',va=''){
  await db.exec('BEGIN');
  try{await db.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.path',$2,true), set_config('request.method','POST',true), set_config('t.va',$3,true)",[who,path,va]);
    await db.exec('SET LOCAL ROLE authenticated');
    const r=await db.query(q,p);await db.exec('COMMIT');return {ok:true,rows:r.rows}}
  catch(e){await db.exec('ROLLBACK');return {ok:false,error:e.message}}
}
const st=async who=>(await as(who,'select public.lwb_punch_status() s')).rows[0].s;
const gate=async(who,path)=>as(who,'select public.lwb_maintenance_gate()',[],path);
const punch=(code,inT,outT)=>db.query(`INSERT INTO public.lwb_pg_attendance(empl_code,att_date,status,in_time,out_time) VALUES ($1,$2,'Present',$3,$4)
  ON CONFLICT (empl_code,att_date) DO UPDATE SET in_time=excluded.in_time,out_time=excluded.out_time`,[code,today,inT,outT]);

test('switch OFF after the file runs: nobody is stopped',async()=>{
  assert.equal((await st(driver)).why,'off');
  assert.equal((await gate(driver,'/rest/v1/lwb_orders')).ok,true);
});

test('switch ON: only punched-in staff; Admin and Salesman free',async()=>{
  assert.equal((await as(driver,'select public.lwb_punch_set(true)')).ok,false);   // Admin only
  assert.equal((await as(admin,'select public.lwb_punch_set(true)')).ok,true);
  await punch('20',today+' 09:01',null);
  let s=await st(driver);assert.equal(s.why,'in');assert.equal(s.ok,true);assert.equal(s.code,'20');
  assert.equal((await gate(driver,'/rest/v1/lwb_orders')).ok,true);
  assert.equal((await st(gm)).why,'no_punch');                       // linked by staff row, no punch today
  const g=await gate(gm,'/rest/v1/lwb_orders');assert.equal(g.ok,false);assert.match(g.error,/Punch in on PagarGuru/);
  assert.equal((await gate(gm,'/rest/v1/rpc/lwb_punch_status')).ok,true); // login page call stays open
  assert.equal((await gate(gm,'/rest/v1/rpc/lwb_task_update')).ok,false);
  assert.equal((await st(head)).code,'22');                          // linked by login mobile
  assert.equal((await st(acc)).why,'no_link');                       // no staff row, mobile / name do not match
  assert.equal((await st(admin)).why,'not_checked');
  assert.equal((await st(sales)).why,'not_checked');
  assert.equal((await gate(admin,'/rest/v1/lwb_orders')).ok,true);
  assert.equal((await gate(sales,'/rest/v1/lwb_orders')).ok,true);
  assert.equal((await as(gm,'select 1',[],'/rest/v1/x','on')).ok,true);
  assert.equal((await as(gm,'select public.lwb_punch_status() s',[],'/rest/v1/x','on')).rows[0].s.why,'view_as');
});

test('punch-out closes at once (no grace)',async()=>{
  await punch('20',today+' 09:01',today+' 18:30');
  const s=await st(driver);assert.equal(s.why,'out');assert.equal(s.ok,false);
  assert.equal((await gate(driver,'/rest/v1/lwb_orders')).ok,false);
});

test('Admin opens for one login / everybody today, with a reason; close again',async()=>{
  assert.match((await as(admin,'select public.lwb_punch_open_today($1,$2)',[gm,''])).error,/reason/);
  const one=(await as(admin,'select public.lwb_punch_open_today($1,$2) id',[gm,'PagarGuru app not working'])).rows[0].id;
  assert.equal((await st(gm)).why,'admin_open');assert.equal((await st(driver)).why,'out');
  const all=(await as(admin,'select public.lwb_punch_open_today(null,$1) id',['PagarGuru down'])).rows[0].id;
  assert.equal((await st(driver)).why,'admin_open');assert.equal((await gate(driver,'/rest/v1/lwb_orders')).ok,true);
  await as(admin,'select public.lwb_punch_close_open($1)',[all]);await as(admin,'select public.lwb_punch_close_open($1)',[one]);
  assert.equal((await st(driver)).why,'out');assert.equal((await st(gm)).why,'no_punch');
  assert.equal((await as(gm,'select public.lwb_punch_open_today($1,$2)',[gm,'let me in'])).ok,false);
});

test('hand link and no punch needed; Admin page list',async()=>{
  assert.equal((await as(admin,'select public.lwb_punch_link_set($1,$2,false)',[acc,'99'])).ok,false);
  await as(admin,'select public.lwb_punch_link_set($1,$2,false)',[acc,'23']);
  assert.equal((await st(acc)).why,'no_punch');
  await punch('23',today+' 10:00',null);assert.equal((await st(acc)).why,'in');
  await as(admin,'select public.lwb_punch_link_set($1,null,true)',[gm]);
  assert.equal((await st(gm)).why,'no_punch_needed');
  const d=(await as(admin,'select public.lwb_punch_admin() d')).rows[0].d;
  assert.deepEqual(d.users.map(u=>u.role).sort(),['accounts','driver','manager','warehouse']);
  assert.equal(d.log.length>=5,true);
  assert.equal((await as(driver,'select public.lwb_punch_admin()')).ok,false);
  assert.equal((await as(admin,'select * from public.lwb_punch_open')).ok,false);   // tables closed to logins
});

test('codes for the 3-minute check; cron job made from the attendance job',async()=>{
  const codes=(await db.query('select public.lwb_punch_codes() c')).rows[0].c.sort();
  assert.deepEqual(codes,['20','22','23']);                         // gm is "no punch needed"
  await db.query('update public.lwb_punch_cfg set enabled=false');
  assert.deepEqual((await db.query('select public.lwb_punch_codes() c')).rows[0].c,[]);
  const j=(await db.query("select schedule,command from cron.job where jobname='lwb-pg-punch'")).rows[0];
  assert.equal(j.schedule,'*/3 2-16 * * *');
  assert.match(j.command,/jsonb_build_object\('action','punch'\), timeout_milliseconds:=120000\)$/);
  assert.match(j.command,/Bearer KEY/);
});

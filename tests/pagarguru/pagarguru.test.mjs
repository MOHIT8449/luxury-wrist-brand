import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_pagarguru_attendance_setup.sql on a small Supabase-shaped database.
const admin='00000000-0000-4000-8000-000000000001',sm='00000000-0000-4000-8000-000000000002';
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean);
INSERT INTO public.user_profiles VALUES ('${admin}','admin',true),('${sm}','sales',true);
CREATE FUNCTION public.lwb_acc_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role IN ('admin','accounts')) $$;
CREATE FUNCTION public.lwb_acc_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT date '2026-12-11' $$;
CREATE TABLE public.lwb_acc_staff(id bigserial primary key,name text,mobile text,designation text,monthly_salary numeric,emp_code text,active boolean default true,third_party boolean);
CREATE TABLE public.lwb_acc_staff_salary(id bigserial primary key,staff_id bigint,month date,amount numeric);
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
INSERT INTO public.lwb_acc_staff(name,mobile,monthly_salary,emp_code) VALUES
  ('RAMESH','+91 98250 11111',31000,'E1'),('SURESH KUMAR',null,15500,'E2'),('ASHIF',null,14000,'E3'),('OLD',null,1,'E4');
`);
const sql=(await readFile(new URL('../../lwb_pagarguru_attendance_setup.sql',import.meta.url),'utf8')).replace(/^NOTIFY .*$/gm,'');
await db.exec(sql);await db.exec(sql);
await db.exec(`
INSERT INTO public.lwb_pg_employee(employee_code,employee_name,mobile,active) VALUES
 ('10','Ramesh P','9825011111','Yes'),('11','Suresh  Kumar','','Yes'),('12','Asif','7000000000','Yes'),('13','X Old','', 'No');
INSERT INTO public.lwb_pg_attendance(empl_code,att_date,status) SELECT '10', d::date,
  CASE WHEN extract(day from d)=1 THEN 'Absent' WHEN extract(day from d)=2 THEN 'Half Day' WHEN extract(day from d)=6 THEN 'Weekly Off 1' ELSE 'Present' END
  FROM generate_series('2026-12-01'::date,'2026-12-11'::date,'1 day') d;
INSERT INTO public.lwb_pg_attendance(empl_code,att_date,status) VALUES ('11','2026-12-11','Over Time'),('10','2026-11-30','Present');
`);
async function as(who,q,p=[]){
  await db.exec('BEGIN');
  try{await db.query("select set_config('request.jwt.claim.sub',$1,true)",[who]);await db.exec('SET LOCAL ROLE authenticated');
    const r=await db.query(q,p);await db.exec('COMMIT');return {ok:true,rows:r.rows}}
  catch(e){await db.exec('ROLLBACK');return {ok:false,error:e.message}}
}
const month=async()=>(await as(admin,"select public.lwb_pg_month('2026-12-05') d")).rows[0].d;

test('match by mobile, then by name; month counts and salary',async()=>{
  const d=await month(),r=Object.fromEntries(d.rows.map(x=>[x.name,x]));
  assert.equal(r.RAMESH.code,'10');
  assert.equal(r['SURESH KUMAR'].code,'11');
  assert.equal(r.ASHIF.code,null);
  assert.equal(r.OLD.code,null);              // inactive PagarGuru employee is not matched
  assert.equal(r.RAMESH.p,8);assert.equal(r.RAMESH.a,1);assert.equal(r.RAMESH.h,1);assert.equal(r.RAMESH.wo,1);
  assert.equal(Number(r.RAMESH.paid_days),9.5);  // 8 + 1 off + ½
  assert.equal(Number(r.RAMESH.calc_salary),9500);  // 31000 / 31 × 9.5
  assert.equal(r.RAMESH.days['2'],'H');assert.equal(r.RAMESH.today.status,'Present');
  assert.equal(Number(r['SURESH KUMAR'].calc_salary),500);
  assert.equal(d.days_counted,11);
  assert.deepEqual(d.unlinked.map(u=>u.code),['12']);
});

test('link by hand, then unlink',async()=>{
  const id=(await db.query("select id from lwb_acc_staff where name='ASHIF'")).rows[0].id;
  assert.equal((await as(admin,'select public.lwb_pg_link($1,$2)',[id,'99'])).ok,false);
  assert.equal((await as(admin,'select public.lwb_pg_link($1,$2)',[id,'12'])).ok,true);
  let d=await month();assert.equal(d.rows.find(x=>x.name==='ASHIF').code,'12');assert.equal(d.unlinked.length,0);
  await as(admin,'select public.lwb_pg_link($1,null)',[id]);
  d=await month();assert.equal(d.rows.find(x=>x.name==='ASHIF').code,null);
});

test('only Accounts / Admin; tables closed to logins',async()=>{
  assert.match((await as(sm,"select public.lwb_pg_month(null)")).error,/Accounts or Admin/);
  assert.equal((await as(admin,'select * from public.lwb_pg_attendance')).ok,false);
});

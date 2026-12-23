import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
// lwb_location_record_setup.sql on an empty PGlite database (no live database).
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const id=n=>'00000000-0000-4000-8000-00000000000'+n;
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text,mobile text,created_at timestamptz default '2026-11-01');
CREATE TABLE public.orders(id uuid primary key default gen_random_uuid(),order_no text,customer_name text,status text,order_date date);
CREATE TABLE public.dispatch_assignments(id uuid primary key default gen_random_uuid(),order_id uuid,driver_name text,driver_mobile text,vehicle_no text,loading_completed_at timestamptz);
CREATE TABLE public.lwb_delivery_reports(order_id uuid,driver_user_id uuid,delivery_status text,reported_at timestamptz);
CREATE TABLE public.lwb_tracking_settings(id int primary key,work_start time,work_end time);
INSERT INTO public.lwb_tracking_settings VALUES(1,'08:00','21:00');
CREATE TABLE public.lwb_location_history(id bigserial,user_id uuid,lat float8,lng float8,at timestamptz);
CREATE TABLE public.lwb_staff_location(user_id uuid primary key,lat float8,lng float8,status text,updated_at timestamptz default now());
CREATE FUNCTION public.lwb_driver_phone_matches(a text,b text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(right(a,10)=right(b,10),false) $$;
CREATE FUNCTION public.lwb_track_viewer() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.user_profiles WHERE id=auth.uid() AND role='ADMIN') $$;
INSERT INTO public.user_profiles(id,role,active,full_name,mobile) VALUES
 ('${id(1)}','ADMIN',true,'Boss',null),('${id(2)}','DRIVER',true,'All Day','9000000002'),('${id(3)}','DRIVER',true,'Breaks','9000000003'),
 ('${id(4)}','DRIVER',true,'Never','9000000004'),('${id(5)}','SALES',true,'Seller','9000000005');
INSERT INTO public.user_profiles VALUES('${id(6)}','DRIVER',true,'New Today','9000000006',now());
`);
const Y=(await db.query(`select ((now() at time zone 'Asia/Kolkata')::date-1)::text d`)).rows[0].d;
const D2=(await db.query(`select ((now() at time zone 'Asia/Kolkata')::date-2)::text d`)).rows[0].d;
const pts=(u,d,a,b)=>db.query(`insert into lwb_location_history(user_id,lat,lng,at) select $1,21,72,g from generate_series(($2||' '||$3||'+05:30')::timestamptz,($2||' '||$4||'+05:30')::timestamptz,interval '1 minute') g`,[u,d,a,b]);
await pts(id(2),Y,'07:00','21:30');
await pts(id(3),Y,'09:00','12:00');await pts(id(3),Y,'14:00','21:00');
for(const [no,name,mob,v] of [['P1','No Login','9111111111','GJ1'],['P2','No login B','9111111111','GJ2'],['P3','Breaks','9000000003','GJ3']]){
  const o=(await db.query(`insert into orders(order_no,status) values($1,'loaded') returning id`,[no])).rows[0].id;
  await db.query(`insert into dispatch_assignments(order_id,driver_name,driver_mobile,vehicle_no,loading_completed_at) values($1,$2,$3,$4,($5||' 10:00+05:30')::timestamptz)`,[o,name,mob,v,Y]);
}
// The live start date is fixed; the test may run on any day.
const sql=(await read('lwb_location_record_setup.sql')).replaceAll("DATE '2026-12-16'","DATE '2020-01-01'");
await db.exec(sql);await db.exec(sql);
const as=async(n,q,a=[])=>{await db.query(`select set_config('request.jwt.claim.sub',$1,false)`,[id(n)]);await db.exec('SET ROLE authenticated');try{return (await db.query(q,a)).rows}finally{await db.exec('RESET ROLE')}};
const rec=async(a,b)=>(await as(1,'select lwb_location_record($1,$2) r',[a,b]))[0].r;
const by=(r,n)=>r.rows.find(x=>x.name.startsWith(n));

test('a finished day: on all day, with breaks, not turned on, no login are kept apart',async()=>{
  const r=await rec(Y,Y);
  assert.deepEqual(r.rows.map(x=>x.name+':'+x.state).sort(),['All Day:ON','Breaks:PART','Never:NONE','No login B:NO_LOGIN']);
  assert.equal(by(r,'All Day').on_min,780);assert.equal(by(r,'All Day').off_min,0);
  const b=by(r,'Breaks');assert.equal(b.off_min,180);assert.equal(b.on_min,600);assert.deepEqual(b.breaks.map(x=>x.min),[60,120]);
  assert.equal(b.vehicles,'GJ3');assert.equal(b.orders,1);
  assert.equal(by(r,'Never').off_min,780);
  const n=by(r,'No login');assert.equal(n.orders,2);assert.equal(n.vehicles,'GJ1, GJ2');
});
test('a saved day stays after the GPS points are deleted, and running again changes nothing',async()=>{
  await db.query('delete from lwb_location_history');await db.query('select lwb_location_day_save(29)');await db.exec(sql);
  const r=await rec(Y,Y);assert.equal(by(r,'All Day').state,'ON');assert.equal(r.rows.length,4);
});
test('phone says OFF: noted once per change, and the break is marked turned off',async()=>{
  await db.query(`insert into lwb_staff_location(user_id,status) values($1,'ON')`,[id(4)]);
  for(const s of ['ON','OFF','OFF','ON','DENIED'])await db.query(`insert into lwb_staff_location(user_id,status) values($1,$2) on conflict(user_id) do update set status=excluded.status,updated_at=now()`,[id(4),s]);
  assert.deepEqual((await db.query('select status from lwb_location_status_log order by id')).rows.map(x=>x.status),['ON','OFF','ON','DENIED']);
  await db.query(`insert into lwb_location_status_log(user_id,status,at) values($1,'OFF',($2||' 11:00+05:30')::timestamptz)`,[id(3),D2]);
  await pts(id(3),D2,'08:00','10:59');await pts(id(3),D2,'13:00','19:00');
  const c=(await db.query('select * from lwb_location_day_calc($1) where name=$2',[D2,'Breaks'])).rows[0];
  assert.deepEqual(c.breaks.map(x=>x.off),[true,false]);
});
test('a login made today is not blamed for yesterday; only Admin can open the record',async()=>{
  assert.equal(by(await rec(D2,Y),'New Today'),undefined);
  for(const n of [2,5])await assert.rejects(as(n,'select lwb_location_record()'),/only for Admin/);
  await assert.rejects(as(1,'select * from lwb_location_day_history'),/permission denied/);
  await assert.rejects(as(1,'select lwb_location_day_save(7)'),/permission denied/);
});

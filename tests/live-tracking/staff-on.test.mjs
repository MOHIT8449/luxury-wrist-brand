import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
// lwb_staff_location_on_setup.sql + the Location record for staff, on an empty PGlite database (no live database).
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const id=n=>'00000000-0000-4000-8000-00000000000'+n;
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text,mobile text,created_at timestamptz default '2026-11-01');
CREATE TABLE public.orders(id uuid primary key,status text);
CREATE TABLE public.dispatch_assignments(order_id uuid,driver_name text,driver_mobile text,vehicle_no text,loading_completed_at timestamptz);
CREATE TABLE public.lwb_delivery_reports(order_id uuid,reported_at timestamptz);
CREATE TABLE public.lwb_tracking_settings(id int primary key,work_start time,work_end time,tracked_roles text[]);
INSERT INTO public.lwb_tracking_settings VALUES(1,'00:00','23:59:59','{driver}');
CREATE TABLE public.lwb_location_history(user_id uuid,lat float8,lng float8,at timestamptz);
CREATE TABLE public.lwb_staff_location(user_id uuid primary key,status text,updated_at timestamptz default now());
CREATE FUNCTION public.lwb_driver_phone_matches(a text,b text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(right(a,10)=right(b,10),false) $$;
CREATE FUNCTION public.lwb_track_viewer() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.lwb_track_ping(float8,float8,real,real,real,text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"saved":true}'::jsonb $$;
INSERT INTO public.user_profiles(id,role,active,full_name) VALUES
 ('${id(1)}','admin',true,'Boss'),('${id(2)}','DRIVER',true,'Driver'),('${id(3)}','sales',true,'Seller'),('${id(4)}','manager',true,'Head'),
 ('${id(5)}','warehouse',true,'Godown'),('${id(6)}','accounts',true,'Books'),('${id(7)}','cashier',true,'Cash'),('${id(8)}','sales',false,'Left');
`);
const sql=await read('lwb_staff_location_on_setup.sql');
const rec=(await read('lwb_location_record_setup.sql')).replaceAll("DATE '2026-12-16'","DATE '2020-01-01'");
await db.exec(rec);await db.exec(sql);await db.exec(sql);
const call=async(n,app,q)=>{
  await db.query(`select set_config('request.jwt.claim.sub',$1,false),set_config('request.headers',$2,false)`,[id(n),app===null?'':JSON.stringify(app===undefined?{}:{'x-lwb-app':app})]);
  await db.exec('SET ROLE authenticated');try{return (await db.query('select '+q+' r')).rows[0].r}finally{await db.exec('RESET ROLE')}};
const ping="lwb_driver_track_ping(21,72,10,0,0,'ON')";

test('new app: every active staff role is asked and saved; Admin and a left login never',async()=>{
  for(const n of [2,3,4,5,6,7]){
    const me=await call(n,'49','lwb_track_me()');assert.equal(me.tracked,true);assert.equal(me.in_hours,true);
    assert.equal((await call(n,'49',ping)).saved,true);
  }
  for(const n of [1,8]){assert.equal((await call(n,'49','lwb_track_me()')).tracked,false);assert.equal((await call(n,'49',ping)).tracked,false)}
});
test('old app and website (no header): only drivers, as before',async()=>{
  for(const h of [undefined,null,'','x'])for(const n of [3,4,5,6,7]){
    assert.equal((await call(n,h,'lwb_track_me()')).tracked,false);assert.equal((await call(n,h,ping)).tracked,false)}
  assert.equal((await call(2,undefined,'lwb_track_me()')).tracked,true);assert.equal((await call(2,undefined,ping)).saved,true);
  await assert.rejects(call(3,'49','lwb_track_wanted()'),/permission denied/);
});
test('Location record: staff count from staff_from, not before; Admin never',async()=>{
  const names=async back=>(await db.query(`select name from lwb_location_day_calc((now() at time zone 'Asia/Kolkata')::date-$1::int) order by 1`,[back])).rows.map(x=>x.name);
  assert.deepEqual(await names(0),['Driver']); // starts the day after the file runs
  await db.exec(`update lwb_tracking_settings set staff_from=(now() at time zone 'Asia/Kolkata')::date-1`);
  assert.deepEqual(await names(1),['Books','Cash','Driver','Godown','Head','Seller']);
  assert.deepEqual(await names(2),['Driver']);
});

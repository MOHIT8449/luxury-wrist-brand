import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_driver_my_days_setup.sql on a tiny copy of the tables it reads (no live database).
const db=new PGlite();
const U=n=>'00000000-0000-4000-8000-00000000000'+n;
const drv=U(1),drv2=U(2),adm=U(3);
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean,mobile text);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,status text,total_qty numeric,total_amount numeric);
CREATE TABLE public.dispatch_assignments(id serial primary key,order_id uuid,assigned_at timestamptz default now(),loading_completed_at timestamptz,
  vehicle_no text,driver_mobile text,trip_id uuid);
CREATE TABLE public.lwb_delivery_reports(id serial primary key,order_id uuid,delivery_status text,reported_at timestamptz,cash_reported numeric);
CREATE FUNCTION public.lwb_driver_phone_matches(a text,b text) RETURNS boolean LANGUAGE sql IMMUTABLE AS
  $$ SELECT right(regexp_replace(coalesce(a,''),'[^0-9]','','g'),10)=right(regexp_replace(coalesce(b,''),'[^0-9]','','g'),10) AND length(regexp_replace(coalesce(a,''),'[^0-9]','','g'))>=10 $$;
INSERT INTO public.user_profiles VALUES ('${drv}','Ramesh','driver',true,'+91 98765 43210'),('${drv2}','Suresh','driver',true,'9000000000'),('${adm}','Mohit','admin',true,'9111111111');
`);
const sql=await readFile(new URL('../../lwb_driver_my_days_setup.sql',import.meta.url),'utf8');
await db.exec(sql);
const as=async(uid,q,p=[])=>{await db.query(`SELECT set_config('request.jwt.claim.sub',$1,false)`,[uid]);return (await db.query(q,p)).rows};
const days=async(uid,n=30)=>(await as(uid,'SELECT public.lwb_driver_my_days($1) AS d',[n]))[0].d;

// Today: 2 POs on GJ05AB1234 (one trip), 1 delivered with cash 5000, 1 not delivered. Yesterday: 1 delivered.
// Another driver's PO and a cancelled PO are left out.
const o=async(no,st,q,a)=>(await db.query(`INSERT INTO public.orders(order_no,status,total_qty,total_amount) VALUES ($1,$2,$3,$4) RETURNING id`,[no,st,q,a])).rows[0].id;
const o1=await o('LXY1','loaded',100,50000),o2=await o('LXY2','loaded',40,20000),o3=await o('LXY3','invoiced',60,30000),o4=await o('LXY4','loaded',10,5000),o5=await o('LXY5','cancelled',5,1000);
await db.exec(`
INSERT INTO public.dispatch_assignments(order_id,vehicle_no,driver_mobile,assigned_at) VALUES
 ('${o1}','GJ-05 AB 1234','9876543210',now()),('${o2}','GJ05AB1234','98765 43210',now()),
 ('${o3}','GJ05AB1234','9876543210',now()-interval '1 day'),('${o4}','GJ05XY9999','9000000000',now()),('${o5}','GJ05AB1234','9876543210',now());
INSERT INTO public.lwb_delivery_reports(order_id,delivery_status,reported_at,cash_reported) VALUES
 ('${o1}','DELIVERED',now(),5000),('${o2}','NOT_DELIVERED',now(),0),('${o3}','DELIVERED',now()-interval '1 day',0);
`);

test('driver sees only his own trips, day-wise, newest first',async()=>{
  const d=await days(drv);
  assert.equal(d.length,2);
  assert.deepEqual({t:d[0].trips,p:d[0].pos,dl:d[0].delivered,nd:d[0].not_delivered,c:+d[0].cases,a:+d[0].amount,cash:+d[0].cash},{t:1,p:2,dl:1,nd:1,c:100,a:50000,cash:5000});
  assert.equal(d[1].delivered,1);assert.equal(+d[1].cases,60);
});
test('1 day = today only',async()=>{assert.equal((await days(drv,1)).length,1)});
test('other driver gets his own row only',async()=>{const d=await days(drv2);assert.equal(d.length,1);assert.equal(d[0].pos,1)});
test('Admin / any non-driver login gets an empty list',async()=>{assert.deepEqual(await days(adm),[])});

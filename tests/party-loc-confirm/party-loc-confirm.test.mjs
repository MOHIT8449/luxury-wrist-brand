import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_party_loc_confirm_setup.sql on an empty PGlite database (no live data).
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',drv:'00000000-0000-4000-8000-000000000003',
  drv2:'00000000-0000-4000-8000-000000000004',acc:'00000000-0000-4000-8000-000000000005'};
const P={old:'20000000-0000-4000-8000-000000000001',office:'20000000-0000-4000-8000-000000000002',rudra:'20000000-0000-4000-8000-000000000003',
  newp:'20000000-0000-4000-8000-000000000004',dlv:'20000000-0000-4000-8000-000000000005'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE TABLE public.lwb_customer_master(id uuid primary key,customer_code text,customer_name text,city text,area text,billing_address text,mobile text,
  is_active boolean default true,merged_into uuid,geo_lat double precision,geo_lng double precision,geo_set_at timestamptz,shop_photo text,shop_photo2 text,landmark text);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,order_date date default current_date);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false,ref_type text,ref_id text);
CREATE TABLE public.lwb_party_pin_log(id bigserial primary key,customer_id uuid,party text,old_lat double precision,old_lng double precision,lat double precision,lng double precision,how text,by_id uuid,at timestamptz default now());
CREATE TABLE public.lwb_driver_reached(order_id uuid primary key,driver_id uuid,at timestamptz,lat double precision,lng double precision,accuracy_m numeric,party_name text,vehicle_key text,pinned boolean,far_m int);
CREATE TABLE public.lwb_trip_events(id bigserial,driver_user_id uuid,order_id uuid,event text,lat double precision,lng double precision,at timestamptz default now());
CREATE TABLE public.lwb_dtrip(id bigserial primary key,driver_id uuid,status text,stops uuid[]);
CREATE TABLE public.lwb_gps_vstate(vehicle_key text primary key,phase text,round_from timestamptz);
CREATE TABLE public.lwb_gps_events(vehicle_key text,at timestamptz,kind text,order_no text,party_name text,minutes numeric,round_from timestamptz,lat double precision,lng double precision,source text);
CREATE FUNCTION public.lwb_dtrip_role(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT lower(role) FROM public.user_profiles WHERE id=p AND active $$;
CREATE FUNCTION public.lwb_party_pin_can(e boolean) RETURNS boolean LANGUAGE sql AS $$ SELECT coalesce(public.lwb_dtrip_role(auth.uid()) = ANY (CASE WHEN e THEN ARRAY['admin','manager'] ELSE ARRAY['admin','manager','warehouse'] END),false) $$;
CREATE FUNCTION public.lwb_dtrip_godown() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"lat":21.0,"lng":72.0,"radius_m":300}'::jsonb $$;
CREATE FUNCTION public.lwb_geo_m(a double precision,b double precision,c double precision,d double precision) RETURNS double precision LANGUAGE sql
  AS $$ SELECT 6371000*2*asin(sqrt(power(sin(radians(c-a)/2),2)+cos(radians(a))*cos(radians(c))*power(sin(radians(d-b)/2),2))) $$;
CREATE FUNCTION public.lwb_driver_list_delivery_orders() RETURNS SETOF jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('order_id',o.id,'party_name',o.customer_name,'order_no',o.order_no,'vehicle_no','GJ05DT4014')
  FROM public.lwb_dtrip d CROSS JOIN unnest(d.stops) s(id) JOIN public.orders o ON o.id=s.id WHERE d.driver_id=auth.uid() $$;
CREATE FUNCTION public.lwb_gps_bell(k text,t text,m text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
await db.query(`insert into user_profiles values($1,'Mohit','admin',true),($2,'Vinas','manager',true),($3,'Mehul Valvi','driver',true),($4,'Gopal Pawar','driver',true),($5,'Yogesh','accounts',true)`,
  [ids.admin,ids.head,ids.drv,ids.drv2,ids.acc]);
// Before the setup file: pins as on live. OLD = pinned by a driver (pin log DRIVER); OFFICE = set by Admin before the log;
// DLV = pinned by a delivery report (no pin log row); RUDRA / NEWP = no pin yet.
await db.query(`insert into lwb_customer_master(id,customer_code,customer_name,city,geo_lat,geo_lng,geo_set_at) values
  ($1,'C1','HANUMAN TRADERS','SURAT',21.20,72.80,now()-interval '3 days'),
  ($2,'C2','GAYATRI COLDDRINK','SURAT',21.21,72.81,now()-interval '40 days'),
  ($3,'C3','RUDRA TRADERS','SURAT',null,null,null),
  ($4,'C4','NEW SHOP','BARDOLI',null,null,null),
  ($5,'C5','R J TRADERS','SURAT',21.22,72.82,now()-interval '5 days')`,[P.old,P.office,P.rudra,P.newp,P.dlv]);
await db.query(`insert into lwb_party_pin_log(customer_id,party,lat,lng,how,by_id,at) values($1,'HANUMAN TRADERS',21.20,72.80,'DRIVER',$2,now()-interval '3 days')`,[P.old,ids.drv]);
const o=async(no,party)=>(await db.query(`insert into orders(order_no,customer_name) values($1,$2) returning id`,[no,party])).rows[0].id;
const oDlv=await o('LXY-9','R J TRADERS');
await db.query(`insert into lwb_trip_events(driver_user_id,order_id,event,at) select $1,$2,'DELIVERY_REPORT',geo_set_at+interval '1 second' from lwb_customer_master where id=$3`,[ids.drv2,oDlv,P.dlv]);
await db.exec(await readFile(new URL('../../lwb_party_loc_confirm_setup.sql',import.meta.url),'utf8'));
const as=u=>db.query(`select set_config('request.jwt.claim.sub',$1,false)`,[u||'']);
const party=async id=>(await db.query(`select geo_status,geo_lat,geo_lng,geo_by,shop_photo,landmark,geo_ok_by from lwb_customer_master where id=$1`,[id])).rows[0];
const bells=async id=>(await db.query(`select user_id,is_read,message from erp_notifications where notification_type='PARTY_LOC_CHECK' and ref_id=$1 order by id`,[id])).rows;
const oR=await o('LXY-1','RUDRA TRADERS'), oN=await o('LXY-2','NEW SHOP'), oR2=await o('LXY-3','RUDRA TRADERS');
await db.query(`insert into lwb_dtrip(driver_id,status,stops) values($1,'STARTED',$2),($3,'STARTED',$4)`,[ids.drv,[oR,oN],ids.drv2,[oR2]]);
const reach=(id,lat,lng,acc=20)=>db.query(`select lwb_driver_reached($1,$2,$3,$4) r`,[id,lat,lng,acc]).then(x=>x.rows[0].r);

test('Backfill: driver pins wait for a check, office pins are confirmed', async()=>{
  assert.equal((await party(P.old)).geo_status,'PENDING');
  assert.equal((await party(P.old)).geo_by,ids.drv);
  assert.equal((await party(P.dlv)).geo_status,'PENDING');
  assert.equal((await party(P.dlv)).geo_by,ids.drv2);
  assert.equal((await party(P.office)).geo_status,'CONFIRMED');
  assert.equal((await party(P.rudra)).geo_status,null);
  assert.equal((await bells(P.old)).length,0,'no bells for old pins');
});

test('First Reached pins the party as PENDING and rings Admin + Sales Head', async()=>{
  await as(ids.drv);
  const r=await reach(oR,21.30,72.90);
  assert.equal(r.pinned,true);
  const p=await party(P.rudra);
  assert.equal(p.geo_status,'PENDING'); assert.equal(p.geo_by,ids.drv);
  const b=await bells(P.rudra);
  assert.deepEqual(b.map(x=>x.user_id).sort(),[ids.admin,ids.head].sort());
  assert.match(b[0].message,/RUDRA TRADERS.*Location saved by Mehul Valvi.*Confirm or reject it\./);
});

test('Driver sees the stop as "to save" while it waits; shop photo / landmark replaced while PENDING', async()=>{
  await as(ids.drv);
  const todo=(await db.query(`select lwb_dtrip_loc_todo() t`)).rows[0].t;
  assert.deepEqual(todo.sort(),[oR,oN].sort());
  await db.query(`select lwb_dtrip_shop_save($1,$2,'near temple',null)`,[oR,ids.drv+'/trip-1/shop-abcdef.jpg']);
  await db.query(`select lwb_dtrip_shop_save($1,$2,'lane 3',null)`,[oR,ids.drv+'/trip-1/shop-ghijkl.jpg']);
  const p=await party(P.rudra);
  assert.equal(p.landmark,'lane 3'); assert.equal(p.shop_photo,ids.drv+'/trip-1/shop-ghijkl.jpg');
});

test('Next visit by another driver replaces the waiting pin; older bell is marked read', async()=>{
  await as(ids.drv2);
  const r=await reach(oR2,21.31,72.91);
  assert.equal(r.pinned,true);
  const p=await party(P.rudra);
  assert.equal(p.geo_lat,21.31); assert.equal(p.geo_by,ids.drv2); assert.equal(p.geo_status,'PENDING');
  const b=await bells(P.rudra);
  assert.equal(b.length,4); assert.equal(b.filter(x=>!x.is_read).length,2);
  assert.match(b.at(-1).message,/Gopal Pawar/);
});

test('Weak GPS (> 150 m) never moves a waiting pin', async()=>{
  await as(ids.drv2);
  const r=await reach(oR2,21.50,72.99,999);
  assert.equal(r.pinned,false);
  assert.equal((await party(P.rudra)).geo_lat,21.31);
});

test('Only Admin / Sales Head see the list and decide', async()=>{
  await as(ids.acc);
  await assert.rejects(db.query(`select lwb_party_loc_list()`),/Admin or Sales Head only/);
  await assert.rejects(db.query(`select lwb_party_loc_decide($1,true,null)`,[P.rudra]),/Admin or Sales Head only/);
  await as(ids.drv);
  await assert.rejects(db.query(`select lwb_party_loc_decide($1,true,null)`,[P.rudra]),/Admin or Sales Head only/);
  await as(ids.head);
  const L=(await db.query(`select lwb_party_loc_list() l`)).rows[0].l;
  assert.deepEqual(L.map(x=>x.party),['RUDRA TRADERS','HANUMAN TRADERS','R J TRADERS']);
  assert.equal(L[0].by,'Gopal Pawar'); assert.equal(L[0].landmark,'lane 3'); assert.equal(L[0].order_no,'LXY-3');
  assert.equal(L[1].by,'Mehul Valvi');
});

test('Confirm: permanent, bells read, the next Reached does not move it', async()=>{
  await as(ids.head);
  await db.query(`select lwb_party_loc_decide($1,true,null)`,[P.rudra]);
  const p=await party(P.rudra);
  assert.equal(p.geo_status,'CONFIRMED'); assert.equal(p.geo_ok_by,ids.head);
  assert.equal((await bells(P.rudra)).filter(x=>!x.is_read).length,0);
  await as(ids.drv2);
  const r=await reach(oR2,21.3101,72.9101);
  assert.equal(r.pinned,false);
  assert.equal((await party(P.rudra)).geo_lat,21.31);
  const todo=(await db.query(`select lwb_dtrip_loc_todo() t`)).rows[0].t;
  assert.deepEqual(todo,[]);
  await as(ids.head);
  await assert.rejects(db.query(`select lwb_party_loc_decide($1,false,null)`,[P.rudra]),/Already checked/);
  // Confirmed: shop save fills only empty fields again
  await as(ids.drv2);
  await db.query(`select lwb_dtrip_shop_save($1,null,'other place',null)`,[oR2]);
  assert.equal((await party(P.rudra)).landmark,'lane 3');
});

test('Reject: location, photos and landmark cleared; next driver captures again', async()=>{
  await as(ids.drv);
  await reach(oN,21.40,72.70);
  await db.query(`select lwb_dtrip_shop_save($1,$2,'bus stand',null)`,[oN,ids.drv+'/trip-1/shop-zzzzzz.jpg']);
  await as(ids.admin);
  await db.query(`select lwb_party_loc_decide($1,false,'pin on the main road')`,[P.newp]);
  const p=await party(P.newp);
  assert.equal(p.geo_lat,null); assert.equal(p.geo_status,null); assert.equal(p.shop_photo,null); assert.equal(p.landmark,null);
  assert.equal((await bells(P.newp)).filter(x=>!x.is_read).length,0);
  await as(ids.drv);
  assert.ok((await db.query(`select lwb_dtrip_loc_todo() t`)).rows[0].t.includes(oN));
  const r=await reach(oN,21.41,72.71);
  assert.equal(r.pinned,true); assert.equal((await party(P.newp)).geo_status,'PENDING');
});

test('Office move / set pin is confirmed at once', async()=>{
  await as(ids.admin);
  await db.query(`update lwb_customer_master set geo_lat=21.42, geo_lng=72.72, geo_set_at=now() where id=$1`,[P.newp]);
  const p=await party(P.newp);
  assert.equal(p.geo_status,'CONFIRMED'); assert.equal(p.geo_ok_by,ids.admin);
});

test('Re-running the file changes nothing', async()=>{
  const before=(await db.query(`select id,geo_status,geo_lat from lwb_customer_master order by id`)).rows;
  await db.exec(await readFile(new URL('../../lwb_party_loc_confirm_setup.sql',import.meta.url),'utf8'));
  const after=(await db.query(`select id,geo_status,geo_lat from lwb_customer_master order by id`)).rows;
  assert.deepEqual(after,before);
});

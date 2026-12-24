import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_task_management_setup.sql + lwb_party_loc_confirm_setup.sql + lwb_party_shop_task_setup.sql on an empty PGlite database.
const U=n=>'00000000-0000-4000-8000-00000000000'+n, C=n=>'20000000-0000-4000-8000-00000000000'+n;
const ids={admin:U(1),head:U(2),drv:U(3),acc:U(4),ravi:U(5),amit:U(6),old:U(7),gm:U('a'),gm2:U('b')};
const roles={admin:'admin',head:'manager',drv:'driver',acc:'accounts',ravi:'sales',amit:'sales',old:'sales',gm:'warehouse',gm2:'warehouse'};
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE storage.objects(bucket_id text,name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; GRANT USAGE ON SCHEMA storage TO authenticated; GRANT SELECT,INSERT ON storage.objects TO authenticated;
CREATE FUNCTION storage.filename(n text) RETURNS text LANGUAGE sql AS $$ SELECT regexp_replace(n,'^.*/','') $$;
CREATE TABLE public.lwb_user_page_access(user_id uuid primary key,extra text[] not null default '{}');
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE TABLE public.lwb_customer_master(id uuid primary key,customer_code text,customer_name text,city text,area text,billing_address text,mobile text,is_cash_sale boolean,
  is_active boolean default true,merged_into uuid,geo_lat double precision,geo_lng double precision,geo_set_at timestamptz,shop_photo text,shop_photo2 text,landmark text,created_at timestamptz default now());
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid not null);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,order_date date default current_date,status text default 'loaded',transportation text default 'DELIVERY',created_by uuid,created_at timestamptz default clock_timestamp());
CREATE TABLE public.lwb_salesmen(user_id uuid primary key,head_id uuid);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,ref_type text,ref_id text,created_at timestamptz default now());
CREATE TABLE public.lwb_party_pin_log(id bigserial primary key,customer_id uuid,party text,old_lat double precision,old_lng double precision,lat double precision,lng double precision,how text,by_id uuid,at timestamptz default now());
CREATE TABLE public.lwb_driver_reached(order_id uuid primary key,driver_id uuid,at timestamptz,lat double precision,lng double precision,accuracy_m numeric,party_name text,vehicle_key text,pinned boolean,far_m int);
CREATE TABLE public.lwb_trip_events(id bigserial,driver_user_id uuid,order_id uuid,event text,at timestamptz default now());
CREATE TABLE public.lwb_dtrip(id bigserial primary key,driver_id uuid,status text,stops uuid[]);
CREATE TABLE public.lwb_gps_vstate(vehicle_key text primary key,phase text,round_from timestamptz);
CREATE TABLE public.lwb_gps_events(vehicle_key text,at timestamptz,kind text,order_no text,party_name text,minutes numeric,round_from timestamptz,lat double precision,lng double precision,source text);
CREATE FUNCTION public.lwb_dtrip_role(p uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT lower(role) FROM public.user_profiles WHERE id=p AND active $$;
CREATE FUNCTION public.lwb_party_pin_can(e boolean) RETURNS boolean LANGUAGE sql AS $$ SELECT coalesce(public.lwb_dtrip_role(auth.uid()) IN ('admin','manager'),false) $$;
CREATE FUNCTION public.lwb_dtrip_godown() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"lat":21.0,"lng":72.0,"radius_m":300}'::jsonb $$;
CREATE FUNCTION public.lwb_geo_m(a double precision,b double precision,c double precision,d double precision) RETURNS double precision LANGUAGE sql
  AS $$ SELECT 6371000*2*asin(sqrt(power(sin(radians(c-a)/2),2)+cos(radians(a))*cos(radians(c))*power(sin(radians(d-b)/2),2))) $$;
CREATE FUNCTION public.lwb_driver_list_delivery_orders() RETURNS SETOF jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('order_id',o.id,'party_name',o.customer_name,'order_no',o.order_no,'vehicle_no','GJ05DT4014')
  FROM public.lwb_dtrip d CROSS JOIN unnest(d.stops) s(id) JOIN public.orders o ON o.id=s.id WHERE d.driver_id=auth.uid() $$;
CREATE FUNCTION public.lwb_gps_bell(k text,t text,m text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.lwb_po_entry_user() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT coalesce(public.lwb_dtrip_role(auth.uid()) IN ('admin','manager','sales','accounts'),false) $$;
CREATE FUNCTION public.lwb_party_master_admin() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT coalesce(public.lwb_dtrip_role(auth.uid())='admin',false) $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,$3,$4)',[id,k,roles[k],k!=='old']);
// A1 A2 Ravi · B1 Amit · O1 no salesman · G1 inactive salesman · X1 inactive · K1 cash sale
for(const [n,code,own,o={}] of [[1,'A1','ravi'],[2,'A2','ravi',{lat:21.2}],[3,'B1','amit'],[4,'O1'],[5,'G1','old'],[6,'X1','ravi',{off:1}],[7,'K1',null,{cash:1}]]){
  await db.query(`insert into lwb_customer_master(id,customer_code,customer_name,area,is_active,is_cash_sale,geo_lat,geo_lng) values($1,$2,$3,'VARACHHA',$4,$5,$6,$7)`,
    [C(n),code,'SHOP '+code,!o.off,!!o.cash,o.lat||null,o.lat?72.8:null]);
  if(own)await db.query('insert into lwb_party_salesman values($1,$2)',[C(n),ids[own]]);
}
await db.exec(await read('lwb_task_management_setup.sql'));
await db.exec(await read('lwb_party_loc_confirm_setup.sql'));
const setup=await read('lwb_party_shop_task_setup.sql');
await db.exec(setup); await db.exec(setup);   // safe to run again
await db.exec(await read('lwb_party_shop_saved_setup.sql'));
{const g=await read('lwb_party_pan_optional_location_setup.sql'); await db.exec(g.match(/CREATE OR REPLACE FUNCTION public\.lwb_check_party_geo[\s\S]*?\$fn\$;/)[0])}
const placeSql=await read('lwb_party_place_setup.sql'); await db.exec(placeSql); await db.exec(placeSql);
const pickupSql=await read('lwb_party_shop_pickup_setup.sql'); await db.exec(pickupSql); await db.exec(pickupSql);
const as=k=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[k]||'']);
const call=async(q,a=[])=>{await db.exec('SET ROLE authenticated');try{return (await db.query(q,a)).rows}finally{await db.exec('RESET ROLE')}};
const party=async n=>(await db.query('select * from lwb_customer_master where id=$1',[C(n)])).rows[0];
const path=(who,n,f='front-abcdef12')=>`${ids[who]}/party-${C(n)}/${f}.jpg`;
const upload=async(who,n,f)=>{await as(who);await call("insert into storage.objects values('lwb-delivery-pod',$1)",[path(who,n,f)]);return path(who,n,f)};
const save=(n,lat,lng,acc,photo,lm=null)=>call('select lwb_party_shop_save($1,$2,$3,$4,$5,$6) r',[C(n),lat,lng,acc,photo,lm]).then(r=>r[0].r);
const pend=()=>call('select customer_code c,need_loc l,need_photo p from lwb_party_shop_pending()').then(r=>r.map(x=>x.c+(x.l?'L':'')+(x.p?'P':'')).sort());
const tasks=async()=>(await db.query("select u.full_name who,t.status,t.title,t.due_date-lwb_task_today() d from lwb_tasks t join user_profiles u on u.id=t.assigned_to where auto_key='PARTY_SHOP' order by t.id")).rows;
const bells=async(who,type)=>(await db.query('select * from erp_notifications where user_id=$1 and notification_type=$2 order by id',[ids[who],type])).rows;

test('Setup gives no task by itself; lists show only own parties', async()=>{
  assert.equal((await tasks()).length,0);
  await as('ravi'); assert.deepEqual(await pend(),['A1LP','A2P']);
  await as('head'); assert.deepEqual(await pend(),['A1LP','A2P','B1LP','G1LP','O1LP']);
  await as('acc'); assert.deepEqual(await pend(),[]);
  await as('drv'); assert.deepEqual(await pend(),[]);
});

test('Give task: one per salesman, due in 7 days, pressed again gives nothing; only Admin / Sales Head', async()=>{
  await as('ravi'); await assert.rejects(call('select lwb_party_shop_tasks_give()'),/Admin or Sales Head required/);
  await as('head');
  assert.deepEqual((await call('select lwb_party_shop_tasks_give() r'))[0].r,{given:3,skipped:0});
  assert.deepEqual((await call('select lwb_party_shop_tasks_give() r'))[0].r,{given:0,skipped:3});
  assert.deepEqual((await tasks()).map(t=>[t.who,t.status,t.title,t.d]),[['amit','OPEN','📍 Save shop location + photo of 1 party',7],['head','OPEN','📍 Save shop location + photo of 2 parties',7],['ravi','OPEN','📍 Save shop location + photo of 2 parties',7]]);
  assert.equal((await bells('ravi','TASK_NEW')).length,1);
});

test('Photo upload: only own folder, own party', async()=>{
  await as('ravi');
  await assert.rejects(call("insert into storage.objects values('lwb-delivery-pod',$1)",[path('ravi',3)]),/row-level security/);
  await assert.rejects(call("insert into storage.objects values('lwb-delivery-pod',$1)",[path('amit',1)]),/row-level security/);
  await as('drv');
  await assert.rejects(call("insert into storage.objects values('lwb-delivery-pod',$1)",[path('drv',1)]),/row-level security/);
});

test('Save refuses: another salesman, weak or missing GPS, godown, missing photo', async()=>{
  const ph=await upload('ravi',1);
  await assert.rejects(save(3,21.3,72.9,10,ph),/not found in your list/);
  await assert.rejects(save(1,null,null,null,ph),/Pin the shop location first/);
  await assert.rejects(save(1,21.3,72.9,101,ph),/not exact enough/);
  await assert.rejects(save(1,21.3,72.9,null,ph),/not exact enough/);
  await assert.rejects(save(1,21.0005,72.0005,10,ph),/at our godown/);
  await assert.rejects(save(1,21.3,72.9,10,null),/Take a photo/);
  await assert.rejects(save(1,21.3,72.9,10,path('ravi',1,'front-zzzzzzzz')),/not uploaded/);
  await assert.rejects(save(1,21.3,72.9,10,path('ravi',2)),/Wrong photo/);
  assert.equal((await party(1)).geo_lat,null);
  await as('acc'); await assert.rejects(save(1,21.3,72.9,10,ph),/Only Admin/);
});

test('Salesman save: waits for the Sales Head check, party leaves the list; one unread bell for many shops', async()=>{
  await as('ravi');
  const r=await save(1,21.3,72.9,12,path('ravi',1),'near temple');
  assert.equal(r.status,'PENDING'); assert.equal(r.pending,1);
  const p=await party(1);
  assert.equal(p.geo_by,ids.ravi); assert.equal(p.shop_photo2,path('ravi',1)); assert.equal(p.landmark,'near temple');
  assert.deepEqual(await pend(),['A2P']);
  await assert.rejects(save(1,21.3,72.9,12,path('ravi',1)),/already saved/);
  const phB=await upload('amit',3); await save(3,21.31,72.91,9,phB);
  assert.equal((await bells('head','PARTY_LOC_CHECK')).length,1);
  await as('head');
  const L=(await call('select lwb_party_loc_list() l'))[0].l;
  assert.deepEqual(L.map(x=>[x.party,x.by,x.by_sales]).sort(),[['SHOP A1','ravi',true],['SHOP B1','amit',true]]);
});

test('Only the photo missing: saved location stays; task closes when the list is empty', async()=>{
  const ph=await upload('ravi',2), before=await party(2);
  await save(2,21.9,72.1,5,ph);
  const p=await party(2);
  assert.equal(p.geo_lat,before.geo_lat); assert.equal(p.geo_status,before.geo_status); assert.equal(p.shop_photo2,ph);
  assert.ok((await tasks()).filter(t=>t.who!=='head').every(t=>t.status==='DONE'));
  assert.equal((await bells('head','TASK_DONE')).length,2);
});

test('Driver at a shop saved by a salesman: not asked again, never moves the pin, may open the photo', async()=>{
  const id=(await db.query("insert into orders(order_no,customer_name) values('LXY-1','Shop A1') returning id")).rows[0].id;
  await db.query("insert into lwb_dtrip(driver_id,status,stops) values($1,'STARTED',$2)",[ids.drv,[id]]);
  await as('drv');
  assert.deepEqual((await call('select lwb_dtrip_loc_todo() t'))[0].t,[]);
  const r=(await call('select lwb_driver_reached($1,21.32,72.92,10) r',[id]))[0].r;
  assert.equal(r.pinned,false); assert.ok(r.far_m>500); assert.equal((await party(1)).geo_lat,21.3);
  const seen=(await call('select name from storage.objects')).map(x=>x.name);
  assert.deepEqual(seen,[path('ravi',1)]);
});

test('Reject: party is back in his list and he gets a message with the reason; Admin save is confirmed at once', async()=>{
  await as('head');
  await call('select lwb_party_loc_decide($1,false,$2)',[C(1),'photo is not the shop']);
  const b=await bells('ravi','PARTY_SHOP_REDO');
  assert.equal(b.length,1); assert.match(b[0].message,/SHOP A1 were not accepted\. Reason: photo is not the shop\./);
  await as('ravi'); assert.deepEqual(await pend(),['A1LP']);
  const ph=await upload('admin',4);
  assert.equal((await save(4,21.4,72.7,8,ph)).status,'CONFIRMED');
});

test('Progress: Sales Head sees every salesman + the own row of the Sales Head (parties with no salesman); a salesman only himself', async()=>{
  await as('head');
  const r=await call('select * from lwb_party_shop_progress()');
  assert.deepEqual(r.map(x=>[x.person_name,x.total,x.pending,x.to_confirm,x.done_today]),[['head (Sales Head)',2,1,0,1],['ravi',2,1,0,1],['amit',1,0,1,1]]);
  await as('ravi'); assert.deepEqual((await call('select person_name n from lwb_party_shop_progress()')).map(x=>x.n),['ravi']);
  await as('drv'); assert.equal((await call('select * from lwb_party_shop_progress()')).length,0);
});

test('Saved shops: status, who and reason; a salesman sees only his own parties and their photos', async()=>{
  const list=async()=>(await call('select lwb_party_shop_saved() l'))[0].l;
  await as('head');
  let L=await list(); const by=n=>L.find(x=>x.party===n);
  assert.equal(L[0].status,'WAITING');
  assert.deepEqual([by('SHOP B1').status,by('SHOP B1').by,by('SHOP B1').ok_by],['WAITING','amit',null]);
  assert.deepEqual([by('SHOP A1').status,by('SHOP A1').reason,by('SHOP A1').shop_photo2],['REJECTED','photo is not the shop',path('ravi',1)]);
  await call('select lwb_party_loc_decide($1,true)',[C(3)]); L=await list();
  assert.deepEqual([by('SHOP B1').status,by('SHOP B1').ok_by],['CONFIRMED','head']);
  assert.deepEqual([by('SHOP B1').done,by('SHOP B1').today,by('SHOP A1').done,by('SHOP A1').today],[true,true,false,false]);
  // Undo: back to waiting, nothing removed; only Admin / Sales Head; then it can be confirmed again
  await as('amit'); await assert.rejects(call('select lwb_party_loc_undo($1)',[C(3)]),/Admin or Sales Head only/);
  await as('admin'); await call('select lwb_party_loc_undo($1)',[C(3)]);
  const p=await party(3); assert.deepEqual([p.geo_status,p.geo_ok_by,p.geo_by,p.geo_lat,p.shop_photo2],['PENDING',null,ids.amit,21.31,path('amit',3)]);
  await assert.rejects(call('select lwb_party_loc_undo($1)',[C(3)]),/not confirmed/);
  await call('select lwb_party_loc_decide($1,true)',[C(3)]);
  await as('amit'); assert.deepEqual((await list()).map(x=>x.party),['SHOP B1']);
  assert.deepEqual((await call('select name from storage.objects')).map(x=>x.name),[path('amit',3)]);
  await as('acc'); assert.deepEqual(await list(),[]);
  await as('drv'); assert.deepEqual(await list(),[]);
});

test('Driver location: not asked to confirm, not in Saved shops, still pending for the salesman, who replaces it', async()=>{
  const list=async()=>(await call('select lwb_party_shop_saved() l'))[0].l, waiting=async()=>(await call('select lwb_party_loc_list() l'))[0].l;
  await db.query("insert into lwb_customer_master(id,customer_code,customer_name,area) values($1,'D1','SHOP D1','VARACHHA')",[C(8)]);
  await db.query('insert into lwb_party_salesman values($1,$2)',[C(8),ids.amit]);
  const id=(await db.query("insert into orders(order_no,customer_name) values('LXY-8','SHOP D1') returning id")).rows[0].id;
  await db.query("insert into lwb_dtrip(driver_id,status,stops) values($1,'STARTED',$2)",[ids.drv,[id]]);
  const n=(await bells('head','PARTY_LOC_CHECK')).length;
  await as('drv'); assert.equal((await call('select lwb_driver_reached($1,21.5,72.6,10) r',[id]))[0].r.pinned,true);
  await db.query("update lwb_customer_master set shop_photo='drv.jpg' where id=$1",[C(8)]);
  for(const st of ['PENDING','CONFIRMED']){   // also a driver pin confirmed before this change
    await db.query('update lwb_customer_master set geo_status=$2 where id=$1',[C(8),st]);
    await as('head');
    assert.equal((await waiting()).length,0); assert.ok(!(await list()).some(x=>x.party==='SHOP D1'));
    assert.equal((await call('select * from lwb_party_shop_progress()')).find(x=>x.person_name==='amit').to_confirm,0);
    await as('amit'); assert.deepEqual(await pend(),['D1LP']);
  }
  assert.equal((await bells('head','PARTY_LOC_CHECK')).length,n);
  assert.equal((await party(8)).geo_lat,21.5,'the driver keeps his pin until then');
  const ph=await upload('amit',8);
  assert.equal((await save(8,21.51,72.61,9,ph)).status,'PENDING');
  const p=await party(8); assert.deepEqual([p.geo_lat,p.geo_by,p.shop_photo2],[21.51,ids.amit,ph]);
  await as('drv'); assert.equal((await call('select lwb_driver_reached($1,21.5,72.6,10) r',[id]))[0].r.pinned,false);
  await as('head'); assert.deepEqual((await waiting()).map(x=>x.party),['SHOP D1']);
  assert.equal((await list()).find(x=>x.party==='SHOP D1').status,'WAITING');
});

test('Undo of an office location keeps it in the check list', async()=>{
  await as('admin'); await call('select lwb_party_loc_undo($1)',[C(4)]);
  assert.ok((await call('select lwb_party_loc_list() l'))[0].l.some(x=>x.party==='SHOP O1'));
});

test('Send back: a confirmed shop returns to Pending, its salesman gets one task with the reason; saving closes it', async()=>{
  const redo=async()=>(await db.query("select u.full_name who,t.status,t.title,t.details,t.due_date-lwb_task_today() d from lwb_tasks t join user_profiles u on u.id=t.assigned_to where auto_key=$1 order by t.id",['PARTY_SHOP_REDO:'+C(3)])).rows;
  assert.equal((await party(3)).geo_status,'CONFIRMED');
  await as('amit'); await assert.rejects(call('select lwb_party_loc_send_back($1,$2)',[C(3),'x']),/Admin or Sales Head only/);
  await as('head');
  const r=(await call('select lwb_party_loc_send_back($1,$2) r',[C(3),'wrong shop']))[0].r;
  assert.deepEqual([r.status,r.to],['REJECTED','amit']);
  const p=await party(3); assert.deepEqual([p.geo_lat,p.shop_photo2],[null,null]);
  let t=await redo(); assert.equal(t.length,1);
  assert.deepEqual([t[0].who,t[0].status,t[0].title,t[0].d],['amit','OPEN','📍 Save the shop again: SHOP B1',2]); assert.match(t[0].details,/Reason: wrong shop\./);
  assert.equal((await bells('amit','PARTY_SHOP_REDO')).filter(b=>!b.is_read).length,1);
  assert.equal((await call('select lwb_party_shop_saved() l'))[0].l.find(x=>x.party==='SHOP B1').reason,'wrong shop');
  await assert.rejects(call('select lwb_party_loc_send_back($1)',[C(3)]),/already back/);
  // the party moves to another salesman: the task goes along
  await db.query('update lwb_party_salesman set salesman_id=$2 where customer_id=$1',[C(3),ids.ravi]); assert.equal((await redo())[0].who,'ravi');
  await as('ravi'); assert.ok((await pend()).includes('B1LP'));
  await save(3,21.33,72.93,8,await upload('ravi',3,'front-newphoto1'));
  t=await redo(); assert.deepEqual(t.map(x=>x.status),['DONE']);
  assert.equal((await bells('amit','PARTY_SHOP_REDO')).filter(b=>!b.is_read).length,0);
});

test('Send back of a shop with no salesman: task to the Sales Head, back in Pending', async()=>{
  await as('head');
  assert.equal((await call('select lwb_party_loc_send_back($1) r',[C(4)]))[0].r.to,'head');
  assert.ok((await pend()).includes('O1LP'));
});

test('No salesman: the Sales Head who makes its POs owns it and gets the task', async()=>{
  const h2=U(8); await db.query("insert into user_profiles values($1,'head2','manager',true)",[h2]);
  await db.query('insert into lwb_salesmen values($1,$2),($3,$2)',[ids.ravi,ids.head,ids.amit]);
  await db.query("insert into lwb_customer_master(id,customer_code,customer_name,area) values($1,'H2','SHOP H2','VARACHHA')",[C(9)]);
  const own=async()=>Object.fromEntries((await db.query('select customer_code c,owner_name o from lwb_party_shop_base()')).rows.map(x=>[x.c,x.o]));
  let o=await own(); assert.equal(o.H2,'head'); assert.equal(o.G1,'head','inactive salesman'); assert.equal(o.A1,'ravi');
  await db.query("insert into orders(order_no,customer_name,created_by) values('LXY-20','Shop h2',$1)",[h2]);
  assert.equal((await own()).H2,'head2');
  await as('head'); await call('select lwb_party_shop_tasks_give() r');
  const t=(await db.query("select details from lwb_tasks where auto_key='PARTY_SHOP' and assigned_to=$1",[h2])).rows;
  assert.equal(t.length,1); assert.match(t[0].details,/^1 parties with no salesman/);
  assert.ok((await call('select person_name n from lwb_party_shop_progress()')).some(x=>x.n==='head2 (Sales Head)'));
});

test('Self pickup only: not in the list; first delivery PO puts it back with a task for its owner', async()=>{
  const id='20000000-0000-4000-8000-000000000010';
  const redo=async()=>(await db.query("select u.full_name who,t.status,t.title,t.details from lwb_tasks t join user_profiles u on u.id=t.assigned_to where auto_key=$1",['PARTY_SHOP_REDO:'+id])).rows;
  await db.query("insert into lwb_customer_master(id,customer_code,customer_name,area) values($1,'S1','SHOP S1','VARACHHA')",[id]);
  await db.query('insert into lwb_party_salesman values($1,$2)',[id,ids.amit]);
  await as('amit'); assert.ok((await pend()).includes('S1LP'),'no PO yet: in the list');
  assert.equal((await redo()).length,0);
  await db.query("insert into orders(order_no,customer_name,transportation) values('LXY-30','SHOP S1','SELF PICKUP | VEHICLE: GJ05AB1234'),('LXY-31','SHOP S1','SELF PICKUP')");
  await db.query("insert into orders(order_no,customer_name,transportation,status) values('LXY-32','SHOP S1','DELIVERY','cancelled')");
  assert.ok(!(await pend()).includes('S1LP')); assert.equal((await redo()).length,0);
  await db.query("insert into orders(order_no,customer_name,transportation,created_by) values('LXY-33','SHOP S1','DELIVERY',$1)",[ids.head]);
  assert.ok((await pend()).includes('S1LP'));
  let t=await redo(); assert.deepEqual(t.map(x=>[x.who,x.status,x.title]),[['amit','OPEN','📍 Save shop location + photo: SHOP S1']]); assert.match(t[0].details,/LXY-33 is its first delivery/);
  await db.query("insert into orders(order_no,customer_name,transportation) values('LXY-34','SHOP S1','DELIVERY')"); assert.equal((await redo()).length,1);
  const pth=`${ids.amit}/party-${id}/front-abcdef99.jpg`; await call("insert into storage.objects values('lwb-delivery-pod',$1)",[pth]);
  await call('select lwb_party_shop_save($1,21.6,72.5,9,$2)',[id,pth]);
  assert.deepEqual((await redo()).map(x=>x.status),['DONE']);
});

const newParty=async(n,name,own,old)=>{const id='20000000-0000-4000-8000-0000000001'+n;
  await db.query("insert into lwb_customer_master(id,customer_code,customer_name,area,created_at) values($1,$2,$3,'ADAJAN',now()-$4::interval)",[id,'N'+n,name,old||'0']);
  if(own)await db.query('insert into lwb_party_salesman values($1,$2)',[id,ids[own]]);return id};
const place=(id,p,isNew=true)=>call('select lwb_party_place_save($1,$2::jsonb,$3) r',[id,JSON.stringify(p),isNew]).then(r=>r[0].r);
const one=async id=>(await db.query('select * from lwb_customer_master where id=$1',[id])).rows[0];
const redoOf=async id=>(await db.query("select u.full_name who,t.status,t.title from lwb_tasks t join user_profiles u on u.id=t.assigned_to where auto_key=$1 order by t.id",['PARTY_SHOP_REDO:'+id])).rows.map(x=>x.who+' '+x.status+' '+x.title);
const snap=async(who,id,f)=>{const p=`${ids[who]}/party-${id}/front-${f}.jpg`;await as(who);await call("insert into storage.objects values('lwb-delivery-pod',$1)",[p]);return p};

test('New party with location + photo: saved like Shop Location + Photo, no task; a salesman waits for confirm', async()=>{
  const a=await newParty(11,'NEW A','ravi'),ph=await snap('ravi',a,'newphoto11');
  assert.deepEqual(await place(a,{lat:21.21,lng:72.81,acc:12,how:'GPS',photo:ph,landmark:'near temple'}),{ok:true,party:'NEW A',to:null,status:'PENDING'});
  const m=await one(a); assert.equal(m.shop_photo2,ph); assert.equal(m.landmark,'near temple'); assert.equal(m.geo_by,ids.ravi);
  assert.deepEqual(await redoOf(a),[]); assert.ok(!(await pend()).some(x=>x.startsWith('N11')));
  await assert.rejects(place(a,{lat:21.3,lng:72.9,how:'MAP'}),/already saved/);
});

test('New party with something missing: its salesman gets one task for just that; no salesman = Sales Head', async()=>{
  const a=await newParty(12,'NEW B','ravi'); await as('ravi');
  assert.equal((await place(a,{landmark:''})).to,'ravi');
  assert.deepEqual(await redoOf(a),['ravi OPEN 📍 Save shop location + photo: NEW B']);
  const b=await newParty(13,'NEW C'); await as('acc');
  const r=await place(b,{lat:21.22,lng:72.82,how:'MAP'}); assert.equal(r.status,'CONFIRMED'); assert.match(r.to,/head/i);
  assert.match((await redoOf(b))[0],/OPEN 📍 Save shop photo: NEW C/);
  await as('ravi'); await save2(a,'savedlater1'); assert.match((await redoOf(a))[0],/^ravi DONE/);
});
const save2=async(id,f)=>call('select lwb_party_shop_save($1,21.4,72.7,9,$2)',[id,await snap('ravi',id,f)]);

test('New party rules: weak GPS, godown, foreign photo, old party and other roles are refused', async()=>{
  const a=await newParty(14,'NEW D','ravi'); await as('ravi');
  await assert.rejects(place(a,{lat:21.21,lng:72.81,acc:400,how:'GPS'}),/not exact enough/);
  await assert.rejects(place(a,{lat:21.0,lng:72.0,how:'MAP'}),/our godown/);
  await assert.rejects(place(a,{photo:`${ids.amit}/party-${a}/front-abcdefgh.jpg`}),/Wrong photo/);
  await assert.rejects(place(a,{photo:`${ids.ravi}/party-${a}/front-notthere.jpg`}),/not uploaded/);
  await as('drv'); await assert.rejects(place(a,{lat:21.21,lng:72.81,how:'MAP'}),/already saved/);
  await assert.rejects(call("insert into storage.objects values('lwb-delivery-pod',$1)",[`${ids.drv}/party-${a}/front-abcdefgh.jpg`]),/row-level security/);
  const old=await newParty(15,'OLD E',null,'2 days'); await as('acc'); await assert.rejects(place(old,{lat:21.21,lng:72.81,how:'MAP'}),/already saved/);
  await assert.rejects(call("insert into storage.objects values('lwb-delivery-pod',$1)",[`${ids.acc}/party-${old}/front-abcdefgh.jpg`]),/row-level security/);
  await as('amit'); await assert.rejects(place(a,{lat:21.21,lng:72.81,how:'MAP'}),/already saved/,'party of another salesman');
  await snap('acc',await newParty(21,'NEW F'),'accphoto1');
});

test('Only picks up from the godown: no task, not in the list; first delivery PO gives the task', async()=>{
  const a=await newParty(16,'NEW PICK','amit'); await as('amit');
  assert.equal((await place(a,{pickup_only:true})).to,null);
  assert.ok(!(await pend()).some(x=>x.startsWith('N16'))); assert.deepEqual(await redoOf(a),[]);
  await db.query("insert into orders(order_no,customer_name,transportation) values('LXY-60','NEW PICK','DELIVERY')");
  assert.ok((await pend()).includes('N16LP')); assert.deepEqual(await redoOf(a),['amit OPEN 📍 Save shop location + photo: NEW PICK']);
});

test('Party Master edit: Admin changes a saved location or photo; nobody else', async()=>{
  const a=await newParty(17,'EDIT ME','ravi','30 days'); await as('head'); await assert.rejects(place(a,{lat:21.21,lng:72.81,how:'MAP'},false),/Only Admin/);
  await as('admin'); assert.equal((await place(a,{lat:21.21,lng:72.81,how:'MAP'},false)).status,'CONFIRMED');
  const ph=await snap('admin',a,'admphoto1'); await place(a,{photo:ph,landmark:'gate 2'},false);
  let m=await one(a); assert.deepEqual([m.geo_lat,m.shop_photo2,m.landmark],[21.21,ph,'gate 2']);
  await place(a,{lat:21.5,lng:72.5,how:'MAP',landmark:'gate 3'},false); m=await one(a); assert.deepEqual([m.geo_lat,m.shop_photo2,m.landmark,m.geo_status],[21.5,ph,'gate 3','CONFIRMED']);
});

test('Bulk add / Excel: one new party = its own task, many = the one Shop Location list', async()=>{
  await db.query("update lwb_tasks set status='DONE' where auto_key='PARTY_SHOP'");
  const a=await newParty(18,'BULK 1','amit'),b=await newParty(19,'BULK 2','ravi'),c=await newParty(20,'BULK 3','ravi');
  await as('ravi'); await assert.rejects(call('select lwb_party_shop_new_tasks($1)',[[a]]),/required/);
  await as('admin'); assert.equal((await call('select lwb_party_shop_new_tasks($1) n',[[a,b,c]]))[0].n,2);
  assert.equal((await redoOf(a)).length,1); assert.equal((await redoOf(b)).length,0);
  const open=async()=>(await tasks()).filter(t=>t.status==='OPEN'); assert.deepEqual((await open()).map(t=>t.who),['ravi']);
  await call('select lwb_party_shop_new_tasks($1) n',[[b,c]]); assert.equal((await open()).length,1);
});

test('Google Maps link: point from the link or its redirect; other sites are never opened', async()=>{
  const {onRequest,point}=await import('../../functions/api/map-link.js');
  assert.deepEqual(point('https://www.google.com/maps/place/X/@21.1,72.8,17z/data=!3m1!4b1!4m6!3m5!1s0x0!8m2!3d21.2345!4d72.8765'),{lat:21.2345,lng:72.8765});
  assert.deepEqual(point('https://maps.google.com/?q=21.17%2C72.83'),{lat:21.17,lng:72.83});
  assert.deepEqual(point('https://www.google.com/maps/search/21.17,+72.83?entry=tts'),{lat:21.17,lng:72.83});
  assert.equal(point('https://www.google.com/maps/place/Surat'),null);
  const real=globalThis.fetch,seen=[]; let active=true;
  globalThis.fetch=async(u)=>{u=String(u);seen.push(u);
    if(u.includes('/auth/v1/user'))return new Response('{"id":"u1"}'); if(u.includes('user_profiles'))return new Response(JSON.stringify([{active}]));
    if(u==='https://maps.app.goo.gl/ok')return new Response(null,{status:302,headers:{location:'https://www.google.com/maps/place/X/@21.1,72.8,17z/data=!3d21.2!4d72.9'}});
    if(u==='https://maps.app.goo.gl/bad')return new Response(null,{status:302,headers:{location:'https://evil.example/21.1,72.8'}});
    return new Response('page')};
  const get=async(link,jwt='x')=>{const r=await onRequest({request:new Request('https://luxurywristbrand.com/api/map-link?u='+encodeURIComponent(link),{headers:jwt?{authorization:'Bearer '+jwt}:{}})});return [r.status,await r.json()]};
  try{
    assert.deepEqual(await get('https://maps.app.goo.gl/ok'),[200,{lat:21.2,lng:72.9}]);
    assert.equal((await get('https://maps.app.goo.gl/bad'))[0],400); assert.equal((await get('http://169.254.169.254/'))[0],400);
    assert.equal((await get('https://maps.app.goo.gl/none'))[0],422); assert.equal((await get('https://maps.app.goo.gl/ok',''))[0],401);
    active=false; assert.equal((await get('https://maps.app.goo.gl/ok'))[0],403);
    assert.ok(!seen.some(u=>/evil|169\.254/.test(u)));
  }finally{globalThis.fetch=real}
});

test('Search: a self pickup party is found by its own salesman and may be saved now; counts stay', async()=>{
  const pick=()=>call('select customer_code c from lwb_party_shop_pickup()').then(r=>r.map(x=>x.c));
  const a=await newParty(31,'PICK ME (VED ROAD)','ravi','60 days'); await as('ravi');
  assert.ok(!(await pick()).includes('N31'),'still pending, not in both');
  await db.query("insert into orders(order_no,customer_name,transportation) values('LXY-90','PICK ME (VED ROAD)','SELF PICKUP')");
  const before=(await pend()).length;
  assert.ok((await pick()).includes('N31')); assert.ok(!(await pend()).some(x=>x.startsWith('N31')));
  await as('amit'); assert.ok(!(await pick()).includes('N31'),'party of another salesman');
  await as('head'); assert.ok((await pick()).includes('N31'));
  for(const w of ['acc','drv']){await as(w); assert.deepEqual(await pick(),[])}
  await as('ravi'); await save2(a,'pickupsave1');
  assert.ok(!(await pick()).includes('N31')); assert.equal((await pend()).length,before); assert.equal((await one(a)).geo_status,'PENDING');
});

test('Helper: a Godown Manager with the page ticked saves any party, waits for the Sales Head and decides nothing', async()=>{
  const a=await newParty(41,'HELPER SHOP (VED ROAD)','ravi','60 days'), saved=()=>call('select lwb_party_shop_saved() r').then(r=>r[0].r.length);
  await as('head'); const all=await pend(), allSaved=await saved();
  for(const w of ['gm','gm2']){await as(w); assert.deepEqual(await pend(),[]); assert.equal(await saved(),0)}
  await db.query("insert into lwb_user_page_access values($1,'{party-shops.html}')",[ids.gm]);
  await as('gm'); assert.deepEqual(await pend(),all); assert.equal(await saved(),allSaved);
  assert.ok((await call('select * from lwb_party_shop_progress()')).length>1);
  await as('gm2'); assert.deepEqual(await pend(),[],'only the ticked person, not the whole role');
  await assert.rejects(call("insert into storage.objects values('lwb-delivery-pod',$1)",[ids.gm2+'/party-'+a+'/front-helper0001.jpg']));
  await assert.rejects(call('select lwb_party_shop_save($1,21.3,72.9,20,null,null)',[a]),/Only Admin/);
  await as('drv'); assert.deepEqual(await pend(),[],'a driver without the tick');
  await as('gm'); const ph=ids.gm+'/party-'+a+'/front-helper0001.jpg';
  await call("insert into storage.objects values('lwb-delivery-pod',$1)",[ph]);
  await call('select lwb_party_shop_save($1,21.3,72.9,20,$2,null)',[a,ph]);
  const m=await one(a); assert.equal(m.geo_status,'PENDING'); assert.equal(m.geo_by,ids.gm); assert.equal(m.shop_photo2,ph);
  assert.equal((await call('select name from storage.objects where name=$1',[ph])).length,1,'sees the photo');
  await assert.rejects(call('select lwb_party_loc_decide($1,true,null)',[a]),/Admin or Sales Head only/);
  await assert.rejects(call('select lwb_party_loc_send_back($1,null)',[a]),/Admin or Sales Head only/);
  await assert.rejects(call('select lwb_party_shop_tasks_give()'),/Admin or Sales Head/);
  await as('head'); assert.ok((await call('select lwb_party_loc_list() r'))[0].r.some(x=>x.id===a&&x.by_sales&&x.by==='gm'));
  await call('select lwb_party_loc_decide($1,true,null)',[a]); assert.equal((await one(a)).geo_status,'CONFIRMED');
  await db.query('delete from lwb_user_page_access'); await as('gm'); assert.deepEqual(await pend(),[],'tick removed');
});

test('Godown pickup mark: Admin / Sales Head only; old deliveries do not matter, the next delivery brings the party back with a task', async()=>{
  const mark=(ids,on=true)=>call('select lwb_party_shop_pickup_mark($1,$2) n',[ids,on]).then(r=>r[0].n);
  const tab=async id=>(await call('select * from lwb_party_shop_pickup()')).find(x=>x.customer_id===id);
  const po=(no,name,tp)=>db.query('insert into orders(order_no,customer_name,transportation) values($1,$2,$3) returning id',[no,name,tp]).then(r=>r.rows[0].id);
  const a=await newParty(51,'GP ONE','ravi','60 days'),b=await newParty(52,'GP TWO','ravi','60 days'),c=await newParty(53,'GP THREE','amit','60 days');
  await po('LXY-100','GP ONE','DELIVERY'); const old=await po('LXY-101','GP TWO','SELF PICKUP'); await po('LXY-102','GP TWO','DELIVERY');
  const inP=async n=>(await pend()).some(x=>x.startsWith('N'+n));
  for(const w of ['ravi','gm','drv','acc']){await as(w); await assert.rejects(mark([a]),/Admin or Sales Head only/)}
  await as('head'); await assert.rejects(mark([]),/Select a party/);
  assert.ok(await inP(51)&&await inP(52)&&await inP(53));
  const total=async()=>(await call('select * from lwb_party_shop_progress()')).reduce((s,x)=>s+x.pending,0),t0=await total();
  assert.equal(await mark([a,b,c]),3);
  assert.ok(!await inP(51)&&!await inP(52)&&!await inP(53)); assert.equal(await total(),t0-3,'pending counts');
  const m=await tab(a); assert.deepEqual([m.marked,m.marked_by,m.owner_name],[true,'head','ravi']); assert.ok(m.marked_at);
  await as('amit'); assert.ok(!await tab(a),'own parties only'); assert.ok(await tab(c));
  // a PO with no transport yet, or a self pickup, changes nothing; then a delivery
  await po('LXY-103','GP ONE',null); const p2=await po('LXY-104','GP ONE','SELF PICKUP');
  await as('ravi'); assert.ok(!await inP(51)); assert.deepEqual(await redoOf(a),[]);
  await db.query("update orders set transportation='DELIVERY' where id=$1",[p2]);
  assert.ok(await inP(51)); assert.deepEqual(await redoOf(a),['ravi OPEN 📍 Save shop location + photo: GP ONE']);
  await db.query("update orders set transportation='DIRECT VEHICLE' where id=$1",[p2]); await po('LXY-105','GP ONE','DELIVERY');
  assert.equal((await bells('ravi','TASK_NEW')).filter(x=>x.ref_id===a).length,1,'one message only');
  // an older PO changed to a delivery after the mark counts too
  await db.query("update orders set transportation='DELIVERY' where id=$1",[old]);
  assert.ok(await inP(52)); assert.deepEqual((await redoOf(b)).at(-1),'ravi OPEN 📍 Save shop location + photo: GP TWO');
  // marked again: out from now, and its open task closes
  await as('head'); assert.equal(await mark([a]),1); assert.ok(!await inP(51)); assert.match((await redoOf(a))[0],/ DONE /);
  // undo
  assert.equal(await mark([a,c],false),2); assert.ok(await inP(51)&&await inP(53));
  assert.deepEqual([(await one(a)).pickup_at,(await one(a)).pickup_by],[null,null]);
});

test('Godown pickup mark: a driver pin does not keep the party pending; a saved shop cannot be marked', async()=>{
  const a=await newParty(54,'GP PIN','ravi','60 days'),b=await newParty(55,'GP SAVED','ravi','60 days');
  await as('drv'); await db.query('update lwb_customer_master set geo_lat=21.5,geo_lng=72.6 where id=$1',[a]);
  await as('ravi'); await save2(b,'gpsaved001');
  await as('head'); assert.ok((await pend()).includes('N54LP'));
  assert.equal((await call('select lwb_party_shop_pickup_mark($1,true) n',[[a,b]]))[0].n,1);
  assert.ok(!(await pend()).some(x=>x.startsWith('N54'))); assert.equal((await one(a)).geo_lat,21.5,'the pin stays for the driver');
  assert.ok((await call('select lwb_party_shop_saved() r'))[0].r.some(x=>x.id===b));
});

test('Helper driver: saves any party, waits for the Sales Head; other drivers unchanged; saved shops stay when the tick goes', async()=>{
  await db.query("insert into user_profiles values($1,'diken','driver',true)",[U('c')]); ids.dk=U('c');
  const a=await newParty(61,'DK SHOP','ravi','60 days'),b=await newParty(62,'DK TRIP','ravi','60 days'),c=await newParty(63,'OTHER DRV','ravi','60 days'),has=async n=>(await pend()).some(x=>x.startsWith('N'+n));
  await as('head'); const all=await pend();
  await as('dk'); assert.deepEqual(await pend(),[]);
  await db.query("insert into lwb_user_page_access values($1,'{party-shops.html}')",[ids.dk]); assert.deepEqual(await pend(),all);
  await as('drv'); assert.deepEqual(await pend(),[],'only the ticked driver');
  const ph=await snap('dk',a,'dkphoto001'); await call('select lwb_party_shop_save($1,21.3,72.9,20,$2,null)',[a,ph]);
  assert.deepEqual([(await one(a)).geo_status,(await one(a)).geo_by],['PENDING',ids.dk]); assert.ok(!await has(61));
  await assert.rejects(call('select lwb_party_loc_decide($1,true,null)',[a]),/Admin or Sales Head only/);
  await assert.rejects(call('select lwb_party_shop_pickup_mark($1,true)',[[b]]),/Admin or Sales Head only/);
  // his own trip, and another driver's trip
  for(const [who,n,id] of [['dk','DK TRIP',b],['drv','OTHER DRV',c]]){
    const o=(await db.query('insert into orders(order_no,customer_name) values($1,$2) returning id',['LXY-2'+who,n])).rows[0].id;
    await db.query("insert into lwb_dtrip(driver_id,status,stops) values($1,'STARTED',$2)",[ids[who],[o]]);
    await as(who); await call('select lwb_driver_reached($1,21.6,72.6,10)',[o]); assert.equal((await one(id)).geo_by,ids[who]);
  }
  await as('head'); const L=(await call('select lwb_party_loc_list() r'))[0].r.map(x=>x.party);
  assert.ok(L.includes('DK SHOP')&&L.includes('DK TRIP')&&!L.includes('OTHER DRV'));
  assert.ok(await has(63),'a normal driver pin still leaves the party pending');
  await call('select lwb_party_loc_decide($1,true,null)',[a]);
  await db.query('delete from lwb_user_page_access'); assert.ok(!await has(61),'stays saved'); await as('dk'); assert.deepEqual(await pend(),[]);
});

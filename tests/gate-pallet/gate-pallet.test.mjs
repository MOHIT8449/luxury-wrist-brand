import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_gate_pallet_setup.sql (+ gate pass and pallet / sheet setups) on a tiny copy of the tables they read.
const db=new PGlite();
const U=n=>'00000000-0000-4000-8000-00000000000'+n;
const admin=U(1),head=U(2),gm1=U(3),gm2=U(4),gm3=U(5),acc=U(6);
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean,mobile text);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,status text,customer_name text,created_by uuid,updated_at timestamptz default now(),order_date timestamptz default now(),transportation text);
CREATE TABLE auth.users(id uuid primary key,email text);
CREATE TABLE public.lwb_customer_master(customer_name text,is_active boolean);
CREATE TABLE public.order_items(id uuid default gen_random_uuid() primary key,order_id uuid,sku_name text,loaded_qty numeric);
CREATE TABLE public.dispatch_assignments(id serial primary key,order_id uuid,assigned_at timestamptz default now(),loading_completed_at timestamptz,
  vehicle_no text,driver_name text,driver_mobile text,loading_manager_id uuid,loaded_from text);
CREATE TABLE public.lwb_tally_invoices(order_id uuid primary key,invoice_no text,entered_at timestamptz default now(),updated_at timestamptz);
CREATE TABLE public.erp_notifications(id serial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,ref_type text,ref_id text,is_read boolean default false,created_at timestamptz default now());
CREATE TABLE public.lwb_driver_delivery_returns(id uuid default gen_random_uuid() primary key,order_id uuid,driver_user_id uuid,status text,total_return_amount numeric default 0,
  created_at timestamptz default now(),goods_received_at timestamptz,goods_received_by uuid,goods_received_note text);
CREATE TABLE public.lwb_driver_delivery_return_items(id uuid default gen_random_uuid() primary key,return_id uuid,sku_name text,reason text,qty_cases numeric);
CREATE TABLE public.lwb_goods_inward(id uuid default gen_random_uuid() primary key,invoice_no text,supplier_name text,vehicle_no text,received_date date,
  time_in timestamptz,time_out timestamptz,godown_user_id uuid,created_at timestamptz default now());
CREATE TABLE public.lwb_goods_inward_items(inward_id uuid,cases numeric);
CREATE TABLE public.lwb_purchase_checks(id uuid default gen_random_uuid() primary key,inward_id uuid unique,has_damage boolean,created_at timestamptz default now(),updated_at timestamptz default now(),created_by uuid,updated_by uuid);
CREATE TABLE public.lwb_purchase_check_items(check_id uuid,issue text,cases int,pcs int,pcs_per_case int);
CREATE TABLE public.lwb_documents(id serial);
CREATE FUNCTION public.lwb_purchase_todo(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id=p AND c.has_damage) THEN 'PHOTO' ELSE '' END $$;
-- same lines as the live functions that the setup patches
CREATE FUNCTION public.lwb_gm_bell_ok(p_user uuid, p_type text, p_order uuid, p_ref_type text, p_ref_id text, p_title text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE t text := upper(regexp_replace(coalesce(p_type,''), '^CC_', ''));
BEGIN
  IF p_user IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_user AND lower(btrim(p.role)) = 'warehouse') THEN
    RETURN true;
  END IF;
  IF t LIKE 'TASK\\_%' OR t IN ('CHAT_MSG','ANNOUNCEMENT') OR t LIKE 'LABOUR\\_%' THEN RETURN true; END IF;
  IF t IN ('PURCHASE_ARRIVED','DELIVERY_RETURN_RECEIVE') THEN RETURN p_title IS DISTINCT FROM 'nobody'; END IF;
  RETURN false;
END;
$fn$;
CREATE FUNCTION public.lwb_gm_bell_filter() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN IF NOT public.lwb_gm_bell_ok(NEW.user_id, NEW.notification_type, NEW.order_id, NEW.ref_type, NEW.ref_id, NEW.title) THEN RETURN NULL; END IF; RETURN NEW; END $fn$;
CREATE TRIGGER trg_lwb_gm_bell_filter BEFORE INSERT ON public.erp_notifications FOR EACH ROW EXECUTE FUNCTION public.lwb_gm_bell_filter();
CREATE FUNCTION public.lwb_receive_return_goods3(p_return_id uuid, p_lines jsonb DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_role text; v_gm uuid;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  SELECT a.loading_manager_id INTO v_gm FROM public.dispatch_assignments a JOIN public.lwb_driver_delivery_returns r ON r.order_id = a.order_id WHERE r.id = p_return_id LIMIT 1;
  IF v_role = 'warehouse' AND v_gm IS NOT NULL AND v_gm <> auth.uid() THEN
    RAISE EXCEPTION 'This vehicle was given to another Godown Manager';
  END IF;
  UPDATE public.lwb_driver_delivery_returns SET goods_received_at = now(), goods_received_by = auth.uid(), goods_received_note = 'Checked by Godown Manager' WHERE id = p_return_id;
  RETURN jsonb_build_object('status','RECEIVED');
END;
$fn$;
`);
const file=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(await file('lwb_po_out_for_delivery_setup.sql'));
await db.exec(await file('lwb_gate_pass_setup.sql'));
await db.exec(await file('lwb_sheet_pallet_setup.sql'));
await db.exec(await file('lwb_order_sheet_pallet_setup.sql'));
await db.exec(await file('lwb_order_sp_return_setup.sql'));
const sql=await file('lwb_gate_pallet_setup.sql');
await db.exec(sql);await db.exec(sql); // safe to run again
await db.query(`insert into user_profiles values($1,'MOHIT','admin',true,'9000000001'),($2,'VISHAL','manager',true,null),
  ($3,'RAMESH','warehouse',true,'9000000003'),($4,'SURESH','warehouse',true,null),($5,'MAHESH','warehouse',true,null),($6,'YOGESH','accounts',true,null)`,[admin,head,gm1,gm2,gm3,acc]);
await db.query("insert into lwb_customer_master values('KHANA ENTERPRISE',true),('KANHA TRADING',true)");
const as=u=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
const one=async(q,p)=>(await db.query(q,p)).rows[0];
const board=async()=>(await one('select lwb_gate_pallet_board(30) b')).b;
const bal=async party=>(await board()).parties.find(x=>x.party===party);
const today=(await one("select (now() at time zone 'Asia/Kolkata')::date::text d")).d;

// two POs on one vehicle went out today: KHANA 20 pallets, KANHA 4 pallets + 10 sheets; one PO without pallets
const ids=(await db.query(`insert into orders(order_no,status,customer_name,created_by) values
  ('LXY-1','loaded','KHANA ENTERPRISE',$1),('LXY-2','loaded','KANHA TRADING',$1),('LXY-3','loaded','RAM STORES',$1),('LXY-4','loaded','KHANA ENTERPRISE',$1) returning id`,[head])).rows.map(r=>r.id);
await as(admin);
await db.query('select lwb_set_order_sp($1,20,0,0,0)',[ids[0]]);
await db.query('select lwb_set_order_sp($1,4,10,0,0)',[ids[1]]);
await db.query('select lwb_set_order_sp($1,6,0,0,0)',[ids[3]]);
for(const i of ids.slice(0,3))await db.query("insert into dispatch_assignments(order_id,vehicle_no,driver_name,driver_mobile) values($1,'GJ-05 AB 1234','BEJNATH','9000000009')",[i]);
await db.query("insert into lwb_po_out_delivery(order_id,out_by,out_by_name) select unnest($1::uuid[]),$2,'X'",[ids.slice(0,3),admin]);
// gm1 holds today's gate duty
await as(admin);await db.query('select lwb_gate_assign($1)',[gm1]);

test('board: trip with pallets, vehicle account, party balance, waiting PO pallets', async()=>{
  await as(gm1);
  const b=await board();
  assert.equal(b.can_check,true);
  assert.equal(b.trips.length,1);
  const t=b.trips[0];
  assert.equal(t.vehicle_no,'GJ05AB1234');assert.equal(t.gp,24);assert.equal(t.gs,10);assert.equal(t.check,null);
  assert.equal(t.pos.length,3);
  assert.deepEqual(b.vehicles.map(v=>[v.vehicle_no,v.open,v.open_p]),[['GJ05AB1234',1,24]]);
  assert.equal((await bal('KHANA ENTERPRISE')).p,26);
  assert.deepEqual(b.wait.map(w=>w.p),[6]);
  await as(gm2);assert.equal((await board()).can_check,false);
});

test('gate holder approves the return count: PO, ledger, register, bell to heads', async()=>{
  await as(gm2);
  await assert.rejects(db.query('select lwb_gate_pallet_check($1)',[{day:today,vehicle:'GJ05AB1234',lines:[{order_id:ids[0],p:12}]}]),/gate duty holder/);
  await as(gm1);
  await assert.rejects(db.query('select lwb_gate_pallet_check($1)',[{day:today,vehicle:'GJ05AB1234',lines:[{order_id:ids[3],p:1}]}]),/not on this vehicle/);
  await assert.rejects(db.query('select lwb_gate_pallet_check($1)',[{day:today,vehicle:'GJ05AB1234',lines:[{order_id:ids[0],p:1000}]}]),/0 to 999/);
  const r=(await one('select lwb_gate_pallet_check($1) r',[{day:today,vehicle:'gj05ab1234',lines:[{order_id:ids[0],p:12},{order_id:ids[1],p:4,s:10},{order_id:ids[2],p:2}],note:'ok'}])).r;
  assert.deepEqual([r.gp,r.bp,r.gs,r.bs,r.recount],[24,18,10,10,false]);
  assert.equal((await bal('KHANA ENTERPRISE')).p,14); // 20+6 given, 12 back
  assert.equal((await bal('KANHA TRADING')),undefined); // all back
  assert.equal((await bal('RAM STORES')).p,-2); // gave old pallets back
  const e=await one("select vehicle_no,note from lwb_sp_entries where order_id=$1 and source='ORDER_RETURN'",[ids[0]]);
  assert.deepEqual(e,{vehicle_no:'GJ05AB1234',note:'Returned · gate check'});
  assert.equal((await one("select count(*)::int n from lwb_gate_log where kind='PALLET_IN'")).n,1);
  assert.equal((await one("select count(*)::int n from erp_notifications where notification_type='GATE_PALLET'")).n,2);
  const b=await board();
  assert.equal(b.trips[0].check.bp,18);assert.equal(b.vehicles[0].open,0);
  // re-count same day by the holder is fine
  const r2=(await one('select lwb_gate_pallet_check($1) r',[{day:today,vehicle:'GJ05AB1234',lines:[{order_id:ids[0],p:20},{order_id:ids[1],p:4,s:10},{order_id:ids[2],p:0}]}])).r;
  assert.equal(r2.recount,true);assert.equal(r2.bp,24);
  assert.equal((await bal('KHANA ENTERPRISE')).p,6);
  assert.equal((await one("select count(*)::int n from lwb_gate_pallet_checks")).n,1);
});

test('party own vehicle: gate writes with photo, Sales Head verifies, then balance goes down', async()=>{
  await as(gm1);
  await assert.rejects(db.query('select lwb_gate_pallet_in_add($1)',[{party:'KHANA ENTERPRISE',pallets:3}]),/photo/);
  await assert.rejects(db.query('select lwb_gate_pallet_in_add($1)',[{party:'KHANA ENTERPRISE',pallets:3,photos:[gm2+'/x.jpg']}]),/not valid/);
  await assert.rejects(db.query('select lwb_gate_pallet_in_add($1)',[{party:'',pallets:3,photos:[gm1+'/x.jpg']}]),/Pick the party/);
  const id=(await one('select lwb_gate_pallet_in_add($1) id',[{party:'KHANA ENTERPRISE',vehicle:'gj01 zz 1',pallets:5,sheets:20,photos:[gm1+'/a.jpg'],note:'own tempo'}])).id;
  assert.equal((await bal('KHANA ENTERPRISE')).p,6); // not yet
  let b=await board();assert.equal(b.ins[0].status,'PENDING');assert.equal(b.can_verify,false);
  assert.ok(b.names.includes('KANHA TRADING'));
  await assert.rejects(db.query('select lwb_gate_pallet_in_verify($1,true)',[id]),/Sales Head or Admin/);
  await as(head);
  await assert.rejects(db.query('select lwb_gate_pallet_in_verify($1,false,null)',[id]),/why/);
  await db.query('select lwb_gate_pallet_in_verify($1,true,null)',[id]);
  assert.deepEqual(await bal('KHANA ENTERPRISE'),{...(await bal('KHANA ENTERPRISE')),p:1,s:-20});
  await assert.rejects(db.query('select lwb_gate_pallet_in_verify($1,true,null)',[id]),/Already verified/);
  // rejected = no ledger row, holder gets a bell
  await as(gm1);
  const id2=(await one('select lwb_gate_pallet_in_add($1) id',[{party:'KANHA TRADING',pallets:2,photos:[gm1+'/b.jpg']}])).id;
  await as(admin);
  await db.query("select lwb_gate_pallet_in_verify($1,false,'Only 1 pallet in photo')",[id2]);
  assert.equal((await one("select count(*)::int n from lwb_sp_entries where source='GATE_IN'")).n,1);
  assert.equal((await one("select count(*)::int n from erp_notifications where notification_type='GATE_PALLET_IN' and user_id=$1 and title like 'Pallet return not OK%'",[gm1])).n,1);
});

test('older check: only Admin may change; salesman cannot see the board', async()=>{
  await db.query("update lwb_gate_pallet_checks set check_day=check_day-1");
  await as(gm1);
  await assert.rejects(db.query('select lwb_gate_pallet_check($1)',[{day:today,vehicle:'GJ05AB1234',lines:[{order_id:ids[0],p:1}]}]),/Only Admin/);
  await as(admin);
  await db.query('select lwb_gate_pallet_check($1)',[{day:today,vehicle:'GJ05AB1234',lines:[{order_id:ids[0],p:19}]}]);
  await db.query("insert into user_profiles values('00000000-0000-4000-8000-000000000009','S','sales',true,null)");
  await as('00000000-0000-4000-8000-000000000009');
  await assert.rejects(db.query('select lwb_gate_pallet_board(30)'),/only/);
  await assert.rejects(db.query('select lwb_gate_pallet_in_add($1)',[{party:'X',pallets:1,photos:['00000000-0000-4000-8000-000000000009/a.jpg']}]),/gate duty holder/);
});

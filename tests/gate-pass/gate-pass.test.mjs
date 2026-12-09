import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_gate_pass_setup.sql on a tiny copy of the tables it reads (no live database).
const db=new PGlite();
const U=n=>'00000000-0000-4000-8000-00000000000'+n;
const admin=U(1),head=U(2),gm1=U(3),gm2=U(4),gm3=U(5),acc=U(6);
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean,mobile text);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,status text,customer_name text,created_by uuid,updated_at timestamptz default now());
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
// lwb_po_out_delivery comes from the Out for delivery setup.
await db.exec(await readFile(new URL('../../lwb_po_out_for_delivery_setup.sql',import.meta.url),'utf8'));
const sql=await readFile(new URL('../../lwb_gate_pass_setup.sql',import.meta.url),'utf8');
await db.exec(sql);await db.exec(sql); // safe to run again
await db.query(`insert into user_profiles values($1,'MOHIT','admin',true,'9000000001'),($2,'VISHAL','manager',true,null),
  ($3,'RAMESH','warehouse',true,'9000000003'),($4,'SURESH','warehouse',true,null),($5,'MAHESH','warehouse',true,null),($6,'YOGESH','accounts',true,null)`,[admin,head,gm1,gm2,gm3,acc]);
const as=u=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
const one=async(q,p)=>(await db.query(q,p)).rows[0];
const err=async(q,p,re)=>{await assert.rejects(db.query(q,p),re)};
const board=async()=>(await one('select lwb_gate_board() b')).b;
const bells=async(u,t)=>(await one('select count(*)::int n from erp_notifications where user_id=$1 and notification_type=$2',[u,t])).n;

test('duty: start, only one holder, hand over, take, assign',async()=>{
  await as(acc);
  await err('select lwb_gate_start()',[],/Only a Godown Manager/);
  await err('select lwb_gate_board()',[],/Godown Manager \/ Sales Head \/ Admin only/);
  await as(gm1);
  assert.equal((await board()).holder,null);
  await db.query('select lwb_gate_start($1)',['Morning']);
  assert.equal((await board()).holder.name,'RAMESH');
  assert.equal((await board()).is_holder,true);
  await as(gm2);
  await err('select lwb_gate_start()',[],/RAMESH has gate duty today/);
  await err('select lwb_gate_handover($1,null)',[gm3],/Only today's gate duty holder/);
  assert.equal((await board()).can_act,false);
  await as(gm1);
  await err('select lwb_gate_handover($1,null)',[acc],/active Godown Manager/);
  const h=(await one('select lwb_gate_handover($1,$2) id',[gm2,'Going home sick'])).id;
  assert.equal(await bells(gm2,'GATE_HANDOVER'),1,'Godown Manager gets the handover bell');
  assert.equal((await board()).pending.to,'SURESH');
  assert.equal((await board()).holder.name,'RAMESH','holder stays until taken');
  await as(gm3);
  await err('select lwb_gate_accept($1)',[h],/Only SURESH can take/);
  await as(gm2);
  await db.query('select lwb_gate_accept($1)',[h]);
  const b=await board();
  assert.equal(b.holder.name,'SURESH');assert.equal(b.pending,null);assert.equal(b.is_holder,true);
  assert.ok(b.log.some(l=>l.kind==='DUTY'&&/RAMESH → SURESH/.test(l.title)));
  // Sales Head gives it to someone else at once
  await as(head);
  await err('select lwb_gate_assign($1,null)',[gm2],/already has gate duty/);
  await db.query('select lwb_gate_assign($1,$2)',[gm3,'Suresh on loading']);
  assert.equal((await board()).holder.name,'MAHESH');
  assert.equal(await bells(gm2,'GATE_DUTY_OFF'),1);
  assert.equal((await one("select count(*)::int n from lwb_gate_duty where status='ACTIVE'")).n,1);
  await as(gm3);
  const h2=(await one('select lwb_gate_handover($1,null) id',[gm1])).id;
  await db.query('select lwb_gate_cancel($1)',[h2]);
  assert.equal((await board()).pending,null);
});

test('gate out: holder only, loaded + billed + both ticks, undo with reason',async()=>{
  const po=async(no,st)=>(await one('insert into orders(order_no,status,customer_name) values($1,$2,$3) returning id',[no,st,'PARTY '+no])).id;
  const a=await po('LXY-1','loaded'),b=await po('LXY-2','loaded'),c=await po('LXY-3','loading');
  for(const x of [a,b])await db.query("insert into dispatch_assignments(order_id,vehicle_no,driver_name,loading_completed_at,loading_manager_id) values($1,'gj 05 ab 1234','RAJU',now(),$2)",[x,gm1]);
  const old=await po('LXY-OLD','loaded'); // loaded before Gate Pass went live (1 Dec 2026)
  await db.query("insert into dispatch_assignments(order_id,vehicle_no,loading_completed_at) values($1,'GJ01X1','2026-11-28 10:00+05:30')",[old]);
  await db.query("insert into order_items(order_id,sku_name,loaded_qty) values($1,'THUMS UP 250',20),($1,'SPRITE 600',5),($2,'FANTA',10)",[a,b]);
  await db.query("insert into lwb_tally_invoices(order_id,invoice_no) values($1,'GST/101')",[a]);
  await as(gm3); // today's holder
  let bd=await board();
  const wa=bd.out_wait.find(r=>r.order_no==='LXY-1');
  assert.equal(wa.vehicle_no,'GJ05AB1234');assert.equal(Number(wa.cases),25);assert.equal(wa.bill_no,'GST/101');assert.equal(wa.loaded_by,'RAMESH');
  assert.equal(bd.out_wait.find(r=>r.order_no==='LXY-2').bill_no,null,'bill pending shows too');
  assert.equal(bd.out_wait.find(r=>r.order_no==='LXY-OLD'),undefined,'old backlog hidden');
  await err('select lwb_gate_out($1,$2,$3)',[[a],'GJ05AB1234',{bill:true}],/Tick both/);
  await err('select lwb_gate_out($1,$2,$3)',[[a,b],'GJ05AB1234',{bill:true,count:true}],/Tally bill not made yet: LXY-2/);
  await err('select lwb_gate_out($1,$2,$3)',[[c],'GJ05AB1234',{bill:true,count:true}],/Not loaded yet/);
  await as(gm1); // not the holder
  await err('select lwb_gate_out($1,$2,$3)',[[a],'GJ05AB1234',{bill:true,count:true}],/Only today's gate duty holder/);
  await as(head); // Sales Head views only (30 Nov 2026)
  await err('select lwb_gate_out($1,$2,$3)',[[a],'GJ05AB1234',{bill:true,count:true}],/Only today's gate duty holder \(or Admin\)/);
  assert.equal((await board()).can_out,false);
  await as(gm3);
  assert.equal((await board()).can_out,true);
  assert.equal((await one('select lwb_gate_out($1,$2,$3,$4) n',[[a],'GJ05AB1234',{bill:true,count:true,pallet:true},'2 pallets'])).n,1);
  await err('select lwb_gate_out($1,$2,$3)',[[a],'GJ05AB1234',{bill:true,count:true}],/Already out/);
  assert.equal((await one('select out_by_name from lwb_po_out_delivery where order_id=$1',[a])).out_by_name,'MAHESH (Gate)');
  bd=await board();
  assert.ok(!bd.out_wait.some(r=>r.order_no==='LXY-1'));
  assert.equal(bd.out_today[0].order_no,'LXY-1');assert.equal(bd.out_today[0].gate,true);
  assert.ok(bd.log.some(l=>l.kind==='OUT'&&l.vehicle_no==='GJ05AB1234'&&l.detail.pallet===true));
  // flags used by the PO list show the gate person
  assert.equal((await one('select out_by_name from lwb_po_flow_flags($1)',[[a]])).out_by_name,'MAHESH (Gate)');
  await err('select lwb_gate_undo_out($1,$2)',[a,''],/Write why/);
  await as(head);
  await err('select lwb_gate_undo_out($1,$2)',[a,'x'],/Only today's gate duty holder/);
  await as(gm3);
  await db.query('select lwb_gate_undo_out($1,$2)',[a,'Driver did not come']);
  assert.equal((await one('select count(*)::int n from lwb_po_out_delivery')).n,0);
  // Accounts no longer marks it (30 Nov 2026); Admin keeps the PO list button as backup
  await as(acc);
  await err('select lwb_mark_out_for_delivery($1)',[[a]],/Gate Pass holder/);
  await as(admin);
  assert.equal((await one('select lwb_mark_out_for_delivery($1) n',[[a]])).n,1);
});

test('returns + purchase: holder can check any return, bells mirrored, mismatch to Admin / Sales Head',async()=>{
  await as(gm3);
  const o=(await one("insert into orders(order_no,status,customer_name) values('LXY-9','delivered','SHREE STORE') returning id")).id;
  await db.query("insert into dispatch_assignments(order_id,vehicle_no,loading_manager_id) values($1,'GJ01X1',$2)",[o,gm1]);
  const r=(await one("insert into lwb_driver_delivery_returns(order_id,driver_user_id,status) values($1,$2,'APPROVED') returning id",[o,gm1])).id;
  await db.query("insert into lwb_driver_delivery_return_items(return_id,sku_name,reason,qty_cases) values($1,'COKE 2L','DAMAGE',2)",[r]);
  // the bell to the loading GM is mirrored to today's holder
  await db.query("insert into erp_notifications(user_id,title,message,notification_type,order_id) values($1,'Receive return goods','x','DELIVERY_RETURN_RECEIVE',$2)",[gm1,o]);
  assert.equal(await bells(gm3,'GATE_RETURN'),1);
  assert.equal(await bells(gm3,'DELIVERY_RETURN_RECEIVE'),0);
  let bd=await board();
  const rr=bd.returns.find(x=>x.order_no==='LXY-9');
  assert.equal(rr.gm,'RAMESH');assert.equal(Number(rr.cases),2);assert.equal(rr.received_at,null);
  // holder checks it although the vehicle was Ramesh's
  await as(gm2);
  await err('select lwb_receive_return_goods3($1)',[r],/another Godown Manager/);
  await as(gm3);
  await db.query('select lwb_receive_return_goods3($1)',[r]);
  assert.equal((await one('select goods_received_note n from lwb_driver_delivery_returns where id=$1',[r])).n,'Checked at gate');
  // purchase
  const g=(await one("insert into lwb_goods_inward(invoice_no,supplier_name,vehicle_no,godown_user_id) values('INV-77','HCCB','gj06 zz 9',$1) returning id",[gm1])).id;
  await db.query("insert into lwb_goods_inward_items values($1,400),($1,100)",[g]);
  await db.query("insert into erp_notifications(user_id,title,message,notification_type,ref_type,ref_id) values($1,'Purchase vehicle arrived','x','PURCHASE_ARRIVED','PURCHASE_BILL',$2)",[gm1,g]);
  assert.equal(await bells(gm3,'GATE_PURCHASE'),1);
  bd=await board();
  const p=bd.purchases.find(x=>x.invoice_no==='INV-77');
  assert.equal(p.vehicle_no,'GJ06ZZ9');assert.equal(Number(p.cases),500);assert.equal(p.checked_at,null);assert.equal(p.gm,'RAMESH');
  await err('select lwb_gate_note($1)',[{kind:'MISMATCH',inward_id:g,lines:[]}],/1 to 50/);
  await err('select lwb_gate_note($1)',[{kind:'MISMATCH',inward_id:g,lines:[{what:'BAD',got_sku:'X',cs:1}]}],/type, an SKU/);
  await db.query('select lwb_gate_note($1)',[{kind:'MISMATCH',inward_id:g,note:'Driver says loaded at depot',lines:[{what:'WRONG_SKU',billed_sku:'THUMS UP 250',got_sku:'THUMS UP 300',cs:10},{what:'EXTRA',got_sku:'SPRITE 600',cs:2,pcs:3}]}]);
  const m=await one("select title,message,ref_id from erp_notifications where notification_type='GATE_MISMATCH' and user_id=$1",[admin]);
  assert.match(m.message,/Wrong SKU: billed THUMS UP 250, came THUMS UP 300 10 cs; Extra: SPRITE 600 2 cs \+ 3 pcs/);
  assert.equal(m.ref_id,g);
  assert.equal(await bells(head,'GATE_MISMATCH'),1);
  assert.equal((await board()).purchases.find(x=>x.invoice_no==='INV-77').mismatch,1);
  await db.query("insert into lwb_purchase_checks(inward_id,has_damage,created_by) values($1,true,$2)",[g,gm3]);
  assert.equal((await board()).purchases.find(x=>x.invoice_no==='INV-77').photo_due,true,'damage without photo is flagged');
  // other gate entries
  await db.query('select lwb_gate_note($1)',[{kind:'OTHER_OUT',vehicle_no:'gj05 t 7',what:'Empty pallets 20 to HCCB depot'}]);
  await err('select lwb_gate_note($1)',[{kind:'OTHER_IN',what:''}],/Write what/);
  assert.ok((await board()).log.some(l=>l.kind==='OTHER_OUT'&&l.vehicle_no==='GJ05T7'));
  await as(gm1);
  await err('select lwb_gate_note($1)',[{kind:'OTHER_IN',what:'Scrap'}],/Only today's gate duty holder/);
  // GATE bells reach a Godown Manager through the bell filter
  assert.ok(await bells(gm2,'GATE_DUTY_OFF')>=1);
  const me=(await one('select lwb_gate_me() m')).m;
  assert.equal(me.holder,'MAHESH');assert.equal(me.is_holder,false);
});

// lwb_gate_duty_nag_vehicle_out_setup.sql (9 Dec 2026): reminder when nobody has gate duty; vehicle In now / Empty (Out) now.
test('gate duty reminder + purchase vehicle In / Empty', async()=>{
  await db.exec(`CREATE OR REPLACE FUNCTION public.lwb_pc_checker() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
    AS $$ SELECT coalesce((SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = auth.uid()) IN ('admin','manager','warehouse','accounts'), false) $$`);
  const s=await readFile(new URL('../../lwb_gate_duty_nag_vehicle_out_setup.sql',import.meta.url),'utf8');
  await db.exec(s);await db.exec(s);
  await db.query("update lwb_gate_duty set status='DONE' where status in ('ACTIVE','PENDING')");
  await as(gm1);assert.equal((await one('select lwb_gate_nag() n')).n,null,'Godown Manager gets no reminder');
  await as(head);let n=(await one('select lwb_gate_nag() n')).n;
  assert.equal(n.holder,null);assert.equal(n.gms.length,3);
  await db.query('select lwb_gate_assign($1,null)',[gm2]);
  n=(await one('select lwb_gate_nag() n')).n;assert.equal(n.holder,'SURESH');assert.equal(n.gms,undefined);
  // vehicle In now, then Empty (Out) now
  const g=(await one("insert into lwb_goods_inward(invoice_no,supplier_name,vehicle_no) values('INV-90','HCCB','GJ05CY2735') returning id")).id;
  await as(acc);await err('select lwb_purchase_vehicle_mark($1,$2)',[g,'OUT'],/Mark Vehicle In first/);
  await as(gm1);
  const a=(await one('select lwb_purchase_vehicle_mark($1,$2) r',[g,'IN'])).r;assert.ok(a.time_in);assert.equal(a.time_out,null);
  await err('select lwb_purchase_vehicle_mark($1,$2)',[g,'IN'],/already in/);
  const b=(await one('select lwb_purchase_vehicle_mark($1,$2) r',[g,'OUT'])).r;assert.ok(b.time_out);
  await err('select lwb_purchase_vehicle_mark($1,$2)',[g,'OUT'],/already out/);
  await err('select lwb_purchase_vehicle_mark($1,$2)',[g,'X'],/IN or OUT/);
  await db.query("insert into user_profiles values($1,'SALES','sales',true,null)",[U(7)]);
  await as(U(7));await err('select lwb_purchase_vehicle_mark($1,$2)',[g,'IN'],/Only Admin/);
});

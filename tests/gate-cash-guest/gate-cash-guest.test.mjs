import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_gate_cash_guest_setup.sql (on top of the gate pass setup): cash sale at the gate -> Sales Head approval -> out,
// guest / visitor in + out, and who may do what.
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
CREATE FUNCTION public.lwb_is_cash_sale_party(p text) RETURNS boolean LANGUAGE sql AS $$ SELECT upper(btrim(coalesce(p,''))) = 'CASH SALE' $$;
`);
const file=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(await file('lwb_po_out_for_delivery_setup.sql'));
await db.exec(await file('lwb_gate_pass_setup.sql'));
const sql=await file('lwb_gate_cash_guest_setup.sql');
await db.exec(sql);await db.exec(sql); // safe to run again
await db.query(`insert into user_profiles values($1,'MOHIT','admin',true,'9000000001'),($2,'VISHAL','manager',true,null),
  ($3,'RAMESH','warehouse',true,'9000000003'),($4,'SURESH','warehouse',true,null),($5,'MAHESH','warehouse',true,null),($6,'YOGESH','accounts',true,null)`,[admin,head,gm1,gm2,gm3,acc]);
const as=u=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
const one=async(q,p)=>(await db.query(q,p)).rows[0];
const bells=async(u,t)=>(await one('select count(*)::int n from erp_notifications where user_id=$1 and notification_type=$2',[u,t])).n;
const add=p=>one('select lwb_gate_cash_add($1) r',[JSON.stringify(p)]);
const sale={buyer_name:'  ramu  bhai ',buyer_mobile:'+91 98765 43210',vehicle_no:'gj-05 ab 1234',amount:'2400',lines:[{sku:'thums up 250 ml',cs:'2'},{sku:'Limca 600',pcs:'6'}]};

test('cash sale: only the gate holder (or Admin / Sales Head) writes it; Sales Head approves; then out', async()=>{
  await as(gm1);
  await assert.rejects(add(sale),/gate duty holder/);          // nobody holds the duty yet
  await one('select lwb_gate_start(null)');
  await as(gm2);
  await assert.rejects(add(sale),/gate duty holder/);          // another Godown Manager
  await as(gm1);
  await assert.rejects(add({...sale,buyer_mobile:'12345'}),/10-digit/);
  await assert.rejects(add({...sale,amount:'0'}),/amount/);
  await assert.rejects(add({...sale,lines:[{sku:'X',cs:'0'}]}),/SKU and cases/);
  const r=(await add(sale)).r;
  assert.equal(r.no,'GC-0001');assert.equal(r.status,'WAITING');assert.equal(r.buyer_name,'RAMU BHAI');assert.equal(r.buyer_mobile,'9876543210');
  assert.equal(r.vehicle_no,'GJ05AB1234');assert.equal(Number(r.cases),2);assert.equal(r.lines[0].sku,'THUMS UP 250 ML');
  assert.equal(await bells(head,'GATE_CASH'),1);assert.equal(await bells(admin,'GATE_CASH'),1);
  await assert.rejects(one('select lwb_gate_cash_out($1)',[r.id]),/Wait for the Sales Head/);
  await assert.rejects(one('select lwb_gate_cash_decide($1,true,null)',[r.id]),/Sales Head or Admin/);
  await as(head);
  await assert.rejects(one('select lwb_gate_cash_decide($1,false,null)',[r.id]),/why/);
  const d=(await one('select lwb_gate_cash_decide($1,true,$2) r',[r.id,'rate ok'])).r;
  assert.equal(d.status,'APPROVED');assert.equal(d.dec_by,'VISHAL');
  assert.equal(await bells(gm1,'GATE_CASH_DONE'),1);              // reaches the Godown Manager (GATE_* bell)
  await assert.rejects(one('select lwb_gate_cash_decide($1,true,null)',[r.id]),/already approved/);
  await as(gm1);
  const o=(await one('select lwb_gate_cash_out($1) r',[r.id])).r;
  assert.equal(o.status,'OUT');assert.equal(o.out_by,'RAMESH');
  await assert.rejects(one('select lwb_gate_cash_cancel($1,$2)',[r.id,'x']),/already out/);
});

test('cash sale: reject, cancel, PO link', async()=>{
  await as(gm1);
  const a=(await add({...sale,amount:'500'})).r,b=(await add({...sale,amount:'700'})).r;
  await as(head);
  assert.equal((await one('select lwb_gate_cash_decide($1,false,$2) r',[a.id,'rate too low'])).r.status,'REJECTED');
  await as(gm1);
  await assert.rejects(one('select lwb_gate_cash_out($1)',[a.id]),/rejected/);
  await assert.rejects(one('select lwb_gate_cash_cancel($1,null)',[b.id]),/why/);
  assert.equal((await one('select lwb_gate_cash_cancel($1,$2) r',[b.id,'buyer left'])).r.status,'CANCELLED');
  // PO link: only an approved sale and a CASH SALE PO
  const c=(await add(sale)).r;
  const po=(await one("insert into orders(order_no,customer_name) values('LXY-9001','CASH SALE') returning id")).id;
  const other=(await one("insert into orders(order_no,customer_name) values('LXY-9002','KHANA') returning id")).id;
  await as(head);
  await assert.rejects(one('select lwb_gate_cash_po($1,$2)',[c.id,po]),/Approve the cash sale first/);
  await one('select lwb_gate_cash_decide($1,true,null)',[c.id]);
  await assert.rejects(one('select lwb_gate_cash_po($1,$2)',[c.id,other]),/not a Cash Sale/);
  assert.equal((await one('select lwb_gate_cash_po($1,$2) r',[c.id,po])).r.order_no,'LXY-9001');
  await as(gm1);
  await assert.rejects(one('select lwb_gate_cash_po($1,$2)',[c.id,po]),/Sales Head or Admin/);
  const x=(await one('select lwb_gate_extra(7) x')).x;
  assert.equal(x.can_act,true);assert.equal(x.can_decide,false);assert.equal(x.is_holder,true);
  assert.equal(x.cash[0].status,'APPROVED');                     // open ones first
  assert.equal(x.cash.length,4);
});

test('guest entry: in with a bell to the person met, out once; register board', async()=>{
  await as(gm2);
  await assert.rejects(one('select lwb_gate_visit_in($1)',[JSON.stringify({name:'AMIT',meet_user:admin})]),/gate duty holder/);
  await as(gm1);
  const vi=p=>one('select lwb_gate_visit_in($1) id',[JSON.stringify(p)]);
  await assert.rejects(vi({name:'A',meet_user:admin}),/visitor name/);
  await assert.rejects(vi({name:'AMIT'}),/Whom/);
  await assert.rejects(vi({name:'AMIT',meet_user:admin,mobile:'123'}),/10-digit/);
  await assert.rejects(vi({name:'AMIT',meet_user:admin,kind:'THIEF'}),/Pick who came/);
  const id=(await vi({kind:'COMPANY',name:'amit shah',company:'hccb',purpose:'Scheme talk',meet_user:admin,persons:'2',vehicle_no:'gj05 xx 1'})).id;
  assert.equal(await bells(admin,'GATE_GUEST'),1);
  const id2=(await vi({name:'Plumber',meet_name:'office',kind:'SERVICE'})).id;
  let x=(await one('select lwb_gate_extra(7) x')).x;
  const v=x.visitors.find(r=>r.id===Number(id));
  assert.equal(v.name,'AMIT SHAH');assert.equal(v.company,'HCCB');assert.equal(v.meet,'MOHIT');assert.equal(v.persons,2);assert.equal(v.out_at,null);
  assert.equal(x.visitors.find(r=>r.id===Number(id2)).meet,'OFFICE');
  assert.ok(x.staff.some(s=>s.name==='YOGESH'));
  await one('select lwb_gate_visit_out($1)',[id]);
  await assert.rejects(one('select lwb_gate_visit_out($1)',[id]),/already out/);
  x=(await one('select lwb_gate_extra(7) x')).x;
  assert.equal(x.visitors[0].id,Number(id2));                     // still inside first
  await as(acc);
  await assert.rejects(one('select lwb_gate_extra(7)'),/Not allowed/);
});

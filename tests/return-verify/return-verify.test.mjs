import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_return_verify_setup.sql on a tiny copy of the tables it reads (no live database).
const db=new PGlite();
const U=n=>'00000000-0000-4000-8000-00000000000'+n;
const admin=U(1),head=U(2),gm1=U(3),gm2=U(4),sales=U(5),sales2=U(6);
const ret='30000000-0000-4000-8000-000000000001',order='10000000-0000-4000-8000-000000000001',li1='20000000-0000-4000-8000-000000000001',li2='20000000-0000-4000-8000-000000000002';
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE TABLE public.orders(id uuid primary key,order_no text,customer_name text,created_by uuid);
CREATE TABLE public.dispatch_assignments(id serial primary key,order_id uuid,vehicle_no text,loading_manager_id uuid);
CREATE TABLE public.erp_notifications(id serial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE TABLE public.lwb_driver_delivery_returns(id uuid primary key,order_id uuid,driver_user_id uuid,status text,total_return_amount numeric default 0,
  created_at timestamptz default now(),goods_received_at timestamptz,goods_received_by uuid,goods_received_note text);
CREATE TABLE public.lwb_driver_delivery_return_items(id uuid primary key,return_id uuid,sku_name text,reason text,uom text,qty int,qty_cases numeric,pcs_per_case int);
CREATE TABLE public.sku_master(id uuid default gen_random_uuid() primary key,sku_name text,pcs_per_case int,is_active boolean);
CREATE TABLE public.lwb_stock_moves(id serial primary key,batch_id uuid,kind text,from_bucket text,to_bucket text,sku_id uuid,sku_name text,pcs_per_case int,qty_pcs bigint,
  requested_pcs bigint,move_date date,reason text,note text,source text,status text,requested_by uuid,requested_at timestamptz,decided_by uuid,decided_at timestamptz,
  decision_note text,order_id uuid,return_item_id uuid unique);
CREATE FUNCTION public.lwb_stx_today() RETURNS date LANGUAGE sql AS $$ SELECT current_date $$;
CREATE FUNCTION public.lwb_gate_is_holder(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.lwb_gate_name(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT full_name FROM public.user_profiles WHERE id=p $$;
CREATE FUNCTION public.lwb_return_gm(p_order uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT loading_manager_id FROM public.dispatch_assignments WHERE order_id=p_order ORDER BY id DESC LIMIT 1 $$;
CREATE FUNCTION public.lwb_rc_qty(p_pcs bigint, p_per integer) RETURNS text LANGUAGE sql AS $$ SELECT p_pcs::text || ' pcs' $$;
-- same lines as the live functions that the setup patches
CREATE FUNCTION public.lwb_receive_return_goods3(p_return_id uuid, p_lines jsonb DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_return public.lwb_driver_delivery_returns%ROWTYPE;
BEGIN
  SELECT * INTO v_return FROM public.lwb_driver_delivery_returns WHERE id = p_return_id;
  IF v_return.goods_received_at IS NOT NULL THEN RAISE EXCEPTION 'Goods already received'; END IF;
  UPDATE public.lwb_driver_delivery_returns SET goods_received_at = now() WHERE id = p_return_id;
  RETURN jsonb_build_object('status','RECEIVED');
END $fn$;
CREATE FUNCTION public.lwb_my_verify_queue()
RETURNS TABLE (item text, label text, cnt integer, amount numeric, page text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE v_role text; v_all boolean;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  v_all := v_role = 'admin';
  IF v_all OR v_role IN ('manager','warehouse') THEN BEGIN
    RETURN QUERY SELECT 'RETURN_RECEIVE'::text, 'Receive return goods'::text, count(*)::int, sum(r.total_return_amount)::numeric, 'driver-returns.html'::text
      FROM public.lwb_driver_delivery_returns r WHERE r.status = 'APPROVED' AND r.goods_received_at IS NULL
        AND (v_role <> 'warehouse' OR public.lwb_return_gm(r.order_id) IS NULL OR public.lwb_return_gm(r.order_id) = auth.uid());
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL; END; END IF;

  -- Accounts: loaded vehicles without a Tally bill
  IF v_all OR v_role = 'accounts' THEN NULL; END IF;
END $fn$;
CREATE FUNCTION public.lwb_gate_board() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v jsonb;
BEGIN
  SELECT jsonb_agg(jsonb_build_object('id', r.id,
             'received_note', rj->>'goods_received_note',
             'cases', 1)) INTO v
  FROM public.lwb_driver_delivery_returns r CROSS JOIN LATERAL (SELECT to_jsonb(r) AS rj) z;
  RETURN jsonb_build_object('returns', v);
END $fn$;
`);
const sql=await readFile(new URL('../../lwb_return_verify_setup.sql',import.meta.url),'utf8');
await db.exec(sql);await db.exec(sql); // safe to run again
const exp=await readFile(new URL('../../lwb_return_expiry_setup.sql',import.meta.url),'utf8');
// The expiry file also changes the no-bill functions, so those must exist too (tested in tests/return-no-bill).
await db.exec(`ALTER TABLE public.erp_notifications ADD ref_type text, ADD ref_id text; CREATE TABLE public.lwb_customer_master(id uuid primary key,customer_name text,is_active boolean);`);
await db.exec(await readFile(new URL('../../lwb_return_no_bill_setup.sql',import.meta.url),'utf8'));
await db.exec(exp);await db.exec(exp);
await db.query(`insert into user_profiles values($1,'MOHIT','admin',true),($2,'VISHAL','manager',true),($3,'HARSH','warehouse',true),
  ($4,'RAMESH','warehouse',true),($5,'MEHUL','sales',true),($6,'KISHAN','sales',true)`,[admin,head,gm1,gm2,sales,sales2]);
await db.query(`insert into orders values($1,'LXY01422','S B TRADING',$2)`,[order,sales]);
await db.query(`insert into dispatch_assignments(order_id,vehicle_no,loading_manager_id) values($1,'GJ05CY3870',$2)`,[order,gm1]);
await db.query(`insert into sku_master(sku_name,pcs_per_case,is_active) values('RG 4G',12,true),('COKE 750',24,true)`);
await db.query(`insert into lwb_driver_delivery_returns(id,order_id,status,total_return_amount) values($1,$2,'APPROVED',500)`,[ret,order]);
await db.query(`insert into lwb_driver_delivery_return_items values($1,$3,'RG 4G','DAMAGE','CASE',10,10,null),($2,$3,'COKE 750','LEAKAGE','CASE',4,4,null)`,[li1,li2,ret]);
const as=u=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
const one=async(q,p)=>(await db.query(q,p)).rows[0];
const err=async(q,p,re)=>{await assert.rejects(db.query(q,p),re)};
const L=(g,d,s,k,cokeLeakPcs=0)=>JSON.stringify([
  {item_id:li1,good_cs:g,dmg_cs:d,gas_cs:s,leak_cs:k},
  {item_id:li2,good_cs:3,leak_pcs:cokeLeakPcs}]);
const st=async()=>(await one('select count_status s, goods_received_at g from lwb_driver_delivery_returns where id=$1',[ret]));
const bells=async(u,t)=>(await one('select count(*)::int n from erp_notifications where user_id=$1 and notification_type=$2 and not is_read',[u,t])).n;

test('godown counts: checks, waiting, no stock, bells',async()=>{
  await as(sales);await err('select lwb_return_count($1,$2::jsonb)',[ret,L(8,1,1,0)],/Only Godown/);
  await as(gm2);await err('select lwb_return_count($1,$2::jsonb)',[ret,L(8,1,1,0)],/another Godown Manager/);
  await as(gm1);
  await err('select lwb_return_count($1,$2::jsonb)',[ret,L(9,1,1,0)],/driver returned only/);
  await err('select lwb_return_count($1,$2::jsonb)',[ret,JSON.stringify([{item_id:li1,good_cs:10}])],/Enter the count of COKE/);
  await err('select lwb_receive_return_goods3($1)',[ret],/Count the return/);
  const r=(await one('select lwb_return_count($1,$2::jsonb,$3) r',[ret,L(8,1,1,0,6),'1 box torn'])).r;
  assert.equal(r.status,'WAITING');assert.equal(r.short_pcs,18); // coke 4cs=96, 3cs good=72, 6 leak -> 18 short
  assert.equal((await st()).s,'WAITING');assert.equal((await st()).g,null);
  assert.equal((await one('select count(*)::int n from lwb_stock_moves')).n,0);
  assert.equal(await bells(sales,'RETURN_VERIFY'),1);assert.equal(await bells(head,'RETURN_VERIFY'),1);assert.equal(await bells(admin,'RETURN_VERIFY'),1);
  assert.equal(await bells(sales2,'RETURN_VERIFY'),0);
  await err('select lwb_return_count($1,$2::jsonb)',[ret,L(8,1,1,0)],/Already sent for verify/);
  await as(admin);await err('select lwb_receive_return_goods3($1)',[ret],/waits for Sales verify/);
});

test('verify list + queue scope',async()=>{
  await as(sales2);
  assert.equal((await one('select lwb_return_verify_list() v')).v.length,0);
  await err('select lwb_return_verify($1,true)',[ret],/salesman of this PO/);
  await as(sales);
  const v=(await one('select lwb_return_verify_list() v')).v;
  assert.equal(v.length,1);assert.equal(v[0].can_verify,true);assert.equal(v[0].count_by,'HARSH');assert.equal(v[0].vehicle_no,'GJ05CY3870');
  const q=(await db.query('select * from lwb_my_verify_queue()')).rows;
  assert.equal(q.find(x=>x.item==='RETURN_VERIFY').cnt,1);
  await as(gm1);
  const q2=(await db.query('select * from lwb_my_verify_queue()')).rows;
  assert.equal(q2.find(x=>x.item==='RETURN_RECEIVE').cnt,0);
  assert.equal((await one('select lwb_gate_board() b')).b.returns[0].count_status,'WAITING');
});

test('send back -> count again -> verify puts stock in 4 places',async()=>{
  await as(sales);
  await err('select lwb_return_verify($1,false,$2)',[ret,''],/why it is sent back/);
  assert.equal((await one('select lwb_return_verify($1,false,$2) r',[ret,'Gasless is 2 cs, count again'])).r.status,'SENT_BACK');
  assert.equal(await bells(gm1,'GATE_RETURN_BACK'),1);
  assert.equal(await bells(sales,'RETURN_VERIFY'),0);
  await err('select lwb_return_verify($1,true)',[ret],/not waiting/);
  await as(gm1);
  await db.query('select lwb_return_count($1,$2::jsonb)',[ret,L(7,1,1,1,6)]);
  assert.equal(await bells(gm1,'GATE_RETURN_BACK'),0);
  await as(head);
  const r=(await one('select lwb_return_verify($1,true,$2) r',[ret,'ok'])).r;
  assert.equal(r.status,'VERIFIED');assert.equal(r.lines,6);
  const m=(await db.query('select sku_name,to_bucket,qty_pcs::int q,return_item_id from lwb_stock_moves order by id')).rows;
  assert.deepEqual(m.map(x=>[x.sku_name,x.to_bucket,x.q]),[['COKE 750','SALEABLE',72],['COKE 750','LEAKAGE',6],['RG 4G','SALEABLE',84],['RG 4G','DAMAGE',12],['RG 4G','GASLESS',12],['RG 4G','LEAKAGE',12]]);
  assert.equal(m.filter(x=>x.return_item_id).length,2);
  const s=await st();assert.equal(s.s,'VERIFIED');assert.ok(s.g);
  assert.equal(await bells(sales,'RETURN_CHECKED'),1);assert.equal(await bells(head,'RETURN_CHECKED'),0);
  await err('select lwb_return_verify($1,true)',[ret],/not waiting/);
  await as(gm1);await err('select lwb_return_count($1,$2::jsonb)',[ret,L(7,1,1,1)],/already in stock/);
});

test('expiry: counts in the total, rest is short, verify puts it in EXPIRY (not saleable)',async()=>{
  const r2=ret.replace(/1$/,'2'),i1=li1.replace(/1$/,'8');
  await db.query(`insert into lwb_driver_delivery_returns(id,order_id,status) values($1,$2,'APPROVED')`,[r2,order]);
  await db.query(`insert into lwb_driver_delivery_return_items values($1,$2,'RG 4G','DAMAGE','CASE',10,10,null)`,[i1,r2]);
  await as(gm1);
  await err('select lwb_return_count($1,$2::jsonb)',[r2,JSON.stringify([{item_id:i1,good_cs:8,exp_cs:3}])],/driver returned only/);
  await err('select lwb_return_count($1,$2::jsonb)',[r2,JSON.stringify([{item_id:i1,exp_cs:'x'}])],/whole cases/);
  const c=(await one('select lwb_return_count($1,$2::jsonb) r',[r2,JSON.stringify([{item_id:i1,good_cs:6,leak_cs:1,exp_cs:2,exp_pcs:3}])])).r;
  assert.deepEqual([c.status,c.good_pcs,c.bad_pcs,c.expiry_pcs,c.short_pcs],['WAITING',72,39,27,9]);
  assert.match((await one(`select message m from erp_notifications where notification_type='RETURN_VERIFY' order by id desc limit 1`)).m,/expiry 27 pcs/);
  await as(head);
  assert.equal((await one('select lwb_return_verify_list() v')).v.find(x=>x.id===r2).lines[0].expiry,27);
  assert.equal((await one('select lwb_return_verify($1,true) r',[r2])).r.lines,3);
  const m=(await db.query('select to_bucket b,qty_pcs::int q,reason from lwb_stock_moves order by id desc limit 3')).rows.reverse();
  assert.deepEqual(m.map(x=>[x.b,x.q]),[['SALEABLE',72],['LEAKAGE',12],['EXPIRY',27]]);assert.match(m[2].reason,/Expiry/);
});

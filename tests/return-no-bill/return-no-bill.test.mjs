import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_return_no_bill_setup.sql on a tiny copy of the tables it reads (no live database).
const db=new PGlite();
const U=n=>'00000000-0000-4000-8000-00000000000'+n;
const admin=U(1),head=U(2),gm1=U(3),sales=U(5),sales2=U(6),acc=U(7);
const cust='40000000-0000-4000-8000-000000000001';
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE TABLE public.lwb_customer_master(id uuid primary key,customer_name text,is_active boolean);
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);
CREATE TABLE public.erp_notifications(id serial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,ref_type text,ref_id text,is_read boolean default false);
CREATE TABLE public.sku_master(id uuid default gen_random_uuid() primary key,sku_name text,pcs_per_case int,is_active boolean);
CREATE TABLE public.lwb_stock_moves(id serial primary key,batch_id uuid,kind text,from_bucket text,to_bucket text,sku_id uuid,sku_name text,pcs_per_case int,qty_pcs bigint,
  requested_pcs bigint,move_date date,reason text,note text,source text,status text,requested_by uuid,requested_at timestamptz,decided_by uuid,decided_at timestamptz,
  decision_note text,order_id uuid,return_item_id uuid unique);
CREATE FUNCTION public.lwb_stx_today() RETURNS date LANGUAGE sql AS $$ SELECT current_date $$;
CREATE FUNCTION public.lwb_rc_qty(p_pcs bigint, p_per integer) RETURNS text LANGUAGE sql AS $$ SELECT p_pcs::text || ' pcs' $$;
CREATE FUNCTION public.lwb_my_verify_queue()
RETURNS TABLE (item text, label text, cnt integer, amount numeric, page text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE v_role text; v_all boolean;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  v_all := v_role = 'admin';

  -- Accounts: loaded vehicles without a Tally bill
  IF v_all OR v_role = 'accounts' THEN NULL; END IF;
END $fn$;
`);
const sql=await readFile(new URL('../../lwb_return_no_bill_setup.sql',import.meta.url),'utf8');
await db.exec(sql);await db.exec(sql); // safe to run again
// The expiry file also changes the two bill-return functions; here only their patched lines are needed.
await db.exec(`
CREATE FUNCTION public.lwb_return_count(a uuid,b jsonb,c text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"exp_cs":0}'::jsonb $$;
CREATE FUNCTION public.lwb_return_verify(a uuid,b boolean,c text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"x":"EXPIRY"}'::jsonb $$;`);
const exp=await readFile(new URL('../../lwb_return_expiry_setup.sql',import.meta.url),'utf8');
await db.exec(exp);await db.exec(exp);
await db.query(`insert into user_profiles values($1,'MOHIT','admin',true),($2,'VISHAL','manager',true),($3,'HARSH','warehouse',true),
  ($4,'MEHUL','sales',true),($5,'KISHAN','sales',true),($6,'YOGESH','accounts',true)`,[admin,head,gm1,sales,sales2,acc]);
await db.query(`insert into lwb_customer_master values($1,'ROYAL TRADERS (LIMBAYAT)',true)`,[cust]);
await db.query(`insert into lwb_party_salesman values($1,$2)`,[cust,sales]);
await db.query(`insert into sku_master(sku_name,pcs_per_case,is_active) values('RG 4G',12,true),('COKE 750',24,true)`);
const as=u=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
const one=async(q,p)=>(await one0(q,p));const one0=async(q,p)=>(await db.query(q,p)).rows[0];
const err=async(q,p,re)=>{await assert.rejects(db.query(q,p),re)};
const bells=async(u,t)=>(await one('select count(*)::int n from erp_notifications where user_id=$1 and notification_type=$2 and not is_read',[u,t])).n;
const P=(o)=>JSON.stringify({party:'royal traders (limbayat)',bill_ref:'7012790909',note:'old return',lines:[{sku_name:'rg 4g',good_cs:2,dmg_cs:1},{sku_name:'COKE 750',leak_pcs:6,gas_cs:1}],...o});
let id;

test('add: checks, number, bells',async()=>{
  await as(acc);await err('select lwb_gate_return_add($1::jsonb)',[P()],/Only Godown/);
  await as(gm1);
  await err('select lwb_gate_return_add($1::jsonb)',[P({party:'NOBODY'})],/not in Party Master/);
  await err('select lwb_gate_return_add($1::jsonb)',[P({lines:[{sku_name:'XYZ',good_cs:1}]})],/not in SKU Master/);
  await err('select lwb_gate_return_add($1::jsonb)',[P({lines:[{sku_name:'RG 4G'}]})],/Enter the quantity/);
  await err('select lwb_gate_return_add($1::jsonb)',[P({lines:[{sku_name:'RG 4G',good_cs:1},{sku_name:'rg 4g',good_cs:1}]})],/added twice/);
  const r=(await one('select lwb_gate_return_add($1::jsonb) r',[P()])).r;
  assert.equal(r.return_no,'GR-0001');assert.equal(r.salesman,true);id=r.id;
  assert.equal(await bells(sales,'RETURN_VERIFY'),1);assert.equal(await bells(head,'RETURN_VERIFY'),1);assert.equal(await bells(sales2,'RETURN_VERIFY'),0);
  assert.equal((await one('select count(*)::int n from lwb_stock_moves')).n,0);
});

test('list + queue scope',async()=>{
  await as(sales2);assert.equal((await one('select lwb_gate_return_list() v')).v.length,0);
  await err('select lwb_gate_return_verify($1,true)',[id],/salesman of this party/);
  await as(sales);
  const v=(await one('select lwb_gate_return_list() v')).v;
  assert.equal(v.length,1);assert.equal(v[0].can_verify,true);assert.equal(v[0].party,'ROYAL TRADERS (LIMBAYAT)');assert.equal(v[0].bill_ref,'7012790909');
  assert.equal((await db.query('select * from lwb_my_verify_queue()')).rows.find(x=>x.item==='RETURN_VERIFY_NB').cnt,1);
});

test('send back, count again, verify -> stock; cancel',async()=>{
  await as(sales);
  await db.query('select lwb_gate_return_verify($1,false,$2)',[id,'coke is 2 cs']);
  assert.equal(await bells(gm1,'GATE_RETURN_BACK'),1);
  await as(gm1);
  await db.query('select lwb_gate_return_add($1::jsonb)',[P({id,lines:[{sku_name:'RG 4G',good_cs:2,dmg_cs:1},{sku_name:'COKE 750',gas_cs:2}]})]);
  assert.equal(await bells(gm1,'GATE_RETURN_BACK'),0);
  await as(head);
  assert.equal((await one('select lwb_gate_return_verify($1,true) r',[id])).r.lines,3);
  const m=(await db.query('select sku_name,to_bucket,qty_pcs::int q from lwb_stock_moves order by id')).rows.map(x=>[x.sku_name,x.to_bucket,x.q]);
  assert.deepEqual(m,[['RG 4G','SALEABLE',24],['RG 4G','DAMAGE',12],['COKE 750','GASLESS',48]]);
  await err('select lwb_gate_return_verify($1,true)',[id],/not waiting/);
  await err('select lwb_gate_return_cancel($1,$2)',[id,'wrong'],/cannot be cancelled/);
  await as(gm1);
  const r2=(await one('select lwb_gate_return_add($1::jsonb) r',[P()])).r;assert.equal(r2.return_no,'GR-0002');
  await err('select lwb_gate_return_cancel($1,$2)',[r2.id,''],/why it is cancelled/);
  assert.equal((await one('select lwb_gate_return_cancel($1,$2) r',[r2.id,'typed twice'])).r.status,'CANCELLED');
  assert.equal(await bells(sales,'RETURN_VERIFY'),0);
});

test('expiry only return: saved, in the bell, verify puts it in EXPIRY',async()=>{
  await as(gm1);
  const r=(await one('select lwb_gate_return_add($1::jsonb) r',[P({lines:[{sku_name:'COKE 750',exp_cs:1,exp_pcs:5},{sku_name:'RG 4G',good_cs:1}]})])).r;
  assert.equal(r.expiry_pcs,29);
  assert.match((await one(`select message m from erp_notifications where notification_type='RETURN_VERIFY' order by id desc limit 1`)).m,/expiry 29 pcs/);
  await as(head);
  const l=(await one('select lwb_gate_return_list() v')).v.find(x=>x.id===r.id).lines[0];
  assert.deepEqual([l.expiry,l.driver,l.good],[29,29,0]);
  assert.equal((await one('select lwb_gate_return_verify($1,true) r',[r.id])).r.lines,2);
  const m=(await db.query('select to_bucket b,qty_pcs::int q from lwb_stock_moves order by id desc limit 2')).rows.reverse();
  assert.deepEqual(m.map(x=>[x.b,x.q]),[['EXPIRY',29],['SALEABLE',12]]);
});

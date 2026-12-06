import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_user_brand_task_setup.sql after lwb_company_brand_setup.sql, on a tiny copy of the tables (no live database).
const ids={admin:'00000000-0000-4000-8000-000000000001',accounts:'00000000-0000-4000-8000-000000000002',cashier:'00000000-0000-4000-8000-000000000003',
  manager:'00000000-0000-4000-8000-000000000004',sales:'00000000-0000-4000-8000-000000000005',warehouse:'00000000-0000-4000-8000-000000000006'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.sku_master(id uuid default gen_random_uuid() primary key,sku_name text,pcs_per_case int default 24,is_active boolean default true);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,status text default 'approved',order_date timestamptz default now(),total_amount numeric,total_qty numeric,created_by uuid);
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid references orders(id),sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric default 0,rate numeric,amount numeric);
CREATE TABLE public.lwb_goods_inward(id uuid default gen_random_uuid() primary key,invoice_no text,invoice_date date,received_date date,supplier_name text);
CREATE TABLE public.lwb_goods_inward_items(id bigserial primary key,inward_id uuid,sku_id uuid,total_amount numeric);
CREATE FUNCTION public.lwb_tally_bill_rows(p_days integer) RETURNS TABLE (order_id uuid, order_no text, party text, status text, order_date date, dispatch_date date,
  invoice_no text, invoice_date date, bill_amount numeric, erp_amount numeric, approved_return numeric, pending_return numeric, credit_notes numeric, debit_notes numeric,
  collected numeric, verified numeric, due numeric, credit_pending numeric, delivery text, notes jsonb)
  LANGUAGE sql STABLE AS $$ SELECT null::uuid,null,null,null,null::date,null::date,null,null::date,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,0::numeric,'',null::jsonb WHERE false $$;
CREATE SEQUENCE public.lwb_task_batch_seq;
CREATE TABLE public.lwb_tasks(id bigserial primary key,batch_id bigint,title text,details text,due_date date,priority text,assigned_to uuid,assigned_to_name text,assigned_to_role text,
  assigned_by uuid,assigned_by_name text,assigned_by_role text,auto_key text,status text default 'OPEN');
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text);
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,k==='sales'?'sales':k,k==='admin'?'MOHIT VAGHELA':k.toUpperCase()]);
await db.exec(await readFile(new URL('../../lwb_company_brand_setup.sql',import.meta.url),'utf8'));
const setup=await readFile(new URL('../../lwb_user_brand_task_setup.sql',import.meta.url),'utf8');
await db.exec(setup);await db.exec(setup); // safe to run again

async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const co=Object.fromEntries((await db.query('select upper(name) n,id from lwb_companies')).rows.map(r=>[r.n,r.id]));
const RAJ=co['RAJNIGANDHA'],COKE=co['COCA-COLA'];
const list=async()=>{await as('admin');return (await call('select lwb_user_brand_list() l'))[0].l};
const setB=(u,arr)=>call('select lwb_set_user_companies($1,$2::uuid[])',[ids[u],'{'+arr.join(',')+'}']);

test('one task for the main Admin, not made twice',async()=>{
  const t=(await db.query("select assigned_to,priority from lwb_tasks where auto_key='USER_BRANDS'")).rows;
  assert.equal(t.length,1);assert.equal(t[0].assigned_to,ids.admin);assert.equal(t[0].priority,'URGENT');
});

test('Admin sets Accounts / Cashier / Sales Head / Salesman; Both = all, still counted as set',async()=>{
  let l=await list();
  assert.deepEqual(l.users.map(u=>u.role),['admin','accounts','cashier','manager','sales']);
  assert.ok(l.users.every(u=>!u.set));
  await as('admin');
  await setB('accounts',[COKE]);await setB('cashier',[RAJ]);await setB('manager',[COKE,RAJ]);await setB('sales',[COKE]);
  l=await list();const by=Object.fromEntries(l.users.map(u=>[u.role,u]));
  assert.deepEqual(by.accounts.ids,[COKE]);assert.deepEqual(by.cashier.ids,[RAJ]);assert.deepEqual(by.manager.ids,[]);
  assert.ok(by.accounts.set&&by.cashier.set&&by.manager.set&&by.sales.set);assert.equal(by.admin.set,false);
  // Warehouse / Admin logins cannot be limited.
  await assert.rejects(setB('warehouse',[COKE]),/Brands can be set only/);
  await assert.rejects(setB('admin',[COKE]),/Brands can be set only/);
});

test('my brands: Accounts gets its brand; Accounts not limited in the database (lwb_my_companies stays NULL)',async()=>{
  await as('accounts');
  assert.deepEqual((await call('select lwb_my_brands() b'))[0].b,[COKE]);
  assert.equal((await call('select lwb_my_companies() b'))[0].b,null);
  await as('sales');
  assert.deepEqual((await call('select lwb_my_companies() b'))[0].b,[COKE]);
  await as('admin');
  assert.equal((await call('select lwb_my_brands() b'))[0].b,null);
});

test('only Admin reads the list; Sales Head cannot set Accounts',async()=>{
  await as('accounts');await assert.rejects(call('select lwb_user_brand_list()'),/Only Admin/);
  await as('manager');await assert.rejects(setB('cashier',[COKE]),/Only Admin/);
});

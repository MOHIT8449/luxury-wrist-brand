import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_bill_change_setup.sql (after the billing files) on a tiny copy of the tables it reads (no live database).
// Party billing SQL runs first, as on the live database.
const ids={admin:'00000000-0000-4000-8000-000000000001',accounts:'00000000-0000-4000-8000-000000000002',manager:'00000000-0000-4000-8000-000000000003',warehouse:'00000000-0000-4000-8000-000000000004'};
const db=new PGlite();
const sql=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const between=(src,a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid primary key);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text,mobile text);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false,created_at timestamptz default now());
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,status text default 'pending',order_date date default current_date,
  total_qty numeric,total_amount numeric,approved_at timestamptz,priority text,created_by uuid);
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric,rate numeric,unit_weight numeric,amount numeric,total_weight numeric,entry_uom text);
CREATE TABLE public.sku_master(sku_name text,is_active boolean);
CREATE TABLE public.dispatch_assignments(order_id uuid,loading_completed_at timestamptz,vehicle_no text,driver_name text,driver_mobile text,loading_manager_id uuid);
CREATE TABLE public.lwb_tally_invoices(order_id uuid primary key references orders(id),invoice_no text not null,invoice_date date not null,note text,amount numeric(14,2),bills jsonb not null default '[]',entered_by uuid,entered_at timestamptz default now(),updated_by uuid,updated_at timestamptz);
CREATE TABLE public.lwb_tally_notes(id uuid default gen_random_uuid() primary key,order_id uuid,kind text,note_no text,note_date date,amount numeric(14,2),reason text,created_at timestamptz default now(),cancelled_at timestamptz);
CREATE TABLE public.lwb_delivery_reports(id uuid default gen_random_uuid() primary key,order_id uuid,driver_user_id uuid,cash_reported numeric(14,2) default 0,delivery_status text,payment_mode text,payment_reference text,cash_amount numeric(14,2),online_amount numeric(14,2),online_mode text,online_reference text,bank_ref text,payment_status text,payment_reviewed_by uuid,payment_reviewed_at timestamptz,reported_at timestamptz default now());
CREATE TABLE public.lwb_driver_delivery_returns(order_id uuid,status text,total_return_amount numeric,reviewed_at timestamptz,created_at timestamptz default now());
CREATE TABLE public.sales_returns(order_id uuid,return_no text,return_date date,total_amount numeric,approval_status text);
CREATE TABLE public.lwb_internal_bills(id uuid default gen_random_uuid() primary key,order_id uuid,internal_bill_no text,bill_date date,order_no text,customer_name text,goods_amount numeric,created_at timestamptz default now());
CREATE TABLE public.tax_invoices(id uuid primary key,order_id uuid,invoice_no text,invoice_date date,grand_total numeric);
CREATE TABLE public.lwb_payment_collections(id uuid default gen_random_uuid() primary key,invoice_id uuid,internal_bill_id uuid,collection_date date,amount numeric(14,2),payment_mode text,reference_no text,remarks text,status text,submitted_by uuid,submitted_at timestamptz default now(),reviewed_at timestamptz);
CREATE TABLE public.lwb_party_opening_balances(id uuid default gen_random_uuid() primary key,customer_name text,as_of_date date,amount numeric(14,2),remarks text,updated_by uuid,updated_at timestamptz default now());
CREATE TABLE public.lwb_customer_master(customer_name text);
CREATE TABLE public.lwb_tally_party_map(tally_key text primary key,tally_name text not null,customer_name text,updated_at timestamptz default now(),updated_by uuid);
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(bucket_id text,name text);
CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS $$ SELECT (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
CREATE FUNCTION public.lwb_tally_staff() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role IN ('accounts','admin')) $$;
CREATE FUNCTION public.lwb_tally_check_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT public.lwb_tally_staff() $$;
CREATE FUNCTION public.lwb_ledger_viewer() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role IN ('accounts','admin','manager')) $$;
CREATE FUNCTION public.lwb_order_bill_numbers(p_order_id uuid) RETURNS TABLE(gross numeric, approved_return numeric, pending_return numeric, net numeric) LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(i.loaded_qty*i.rate),0), 0::numeric, 0::numeric, coalesce(sum(i.loaded_qty*i.rate),0) FROM public.order_items i WHERE i.order_id=p_order_id $$;
CREATE FUNCTION public.lwb_order_posted_collections(p uuid) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 0::numeric $$;
CREATE FUNCTION public.lwb_order_driver_received(p uuid) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 0::numeric $$;
CREATE FUNCTION public.lwb_order_return_credit(p uuid) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 0::numeric $$;
CREATE FUNCTION public.lwb_save_tally_invoice(p_order_id uuid,p_invoice_no text,p_invoice_date date,p_note text) RETURNS text LANGUAGE sql AS $$ SELECT 'stub' $$;
CREATE FUNCTION public.lwb_driver_phone_matches(a text,b text) RETURNS boolean LANGUAGE sql AS $$ SELECT right(a,10)=right(b,10) $$;
`);
const tc=await sql('lwb_cashbook_tally_check_setup.sql');
await db.exec(between(tc,'CREATE OR REPLACE FUNCTION public.lwb_tally_set_party_map','REVOKE ALL ON FUNCTION public.lwb_tally_check_user()'));
for(const [role,id] of Object.entries(ids)){await db.query('insert into auth.users values($1)',[id]);await db.query('insert into user_profiles values($1,$2,true,$3)',[id,role,role+' user'])}
await db.exec(await sql('lwb_party_payment_collection_setup.sql'));
await db.exec(await sql('lwb_accounts_dashboard_setup.sql'));
await db.exec(await sql('lwb_party_group_billing_setup.sql'));
const fl=await sql('lwb_sales_order_followup_setup.sql');
await db.exec(between(fl,'CREATE OR REPLACE FUNCTION public.lwb_order_pending','-- The signed-in salesman'));
const pop=await sql('lwb_order_flow_popups_setup.sql');
await db.exec(between(pop,'CREATE OR REPLACE FUNCTION public.lwb_flow_send','REVOKE ALL ON FUNCTION public.lwb_flow_send'));
await db.exec(await sql('lwb_bill_before_loading_setup.sql'));
await db.exec(await sql('lwb_bill_change_setup.sql'));
await db.exec(await sql('lwb_bill_change_setup.sql'));  // safe to run again
// Stock: stand-in for lwb_stock_transfer_setup.sql (moves table, base stock, today) + the stock file.
await db.exec(`
ALTER TABLE public.sku_master ADD COLUMN id uuid DEFAULT gen_random_uuid(), ADD COLUMN pcs_per_case int DEFAULT 24;
CREATE TABLE public.stock_now(sku_id uuid primary key,saleable_pcs numeric);
CREATE TABLE public.lwb_stock_moves(id bigserial primary key,batch_id uuid not null,kind text not null CHECK (kind IN ('TRANSFER','DESTROY','COMPANY_RETURN','TO_SALEABLE')),
  from_bucket text not null,to_bucket text not null,sku_id uuid not null,sku_name text not null,pcs_per_case int not null,qty_pcs int not null CHECK (qty_pcs>0),requested_pcs int not null,
  move_date date not null,reason text not null,note text,source text not null default 'MANUAL' CHECK (source IN ('MANUAL','AUDIT')),status text not null default 'PENDING',
  requested_by uuid,requested_at timestamptz default now(),decided_by uuid,decided_at timestamptz,decision_note text,
  CHECK (from_bucket IN ('SALEABLE','DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOSS')),
  CHECK (to_bucket IN ('SALEABLE','DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOSS','DESTROYED','COMPANY_RETURN')),CHECK (from_bucket<>to_bucket));
CREATE FUNCTION public.lwb_stx_today() RETURNS date LANGUAGE sql AS $$ SELECT current_date $$;
CREATE FUNCTION public.lwb_stx_base() RETURNS TABLE(sku_id uuid,saleable_pcs numeric,damaged_pcs numeric) LANGUAGE sql STABLE AS $$
  SELECT s.id,coalesce(n.saleable_pcs,0),0::numeric FROM public.sku_master s LEFT JOIN public.stock_now n ON n.sku_id=s.id $$;
`);
await db.exec(await sql('lwb_bill_change_stock_setup.sql'));
await db.exec(await sql('lwb_bill_change_stock_setup.sql'));  // safe to run again
await db.exec(await sql('lwb_bill_change_sales_head_setup.sql'));
await db.exec(await sql('lwb_bill_change_sales_head_setup.sql'));  // safe to run again
await db.exec('ALTER TABLE public.orders ADD COLUMN total_weight numeric; ALTER TABLE public.sku_master ADD COLUMN unit_weight_kg numeric');
await db.exec(await sql('lwb_bill_change_po_sync_setup.sql'));
await db.exec(await sql('lwb_bill_change_po_sync_setup.sql'));  // safe to run again
await db.exec(await sql('lwb_bill_change_po_note_setup.sql'));
await db.exec(await sql('lwb_bill_change_po_note_setup.sql'));  // safe to run again
await db.exec(await sql('lwb_bill_change_loaded_later_fix.sql'));
await db.exec(await sql('lwb_bill_change_loaded_later_fix.sql'));  // safe to run again
await db.exec(await sql('lwb_bill_change_already_on_po_fix.sql'));
await db.exec(await sql('lwb_bill_change_already_on_po_fix.sql'));  // safe to run again
await db.exec('GRANT USAGE ON SCHEMA public,auth TO authenticated; GRANT SELECT,UPDATE ON orders TO authenticated');

const today=(await db.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
async function as(role){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[role]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const notes=async(id,type)=>(await db.query('select n.*,p.role from erp_notifications n join user_profiles p on p.id=n.user_id where order_id=$1 and notification_type=$2',[id,type])).rows;
const early=async()=>(await call('select public.lwb_bills_before_loading() j'))[0].j;
const billing=async()=>(await call('select public.lwb_party_billing(400) j'))[0].j;
const saveBill=(id,no,amount)=>call('select public.lwb_save_tally_bills($1,$2,$3::jsonb,null) r',[id,today,JSON.stringify([{no,amount}])]);

await db.exec("insert into sku_master(sku_name,is_active,unit_weight_kg) values ('THUMS UP 250',true,6),('THUMS UP 740',true,9),('MAAZA 600',true,12),('OLD SKU',false,null)");
const head=async id=>{const r=(await db.query('select total_qty::numeric q,total_amount::numeric a,total_weight::numeric w from orders where id=$1',[id])).rows[0];return [Number(r.q),Number(r.a),Number(r.w)]};
const items=async id=>(await db.query('select sku_name,approved_qty::int a,loaded_qty::int l,rate::numeric r from order_items where order_id=$1 order by id',[id])).rows;
const its=async id=>(await call('select public.lwb_bill_change_items($1) j',[id]))[0].j;
const req=(id,lines,reason='Wrong item loaded',bill=null)=>call('select public.lwb_bill_change_request($1,$2::jsonb,$3,$4,$5) j',[id,JSON.stringify(lines),reason,'note',bill]).then(r=>r[0].j);
const decide=(id,ok,reply=null)=>call('select public.lwb_bill_change_decide($1,$2,$3) j',[id,ok,reply]).then(r=>r[0].j);
const inv=async id=>(await db.query('select amount::numeric a,bills from lwb_tally_invoices where order_id=$1',[id])).rows[0];

let o;
test('setup: loaded PO with 2 lines, Tally bill in 2 names',async()=>{
 o=(await db.query("insert into orders(order_no,customer_name,status,created_by) values('PO-2001','SHREE JAGDISH TRADERS','loaded',$1) returning id",[ids.manager])).rows[0].id;
 await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,loaded_qty,rate) values ($1,'THUMS UP 250',40,40,40,400),($1,'THUMS UP 740',10,10,10,600)",[o]);
 await as('accounts');
 await call('select public.lwb_save_tally_bills($1,$2,$3::jsonb,null)',[o,today,JSON.stringify([{firm:'SHREE JAGDISH TRADERS',no:'S1',amount:14000},{firm:'JAGDISH AGENCY',no:'J1',amount:8000}])]);
 const t=await inv(o);assert.equal(Number(t.a),22000);assert.equal(t.bills[1].firm,'JAGDISH AGENCY');
});

test('Bill name does not make a party link; money stays on the main party',async()=>{
 assert.equal((await db.query('select count(*)::int c from lwb_tally_party_map')).rows[0].c,0);
 const b=(await call('select public.lwb_party_billing(400) j'))[0].j;
 assert.deepEqual(b.groups,[]);
 assert.equal(b.orders.find(x=>x.order_id===o).parent,'SHREE JAGDISH TRADERS');
});

test('Items popup data: loaded qty, SKU list',async()=>{
 const j=await its(o);
 assert.equal(j.qty_col,'loaded_qty');
 assert.deepEqual(j.items.map(i=>[i.sku_name,Number(i.qty)]),[['THUMS UP 250',40],['THUMS UP 740',10]]);
 assert.ok(j.skus.includes('MAAZA 600')&&!j.skus.includes('OLD SKU'));
});

let ch;
test('Accounts change -> waits for Admin, bell with the difference, nothing changed yet',async()=>{
 const j=await its(o),[a,b]=j.items;
 // 5 cases of 250 were really 740; 250 rate 400 -> 390; Maaza 2 cases added
 const r=await req(o,[{item_id:a.item_id,sku_name:'THUMS UP 250',qty:35,rate:390},{item_id:b.item_id,sku_name:'THUMS UP 740',qty:15,rate:600},{sku_name:'MAAZA 600',qty:2,rate:500}],'Wrong item loaded','J1');
 assert.equal(r.status,'WAITING');
 // old 40*400+10*600=22000, new 35*390+15*600+2*500=23650
 assert.equal(Number(r.diff),1650);ch=r.id;
 assert.deepEqual((await items(o)).map(i=>i.l),[40,10]);
 const bell=(await notes(o,'BILL_CHANGE_APPROVAL'));
 assert.deepEqual(bell.map(n=>n.role).sort(),['admin','manager']);
 assert.match(bell[0].message,/PO-2001 · SHREE JAGDISH TRADERS · Rs 22000\.00 -> Rs 23650\.00 \(\+Rs 1650\.00\)/);
 const l=(await call('select public.lwb_bill_change_list(30) j'))[0].j;
 assert.equal(l.length,1);assert.equal(l[0].order_no,'PO-2001');
 assert.deepEqual(l[0].lines.map(x=>x.kind),[['QTY','RATE'],['QTY'],['ADD']]);
});

test('Only Admin or Sales Head decides; warehouse cannot even read',async()=>{
 await assert.rejects(decide(ch,true),/Only Admin or Sales Head/);
 await as('manager');
 assert.equal((await call('select public.lwb_bill_change_list(30) j'))[0].j.length,1);
 assert.equal((await its(o)).order_no,'PO-2001');
 await as('warehouse');
 await assert.rejects(call('select public.lwb_bill_change_list(30)'),/Admin \/ Accounts/);
 await assert.rejects(req(o,[{sku_name:'MAAZA 600',qty:1,rate:1}]),/Only active Accounts or Admin/);
});

test('Admin approves -> PO lines change, chosen Tally bill line takes the difference, To collect follows',async()=>{
 await as('admin');
 const r=await decide(ch,true,'ok');
 assert.equal(r.status,'APPROVED');
 const it=await items(o);
 assert.deepEqual(it.map(i=>[i.sku_name,i.l,Number(i.r)]),[['THUMS UP 250',35,390],['THUMS UP 740',15,600],['MAAZA 600',2,500]]);
 const t=await inv(o);
 assert.equal(Number(t.a),23650);
 assert.deepEqual(t.bills.map(b=>Number(b.amount)),[14000,9650]);
 // the PO header follows the billed (loaded) qty: 35+15+2 CS, 23650, new Maaza line weight from SKU Master
 const [q,a]=await head(o);assert.deepEqual([q,a],[52,23650]);
 // approved qty follows the loaded change (sales screens count approved), the PO keeps a note of the change
 assert.deepEqual(it.map(i=>i.a),[35,15,2]);
 const bc=(await db.query('select bill_changes from orders where id=$1',[o])).rows[0].bill_changes;
 assert.equal(bc.length,1);assert.equal(Number(bc[0].diff),1650);assert.equal(bc[0].ok_by,'admin user');assert.equal(bc[0].by,'accounts user');
 assert.deepEqual(bc[0].lines.map(l=>[l.sku_old,l.qty_old,l.qty]),[['THUMS UP 250',40,35],['THUMS UP 740',10,15],[null,0,2]]);
 assert.equal(Number((await db.query("select unit_weight from order_items where order_id=$1 and sku_name='MAAZA 600'",[o])).rows[0].unit_weight),12);
 const row=(await call('select public.lwb_party_billing(400) j'))[0].j.orders.find(x=>x.order_id===o);
 assert.equal(Number(row.due),23650);
 assert.equal((await db.query("select count(*)::int c from erp_notifications where order_id=$1 and notification_type='BILL_CHANGE_APPROVAL' and not is_read",[o])).rows[0].c,0);
 assert.equal((await notes(o,'BILL_CHANGE_APPROVED')).map(n=>n.role).join(),'accounts');
 await assert.rejects(decide(ch,true),/already approved/);
});

test('SKU replaced on a line; send back changes nothing',async()=>{
 await as('accounts');
 const j=await its(o);
 const r=await req(o,j.items.map(i=>({item_id:i.item_id,sku_name:i.sku_name==='MAAZA 600'?'THUMS UP 250':i.sku_name,qty:Number(i.qty),rate:Number(i.rate)})).filter(x=>x.sku_name!=='THUMS UP 250'||x.qty!==35));
 // THUMS UP 250 line left out = removed; Maaza line becomes THUMS UP 250
 const c=(await call('select public.lwb_bill_change_list(30) j'))[0].j.find(x=>x.id===r.id);
 assert.deepEqual(c.lines.map(x=>[x.sku_old,x.sku,x.kind]).sort(),[['MAAZA 600','THUMS UP 250',['SKU']],['THUMS UP 250','THUMS UP 250',['REMOVE']]]);
 await as('manager');  // Sales Head can send back too (16 Nov 2026)
 await decide(r.id,false,'talk to me');
 assert.deepEqual((await items(o)).map(i=>i.sku_name),['THUMS UP 250','THUMS UP 740','MAAZA 600']);
 assert.equal(Number((await inv(o)).a),23650);
 assert.match((await notes(o,'BILL_CHANGE_SENT_BACK'))[0].message,/talk to me/);
 assert.equal((await db.query('select jsonb_array_length(bill_changes) n from orders where id=$1',[o])).rows[0].n,1);
});

test('Stale request refused; Admin own change applied at once; checks',async()=>{
 await as('accounts');
 let j=await its(o);
 const r=await req(o,j.items.map(i=>({item_id:i.item_id,sku_name:i.sku_name,qty:Number(i.qty)+(i.sku_name==='MAAZA 600'?1:0),rate:Number(i.rate)})));
 await db.query("update order_items set loaded_qty=4 where order_id=$1 and sku_name='MAAZA 600'",[o]);
 await as('admin');
 await assert.rejects(decide(r.id,true),/STALE/);
 await db.query("update order_items set loaded_qty=2 where order_id=$1 and sku_name='MAAZA 600'",[o]);
 j=await its(o);
 const a=await req(o,j.items.map(i=>({item_id:i.item_id,sku_name:i.sku_name,qty:Number(i.qty),rate:i.sku_name==='MAAZA 600'?450:Number(i.rate)})),null);
 assert.equal(a.status,'APPROVED');assert.equal(Number(a.diff),-100);
 assert.equal(Number((await inv(o)).a),23550);
 // the older waiting request was replaced
 assert.equal((await db.query("select status from lwb_bill_changes where id=$1",[r.id])).rows[0].status,'REPLACED');
 await as('accounts');
 j=await its(o);
 const same=j.items.map(i=>({item_id:i.item_id,sku_name:i.sku_name,qty:Number(i.qty),rate:Number(i.rate)}));
 await assert.rejects(req(o,same),/Nothing changed/);
 await assert.rejects(req(o,[...same,{sku_name:'OLD SKU',qty:1,rate:10}]),/not in the SKU Master/);
 await assert.rejects(req(o,[...same,{sku_name:'MAAZA 600',qty:1,rate:10}]),/two lines/);
 await assert.rejects(req(o,same.map(x=>({...x,qty:x.qty+1})),''),/reason/);
});

test('Before loading the approved qty changes',async()=>{
 const p=(await db.query("insert into orders(order_no,customer_name,status) values('PO-2002','RAM STORES','approved') returning id")).rows[0].id;
 await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values ($1,'THUMS UP 250',10,10,400)",[p]);
 await as('admin');
 const j=await its(p);assert.equal(j.qty_col,'approved_qty');
 await req(p,[{item_id:j.items[0].item_id,sku_name:'THUMS UP 250',qty:12,rate:400}]);
 const it=await items(p);assert.equal(it[0].a,12);assert.equal(it[0].l,null);
 await db.query("update order_items set unit_weight=6 where order_id=$1",[p]);
 const j2=await its(p);
 await req(p,[{item_id:j2.items[0].item_id,sku_name:'THUMS UP 250',qty:11,rate:410}]);
 assert.deepEqual(await head(p),[11,4510,66]);
 assert.equal(Number((await db.query("select amount from order_items where order_id=$1",[p])).rows[0].amount),4510);
 const q=(await db.query("insert into orders(order_no,customer_name,status) values('PO-2003','RAM STORES','pending') returning id")).rows[0].id;
 await assert.rejects(req(q,[{sku_name:'MAAZA 600',qty:1,rate:1}]),/Only an approved PO/);
});

// ---- Godown stock follows an approved change after loading / delivery ----
const moves=async id=>(await db.query("select sku_name,from_bucket f,to_bucket t,qty_pcs::int q,kind,source from lwb_stock_moves where order_id=$1 order by sku_name",[id])).rows;
let d;
test('Delivered PO: Accounts change waits, no stock yet; Admin approves -> stock follows, per SKU',async()=>{
 d=(await db.query("insert into orders(order_no,customer_name,status) values('LXY-00104','S B TRADING','delivered') returning id")).rows[0].id;
 await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,loaded_qty,rate) values ($1,'THUMS UP 250',50,50,50,605),($1,'THUMS UP 740',25,25,25,670),($1,'MAAZA 600',10,10,10,500)",[d]);
 await as('accounts');
 const j=await its(d);assert.equal(j.qty_col,'loaded_qty');
 const [a,b,m]=j.items;  // sorted by SKU: MAAZA 600, THUMS UP 250, THUMS UP 740
 // Maaza line left out = removed (10 back), 250: 50 -> 49 (1 back), 740: 25 -> 27 (2 more out)
 const r=await req(d,[{item_id:b.item_id,sku_name:'THUMS UP 250',qty:49,rate:605},{item_id:m.item_id,sku_name:'THUMS UP 740',qty:27,rate:670}],'Less qty reached');
 assert.equal(r.status,'WAITING');
 assert.deepEqual(await moves(d),[]);
 await as('admin');
 await decide(r.id,true);
 assert.deepEqual(await moves(d),[
  {sku_name:'MAAZA 600',f:'PARTY',t:'SALEABLE',q:240,kind:'BILL_CHANGE',source:'BILL_CHANGE'},
  {sku_name:'THUMS UP 250',f:'PARTY',t:'SALEABLE',q:24,kind:'BILL_CHANGE',source:'BILL_CHANGE'},
  {sku_name:'THUMS UP 740',f:'SALEABLE',t:'PARTY',q:48,kind:'BILL_CHANGE',source:'BILL_CHANGE'}]);
 const st=(await db.query('select stock_applied s from lwb_bill_changes where id=$1',[r.id])).rows[0].s;
 assert.deepEqual(st.map(x=>[x.sku,Number(x.cases)]),[['MAAZA 600',10],['THUMS UP 250',1],['THUMS UP 740',-2]]);
});

test('SKU replaced after delivery: old SKU back, new SKU out; rate change moves nothing',async()=>{
 await as('admin');
 let j=await its(d);
 const it=j.items.filter(i=>Number(i.qty)>0);
 const t250=it.find(i=>i.sku_name==='THUMS UP 250');
 const r=await req(d,it.map(i=>({item_id:i.item_id,sku_name:i===t250?'MAAZA 600':i.sku_name,qty:Number(i.qty),rate:Number(i.rate)})));
 const mv=(await db.query("select sku_name,from_bucket f,qty_pcs::int q from lwb_stock_moves where bill_change_id=$1 order by sku_name",[r.id])).rows;
 assert.deepEqual(mv,[{sku_name:'MAAZA 600',f:'SALEABLE',q:49*24},{sku_name:'THUMS UP 250',f:'PARTY',q:49*24}]);
 j=await its(d);
 const r2=await req(d,j.items.filter(i=>Number(i.qty)>0).map(i=>({item_id:i.item_id,sku_name:i.sku_name,qty:Number(i.qty),rate:Number(i.rate)+1})));
 assert.equal((await db.query('select count(*)::int c from lwb_stock_moves where bill_change_id=$1',[r2.id])).rows[0].c,0);
});

test('Live stock that already follows loaded qty is not counted twice',async()=>{
 await db.exec(`CREATE OR REPLACE FUNCTION public.lwb_stx_base() RETURNS TABLE(sku_id uuid,saleable_pcs numeric,damaged_pcs numeric) LANGUAGE sql STABLE AS $$
  SELECT s.id,10000-coalesce((SELECT sum(i.loaded_qty) FROM public.order_items i WHERE upper(i.sku_name)=upper(s.sku_name)),0)*s.pcs_per_case,0::numeric FROM public.sku_master s $$`);
 await as('admin');
 const j=await its(d);
 const it=j.items.filter(i=>Number(i.qty)>0);
 const r=await req(d,it.map(i=>({item_id:i.item_id,sku_name:i.sku_name,qty:Number(i.qty)-1,rate:Number(i.rate)})));
 assert.equal((await db.query('select count(*)::int c from lwb_stock_moves where bill_change_id=$1',[r.id])).rows[0].c,0);
 const st=(await db.query('select stock_applied s from lwb_bill_changes where id=$1',[r.id])).rows[0].s;
 assert.ok(st.length===it.length&&st.every(x=>Number(x.cases)===1));
});

test('Before loading no stock moves',async()=>{
 const p=(await db.query("insert into orders(order_no,customer_name,status) values('LXY-00200','RAM STORES','approved') returning id")).rows[0].id;
 await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values ($1,'THUMS UP 250',10,10,400)",[p]);
 await as('admin');
 const j=await its(p);
 await req(p,[{item_id:j.items[0].item_id,sku_name:'THUMS UP 250',qty:5,rate:400}]);
 assert.deepEqual(await moves(p),[]);
});

// ---- 19 Nov 2026 (LXY-00441): asked before loading, PO loaded + Tally bill entered at the new value since ----
test('Asked before loading, loaded + billed at new value since: Admin approve works, stock back, bill untouched',async()=>{
 await db.exec(`CREATE OR REPLACE FUNCTION public.lwb_stx_base() RETURNS TABLE(sku_id uuid,saleable_pcs numeric,damaged_pcs numeric) LANGUAGE sql STABLE AS $$
  SELECT s.id,coalesce(n.saleable_pcs,0),0::numeric FROM public.sku_master s LEFT JOIN public.stock_now n ON n.sku_id=s.id $$`);
 const p=(await db.query("insert into orders(order_no,customer_name,status) values('LXY-00441','AMBALAL TOBECO','approved') returning id")).rows[0].id;
 await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values ($1,'MAAZA 600',10,10,665),($1,'THUMS UP 250',5,5,455)",[p]);
 await as('accounts');
 const j=await its(p);assert.equal(j.qty_col,'approved_qty');
 const t=j.items.find(i=>i.sku_name==='THUMS UP 250');
 const r=await req(p,[{item_id:t.item_id,sku_name:'THUMS UP 250',qty:5,rate:455}],'Qty change before loading');
 assert.equal(Number(r.diff),-6650);
 // loaded with the old qty, then the Tally bill entered at the new value 2275
 await db.query("update orders set status='loaded' where id=$1",[p]);
 await db.query("update order_items set loaded_qty=approved_qty where order_id=$1",[p]);
 await saveBill(p,'T441',2275);
 await as('admin');
 const d=await decide(r.id,true);
 assert.equal(d.status,'APPROVED');assert.equal(d.bill.already,true);
 assert.equal(Number((await inv(p)).a),2275);
 assert.deepEqual((await items(p)).map(i=>[i.sku_name,i.a,i.l]),[['MAAZA 600',0,0],['THUMS UP 250',5,5]]);
 assert.deepEqual((await head(p)).slice(0,2),[5,2275]);
 assert.deepEqual(await moves(p),[{sku_name:'MAAZA 600',f:'PARTY',t:'SALEABLE',q:240,kind:'BILL_CHANGE',source:'BILL_CHANGE'}]);
 assert.equal((await db.query('select qty_col from lwb_bill_changes where id=$1',[r.id])).rows[0].qty_col,'loaded_qty');
});

test('Asked before loading, loaded with another qty since: clear send-back message',async()=>{
 const p=(await db.query("insert into orders(order_no,customer_name,status) values('LXY-00442','RAM STORES','approved') returning id")).rows[0].id;
 await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values ($1,'MAAZA 600',10,10,500)",[p]);
 await as('accounts');
 const j=await its(p);
 const r=await req(p,[{item_id:j.items[0].item_id,sku_name:'MAAZA 600',qty:6,rate:500}],'Qty change before loading');
 await db.query("update orders set status='loaded' where id=$1",[p]);
 await db.query("update order_items set loaded_qty=8 where order_id=$1",[p]);
 await as('admin');
 await assert.rejects(decide(r.id,true),/asked before loading, and MAAZA 600 was loaded 8 \(not 10\)/);
 assert.equal((await db.query('select status,qty_col from lwb_bill_changes where id=$1',[r.id])).rows[0].qty_col,'approved_qty');
});

// ---- 24 Dec 2026 (LXY-00836, LXY-00704): the Sales Head made the same change with Edit PO before the approval ----
test('Same change already on the PO: Approve closes the request, PO, stock and bill stay',async()=>{
 const p=(await db.query("insert into orders(order_no,customer_name,status) values('LXY-00836','SHREE DEV NARAYAN','approved') returning id")).rows[0].id;
 await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values ($1,'MAAZA 600',10,10,475),($1,'THUMS UP 250',20,20,455),($1,'THUMS UP 740',30,30,410)",[p]);
 await as('accounts');
 const j=await its(p),id=n=>j.items.find(i=>i.sku_name===n).item_id;
 // Maaza removed, THUMS UP 250 fewer cases and new rate, THUMS UP 740 same
 const r=await req(p,[{item_id:id('THUMS UP 250'),sku_name:'THUMS UP 250',qty:15,rate:460},{item_id:id('THUMS UP 740'),sku_name:'THUMS UP 740',qty:30,rate:410}],'Qty change before loading');
 await saveBill(p,'T836',19201);  // Tally round off: Rs 1 more
 const bill=Number((await inv(p)).a);
 // only one of the two lines done: still refused
 await db.query("update orders set status='loaded' where id=$1",[p]);
 await db.query("delete from order_items where order_id=$1 and sku_name='MAAZA 600'",[p]);
 await db.query("update order_items set loaded_qty=approved_qty where order_id=$1",[p]);
 await as('admin');
 await assert.rejects(decide(r.id,true),/STALE/);
 await db.query("update order_items set loaded_qty=15,rate=460 where order_id=$1 and sku_name='THUMS UP 250'",[p]);
 const d=await decide(r.id,true);
 assert.equal(d.status,'APPROVED');assert.equal(d.bill.already,true);
 assert.deepEqual(await items(p),[{sku_name:'THUMS UP 250',a:15,l:15,r:'460'},{sku_name:'THUMS UP 740',a:30,l:30,r:'410'}]);
 assert.deepEqual((await head(p)).slice(0,2),[45,19200]);
 assert.equal(bill,19201);assert.equal(Number((await inv(p)).a),19201);
 assert.deepEqual(await moves(p),[]);
});

test('Same change already on the PO, Tally bill still old: only the bill follows; no Tally bill: just closes',async()=>{
 for(const [no,bill,want] of [['LXY-00704',175501,148501],['LXY-00705',null,null],['LXY-00706',160000,160000]]){
  const p=(await db.query("insert into orders(order_no,customer_name,status) values($1,'SHREE JAGDISH TRADER','approved') returning id",[no])).rows[0].id;
  await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,rate) values ($1,'THUMS UP 250',390,390,450)",[p]);
  await as('accounts');
  const j=await its(p);
  const r=await req(p,[{item_id:j.items[0].item_id,sku_name:'THUMS UP 250',qty:330,rate:450}],'Qty change before loading');
  if(bill)await saveBill(p,'T'+no,bill);
  await db.query("update order_items set approved_qty=330,loaded_qty=330 where order_id=$1",[p]);
  await db.query("update orders set status='loaded' where id=$1",[p]);
  await as('admin');
  assert.equal((await decide(r.id,true)).status,'APPROVED');
  assert.deepEqual((await items(p)).map(i=>[i.a,i.l]),[[330,330]]);
  if(bill)assert.equal(Number((await inv(p)).a),want);
  assert.deepEqual(await moves(p),[]);
 }
});

// ---------------------------------------------------------------------------------------------------------------
// 30 Nov 2026 (lwb_po_step_roles_setup.sql): Accounts / Sales Head fix a PO only after delivery.
// Accounts -> Sales Head OK; Sales Head -> saved at once + "Tally this mismatch" task for Accounts; Admin any time.
// ---------------------------------------------------------------------------------------------------------------
test('After delivery only: Accounts asks Sales Head, Sales Head saves + Accounts task, Admin any time',async()=>{
 const core=await sql('lwb_core_table_write_rules.sql');
 await db.exec(between(core,'CREATE OR REPLACE FUNCTION public.lwb_active_role()','DO $rules$'));
 await db.exec(`CREATE TABLE public.lwb_tasks(id bigserial primary key,batch_id bigint,title text not null,details text,due_date date not null,priority text default 'NORMAL',
   status text default 'OPEN',assigned_to uuid not null,assigned_to_name text,assigned_to_role text,assigned_by uuid not null,assigned_by_name text,assigned_by_role text)`);
 await db.exec('ALTER TABLE public.orders ADD COLUMN transportation text');
 const f=await sql('lwb_po_step_roles_setup.sql');
 await db.exec(f);await db.exec(f); // safe to run again
 const mk=async(no,st,tr='GODOWN DELIVERY')=>{const id=(await db.query("insert into orders(order_no,customer_name,status,transportation) values($1,'NEW PARTY',$2,$3) returning id",[no,st,tr])).rows[0].id;
  await db.query("insert into order_items(order_id,sku_name,ordered_qty,approved_qty,loaded_qty,rate) values ($1,'MAAZA 600',10,10,$2,500)",[id,st==='approved'?null:10]);return id};
 const line=async id=>(await its(id)).items[0].item_id;
 // before delivery: Accounts and Sales Head refused (approved and loaded), Admin saves
 const ap=await mk('LXY-01','approved'),ld=await mk('LXY-02','loaded');
 for(const who of ['accounts','manager']){
  await as(who);
  for(const id of [ap,ld]){const it=await line(id);
   await assert.rejects(req(id,[{item_id:it,sku_name:'MAAZA 600',qty:9,rate:500}],'Less qty delivered'),/not delivered yet/)}
 }
 await as('accounts');assert.equal((await its(ld)).delivered,false);
 await as('admin');
 assert.equal((await req(ap,[{item_id:await line(ap),sku_name:'MAAZA 600',qty:9,rate:500}],null)).status,'APPROVED');
 // driver reported Delivered -> Accounts asks, the bell says Sales Head OK
 await db.query("insert into lwb_delivery_reports(order_id,delivery_status) values($1,'DELIVERED')",[ld]);
 await as('accounts');
 assert.equal((await its(ld)).delivered,true);assert.equal((await its(ld)).role,'accounts');
 const w=await req(ld,[{item_id:await line(ld),sku_name:'MAAZA 600',qty:8,rate:500}],'Less qty delivered');
 assert.equal(w.status,'WAITING');
 const bl=await notes(ld,'BILL_CHANGE_APPROVAL');
 assert.ok(bl.some(n=>n.role==='admin'&&/Sales Head OK needed/.test(n.title)));
 assert.ok(bl.some(n=>n.role==='manager'),'Sales Head gets the OK bell');
 assert.equal((await items(ld))[0].l,10,'nothing changes before OK');
 await as('accounts');await assert.rejects(decide(w.id,true),/Only Admin or Sales Head/);
 await as('manager');assert.equal((await decide(w.id,true)).status,'APPROVED');
 assert.equal((await items(ld))[0].l,8);
 assert.equal((await db.query('select count(*)::int n from lwb_tasks')).rows[0].n,0,'Accounts asked it: no task');
 // Sales Head fixes a delivered PO himself: saved at once, Accounts gets the task + bell
 await as('accounts');await saveBill(ld,'T900',4000);
 await as('manager');
 const h=await req(ld,[{item_id:await line(ld),sku_name:'MAAZA 600',qty:9,rate:500}],'Entry mismatch');
 assert.equal(h.status,'APPROVED');assert.equal(h.tally_task,true);
 assert.equal((await items(ld))[0].l,9);
 const t=(await db.query('select * from lwb_tasks')).rows;
 assert.equal(t.length,1);assert.equal(t[0].assigned_to,ids.accounts);assert.equal(t[0].priority,'URGENT');
 assert.match(t[0].title,/Tally this mismatch: LXY-02/);
 assert.match(t[0].details,/Rs 4000.00 → Rs 4500.00 \(\+Rs 500.00\).*MAAZA 600 8 → 9 CS.*Tally bill T900/);
 assert.equal((await notes(ld,'TASK_NEW')).filter(n=>n.role==='accounts').length,1);
 // Self Pickup counts as delivered once loaded
 const sp=await mk('LXY-03','loaded','SELF PICKUP');
 await as('accounts');assert.equal((await its(sp)).delivered,true);const spl=await line(sp);
 // Godown Manager cannot change items
 await as('warehouse');
 await assert.rejects(req(sp,[{item_id:spl,sku_name:'MAAZA 600',qty:9,rate:500}],'x'),/Only Admin, Sales Head or Accounts/);
});

test('PO steps: Loaded = Godown Manager / Admin, Delivered = driver / Admin, Sales Head refused',async()=>{
 await db.query("insert into auth.users values('00000000-0000-4000-8000-000000000009')");
 await db.query("insert into user_profiles values('00000000-0000-4000-8000-000000000009','driver',true,'driver user')");
 ids.driver='00000000-0000-4000-8000-000000000009';
 const id=(await db.query("insert into orders(order_no,customer_name,status) values('LXY-10','P','transport_allocated') returning id")).rows[0].id;
 const st=async s=>db.query('update orders set status=$2 where id=$1',[id,s]);
 await as('manager');
 await assert.rejects(st('loading'),/Only the Godown Manager doing the loading \(or Admin\) can mark LXY-10 loaded/);
 await assert.rejects(st('loaded'),/Godown Manager/);
 await as('warehouse');await st('loading');await st('loaded');
 await as('manager');
 await assert.rejects(st('delivered'),/Only the driver \(or Admin\) can mark LXY-10 delivered/);
 await as('warehouse');await assert.rejects(st('delivered'),/Only the driver/);
 await as('driver');await st('delivered');
 await as('admin');await st('loaded');await st('delivered');
 // other steps are not touched by this guard
 await as('manager');await st('delivered');
 const p2=(await db.query("insert into orders(order_no,customer_name,status) values('LXY-11','P','pending_approval') returning id")).rows[0].id;
 await db.query("update orders set status='approved' where id=$1",[p2]);
 // quick slip PO: the slip makes it loaded (Sales Head)
 await db.exec('CREATE TABLE IF NOT EXISTS public.lwb_quick_slips(order_id uuid primary key)');
 await db.query('insert into lwb_quick_slips values($1)',[p2]);
 await db.query("update orders set status='loaded' where id=$1",[p2]);
});

test('Return goods: Godown Manager / Admin check them, Sales Head refused',async()=>{
 await db.exec('ALTER TABLE public.lwb_driver_delivery_returns ADD COLUMN id bigserial, ADD COLUMN goods_received_at timestamptz');
 await db.exec(await sql('lwb_po_step_roles_setup.sql')); // trigger needs the column first
 await db.query("insert into lwb_driver_delivery_returns(order_id,status) values(gen_random_uuid(),'APPROVED'),(gen_random_uuid(),'APPROVED')");
 const r=(await db.query('select id from lwb_driver_delivery_returns where goods_received_at is null order by id')).rows.map(x=>x.id);
 const rcv=x=>db.query('update lwb_driver_delivery_returns set goods_received_at=now() where id=$1',[x]);
 await as('manager');await assert.rejects(rcv(r[0]),/checked by the Godown Manager or the Gate Pass holder/);
 await as('accounts');await assert.rejects(rcv(r[0]),/Godown Manager/);
 await as('warehouse');await rcv(r[0]);
 await as('admin');await rcv(r[1]);
});

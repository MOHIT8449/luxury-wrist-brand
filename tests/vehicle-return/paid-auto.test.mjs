import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_paid_delivered_auto_setup.sql on a tiny copy of the live tables (no live database).
const ids={admin:'00000000-0000-4000-8000-000000000001',accounts:'00000000-0000-4000-8000-000000000002',manager:'00000000-0000-4000-8000-000000000003',driver:'00000000-0000-4000-8000-000000000004',
  cashier:'00000000-0000-4000-8000-000000000005',vishal:'00000000-0000-4000-8000-000000000006'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean,mobile text);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,order_date timestamptz default now(),customer_name text,
  status text CHECK (status IN ('loaded','invoiced','dispatched','cancelled','approved','transport_allocated')),transportation text default 'DELIVERY',cash_buyer_name text,cash_buyer_mobile text,billed_by text);
CREATE TABLE public.dispatch_assignments(id uuid default gen_random_uuid() primary key,order_id uuid,vehicle_no text,transporter_name text,driver_name text,driver_mobile text,
  loading_completed_at timestamptz default now(),updated_at timestamptz default now());
CREATE TABLE public.lwb_po_out_delivery(order_id uuid primary key,out_at timestamptz default now());
CREATE TABLE public.lwb_dtrip(id bigserial primary key,status text,stops uuid[],started_at timestamptz);
CREATE TABLE public.lwb_delivery_reports(order_id uuid,delivery_status text,created_at timestamptz default now());
CREATE TABLE public.lwb_admin_order_marks(id uuid default gen_random_uuid() primary key,order_id uuid not null,kind text not null,mark_date date not null,old_status text,note text,
  marked_by uuid not null,marked_by_name text,marked_at timestamptz not null default now(),marked_by_role text,UNIQUE(order_id,kind));
CREATE TABLE public.lwb_tally_invoices(order_id uuid primary key,invoice_no text,amount numeric,entered_at timestamptz default now());
CREATE FUNCTION public.lwb_is_cash_sale_party(p text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT upper(btrim(p))='CASH SALE' $$;
CREATE TABLE public.lwb_tally_payments(order_id uuid,amount numeric,cancelled_at timestamptz,receipt_id uuid,party text,created_by uuid,created_at timestamptz default now());
CREATE TABLE public.lwb_party_allocs(order_id uuid,amount numeric,cancelled_at timestamptz,created_by uuid,created_at timestamptz default now(),receipt_id uuid);
CREATE TABLE public.lwb_gate_returns(id uuid default gen_random_uuid() primary key,order_id uuid,status text);
CREATE TABLE public.lwb_user_page_access(user_id uuid primary key,hidden text[] not null default '{}',extra text[] not null default '{}');
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE FUNCTION public.lwb_order_office_paid(p_order_id uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT round(COALESCE((SELECT sum(p.amount) FROM public.lwb_tally_payments p WHERE p.order_id = p_order_id AND p.cancelled_at IS NULL),0)
             + COALESCE((SELECT sum(a.amount) FROM public.lwb_party_allocs a WHERE a.order_id = p_order_id AND a.cancelled_at IS NULL),0), 2) $$;
CREATE FUNCTION public.lwb_order_party(c text,b text,m text,v text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT CASE WHEN v='VIHA' THEN 'VIHA ENTERPRISE' ELSE c END $$;
CREATE FUNCTION public.lwb_order_company(p uuid) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT null::uuid $$;
CREATE FUNCTION public.lwb_party_key(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT btrim(regexp_replace(upper(coalesce(p,'')), '[^A-Z0-9]+', ' ', 'g')) $$;
CREATE FUNCTION public.lwb_party_parent(p text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT btrim(p) $$;
CREATE FUNCTION public.lwb_tally_staff() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role IN ('accounts','admin')) $$;
CREATE FUNCTION public.lwb_acc_cashier() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.active AND p.role='cashier') $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
await db.query(`insert into user_profiles values($1,'Mohit','admin',true,null),($2,'Yogesh','accounts',true,null),($3,'Vinesh','manager',true,null),($4,'Mahesh','driver',true,'+91 82387 94124'),($5,'Kiran','cashier',true,null),($6,'VISHAL PATEL','manager',true,null)`,
  [ids.admin,ids.accounts,ids.manager,ids.driver,ids.cashier,ids.vishal]);
// Vishal is a Sales Head login with the Cashier page ticked (as on the live database).
await db.query(`insert into lwb_user_page_access(user_id,extra) values($1,'{accounts-dashboard.html#cash,credit-note.html}'),($2,'{credit-note.html}')`,[ids.vishal,ids.manager]);
// the live guard on orders.status: only the driver / Admin may set delivered (28 Dec 2026: it stopped the Cashier)
await db.exec("CREATE FUNCTION public.lwb_active_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT lower(role) FROM public.user_profiles WHERE id=auth.uid() AND active $$");
{const g=await readFile(new URL('../../lwb_po_step_roles_setup.sql',import.meta.url),'utf8'),i=g.indexOf('CREATE OR REPLACE FUNCTION public.lwb_orders_step_role_guard()'),e='EXECUTE FUNCTION public.lwb_orders_step_role_guard();';
  await db.exec(g.slice(i,g.indexOf(e)+e.length))}
await db.exec(await readFile(new URL('../../lwb_vehicle_return_setup.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../../lwb_out_new_money_setup.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../../lwb_payment_delivered_setup.sql',import.meta.url),'utf8'));
await db.query(`update lwb_out_rule set closed_until='-infinity'`);   // the old ones: own test in vehicle-return.test.mjs

const sql=await readFile(new URL('../../lwb_paid_delivered_auto_setup.sql',import.meta.url),'utf8');
// days = loaded so many days ago; paid = [amount, days ago]
async function po(no,{days=2,bill=10000,paid=[10000,1],out=true,tr='DELIVERY',alloc=false}={}){
  const id=(await db.query(`insert into orders(order_no,customer_name,status,transportation) values($1,'P','loaded',$2) returning id`,[no,tr])).rows[0].id;
  await db.query(`insert into dispatch_assignments(order_id,vehicle_no,loading_completed_at) values($1,'V',now()-make_interval(days=>$2::int))`,[id,days]);
  if(out)await db.query('insert into lwb_po_out_delivery(order_id) values($1)',[id]);
  if(bill)await db.query('insert into lwb_tally_invoices(order_id,invoice_no,amount) values($1,$2,$3)',[id,no,bill]);
  if(paid)await db.query(`with r as (insert into lwb_tally_payments(order_id,receipt_id,amount,created_by,created_at) values($5,gen_random_uuid(),$2,$3,now()-make_interval(days=>$4::int)) returning receipt_id)
    insert into lwb_party_allocs(order_id,amount,created_by,created_at,receipt_id) select $1,$2,$3,now()-make_interval(days=>$6::int),receipt_id from r where $7`,[id,paid[0],ids.cashier,paid[1],alloc?null:id,paid[2]??paid[1],alloc]);
  return id;
}
const marked=async()=>(await db.query(`select o.order_no n from lwb_admin_order_marks m join orders o on o.id=m.order_id where m.kind='DELIVERED' order by 1`)).rows.map(x=>x.n);
const sweep=()=>db.query('select lwb_paid_deliver_sweep() n').then(r=>r.rows[0].n);

test('install marks old paid POs only; Undo is respected; later payments follow',async()=>{
  const a=await po('A paid');await po('B split',{alloc:true});await po('C 125 short',{bill:10800,paid:[10675,1]});await po('D self',{tr:'SELF PICKUP | X',days:0,paid:[10000,1]});
  const e=await po('E transporter self',{days:0,bill:23475,paid:[23472,0]});await db.query(`update dispatch_assignments set transporter_name='SELF PICKUP' where order_id=$1`,[e]);
  await po('F part',{paid:[2000,1],alloc:true});await po('m old advance',{paid:[900,30,1],alloc:true});const late=await po('n unpaid',{paid:null});await po('o today',{days:0,paid:[10000,0]});await po('p advance',{paid:[10000,5]});
  await po('q godown',{out:false});await po('r no bill',{bill:0});await po('s part today',{days:0,paid:[5000,0]});await po('t direct',{tr:'DIRECT VEHICLE'});
  const d=await po('u driver said no');await db.query(`insert into lwb_delivery_reports values($1,'NOT_DELIVERED')`,[d]);
  const x=await po('v cancelled');await db.query('update lwb_tally_payments set cancelled_at=now() where order_id=$1',[x]);
  await db.exec(sql);
  assert.deepEqual(await marked(),['A paid','B split','C 125 short','D self','E transporter self','F part']);
  const m=(await db.query(`select note,marked_by,marked_by_name n,marked_by_role r,old_status s from lwb_admin_order_marks where order_id=$1`,[a])).rows[0];
  assert.deepEqual(m,{note:'Payment collected · paid Rs 10000 of Rs 10000',marked_by:ids.cashier,n:'Payment received',r:'AUTO',s:'loaded'});
  // nothing of these is asked at night
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids.cashier]);
  const todo=(await db.query('select lwb_out_day(null) r')).rows[0].r.rows.filter(r=>r.todo).map(r=>r.order_no);
  assert.ok(!todo.some(n=>/^[A-F] /.test(n)),todo.join());assert.ok(todo.includes('m old advance'));
  assert.equal(await sweep(),0);
  await db.query('delete from lwb_admin_order_marks where order_id=$1',[a]);assert.equal(await sweep(),0,'Undo stays undone');
  await db.query('insert into lwb_tally_payments(order_id,amount,created_by) values($1,10000,$2)',[late,ids.cashier]);assert.equal(await sweep(),1);
  assert.ok((await marked()).includes('n unpaid'));
  await db.exec(sql);assert.ok(!(await marked()).includes('A paid'));
  await assert.rejects(db.exec(`set role authenticated; select lwb_paid_deliver_sweep()`),/permission denied/);await db.exec('reset role');
});

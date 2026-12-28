import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_vehicle_return_setup.sql + lwb_payment_delivered_setup.sql on a tiny copy of the live tables (no live database).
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
CREATE TABLE public.lwb_party_allocs(order_id uuid,amount numeric,cancelled_at timestamptz,receipt_id uuid);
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

async function po(no,{mobile='9537235319',driver='AMBABHAI',vehicle='GJ05CT5991',out=true,trip=false,status='loaded',transportation='DELIVERY'}={}){
  const id=(await db.query(`insert into orders(order_no,customer_name,status,transportation) values($1,'SHREE DEV NARAYAN',$2,$3) returning id`,[no,status,transportation])).rows[0].id;
  await db.query('insert into dispatch_assignments(order_id,vehicle_no,driver_name,driver_mobile) values($1,$2,$3,$4)',[id,vehicle,driver,mobile]);
  if(out)await db.query('insert into lwb_po_out_delivery(order_id) values($1)',[id]);
  if(trip)await db.query(`insert into lwb_dtrip(status,stops,started_at) values('STARTED',array[$1::uuid],now())`,[id]);
  return id;
}
async function as(who,q,p){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);return db.query(q,p)}
const list=who=>as(who,'select lwb_vret_list() r').then(x=>x.rows[0].r);
const deliver=(who,ids_,note=null)=>as(who,'select lwb_vret_deliver($1::uuid[],$2) r',[ids_,note]).then(x=>x.rows[0].r);

test('only Admin and the Cashier (role, or the Cashier page ticked) open the list; app flag',async()=>{
  const a=await po('LXY-1');
  const b=await po('LXY-2',{mobile:'8238794124',driver:'MAHESH VASAVA',vehicle:'GJ38TA1757'});
  const c=await po('LXY-3',{out:false});                 // still in the godown
  const d=await po('LXY-4',{out:false,trip:true});       // trip started with the OTP
  const e=await po('LXY-5',{transportation:'SELF PICKUP'});
  for(const w of ['manager','accounts','driver'])await assert.rejects(list(w),/Only Admin or the Cashier/);
  assert.ok((await list('vishal')).length>=3);assert.ok((await list('cashier')).length>=3);
  const r=await list('admin');
  const got=Object.fromEntries(r.map(x=>[x.order_no,x]));
  assert.ok(got['LXY-1']&&got['LXY-2']&&got['LXY-4']);
  assert.ok(!got['LXY-3']&&!got['LXY-5']);
  assert.equal(got['LXY-1'].has_app,false);
  assert.equal(got['LXY-2'].has_app,true);
  for(const id of [a,b,c,d,e])await db.query('update orders set status=$2 where id=$1',[id,'cancelled']);
});

test('Cashier marks Delivered: one button, note keeps what was paid; Make-bill bell when no bill',async()=>{
  const a=await po('LXY-10'),b=await po('LXY-11');
  await db.query(`insert into lwb_tally_invoices values($1,'T-11',1000)`,[b]);
  await db.query('insert into lwb_tally_payments values($1,400,null)',[b]);
  await db.query(`insert into lwb_gate_returns(order_id,status) values($1,'COUNTED')`,[b]);
  assert.equal((await list('vishal')).find(x=>x.order_id===b).returned,true);
  const r=await deliver('vishal',[a,b,a],'Back at 6 pm');
  assert.equal(r.delivered,2);assert.deepEqual([...r.orders].sort(),['LXY-10','LXY-11']);
  const m=Object.fromEntries((await db.query(`select order_id,kind,marked_by_name,marked_by_role,note,old_status from lwb_admin_order_marks where order_id=any($1)`,[[a,b]])).rows.map(x=>[x.order_id,x]));
  assert.equal(m[a].kind,'DELIVERED');assert.equal(m[a].marked_by_name,'VISHAL PATEL');assert.equal(m[a].marked_by_role,'CASHIER');
  assert.equal(m[a].note,'Vehicle Return · bill not made · Back at 6 pm');assert.equal(m[b].note,'Vehicle Return · paid Rs 400 of Rs 1000 · Back at 6 pm');
  assert.equal(m[a].old_status,'loaded');
  assert.equal((await db.query('select status from orders where id=$1',[a])).rows[0].status,'loaded');
  assert.equal((await db.query(`select count(*)::int n from erp_notifications where order_id=$1 and notification_type='TALLY_BILL_PENDING' and user_id=$2`,[a,ids.accounts])).rows[0].n,1);
  assert.equal((await db.query(`select count(*)::int n from erp_notifications where order_id=$1`,[b])).rows[0].n,0);
  assert.ok(!(await list('cashier')).some(x=>x.order_id===a||x.order_id===b));
  await assert.rejects(deliver('cashier',[a]),/already delivered/);
});

test('a PO of an app driver: the Cashier can too (28 Dec 2026); all or nothing',async()=>{
  const a=await po('LXY-30',{mobile:'8238794124'});
  const b=await po('LXY-31');
  const c=await po('LXY-32',{out:false});
  await assert.rejects(deliver('cashier',[a,b,c]),/not gone out/);
  assert.equal((await db.query(`select count(*)::int n from lwb_admin_order_marks where order_id=$1`,[a])).rows[0].n,0);
  assert.equal((await db.query(`select count(*)::int n from lwb_admin_order_marks where order_id=$1`,[b])).rows[0].n,0);
  assert.equal((await deliver('cashier',[a])).delivered,1);
  assert.equal((await deliver('admin',[b])).delivered,1);
  assert.equal((await db.query(`select marked_by_role r from lwb_admin_order_marks where order_id=$1`,[a])).rows[0].r,'CASHIER');
  assert.equal((await db.query(`select marked_by_role r from lwb_admin_order_marks where order_id=$1`,[b])).rows[0].r,'ADMIN');
});

test('refuses: not out yet, driver already reported, nothing ticked, other roles',async()=>{
  const a=await po('LXY-40',{out:false});
  await assert.rejects(deliver('cashier',[a]),/not gone out/);
  const b=await po('LXY-41');
  await db.query(`insert into lwb_delivery_reports values($1,'DELIVERED')`,[b]);
  await assert.rejects(deliver('cashier',[b]),/already delivered/);
  const c=await po('LXY-42');
  await assert.rejects(deliver('cashier',[]),/at least one PO/);
  for(const w of ['manager','accounts','driver'])await assert.rejects(deliver(w,[c]),/Only Admin or the Cashier/);
});

const pay=(who,ids_,receipt=null)=>as(who,'select lwb_pay_delivered($1::uuid[],$2) r',[ids_,receipt]).then(x=>x.rows[0].r);
const receipt=async(who,party,amount=100)=>{const id=(await db.query('select gen_random_uuid() i')).rows[0].i;
  await db.query('insert into lwb_tally_payments(receipt_id,party,amount,created_by) values($1,$2,$3,$4)',[id,party,amount,ids[who]]);return id};
const markOf=id=>db.query(`select note,marked_by_role from lwb_admin_order_marks where order_id=$1 and kind='DELIVERED'`,[id]).then(r=>r.rows[0]);

test('payment entered = Delivered: Cashier with the payment, or without money (credit)',async()=>{
  const a=await po('LXY-50',{mobile:'8238794124'}),b=await po('LXY-51');
  await db.query(`insert into lwb_tally_invoices values($1,'T-50',1000)`,[a]);
  const l=(await as('cashier','select lwb_pay_out_list() r')).rows[0].r;
  assert.equal(l.plain,true);assert.equal(l.rows.find(x=>x.order_id===a).pay_party,'SHREE DEV NARAYAN');
  const r=await receipt('cashier','SHREE DEV NARAYAN',400);
  await db.query('insert into lwb_party_allocs values($1,400,null)',[a]);           // part payment
  assert.deepEqual((await pay('cashier',[a],r)).orders,['LXY-50']);
  assert.deepEqual(await markOf(a),{note:'With payment · paid Rs 400 of Rs 1000',marked_by_role:'CASHIER'});
  assert.equal((await pay('cashier',[b])).delivered,1);
  assert.equal((await markOf(b)).note,'Cashier · bill not made');
});

test('the driver pressed Delivered meanwhile: left alone, no error; a PO still in the godown is refused',async()=>{
  const a=await po('LXY-55'),b=await po('LXY-56',{out:false});
  await db.query(`insert into lwb_delivery_reports values($1,'DELIVERED')`,[a]);
  assert.equal((await pay('cashier',[a])).delivered,0);
  assert.equal(await markOf(a),undefined);
  await assert.rejects(pay('cashier',[b]),/not gone out/);
});

test('Accounts: only with their own payment of that party; other roles never',async()=>{
  const a=await po('LXY-60');
  assert.equal((await as('accounts','select lwb_pay_out_list() r')).rows[0].r.plain,false);
  await assert.rejects(pay('accounts',[a]),/only together with a payment/);
  await assert.rejects(pay('accounts',[a],await receipt('cashier','SHREE DEV NARAYAN')),/only together with a payment/);
  await assert.rejects(pay('accounts',[a],await receipt('accounts','OTHER SHOP')),/is not of OTHER SHOP/);
  assert.equal((await pay('accounts',[a],await receipt('accounts','shree dev narayan'))).delivered,1);
  assert.equal((await markOf(a)).marked_by_role,'ACCOUNTS');
  for(const w of ['manager','driver']){await assert.rejects(pay(w,[a]),/Only Admin, Accounts or the Cashier/);await assert.rejects(as(w,'select lwb_pay_out_list()'),/Only Admin/)}
});

const day=(who,d=null)=>as(who,'select lwb_out_day($1::date) r',[d]).then(x=>x.rows[0].r);
const report=(who,ids_,a,note=null)=>as(who,'select lwb_out_answer($1::uuid[],$2,$3) r',[ids_,a,note]).then(x=>x.rows[0].r);
const D=n=>db.query(`select to_char((now() at time zone 'Asia/Kolkata' - interval '4 hours')::date+$1::int,'YYYY-MM-DD') d`,[n]).then(x=>x.rows[0].d);
const mkBill=(id,amt)=>db.query('insert into lwb_tally_invoices(order_id,invoice_no,amount) values($1,$2,$3)',[id,'B-'+amt,amt]);
const paid0=(id,amt)=>db.query(`insert into lwb_tally_payments(order_id,amount) values($1,$2)`,[id,amt]);
const rowOf=(r,no)=>r.rows.find(x=>x.order_no===no);

test('day report: every PO that went out needs an answer; paid / credit / not back brings it to 0; not back is asked again',async()=>{
  await db.query(`update orders set status='cancelled'`);
  const a=await po('LXY-701'),b=await po('LXY-702'),c=await po('LXY-703',{transportation:'SELF PICKUP | X'}),d=await po('LXY-704',{out:false,transportation:'DIRECT VEHICLE'}),
    e=await po('LXY-705'),g=await po('LXY-706',{out:false}),s=await po('LXY-707',{transportation:'SELF PICKUP'});
  await db.query(`update orders set customer_name='CASH SALE' where id=$1`,[s]);
  for(const [i,m] of [[a,100],[b,200],[c,300],[d,400],[e,500],[g,600],[s,70]])await mkBill(i,m);
  await paid0(s,70);                                                                   // cash sale fully paid
  await db.query(`insert into lwb_delivery_reports(order_id,delivery_status) values($1,'DELIVERED')`,[e]);   // app driver delivered, no money yet
  let r=await day('cashier');
  assert.equal(r.role,'cashier');assert.ok(!rowOf(r,'LXY-706'),'still in the godown');
  assert.deepEqual(r.rows.map(x=>[x.order_no,x.kind,x.open,x.todo]).sort(),[['LXY-701','VEH',true,true],['LXY-702','VEH',true,true],['LXY-703','SELF',false,true],['LXY-704','DIRECT',false,true],['LXY-705','VEH',false,true],['LXY-707','CASH',false,false]]);
  await paid0(a,100);await as('cashier',`select lwb_pay_delivered(array[$1::uuid],null)`,[a]);                 // paid + delivered
  await assert.rejects(report('cashier',[b],'CREDIT'),/not delivered yet/);await assert.rejects(report('cashier',[c],'MARKET'),/not on the way/);
  await assert.rejects(report('accounts',[c],'CREDIT'),/Only Admin or the Cashier/);await assert.rejects(report('manager',[c],'CREDIT'),/Only Admin/);await assert.rejects(day('manager'),/Only Admin, Accounts/);
  await assert.rejects(report('cashier',[g],'CREDIT'),/list has changed/);await assert.rejects(report('cashier',[c],'XX'),/Choose what/);
  assert.equal((await report('cashier',[b],'MARKET','Comes tomorrow')).saved,1);assert.equal((await report('admin',[c,d,e],'CREDIT')).saved,3);
  r=await day('admin');assert.equal(r.rows.filter(x=>x.todo).length,0,'0 tonight');assert.equal(rowOf(r,'LXY-702').answer,'MARKET');assert.equal(rowOf(r,'LXY-703').answer,'CREDIT');assert.equal(r.rows.length,6);
  r=await day('accounts',await D(1));assert.equal(r.role,'accounts');
  assert.deepEqual(r.rows.map(x=>[x.order_no,x.todo,x.last]),[['LXY-702',true,'MARKET']],'only the vehicle that is not back is asked again');
  // Delivered without money by the Cashier = credit, no second question
  await as('cashier',`select lwb_pay_delivered(array[$1::uuid],null)`,[b]);r=await day('cashier');assert.deepEqual([rowOf(r,'LXY-702').open,rowOf(r,'LXY-702').todo,rowOf(r,'LXY-702').answer],[false,false,'CREDIT']);
  // a PO that went out today is not part of yesterday's report
  assert.equal((await day('cashier',await D(-1))).rows.length,0);
});
test('Self Pickup chosen only as the transporter; paid but a few rupees short',async()=>{
  await db.query(`update orders set status='cancelled'`);
  const a=await po('LXY-761'),b=await po('LXY-762'),c=await po('LXY-763'),d=await po('LXY-764'),e=await po('LXY-765');
  await db.query(`update dispatch_assignments set transporter_name='Self Pickup' where order_id=any($1::uuid[])`,[[a,b]]);
  for(const [i,m,p] of [[a,23475,23472],[b,1000,0],[c,53535,53305],[d,43105,0],[e,400,0]]){await mkBill(i,m);if(p)await paid0(i,p)}
  assert.ok(!(await list('admin')).some(x=>x.order_id===a),'not in the payment popup as a vehicle');
  await as('cashier','select lwb_out_back($1::uuid[])',[[c,d,e]]);
  assert.deepEqual((await day('cashier')).rows.map(x=>[x.order_no,x.kind,x.open,x.todo]),[['LXY-761','SELF',false,false],['LXY-762','SELF',false,true],['LXY-763','VEH',false,false],['LXY-764','VEH',false,true],['LXY-765','VEH',false,true]]);
});
test('part of the money came = no more questions; an old advance on the bill is not that; sales side told at night, once',async()=>{
  await db.query(`update orders set status='cancelled'`);
  const a=await po('LXY-771'),b=await po('LXY-772'),c=await po('LXY-773'),e=await po('LXY-774'),h=await po('LXY-775');
  for(const i of [a,b,c,e,h])await mkBill(i,50000);
  await as('cashier','select lwb_out_back($1::uuid[])',[[a,b,c,h]]);
  await paid0(a,20000);                                                              // 20,000 of 50,000
  const r=async at=>{const id=(await db.query('select gen_random_uuid() i')).rows[0].i;await db.query(`insert into lwb_tally_payments(receipt_id,amount,created_at) values($1,900,now()-$2::interval)`,[id,at]);return id};
  await db.query('insert into lwb_party_allocs values($1,900,null,$2)',[b,await r('5 days')]);   // left over from an old receipt
  await db.query(`insert into lwb_tally_payments(order_id,amount) values($1,49800)`,[h]);         // 200 short: not told
  assert.deepEqual((await day('cashier')).rows.map(x=>[x.order_no,x.todo]),[['LXY-771',false],['LXY-772',true],['LXY-773',true],['LXY-774',true],['LXY-775',false]]);
  await db.exec(`create table if not exists lwb_sm(order_id uuid,user_id uuid);
    create or replace function lwb_order_salesmen(p uuid) returns setof uuid language sql stable as $$ select user_id from public.lwb_sm where order_id=p $$;
    create or replace function lwb_admin_po_makers() returns uuid[] language sql stable as $$ select array['${ids.admin}'::uuid] $$;
    alter table orders add column if not exists created_by uuid;`);
  await db.query('update orders set created_by=$2 where id=$1',[c,ids.admin]);           // Admin's own PO
  await db.query('insert into lwb_sm values($1,$2),($3,$2)',[a,ids.driver,c]);             // (driver id stands in for a salesman)
  await db.exec(await readFile(new URL('../../lwb_out_sales_night_setup.sql',import.meta.url),'utf8'));
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  const night=()=>db.query('select lwb_out_sales_night() n').then(x=>x.rows[0].n);
  assert.equal(await night(),4);
  const m=Object.fromEntries((await db.query(`select user_id,title,message from erp_notifications where notification_type='PAYMENT_LEFT_NIGHT'`)).rows.map(x=>[x.user_id,x]));
  assert.equal(m[ids.driver].message,'SHREE DEV NARAYAN (LXY-771): Rs 20,000 came, Rs 30,000 left. Please talk to the party about the balance.');
  assert.equal(m[ids.driver].title,'Delivered, Rs 30,000 left from 1 PO');
  assert.ok(/LXY-773/.test(m[ids.admin].message)&&!/LXY-773/.test(m[ids.manager].message),"Admin's own PO stays with Admin");
  for(const u of [ids.manager,ids.vishal,ids.admin]){assert.match(m[u].message,/LXY-772/);assert.doesNotMatch(m[u].message,/LXY-77[45]/)}
  assert.equal(await night(),0,'told once');
  await assert.rejects(day('driver'),/Only Admin/);
});
test('delivered before the start time: Delivered + Outstanding, not asked; open vehicles and later ones are',async()=>{
  await db.query(`update orders set status='cancelled'`);
  const a=await po('LXY-781'),b=await po('LXY-782'),c=await po('LXY-783'),e=await po('LXY-784');
  for(const i of [a,b,c,e])await mkBill(i,1000);
  await as('cashier','select lwb_out_back($1::uuid[])',[[a]]);
  await db.query(`insert into lwb_delivery_reports(order_id,delivery_status) values($1,'DELIVERED')`,[e]);   // the driver, no payment yet
  await db.query('update lwb_out_rule set closed_until=clock_timestamp()');
  await as('cashier','select lwb_out_back($1::uuid[])',[[b]]);
  const r=(await day('cashier')).rows.map(x=>[x.order_no,x.todo,x.open]);
  assert.deepEqual(r,[['LXY-781',false,false],['LXY-782',true,false],['LXY-783',true,true],['LXY-784',true,false]]);
  await db.query(`update lwb_out_rule set closed_until='-infinity'`);
});
test('Vehicle back: Delivered, the money is still asked until Collect or Credit',async()=>{
  await db.query(`update orders set status='cancelled'`);
  const a=await po('LXY-751'),b=await po('LXY-752');await mkBill(a,100);await mkBill(b,200);await paid0(b,200);
  const back=(who,i)=>as(who,'select lwb_out_back($1::uuid[]) r',[i]).then(x=>x.rows[0].r);
  for(const w of ['manager','accounts','driver'])await assert.rejects(back(w,[a]),/Only Admin or the Cashier/);
  assert.equal((await back('cashier',[a,b])).delivered,2);assert.equal((await markOf(a)).note,'Vehicle back · paid Rs 0 of Rs 100');
  assert.equal((await back('cashier',[a])).delivered,0,'pressed twice: nothing more');
  let r=await day('cashier');assert.deepEqual(r.rows.map(x=>[x.order_no,x.open,x.todo]),[['LXY-751',false,true],['LXY-752',false,false]]);
  await report('cashier',[a],'CREDIT');r=await day('cashier');assert.equal(r.rows.filter(x=>x.todo).length,0);
});
test('day report: delivered POs from before the first day are not asked; an open one is',async()=>{
  await db.query(`update orders set status='cancelled'`);
  const a=await po('LXY-801'),b=await po('LXY-802',{transportation:'SELF'});await mkBill(a,10);await mkBill(b,10);
  await db.query(`update lwb_po_out_delivery set out_at=now()-interval '3 days' where order_id=any($1::uuid[])`,[[a,b]]);
  assert.deepEqual((await day('cashier')).rows.map(x=>x.order_no),['LXY-801']);
  // delivered 2 days ago, the gate pressed Out only today: not today's vehicle; delivered today after the gate: it is
  const g=await po('LXY-804'),h=await po('LXY-805');await mkBill(g,10);await mkBill(h,10);
  await db.query(`update dispatch_assignments set loading_completed_at=now()-interval '3 days' where order_id=any($1::uuid[])`,[[g,h]]);
  await db.query(`update lwb_po_out_delivery set out_at=now()-interval '1 minute' where order_id=any($1::uuid[])`,[[g,h]]);
  await db.query(`insert into lwb_delivery_reports values($1,'DELIVERED',now()-interval '2 days'),($2,'DELIVERED',now())`,[g,h]);
  assert.deepEqual((await day('cashier')).rows.map(x=>x.order_no).filter(x=>/80[45]/.test(x)),['LXY-805']);
  // loaded some days ago, marked Delivered by hand today, never out at the gate: not today's vehicle
  const c=await po('LXY-803',{out:false});await mkBill(c,10);await db.query(`update dispatch_assignments set loading_completed_at=now()-interval '3 days' where order_id=$1`,[c]);
  await db.query(`insert into lwb_admin_order_marks(order_id,kind,mark_date,marked_by) values($1,'DELIVERED',current_date,$2)`,[c,ids.admin]);
  assert.ok(!(await day('cashier')).rows.some(x=>x.order_no==='LXY-803'&&x.todo));
});

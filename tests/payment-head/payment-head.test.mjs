import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_payment_head_setup.sql on PGlite with the real Team tree + Collect payment task SQL. h = head of all sales.
const id = n => `00000000-0000-4000-8000-00000000000${n}`;
const U = {admin: id(1), h: id(2), vishal: id(3), vinas: id(4), sm: id(5), acc: id(6)};
const role = {admin: 'admin', h: 'manager', vishal: 'manager', vinas: 'manager', sm: 'sales', acc: 'accounts'};
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id bigserial primary key,bucket_id text,name text);
CREATE FUNCTION storage.foldername(n text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array(n,'/') $$;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_salesmen(user_id uuid primary key,head_id uuid);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
GRANT USAGE ON SCHEMA public, auth, storage TO authenticated;`);
for (const [k, v] of Object.entries(U)) await db.query('insert into user_profiles values($1,$2,true,$3)', [v, role[k].toUpperCase(), 'Name ' + k]);
await db.query('insert into lwb_salesmen values($1,$2)', [U.sm, U.vishal]);
const rd = f => readFile(new URL('../../' + f, import.meta.url), 'utf8');
await db.exec(await rd('lwb_task_management_setup.sql'));
const scope = await rd('lwb_godown_manager_scope_setup.sql');
await db.exec(scope.slice(0, scope.indexOf('-- 2, 3, 4')) + 'COMMIT;');
for (const f of ['lwb_task_center_setup.sql', 'lwb_task_tree_setup.sql']) await db.exec(await rd(f));
await db.exec(`
CREATE TABLE public.orders(id uuid primary key default gen_random_uuid(),order_no text,order_date timestamptz default now(),created_at timestamptz default now(),customer_name text,sales_person text,total_amount numeric,status text,created_by uuid);
CREATE TABLE public.sales_returns(id uuid primary key default gen_random_uuid(),order_id uuid,return_no text,total_amount numeric,approval_status text,created_at timestamptz default now());
CREATE TABLE public.lwb_customer_master(id uuid primary key default gen_random_uuid(),customer_name text,mobile text);
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);
CREATE TABLE public.t_led(entry_date date,entry_kind text,customer_name text,debit numeric,credit numeric,order_no text,created_at timestamptz default now(),company_id uuid);
CREATE TABLE public.lwb_companies(id uuid primary key,name text,pack_unit text);
CREATE TABLE public.sku_master(sku_name text,company_id uuid);
CREATE TABLE public.order_items(order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,rate numeric);
CREATE TABLE public.lwb_vehicles(id uuid primary key default gen_random_uuid(),vehicle_no text,capacity_kg numeric,body_type text,ownership text,is_active boolean default true);
CREATE TABLE public.lwb_acc_staff(id bigserial primary key,name text,mobile text,alt_mobile text,designation text,active boolean default true,third_party boolean,default_vehicle_id uuid);
CREATE TABLE public.lwb_pg_attendance(empl_code text,att_date date,status text,status2 text,in_time timestamp);
CREATE TABLE public.t_veh(j jsonb);
CREATE FUNCTION public.lwb_pg_code_of(bigint) RETURNS text LANGUAGE sql AS $$ SELECT $1::text $$;
CREATE FUNCTION public.lwb_vehicle_day(date,date) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('rows',coalesce(jsonb_agg(j),'[]')) FROM public.t_veh $$;
CREATE FUNCTION public.lwb_rate_waiting() RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION public.lwb_bill_change_list(int) RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION public.lwb_hired_rate_list() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"groups":[]}'::jsonb $$;
CREATE FUNCTION public.lwb_acc_dashboard(date,date) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"pending":[]}'::jsonb $$;
CREATE FUNCTION public.lwb_office_list_driver_returns(text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION public.lwb_loading_qty_list() RETURNS TABLE(order_id uuid,order_no text,party text,sales_person text,value_diff numeric,loaded_at timestamptz,can_decide boolean) LANGUAGE sql AS $$ SELECT NULL::uuid,NULL,NULL,NULL,NULL::numeric,NULL::timestamptz,false WHERE false $$;
CREATE FUNCTION public.lwb_stx_moves(text,date,date) RETURNS TABLE(id bigint,sku_name text,requested_by uuid,requested_by_name text,requested_at timestamptz,can_decide boolean) LANGUAGE sql AS $$ SELECT NULL::bigint,NULL,NULL::uuid,NULL,NULL::timestamptz,false WHERE false $$;
CREATE FUNCTION public.lwb_labour_extra_list() RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION public.lwb_receipt_edit_asks(text,int) RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION public.lwb_rate_ask_head(p_by uuid,p_party text) RETURNS uuid LANGUAGE sql AS $$
  SELECT coalesce((SELECT head_id FROM public.lwb_salesmen WHERE user_id=p_by),
    (SELECT s.head_id FROM public.lwb_customer_master m JOIN public.lwb_party_salesman a ON a.customer_id=m.id JOIN public.lwb_salesmen s ON s.user_id=a.salesman_id WHERE upper(m.customer_name)=upper(p_party) LIMIT 1)) $$;
CREATE FUNCTION public.lwb_party_ledger_b() RETURNS TABLE(entry_date date,entry_kind text,customer_name text,debit numeric,credit numeric,order_no text,created_at timestamptz,company_id uuid) LANGUAGE sql AS $$ SELECT * FROM public.t_led $$;`);
await db.exec(await rd('lwb_task_auto_links_setup.sql'));
const sql = await rd('lwb_payment_head_setup.sql');
await db.exec(sql); await db.exec(sql);

const one = async (q, a = []) => Object.values((await db.query(q, a)).rows[0])[0];
const as = w => db.query("select set_config('request.jwt.claim.sub',$1,false)", [U[w] || '']);
const rpc = async (w, q, a = []) => { await as(w); await db.exec('SET ROLE authenticated'); try { return await one('select ' + q, a); } finally { await db.exec('RESET ROLE'); await as(''); } };
const day = await one("select to_char((now() at time zone 'Asia/Kolkata')::date,'YYYY-MM-DD')");
const plus = n => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const CC = id(8), RG = id(9);
const bill = (party, amt, ago, po = null, co = CC) => db.query("insert into t_led values($1,'BILL',$2,$3,0,$4,now()-make_interval(days=>$5),$6)", [plus(-ago), party, amt, po, ago, co]);
const pay = (party, amt, co = CC) => db.query("insert into t_led values($1,'CASH PAYMENT',$2,0,$3,null,now(),$4)", [day, party, amt, co]);
await db.query("insert into lwb_companies values($1,'COCA-COLA','CASE'),($2,'RAJNIGANDHA','BOX')", [CC, RG]);
const state = async p => (await rpc('h', 'lwb_payment_head_board()')).rows.find(r => r.party === p)?.state;
const ans = (p, a, d = null, n = null, w = 'h') => rpc(w, 'lwb_payment_head_answer($1,$2,$3,$4)', [p, a, d, n]);
const sunday = new Date(day + 'T00:00:00Z').getUTCDay() === 0;

test('nobody has the other Sales Heads under them: no head, nothing runs', async () => {
  assert.equal(await rpc('h', 'lwb_payment_head_me()'), '');
  assert.equal(await one("select lwb_payment_head_tick('NIGHT')"), 'off');
  assert.equal((await rpc('admin', 'lwb_payment_head_board()')).head, null);
});

test('Team tree decides the head; the others are refused', async () => {
  await db.query("insert into lwb_task_boss(user_id,boss_id,set_by_name) values($1,$2,'t'),($3,$2,'t'),($4,$1,'t')", [U.vishal, U.h, U.vinas, U.sm]);
  assert.equal(await rpc('h', 'lwb_payment_head_me()'), 'HEAD'); assert.equal(await rpc('admin', 'lwb_payment_head_me()'), 'ADMIN');
  for (const w of ['vishal', 'vinas', 'sm', 'acc', '']) {
    assert.equal(await rpc(w, 'lwb_payment_head_me()'), '');
    for (const q of ['lwb_payment_head_board()', 'lwb_payment_head_past(current_date)', 'lwb_payment_head_send(null)', 'lwb_payment_head_ask()', 'lwb_payment_head_home()', 'lwb_payment_head_sales()', 'lwb_payment_head_move()', "lwb_payment_head_why_save('DRIVER','1','On leave')"])
      await assert.rejects(rpc(w, q), /Only/, w + ' ' + q);
  }
  for (const q of ['lwb_payment_head_rows()', 'lwb_payment_head_data()', "lwb_payment_head_tick('NIGHT')", 'lwb_payment_head_keep(null,null,true)']) await assert.rejects(rpc('h', q), /permission denied/);
  await assert.rejects(rpc('h', '(select count(*) from public.lwb_payment_follow)'), /permission denied/);
  await assert.rejects(ans('X', 'PAID', null, null, 'admin'), /Only the head/);
});

test('board: every seller, oldest unpaid bill, who must be answered', async () => {
  const m = (await db.query("insert into lwb_customer_master(customer_name,mobile) values('Om Sai','+91 98765 43210') returning id")).rows[0].id;
  await db.query('insert into lwb_party_salesman values($1,$2)', [m, U.sm]);
  await db.query("insert into orders(order_no,customer_name,created_by) values('P1','Raj Pan',$1)", [U.vinas]);
  await bill('Om  Sai', 50000, 40); await bill('om sai', 30000, 20); await pay('OM SAI', 50000);
  await bill('Raj Pan', 9000, 35, 'P1'); await bill('New Co', 7000, 3); await bill('Small Co', 900, 60); await bill('Paid Co', 500, 50); await pay('Paid Co', 500);
  const b = await rpc('h', 'lwb_payment_head_board()'), r = Object.fromEntries(b.rows.map(x => [x.party, x]));
  assert.equal(b.me, 'HEAD'); assert.equal(b.head.name, 'Name h');
  assert.deepEqual([r['OM SAI'].due, r['OM SAI'].age, r['OM SAI'].seller, r['OM SAI'].mobile, r['OM SAI'].state], [30000, 20, 'Name sm', '9876543210', 'ASK']);
  assert.deepEqual([r['RAJ PAN'].seller, r['RAJ PAN'].state, r['NEW CO'].state, r['SMALL CO'].state], ['Name vinas', 'ASK', 'LATER', 'LATER']);
  assert.ok(!r['PAID CO']);
  assert.deepEqual(b.sum, {due: 46900, parties: 4, got: 50500, paid_by: 2, over30: 9900, over30_n: 2, todo: 2, broken: 0});
  assert.equal(b.rows[0].party, 'RAJ PAN');
  // Rajnigandha in advance, Coca-Cola due: not due in all, still listed for the brand
  await bill('Two Co', 4000, 5); await pay('Two Co', 9000, RG);
  const c = await rpc('h', 'lwb_payment_head_board()'), t = c.rows.find(x => x.party === 'TWO CO');
  assert.deepEqual([t.state, t.due, t.brands], ['CLEAR', -5000, {[CC]: 4000, [RG]: -9000}]); assert.equal(c.sum.due, 46900); assert.equal(c.sum.parties, 4);
  assert.deepEqual(c.brands.map(x => [x.name, x.unit]), [['COCA-COLA', 'cs'], ['RAJNIGANDHA', 'IC']]);
  await db.exec("delete from t_led where customer_name='Two Co'");
});

test('answers: rules, waiting, broken promise, and payment closes it', async () => {
  await assert.rejects(ans('Raj Pan', 'PROMISE'), /Choose the day/); await assert.rejects(ans('Raj Pan', 'PROMISE', plus(-1)), /Choose the day/);
  await assert.rejects(ans('Raj Pan', 'PROMISE', plus(61)), /Choose the day/); await assert.rejects(ans('Raj Pan', 'BILL'), /wrong with the bill/);
  await assert.rejects(ans('Raj Pan', 'HELLO'), /Choose what/); await assert.rejects(ans('Nobody', 'PAID'), /No money is due/);
  assert.equal((await ans('raj  pan', 'PROMISE', plus(2))).next_on, plus(2)); assert.equal(await state('RAJ PAN'), 'WAIT');
  await db.query("update lwb_payment_follow set next_on=$1, at=now()-interval '3 days'", [day]); assert.equal(await state('RAJ PAN'), 'TODAY');
  await db.query('update lwb_payment_follow set next_on=$1', [plus(-1)]); assert.equal(await state('RAJ PAN'), 'BROKEN');
  await pay('RAJ PAN', 1000); assert.equal(await state('RAJ PAN'), 'BROKEN', 'part payment does not finish it');
  await pay('RAJ PAN', 7900); await bill('RAJ PAN', 6000, 0); assert.equal(await state('RAJ PAN'), 'LATER', 'old due paid, new bill is new');
  assert.equal((await ans('OM SAI', 'NO_ANSWER')).next_on, plus(1)); assert.equal((await ans('OM SAI', 'BILL', null, 'Rate wrong')).next_on, plus(3));
  assert.equal(await state('OM SAI'), 'WAIT');
  const b = await rpc('admin', 'lwb_payment_head_board()');
  assert.equal(b.answers.length, 1); assert.equal(b.answers[0].note, 'Rate wrong');
});

test('sales of the day: person who took the order, brand share, no sale listed, cancelled left out', async () => {
  await db.query("insert into sku_master values('Coke',$1),('RG Box',$2)", [CC, RG]);
  const o = (await db.query("insert into orders(order_no,customer_name,sales_person,total_amount,status,created_by) values('S1','Om Sai','Name sm',1000,'pending_approval',$1),('S2','Om Sai','Name sm',500,'cancelled',$1),('S3','Raj Pan',null,0,'approved',$2) returning id", [U.sm, U.vinas])).rows;
  await db.query("insert into order_items values($1,'coke',10,8,50),($1,'RG Box',2,null,300),($2,'Coke',5,5,100),($3,'RG Box',4,4,0)", o.map(x => x.id));
  await db.query("update orders set order_date=now()-interval '3 days' where order_no='P1'");
  const s = await rpc('h', 'lwb_payment_head_sales()'), p = Object.fromEntries(s.people.map(x => [x.name, x]));
  assert.deepEqual([s.sum.orders, s.sum.amount, s.sum.wait, s.sum.parties], [2, 1000, 1, 2]);
  assert.deepEqual(s.orders.find(x => x.no === 'S1').brands, {[CC]: {qty: 8, amount: 400}, [RG]: {qty: 2, amount: 600}});
  assert.deepEqual([p['NAME SM'].amount, p['NAME VINAS'].orders, p['NAME VISHAL'].orders, p['NAME H'].orders], [1000, 1, 0, 0]); assert.ok(!p['NAME ACC']);
});

test('vehicles and drivers: loaded, delivered, not used, absent, outside; reason only from the head', async () => {
  const v = (await db.query("insert into lwb_vehicles(vehicle_no,capacity_kg,body_type,ownership) values('GJ05A1',3500,'PICKUP','OWN'),('GJ05B2',1500,'THREE_WHEELER','OWN'),('GJ05F9',5000,'FORKLIFT','OWN'),('GJ07T1',11000,'EICHER','TRANSPORTER') returning id")).rows;
  await db.query("insert into lwb_acc_staff(name,mobile,designation,third_party,default_vehicle_id) values('Driver One','9800000001','DRIVER',false,$1),('Driver Two','9800000002','DRIVER',null,$2),('Truck Man','9800000003','DRIVER',false,$3)", [v[0].id, v[1].id, v[3].id]);
  await db.query("insert into lwb_pg_attendance values('1',$1,'Present','Late Commers',$1::date+time '09:20'),('2',$1,'Absent','',null)", [day]);
  const at = n => plus(n) + 'T06:00:00+00:00', row = x => db.query('insert into t_veh values($1)', [{kind: 'GODOWN', cases: 100, ret_cases: 0, ...x}]);
  await row({order_no: 'V1', party: 'A', vehicle_key: 'GJ05A1', vehicle_no: 'GJ05A1', driver_name: 'driver  one', kg: 2000, loaded_at: at(0), mark_delivered: day, ret_cases: 50});
  await row({order_no: 'V2', party: 'B', vehicle_key: 'GJ05A1', vehicle_no: 'GJ05A1', driver_mobile: '919800000001', driver_name: 'One', kg: 1000, loaded_at: at(0)});
  await row({order_no: 'V3', party: 'C', vehicle_key: 'GJ07T1', vehicle_no: 'GJ07T1', driver_name: 'Truck Man', kg: 5000, loaded_at: at(-2), report: 'DELIVERED', reported_at: at(0)});
  await row({order_no: 'V4', party: 'D', vehicle_key: 'GJ07T1', vehicle_no: 'GJ07T1', driver_name: 'Truck Man', kg: 9000, loaded_at: at(-3), mark_delivered: plus(-1)});
  await row({order_no: 'V5', party: 'E', kind: 'SELF', vehicle_key: 'X', vehicle_no: 'X', kg: 300, loaded_at: at(0), mark_delivered: day});
  const m = await rpc('h', 'lwb_payment_head_move()'), V = Object.fromEntries(m.vehicles.map(x => [x.no, x])), D = Object.fromEntries(m.drivers.map(x => [x.name, x]));
  assert.deepEqual(Object.keys(V).sort(), ['GJ05A1', 'GJ05B2', 'GJ07T1']);
  assert.deepEqual([V.GJ05A1.load_kg, V.GJ05A1.load_n, V.GJ05A1.done_kg, V.GJ05A1.done_cs, V.GJ05A1.out_n], [3000, 2, 1000, 50, 1]);
  assert.deepEqual([V.GJ07T1.load_kg, V.GJ07T1.done_kg, V.GJ07T1.own], [0, 5000, false]);
  assert.deepEqual([D['Driver One'].load_n, D['Driver One'].att, D['Driver Two'].att.status, D['Truck Man'].own], [2, {status: 'Present', in: '09:20', late: true}, 'Absent', false]);
  assert.deepEqual([m.sum.own, m.sum.own_worked, m.sum.outside, m.sum.drivers, m.sum.drivers_worked, m.sum.absent, m.sum.v_no_why, m.sum.d_no_why, m.sum.self_n], [2, 1, 1, 2, 1, 1, 1, 1, 1]);
  await assert.rejects(rpc('admin', "lwb_payment_head_why_save('VEHICLE','GJ05B2','In repair')"), /Only the head/);
  await assert.rejects(rpc('h', "lwb_payment_head_why_save('VEHICLE','NOPE','In repair')"), /Not found/); await assert.rejects(rpc('h', "lwb_payment_head_why_save('VEHICLE','GJ05B2',' ')"), /Write the reason/);
  await rpc('h', "lwb_payment_head_why_save('VEHICLE','GJ05B2','No load')"); await rpc('h', "lwb_payment_head_why_save('VEHICLE','GJ05B2','In repair')");
  const h = await rpc('admin', 'lwb_payment_head_home()');
  assert.equal(h.move.v_no_why, 0); assert.equal(h.sales.amount, 1000); assert.ok(h.sum && !h.rows);
  const y = await rpc('h', 'lwb_payment_head_move($1)', [plus(-1)]), t = y.vehicles.find(x => x.no === 'GJ07T1');
  assert.deepEqual([t.done_kg, t.out_n, y.vehicles.find(x => x.no === 'GJ05B2').why], [9000, 1, null], 'yesterday: one delivered, one still out');
});

test('report: sent once a day to Admin, kept, 8 PM does not repeat it; Admin reminder', async () => {
  await bill('Late Co', 20000, 45);
  const r = await rpc('h', 'lwb_payment_head_send($1)', ['Party out of town']); assert.deepEqual(r, {answers: 1, not_answered: 1});
  const n = (await db.query("select user_id,title,message from erp_notifications where notification_type='PAYMENT_HEAD_REPORT'")).rows;
  assert.equal(n.length, 1); assert.equal(n[0].user_id, U.admin); assert.equal(n[0].title, 'Sales Head report from Name h'); assert.match(n[0].message, /Not answered: 1\. Sales .*1,000.*Loaded 3.0 T, delivered 6.0 T\. Own vehicles used: 1 of 2\./);
  const past = await rpc('admin', 'lwb_payment_head_past($1)', [day]);
  assert.equal(past.note, 'Party out of town'); assert.equal(past.data.missed[0].party, 'LATE CO'); assert.equal(past.by_itself, false);
  assert.deepEqual(past.data.idle.map(x => [x.kind, x.name, x.why, x.absent]), [['Vehicle', 'GJ05B2', 'In repair', false], ['Driver', 'Driver Two', null, true]]); assert.equal(past.data.sales.sum.amount, 1000);
  assert.equal(await one("select lwb_payment_head_tick('NIGHT')"), sunday ? 'off' : 'sent');
  assert.equal((await rpc('admin', 'lwb_payment_head_ask()')).asked, 1); await assert.rejects(rpc('admin', 'lwb_payment_head_ask()'), /last 30 minutes/);
  assert.equal(await one("select user_id from erp_notifications where notification_type='PAYMENT_HEAD_ASK'"), U.h);
});

test('timer: not sent = goes by itself and says so; morning reminder; the login is put back', {skip: sunday}, async () => {
  await db.exec('delete from lwb_payment_head_report; delete from erp_notifications');
  await as(''); assert.equal(await one("select lwb_payment_head_tick('NIGHT')"), 'done');
  assert.equal(await one('select by_itself from lwb_payment_head_report'), true);
  assert.equal(await one("select title from erp_notifications"), 'Name h did not send the report');
  assert.equal(await one("select lwb_payment_head_tick('MORNING')"), 'done');
  assert.match(await one("select title from erp_notifications where notification_type='PAYMENT_HEAD_ASK'"), /1 to call today/);
  assert.equal(await one("select coalesce(auth.uid()::text,'')"), '');
});

test('Collect payment task: party without a salesman goes to the head, a salesman\'s party stays with that Sales Head', async () => {
  await as(''); await db.query('select lwb_task_auto_sync()');
  const t = (await db.query("select assigned_to who, link_id, details, checklist, auto_key from lwb_tasks where auto_key like 'OUTSTANDING%' and status in ('OPEN','IN_PROGRESS')")).rows;
  const has = (w, p) => t.some(x => x.who === U[w] && JSON.stringify(x.checklist).includes(p));
  assert.ok(has('h', 'LATE CO')); assert.ok(has('vishal', 'OM SAI')); assert.ok(!t.some(x => x.who === U.admin), 'nothing left with Admin');
  assert.match(JSON.stringify(t.find(x => x.who === U.h)), /sales-head\.html/); assert.doesNotMatch(JSON.stringify(t.find(x => x.who === U.vishal)), /sales-head\.html/);
});

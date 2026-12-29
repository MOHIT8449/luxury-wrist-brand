import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_party_grade_setup.sql on an empty PGlite database, on top of the rate, slab and party slab files.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  sales:'00000000-0000-4000-8000-000000000004'};
const roles={admin:'admin',head:'manager',sales:'sales'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_companies(id uuid default gen_random_uuid() primary key,name text,pack_unit text);
CREATE TABLE public.lwb_user_companies(user_id uuid,company_id uuid);
CREATE TABLE public.sku_master(sku_name text,company_id uuid,cases_per_pallet integer);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,transportation text,order_date timestamptz default now(),
  customer_name text,sales_person text,status text,total_qty numeric,total_amount numeric,total_weight numeric,created_by uuid,approved_by uuid,approved_at timestamptz);
CREATE TABLE public.order_items(id uuid default gen_random_uuid() primary key,order_id uuid,sku_name text,ordered_qty numeric,ordered_pallet_qty integer,
  cases_per_pallet_snapshot integer,approved_qty numeric,loaded_qty numeric default 0,rate numeric,amount numeric);
CREATE TABLE public.dispatch_assignments(order_id uuid);
CREATE TABLE public.lwb_customer_master(id uuid default gen_random_uuid() primary key,customer_name text,mobile text,billing_address text,city text,pincode text,is_active boolean);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE TABLE public.lwb_tasks(id bigserial primary key,title text,details text,due_date date,priority text,status text default 'OPEN',assigned_to uuid,
  assigned_to_name text,assigned_to_role text,assigned_by uuid,assigned_by_name text,assigned_by_role text,last_activity_at timestamptz default now(),
  done_at timestamptz,closed_by uuid);
CREATE TABLE public.lwb_target_focus(id bigserial primary key,focus_date date,salesman_id uuid,party_name text);
CREATE FUNCTION public.lwb_my_companies() RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT NULL::uuid[] $$;
CREATE FUNCTION public.lwb_company_ok(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT, UPDATE ON public.lwb_customer_master TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.order_items, public.orders TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k],k.toUpperCase()]);
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
for(const f of ['lwb_quick_slip_setup.sql','lwb_rate_scheme_setup.sql','lwb_order_rates_setup.sql','lwb_rajni_rate_limit_setup.sql','lwb_cc_rate_limit_setup.sql',
  'lwb_rate_check_setup.sql','lwb_rate_slabs_setup.sql','lwb_party_slab_setup.sql','lwb_party_rate_offer_setup.sql','lwb_party_rate_offer_dates_setup.sql','lwb_party_rate_roi_setup.sql'])await db.exec(await read(f));
// Live today: the 4 old rule slabs (Shree Jagdish, Self pickup, Below 3 ton, 3 & 4 ton = Base).
const sql=await read('lwb_party_grade_setup.sql');
await db.exec(sql);
await db.exec(sql); // safe to run again: no second seed

async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]])}
async function run(who,q,params){await as(who);await db.exec('SET ROLE authenticated');try{return await db.query(q,params)}finally{await db.exec('RESET ROLE')}}
const pick=async(party,tp,kg,pal)=>(await db.query('select (lwb_rate_slab_pick($1,$2,$3,$4)).name n',[party,tp,kg,pal])).rows[0].n;
const code=async n=>(await db.query('select code from lwb_rate_slabs where name=$1',[n])).rows[0].code;
const [raj,ram]=(await db.query(`insert into lwb_customer_master(customer_name) values('RAJ TRADERS'),('RAM STORES') returning id`)).rows.map(r=>r.id);

test('grades + focus added once, after the old slabs; old rules still pick for a party with no grade', async()=>{
  const l=(await db.query('select name,kind,transport,min_kg::float k,min_pallets::float p,active from lwb_rate_slabs order by sort_no')).rows;
  assert.deepEqual(l.map(x=>[x.name,x.kind]),[['SHREE JAGDISH TRADERS','rule'],['SELF PICKUP','rule'],['11 PALLET VEHICLE','rule'],['DIRECT VEHICLE','rule'],
    ['BELOW 3 TON','rule'],['3 & 4 TON','rule'],['A+','grade'],['A','grade'],['B+','grade'],['B','grade'],['C+','grade'],['C','grade'],['CASE SALE','grade'],['FOCUS PARTY','focus']]);
  assert.deepEqual([l[6].transport,l[6].p,l[8].transport,l[8].k],['DIRECT VEHICLE',1,'SELF PICKUP',3000]);
  assert.equal(await pick('RAJ TRADERS','DELIVERY',2000,0),'BELOW 3 TON');
});

test('Sales Head sets a grade; ladder steps down when the order is smaller', async()=>{
  await assert.rejects(run('sales','select lwb_party_slab_set($1,$2)',[raj,await code('B+')]),/Only Admin/);
  await run('head','select lwb_party_slab_set($1,$2)',[raj,await code('B+')]);
  assert.equal(await pick('RAJ TRADERS','SELF PICKUP',3500,0),'B+');
  assert.equal(await pick('RAJ TRADERS','DELIVERY',3500,0),'B');      // not self pickup
  assert.equal(await pick('RAJ TRADERS','SELF PICKUP',1600,0),'C+');  // below 3 ton
  assert.equal(await pick('RAJ TRADERS','DELIVERY',300,0),'CASE SALE');
  assert.equal(await pick('RAJ TRADERS','SELF PICKUP',9000,12),'B+'); // never above the party's grade (A+ / A not used)
  // a grade switched OFF is skipped
  const l=(await run('admin','select * from lwb_rate_slabs order by sort_no')).rows.map(x=>({...x,active:x.name==='B'?false:x.active}));
  await run('admin','select lwb_rate_slabs_save($1,$2)',[JSON.stringify(l.map(({kind,...x})=>x)),'[]']); // kind not sent: kept
  assert.equal(await pick('RAJ TRADERS','DELIVERY',3500,0),'C');
  assert.equal((await db.query(`select kind from lwb_rate_slabs where name='FOCUS PARTY'`)).rows[0].kind,'focus');
});

test('focus party today', async()=>{
  await db.query(`insert into lwb_target_focus(focus_date,salesman_id,party_name) values((now() at time zone 'Asia/Kolkata')::date,$1,' ram stores')`,[ids.sales]);
  assert.equal((await run('sales',`select lwb_party_focus_today('RAM STORES') f`)).rows[0].f,true);
  assert.equal((await run('sales',`select lwb_party_focus_today('RAJ TRADERS') f`)).rows[0].f,false);
});

test('lower rate ask: reason needed, bell + task, approve puts rate + keeps offer, reject keeps fixed', async()=>{
  const [pk]=(await db.query(`insert into lwb_rate_packs(pack_name,slab3_rate) values('250ML CSD',450) returning id`)).rows.map(r=>r.id);
  await db.query(`insert into lwb_rate_pack_skus(pack_id,sku_key) values($1,'250ML CSD MRP.20')`,[pk]);
  const [o]=(await run('sales',`insert into orders(order_no,customer_name,status,created_by,total_amount) values('PO-1','RAJ TRADERS','pending_approval',$1,9000) returning id`,[ids.sales])).rows.map(r=>r.id);
  await assert.rejects(run('sales',`insert into order_items(order_id,sku_name,ordered_qty,rate,amount,asked_rate) values($1,'250ML CSD MRP.20',20,450,9000,445)`,[o]),/Write why/);
  await assert.rejects(run('sales',`insert into order_items(order_id,sku_name,ordered_qty,rate,amount,asked_rate,ask_note) values($1,'250ML CSD MRP.20',20,450,9000,455,'party asks')`,[o]),/lower than the fixed rate/);
  await as('sales');
  await db.exec('BEGIN; SET LOCAL ROLE authenticated');
  await db.query(`insert into order_items(order_id,sku_name,ordered_qty,rate,amount,asked_rate,ask_note,ask_status) values($1,'250ML CSD MRP.20',20,450,9000,445,'Other dealer gives 445','APPROVED'),($1,'1L KINLEY',10,170,1700,165,'same as last time',null)`,[o]);
  await db.exec('COMMIT');
  const it=(await db.query(`select id,sku_name,ask_status,ask_fixed_rate::float f from order_items where order_id=$1 order by sku_name desc`,[o])).rows;
  assert.deepEqual(it.map(x=>[x.ask_status,x.f]),[['PENDING',450],['PENDING',170]]);
  const bells=(await db.query(`select user_id,title,message from erp_notifications where notification_type='RATE_ASK' order by user_id`)).rows;
  assert.deepEqual(bells.map(x=>x.user_id),[ids.admin,ids.head]);
  assert.match(bells[0].message,/250ML CSD MRP.20 ₹450 → asked ₹445 \(Other dealer gives 445\)/);
  assert.equal((await db.query(`select count(*)::int n from lwb_tasks where title='Lower rate asked: RAJ TRADERS · PO-1' and status='OPEN'`)).rows[0].n,2);
  // salesman can not approve; list for Head
  await assert.rejects(run('sales','select lwb_rate_ask_decide($1,true,false)',[it[0].id]),/Only Admin or Sales Head/);
  const list=(await run('head','select lwb_rate_ask_list() l')).rows[0].l;
  assert.deepEqual(list.map(x=>[x.sku,x.asked,x.status,x.can_change]),[['250ML CSD MRP.20',445,'PENDING',true],['1L KINLEY',165,'PENDING',true]].sort((a,b)=>list.findIndex(x=>x.sku===a[0])-list.findIndex(x=>x.sku===b[0])));
  await run('head','select lwb_rate_ask_decide($1,true,true)',[it[0].id]);
  const a=(await db.query('select rate::float r,amount::float m,ask_status s from order_items where id=$1',[it[0].id])).rows[0];
  assert.deepEqual([a.r,a.m,a.s],[445,8900,'APPROVED']);
  assert.equal((await db.query('select total_amount::float t from orders where id=$1',[o])).rows[0].t,10600);
  const off=(await db.query(`select o.party_name,o.offer_type,l.item,l.rate::float r from lwb_party_rate_offers o join lwb_party_rate_offer_lines l on l.offer_id=o.id`)).rows;
  assert.deepEqual(off.map(x=>[x.party_name,x.offer_type,x.item,x.r]),[['RAJ TRADERS','CONTINUOUS','250ML CSD',445]]);
  // 29 Dec 2026: the kept rate comes by itself in this party's next order (every SKU of the pack), not in another party's
  const next=async p=>((await run('sales','select lwb_party_offer_rates($1) r',[p])).rows[0].r.rates).map(x=>[x.sku_key,Number(x.rate)]);
  assert.ok((await next('RAJ TRADERS')).some(x=>x[0]==='250ML CSD MRP.20'&&x[1]===445));assert.deepEqual(await next('ANOTHER PARTY'),[]);
  await assert.rejects(run('head','select lwb_rate_ask_decide($1,true,false)',[it[0].id]),/already approved/);
  await run('admin','select lwb_rate_ask_decide($1,false,false)',[it[1].id]);
  const b=(await db.query('select rate::float r,ask_status s from order_items where id=$1',[it[1].id])).rows[0];
  assert.deepEqual([b.r,b.s],[170,'REJECTED']);
  assert.equal((await db.query(`select count(*)::int n from lwb_tasks where title like 'Lower rate asked%' and status='OPEN'`)).rows[0].n,0);
  const told=(await db.query(`select title from erp_notifications where notification_type='RATE_ASK_DONE' and user_id=$1 order by id`,[ids.sales])).rows.map(x=>x.title);
  assert.deepEqual(told,['Lower rate approved','Lower rate not approved']);
  // the salesman can not mark his own ask approved by a direct update
  await run('sales',`update order_items set ask_status='APPROVED', ask_decided_by=$2 where id=$1`,[it[1].id,ids.sales]);
  assert.equal((await db.query('select ask_status s from order_items where id=$1',[it[1].id])).rows[0].s,'REJECTED');
  // PO moved ahead: approve refused
  await run('sales',`update order_items set asked_rate=160, ask_note='new ask' where id=$1`,[it[1].id]);
  await db.query(`update orders set status='loaded' where id=$1`,[o]);
  await assert.rejects(run('head','select lwb_rate_ask_decide($1,true,false)',[it[1].id]),/moved ahead/);
});

test('landing change: one Verify rates task per Admin / Sales Head, with rates now below min margin', async()=>{
  const pk=(await db.query(`select id from lwb_rate_packs where pack_name='250ML CSD'`)).rows[0].id;
  await db.query(`update lwb_rate_packs set min_margin=5 where id=$1`,[pk]);
  await db.query(`insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,$2,448)`,[pk,await code('A+')]);
  await db.query(`delete from lwb_tasks`);
  await db.query(`insert into lwb_rate_history(created_by,note,rows) values($1,'Opening','[{"name":"250ML CSD","land":440}]')`,[ids.admin]);
  assert.equal((await db.query(`select count(*)::int n from lwb_tasks`)).rows[0].n,0); // nothing before it
  await db.query(`insert into lwb_rate_history(created_by,note,rows) values($1,'OMS down','[{"name":"250ML CSD","land":445}]')`,[ids.admin]);
  let t=(await db.query(`select assigned_to,priority,details from lwb_tasks where title='Verify rates: landing changed' order by assigned_to`)).rows;
  assert.deepEqual(t.map(x=>[x.assigned_to,x.priority]),[[ids.admin,'URGENT'],[ids.head,'URGENT']]);
  assert.match(t[0].details,/250ML CSD 440\.00→445\.00\. Rates now below min margin: 250ML CSD A\+ ₹448 \(margin ₹3\.00\)/);
  await db.query(`insert into lwb_rate_history(created_by,note,rows) values($1,'again','[{"name":"250ML CSD","land":441}]')`,[ids.admin]);
  t=(await db.query(`select details from lwb_tasks order by assigned_to`)).rows;
  assert.equal(t.length,2); // same open task, details added
  assert.match(t[0].details,/445\.00→441\.00\..*\| Earlier: /);
});

test('party offer follows grade: grade ± diff, grade rate change moves the offer, many parties at once', async()=>{
  await db.exec(await read('lwb_party_offer_grade_setup.sql'));
  await db.exec(await read('lwb_party_offer_grade_setup.sql')); // safe again
  const pk=(await db.query(`select id from lwb_rate_packs where pack_name='250ML CSD'`)).rows[0].id;
  const b=await code('B');
  await db.query(`insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,$2,460) on conflict do nothing`,[pk,b]);
  await db.query(`update lwb_rate_slab_rates set rate=460 where pack_id=$1 and code=$2`,[pk,b]);
  await assert.rejects(run('sales','select lwb_party_rate_offer_save_many($1)',[JSON.stringify({parties:['RAJ TRADERS'],lines:[{item:'250ML CSD',grade:b,diff:-2}]})]),/Only Admin/);
  const r=(await run('head','select lwb_party_rate_offer_save_many($1) r',[JSON.stringify({parties:['RAJ TRADERS','RAM STORES','raj traders'],offer_type:'CONTINUOUS',
    lines:[{item:'250ML CSD',grade:b,diff:-2,rate:1},{item:'1L KINLEY',rate:170}]})])).rows[0].r;
  assert.equal(r.length,2);
  const rate=async(party,item)=>Number((await db.query(`select rate from lwb_party_offer_rate_rows($1) where item=$2`,[party,item])).rows[0]?.rate);
  assert.equal(await rate('RAM STORES','250ML CSD'),458);   // grade rate 460 − 2, sent rate ignored
  assert.equal(await rate('RAJ TRADERS','1L KINLEY'),170);  // no grade: fixed
  await db.query(`update lwb_rate_slab_rates set rate=470 where pack_id=$1 and code=$2`,[pk,b]);
  assert.equal(await rate('RAJ TRADERS','250ML CSD'),468);  // followed the grade
  // lwb_rate_slabs_save rewrites all rates (delete + insert): still follows
  await db.query(`delete from lwb_rate_slab_rates where pack_id=$1 and code=$2`,[pk,b]);
  await db.query(`insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,$2,465)`,[pk,b]);
  assert.equal(await rate('RAM STORES','250ML CSD'),463);
  const l=(await run('admin','select lwb_party_rate_offer_list(30,$1) x',['RAM STORES'])).rows[0].x[0].lines;
  assert.deepEqual([l[0].grade_name,Number(l[0].diff),l[1].grade],['B',-2,null]);
});

test('special party rate ends when the landing changes; fixed lines get recheck', async()=>{
  await db.exec(await read('lwb_party_offer_reset_setup.sql'));
  await db.exec(await read('lwb_party_offer_reset_setup.sql'));
  const pk=(await db.query(`select id from lwb_rate_packs where pack_name='250ML CSD'`)).rows[0].id;
  const b=await code('B');
  const rate=async(party,item)=>Number((await db.query(`select rate from lwb_party_offer_rate_rows($1) where item=$2`,[party,item])).rows[0]?.rate);
  await run('head','select lwb_party_rate_offer_save($1)',[JSON.stringify({party_name:'RAM STORES',lines:[{item:'250ML CSD',grade:b,diff:-5}]})]);
  assert.equal(await rate('RAM STORES','250ML CSD'),460);           // 465 − 5
  await db.query(`update lwb_rate_packs set slab3_rate=slab3_rate+5 where id=$1`,[pk]); // list rate only: special stays
  assert.equal(await rate('RAM STORES','250ML CSD'),460);
  await db.query(`update lwb_rate_packs set oms=coalesce(oms,0)+3 where id=$1`,[pk]); // landing change: back to grade
  assert.equal(await rate('RAM STORES','250ML CSD'),465);
  await db.query(`update lwb_rate_slab_rates set rate=470 where pack_id=$1 and code=$2`,[pk,b]); // grade moved: follows
  assert.equal(await rate('RAM STORES','250ML CSD'),470);
  const fx=(await db.query(`select count(*)::int n from lwb_party_rate_offer_lines where item='1L KINLEY' and recheck_at is not null`)).rows[0].n;
  assert.equal(fx,0); // other pack: no mark
});

test('grade meaning + cash sale / no-grade party mapping; admin task once', async()=>{
  await db.exec(`ALTER TABLE lwb_customer_master ADD COLUMN IF NOT EXISTS is_cash_sale boolean NOT NULL DEFAULT false; CREATE SEQUENCE IF NOT EXISTS lwb_task_batch_seq;
    ALTER TABLE lwb_tasks ADD COLUMN IF NOT EXISTS batch_id bigint; ALTER TABLE lwb_tasks ADD COLUMN IF NOT EXISTS auto_key text;`);
  await db.query(`insert into lwb_customer_master(customer_name,is_cash_sale) values('CASH SALE',true),('NEW PARTY',false)`);
  const f=await read('lwb_grade_meaning_setup.sql');
  await db.exec(f);await db.exec(f); // safe again
  assert.equal((await db.query(`select count(*)::int n from lwb_tasks where auto_key='GRADE_MEANING_SETUP'`)).rows[0].n,1);
  assert.equal(await pick('CASH SALE','SELF PICKUP',50,0),'CASE SALE');   // mapped on first run
  assert.equal(await pick('NEW PARTY','DELIVERY',2000,0),'BELOW 3 TON');  // no mapping yet: old rule
  const bp=await code('B+'),c=await code('C');
  await assert.rejects(run('sales','select lwb_rate_grade_info_save($1)',[JSON.stringify({nograde:c})]),/Only Admin/);
  await run('admin','select lwb_rate_grade_info_save($1)',[JSON.stringify({notes:[{code:bp,note:'Self pickup, 3 ton +'}],nograde:c})]);
  assert.equal((await db.query('select note from lwb_rate_slabs where code=$1',[bp])).rows[0].note,'Self pickup, 3 ton +');
  assert.equal(await pick('NEW PARTY','DELIVERY',2000,0),'C');
  await run('head','select lwb_rate_grade_info_save($1)',[JSON.stringify({nograde:null})]);
  assert.equal(await pick('NEW PARTY','DELIVERY',2000,0),'BELOW 3 TON');
  await assert.rejects(run('admin','select lwb_rate_grade_info_save($1)',[JSON.stringify({cash:await code('3 & 4 TON')})]),/party grade/);
});

test('ROI on a grade, pack wise: editors only, grades only, replace list', async()=>{
  const f=await read('lwb_grade_roi_setup.sql');await db.exec(f);await db.exec(f);
  const pk=(await db.query(`select id from lwb_rate_packs where pack_name='250ML CSD'`)).rows[0].id;
  const ap=await code('A+'),bp=await code('B+'),base=await code('3 & 4 TON');
  await assert.rejects(run('sales','select lwb_rate_slab_roi_set($1,$2)',[pk,[ap]]),/Only Admin/);
  await run('head','select lwb_rate_slab_roi_set($1,$2)',[pk,[ap,bp,base]]);
  const got=async()=>(await db.query('select code from lwb_rate_slab_roi where pack_id=$1 order by code',[pk])).rows.map(r=>r.code);
  assert.deepEqual(await got(),[ap,bp].sort());                 // rule slab left out
  await run('admin','select lwb_rate_slab_roi_set($1,$2)',[pk,[bp]]);
  assert.deepEqual(await got(),[bp]);
  assert.equal((await run('sales','select count(*)::int n from lwb_rate_slab_roi')).rows[0].n,1); // anyone can read
});

test('Sales Head task: party brand + Coca-Cola grade', async()=>{
  await db.exec(`ALTER TABLE lwb_customer_master ADD COLUMN IF NOT EXISTS brand_ids uuid[];
    insert into lwb_companies(name) values('Coca-Cola'),('Rajnigandha'); update lwb_customer_master set is_active=true;`);
  const f=await read('lwb_party_brand_grade_task_setup.sql');await db.exec(f);await db.exec(f);
  assert.equal((await db.query(`select count(*)::int n from lwb_tasks where auto_key='PARTY_BRAND_GRADE'`)).rows[0].n,1); // one Sales Head, once
  await assert.rejects(run('sales','select lwb_party_brand_grade_list()'),/Only Admin/);
  const L=(await run('head','select lwb_party_brand_grade_list() x')).rows[0].x;
  assert.ok(L.grades.length>=6&&!L.parties.some(p=>p.name==='CASH SALE'));
  const ram=L.parties.find(p=>p.name==='RAM STORES').id,b=await code('B');
  await assert.rejects(run('head','select lwb_party_brand_grade_save($1,$2,$3)',[ram,'BOTH',null]),/Coca-Cola grade/);
  await run('head','select lwb_party_brand_grade_save($1,$2,$3)',[ram,'BOTH',b]);
  let p=(await run('head','select lwb_party_brand_grade_list() x')).rows[0].x.parties.find(z=>z.id===ram);
  assert.deepEqual([p.coke,p.raj,p.grade],[true,true,b]);
  await run('head','select lwb_party_brand_grade_save($1,$2,$3)',[ram,'RAJ',null]);
  p=(await run('head','select lwb_party_brand_grade_list() x')).rows[0].x.parties.find(z=>z.id===ram);
  assert.deepEqual([p.coke,p.raj],[false,true]);
});

test('company ROI month wise: Admin only, purchase cases × that month ROI', async()=>{
  const f=await read('lwb_company_roi_month_setup.sql');await db.exec(f);await db.exec(f);
  await assert.rejects(run('head','select lwb_company_roi_get($1,$2)',['2026-11-01','2026-12-31']),/Only Admin/);
  await assert.rejects(run('head','select lwb_company_roi_set($1,$2)',['2026-12-01',5]),/Only Admin/);
  await run('admin','select lwb_company_roi_set($1,$2)',['2026-12-15',5]);
  assert.equal((await db.query(`select month::text m, roi_per_case::float r from lwb_company_roi_months`)).rows.map(x=>x.m+'='+x.r).join(),'2026-12-01=5');
  const g=(await run('admin','select lwb_company_roi_get($1,$2) x',['2026-11-01','2026-12-31'])).rows[0].x;
  assert.deepEqual(g.months.map(m=>[m.month,m.roi]),[['2026-11-01',null],['2026-12-01',5]]);
  await run('admin','select lwb_company_roi_set($1,$2)',['2026-12-01',null]);
  assert.equal((await db.query('select count(*)::int n from lwb_company_roi_months')).rows[0].n,0);
});

test('slab rates save (no bare DELETE, Supabase safeupdate) + lost grade rates put back from the Rate Ledger', async()=>{
  const f=await read('lwb_slab_rate_save_fix_setup.sql');
  await db.exec(f);
  const src=(await db.query(`select prosrc from pg_proc where proname='lwb_rate_slabs_save'`)).rows[0].prosrc;
  assert.ok(!/DELETE\s+FROM\s+public\.lwb_rate_slab_rates\s*;/i.test(src));
  const pk=(await db.query(`select id from lwb_rate_packs where pack_name='250ML CSD'`)).rows[0].id;
  const ap=await code('A+'),a=await code('A'),c=await code('C');
  // Rate Ledger has A+ 265 / A 270 (typed, but the list lost them); C is already in the list and stays.
  await db.query(`delete from lwb_rate_slab_rates where pack_id=$1 and code = any($2)`,[pk,[ap,a,c]]);
  await db.query(`insert into lwb_rate_slab_rates values($1,$2,300)`,[pk,c]);
  await db.query(`insert into lwb_rate_history(created_at,rows) values('2026-12-04 10:00',$1),('2026-12-05 07:30',$2)`,
    [JSON.stringify([{name:'250ML CSD',[ap]:250,[a]:255}]),JSON.stringify([{name:'250ML CSD',[ap]:265,[a]:null,[c]:280}])]);
  await db.exec(f); // safe again
  const got=async()=>Object.fromEntries((await db.query('select code,rate::float r from lwb_rate_slab_rates where pack_id=$1 and code = any($2)',[pk,[ap,a,c]])).rows.map(x=>[x.code,x.r]));
  assert.deepEqual(await got(),{[ap]:265,[a]:255,[c]:300});
  // Save from the page: rows sent are written, a rate left blank is removed, other packs untouched.
  const slabs=(await db.query(`select code,name,party,transport,min_kg,below_kg,min_pallets,diff,is_base,in_image,active,note,kind from lwb_rate_slabs order by sort_no`)).rows;
  const others=(await db.query('select count(*)::int n from lwb_rate_slab_rates where pack_id<>$1',[pk])).rows[0].n;
  const keep=(await db.query('select pack_id,code,rate from lwb_rate_slab_rates where not (pack_id=$1 and code = any($2))',[pk,[ap,a,c]])).rows;
  await run('head','select lwb_rate_slabs_save($1,$2)',[JSON.stringify(slabs),JSON.stringify(keep.concat([{pack_id:pk,code:ap,rate:270},{pack_id:pk,code:c,rate:''}]))]);
  assert.deepEqual(await got(),{[ap]:270});
  assert.equal((await db.query('select count(*)::int n from lwb_rate_slab_rates where pack_id<>$1',[pk])).rows[0].n,others);
});

test('offer higher than the grade rate: salesman may bill the grade rate, never below it', async()=>{
  const f=await read('lwb_offer_vs_grade_setup.sql');await db.exec(f);await db.exec(f);
  const pk=(await db.query(`select pack_id from lwb_rate_pack_skus where sku_key='250ML CSD MRP.20'`)).rows[0].pack_id;
  const raj=(await db.query(`select rate_slab_code c from lwb_customer_master where customer_name='RAJ TRADERS'`)).rows[0].c;
  await db.query(`insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,$2,450) on conflict (pack_id,code) do update set rate=450`,[pk,raj]);
  await as('sales');assert.equal(Number((await db.query('select lwb_party_grade_rate($1,$2) r',['RAJ TRADERS','250ML CSD MRP.20'])).rows[0].r),450);
  await run('head','select lwb_party_rate_offer_save_many($1)',[JSON.stringify({parties:['RAJ TRADERS'],offer_type:'CONTINUOUS',lines:[{item:'250ML CSD MRP.20',rate:455}]})]);
  assert.equal(Number((await db.query(`select rate from lwb_party_offer_rate_rows('RAJ TRADERS',null) where sku_key='250ML CSD MRP.20'`)).rows[0].rate),455);
  const o=(await run('sales',`insert into orders(order_no,customer_name,status,created_by,total_amount) values('PO-9','RAJ TRADERS','pending_approval',$1,9000) returning id`,[ids.sales])).rows[0].id;
  await run('sales',`insert into order_items(order_id,sku_name,ordered_qty,rate,amount) values($1,'250ML CSD MRP.20',20,450,9000)`,[o]);   // grade rate: ok
  await assert.rejects(run('sales',`insert into order_items(order_id,sku_name,ordered_qty,rate,amount) values($1,'250ML CSD MRP.20',20,440,8800)`,[o]),/OFFER_RATE_FIXED/);
  await assert.rejects(run('sales',`insert into order_items(order_id,sku_name,ordered_qty,rate,amount) values($1,'250ML CSD MRP.20',20,460,9200)`,[o]),/OFFER_RATE_FIXED/);
});

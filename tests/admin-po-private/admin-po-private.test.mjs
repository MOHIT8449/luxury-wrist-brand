import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_admin_po_private_setup.sql on an empty PGlite database (no live data).
// Nadim = field salesman of NADIM SHOP. Admin and the Sales Head also take POs for NADIM SHOP.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  nadim:'00000000-0000-4000-8000-000000000003',acc:'00000000-0000-4000-8000-000000000004',
  gm:'00000000-0000-4000-8000-000000000005',office:'00000000-0000-4000-8000-000000000006'};
const roles={admin:'admin',head:'manager',nadim:'sales',acc:'accounts',gm:'warehouse',office:'sales'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id serial,bucket_id text,name text);
CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array($1,'/') $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text,mobile text);
CREATE TABLE public.lwb_customer_master(id uuid default gen_random_uuid() primary key,customer_name text,city text,mobile text,is_active boolean default true,order_every_days int);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,status text,order_date timestamptz default now(),created_at timestamptz default now(),
  total_qty numeric,total_amount numeric,created_by uuid,cancel_reason text,cancelled_at timestamptz);
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,sku_name text,rate numeric,ordered_qty numeric,approved_qty numeric,loaded_qty numeric,entry_uom text,ordered_pallet_qty numeric);
CREATE TABLE public.sku_master(id serial primary key,sku_name text,category text,is_active boolean default true,company_id uuid);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,order_id uuid,title text,message text,notification_type text,is_read boolean default false,created_at timestamptz default now());
CREATE TABLE public.dispatch_assignments(id bigserial primary key,order_id uuid,driver_name text,vehicle_no text);
CREATE TABLE public.lwb_delivery_reports(order_id uuid,delivery_status text,reported_at timestamptz,received_by text,delivery_note text);
CREATE TABLE public.lwb_admin_order_marks(order_id uuid,kind text,mark_date date,marked_at timestamptz,note text);
CREATE TABLE public.lwb_rate_packs(id serial primary key,pack_name text,slab3_rate numeric,active boolean default true);
CREATE TABLE public.lwb_rate_pack_skus(sku_key text,pack_id int);
CREATE TABLE public.lwb_rate_history(id serial primary key,created_at timestamptz default now(),rows jsonb);
CREATE FUNCTION public.lwb_order_pending(p_status text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(lower(btrim(p_status)),'') IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new') $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA public TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3,null)',[id,roles[k],'Name '+k]);
const load=async f=>{const s=await readFile(new URL('../../'+f,import.meta.url),'utf8');await db.exec(s)};
await load('lwb_sales_team_setup.sql');
await load('lwb_order_entry_rules_setup.sql');
await load('lwb_party_rate_history_setup.sql');
await load('lwb_po_line_history_accounts_setup.sql');
await db.query("insert into lwb_salesmen(user_id,kind) values($1,'FIELD'),($2,'OFFICE') on conflict (user_id) do update set kind=excluded.kind",[ids.nadim,ids.office]);
await load('lwb_salesman_office_order_hide_setup.sql');
// live tables have row security on with an open read rule
for(const t of ['orders','order_items','dispatch_assignments','erp_notifications','lwb_delivery_reports'])
  await db.exec(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS t_read ON public.${t};
    CREATE POLICY t_read ON public.${t} FOR SELECT TO authenticated USING (true);
    DROP POLICY IF EXISTS t_ins ON public.${t}; CREATE POLICY t_ins ON public.${t} FOR INSERT TO authenticated WITH CHECK (true);`);
// a definer function that locks a row and reads orders without alias (shapes seen in the live functions)
await db.exec(`CREATE FUNCTION public.t_lock_po(p uuid) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $f$
  DECLARE v public.orders%ROWTYPE; BEGIN SELECT * INTO v FROM public.orders WHERE id = p FOR UPDATE; RETURN v.order_no; END $f$;
  CREATE FUNCTION public.t_count_po(p text) RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $f$
  SELECT count(*)::int FROM public.orders AS x JOIN public.order_items i ON i.order_id = x.id WHERE x.customer_name = p $f$;
  CREATE FUNCTION public.t_lines() RETURNS TABLE(order_no text, created_by uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
  BEGIN RETURN QUERY SELECT o.order_no, o.created_by FROM public.orders o ORDER BY o.order_no; END $f$;`);

const BR='11111111-1111-4111-8111-111111111111';
await db.query("insert into sku_master(sku_name,company_id) values('COKE 1L',$1)",[BR]);
const P=(await db.query(`insert into lwb_customer_master(customer_name,city) values('NADIM SHOP','SURAT') returning id`)).rows.map(r=>r.id);
// LXY-1 Nadim's own, LXY-2 Sales Head's, LXY-3 Admin's — all for NADIM SHOP
const O=(await db.query(`insert into orders(order_no,customer_name,status,total_qty,total_amount,created_by,order_date) values
  ('LXY-1','NADIM SHOP','approved',10,5000,$1,now()-interval '2 days'),('LXY-2','NADIM SHOP','approved',20,9000,$2,now()-interval '1 day'),
  ('LXY-3','NADIM SHOP','approved',30,15000,$3,now()) returning id`,[ids.nadim,ids.head,ids.admin])).rows.map(r=>r.id);
await db.query(`insert into order_items(order_id,sku_name,rate,ordered_qty,approved_qty) values
  ($1,'COKE 1L',500,10,10),($2,'COKE 1L',450,20,20),($3,'COKE 1L',400,30,30)`,O);
await db.query(`insert into dispatch_assignments(order_id,driver_name,vehicle_no) values($1,'Ramesh','GJ05AB1234'),($2,'Suresh','GJ05XY9999')`,[O[1],O[2]]);
await db.query(`insert into erp_notifications(user_id,order_id,title,notification_type) values($1,$2,'old bell','ORDER_APPROVED')`,[ids.nadim,O[2]]);

// 9 Dec file first (old filter text), then the 10 Dec fix; both safe to run again
await load('lwb_admin_po_private_setup.sql');
await load('lwb_admin_po_private_setup.sql');
await load('lwb_admin_po_filter_fix.sql');
await load('lwb_admin_po_filter_fix.sql');

async function run(who,q,params){
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);
  await db.exec('SET ROLE authenticated');
  try{return await db.query(q,params)}finally{await db.exec('RESET ROLE')}
}

test('salesman: Admin PO is not in orders, SKU lines, vehicle or bells', async()=>{
  await run('head','select lwb_assign_parties($1,$2)',[[P[0]],ids.nadim]);
  assert.deepEqual((await run('nadim','select order_no from orders order by order_no')).rows.map(r=>r.order_no),['LXY-1','LXY-2']);
  assert.equal((await run('office','select * from orders where order_no=$1',['LXY-3'])).rows.length,0);
  assert.deepEqual((await run('nadim','select vehicle_no from dispatch_assignments')).rows.map(r=>r.vehicle_no),['GJ05AB1234']);
  assert.equal((await run('nadim','select * from erp_notifications where order_id=$1',[O[2]])).rows.length,0);
  // a new bell about the Admin PO for the salesman is not saved; for the Sales Head it is
  await db.query(`insert into erp_notifications(user_id,order_id,title,notification_type) values($1,$3,'x','ORDER_DELIVERED'),($2,$3,'y','ORDER_DELIVERED')`,[ids.nadim,ids.head,O[2]]);
  assert.deepEqual((await db.query('select user_id from erp_notifications where order_id=$1 and title<>$2',[O[2],'old bell'])).rows.map(r=>r.user_id),[ids.head]);
});

test('salesman: My Orders and PO Entry rates leave out the Admin PO', async()=>{
  const list=(await run('nadim','select lwb_my_orders(45) v')).rows[0].v;
  assert.deepEqual(list.map(o=>o.order_no),['LXY-2','LXY-1']);
  assert.equal(JSON.stringify(list).includes('LXY-3'),false);
  const hist=(await run('nadim',"select lwb_party_sku_rate_history('NADIM SHOP','COKE 1L') v")).rows[0].v;
  assert.equal(JSON.stringify(hist).includes('400'),false);
  assert.equal((await run('nadim',"select t_count_po('NADIM SHOP') v")).rows[0].v,2);
  // write functions (volatile, not on the read list) are not changed
  assert.equal((await run('nadim','select t_lock_po($1) v',[O[2]])).rows[0].v,'LXY-3');
  // the filter shape also works with FOR UPDATE (some listed functions lock rows)
  const f=(await db.query("select prosrc from pg_proc where proname='t_count_po'")).rows[0].prosrc;
  const sub=f.match(/\(SELECT \* FROM public\.orders lwb_apo WHERE .*?\/\*lwb_admin_po_filter\*\/\)/)[0];
  assert.equal((await run('nadim',`select order_no from ${sub} o where o.id=$1 for update`,[O[0]])).rows[0].order_no,'LXY-1');
  assert.equal((await run('nadim',`select order_no from ${sub} o where o.id=$1 for update`,[O[2]])).rows.length,0);
});

test('Admin, Sales Head, Accounts, Godown and system jobs still see it', async()=>{
  for(const w of ['admin','head','acc','gm']){
    assert.equal((await run(w,'select * from orders')).rows.length,3,w);
    assert.equal((await run(w,"select t_count_po('NADIM SHOP') v")).rows[0].v,3,w);
    assert.equal((await run(w,'select t_lock_po($1) v',[O[2]])).rows[0].v,'LXY-3',w);
  }
  assert.equal((await run('head','select * from order_items')).rows.length,3);
  assert.equal((await run('acc','select * from dispatch_assignments')).rows.length,2);
  const h=(await run('head',"select lwb_party_sku_rate_history('NADIM SHOP','COKE 1L') v")).rows[0].v;
  assert.ok(JSON.stringify(h).includes('400'));
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  assert.equal((await db.query("select t_count_po('NADIM SHOP') v")).rows[0].v,3);   // no login = system job
  const log=(await db.query("select status,count(*)::int n from lwb_admin_po_patch_log group by 1")).rows;
  assert.deepEqual(log.filter(r=>r.status!=='PATCHED'),[]);
});

test('PL/pgSQL function with a created_by output column still runs (10 Dec 2026 fix)', async()=>{
  assert.deepEqual((await run('nadim','select order_no from t_lines()')).rows.map(r=>r.order_no),['LXY-1','LXY-2']);
  assert.equal((await run('admin','select order_no from t_lines()')).rows.length,3);
  // a function patched with the first (9 Dec) filter text gets the qualified text
  await db.exec(`CREATE FUNCTION public.t_old() RETURNS TABLE(order_no text, created_by uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
  BEGIN RETURN QUERY SELECT o.order_no, o.created_by FROM (SELECT * FROM public.orders WHERE NOT (SELECT public.lwb_admin_po_blind()) OR created_by IS NULL OR NOT (created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ORDER BY o.order_no; END $f$;`);
  await assert.rejects(run('nadim','select * from t_old()'),/ambiguous/);
  await load('lwb_admin_po_filter_fix.sql');
  assert.deepEqual((await run('nadim','select order_no from t_old()')).rows.map(r=>r.order_no),['LXY-1','LXY-2']);
  assert.equal((await run('head','select order_no from t_old()')).rows.length,3);
});

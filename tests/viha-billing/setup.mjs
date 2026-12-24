import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_viha_billing_setup.sql on the live table structure of tests/speed-money-calls and the real functions of their setup files.
// Made-up parties, numbers and firm details only (this repo is public).
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const setup=await read('lwb_viha_billing_setup.sql');
const db=new PGlite();
const fn=async(file,name)=>{
  const s=await read(file),i=s.lastIndexOf('CREATE OR REPLACE FUNCTION public.'+name+'(');assert.ok(i>=0,file+' '+name);
  const tag=s.slice(i).match(/AS\s+(\$\w*\$)/)[1],a=s.indexOf(tag,i)+tag.length,b=s.indexOf(tag,a);
  return s.slice(i,s.indexOf(';',b)+1);
};
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; SET check_function_bodies=off;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
await db.exec(await read('tests/speed-money-calls/live-structure.sql'));
const load=[['lwb_brand_money_setup.sql','lwb_party_apply_b lwb_party_only_company lwb_party_brand_check lwb_party_receive lwb_party_receipt_free_b'],
  ['lwb_party_overpaid_fix_setup.sql','lwb_party_trim_over lwb_party_refit lwb_party_auto_adjust'],['lwb_party_group_billing_setup.sql','lwb_order_tally_due'],
  ['lwb_party_known_main_fix.sql','lwb_party_known'],['lwb_sales_head_outstanding_setup.sql','lwb_outstanding_viewer'],
  ['lwb_cash_sale_party_setup.sql','lwb_is_cash_sale_party lwb_set_order_cash_buyer'],['lwb_bills_to_make_brand_fix.sql','lwb_bills_before_loading'],
  ['lwb_acc_recon_setup.sql','lwb_acc_recon_rows'],['lwb_gst_register_setup.sql','lwb_gst_summary'],['lwb_bill_before_loading_setup.sql','lwb_notify_vehicle_loaded'],
  ['lwb_cashier_bill_verify_setup.sql','lwb_save_tally_bills'],['lwb_gate_bill_check_setup.sql','lwb_gate_bill_lines lwb_gate_bill_info lwb_gate_bill_match lwb_gate_bill_same_no'],
  ['lwb_gate_pass_setup.sql','lwb_gate_out lwb_gate_board'],['lwb_po_out_for_delivery_setup.sql','lwb_mark_out_for_delivery'],['lwb_punch_login_setup.sql','lwb_punch_role_checked lwb_maintenance_gate'],
  ['lwb_party_return_setup.sql','lwb_party_return_form lwb_party_return_save'],['lwb_bill_change_setup.sql','lwb_bill_qty_col'],['lwb_loading_qty_ok_setup.sql','lwb_loading_qty_open'],
  ['lwb_user_login_setup.sql','lwb_is_admin'],['lwb_core_table_write_rules.sql','lwb_active_role'],['lwb_party_refund_setup.sql','lwb_party_refund_take lwb_party_refund_sync']];
await db.exec(`CREATE TABLE public.lwb_loading_qty_checks(id uuid DEFAULT gen_random_uuid(),order_id uuid,status text);
CREATE TABLE public.lwb_po_out_delivery(order_id uuid,out_at timestamptz DEFAULT now());
CREATE TABLE public.lwb_party_returns(id uuid DEFAULT gen_random_uuid(),party text,order_id uuid,amount numeric,cancelled_at timestamptz);
CREATE TABLE public.lwb_party_return_items(return_id uuid,order_item_id text,sku_name text,qty_cases numeric,rate numeric,amount numeric);
CREATE TABLE public.lwb_driver_delivery_return_items(return_id uuid,order_item_id uuid,sku_name text,qty_cases numeric,rate_per_case numeric,return_amount numeric);
CREATE TABLE public.lwb_bill_changes(id uuid DEFAULT gen_random_uuid(),order_id uuid,qty_col text,lines jsonb,old_value numeric,new_value numeric,diff numeric);
CREATE TABLE public.lwb_party_trim_log(order_id uuid,receipt_id uuid,old_alloc_id uuid,old_amount numeric,new_alloc_id uuid,new_amount numeric);
CREATE TABLE IF NOT EXISTS public.lwb_user_page_access(user_id uuid,page text);`);
for(const [f,ns] of load)for(const n of ns.split(' ')){try{await db.exec(await fn(f,n))}catch(e){throw Error(f+' '+n+': '+e.message)}}
await db.exec(await read('lwb_speed_money_calls_setup.sql'));
await db.exec(`CREATE FUNCTION public.lwb_pay_hidden() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.lwb_party_visible(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.lwb_acc_add_entry5(p jsonb) RETURNS uuid LANGUAGE sql AS $$ INSERT INTO public.lwb_acc_entries(id,entry_date,kind,category_id,mode,amount,created_by)
  VALUES (gen_random_uuid(),current_date,p->>'kind',(p->>'category_id')::bigint,p->>'mode',(p->>'amount')::numeric,auth.uid()) RETURNING id $$;`);
const stub=(n,body)=>db.exec(`CREATE OR REPLACE FUNCTION public.${n}() RETURNS text LANGUAGE sql AS $s$ ${body} $s$;`);
for(const n of ['lwb_party_bills','lwb_party_receive_kasar','lwb_kasar_list','lwb_payment_claim_same','lwb_bank_line_party'])await stub(n,'SELECT o.customer_name FROM public.orders o LIMIT 1');
for(const n of ['lwb_admin_create_user','lwb_admin_set_user_role'])await stub(n,"SELECT $$'driver','cashier'$$::text");
await stub('lwb_payment_claim_save',"SELECT $$IF v_party = '' THEN RAISE EXCEPTION 'Choose the party'; END IF;$$::text");
await stub('lwb_acc_party_refund',"SELECT $$IF coalesce(v_parent,'') = '' THEN RAISE EXCEPTION 'Pick the party'; END IF;$$::text");
await stub('lwb_task_os_sync',"SELECT 'SET owner = public.lwb_appr_head(p.sm, p.party)'::text");
await db.exec(`CREATE OR REPLACE FUNCTION public.lwb_sales_outstanding() RETURNS bigint LANGUAGE sql AS $s$
  SELECT count(*) FROM public.lwb_tally_bill_rows(400) r JOIN public.orders o ON o.id = r.order_id WHERE r.invoice_no IS NOT NULL; $s$;
ALTER TABLE lwb_party_allocs ALTER id SET DEFAULT gen_random_uuid(), ALTER created_at SET DEFAULT clock_timestamp();
ALTER TABLE lwb_tally_payments ALTER id SET DEFAULT gen_random_uuid(), ALTER created_at SET DEFAULT clock_timestamp();
ALTER TABLE lwb_tally_party_map ALTER updated_at SET DEFAULT now(); ALTER TABLE lwb_party_refunds ALTER id SET DEFAULT gen_random_uuid();
ALTER TABLE lwb_tally_notes ALTER id SET DEFAULT gen_random_uuid(); ALTER TABLE lwb_driver_delivery_returns ALTER id SET DEFAULT gen_random_uuid(); ALTER TABLE lwb_delivery_reports ALTER id SET DEFAULT gen_random_uuid();
ALTER TABLE orders ALTER id SET DEFAULT gen_random_uuid(); ALTER TABLE order_items ALTER id SET DEFAULT gen_random_uuid();
ALTER TABLE sku_master ADD COLUMN IF NOT EXISTS hsn_code text, ADD COLUMN IF NOT EXISTS gst_rate numeric; ALTER TABLE orders ADD COLUMN IF NOT EXISTS bill_type text;
CREATE TRIGGER auto AFTER INSERT OR UPDATE OF amount ON lwb_tally_invoices FOR EACH ROW EXECUTE FUNCTION lwb_party_auto_adjust();
CREATE TRIGGER rs AFTER UPDATE ON lwb_acc_entries FOR EACH ROW EXECUTE FUNCTION lwb_party_refund_sync();
CREATE FUNCTION u(t text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5(t)::uuid $$;
INSERT INTO user_profiles(id,full_name,role,active) VALUES (u('acc'),'ACC','accounts',true),(u('head'),'HEAD','manager',true),(u('adm'),'ADM','admin',true),(u('dr'),'DR','driver',true);
INSERT INTO lwb_admin_po_settings(id,maker_roles,viewer_roles) VALUES (true,'{}','{admin}');
INSERT INTO lwb_acc_categories(id,kind,name,active) VALUES (9,'OUT','Party refund',true);
INSERT INTO lwb_companies(id,name,active,sort_no) VALUES (u('c1'),'BRAND A',true,1);
INSERT INTO sku_master(id,sku_name,company_id,is_active,hsn_code,gst_rate) VALUES (u('s1'),'COLA',u('c1'),true,'2202',40),(u('s2'),'WATER',u('c1'),true,'2201',5);
INSERT INTO lwb_customer_master(id,customer_name,is_active,is_cash_sale,party_type) VALUES (u('p0'),'CASH SALE',true,true,'WS'),(u('p1'),'SHOP ONE',true,false,'WS'),(u('p2'),'SHOP TWO',true,false,'WS'),(u('p3'),'SHOP THREE',true,false,'WS'),(u('pv'),'VIHA ENTERPRISE (TEST)',true,false,'WS');`);
await db.exec(await read('lwb_cash_sale_dues_setup.sql'));
const as=u=>db.query("select set_config('request.jwt.claim.sub',md5($1)::uuid::text,false)",[u]);
const one=async(q,p=[])=>(await db.query(q,p)).rows[0];
const rows=async(q,p=[])=>(await db.query(q,p)).rows;
let n=0;
const po=async(party,lines,status='approved')=>{n++;
  const o=await one(`INSERT INTO orders(order_no,order_date,customer_name,status,created_by) VALUES ($1,now()-interval '9 day'+$2*interval '1 minute',$3,$4,u('head')) RETURNING id`,['LXY-'+n,n,party,status]);
  for(const [s,q,r] of lines)await db.query(`INSERT INTO order_items(order_id,sku_name,ordered_qty,approved_qty,rate) VALUES ($1,$2,$3,$3,$4)`,[o.id,s,q,r]);return o.id};
const loadPo=(id,over={})=>db.transaction(async t=>{await t.query('UPDATE order_items SET loaded_qty=approved_qty WHERE order_id=$1',[id]);
  for(const s in over)await t.query('UPDATE order_items SET loaded_qty=$3 WHERE order_id=$1 AND sku_name=$2',[id,s,over[s]]);
  await t.query("UPDATE orders SET status='loaded' WHERE id=$1",[id])});
const tally=(id,no,amt)=>db.query(`INSERT INTO lwb_tally_invoices(order_id,invoice_no,invoice_date,amount,entered_at,bills) VALUES ($1,$2,current_date-3,$3,clock_timestamp(),'[]')`,[id,no,amt]);
const receive=async(party,amt,first=null)=>(await one(`SELECT lwb_viha_receive($1,current_date,jsonb_build_array(jsonb_build_object('mode','CASH','amount',$2::numeric)),NULL,u('c1'),$3) j`,[party,amt,first])).j;
const split=async()=>(await one('SELECT lwb_viha_split() j')).j;
const due=async p=>{const x=(await split()).parties.find(y=>y.party===p);return x?{due:+x.due,bill:+x.bill_due,margin:+x.margin_due}:null};
const vbill=async id=>one('SELECT * FROM lwb_viha_bills WHERE order_id=$1 AND cancelled_at IS NULL',[id]);
const net=async id=>Number((await one('SELECT net FROM lwb_order_bill_numbers($1)',[id])).net);
const seller=JSON.stringify({name:'TEST FIRM',address:'TEST ROAD',gstin:'24ABCDE1234F1Z5',state:'Gujarat',bank_name:'TEST BANK',ac_no:'1',ifsc:'TEST0000001'});

// the task writer of lwb_task_auto_links_setup.sql, cut to what the Viha tasks need
await db.exec(`CREATE TABLE IF NOT EXISTS public.lwb_tasks(id bigserial,auto_key text,assigned_to uuid,due_date date,link_id text,status text);
CREATE FUNCTION public.lwb_task_auto_put(p_key text,p_to uuid,p_title text,p_details text,p_due date,p_link text,p_data jsonb,p_steps jsonb DEFAULT NULL,p_open boolean DEFAULT true) RETURNS text LANGUAGE plpgsql AS $$ BEGIN
  IF NOT p_open THEN UPDATE public.lwb_tasks SET status='DONE' WHERE auto_key=p_key AND status='OPEN'; RETURN 'closed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lwb_tasks WHERE auto_key=p_key AND status='OPEN') THEN INSERT INTO public.lwb_tasks(auto_key,assigned_to,due_date,link_id,status) VALUES (p_key,p_to,p_due,p_link,'OPEN'); END IF; RETURN 'new'; END $$;`);
await as('acc');
const old=await po('SHOP ONE',[['COLA',10,410]]);await loadPo(old);await tally(old,'T-1',4100);
await db.exec(setup);
const src=async()=>(await one("select md5(string_agg(prosrc,'' order by proname,pronargs)) m from pg_proc where proname like 'lwb%'")).m;
const h=await src();await db.exec(setup);
const tasks=async()=>(await rows("SELECT auto_key k,status s,link_id l,(assigned_to=u('adm')) adm FROM lwb_tasks WHERE auto_key LIKE 'VIHA%' ORDER BY auto_key"));
const tasksAtStart=await tasks();
await db.exec("INSERT INTO user_profiles(id,full_name,role,active) VALUES (u('viha'),'VIHA','viha',true)");
export {db,setup,as,one,rows,po,loadPo,tally,receive,split,due,vbill,net,seller,src,old,h,tasks,tasksAtStart};

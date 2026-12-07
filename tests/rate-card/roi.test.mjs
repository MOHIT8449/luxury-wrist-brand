import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_order_roi_setup.sql: ROI used on a Rate card rate (Admin) and on PO lines.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  s1:'00000000-0000-4000-8000-000000000004',s2:'00000000-0000-4000-8000-000000000005',drv:'00000000-0000-4000-8000-000000000009'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,customer_name text,order_date timestamptz default now(),status text default 'approved');
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid references orders(id) on delete cascade,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric default 0,rate numeric);
CREATE TABLE public.sku_master(id uuid default gen_random_uuid() primary key,sku_name text,category text,pcs_per_case integer);
CREATE TABLE public.lwb_goods_inward(id uuid default gen_random_uuid() primary key,invoice_date date,received_date date);
CREATE TABLE public.lwb_goods_inward_items(id bigserial primary key,inward_id uuid,sku_id uuid,quantity_pcs bigint);
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,r,n] of [['admin','admin','MOHIT'],['head','manager','HEAD'],['s1','sales','RAMESH'],['s2','sales','SURESH'],['drv','driver','DRIVER']])
  await db.query('insert into user_profiles values($1,$2,true,$3)',[ids[k],r,n]);
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(await read('lwb_rate_scheme_setup.sql'));
await db.exec(`CREATE TABLE public.lwb_rate_pack_skus(sku_key text primary key, pack_id uuid references lwb_rate_packs(id));`);
for(const f of ['lwb_party_rate_offer_setup.sql','lwb_party_rate_offer_dates_setup.sql','lwb_party_rate_roi_setup.sql'])await db.exec(await read(f));
const sql=await read('lwb_rate_card_perm_setup.sql');
await db.exec(sql);
const roi=await read('lwb_order_roi_setup.sql');
await db.exec(roi); await db.exec(roi);
async function run(who,q,p){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);await db.exec('SET ROLE authenticated');try{return await db.query(q,p)}finally{await db.exec('RESET ROLE')}}

test('Admin rate card save keeps the ROI ₹ on the line; others cannot pass ROI', async()=>{
  await run('admin','select lwb_rate_card_save($1)',[JSON.stringify({party_name:'Shree Jagdish',lines:[{item:'250ML CSD',rate:450,landing:452,roi:5},{item:'600ML CSD',rate:520,roi:-3}]})]);
  const r=(await db.query("select item, roi from lwb_party_rate_offer_lines order by line_no")).rows;
  assert.equal(Number(r[0].roi),5); assert.equal(r[1].roi,null);
  await run('admin','select lwb_rate_card_people_set($1,true)',[ids.s1]);
  await run('s1','select lwb_rate_card_save($1)',[JSON.stringify({party_name:'Shree Jagdish',lines:[{item:'1L KINLEY',rate:160,roi:5}]})]);
  const k=(await db.query("select roi from lwb_party_rate_offer_lines where item='1L KINLEY'")).rows[0];
  assert.equal(k.roi,null);
});

test('PO lines: Admin marks ROI used, sales cannot', async()=>{
  const o=(await db.query("insert into orders(order_no,customer_name) values('LXY-1','Shree Jagdish') returning id")).rows[0].id;
  await db.query("insert into order_items(order_id,sku_name,ordered_qty,rate) values($1,'2.25L THUMS UP MRP 90',10,630),($1,'250ML CSD',5,450)",[o]);
  const n=(await run('admin','select lwb_order_roi_mark($1,$2) n',[o,JSON.stringify([{sku:'2.25l thums up mrp 90 ',roi:5}])])).rows[0].n;
  assert.equal(n,1);
  const r=(await db.query("select sku_name, roi_used from order_items order by id")).rows;
  assert.equal(Number(r[0].roi_used),5); assert.equal(r[1].roi_used,null);
  await run('admin','select lwb_order_roi_mark($1,$2)',[o,JSON.stringify([{sku:'2.25L THUMS UP MRP 90',roi:null}])]);
  assert.equal((await db.query("select roi_used from order_items order by id limit 1")).rows[0].roi_used,null);
  await assert.rejects(run('s1','select lwb_order_roi_mark($1,$2)',[o,'[]']),/Only Admin/);
});

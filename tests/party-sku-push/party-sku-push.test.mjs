import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_party_sku_push_setup.sql on PGlite with stand-in tables (no live data).
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  s1:'00000000-0000-4000-8000-000000000004',s2:'00000000-0000-4000-8000-000000000005',drv:'00000000-0000-4000-8000-000000000009'};
const O1='a0000000-0000-4000-8000-000000000001',O2='a0000000-0000-4000-8000-000000000002',O3='a0000000-0000-4000-8000-000000000003',O4='a0000000-0000-4000-8000-000000000004';
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.orders(id uuid primary key,order_no text,customer_name text,status text,order_date timestamptz,created_at timestamptz default now(),created_by uuid);
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric);
-- stand-in for the salesman party scope: s1 owns SHREE JAGDISH only
CREATE FUNCTION public.lwb_party_name_visible(p text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT (SELECT lower(role) FROM public.user_profiles WHERE id=auth.uid())<>'sales' OR (auth.uid()='${ids.s1}' AND upper(btrim(p))='SHREE JAGDISH') $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,r,n] of [['admin','admin','MOHIT'],['head','manager','HEAD'],['s1','sales','RAMESH'],['s2','sales','SURESH'],['drv','driver','DRIVER']])
  await db.query('insert into user_profiles values($1,$2,true,$3)',[ids[k],r,n]);
await db.exec(`
INSERT INTO orders VALUES
 ('${O1}','PO-1','Shree Jagdish','approved',now()-interval '3 days',now(),'${ids.s1}'),
 ('${O2}','PO-2','SHREE JAGDISH ','delivered',now()-interval '50 days',now(),'${ids.s1}'),
 ('${O3}','PO-3','Shree Jagdish','cancelled',now(),now(),'${ids.s1}'),
 ('${O4}','PO-4','Akash Traders','approved',now()-interval '10 days',now(),'${ids.s2}');
INSERT INTO order_items(order_id,sku_name,ordered_qty,approved_qty,loaded_qty) VALUES
 ('${O1}','250 ML COCA COLA PET',40,null,null),('${O2}','250 ml coca cola pet',20,20,18),('${O2}','600 ML LIMCA PET',6,6,6),
 ('${O3}','2 LTR SPRITE PET',99,null,null),('${O4}','2 LTR SPRITE PET',10,10,10),('${O4}','250 ML COCA COLA PET',5,5,5);`);
// party rate offer stand-ins (same columns as lwb_party_rate_offer_setup.sql + dates)
await db.exec(`
CREATE TABLE public.lwb_party_rate_offers(id bigserial primary key,offer_no text unique,party_name text,party_key text,party_code text,offer_date date,note text,
  status text default 'ACTIVE',created_by uuid,offer_type text,valid_from date,valid_to date);
CREATE TABLE public.lwb_party_rate_offer_lines(id bigserial primary key,offer_id bigint references lwb_party_rate_offers(id),line_no int,item text,item_key text,rate numeric(12,2),note text,landing numeric(12,2));
CREATE FUNCTION public.lwb_party_rate_key(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT upper(regexp_replace(btrim(coalesce(p, '')), '\\s+', ' ', 'g')) $$;
CREATE FUNCTION public.lwb_party_rate_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;`);
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const sql=await read('lwb_party_sku_push_setup.sql');
await db.exec(sql); await db.exec(sql); // safe to run again
await db.exec(`CREATE TABLE public.lwb_rate_packs(id uuid primary key default gen_random_uuid(),pack_name text);
CREATE TABLE public.lwb_rate_pack_skus(sku_key text primary key,pack_id uuid);
WITH p AS (INSERT INTO lwb_rate_packs(pack_name) VALUES ('250ML CSD') RETURNING id) INSERT INTO lwb_rate_pack_skus SELECT '250 ML COCA COLA PET',id FROM p;`);
const rules=await read('lwb_party_rate_ask_rules_setup.sql');
await db.exec(rules); await db.exec(rules);
async function run(who,q,p){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[who?ids[who]:'']);await db.exec('SET ROLE authenticated');try{return await db.query(q,p)}finally{await db.exec('RESET ROLE')}}

test('last bought per SKU for one party; cancelled PO left out',async()=>{
  const r=(await run('admin',"select sku_key,(current_date-last_date) ago,last_qty,po_count from lwb_party_sku_last('shree jagdish') order by 1")).rows;
  assert.deepEqual(r.map(x=>x.sku_key),['250 ML COCA COLA PET','600 ML LIMCA PET']);
  assert.ok(r[0].ago<=4);assert.equal(Number(r[0].last_qty),40);assert.equal(r[0].po_count,2);
  assert.ok(r[1].ago>=49);
});
test('salesman: only his party; driver / no login get nothing',async()=>{
  assert.equal((await run('s1',"select * from lwb_party_sku_last('Shree Jagdish')")).rows.length,2);
  assert.equal((await run('s2',"select * from lwb_party_sku_last('Shree Jagdish')")).rows.length,0);
  assert.equal((await run('drv',"select * from lwb_party_sku_last('Shree Jagdish')")).rows.length,0);
  assert.equal((await run(null,"select * from lwb_party_sku_last('Shree Jagdish')")).rows.length,0);
});
test('parties per SKU in 90 days (count only)',async()=>{
  const r=Object.fromEntries((await run('s1','select sku_key,parties from lwb_sku_party_count()')).rows.map(x=>[x.sku_key,x.parties]));
  assert.equal(r['250 ML COCA COLA PET'],2);assert.equal(r['2 LTR SPRITE PET'],1);
  assert.equal((await run('drv','select * from lwb_sku_party_count()')).rows.length,0);
});
test('rate ask: salesman sends, a new ask replaces the open one, Sales Head gives -> Party Rate Offer',async()=>{
  const add=(who,item,asked)=>run(who,'select lwb_rate_ask_add($1) n',[JSON.stringify({party_name:'Shree Jagdish',lines:[{item,asked,our_rate:262,reason:'Rate high'}]})]);
  await assert.rejects(add('s2','150 ML MAAZA TETRA',240),/not yours/);
  await assert.rejects(add('drv','150 ML MAAZA TETRA',240),/cannot/);
  await add('s1','150 ML MAAZA TETRA',245); await add('s1','150  ml maaza tetra',240); await add('s1','1.2 LTR MAAZA PET',590);
  let l=(await run('s1',"select lwb_rate_ask_list('Shree Jagdish') l")).rows[0].l;
  assert.equal(l.length,2); assert.equal(Number(l.find(x=>x.item_key==='150 ML MAAZA TETRA').asked),240);
  assert.equal((await run('s2',"select lwb_rate_ask_list('Shree Jagdish') l")).rows[0].l.length,0);
  const id=l.find(x=>x.item_key==='150 ML MAAZA TETRA').id, id2=l.find(x=>x.item_key==='1.2 LTR MAAZA PET').id;
  await assert.rejects(run('s1','select lwb_rate_ask_decide($1,$2)',[id,'GIVE']),/Only Sales Head/);
  const g=(await run('head','select lwb_rate_ask_decide($1,$2) r',[id,'GIVE'])).rows[0].r;
  assert.equal(g.status,'GIVEN'); assert.match(g.offer_no,/^RO-/);
  await assert.rejects(run('head','select lwb_rate_ask_decide($1,$2)',[id,'REJECT']),/already decided/);
  const c=(await run('admin','select lwb_rate_ask_decide($1,$2,$3) r',[id2,'COUNTER',600])).rows[0].r;
  assert.equal(c.status,'COUNTER');
  const lines=(await db.query("select o.party_name,o.offer_type,l.item,l.rate from lwb_party_rate_offers o join lwb_party_rate_offer_lines l on l.offer_id=o.id order by l.rate")).rows;
  assert.deepEqual(lines.map(x=>[x.item,Number(x.rate),x.offer_type]),[['150 ML MAAZA TETRA',240,'CONTINUOUS'],['1.2 LTR MAAZA PET',600,'CONTINUOUS']]);
});
test('push notes: maker saves once, Sales Head reads, other salesman cannot',async()=>{
  const rows=JSON.stringify([{sku:'500 ML KINLEY WATER',kind:'NEVER',added:true,qty:5},{sku:'600 ML LIMCA PET',kind:'STOPPED',last:'2026-10-21',reason:'Has stock'},{sku:'x',kind:'BAD'}]);
  await assert.rejects(run('s2','select lwb_order_push_save($1,$2)',[O1,rows]),/Not your PO/);
  assert.equal((await run('s1','select lwb_order_push_save($1,$2) n',[O1,rows])).rows[0].n,2);
  assert.equal((await run('s1','select lwb_order_push_save($1,$2) n',[O1,rows])).rows[0].n,0);
  const g=(await run('head','select lwb_order_push_get($1) g',[O1])).rows[0].g;
  assert.equal(g.length,2); assert.equal(g[0].added,true); assert.equal(g[1].reason,'Has stock');
  assert.equal((await run('s2','select lwb_order_push_get($1) g',[O1])).rows[0].g.length,0);
});
test('tables are closed to direct reads',async()=>{
  await assert.rejects(run('admin','select * from lwb_party_rate_asks'),/permission/);
  await assert.rejects(run('s1','select * from lwb_order_push_notes'),/permission/);
});

test('rate ask rules: only items not taken for 30+ days, once in 30 days, max 5 open',async()=>{
  const add=(item,asked)=>run('s1','select lwb_rate_ask_add($1) n',[JSON.stringify({party_name:'Shree Jagdish',lines:[{item,asked}]})]);
  await assert.rejects(add('250 ML COCA COLA PET',600),/in the last 30 days/);
  await assert.rejects(add('250ml csd',600),/in the last 30 days/);          // pack of a bought SKU
  assert.equal((await add('600 ML LIMCA PET',500)).rows[0].n,1);            // last bought 50 days ago
  await assert.rejects(add('150 ML MAAZA TETRA',230),/rate ask was given/);   // decided in the test above
  const id=(await run('s1',"select lwb_rate_ask_list('Shree Jagdish') l")).rows[0].l.find(x=>x.item_key==='600 ML LIMCA PET').id;
  await run('head','select lwb_rate_ask_decide($1,$2)',[id,'REJECT']);
  await assert.rejects(add('600 ML LIMCA PET',490),/rejected on .* Ask again after/);
  for(const k of ['A1','A2','A3','A4','A5']) await add('NEW SKU '+k,100);
  await assert.rejects(add('NEW SKU A6',100),/5 open rate asks/);
  assert.equal((await add('NEW SKU A1',99)).rows[0].n,1);                   // correcting an open ask is fine
});

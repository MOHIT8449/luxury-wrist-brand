import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_rate_card_perm_setup.sql on an empty PGlite database: who may change rates in the Rate card + history.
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
await db.exec(sql); await db.exec(sql);
async function run(who,q,p){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);await db.exec('SET ROLE authenticated');try{return await db.query(q,p)}finally{await db.exec('RESET ROLE')}}
const save=(who,rate)=>run(who,'select lwb_rate_card_save($1) r',[JSON.stringify({party_name:'Shree Jagdish',lines:[{item:'250ML CSD',rate,landing:440}]})]);

test('only Admin and the sales logins Admin allows can change a rate', async()=>{
  assert.equal((await run('admin','select (lwb_rate_card_info()->>\'can_edit\')::boolean c')).rows[0].c,true);
  assert.equal((await run('head','select (lwb_rate_card_info()->>\'can_edit\')::boolean c')).rows[0].c,false);
  await assert.rejects(save('head',470),/cannot change/);
  await assert.rejects(save('s1',470),/cannot change/);
  await assert.rejects(run('head','select lwb_rate_card_people_set($1,true)',[ids.s1]),/Only Admin/);
  await assert.rejects(run('admin','select lwb_rate_card_people_set($1,true)',[ids.drv]),/Sales Head or Salesman/);
  await run('admin','select lwb_rate_card_people_set($1,true)',[ids.s1]);
  const people=(await run('admin','select lwb_rate_card_people() j')).rows[0].j;
  assert.deepEqual(people.map(x=>[x.name,x.allowed]),[['HEAD',false],['RAMESH',true],['SURESH',false]]);
  const r=(await save('s1',470)).rows[0].r;
  assert.match(r.offer_no,/^RO-\d{4}-\d{2}$/);
  await assert.rejects(save('s2',470),/cannot change/);
  // salesman's landing is not kept; the offer is continuous from today and is the party's rate now
  const l=(await db.query(`select l.rate::float rate,l.landing,o.offer_type from lwb_party_rate_offer_lines l join lwb_party_rate_offers o on o.id=l.offer_id where o.offer_no=$1`,[r.offer_no])).rows[0];
  assert.deepEqual(l,{rate:470,landing:null,offer_type:'CONTINUOUS'});
  await run('admin','select lwb_rate_card_people_set($1,false)',[ids.s1]);
  await assert.rejects(save('s1',465),/cannot change/);
});

test('(i) history: newest first with who and rate', async()=>{
  await save('admin',468);
  const h=(await run('head','select lwb_rate_card_history($1,$2) j',['SHREE JAGDISH','250ml csd'])).rows[0].j;
  assert.deepEqual(h.map(x=>[Number(x.rate),x.by]),[[468,'MOHIT'],[470,'RAMESH']]);
  await assert.rejects(run('s2','select lwb_rate_card_history($1,$2)',['Shree Jagdish','250ML CSD']),/Only Admin/);
});

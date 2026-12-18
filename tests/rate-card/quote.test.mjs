import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_rate_quote_setup.sql on an empty PGlite database: sent rate lists from the Rate card are kept per party.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  s1:'00000000-0000-4000-8000-000000000004',s2:'00000000-0000-4000-8000-000000000005',off:'00000000-0000-4000-8000-000000000009'};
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
for(const [k,r,n,a] of [['admin','admin','MOHIT',true],['head','manager','HEAD',true],['s1','sales','RAMESH',true],['s2','sales','SURESH',true],['off','sales','OLD',false]])
  await db.query('insert into user_profiles values($1,$2,$3,$4)',[ids[k],r,a,n]);
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(await read('lwb_rate_scheme_setup.sql'));
await db.exec(await read('lwb_party_rate_offer_setup.sql'));
const sql=await read('lwb_rate_quote_setup.sql');
await db.exec(sql); await db.exec(sql);
async function run(who,q,p){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);await db.exec('SET ROLE authenticated');try{return await db.query(q,p)}finally{await db.exec('RESET ROLE')}}
const save=(who,o)=>run(who,'select lwb_rate_quote_save($1) r',[JSON.stringify(o)]);
const list=(who,party)=>run(who,'select lwb_rate_quote_list($1) j',[party]).then(r=>r.rows[0].j);

test('a sent list is kept with pack, category and rate; repeated or empty packs are dropped', async()=>{
  const r=(await save('s1',{party_name:'Variety Departmental Stores',brand:'Coca-Cola',via:'whatsapp',lines:[
    {pack:'300ML CSD MRP.20',category:'CSD',rate:450},{pack:'300ml  csd mrp.20',category:'CSD',rate:450},{pack:'',rate:5},
    {pack:'KW 1L MRP.20',category:'',rate:'170.456'}]})).rows[0].r;
  assert.equal(r.count,2);
  const row=(await db.query('select party_key,brand,via,line_count,lines from lwb_party_rate_quotes where id=$1',[r.id])).rows[0];
  assert.deepEqual(row,{party_key:'VARIETY DEPARTMENTAL STORES',brand:'Coca-Cola',via:'WHATSAPP',line_count:2,
    lines:[{pack:'300ML CSD MRP.20',category:'CSD',rate:450},{pack:'KW 1L MRP.20',category:null,rate:170.46}]});
});

test('bad lists and logins are refused', async()=>{
  await assert.rejects(save('s1',{party_name:'',lines:[{pack:'A',rate:1}]}),/Pick the party/);
  await assert.rejects(save('s1',{party_name:'X',lines:[]}),/at least one pack/);
  await assert.rejects(save('s1',{party_name:'X',lines:[{pack:'A',rate:0}]}),/No rate for A/);
  await assert.rejects(save('off',{party_name:'X',lines:[{pack:'A',rate:1}]}),/Login needed/);
  await assert.rejects(db.query('select * from lwb_party_rate_quotes').then(()=>run('s1','select * from lwb_party_rate_quotes')),/permission denied/);
});

test('list: newest first; Admin / Sales Head see all, a salesman only his own', async()=>{
  await save('s2',{party_name:'VARIETY DEPARTMENTAL STORES',lines:[{pack:'250ML MZ MRP.20',category:'MZ',rate:465}]});
  const all=await list('head','variety departmental stores');
  assert.deepEqual(all.map(x=>[x.by,x.count]),[['SURESH',1],['RAMESH',2]]);
  assert.equal(all[1].via,'WHATSAPP');
  assert.deepEqual((await list('admin','Variety Departmental Stores')).length,2);
  assert.deepEqual((await list('s1','Variety Departmental Stores')).map(x=>x.by),['RAMESH']);
  assert.deepEqual(await list('s1','Other Party'),[]);
});

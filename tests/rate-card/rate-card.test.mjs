import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_rate_card_setup.sql on an empty PGlite database, on top of the rate scheme + order rate files.
const ids={admin:'00000000-0000-4000-8000-000000000001',sales:'00000000-0000-4000-8000-000000000004',driver:'00000000-0000-4000-8000-000000000009'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.sku_master(sku_name text,company_id uuid,cases_per_pallet integer);
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
await db.query(`insert into user_profiles values($1,'admin',true,'A'),($2,'sales',true,'S'),($3,'driver',true,'D')`,[ids.admin,ids.sales,ids.driver]);
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
for(const f of ['lwb_rate_scheme_setup.sql','lwb_order_rates_setup.sql'])await db.exec(await read(f));
const sql=await read('lwb_rate_card_setup.sql');
await db.exec(sql); await db.exec(sql);
const [p1,p2,p3]=(await db.query(`insert into lwb_rate_packs(sort_no,pack_name,slab3_rate,gr,active) values
  (2,'600ML CSD',520,600,true),(1,'250ML CSD',455,500,true),(3,'OLD PACK',100,100,false) returning id`)).rows.map(r=>r.id);
await db.query(`insert into lwb_rate_pack_skus(sku_key,pack_id) values('THUMS UP 250ML',$2),('SPRITE 250ML',$2),('COKE 600ML',$1),('OLD 1',$3)`,[p1,p2,p3]);
async function run(who,q){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);await db.exec('SET ROLE authenticated');try{return await db.query(q)}finally{await db.exec('RESET ROLE')}}

test('salesman gets active packs in order with their SKUs, no landing parts', async()=>{
  const r=(await run('sales','select lwb_rate_card_packs() j')).rows[0].j;
  assert.deepEqual(r,[{pack:'250ML CSD',sort_no:1,skus:['SPRITE 250ML','THUMS UP 250ML']},{pack:'600ML CSD',sort_no:2,skus:['COKE 600ML']}]);
});
test('other roles are refused', async()=>{
  await assert.rejects(run('driver','select lwb_rate_card_packs()'),/Only Admin/);
});

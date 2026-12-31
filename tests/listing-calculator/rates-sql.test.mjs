// lwb_listing_rates_setup.sql on an empty PGlite database, on top of the files it needs. Rates are made up. Nothing goes to the live database.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setup} from './db.mjs';
const {db,run,one,P,g1,g2}=await setup();
await db.exec(await readFile(new URL('../../lwb_listing_rates_setup.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../../lwb_listing_rates_setup.sql',import.meta.url),'utf8'));
const save=(who,k,rates,roi=null)=>run(who,'select lwb_listing_rates_save($1,$2,$3) r',[P[k],JSON.stringify(rates),roi]).then(x=>x[0].r);
const list=async k=>Number((await one('select slab3_rate r from lwb_rate_packs where id=$1',[P[k]])).r),ledger=async()=>Number((await one('select count(*) c from lwb_rate_history')).c);
const add=(who,...a)=>run(who,'select lwb_rate_pack_new($1,$2,$3,$4,$5,$6) id',a).then(x=>x[0].id);

test('list rate, grade and order size rates in one save, one ledger entry',async()=>{
  const n=await ledger(),r=await save('head','CASH',[{code:'s3',old:170,rate:172.5},{code:g1,old:165,rate:166},{code:'s1',old:null,rate:180}]);
  assert.equal(r.changed,3);assert.equal(await list('CASH'),172.5);assert.equal(await ledger(),n+1);
  const h=await one('select note,rows from lwb_rate_history order by id desc limit 1'),row=h.rows.find(x=>x.name==='CASH');
  assert.equal(row.s3,172.5);assert.equal(row[g1],166);assert.equal(row.s1,180);assert.equal(row[g2],168);assert.equal(row.land,r.landing);assert.match(h.note,/^CASH: List rate 172\.5/)});
test('free bottle pack: the landing kept for PO profit follows the list rate',async()=>{
  const r=await save('admin','BOTTLE',[{code:'s3',old:675,rate:685}]);
  assert.equal(Number((await one("select landing l from lwb_sku_price_limits where sku_key='BOTTLE SKU'")).l),r.landing);assert.ok(Math.abs(r.landing+r.margin-685)<.02)});
test('someone else changed it, a wrong rate, an unknown slab: nothing is saved',async()=>{
  const n=await ledger();
  await assert.rejects(save('admin','CASH',[{code:g2,old:168,rate:169},{code:'s3',old:170,rate:180}]),/List rate was changed by someone else/);
  for(const rate of [0,-1,1.234,'NaN',''])await assert.rejects(save('admin','CASH',[{code:'s3',old:172.5,rate}]),/above 0/);
  await assert.rejects(save('admin','CASH',[{code:'zz',old:null,rate:5}]),/not found/i);
  assert.equal(await list('CASH'),172.5);assert.equal(Number((await one('select rate r from lwb_rate_slab_rates where pack_id=$1 and code=$2',[P.CASH,g2])).r),168);assert.equal(await ledger(),n)});
test('same rate = no ledger entry',async()=>{const n=await ledger();assert.equal((await save('admin','CASH',[{code:'s3',old:172.5,rate:172.5}])).changed,0);assert.equal(await ledger(),n)});
test('ROI of a grade only on a pack that has ROI',async()=>{
  await assert.rejects(save('admin','CASH',[],[g1]),/no ROI/);await db.query('update lwb_rate_packs set roi=5 where id=$1',[P.CASH]);
  await save('admin','CASH',[],[g1]);assert.deepEqual((await db.query('select code from lwb_rate_slab_roi where pack_id=$1',[P.CASH])).rows,[{code:g1}]);
  await save('admin','CASH',[],[]);assert.equal((await db.query('select 1 from lwb_rate_slab_roi where pack_id=$1',[P.CASH])).rows.length,0)});
test('new pack: made, linked, in the ledger; bad values and a double name are refused',async()=>{
  await db.query("insert into sku_master(sku_name,category) values('NEW SKU','CSD')");const n=await ledger();
  const id=await add('head','  new   500ml ',24,300,20,null,'new sku');
  const p=await one('select * from lwb_rate_packs where id=$1',[id]);assert.equal(p.pack_name,'new 500ml');assert.equal(Number(p.gr),300);assert.equal(Number(p.mrp),20);assert.equal(Number(p.slab3_rate),0);
  assert.equal((await one("select pack_id from lwb_rate_pack_skus where sku_key='NEW SKU'")).pack_id,id);
  assert.deepEqual((await db.query('select field,value::float v from lwb_pack_terms where pack_id=$1 order by 1',[id])).rows,[{field:'gr',v:300},{field:'mrp',v:20}]);
  assert.equal(await ledger(),n+1);assert.equal(Number((await one("select landing l from lwb_sku_price_limits where sku_key='NEW SKU'")).l),297);   // GR − 1% MEPD
  await assert.rejects(add('admin','NEW 500ML',24,300,null,null,null),/already there/);await assert.rejects(add('admin','X',0,300,null,null,null),/pieces/);
  await assert.rejects(add('admin','X',24,0,null,null,null),/GR/);await assert.rejects(add('admin','X',24,300,null,null,'NO SUCH'),/SKU not found/);assert.equal(await ledger(),n+1)});
test('Salesman and guests can not; the ledger helper is not callable',async()=>{
  await assert.rejects(save('sales','CASH',[{code:'s3',old:172.5,rate:1}]),/Only Admin or Sales Head/);await assert.rejects(add('sales','X',24,300,null,null,null),/Only Admin or Sales Head/);
  await assert.rejects(run('admin',"select lwb_rate_ledger_add('x')"),/permission denied/);
  const g=await one("select has_function_privilege('anon','lwb_listing_rates_save(uuid,jsonb,text[])','execute') a,has_function_privilege('anon','lwb_rate_pack_new(text,numeric,numeric,numeric,numeric,text)','execute') b");assert.deepEqual(g,{a:false,b:false})});

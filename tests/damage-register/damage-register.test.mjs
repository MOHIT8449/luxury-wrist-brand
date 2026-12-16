import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_stock_transfer_setup.sql + lwb_damage_register_setup.sql on an empty PGlite database.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  godown:'00000000-0000-4000-8000-000000000003',acc:'00000000-0000-4000-8000-000000000004'};
const roles={admin:'admin',head:'manager',godown:'warehouse',acc:'accounts'};
const sku={thums:'10000000-0000-4000-8000-000000000001',sprite:'10000000-0000-4000-8000-000000000002'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
CREATE TABLE public.lwb_user_page_access(user_id uuid,extra text[]);
CREATE FUNCTION public.lwb_has_page(p text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM public.lwb_user_page_access a WHERE a.user_id=auth.uid() AND p=ANY(a.extra)) $$;
CREATE TABLE public.lwb_companies(id uuid primary key,name text);
CREATE TABLE public.sku_master(id uuid primary key,sku_name text,pcs_per_case int,is_active boolean default true,company_id uuid);
CREATE TABLE public.stock_now(sku_id uuid,saleable_pcs bigint,damaged_pcs bigint);
CREATE VIEW public.lwb_live_stock AS SELECT s.id AS sku_id,s.sku_name,s.pcs_per_case,coalesce(n.saleable_pcs,0) AS saleable_pcs,coalesce(n.damaged_pcs,0) AS damaged_pcs
  FROM public.sku_master s LEFT JOIN public.stock_now n ON n.sku_id=s.id;
GRANT SELECT ON public.lwb_live_stock TO authenticated;
CREATE TABLE public.lwb_goods_inward(id uuid primary key,received_date date,invoice_date date);
CREATE TABLE public.lwb_goods_inward_items(id bigserial primary key,inward_id uuid,sku_id uuid,cases int,pcs int,total_amount numeric);
CREATE TABLE public.orders(id uuid primary key,status text);
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,loaded_qty numeric);
CREATE TABLE public.dispatch_assignments(id bigserial primary key,order_id uuid,loading_completed_at timestamptz);
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k].toUpperCase(),'Name '+k]);
await db.query("insert into lwb_companies values('20000000-0000-4000-8000-000000000001','COCA-COLA')");
await db.query("insert into sku_master values($1,'250ML THUMSUP',24,true,'20000000-0000-4000-8000-000000000001'),($2,'600ML SPRITE',24,true,'20000000-0000-4000-8000-000000000001')",[sku.thums,sku.sprite]);
await db.query('insert into stock_now values($1,2400,0),($2,480,0)',[sku.thums,sku.sprite]);
await db.exec(await readFile(new URL('../../lwb_stock_transfer_setup.sql',import.meta.url),'utf8'));
// Columns later files add on live
await db.exec(`ALTER TABLE lwb_stock_moves ADD COLUMN IF NOT EXISTS inward_id uuid; ALTER TABLE lwb_stock_moves ADD COLUMN IF NOT EXISTS order_id uuid;
  ALTER TABLE lwb_stock_moves DROP CONSTRAINT IF EXISTS lwb_stock_moves_kind_check;
  ALTER TABLE lwb_stock_moves DROP CONSTRAINT IF EXISTS lwb_stock_moves_source_check;`);
const setup=await readFile(new URL('../../lwb_damage_register_setup.sql',import.meta.url),'utf8');
await db.exec(setup);await db.exec(setup); // safe to run again
// purchase-time damage (vehicle check) and a market return, as their own flows book them
await db.exec(`insert into lwb_goods_inward values('30000000-0000-4000-8000-000000000001',public.lwb_stx_today(),public.lwb_stx_today());
  insert into lwb_goods_inward_items(inward_id,sku_id,cases,pcs,total_amount) values('30000000-0000-4000-8000-000000000001','${sku.thums}',100,0,200000);
  insert into lwb_stock_moves(batch_id,kind,from_bucket,to_bucket,sku_id,sku_name,pcs_per_case,qty_pcs,requested_pcs,move_date,reason,status,requested_by,inward_id)
  values(gen_random_uuid(),'TRANSFER','SALEABLE','DAMAGE','${sku.thums}','250ML THUMSUP',24,48,48,public.lwb_stx_today(),'Purchase check','APPROVED','${ids.godown}','30000000-0000-4000-8000-000000000001');`);

async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const entry=async(who,p)=>{await as(who);return (await call('select lwb_dmg_entry($1) r',[p]))[0].r};
const close=async(who,p)=>{await as(who);return (await call('select lwb_dmg_close($1) r',[p]))[0].r};
const decide=async(who,idList)=>{await as(who);return (await call('select lwb_stx_decide($1,$2,null,null) n',[idList,'APPROVE']))[0].n};
const board=async(who='admin')=>{await as(who);return (await call('select lwb_dmg_board(null,null) b'))[0].b};
const live=async()=>{await as('acc');return Object.fromEntries((await call('select sku_id,saleable_pcs::int s,damaged_pcs::int d from lwb_live_stock')).map(r=>[r.sku_id,r]))};
const pool=(b,src,bucket,id)=>b.skus.find(r=>r.src===src&&r.bucket===bucket&&r.sku_id===id);

test('godown leakage entry waits for Sales Head, then shows as in-house to destroy', async()=>{
  const r=await entry('godown',{type:'LEAKAGE',lines:[{sku_id:sku.thums,cases:1,pcs:2}]});
  let b=await board();
  assert.equal(b.pending.length,1);assert.equal(b.pending[0].src,'INHOUSE');assert.equal(b.pending[0].can_decide,true);
  assert.equal((await live())[sku.thums].s,2400-48); // purchase damage already out
  await decide('head',r.ids.map(Number));
  assert.equal((await live())[sku.thums].s,2400-48-26);
  b=await board();
  const p=pool(b,'INHOUSE','LEAKAGE',sku.thums);
  assert.equal(p.route,'DESTROY');assert.equal(Number(p.bal_pcs),26);assert.equal(Number(p.in_today),26);
  assert.equal(pool(b,'PURCHASE','DAMAGE',sku.thums).route,'CLAIM');
});

test('routes are enforced: purchase damage is claimed, not destroyed; destroy needs a witness', async()=>{
  await assert.rejects(close('godown',{action:'DESTROY',src:'PURCHASE',bucket:'DAMAGE',witness:'X',lines:[{sku_id:sku.thums,cases:1}]}),/must go to claim/);
  await assert.rejects(close('godown',{action:'DESTROY',src:'INHOUSE',bucket:'LEAKAGE',lines:[{sku_id:sku.thums,pcs:2}]}),/witness/);
  // cannot destroy more than in-house holds, even though the Leakage bucket is shared
  await assert.rejects(close('godown',{action:'DESTROY',src:'INHOUSE',bucket:'LEAKAGE',witness:'Raju',lines:[{sku_id:sku.thums,cases:2}]}),/only 1 CS 2 PCS left/);
  const c=await close('godown',{action:'CLAIM',src:'PURCHASE',bucket:'DAMAGE',lines:[{sku_id:sku.thums,cases:2}]});
  await decide('admin',c.ids.map(Number));
  const b=await board();
  const p=pool(b,'PURCHASE','DAMAGE',sku.thums);
  assert.equal(Number(p.bal_pcs),0);assert.equal(Number(p.claimed_all),48);
  assert.equal(b.allowance[0].company,'COCA-COLA');assert.equal(Number(b.allowance[0].purchase),200000);
});

test('loose packing: out of saleable, repack back after approval; audit does not count waiting stock', async()=>{
  const r=await entry('godown',{type:'LOOSE',lines:[{sku_id:sku.sprite,pcs:37}]});
  // waiting: night audit expects 480 - 37
  await as('admin');
  assert.equal(Number((await db.query('select lwb_stx_audit_pending($1) n',[sku.sprite])).rows[0].n),37);
  await decide('head',r.ids.map(Number));
  assert.equal((await live())[sku.sprite].s,443);
  assert.equal((await live())[sku.sprite].d,37);
  const rp=await close('godown',{action:'REPACK',src:'INHOUSE',bucket:'LOOSE',lines:[{sku_id:sku.sprite,cases:1}]});
  await decide('head',rp.ids.map(Number));
  assert.equal((await live())[sku.sprite].s,467);
  const p=pool(await board(),'INHOUSE','LOOSE',sku.sprite);
  assert.equal(p.route,'REPACK');assert.equal(Number(p.bal_pcs),13);assert.equal(Number(p.repacked_all),24);
});

test('night audit: Godown Manager counts blind, must count every SKU with stock, locked after submit', async()=>{
  await as('godown');
  const sheet=await call('select * from lwb_stx_audit_sheet(null)');
  assert.ok(sheet.every(r=>r.system_pcs===null));
  await assert.rejects(call('select lwb_stx_audit_save2(null,$1,true,null)',[[{sku_id:sku.thums,physical_pcs:'100'}]]),/Count every SKU before submitting. 1 left: 600ML SPRITE/);
  const v=(await call('select lwb_stx_audit_save2(null,$1,true,null) v',[[{sku_id:sku.thums,physical_pcs:'2300'},{sku_id:sku.sprite,physical_pcs:'467'}]]))[0].v;
  assert.equal(v.submitted,true);
  await assert.rejects(call('select lwb_stx_audit_save2(null,$1,false,null)',[[{sku_id:sku.sprite,physical_pcs:'1'}]]),/already submitted/);
  const after=await call('select * from lwb_stx_audit_sheet(null)');
  assert.ok(after.some(r=>r.system_pcs!==null)); // shown after submit
  await as('head');
  assert.ok((await call('select * from lwb_stx_audit_sheet(null)')).some(r=>r.system_pcs!==null));
});

test('accounts and others cannot enter', async()=>{
  await assert.rejects(entry('acc',{type:'DAMAGE',lines:[{sku_id:sku.thums,pcs:1}]}),/Only Godown Manager/);
  const b=await board('acc');assert.equal(b.can_enter,false);
});

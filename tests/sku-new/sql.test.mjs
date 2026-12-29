import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_sku_new_ok_setup.sql on an empty PGlite database with the live rules of sku_master.
const U=n=>'00000000-0000-4000-8000-00000000000'+n;
const ids={admin:U(1),head:U(2),head2:U(3),acc:U(4),sales:U(5),off:U(6),none:''};
const C1='c0000000-0000-4000-8000-000000000001',C2='c0000000-0000-4000-8000-000000000002',P1='b0000000-0000-4000-8000-000000000001';
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE FUNCTION lwb_active_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT lower(btrim(role)) FROM public.user_profiles WHERE id=auth.uid() AND active IS TRUE $$;
CREATE FUNCTION lwb_role_in(p text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT coalesce(public.lwb_active_role()=ANY(p),false) $$;
CREATE FUNCTION lwb_rate_editor() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT public.lwb_role_in(ARRAY['admin','manager']) $$;
CREATE TABLE lwb_companies(id uuid primary key,name text,pack_unit text);
CREATE TABLE lwb_user_companies(user_id uuid,company_id uuid);
CREATE FUNCTION lwb_my_companies() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT array_agg(company_id) FROM public.lwb_user_companies WHERE user_id=auth.uid() $$;
CREATE TABLE sku_master(id uuid default gen_random_uuid() primary key,sku_name text not null unique,pcs_per_case int not null,is_active boolean default true,category text,company_id uuid,pack_unit text,mrp_per_case numeric);
CREATE TABLE lwb_rate_packs(id uuid primary key,pack_name text,case_config numeric,active boolean,sort_no int,slab3_rate numeric);
CREATE TABLE lwb_rate_pack_skus(sku_key text primary key,pack_id uuid,updated_at timestamptz,updated_by uuid);
CREATE TABLE erp_notifications(id uuid default gen_random_uuid() primary key,user_id uuid,title text not null,message text not null,notification_type text,ref_type text,ref_id text,is_read boolean default false,created_at timestamptz default now());
ALTER TABLE sku_master ENABLE ROW LEVEL SECURITY;
CREATE POLICY a ON sku_master FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY lwb_write_role_insert ON sku_master AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (lwb_role_in(ARRAY['admin','manager']));
CREATE POLICY lwb_write_role_update ON sku_master AS RESTRICTIVE FOR UPDATE TO authenticated USING (lwb_role_in(ARRAY['admin','manager']));
CREATE POLICY lwb_write_role_delete ON sku_master AS RESTRICTIVE FOR DELETE TO authenticated USING (lwb_role_in(ARRAY['admin']));
GRANT USAGE ON SCHEMA public,auth TO authenticated,anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON sku_master TO authenticated;
INSERT INTO lwb_companies VALUES('${C1}','COCA-COLA','CASE'),('${C2}','RAJNIGANDHA','BOX');
INSERT INTO lwb_rate_packs VALUES('${P1}','250ML CSD',24,true,1,190);
INSERT INTO sku_master(sku_name,pcs_per_case) VALUES('OLD SKU',24);`);
for(const [k,name,role,on] of [['admin','MOHIT','ADMIN',true],['head','HEAD ONE','manager',true],['head2','HEAD TWO','manager',true],['acc','ACCOUNTS','accounts',true],['sales','SALES','sales',true],['off','OLD HEAD','manager',false]])
  await db.query('insert into user_profiles values($1,$2,$3,$4)',[ids[k],name,role,on]);
const sql=await readFile(new URL('../../lwb_sku_new_ok_setup.sql',import.meta.url),'utf8');
await db.exec(sql);await db.exec(sql); // safe to run again

async function as(who,q,args=[]){
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);
  await db.exec('SET ROLE '+(who==='none'?'anon':'authenticated'));
  try{const r=await db.query(q,args);return {rows:r.rows,n:r.affectedRows}}finally{await db.exec('RESET ROLE')}
}
const add=(who,name,co=C1)=>as(who,'insert into sku_master(sku_name,pcs_per_case,company_id) values($1,24,$2)',[name,co]);
const val=async(who,q,a)=>Object.values((await as(who,q,a)).rows[0])[0];
const pending=who=>val(who,'select lwb_sku_new_pending()');
const bells=async who=>(await db.query("select * from erp_notifications where user_id=$1 and notification_type='SKU_NEW' order by created_at",[ids[who]])).rows;
const idOf=async n=>(await db.query('select id from sku_master where sku_name=$1',[n])).rows[0].id;

test('Accounts adds a SKU but cannot change or delete one; Salesman and an inactive login cannot add',async()=>{
  await add('acc','250ML NEW');
  assert.equal((await as('acc',"update sku_master set sku_name='X' where sku_name='250ML NEW'")).n,0);
  assert.equal((await as('acc',"delete from sku_master where sku_name='250ML NEW'")).n,0);
  for(const w of ['sales','off'])await assert.rejects(add(w,'Z '+w),/row-level security/);
});
test('Admin and every active Sales Head get one bell and one SKU to OK; nobody is asked for old SKUs',async()=>{
  for(const w of ['admin','head','head2']){
    const b=await bells(w);assert.equal(b.length,1,w);assert.match(b[0].message,/^250ML NEW · COCA-COLA\. Added by ACCOUNTS\. Press OK/);
    assert.deepEqual((await pending(w)).map(x=>[x.sku,x.by,x.unit]),[['250ML NEW','ACCOUNTS','CASE']]);
  }
  for(const w of ['acc','sales','off'])assert.equal((await bells(w)).length,0,w);
  assert.deepEqual(await pending('acc'),[]);
});
test('Accounts links only the SKU it just added, once, and sees pack names without a rate',async()=>{
  const link=(w,n,p=P1)=>as(w,'select lwb_link_rate_skus($1::jsonb)',[JSON.stringify([{sku_name:n,pack_id:p}])]);
  assert.deepEqual(Object.keys((await as('acc','select * from lwb_sku_pack_names()')).rows[0]),['id','pack_name','case_config','active']);
  assert.equal((await as('sales','select * from lwb_sku_pack_names()')).rows.length,0);
  await link('acc','250ml new');assert.equal((await pending('admin'))[0].pack,'250ML CSD');
  await assert.rejects(link('acc','250ML NEW'),/just added/);
  await assert.rejects(link('acc','250ML NEW',null),/just added/);
  await assert.rejects(link('acc','OLD SKU'),/just added/);
  await assert.rejects(link('sales','OLD SKU'),/Only an active Admin/);
  await link('head','OLD SKU');await link('head','OLD SKU',null);
});
test('OK is recorded per person; reading the bell is not an OK; the first time stays',async()=>{
  const id=await idOf('250ML NEW');
  await db.query('update erp_notifications set is_read=true where user_id=$1',[ids.head2]);
  assert.equal((await pending('head2')).length,1);
  assert.equal(await val('admin','select lwb_sku_new_mark_ok($1)',[[id]]),1);
  assert.equal(await val('admin','select lwb_sku_new_mark_ok($1)',[[id]]),0);
  assert.equal((await bells('admin'))[0].is_read,true);assert.equal((await pending('admin')).length,0);
  assert.equal((await pending('head')).length,1);
  for(const w of ['acc','sales','off'])await assert.rejects(as(w,'select lwb_sku_new_mark_ok($1)',[[id]]),/Only Admin/);
  const l=await val('acc','select lwb_sku_new_list()');
  assert.deepEqual(l[0].oks.map(o=>[o.name,!!o.ok_at]),[['MOHIT',true],['HEAD ONE',false],['HEAD TWO',false]]);
  await assert.rejects(as('sales','select lwb_sku_new_list()'),/Not allowed/);
});
test('added by the Admin: he is not asked; several SKUs in a row are one bell',async()=>{
  await add('admin','BULK 1');await add('admin','BULK 2');
  assert.equal((await pending('admin')).length,0);
  assert.equal((await pending('head')).length,3);
  const b=await bells('head');assert.equal(b.length,1);assert.match(b[0].message,/^3 new SKUs · last: BULK 2/);
});
test('a Sales Head of one brand is asked only for that brand',async()=>{
  await db.query('insert into lwb_user_companies values($1,$2)',[ids.head2,C2]);
  const n=(await pending('head2')).length;
  await add('acc','COKE ONLY',C1);assert.equal((await pending('head2')).length,n);
  await add('acc','RG NEW',C2);assert.equal((await pending('head2')).length,n+1);
});
test('a failing bell never stops the SKU',async()=>{
  await db.exec("alter table erp_notifications add constraint no check (message not like '%FAIL%') not valid; update erp_notifications set is_read=true");
  await add('acc','FAIL SKU');assert.ok((await pending('admin')).some(x=>x.sku==='FAIL SKU'));
});
test('tables are closed and a visitor who is not signed in gets nothing',async()=>{
  for(const t of ['lwb_sku_new','lwb_sku_new_ok'])await assert.rejects(as('admin','select * from '+t),/permission denied/);
  for(const f of ['lwb_sku_new_pending()','lwb_sku_new_list()','lwb_sku_pack_names()',"lwb_link_rate_skus('[]')"])await assert.rejects(as('none','select '+f),/permission denied/);
});

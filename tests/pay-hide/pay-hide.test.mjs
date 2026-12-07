import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

// lwb_maintenance_mode_setup.sql then lwb_pay_hide_setup.sql on an empty PGlite database shaped like Supabase.
const ids={admin:'00000000-0000-4000-8000-000000000001',admin2:'00000000-0000-4000-8000-000000000002',
  acc:'00000000-0000-4000-8000-000000000003',sm:'00000000-0000-4000-8000-000000000004'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean,mobile text);
CREATE FUNCTION public.lwb_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active AND lower(btrim(p.role))='admin') $$;
GRANT EXECUTE ON FUNCTION public.lwb_is_admin() TO authenticated;
CREATE TABLE public.orders(id serial primary key,name text);
CREATE TABLE public.lwb_acc_entries(id serial primary key,amount numeric);
CREATE TABLE storage.objects(id serial primary key,bucket_id text,name text);
CREATE TABLE public.erp_notifications(id serial primary key,user_id uuid,title text,notification_type text);
ALTER TABLE public.erp_notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY open_all ON public.erp_notifications FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE PUBLICATION supabase_realtime FOR TABLE public.erp_notifications;
GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
INSERT INTO public.user_profiles VALUES
  ('${ids.admin2}','Ravi Admin','admin',true,'9000000002'),('${ids.admin}','MOHIT VAGHELA','admin',true,'+91 98250 12345'),
  ('${ids.acc}','Yogesh','accounts',true,null),('${ids.sm}','Harsh','sales',true,null);
INSERT INTO public.orders(name) VALUES ('PO1'),('PO2');
INSERT INTO public.lwb_acc_entries(amount) VALUES (100);
INSERT INTO public.erp_notifications(title,notification_type) VALUES ('PO approved','ORDER_APPROVED'),('Cash handover waiting','ACC_CASH_HANDOVER'),('Cheque due','ACC_CHEQUE_REMINDER');
`);
const read=async f=>(await readFile(new URL('../../'+f,import.meta.url),'utf8')).replace(/^NOTIFY .*$/gm,'');
await db.exec(await read('lwb_maintenance_mode_setup.sql'));
const sql=await read('lwb_pay_hide_setup.sql');
await db.exec(sql);
await db.exec(sql); // safe to run again

async function as(who,stmt,path='/orders',params=[]){
  await db.exec('BEGIN');
  try{
    await db.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.path',$2,true), set_config('request.method','POST',true)",[ids[who]||'',path]);
    await db.exec('SET LOCAL ROLE '+(who==='service'?'service_role':'authenticated'));
    await db.query('select public.lwb_maintenance_gate()');
    const r=await db.query(stmt,params);await db.exec('COMMIT');return {ok:true,rows:r.rows};
  }catch(e){await db.exec('ROLLBACK');return {ok:false,error:e.message,code:e.code};}
}
const sha=t=>createHash('sha256').update(t).digest('hex');
// What the Edge Function lwb-pay-hide-otp does after sending the WhatsApp message.
const giveOtp=code=>db.query("update public.lwb_pay_hide set otp_hash=$1, otp_expires=now()+interval '5 minutes', otp_tries=0 where id=1",[sha('payhide:'+code)]);
const set=(who,word,code,on,nw=null)=>as(who,'select public.lwb_pay_hide_set($1,$2,$3,$4) r','/rpc/lwb_pay_hide_set',[word,code,on,nw]);

test('owner = main Admin (Mohit), OFF at start, everyone reads payments',async()=>{
  const o=await db.query('select owner_id from public.lwb_pay_hide');
  assert.equal(o.rows[0].owner_id,ids.admin);
  assert.equal((await as('acc','select * from lwb_acc_entries','/lwb_acc_entries')).rows.length,1);
  assert.equal((await as('sm','select public.lwb_pay_hide_state() s','/rpc/lwb_pay_hide_state')).rows[0].s.hidden,false);
});

test('first setup: no code word yet, Admin only, needs OTP + a new code word',async()=>{
  assert.equal((await as('admin','select public.lwb_pay_hide_state() s','/rpc/lwb_pay_hide_state')).rows[0].s.setup,true);
  assert.equal((await as('acc','select public.lwb_pay_hide_state() s','/rpc/lwb_pay_hide_state')).rows[0].s.setup,false);
  const info=await as('admin','select public.lwb_pay_hide_info(null) i','/rpc/lwb_pay_hide_info');
  assert.equal(info.rows[0].i.word_set,false);assert.equal(info.rows[0].i.to,'******2345');
  assert.equal((await as('acc','select public.lwb_pay_hide_info(null) i','/rpc/lwb_pay_hide_info')).ok,false);
  await giveOtp('111111');
  assert.match((await set('admin',null,'111111',true)).error,/Set a code word/);
  assert.match((await set('admin',null,'111111',true,'ab')).error,/4 to 40/);
  const r=await set('admin',null,'111111',null,'Zebra91');
  assert.equal(r.rows[0].r.ok,true);assert.equal(r.rows[0].r.hidden,false);
  assert.equal((await as('admin','select public.lwb_pay_hide_state() s','/rpc/lwb_pay_hide_state')).rows[0].s.setup,false);
  // OTP used once only
  assert.match((await set('admin','zebra91','111111',true)).error,/expired/);
});

test('code word: right one opens, wrong one does not, non-Admin never',async()=>{
  assert.equal((await as('admin',"select public.lwb_pay_hide_word_ok(' ZEBRA91 ') ok",'/rpc/lwb_pay_hide_word_ok')).rows[0].ok,true);
  assert.equal((await as('admin',"select public.lwb_pay_hide_word_ok('zebra') ok",'/rpc/lwb_pay_hide_word_ok')).rows[0].ok,false);
  assert.equal((await as('acc',"select public.lwb_pay_hide_word_ok('zebra91') ok",'/rpc/lwb_pay_hide_word_ok')).rows[0].ok,false);
  assert.equal((await as('admin',"select public.lwb_pay_hide_info('nope') i",'/rpc/lwb_pay_hide_info')).rows[0].i.ok,false);
  assert.equal((await as('admin',"select public.lwb_pay_hide_info('zebra91') i",'/rpc/lwb_pay_hide_info')).rows[0].i.ok,true);
});

test('wrong OTP counted, 5 wrong = new OTP needed',async()=>{
  await giveOtp('222222');
  for(let i=0;i<5;i++)assert.equal((await set('admin','zebra91','999999',true)).rows[0].r.ok,false);
  assert.match((await set('admin','zebra91','222222',true)).error,/Too many/);
});

test('ON: payment tables + RPCs refused for everyone (Admin too), PO flow works',async()=>{
  await giveOtp('333333');
  assert.equal((await set('admin','zebra91','333333',true)).rows[0].r.hidden,true);
  for(const who of ['admin','admin2','acc','sm']){
    const r=await as(who,'select * from lwb_acc_entries','/lwb_acc_entries');
    assert.equal(r.ok,false);assert.equal(r.code,'PT404');
    assert.equal((await as(who,'select 1','/rpc/lwb_sales_outstanding')).code,'PT404');
    assert.equal((await as(who,'select 1','/rpc/lwb_party_ledger_bal')).code,'PT404');
    assert.equal((await as(who,'select 1','/rpc/lwb_cashbook_load')).code,'PT404');
    assert.equal((await as(who,'select * from orders','/orders')).rows.length,2);
    assert.equal((await as(who,'select 1 x','/rpc/lwb_po_approval_summary')).ok,true);
    assert.equal((await as(who,'select public.lwb_pay_hide_state() s','/rpc/lwb_pay_hide_state')).rows[0].s.hidden,true);
  }
  // payment bells hidden, order bells stay; error says nothing about payments
  assert.deepEqual((await as('acc','select title from erp_notifications order by id','/erp_notifications')).rows.map(x=>x.title),['PO approved']);
  assert.equal((await as('acc','select 1','/rpc/lwb_acc_dashboard')).error,'Not found');
  // Edge Functions (service role) are not stopped
  assert.equal((await as('service','select 1','/lwb_acc_entries')).ok,true);
});

test('another Admin with the word still needs the owner OTP; OFF opens everything',async()=>{
  assert.match((await set('admin2','zebra91','',false)).error,/expired/);
  await giveOtp('444444');
  assert.equal((await set('admin2','zebra91','444444',false)).rows[0].r.hidden,false);
  assert.equal((await as('acc','select * from lwb_acc_entries','/lwb_acc_entries')).rows.length,1);
  assert.equal((await as('acc','select * from erp_notifications','/erp_notifications')).rows.length,3);
  const log=(await as('admin',"select public.lwb_pay_hide_info('zebra91') i",'/rpc/lwb_pay_hide_info')).rows[0].i.log;
  assert.deepEqual(log.map(x=>x.action),['Payments shown (OFF)','Payments hidden (ON)','Code word set']);
});

test('Maintenance still works through the same hook',async()=>{
  await as('admin','select public.lwb_set_maintenance(true,null)','/rpc/lwb_set_maintenance');
  assert.equal((await as('sm','select * from orders','/orders')).code,'PT423');
  assert.equal((await as('admin','select * from orders','/orders')).ok,true);
  await as('admin','select public.lwb_set_maintenance(false,null)','/rpc/lwb_set_maintenance');
  assert.equal((await as('sm','select * from orders','/orders')).ok,true);
});

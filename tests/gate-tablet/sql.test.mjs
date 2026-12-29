import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

// lwb_gate_tablet_setup.sql on a small Supabase-shaped database, with the real Gate Pass duty functions and the real
// pre-request hook (no live database). A call runs as PostgREST does it: role, claims, hook, then the statement.
const U=n=>'00000000-0000-4000-8000-00000000000'+n,S=n=>'11111111-1111-4111-8111-11111111111'+n;
const admin=U(1),head=U(2),dhruv=U(3),harsh=U(4),nomob=U(5),acc=U(6);
const db=new PGlite({extensions:{pgcrypto}});
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto SCHEMA extensions;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
CREATE TABLE auth.sessions(id uuid primary key);
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean,mobile text);
INSERT INTO public.user_profiles VALUES ('${admin}','MOHIT','admin',true,'9000000001'),('${head}','NADIM','manager',true,null),('${dhruv}','DHRUV TRIVEDI','warehouse',true,'+91 98250 01234'),
  ('${harsh}','HARSH GAJERA','warehouse',true,'9825005678'),('${nomob}','PRAKASH BHATT','warehouse',true,null),('${acc}','YOGESH','accounts',true,'9825009999');
CREATE TABLE public.erp_notifications(id serial primary key,user_id uuid,title text,message text,notification_type text,ref_type text,ref_id text,is_read boolean default false);
CREATE TABLE public.orders(id serial primary key);
CREATE FUNCTION public.lwb_view_as_mode() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'none' $$;
CREATE FUNCTION public.lwb_login_otp_ok() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.lwb_punch_blocked() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.lwb_maintenance_on() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.lwb_pay_hide_blocks(text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
GRANT SELECT ON public.orders, public.user_profiles TO authenticated;`);
const gp=await read('lwb_gate_pass_setup.sql');
await db.exec(gp.slice(0,gp.indexOf('-- ---------- 1. Out for delivery at the gate'))+'\nCOMMIT;');
await db.exec((await read('lwb_mpin_setup.sql')).match(/CREATE OR REPLACE FUNCTION public\.lwb_mpin_weak[\s\S]*?\$fn\$;/)[0]);
await db.exec((await read('lwb_punch_login_setup.sql')).match(/CREATE OR REPLACE FUNCTION public\.lwb_maintenance_gate\(\)[\s\S]*?\n\$function\$;/)[0]);
const sql=await read('lwb_gate_tablet_setup.sql');
await db.exec(sql);await db.exec(sql); // safe to run again

// Every call as on a new connection: plpgsql then plans each line again. An unfilled record fails only on that first run,
// and one shared test connection hid it (Tablet box, 29 Dec 2026).
const fresh=()=>db.exec(`DO $$ DECLARE f regprocedure; BEGIN FOR f IN SELECT oid FROM pg_proc WHERE proname LIKE 'lwb_gate_tablet%' LOOP EXECUTE format('ALTER FUNCTION %s COST 100',f); END LOOP; END $$`);
async function api(role,who,sid,stmt,params=[],path='/rpc/'+(stmt.match(/select (?:public\.)?(\w+)\(/)||[])[1],method='POST'){
  await fresh();await db.exec('BEGIN');
  try{
    await db.query("select set_config('request.jwt.claims',$1,true),set_config('request.path',$2,true),set_config('request.method',$3,true)",[JSON.stringify(who?{sub:who,session_id:sid}:{}),path,method]);
    await db.exec('SET LOCAL ROLE '+role);
    if(role!=='service_role')await db.query('select public.lwb_maintenance_gate()');
    const r=await db.query(stmt,params);await db.exec('COMMIT');return {rows:r.rows,v:r.rows[0]&&Object.values(r.rows[0])[0]};
  }catch(e){await db.exec('ROLLBACK');return {error:e.message,code:e.code}}
}
let key='';
const h=(user,code)=>createHash('sha256').update(key+':'+user+':'+code).digest('hex');
const tab=(f,...a)=>api('anon',null,null,`select lwb_gate_tablet_${f}(${['$1',...a.map((_,i)=>'$'+(i+2))].join(',')})`,[key,...a]);
const srv=(f,...a)=>api('service_role',null,null,`select lwb_gate_tablet_${f}(${['$1',...a.map((_,i)=>'$'+(i+2))].join(',')})`,[key,...a]);
const adm=(who,what)=>api('authenticated',who,S(9),'select lwb_gate_tablet_admin($1)',[what]);
const own=(who,sid,stmt,p,path,m)=>api('authenticated',who,sid,stmt,p,path,m);
const state=async()=>(await tab('state')).v;
const otpIn=async(user,sid,code='123456',newPin=false)=>{await db.exec("update lwb_gate_tablet_otp set sent_at=now()-interval '1 minute'");
  assert.ok((await srv('otp_put',user,false,h(user,code))).v.mobile);const c=(await srv('check',user,h(user,code))).v;assert.equal(c.ok,true,c.error);
  await db.query('insert into auth.sessions values($1)',[sid]);return srv('open',user,sid,c.how,newPin)};
const can=(who,sid)=>own(who,sid,'select lwb_gate_holder()',[],'/rest/v1/rpc/lwb_gate_board').then(r=>r.error||'ok');
await db.exec('grant execute on function lwb_gate_holder() to authenticated');

test('add the tablet: only Admin, 8-digit code once, wrong codes counted',async()=>{
  assert.match((await adm(acc,null)).error,/Admin \/ Sales Head only/);assert.match((await adm(dhruv,null)).error,/only/);
  assert.match((await adm(head,'ADD')).error,/Only Admin/);
  for(const [w,a] of [[admin,true],[head,false]]){const n=await adm(w,null);assert.equal(n.error,undefined);assert.equal(n.v.added,false);assert.equal(n.v.admin,a);assert.equal(n.v.open,null)}
  assert.equal((await state()).gone,true);
  const d=(await adm(admin,'ADD')).v;assert.match(d.code,/^\d{8}$/);assert.equal(d.added,false);
  assert.match((await api('anon',null,null,'select lwb_gate_tablet_pair($1)',['00000000'])).v.error,/Wrong code/);
  const p=(await api('anon',null,null,'select lwb_gate_tablet_pair($1)',[d.code])).v;assert.match(p.key,/^[0-9a-f]{64}$/);key=p.key;
  assert.match((await api('anon',null,null,'select lwb_gate_tablet_pair($1)',[d.code])).v.error,/No tablet is being added/);
  assert.match((await adm(admin,'ADD')).error,/already added/);
  assert.equal((await db.query('select key_hash from lwb_gate_tablet')).rows[0].key_hash.includes(key),false,'only a hash is kept');
  const s=await state();assert.equal(s.target,null);assert.deepEqual(s.people.map(x=>[x.name,x.end]),[['DHRUV TRIVEDI','1234'],['HARSH GAJERA','5678'],['PRAKASH BHATT',null]]);
});
test('nobody else can call the inside functions',async()=>{
  for(const r of ['anon','authenticated'])for(const f of ['otp_put($1,null,false,null)','check($1,null,null)','open($1,null,null,null,false)','end(1,false)','otp_fail($1)','of($1)'])
    assert.match((await api(r,r==='anon'?null:admin,S(9),'select lwb_gate_tablet_'+f,f.includes('$1')?[key]:[])).error,/permission denied/,r+' '+f);
  assert.match((await api('anon',null,null,'select * from lwb_gate_tablet_otp',[],'/lwb_gate_tablet_otp')).error,/permission denied/);
});
test('assigned: OTP by itself once, only to that person, limits, right code opens his login',async()=>{
  await own(admin,S(9),'select lwb_gate_assign($1)',[dhruv]);
  const s=await state();assert.equal(s.target.name,'DHRUV TRIVEDI');assert.equal(s.target.by,'MOHIT');assert.equal(s.target.auto,false);assert.equal(s.people,null);
  assert.match((await srv('otp_put',harsh,false,'x')).v.error,/DHRUV TRIVEDI has Gate Pass now/);
  assert.equal((await srv('otp_put',dhruv,true,h(dhruv,'111222'))).v.mobile,'9825001234');
  assert.equal((await srv('otp_put',dhruv,true,'y')).v.skip,true,'by itself only once');
  assert.equal((await srv('otp_put',dhruv,false,'y')).v.skip,true,'45 seconds');
  assert.equal((await state()).target.auto,true);
  for(let i=0;i<5;i++)assert.match((await srv('check',dhruv,h(dhruv,'000000'))).v.error,/Wrong OTP/);
  assert.match((await srv('check',dhruv,h(dhruv,'111222'))).v.error,/Too many wrong/);
  assert.equal((await otpIn(dhruv,S(1))).error,undefined);
  assert.match((await srv('check',dhruv,h(dhruv,'123456'))).v.error,/expired/,'a code works once');
  const o=(await state()).open;assert.equal(o.session,S(1));assert.equal(o.pin,false);assert.equal(o.locked,false);
  await db.exec("update lwb_gate_tablet_otp set send_count=12,sent_at=now()-interval '1 minute'");
  assert.match((await srv('otp_put',dhruv,false,'z')).v.error,/Too many OTPs/);await db.exec('update lwb_gate_tablet_otp set send_count=0');
});
test('that login does only Gate Pass work; his own phone is not touched',async()=>{
  assert.equal(await can(dhruv,S(1)),'ok');
  const no=await own(dhruv,S(1),'select * from orders',[],'/rest/v1/orders','GET');assert.match(no.error,/only Gate Pass work/);assert.equal(no.code,'PT403');
  for(const p of ['/rest/v1/rpc/lwb_save_order','/rest/v1/rpc/lwb_gate_cash_decide','/rest/v1/rpc/lwb_task_update'])assert.match((await own(dhruv,S(1),'select 1',[],p)).error,/only Gate Pass work/,p);
  // Returns: entry yes, verify no (29 Dec 2026).
  for(const p of ['lwb_gate_return_add','lwb_gate_pallet_in_add','lwb_gate_pallet_board'])assert.equal((await own(dhruv,S(1),'select 1',[],'/rest/v1/rpc/'+p)).error,undefined,p);
  for(const p of ['lwb_gate_return_verify','lwb_return_verify','lwb_gate_pallet_in_verify'])assert.match((await own(dhruv,S(1),'select 1',[],'/rest/v1/rpc/'+p)).error,/only Gate Pass work/,p);
  assert.match((await own(dhruv,S(1),'select 1',[],'/rest/v1/user_profiles','PATCH')).error,/only Gate Pass/);
  assert.equal((await own(dhruv,S(1),'select 1',[],'/rest/v1/user_profiles','GET')).error,undefined);
  assert.equal((await own(dhruv,S(7),'select * from orders',[],'/rest/v1/orders','GET')).error,undefined);
});
test('PIN: chosen once, opens the locked tablet, 5 wrong tries need a new OTP',async()=>{
  assert.match((await tab('pin','1234')).v.error,/too easy/);assert.equal((await tab('pin','2580')).v.set,true);
  assert.equal((await tab('lock')).v,true);assert.match(await can(dhruv,S(1)),/locked/);
  assert.match((await tab('pin','1111')).v.error,/Wrong PIN. 4 tries left/);assert.equal((await tab('pin','2580')).v.ok,true);assert.equal(await can(dhruv,S(1)),'ok');
  await tab('lock');for(let i=0;i<4;i++)await tab('pin','9999');
  assert.equal((await tab('pin','9999')).v.ended,true);assert.match(await can(dhruv,S(1)),/has ended/);
  assert.equal((await db.query('select count(*)::int n from auth.sessions')).rows[0].n,0,'the login itself is gone');
  assert.equal((await tab('pin','2580')).v.ended,true);
  assert.equal((await otpIn(dhruv,S(2))).error,undefined);assert.equal((await tab('pin','2580')).v.set,true);
});
test('handover: locks, OTP to the next one, old holder stays till then, cancel needs his PIN',async()=>{
  assert.equal((await own(dhruv,S(2),'select lwb_gate_handover($1)',[harsh])).error,undefined);
  assert.match(await can(dhruv,S(2)),/locked/);
  let s=await state();assert.equal(s.target.name,'HARSH GAJERA');assert.equal(s.target.from,'DHRUV TRIVEDI');assert.equal(s.target.auto,false);
  assert.equal((await tab('pin','2580')).v.ended,true,'no PIN while a handover waits');
  assert.equal((await db.query('select lwb_gate_name(lwb_gate_holder()) n')).rows[0].n,'DHRUV TRIVEDI');
  assert.equal((await tab('cancel')).v.ok,true);assert.match(await can(dhruv,S(2)),/locked/);
  assert.equal((await tab('pin','2580')).v.ok,true);assert.equal(await can(dhruv,S(2)),'ok');
  await own(dhruv,S(2),'select lwb_gate_handover($1)',[harsh]);
  assert.equal((await otpIn(harsh,S(3))).error,undefined);
  assert.equal((await db.query('select lwb_gate_name(lwb_gate_holder()) n')).rows[0].n,'HARSH GAJERA');
  assert.equal(await can(harsh,S(3)),'ok');assert.match(await can(dhruv,S(2)),/has ended/);
  assert.equal((await db.query("select by_user u from lwb_gate_log where kind='DUTY' order by id desc limit 1")).rows[0].u,harsh,'written under the person');
});
test('Admin gives it to another: the open login stops at once; no mobile = Admin opens without OTP',async()=>{
  await own(admin,S(9),'select lwb_gate_assign($1)',[nomob]);assert.match(await can(harsh,S(3)),/has ended/);
  assert.match((await srv('otp_put',nomob,true,'x')).v.error,/No mobile number/);
  assert.match((await srv('check',nomob,null)).v.error,/Not opened by Admin/);
  assert.equal((await tab('ask',nomob)).v.ok,true);await tab('ask',nomob);
  assert.equal((await db.query("select count(*)::int n from erp_notifications where notification_type='GATE_TABLET'")).rows[0].n,2,'Admin and Sales Head, once');
  let d=(await adm(head,null)).v;assert.equal(d.asked,true);assert.equal(d.waits,'PRAKASH BHATT');assert.equal(d.admin,false);
  d=(await adm(head,'OPEN')).v;assert.equal(d.allowed,true);assert.equal((await state()).ask.ok,true);
  const c=(await srv('check',nomob,null)).v;assert.match(c.how,/Opened by NADIM/);assert.match((await srv('check',nomob,null)).v.error,/Not opened/);
  assert.equal((await srv('open',nomob,S(4),c.how,false)).error,undefined);assert.equal(await can(nomob,S(4)),'ok');
  assert.ok((await adm(admin,null)).v.log.some(l=>l.who==='PRAKASH BHATT'&&/NADIM/.test(l.what)));
});
test('next day it is closed; nobody assigned = he starts it himself with his OTP',async()=>{
  await db.exec("update lwb_gate_duty set day=day-1; update lwb_gate_tablet_session set day=day-1");
  assert.match(await can(nomob,S(4)),/has ended/);const s=await state();assert.equal(s.target,null);assert.equal(s.open,null);
  assert.match((await srv('otp_put',acc,false,'x')).v.error,/Only an active Godown Manager/);
  assert.equal((await otpIn(harsh,S(5))).error,undefined);assert.equal((await state()).target.kind,'START');assert.equal(await can(harsh,S(5)),'ok');
});
test('Lock and Remove from the ERP work at once; a removed tablet can do nothing',async()=>{
  assert.equal((await adm(head,'LOCK')).error,undefined);assert.match(await can(harsh,S(5)),/has ended/);
  await otpIn(harsh,S(6));assert.match((await adm(head,'REMOVE')).error,/Only Admin/);
  const rm=await adm(admin,'REMOVE');assert.equal(rm.error,undefined);assert.equal(rm.v.added,false);assert.match(await can(harsh,S(6)),/has ended/);assert.equal((await state()).gone,true);
  assert.match((await srv('otp_put',harsh,false,'x')).v.error,/removed/);assert.match((await srv('check',harsh,'x')).v.error,/removed/);
  assert.match((await adm(admin,'ADD')).v.code,/^\d{8}$/);
});

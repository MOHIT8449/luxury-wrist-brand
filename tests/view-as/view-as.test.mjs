import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// Maintenance + Payment hide + View as user files on an empty PGlite database shaped like Supabase.
const ids={admin:'00000000-0000-4000-8000-000000000001',nadim:'00000000-0000-4000-8000-000000000004',
  admin2:'00000000-0000-4000-8000-000000000002',off:'00000000-0000-4000-8000-000000000005'};
const S1='11111111-1111-4111-8111-111111111111',S2='22222222-2222-4222-8222-222222222222',SN='33333333-3333-4333-8333-333333333333';
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE auth.users(id uuid primary key,email text,last_sign_in_at timestamptz);
CREATE TABLE public.user_profiles(id uuid primary key,full_name text,role text,active boolean,mobile text);
CREATE FUNCTION public.lwb_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active AND lower(btrim(p.role))='admin') $$;
GRANT EXECUTE ON FUNCTION public.lwb_is_admin() TO authenticated;
CREATE TABLE public.orders(id serial primary key,name text,owner uuid);
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY mine ON public.orders FOR ALL TO authenticated USING (public.lwb_is_admin() OR owner = auth.uid()) WITH CHECK (true);
CREATE TABLE public.erp_notifications(id serial primary key,user_id uuid,title text,notification_type text);
CREATE TABLE public.lwb_login_otp_sessions(session_id uuid primary key,user_id uuid,verified_at timestamptz);
CREATE FUNCTION public.lwb_po_save(n text) RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  INSERT INTO public.orders(name,owner) VALUES (n,auth.uid()) RETURNING id $$;
GRANT EXECUTE ON FUNCTION public.lwb_po_save(text) TO authenticated;
GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT SELECT ON auth.users TO service_role;
INSERT INTO auth.users VALUES ('${ids.admin}','a@x.in',now()),('${ids.nadim}','m9@staff.lwb-erp.in','2026-12-01'),('${ids.admin2}','b@x.in',now()),('${ids.off}','o@x.in',null);
INSERT INTO public.user_profiles VALUES ('${ids.admin}','MOHIT','admin',true,null),('${ids.admin2}','Ravi','admin',true,null),
  ('${ids.nadim}','Nadim 3','sales',true,null),('${ids.off}','Old','sales',false,null);
INSERT INTO public.orders(name,owner) VALUES ('PO-A','${ids.admin}'),('PO-N','${ids.nadim}');
`);
const read=async f=>(await readFile(new URL('../../'+f,import.meta.url),'utf8')).replace(/^NOTIFY .*$/gm,'');
await db.exec(await read('lwb_maintenance_mode_setup.sql'));
await db.exec(await read('lwb_pay_hide_setup.sql'));
const sql=await read('lwb_view_as_setup.sql');
await db.exec(sql);
await db.exec(sql); // safe to run again

// One API call as PostgREST does it: claims, pre-request hook, then the statement, all in one transaction.
async function as(who,sid,stmt,path='/orders',params=[]){
  await db.exec('BEGIN');
  try{
    await db.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claims',$2,true), set_config('request.path',$3,true), set_config('request.method','POST',true)",
      [ids[who]||'',JSON.stringify({sub:ids[who],session_id:sid}),path]);
    await db.exec('SET LOCAL ROLE '+(who==='service'?'service_role':'authenticated'));
    await db.query('select public.lwb_maintenance_gate()');
    const r=await db.query(stmt,params);await db.exec('COMMIT');return {ok:true,rows:r.rows};
  }catch(e){await db.exec('ROLLBACK');return {ok:false,error:e.message,code:e.code};}
}
const open=(admin,target,sid)=>as('service','',`select public.lwb_view_as_open('${sid}','${ids[admin]}','${ids[target]}',(select last_sign_in_at from auth.users where id='${ids[target]}')) r`,'/rpc/lwb_view_as_open');

test('only the Edge Function (service role) opens a view, for an active Admin and a non-Admin login',async()=>{
  assert.equal((await as('admin',S1,`select public.lwb_view_as_open('${S1}','${ids.admin}','${ids.nadim}',null)`)).ok,false);
  assert.match((await open('nadim','admin2',S2)).error,/Admin permission/);
  assert.match((await open('admin','admin2',S2)).error,/non-Admin/);
  assert.match((await open('admin','off',S2)).error,/not active/);
  const r=await open('admin','nadim',SN);
  assert.equal(r.rows[0].r.ok,true);assert.equal(r.rows[0].r.target_name,'Nadim 3');
  // session counts as OTP-verified, Last sign-in put back
  assert.equal((await db.query(`select count(*)::int n from lwb_login_otp_sessions where session_id='${SN}'`)).rows[0].n,1);
  assert.equal((await db.query(`select last_sign_in_at::date::text d from auth.users where id='${ids.nadim}'`)).rows[0].d,'2026-12-01');
});

test('view session sees exactly the person\'s rows and cannot write anything',async()=>{
  assert.deepEqual((await as('nadim',SN,'select name from orders order by id')).rows.map(x=>x.name),['PO-N']);
  const ins=await as('nadim',SN,"insert into orders(name,owner) values ('X',auth.uid())");
  assert.equal(ins.ok,false);assert.match(ins.error,/read-only/);
  const rpc=await as('nadim',SN,"select public.lwb_po_save('Y')",'/rpc/lwb_po_save');
  assert.equal(rpc.ok,false);assert.match(rpc.error,/read-only/);
  assert.equal((await as('nadim',SN,"update orders set name='Z'")).ok,false);
  const me=(await as('nadim',SN,'select public.lwb_view_as_me() m','/rpc/lwb_view_as_me')).rows[0].m;
  assert.equal(me.on,true);assert.equal(me.admin_name,'MOHIT');assert.equal(me.target_name,'Nadim 3');
  // Nadim's own login (another session) still works normally
  assert.equal((await as('nadim',S1,"select public.lwb_po_save('Own')",'/rpc/lwb_po_save')).ok,true);
  assert.equal((await as('nadim',S1,'select public.lwb_view_as_me() m','/rpc/lwb_view_as_me')).rows[0].m.on,false);
});

test('Exit ends the view; after that every call is refused',async()=>{
  assert.equal((await as('nadim',SN,'select public.lwb_view_as_end() e','/rpc/lwb_view_as_end')).rows[0].e,true);
  const r=await as('nadim',SN,'select name from orders');
  assert.equal(r.ok,false);assert.equal(r.code,'PT403');assert.match(r.error,/ended/);
  const log=(await as('admin',S2,'select * from public.lwb_view_as_log()','/rpc/lwb_view_as_log')).rows;
  assert.equal(log.length,1);assert.equal(log[0].target_name,'Nadim 3');assert.ok(log[0].ended_at);
  assert.equal((await as('nadim',S1,'select * from public.lwb_view_as_log()','/rpc/lwb_view_as_log')).ok,false);
});

test('2 hours over = refused; table closed to logins',async()=>{
  await open('admin','nadim',S2);
  await db.query(`update lwb_view_as_sessions set expires_at=now()-interval '1 minute' where session_id='${S2}'`);
  assert.equal((await as('nadim',S2,'select name from orders')).code,'PT403');
  assert.equal((await as('admin',S1,'select * from lwb_view_as_sessions')).ok,false);
});

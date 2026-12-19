import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_security_active_staff_only.sql on an empty PGlite database with the live "every signed-in user" rules.
const ids={on:'00000000-0000-4000-8000-000000000001',off:'00000000-0000-4000-8000-000000000002',
  none:'00000000-0000-4000-8000-000000000003'};
const T=['orders','order_items','tax_invoices','dispatch_assignments','order_audit_log','sku_master',
  'lwb_rate_slab_roi','lwb_sales_settings','lwb_sku_alias'];
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE auth.users(id uuid primary key,banned_until timestamptz);
CREATE TABLE auth.sessions(id serial primary key,user_id uuid);
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean);
CREATE FUNCTION public.lwb_active_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active IS TRUE $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[${T.map(t=>`'${t}'`).join(',')}] LOOP
    EXECUTE format('CREATE TABLE public.%I(id serial primary key,note text)',t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY open_all ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',t);
    EXECUTE format('INSERT INTO public.%I(note) VALUES (''x'')',t);
  END LOOP; END $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_active_role() TO authenticated;
`);
for(const id of Object.values(ids))await db.query('insert into auth.users(id) values($1)',[id]);
await db.query("insert into user_profiles values($1,'admin',true),($2,'accounts',false)",[ids.on,ids.off]);
await db.query('insert into auth.sessions(user_id) values($1),($1),($2)',[ids.on,ids.off]);
const sql=await readFile(new URL('../../lwb_security_active_staff_only.sql',import.meta.url),'utf8');
await db.exec(sql);

async function as(who,q){
  await db.exec('BEGIN');
  try{
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[ids[who]]);
    await db.exec('SET LOCAL ROLE authenticated');
    const r=await db.query(q);await db.exec('COMMIT');return {ok:true,n:r.affectedRows||r.rows.length};
  }catch(e){await db.exec('ROLLBACK');return {ok:false,error:e.message};}
}
const one=async q=>(await db.query(q)).rows[0];

test('active staff still read and write every table as before',async()=>{
  for(const t of T){
    assert.equal((await as('on',`select * from ${t}`)).n,1,t);
    assert.equal((await as('on',`insert into ${t}(note) values('y')`)).ok,true,t);
  }
});
test('switched-off login and login without ERP profile see nothing and cannot add',async()=>{
  for(const who of ['off','none'])for(const t of T){
    assert.equal((await as(who,`select * from ${t}`)).n,0,who+' '+t);
    assert.equal((await as(who,`insert into ${t}(note) values('z')`)).ok,false,who+' '+t);
  }
});
test('already switched-off login is banned and signed out on apply',async()=>{
  assert.equal((await one(`select banned_until='infinity' b from auth.users where id='${ids.off}'`)).b,true);
  assert.equal((await one(`select count(*)::int n from auth.sessions where user_id='${ids.off}'`)).n,0);
  assert.equal((await one(`select banned_until is null b from auth.users where id='${ids.on}'`)).b,true);
  assert.equal((await one(`select count(*)::int n from auth.sessions where user_id='${ids.on}'`)).n,2);
});
test('switch off signs out; switch on allows login again',async()=>{
  await db.query('update user_profiles set active=false where id=$1',[ids.on]);
  assert.equal((await one(`select banned_until='infinity' b from auth.users where id='${ids.on}'`)).b,true);
  assert.equal((await one(`select count(*)::int n from auth.sessions where user_id='${ids.on}'`)).n,0);
  await db.query('update user_profiles set active=true where id=$1',[ids.on]);
  assert.equal((await one(`select banned_until is null b from auth.users where id='${ids.on}'`)).b,true);
});
test('safe to run again',async()=>{
  await db.exec(sql);
  assert.equal((await one(`select count(*)::int n from pg_policies where policyname='lwb_active_staff_only'`)).n,T.length);
});

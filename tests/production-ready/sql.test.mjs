// lwb_production_ready_setup.sql on a small copy (PGlite, no live database). Run: npm install && node --test
import test from "node:test";import assert from "node:assert/strict";import {readFileSync} from "node:fs";import {PGlite} from "@electric-sql/pglite";
const file=n=>readFileSync(new URL("../../"+n,import.meta.url),"utf8"),fn=(f,name)=>{const s=file(f),a=s.indexOf("CREATE OR REPLACE FUNCTION public."+name+"(");return s.slice(a,s.indexOf("$fn$;",a)+5)};
const U={admin:"00000000-0000-4000-8000-000000000001",sales:"00000000-0000-4000-8000-000000000002",off:"00000000-0000-4000-8000-000000000003"};
const db=new PGlite();
await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('t.u',true),'')::uuid$$;GRANT USAGE ON SCHEMA public,auth TO authenticated;
CREATE TABLE user_profiles(id uuid,role text,active boolean);
INSERT INTO user_profiles VALUES('${U.admin}','admin',true),('${U.sales}','sales',true),('${U.off}','sales',false);
CREATE FUNCTION lwb_is_admin() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.user_profiles WHERE id=auth.uid() AND active AND role='admin')$$;
CREATE FUNCTION lwb_acc_admin() RETURNS boolean LANGUAGE sql AS $$SELECT public.lwb_is_admin()$$;
CREATE FUNCTION lwb_rent_km_apply(a text,b text) RETURNS integer LANGUAGE sql AS $$SELECT 0$$;
CREATE TABLE lwb_rent_km_rates(km_upto numeric,size_ton numeric,rate numeric,updated_by uuid,updated_at timestamptz,PRIMARY KEY(km_upto,size_ton));
CREATE TABLE lwb_rent_km_perkm(size_ton numeric PRIMARY KEY,rate_per_km numeric,updated_by uuid,updated_at timestamptz);`);
await db.exec(fn("lwb_rent_km_chart_setup.sql","lwb_rent_km_save"));await db.exec(fn("lwb_order_delay_alert_setup.sql","lwb_order_delay_notify_internal"));
const setup=file("lwb_production_ready_setup.sql");await db.exec(setup);await db.exec(setup);
const as=async(who,q,p=[])=>{await db.query("select set_config('t.u',$1,false)",[U[who]||""]);await db.exec("SET ROLE authenticated");try{return (await db.query(q,p)).rows}finally{await db.exec("RESET ROLE")}};
const err=(who,page,msg,place="a.js:1")=>as(who,"select lwb_page_trouble($1,$2,$3,true)",[page,msg,place]);

test("no DELETE without WHERE is left, and the chart still saves over the old one",async()=>{
  const src=(await db.query("select proname,prosrc from pg_proc where proname in('lwb_rent_km_save','lwb_order_delay_notify_internal')")).rows;
  assert.equal(src.length,2);for(const s of src){assert.doesNotMatch(s.prosrc,/DELETE FROM [a-z_.]+;/);assert.match(s.prosrc,/WHERE true;/)}
  const save=r=>as("admin","select lwb_rent_km_save($1)",[JSON.stringify({rates:[{km_upto:10,size_ton:1,rate:r}],per_km:[]})]);
  await save(500);await save(600);assert.deepEqual((await db.query("select rate::int r from lwb_rent_km_rates")).rows,[{r:600}]);
});
test("page errors: counted once a day, only active logins write, only Admin reads",async()=>{
  await err("sales","tasks","x is not defined");await err("sales","tasks","x is not defined");await err("off","tasks","from a switched-off login");await err("","tasks","no login");
  const l=await as("admin","select * from lwb_page_trouble_list()");
  assert.equal(l.length,1);assert.equal(Number(l[0].times),2);assert.equal(l[0].roles,"sales");
  await assert.rejects(as("sales","select * from lwb_page_trouble_list()"),/Only Admin/);await assert.rejects(as("admin","select * from lwb_page_errors"),/permission denied/);
  assert.equal((await db.query("select has_function_privilege('anon','lwb_page_trouble(text,text,text,boolean)','EXECUTE') a")).rows[0].a,false);
});
test("a broken page cannot fill the table; old days go",async()=>{
  await db.exec("insert into lwb_page_errors(day,page,message) values(current_date-60,'old','old')");
  for(let i=0;i<310;i++)await err("sales","p","error "+i);
  assert.equal((await db.query("select count(*)::int n from lwb_page_errors")).rows[0].n,300);
});

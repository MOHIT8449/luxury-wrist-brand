import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_dial_email_setup.sql (email on company / service numbers) on PGlite, after the whole Dial Book chain.
// Live tables (party master, Goods Inward, ECRS trucks ...) are small stand-ins.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  godown:'00000000-0000-4000-8000-000000000003',acc:'00000000-0000-4000-8000-000000000004',
  sales:'00000000-0000-4000-8000-000000000005',cashier:'00000000-0000-4000-8000-000000000006',
  driver:'00000000-0000-4000-8000-000000000007',sales2:'00000000-0000-4000-8000-000000000008'};
const roles={admin:'admin',head:'manager',godown:'warehouse',acc:'accounts',sales:'sales',cashier:'cashier',driver:'driver',sales2:'sales'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA extensions;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION extensions.gen_random_bytes(int) RETURNS bytea LANGUAGE sql AS $$ SELECT decode(md5(random()::text),'hex') $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text,mobile text);
CREATE TABLE public.lwb_companies(id uuid primary key default gen_random_uuid(),name text);
CREATE TABLE public.lwb_customer_master(id uuid primary key default gen_random_uuid(),customer_name text,mobile text,city text,is_active boolean default true,brand_ids uuid[]);
CREATE TABLE public.lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);
CREATE TABLE public.lwb_acc_staff(id bigserial primary key,name text,mobile text,designation text,active boolean default true);
CREATE TABLE public.lwb_ecrs_trucks(id bigserial primary key,day date,vehicle_no text,invoice_no text,sent_rows jsonb,dispatched_at timestamptz,updated_at timestamptz);
CREATE TABLE public.lwb_tracking_settings(id int primary key,godown_lat double precision,godown_lng double precision);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,is_read boolean default false);
CREATE TABLE public.lwb_transport_master(id uuid primary key default gen_random_uuid(),transport_name text,is_active boolean default true);
CREATE TABLE public.lwb_goods_inward(id bigserial primary key,invoice_no text,vehicle_no text,driver_name text,driver_mobile text,transport_name text,
  received_date date,created_at timestamptz default now(),time_out timestamptz);
CREATE FUNCTION public.lwb_pst_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.lwb_pst_role() TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.lwb_goods_inward TO authenticated;
GRANT USAGE ON SEQUENCE public.lwb_goods_inward_id_seq TO authenticated;
INSERT INTO lwb_transport_master(transport_name) VALUES ('Vikas Road Lines'),('R K Trailer'),('Shree Ganesh Roadways');
-- Old purchase bills (before this file): same vehicle, driver changed once; one bill with a bad mobile
INSERT INTO lwb_goods_inward(invoice_no,vehicle_no,driver_name,driver_mobile,transport_name,received_date,created_at) VALUES
 ('A1','gj05bx4471','Suresh','9811100001','Vikas Road Lines','2026-10-01','2026-10-01 10:00+05:30'),
 ('A2','GJ05 BX 4471','Suresh','98111 00001','Vikas Road Lines','2026-10-10','2026-10-10 10:00+05:30'),
 ('A3','GJ-05-BX-4471','Ramesh','+91 9811100002','Vikas Road Lines','2026-11-20','2026-11-20 10:00+05:30'),
 ('A4','GJ16AU1234','','9811100003','R K Trailer','2026-11-21','2026-11-21 10:00+05:30'),
 ('A5','GJ16AU9999','X','12345','R K Trailer','2026-11-21','2026-11-21 10:00+05:30');
`);
let n=0;for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3,$4)',[id,roles[k].toUpperCase(),'Name '+k,'+91 98250 '+String(10000+(++n))]);
const file=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
for(const f of ['lwb_dial_book_setup.sql','lwb_dial_book_numbers_setup.sql','lwb_dial_services_setup.sql'])await db.exec(await file(f));
await db.exec((await file('lwb_gmail_sync_setup.sql')).replace(/CREATE EXTENSION[^;]*;/,''));
await db.exec(await file('lwb_ecrs_on_way_setup.sql'));
const mine=await file('lwb_vehicle_driver_history_setup.sql');
await db.exec(mine);await db.exec(mine); // safe to run again
await db.exec(await file('lwb_ecrs_on_way_setup.sql')); // run again after: still fine
await db.exec("INSERT INTO lwb_tracking_settings VALUES (1,21.2103,72.899) ON CONFLICT DO NOTHING");
const gm=await file('lwb_godown_map_link_setup.sql');await db.exec(gm);await db.exec(gm);
await db.exec(`ALTER TABLE lwb_transport_master ADD COLUMN IF NOT EXISTS created_by uuid;`);
const add=await file('lwb_transport_add_setup.sql');await db.exec(add);await db.exec(add);
const adm=await file('lwb_dial_calls_admin_only_setup.sql');await db.exec(adm);await db.exec(adm);
const co=await file('lwb_dial_company_setup.sql');await db.exec(co);await db.exec(co);

async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
const em=await file('lwb_dial_email_setup.sql');await db.exec(em);await db.exec(em); // safe to run again
const cn=await file('lwb_dial_company_numbers_setup.sql');await db.exec(cn);await db.exec(cn);
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
const save=o=>call('select lwb_dial_service_save(p_id=>$1,p_grp=>$2,p_category=>$3,p_name=>$4,p_firm=>$5,p_area=>$6,p_mobile=>$7,p_note=>null'+(o.email===undefined?'':',p_email=>$8')+') j',
  [o.id||null,o.grp,o.cat,o.name||null,o.firm||null,o.area||null,o.mob||null].concat(o.email===undefined?[]:[o.email])).then(r=>r[0].j);
const list=async()=>(await call('select lwb_dial_services_list() j'))[0].j.rows;

test('Company number with email: saved lower case, bad email refused, old 9-arg call still works', async()=>{
  await as('admin');
  const a=await save({grp:'COMPANY',cat:'ZVP',name:'rajesh patel',firm:'Coca-Cola',area:'Surat',mob:'9811122233',email:' Rajesh.P@Gmail.COM '});
  assert.equal(a.saved,true);
  let r=(await list()).find(x=>x.id===a.id);assert.equal(r.email,'rajesh.p@gmail.com');assert.equal(r.category,'ZVP');
  await assert.rejects(save({grp:'COMPANY',cat:'GSM',name:'X',firm:'CC',mob:'9811122244',email:'not-an-email'}),/Email/);
  // Services form / Expense page do not send p_email: the email stays.
  const b=await save({id:a.id,grp:'COMPANY',cat:'ZVP',name:'Rajesh Patel',firm:'Coca-Cola',area:'Surat'});assert.equal(b.saved,true);
  r=(await list()).find(x=>x.id===a.id);assert.equal(r.email,'rajesh.p@gmail.com');
  // '' clears it
  await save({id:a.id,grp:'COMPANY',cat:'ZVP',name:'Rajesh Patel',firm:'Coca-Cola',email:''});
  r=(await list()).find(x=>x.id===a.id);assert.equal(r.email,null);
  const s=await save({grp:'SERVICE',cat:'Transport',firm:'Vikas Road Lines',mob:'9811122255'});assert.equal(s.saved,true);
  // number already in the ERP: not saved again
  const d=await save({grp:'COMPANY',cat:'MGR',name:'Other',firm:'CC',mob:'9811122255',email:'a@b.in'});assert.equal(d.saved,false);
});

test('Gmail sync list carries the email; no email = same hash as before', async()=>{
  await as('admin');
  const a=await save({grp:'COMPANY',cat:'MGR',name:'Mehul',firm:'Rajnigandha',mob:'9811122266',email:'mehul@rg.in'});
  const n=await save({grp:'COMPANY',cat:'GSM',name:'No Mail',firm:'Rajnigandha',mob:'9811122277'});
  await db.query("update lwb_gsync_config set connected_by=$1 where id=1",[ids.admin]).catch(()=>{});
  await db.query("insert into lwb_gsync_config(id,connected_by) values(1,$1) on conflict (id) do update set connected_by=excluded.connected_by",[ids.admin]);
  const L=(await db.query('select lwb_gsync_contacts() j')).rows[0].j;
  const m=L.find(x=>x.key==='COMPANY|'+a.id),o=L.find(x=>x.key==='COMPANY|'+n.id);
  assert.equal(m.email,'mehul@rg.in');assert.equal(o.email,null);
  const h=(await db.query("select md5(concat_ws('|',$1::text,$2::text,$3::jsonb::text)) h",[o.name,o.sub,JSON.stringify(o.numbers)])).rows[0].h;
  assert.equal(o.hash,h);
});

test('Same company person twice: running the file merges into one contact with a Secondary number', async()=>{
  await as('admin');
  const a=await save({grp:'COMPANY',cat:'GSM',name:'Prashant Vithalani',firm:'Coca-Cola',mob:'9811133301'});
  const b=await save({grp:'COMPANY',cat:'GSM',name:'PRASHANT VITHALANI',firm:'COCA-COLA',mob:'9911133302',email:'pv@cc.in'});
  assert.equal(a.saved&&b.saved,true);
  await db.exec(cn);
  const L=await list();assert.equal(L.filter(x=>x.name==='PRASHANT VITHALANI').length,1);
  const k=L.find(x=>x.id===a.id);assert.equal(k.email,'pv@cc.in');
  const bk=(await call('select lwb_dial_book() j'))[0].j;const c=bk.contacts.find(x=>x.kind==='COMPANY'&&x.ref===String(a.id));
  assert.equal(c.extras.length,1);assert.equal(c.extras[0].label,'Secondary');
  // Call the Secondary number
  const r=(await call('select lwb_dial_call($1,$2,$3,$4) j',['COMPANY',String(a.id),'Dial Book',c.extras[0].id]))[0].j;assert.equal(r.mobile,'9911133302');
  // Add a 3rd number by hand; a number already in the ERP is refused quietly
  const n=(await call('select lwb_dial_number_add($1,$2,$3,$4) j',['COMPANY',String(a.id),'9811133303','Office']))[0].j;assert.equal(n.saved,true);
  const d=(await call('select lwb_dial_number_add($1,$2,$3,$4) j',['COMPANY',String(a.id),'9811133301','X']))[0].j;assert.equal(d.saved,false);
  const s=(await save({grp:'COMPANY',cat:'MGR',name:'Other',firm:'CC',mob:'9911133302'}));assert.equal(s.saved,false);
  // Gmail gets one contact with all numbers
  const G=(await db.query('select lwb_gsync_contacts() j')).rows[0].j.find(x=>x.key==='COMPANY|'+a.id);
  assert.deepEqual(G.numbers.map(x=>x.mobile).sort(),['9811133301','9811133303','9911133302']);
  await as('sales');await assert.rejects(call('select lwb_dial_number_add($1,$2,$3,$4) j',['COMPANY',String(a.id),'9811133304',null]),/Only/);
});

test('Party wrong number: change to the right one, or remove; a number of another contact is refused', async()=>{
  await db.exec(`CREATE TABLE IF NOT EXISTS public.lwb_party_mobile_fills(id bigserial primary key,customer_id uuid,old_mobile text,mobile text not null,filled_by uuid,filled_by_name text,filled_at timestamptz default now())`);
  const pc=await file('lwb_dial_party_mobile_change_setup.sql');await db.exec(pc);await db.exec(pc);
  const mk=async(n,m)=>(await db.query('insert into lwb_customer_master(customer_name,mobile,city) values($1,$2,$3) returning id',[n,m,'Surat'])).rows[0].id;
  const fm=await mk('FM DISTRIBUTOR','90000 11044'),dw=await mk('DWARKESH TRADERS','9000011044');
  const ch=async(who,id,m)=>{await as(who);return (await call('select lwb_dial_party_mobile_change($1,$2) j',[id,m]))[0].j};
  await assert.rejects(ch('sales',fm,'9000011055'),/Only Admin/);
  assert.equal((await ch('admin',fm,'9000011044')).same,true);
  assert.equal((await ch('admin',fm,'9811133301')).saved,false); // company person's number
  const ok=await ch('admin',fm,'+91 90000 11055');assert.equal(ok.saved,true);
  assert.equal((await db.query('select mobile from lwb_customer_master where id=$1',[fm])).rows[0].mobile,'9000011055');
  const rm=await ch('acc',dw,'');assert.equal(rm.removed,true);
  assert.equal((await db.query('select mobile from lwb_customer_master where id=$1',[dw])).rows[0].mobile,null);
  const log=(await db.query('select old_mobile,mobile from lwb_party_mobile_fills order by id')).rows;
  assert.deepEqual(log,[{old_mobile:'90000 11044',mobile:'9000011055'},{old_mobile:'9000011044',mobile:''}]);
  await assert.rejects(ch('admin',fm,'12345'),/10-digit/);
});

test('Truck driver: fix name / number, remove a test driver (old driver comes back as current)', async()=>{
  const fx=await file('lwb_vehicle_driver_fix_setup.sql');await db.exec(fx);await db.exec(fx);
  await as('admin');
  await call("select lwb_vehicle_driver_save('GJ05ZZ1111','9811144401','Vasant',null,'Vikas Road Lines')");
  await db.query("update lwb_vehicle_driver_hist set last_at=now()-interval '2 days' where vehicle_key='GJ05ZZ1111'");
  await db.query("update lwb_vehicle_driver set updated_at=now()-interval '2 days' where vehicle_key='GJ05ZZ1111'");
  await call("select lwb_vehicle_driver_save('GJ05ZZ1111','9811144402','Diken test',null,'Vikas Road Lines')");
  const fix=(ref,n,m,r)=>call('select lwb_vehicle_driver_fix($1,$2,$3,$4) j',[ref,n,m,r]).then(x=>x[0].j);
  await as('sales');await assert.rejects(fix('GJ05ZZ1111',null,null,true),/Only Admin/);
  await as('admin');
  // edit the old driver's name + number
  let r=await fix('GJ05ZZ1111:9811144401','vasant bhai','9811144409',false);assert.equal(r.saved,true);
  r=await fix('GJ05ZZ1111:9811144409',null,'9811144402',false);assert.equal(r.saved,false); // that number is on this gaadi already
  // remove the current test driver: Vasant becomes current again
  r=await fix('GJ05ZZ1111',null,null,true);assert.equal(r.removed,true);assert.equal(r.now_driver,'VASANT BHAI');
  const cur=(await db.query("select driver_mobile,driver_name from lwb_vehicle_driver where vehicle_key='GJ05ZZ1111'")).rows[0];
  assert.deepEqual(cur,{driver_mobile:'9811144409',driver_name:'VASANT BHAI'});
  r=await fix('GJ05ZZ1111',null,null,true);assert.equal(r.now_driver,null);
  assert.equal((await db.query("select count(*)::int n from lwb_vehicle_driver_hist where vehicle_key='GJ05ZZ1111'")).rows[0].n,0);
  await assert.rejects(fix('GJ05ZZ1111',null,null,true),/not found/);
});

test('Admin sees the full number; every other login half hidden', async()=>{
  const fn=await file('lwb_dial_full_number_setup.sql');await db.exec(fn);await db.exec(fn);
  await as('admin');let bk=(await call('select lwb_dial_book() j'))[0].j;
  const p=bk.contacts.find(x=>x.name==='FM DISTRIBUTOR');assert.equal(p.masked,'90000 11055');
  const c=bk.contacts.find(x=>x.kind==='COMPANY'&&x.extras.length);assert.match(c.extras[0].masked,/^\d{5} \d{5}$/);
  await as('head');bk=(await call('select lwb_dial_book() j'))[0].j;
  assert.match(bk.contacts.find(x=>x.name==='FM DISTRIBUTOR').masked,/•/);
  await as('admin');await call("select lwb_dial_call('PARTY',$1,'Dial Book')",[p.ref]);
  const lg=(await call('select lwb_dial_log(null,null) j'))[0].j;assert.ok(lg.some(x=>x.masked==='90000 11055'));
});

test('Party / login / extra number change marks Gmail quick sync due', async()=>{
  const q=await file('lwb_gsync_quick_triggers_setup.sql');await db.exec(q);await db.exec(q);
  await db.query("update lwb_gsync_config set refresh_token='x' where id=1");
  const due=async(sql,a)=>{await db.query('update lwb_gsync_config set dirty_at=null where id=1');await db.query(sql,a);return (await db.query('select dirty_at from lwb_gsync_config where id=1')).rows[0].dirty_at!==null};
  assert.equal(await due("update lwb_customer_master set mobile='9000011066' where customer_name='FM DISTRIBUTOR'"),true);
  assert.equal(await due("update lwb_customer_master set customer_name=customer_name where false"),true); // statement trigger
  assert.equal(await due("update user_profiles set full_name=full_name where id=$1",[ids.admin]),true);
  assert.equal(await due("delete from lwb_contact_numbers where false"),true);
});

test('Team Gmail: the company Gmail becomes Team Gmail on run; status shows it; set_team is Admin only', async()=>{
  await db.exec(await file('lwb_gmail_dedupe_setup.sql'));
  await db.query("insert into lwb_gsync_accounts(email,refresh_token) values('team.co@gmail.com','r1'),('someone.else@gmail.com','r2') on conflict do nothing");
  const {createHash}=await import('node:crypto');
  const t=(await file('lwb_gsync_team_setup.sql')).replace(/md5\(lower\(email\)\) = '[0-9a-f]{32}'/,"md5(lower(email)) = '"+createHash('md5').update('team.co@gmail.com').digest('hex')+"'");await db.exec(t);await db.exec(t);
  const m=(await db.query('select email,mirror from lwb_gsync_accounts order by email')).rows;
  assert.deepEqual(m,[{email:'someone.else@gmail.com',mirror:false},{email:'team.co@gmail.com',mirror:true}]);
  await db.query("insert into lwb_gsync_map2(email,key,resource_name,hash) values('team.co@gmail.com','PARTY|1','people/c1','h')");
  await as('admin');const st=(await call('select lwb_gsync_status() j'))[0].j;
  assert.deepEqual(st.team.map(x=>[x.email,Number(x.synced)]),[['team.co@gmail.com',1]]);
  await as('sales');await assert.rejects(call("select lwb_gsync_set_team('someone.else@gmail.com',true)"),/Only Admin/);
  await as('admin');await call("select lwb_gsync_set_team('someone.else@gmail.com',true)");
  assert.equal((await db.query("select mirror from lwb_gsync_accounts where email='someone.else@gmail.com'")).rows[0].mirror,true);
  await assert.rejects(call("select lwb_gsync_set_team('nobody@gmail.com',true)"),/not added/);
});

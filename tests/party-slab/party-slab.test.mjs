import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_party_slab_setup.sql on an empty PGlite database, on top of the rate + slab setup files.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  sales:'00000000-0000-4000-8000-000000000004',sales2:'00000000-0000-4000-8000-000000000005'};
const roles={admin:'admin',head:'manager',sales:'sales',sales2:'sales'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_companies(id uuid default gen_random_uuid() primary key,name text,pack_unit text);
CREATE TABLE public.lwb_user_companies(user_id uuid,company_id uuid);
CREATE TABLE public.sku_master(sku_name text,company_id uuid,cases_per_pallet integer);
CREATE TABLE public.orders(id uuid default gen_random_uuid() primary key,order_no text,transportation text,order_date timestamptz default now(),
  customer_name text,sales_person text,status text,total_qty numeric,total_amount numeric,total_weight numeric,created_by uuid,approved_by uuid,approved_at timestamptz);
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,sku_name text,ordered_qty numeric,ordered_pallet_qty integer,cases_per_pallet_snapshot integer,approved_qty numeric,loaded_qty numeric default 0,rate numeric);
CREATE TABLE public.dispatch_assignments(order_id uuid);
CREATE TABLE public.lwb_customer_master(id uuid default gen_random_uuid() primary key,customer_name text,mobile text,billing_address text,city text,pincode text,is_active boolean);
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE FUNCTION public.lwb_my_companies() RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT NULL::uuid[] $$;
CREATE FUNCTION public.lwb_company_ok(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT, UPDATE ON public.lwb_customer_master TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k],k.toUpperCase()]);
const read=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
for(const f of ['lwb_quick_slip_setup.sql','lwb_rate_scheme_setup.sql','lwb_order_rates_setup.sql','lwb_rajni_rate_limit_setup.sql','lwb_cc_rate_limit_setup.sql','lwb_rate_check_setup.sql','lwb_rate_slabs_setup.sql'])await db.exec(await read(f));
// Slab list typed like on the live page: "PALLET ORDER" / "3000KG" in the Party box.
await db.exec(`delete from lwb_rate_slabs;
insert into lwb_rate_slabs(code,sort_no,name,party,transport,diff,is_base,active) values
 ('s1',1,'A+','PALLET ORDER','DIRECT VEHICLE',0,true,true),('s2',2,'A','PALLET ORDER','DELIVERY',10,false,true),
 ('s3',3,'B+','3000KG','SELF PICKUP',10,false,true),('s4',4,'B','3000KG','DELIVERY',15,false,true),
 ('s5',5,'C+','1500KG','SELF PICKUP',15,false,true),('s6',6,'C','1500KG','DELIVERY',20,false,true),
 ('s7',7,'CASE SALE',NULL,NULL,25,false,false);`);
const [pkA,pkB]=(await db.query(`insert into lwb_rate_packs(pack_name,slab3_rate) values('250ML CSD',246),('1L KINLEY',0) returning id`)).rows.map(r=>r.id);
await db.query(`insert into lwb_rate_slab_rates(pack_id,code,rate) values($1,'s4',300)`,[pkA]); // typed before: kept
const sql=await read('lwb_party_slab_setup.sql');
await db.exec(sql);
await db.query(`delete from lwb_rate_slab_rates where pack_id=$1 and code='s6'`,[pkA]); // cleared after go-live
await db.exec(sql); // safe to run again (no second seed)
const seeded=(await db.query('select p.pack_name n,r.code,r.rate::float v from lwb_rate_slab_rates r join lwb_rate_packs p on p.id=r.pack_id order by 1,2')).rows.map(x=>[x.n,x.code,x.v]);

async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]])}
async function run(who,q,params){await as(who);await db.exec('SET ROLE authenticated');try{return await db.query(q,params)}finally{await db.exec('RESET ROLE')}}
const pick=async(party,tp,kg,pal)=>(await db.query('select (lwb_rate_slab_pick($1,$2,$3,$4)).name n',[party,tp,kg,pal])).rows[0].n;
const [raj,jag]=(await db.query(`insert into lwb_customer_master(customer_name) values('RAJ TRADERS'),('SHREE JAGDISH TRADERS') returning id`)).rows.map(r=>r.id);

test('wrong-box rules moved to Pallets from / KG from', async()=>{
  const l=(await db.query('select name,party,min_kg::float k,min_pallets::float p from lwb_rate_slabs order by sort_no')).rows;
  assert.deepEqual(l.map(x=>[x.name,x.party,x.k,x.p]),[['A+',null,null,1],['A',null,null,1],['B+',null,3000,null],['B',null,3000,null],['C+',null,1500,null],['C',null,1500,null],['CASE SALE',null,null,null]]);
  assert.equal(await pick('RAJ TRADERS','DIRECT VEHICLE',9000,12),'A+');
  assert.equal(await pick('RAJ TRADERS','DELIVERY',9000,12),'A');
  assert.equal(await pick('RAJ TRADERS','SELF PICKUP',3500,0),'B+');
  assert.equal(await pick('RAJ TRADERS','DELIVERY',2000,0),'C');
});

test('fixed slab: only Admin or a ticked person; direct update ignored; pick uses it', async()=>{
  await assert.rejects(run('sales','select lwb_party_slab_set($1,$2)',[raj,'s3']),/Only Admin/);
  await assert.rejects(run('head','select lwb_party_slab_set($1,$2)',[raj,'s3']),/Only Admin/);
  await run('admin','select lwb_party_slab_set($1,$2)',[raj,'s3']);
  assert.equal(await pick('RAJ TRADERS','DELIVERY',800,0),'B+');
  await assert.rejects(run('head','select lwb_party_slab_editors_save($1)',[[ids.head]]),/Only Admin/);
  await run('admin','select lwb_party_slab_editors_save($1)',[[ids.head]]);
  await run('head','select lwb_party_slab_set($1,$2)',[jag,'s1']);
  await assert.rejects(run('sales','select lwb_party_slab_set($1,$2)',[jag,null]),/Only Admin/);
  await run('sales',"update lwb_customer_master set rate_slab_code='s6', city='X' where id=$1",[jag]);
  const j=(await db.query('select rate_slab_code c, city from lwb_customer_master where id=$1',[jag])).rows[0];
  assert.deepEqual([j.c,j.city],['s1','X']);
  await assert.rejects(run('admin','select lwb_party_slab_set($1,$2)',[jag,'s99']),/not in the Slab List/);
  const info=(await run('head','select lwb_party_slab_info() i')).rows[0].i;
  assert.equal(info.can_edit,true);assert.equal(info.is_admin,false);assert.deepEqual(info.editors,[]);
  assert.deepEqual(info.parties.map(x=>[x.name,x.code,x.by]),[['RAJ TRADERS','s3','ADMIN'],['SHREE JAGDISH TRADERS','s1','HEAD']]);
  const ai=(await run('admin','select lwb_party_slab_info() i')).rows[0].i;
  assert.deepEqual(ai.editors.filter(x=>x.on).map(x=>x.name),['HEAD']);
  await assert.rejects(run('sales','select lwb_party_slab_info()'),/Only Admin or Sales Head/);
  await run('admin','select lwb_party_slab_set($1,$2)',[raj,null]);
  assert.equal(await pick('RAJ TRADERS','DELIVERY',800,0),null);
  const log=(await db.query('select old_code,new_code from lwb_party_slab_log where customer_id=$1 order by id',[raj])).rows;
  assert.deepEqual(log.map(x=>[x.old_code,x.new_code]),[[null,'s3'],['s3',null]]);
});

test('slab OFF -> fixed party falls back to the rule; slab removed -> party back to Auto; note saved', async()=>{
  await run('admin','select lwb_party_slab_set($1,$2)',[raj,'s7']); // CASE SALE is OFF
  assert.equal(await pick('RAJ TRADERS','DELIVERY',2000,0),'C');
  const l=(await run('admin','select code,name,party,transport,min_kg,below_kg,min_pallets,diff,is_base,in_image,active from lwb_rate_slabs order by sort_no')).rows
    .filter(x=>x.code!=='s7').map(x=>({...x,note:x.code==='s1'?'Direct vehicle':undefined}));
  await run('head','select lwb_rate_slabs_save($1,$2)',[JSON.stringify(l),'[]']);
  assert.equal((await db.query('select rate_slab_code c from lwb_customer_master where id=$1',[raj])).rows[0].c,null);
  assert.equal((await db.query(`select note from lwb_rate_slabs where code='s1'`)).rows[0].note,'Direct vehicle');
});

test('rate ledger entry rings Admin + Sales Head (not the saver)', async()=>{
  await db.query(`insert into lwb_rate_history(created_by,note,rows) values($1,'Opening','[{"name":"250ML MAAZA","land":440,"oms":12,"s1":465,"s2":475}]')`,[ids.head]);
  await db.query('delete from erp_notifications');
  await db.query(`insert into lwb_rate_history(created_by,note,rows) values($1,'OMS 12 to 15','[{"name":"250ML MAAZA","land":437,"oms":15,"s1":462,"s2":472},{"name":"1L KINLEY","land":148,"s1":165}]')`,[ids.head]);
  const b=(await db.query(`select user_id,title,message from erp_notifications where notification_type='RATE_CHANGE' order by user_id`)).rows;
  assert.deepEqual(b.map(x=>x.user_id),[ids.admin]);
  assert.match(b[0].message,/OMS 12 to 15 · HEAD — 1L KINLEY: Landing —→148/);
  assert.match(b[0].message,/250ML MAAZA: Landing 440→437, OMS 12→15, A\+ 465→462, A 475→472/);
  await db.query(`insert into lwb_rate_history(created_by,note,rows) values($1,'same','[{"name":"250ML MAAZA","land":437,"oms":15,"s1":462,"s2":472},{"name":"1L KINLEY","land":148,"s1":165}]')`,[ids.admin]);
  assert.equal((await db.query(`select count(*)::int n from erp_notifications`)).rows[0].n,1); // nothing changed: no bell
});

test('one-time seed: Base ± difference written as typed rates, never again', async()=>{
  assert.deepEqual(seeded,[['250ML CSD','s2',256],['250ML CSD','s3',256],['250ML CSD','s4',300],['250ML CSD','s5',261],['250ML CSD','s7',271]]);
  assert.equal((await db.query('select slab_rates_typed t from lwb_rate_settings')).rows.every(x=>x.t),true);
});

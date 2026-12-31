import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// WhatsApp order page (lwb_wa_order_page_setup.sql, 26 Dec 2026): the number decides the rate; links.
const f=n=>readFile(new URL('../../'+n,import.meta.url),'utf8');
const CC='10000000-0000-4000-8000-000000000001',P=n=>'20000000-0000-4000-8000-00000000000'+n;
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
CREATE TABLE user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE lwb_companies(id uuid primary key,name text,color text,active boolean default true,sort_no int default 0,quick_slip boolean default false);
CREATE TABLE sku_master(id uuid primary key default gen_random_uuid(),sku_name text,is_active boolean default true,company_id uuid,category text,pcs_per_case numeric,pack_unit text,image_url text,unit_weight_kg numeric,cases_per_pallet numeric);
CREATE TABLE lwb_customer_master(id uuid primary key,customer_name text,mobile text,city text,is_active boolean default true,contact_person text,area text,is_cash_sale boolean default false,rate_slab_code text,rate_slab_at timestamptz,rate_slab_by uuid,created_at timestamptz default now());
CREATE TABLE lwb_party_slab_log(customer_id uuid,customer_name text,old_code text,new_code text,changed_by uuid);
CREATE TABLE lwb_party_salesman(customer_id uuid primary key,salesman_id uuid);
CREATE TABLE orders(id uuid default gen_random_uuid() primary key,order_no text unique,order_date timestamptz,customer_name text,transportation text,sales_person text,status text,total_qty numeric,total_amount numeric,total_weight numeric,created_by uuid,created_at timestamptz default now());
CREATE TABLE order_items(id bigserial primary key,order_id uuid,sku_name text,ordered_qty numeric,approved_qty numeric,loaded_qty numeric,rate numeric,unit_weight numeric,amount numeric,total_weight numeric);
CREATE TABLE erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean default false);
CREATE TABLE lwb_rate_slabs(code text primary key,name text,kind text,active boolean default true,sort_no int,transport text,min_kg numeric,below_kg numeric,min_pallets numeric,auto_for text);
CREATE TABLE lwb_rate_pack_skus(pack_id int,sku_key text); CREATE TABLE lwb_rate_slab_rates(pack_id int,code text,rate numeric);
GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
insert into lwb_companies(id,name) values('${CC}','COCA-COLA');
insert into sku_master(sku_name,company_id,unit_weight_kg) values('250ML COKE','${CC}',7.6),('2.25L COKE','${CC}',21.5),('CHARGE','${CC}',4.8);
insert into lwb_rate_slabs(code,name,kind,sort_no,min_kg,auto_for) values('s10','B','grade',10,3000,null),('s12','C','grade',12,1500,null),('s13','CASE SALE','grade',13,null,'cash');
insert into lwb_rate_pack_skus values(1,'250ML COKE'),(2,'2.25L COKE');
insert into lwb_rate_slab_rates values(1,'s10',450),(1,'s12',455),(1,'s13',456),(2,'s10',660),(2,'s12',665),(2,'s13',670);
insert into lwb_customer_master(id,customer_name,mobile,rate_slab_code) values('${P(1)}','B PARTY','+91 98250 11111','s10'),('${P(2)}','TWIN A','9825022222','s12'),('${P(3)}','TWIN B','9825022222','s12'),('${P(4)}','NO GRADE','9825044444',null);
insert into orders(id,order_no,order_date,customer_name,status) values('30000000-0000-4000-8000-000000000001','LXY-00001',now(),'NO GRADE','delivered');
insert into order_items(order_id,sku_name,rate) values('30000000-0000-4000-8000-000000000001','250ML COKE',433);
`);
const meaning=await f('lwb_grade_meaning_setup.sql');
await db.exec(meaning.slice(meaning.indexOf('CREATE OR REPLACE FUNCTION public.lwb_rate_grade_pick'),meaning.indexOf('CREATE OR REPLACE FUNCTION public.lwb_rate_grade_info_save')).replace(/COMMENT[\s\S]*$/,''));
for(const n of ['lwb_web_order_setup','lwb_whatsapp_order_setup','lwb_web_order_otp_setup','lwb_web_order_verify_setup','lwb_web_order_grade_rate_setup','lwb_wa_order_page_setup','lwb_wa_order_page_setup','lwb_wa_customer_details_setup','lwb_wa_customer_details_setup','lwb_web_order_new_party_grade_setup','lwb_web_order_new_party_grade_setup','lwb_wa_customer_location_setup','lwb_wa_customer_location_setup'])await db.exec(await f(n+'.sql'));
const one=async(q,p=[])=>(await db.query(q,p)).rows[0].r;
const J=JSON.stringify,quote=(m,i)=>one('select lwb_wa_order_quote($1,$2::jsonb) r',[m,J(i)]),sheet=(m,i)=>one('select lwb_wa_page_sheet($1,$2::jsonb) r',[m,J(i)]);
const NEW='9000000001',small=[{sku:'2.25L COKE',qty:10},{sku:'CHARGE',qty:2}],big=[{sku:'2.25L COKE',qty:150}];

test('new number: grade C at any weight; a product without a grade rate has none',async()=>{
 let q=await quote(NEW,small);
 assert.deepEqual(q.lines.map(l=>[l.sku,l.rate,l.amount]),[['2.25L COKE',665,6650],['CHARGE',null,null]]);
 assert.equal(q.amount,6650);assert.equal(q.rated,1);assert.equal(q.more,null);assert.equal(q.kg,224.6);
 assert.equal((await quote(NEW,big)).lines[0].rate,665);
 const s=await sheet(NEW,[]);assert.equal(s.is_new,true);assert.deepEqual(s.rates,{'250ML COKE':455,'2.25L COKE':665});
});
test('known party: its own grade by weight, page and bill agree',async()=>{
 for(const [items,rate] of [[small,670],[[{sku:'2.25L COKE',qty:80}],665],[big,660]]){
  const q=await quote('9825011111',items),s=await sheet('9825011111',items);
  assert.equal(q.lines[0].rate,rate);assert.equal(s.rates['2.25L COKE'],rate);assert.equal(s.party,'B PARTY');assert.equal(s.is_new,false);
 }
});
test('no grade = last PO rate; number on two parties = no rate and no name',async()=>{
 assert.deepEqual((await sheet('9825044444',[])).rates,{'250ML COKE':433});
 const s=await sheet('9825022222',small);assert.deepEqual(s.rates,{});assert.equal(s.party,null);assert.equal(s.is_new,false);
 assert.equal((await quote('9825022222',small)).amount,null);
});
test('orders: the party PO and the new customer keep the rates that were shown',async()=>{
 const put=(m,items)=>one("select lwb_web_order_intake($1::jsonb,'WHATSAPP') r",[J({mobile:m,name:'Test',shop:'Shop',brand:CC,items})]);
 await put('9825011111',small);
 assert.equal(Number(await one("select rate r from order_items where sku_name='2.25L COKE'")),670);
 await put(NEW,small);
 const w=(await db.query("select wait_reason,quote from lwb_web_orders where mobile=$1",[NEW])).rows[0];
 assert.equal(w.wait_reason,'NEW_CUSTOMER');assert.equal(w.quote.amount,6650);
 await put('9825022222',small);assert.equal(await one("select quote r from lwb_web_orders where mobile='9825022222'"),null);
});
test('website: no rate without the code token',async()=>{
 const q=await one('select lwb_web_order_quote_web($1::jsonb) r',[J({mobile:NEW,token:'bad',items:small})]);
 assert.deepEqual(q.lines,[]);assert.equal(q.amount,undefined);
});
test('link: first phone only, 3 hours, 10 bills, key not stored, browser has no access',async()=>{
 const t=await one('select lwb_wa_link_new($1) r',[NEW]),A='a'.repeat(64),B='b'.repeat(64);
 const use=(k,d,s=false)=>one('select lwb_wa_link_use($1,$2,$3) r',[k,d,s]);
 assert.match(t,/^[0-9a-f]{64}$/);
 assert.equal((await db.query('select 1 from lwb_wa_order_links where token_hash=$1',[t])).rows.length,0);
 assert.deepEqual(await use(t,A),{mobile:NEW});assert.deepEqual(await use(t,B),{error:'other_phone'});
 assert.deepEqual(await use('c'.repeat(64),A),{error:'expired'});assert.deepEqual(await use(t,''),{error:'expired'});
 for(let i=0;i<10;i++)assert.ok((await use(t,A,true)).mobile);
 assert.deepEqual(await use(t,A,true),{error:'expired'});assert.ok((await use(t,A)).mobile);
 await db.exec("update lwb_wa_order_links set expires_at=now()-interval '1 minute'");
 assert.deepEqual(await use(t,A),{error:'expired'});
 for(const role of ['anon','authenticated'])for(const q of ["select lwb_wa_link_new('9000000001')","select lwb_wa_page_sheet('9825011111','[]')","select lwb_wa_order_quote('9825011111','[]')","select lwb_new_customer_quote('[]')","select * from lwb_wa_order_links"]){
  await db.exec('SET ROLE '+role);await assert.rejects(db.query(q),/permission denied/);await db.exec('RESET ROLE');
 }
});
test('details of a new number: address on its order; name and area go to the party made from it',async()=>{
 const M='9000000077',put=(m,ch)=>one('select lwb_web_order_intake($1::jsonb,$2) r',[J({mobile:m,name:'RAMESH',shop:'JAY AMBE',city:'VARACHHA',brand:CC,items:small}),ch]);
 await db.query("insert into lwb_wa_customers(mobile,firm,name,area,address) values($1,'JAY AMBE','RAMESH','VARACHHA','12 Main Road')",[M]);
 const id=Number((await put(M,'WHATSAPP')).ref.slice(2));
 assert.equal(await one('select address r from lwb_web_orders where id=$1',[id]),'12 Main Road');
 await db.query("insert into lwb_wa_customers(mobile,firm,name,area,address) values('9825044444','X1','X1','X1','99 Old Road')");
 await put('9825044444','WHATSAPP');assert.equal(await one("select address r from lwb_web_orders where mobile='9825044444'"),null);
 await db.exec("insert into user_profiles values('40000000-0000-4000-8000-000000000001','admin',true,'BOSS'); create or replace function auth.uid() returns uuid language sql as $$ select '40000000-0000-4000-8000-000000000001'::uuid $$");
 await db.query("insert into lwb_customer_master(id,customer_name,mobile,area) values($1,'JAY AMBE',$2,'KAMREJ')",[P(7),M]);
 await db.exec("insert into orders(id,order_no,customer_name) values('30000000-0000-4000-8000-000000000007','LXY-00777','JAY AMBE')");
 await db.query("select lwb_web_order_done($1,'30000000-0000-4000-8000-000000000007')",[id]);
 const c=(await db.query('select contact_person,area from lwb_customer_master where id=$1',[P(7)])).rows[0];
 assert.deepEqual(c,{contact_person:'RAMESH',area:'KAMREJ'});
 assert.equal(await one('select status r from lwb_web_orders where id=$1',[id]),'PO_MADE');assert.equal((await sheet(M,[])).is_new,false);
 for(const role of ['anon','authenticated']){await db.exec('SET ROLE '+role);await assert.rejects(db.query('select * from lwb_wa_customers'),/permission denied/);await db.exec('RESET ROLE');}
});
test('new customer sends a location instead of the address: it is on the order; one of the two is needed',async()=>{
 const M='9000000066';
 await assert.rejects(db.query("insert into lwb_wa_customers(mobile,firm,name) values('9000000065','AB','CD')"),/place_chk/);
 await assert.rejects(db.query("insert into lwb_wa_customers(mobile,firm,name,geo_lat,geo_lng,geo_acc) values('9000000065','AB','CD',51,0,5)"),/check constraint/);
 await db.query("insert into lwb_wa_customers(mobile,firm,name,geo_lat,geo_lng,geo_acc) values($1,'AB','CD',21.2,72.85,20)",[M]);
 const id=Number((await one("select lwb_web_order_intake($1::jsonb,'WHATSAPP') r",[J({mobile:M,name:'CD',shop:'AB',city:'',brand:CC,items:small})])).ref.slice(2));
 const w=(await db.query('select address,geo_lat,geo_lng,geo_acc::int acc from lwb_web_orders where id=$1',[id])).rows[0];
 assert.deepEqual(w,{address:null,geo_lat:21.2,geo_lng:72.85,acc:20});
});
test('party added for a new customer order gets grade C; an old party or a set grade is not changed',async()=>{
 const slab=(await f('lwb_party_slab_setup.sql'));const a=slab.indexOf('CREATE OR REPLACE FUNCTION public.lwb_party_slab_guard');
 await db.exec(slab.slice(a,slab.indexOf('$fn$;',a)+5)+' CREATE TRIGGER g BEFORE UPDATE ON lwb_customer_master FOR EACH ROW EXECUTE FUNCTION lwb_party_slab_guard()');
 const run=async(n,when,grade)=>{
  const M='900000008'+n,O='30000000-0000-4000-8000-00000000008'+n,C='20000000-0000-4000-8000-00000000008'+n;
  const id=Number((await one("select lwb_web_order_intake($1::jsonb,'WHATSAPP') r",[J({mobile:M,name:'TEST',shop:'SHOP '+n,brand:CC,items:small})])).ref.slice(2));
  await db.query('insert into lwb_customer_master(id,customer_name,mobile,rate_slab_code,created_at) values($1,$2,$3,$4,now()+$5::interval)',[C,'SHOP '+n,M,grade,when]);
  await db.query('insert into orders(id,order_no,customer_name) values($1,$2,$3)',[O,'LXY-0088'+n,'SHOP '+n]);
  await db.query('select lwb_web_order_done($1,$2)',[id,O]);
  return [await one('select rate_slab_code r from lwb_customer_master where id=$1',[C]),(await db.query('select old_code,new_code from lwb_party_slab_log where customer_id=$1',[C])).rows,M];
 };
 const n=await run(1,'1 minute',null);assert.deepEqual(n.slice(0,2),['s12',[{old_code:null,new_code:'s12'}]]);
 assert.equal((await sheet(n[2],[{sku:'2.25L COKE',qty:80}])).rates['2.25L COKE'],665);
 assert.deepEqual((await run(2,'-1 day',null)).slice(0,2),[null,[]]);
 assert.deepEqual((await run(3,'1 minute','s10')).slice(0,2),['s10',[]]);
});
// lwb_grade_rates_only_setup.sql (31 Dec 2026)
test('rates by grade only: own grade at any weight; no grade = no Coca-Cola rate, other products keep the last one',async()=>{
 const sql=await f('lwb_grade_rates_only_setup.sql'),web=sql.match(/DO \$web\$[\s\S]*?END \$web\$;/)[0];
 await db.exec("update lwb_rate_slabs set min_kg=null");await db.exec(web);await db.exec(web);
 for(const items of [small,big]){const q=await quote('9825011111',items);assert.equal(q.lines[0].rate,660);assert.equal(q.more,null);assert.equal((await sheet('9825011111',items)).rates['2.25L COKE'],660)}
 await db.query("insert into order_items(order_id,sku_name,rate) values('30000000-0000-4000-8000-000000000001','CHARGE',150)");
 const q=await quote('9825044444',[{sku:'250ML COKE',qty:5},{sku:'CHARGE',qty:2}]);assert.deepEqual(q.lines.map(l=>l.rate),[null,150]);
 assert.deepEqual((await sheet('9825044444',[])).rates,{CHARGE:150});
});

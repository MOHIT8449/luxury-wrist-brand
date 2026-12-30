import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_unload_setup.sql (Mohit, 29 Dec 2026: Start unloading, damaged plates by sticker) with the real vehicle check, documents and stock files.
const ids={admin:'00000000-0000-4000-8000-000000000001',head:'00000000-0000-4000-8000-000000000002',
  godown:'00000000-0000-4000-8000-000000000003',godown2:'00000000-0000-4000-8000-000000000009',
  acc:'00000000-0000-4000-8000-000000000004',sales:'00000000-0000-4000-8000-000000000005'};
const roles={admin:'admin',head:'manager',godown:'warehouse',godown2:'warehouse',acc:'accounts',sales:'sales'};
const sku={rg:'10000000-0000-4000-8000-000000000001',pp:'10000000-0000-4000-8000-000000000002'};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE TABLE public.lwb_user_page_access(user_id uuid,extra text[]);
CREATE FUNCTION public.lwb_has_page(p text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE TABLE public.erp_notifications(id bigserial primary key,user_id uuid,title text,message text,notification_type text,order_id uuid,is_read boolean not null default false,created_at timestamptz default now());
CREATE TABLE public.sku_master(id uuid primary key,sku_name text,pcs_per_case int,is_active boolean default true,cases_per_pallet int,company_id uuid,pack_unit text);
CREATE TABLE public.lwb_companies(id uuid primary key,pack_unit text);
CREATE TABLE public.lwb_goods_inward(id uuid primary key default gen_random_uuid(),invoice_no text,supplier_id uuid,supplier_name text,
  invoice_date date,received_date date,vehicle_no text,driver_name text,driver_mobile text,created_at timestamptz default now());
CREATE TABLE public.lwb_goods_inward_items(id bigserial primary key,inward_id uuid,sku_id uuid,cases int,pcs int,quantity_pcs int);
CREATE VIEW public.lwb_live_stock AS SELECT s.id AS sku_id,s.sku_name,s.pcs_per_case,
  coalesce((SELECT sum(i.quantity_pcs) FROM public.lwb_goods_inward_items i WHERE i.sku_id=s.id),0) AS saleable_pcs,0::bigint AS damaged_pcs
  FROM public.sku_master s;
CREATE TABLE public.orders(id uuid primary key,status text);
CREATE TABLE public.order_items(id bigserial primary key,order_id uuid,loaded_qty numeric);
CREATE TABLE public.dispatch_assignments(id bigserial primary key,order_id uuid,loading_completed_at timestamptz);
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id bigserial primary key,bucket_id text,name text);
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
CREATE FUNCTION storage.filename(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT (string_to_array(name,'/'))[array_length(string_to_array(name,'/'),1)] $$;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA public, auth, storage TO authenticated;
GRANT SELECT, INSERT ON storage.objects TO authenticated;
GRANT USAGE ON SEQUENCE storage.objects_id_seq TO authenticated;
GRANT SELECT ON public.lwb_goods_inward, public.lwb_goods_inward_items, public.sku_master TO authenticated;
`);
for(const [k,id] of Object.entries(ids))await db.query('insert into user_profiles values($1,$2,true,$3)',[id,roles[k].toUpperCase(),'Name '+k]);
await db.query("insert into sku_master values($1,'RG 4G',24,true),($2,'PASS PASS',12,true)",[sku.rg,sku.pp]);
const file=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
for(const f of ['lwb_task_management_setup.sql','lwb_documents_setup.sql','lwb_purchase_claim_setup.sql','lwb_purchase_register_setup.sql','lwb_stock_transfer_setup.sql'])await db.exec(await file(f));
await db.exec('GRANT SELECT ON public.lwb_live_stock TO authenticated');
const mine=await file('lwb_purchase_damage_report_setup.sql');
await db.exec(mine);await db.exec(mine); // safe to run again
const opt=await file('lwb_purchase_time_optional_setup.sql');await db.exec(opt);await db.exec(opt);
await db.exec(await file('lwb_purchase_arrived_all_setup.sql'));
const gms=await file('lwb_godown_manager_scope_setup.sql');await db.exec(gms);await db.exec(gms);

for(const f of ['lwb_purchase_gasless_setup.sql','lwb_purchase_claim_batch_setup.sql'])await db.exec(await file(f));
await db.exec(`
CREATE FUNCTION public.lwb_gate_today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION public.lwb_gate_role(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT lower(role) FROM public.user_profiles WHERE id=p $$;
CREATE FUNCTION public.lwb_gate_name(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT full_name FROM public.user_profiles WHERE id=p $$;
CREATE FUNCTION public.lwb_gate_is_holder(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p='${ids.godown}'::uuid $$;
CREATE FUNCTION public.lwb_gate_add_log(k text,t text,v text,o uuid[],i uuid,d jsonb,n text) RETURNS bigint LANGUAGE sql AS $$ SELECT 1::bigint $$;
CREATE TABLE public.lwb_gate_log(id bigserial,note text,kind text,inward_id uuid,detail jsonb,at timestamptz default now());
CREATE FUNCTION public.lwb_gate_bell(u uuid[],k text,t text,m text,rt text,ri text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.lwb_gate_tablet_live(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'ok' $$;`);
await db.exec(await file('lwb_gate_purchase_in_setup.sql'));
await db.exec((await file('lwb_gate_tablet_setup.sql')).match(/CREATE OR REPLACE FUNCTION public\.lwb_gate_tablet_gate[\s\S]*?\$fn\$;/)[0]);
const un=await file('lwb_unload_setup.sql');await db.exec(un);await db.exec(un); // safe to run again
const sub=await file('lwb_unload_submit_setup.sql');await db.exec(sub);await db.exec(sub);
await db.exec('alter table lwb_goods_inward add created_by uuid default auth.uid(); alter table lwb_tasks add if not exists auto_data jsonb; create table lwb_salesmen(user_id uuid primary key,head_id uuid)');
await db.exec(await file('lwb_task_center_setup.sql'));await db.exec((await file('lwb_task_auto_links_setup.sql')).match(/CREATE OR REPLACE FUNCTION public\.lwb_task_auto_put[\s\S]*?\$fn\$;/)[0]);
const vq=await file('lwb_vehicle_query_setup.sql');await db.exec(vq);await db.exec(vq);
async function as(who){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||''])}
async function call(q,args=[]){await db.exec('SET ROLE authenticated');try{return (await db.query(q,args)).rows}finally{await db.exec('RESET ROLE')}}
// A purchase entry: header + lines in one transaction (like lwb_post_goods_inward).
async function bill(inv,lines=[[sku.rg,10],[sku.pp,5]],veh='GJ05AB1234'){
  await as('head');let id;
  await db.transaction(async tx=>{
    id=(await tx.query("insert into lwb_goods_inward(invoice_no,supplier_name,invoice_date,received_date,vehicle_no) values($1,'DS GROUP',current_date,current_date,$2) returning id",[inv,veh])).rows[0].id;
    for(const [s,cs] of lines){const pk=s===sku.rg?24:12;await tx.query('insert into lwb_goods_inward_items(inward_id,sku_id,cases,pcs,quantity_pcs) values($1,$2,$3,0,$4)',[id,s,cs,cs*pk])}
  });
  return id;
}

const v1=async(q,a)=>Object.values((await call(q,a))[0])[0];
const board=async(who='godown')=>{await as(who);return v1('select lwb_unload_board()')};
const veh=async v=>(await board()).vehicles.filter(x=>x.veh===v&&!x.chk);
const gate=async(inv,v)=>{await as('godown');return v1('select lwb_gate_purchase_in_add($1,$2,$3,$4)',[inv,v,'BHARAT','9800000002'])};
const start=async(v,who='godown')=>{await as(who);return v1('select lwb_unload_start($1)',[v])};
const act=async(id,w)=>{await as('godown');await call('select lwb_unload_do($1,$2)',[id,w])};
const plate=async(u,x={},who='godown')=>{await as(who);return v1('select lwb_unload_plate($1)',[JSON.stringify({unload:u,sku:sku.rg,issue:'DAMAGE',cs:'2',pc:'',batch:'6l03 ma1c1b',plate:'000000000061284494',code:'106590',bb:'2027-06-01',pcases:'48',...x})])};
const photo=async(id,n='a',who='godown')=>{const p='PLATE/'+id+'/DAMAGE/'+ids[who].replaceAll('-','')+'-'+n+'.jpg';await as(who);await call("insert into storage.objects(bucket_id,name) values('lwb-documents',$1)",[p]);await call('select lwb_unload_photo($1,$2,$3,$4)',[id,p,'image/jpeg',900]);return p};
const forBill=async(b,who='godown')=>{await as(who);return v1('select lwb_unload_for_bill($1)',[b])};
const use=async(b,l,undo=false)=>{await as('godown');return v1('select lwb_unload_use($1,$2,$3)',[b,l,undo])};
const report=async(b,items)=>{await as('godown');await call("select lwb_purchase_damage_report($1,current_date,'',$2)",[b,JSON.stringify(items)]);await call('select lwb_purchase_check_batches($1,$2)',[b,JSON.stringify(items)])};
const docs=b=>db.query("select path from lwb_documents where entity_type='PURCHASE_BILL' and entity_id=$1 and doc_type='DAMAGE'",[b]).then(r=>r.rows.length);
const T=b=>db.query('select time_in,time_out from lwb_goods_inward where id=$1',[b]).then(r=>r.rows[0]);

test('gate vehicle without a bill: start, damage, plate with photo, finish; the bill made later fills itself',async()=>{
  await gate('7001','GJ05 BX 0033');await gate('7002','GJ05BX0033');
  let [x,...more]=await veh('GJ05BX0033');assert.equal(more.length,0,'two invoices, one vehicle');assert.deepEqual(x.invs,['7001','7002']);assert.equal(x.unload,null);assert.equal(x.driver,'BHARAT');
  const u=await start('gj05-bx-0033');await assert.rejects(start('GJ05BX0033'),/already started/);
  await assert.rejects(act(u,'FINISH'),/First press/);await act(u,'DAMAGE');await assert.rejects(act(u,'FINISH'),/Add the damaged plate/);
  const p=await plate(u);const path=await photo(p);await assert.rejects(act(u,'NO_DAMAGE'),/Remove the 1/);await assert.rejects(act(u,'CANCEL'),/Remove the 1/);
  [x]=await veh('GJ05BX0033');assert.equal(x.unload.damage,true);assert.equal(x.unload.plates[0].batch,'6L03MA1C1B');assert.deepEqual(x.unload.plates[0].photos,[path]);assert.equal((await board()).codes['106590'],sku.rg);
  await act(u,'FINISH');
  // by hand, as before Submit report (a vehicle whose report did not go by itself)
  await db.exec('alter table lwb_goods_inward disable trigger trg_lwb_unload_report');const b=await bill('7001',[[sku.rg,10]],'GJ05BX0033'),b2=await bill('7002',[[sku.pp,5]],'GJ05BX0033');await db.exec('alter table lwb_goods_inward enable trigger trg_lwb_unload_report');
  let f=await forBill(b);assert.equal(f.plates.length,1);assert.ok(f.gate_at&&f.end);f=await forBill(b2);assert.equal(f.plates.length,0);assert.equal(f.other.length,1);
  assert.equal(await use(b,[p]),1);assert.equal(await docs(b),1);assert.equal((await forBill(b)).plates.length,1,'no check yet: still waiting');
  assert.equal(await use(b,[p],true),1);assert.equal(await docs(b),0);await use(b,[p]);
  await report(b,[{sku_id:sku.rg,sku_name:'RG 4G',pcs_per_case:24,issue:'DAMAGE',cases:2,pcs:0,batch_no:'6L03MA1C1B'}]);
  assert.equal((await forBill(b)).plates.length,0);assert.equal(await docs(b),1);
  [x]=await veh('GJ05BX0033');assert.equal(x.unload.plates[0].used,true);assert.equal(x.unload.plates[0].photos.length,1);
  await assert.rejects(plate(u,{id:p}),/already in the vehicle check/);await as('godown');await assert.rejects(call('select lwb_unload_plate_remove($1)',[p]),/already in the vehicle check/);
  await as('head');const r=(await v1('select lwb_unload_batches(current_date-1,current_date+1)')).find(r=>r.batch==='6L03MA1C1B');
  assert.deepEqual([r.cs,r.issue,r.inv,r.status,r.plates],[2,'DAMAGE','7001','PENDING',1]);
});

test('bill already made: Start fills Time In, finish fills Time Out; same vehicle again is a new visit',async()=>{
  const b=await bill('7010',[[sku.rg,10]],'DD01E9706');let [x]=await veh('DD01E9706');assert.equal(x.bills[0].id,b);
  const u=await start('DD01E9706');assert.ok((await T(b)).time_in);await act(u,'NO_DAMAGE');await act(u,'FINISH');assert.ok((await T(b)).time_out);
  assert.equal((await forBill(b)).damage,false);
  await gate('7011','DD01E9706');const l=await veh('DD01E9706');assert.equal(l.length,2);assert.deepEqual(l.find(x=>!x.unload).invs,['7011']);
  const u2=await start('DD01E9706');assert.notEqual(u,u2);await act(u2,'CANCEL');assert.equal((await veh('DD01E9706')).find(x=>x.invs.includes('7011')).unload,null);
});

test('a vehicle checked the old way is not asked again; an unloading nobody finished does not block the next day',async()=>{
  const b=await bill('7020',[[sku.rg,10]],'GJ05AA2020');await gate('7020','GJ05AA2020');assert.equal((await veh('GJ05AA2020')).length,1);await report(b,[]);assert.equal((await veh('GJ05AA2020')).length,0);
  const u=await start('GJ05AA2121');await db.query("update lwb_unload set started_at=now()-interval '30 hours',day=current_date-2 where id=$1",[u]);
  await gate('7021','GJ05AA2121');assert.equal((await veh('GJ05AA2121'))[0].unload,null);assert.notEqual(await start('GJ05AA2121'),u);
});

test('plate rules: sticker or No sticker, not twice, not more than the plate, whole numbers',async()=>{
  const u=await start('GJ05AA3030'),n={plate:'000000000099999999'};
  await assert.rejects(plate(u),/already added \(2 cases, vehicle GJ05BX0033\)/);await assert.rejects(plate(u,{...n,batch:''}),/No sticker/);await assert.rejects(plate(u,{...n,cs:'49'}),/it has 48 cases/);
  await assert.rejects(plate(u,{...n,cs:'1.5'}),/whole numbers/);await assert.rejects(plate(u,{...n,cs:'0'}),/cases or PCS/);await assert.rejects(plate(u,{...n,issue:'X'}),/Choose Damage/);await assert.rejects(plate(u,{...n,sku:''}),/Choose the item/);
  const p=await plate(u,n);await assert.rejects(plate(u,n),/already added/);assert.ok(await plate(u,{...n,issue:'GASLESS'}),'same plate, other type');
  await plate(u,{...n,id:p,cs:'3',sku:sku.pp});const ns=await plate(u,{nosticker:true,batch:'',cs:'1',pcases:''});
  const pl=(await veh('GJ05AA3030'))[0].unload.plates;assert.equal(pl.find(x=>x.id===p).cs,3);assert.deepEqual([pl.find(x=>x.id===ns).plate,pl.find(x=>x.id===ns).nosticker],[null,true]);
  assert.equal((await board()).codes['106590'],sku.pp,'the last choice for a product code counts');
  await as('godown');await call('select lwb_unload_plate_remove($1)',[ns]);assert.equal((await veh('GJ05AA3030'))[0].unload.plates.length,2);
});

test('rights: Salesman nothing, Accounts only the vehicle check, tables closed, tablet list has the calls',async()=>{
  await assert.rejects(board('sales'),/Only Admin/);await assert.rejects(board('acc'),/Only Admin/);await assert.rejects(start('GJ05AA4040','sales'),/Only Admin/);await assert.rejects(plate(1,{},'acc'),/Only Admin/);
  const b=await bill('7050',[[sku.rg,1]],'GJ05AA5050');assert.equal(await forBill(b,'head'),null);await assert.rejects(forBill(b,'sales'),/Only Admin/);
  await as('godown');await assert.rejects(v1('select lwb_unload_batches(current_date,current_date)'),/Only Admin/);
  for(const t of ['lwb_unload','lwb_unload_plates','lwb_unload_codes'])await assert.rejects(call('select * from '+t),/permission denied/);
  const a=async f=>(await db.query("select has_function_privilege('anon',$1,'execute') a,has_function_privilege('authenticated',$1,'execute') u",[f])).rows[0];
  assert.deepEqual(await a('public.lwb_unload_plate(jsonb)'),{a:false,u:true});assert.deepEqual(await a('public.lwb_unload_plate_json(bigint)'),{a:false,u:false});
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({session_id:'11111111-1111-4111-8111-111111111111'})]);
  for(const f of ['board','start','do','plate','plate_remove','photo','for_bill','use'])await db.query('select lwb_gate_tablet_gate($1)',['/rest/v1/rpc/lwb_unload_'+f]);
  await assert.rejects(db.query('select lwb_gate_tablet_gate($1)',['/rest/v1/rpc/lwb_unload_batches']),/only Gate Pass work/);
});

// Submit report ends the work (Mohit, 29 Dec 2026): no vehicle check form after it.
const submit=async(u,who='godown')=>{await as(who);return v1('select lwb_unload_submit($1)',[u])};
const lines=async b=>(await db.query('select i.sku_name s,i.issue t,i.batch_no b,i.cases c,i.pcs p from lwb_purchase_check_items i join lwb_purchase_checks c on c.id=i.check_id where c.inward_id=$1 order by 1,2,3',[b])).rows.map(r=>[r.s,r.t,r.b,r.c,r.p].join('|'));
const P=n=>({plate:'0000000001'+String(n).padStart(8,'0')});
test('Submit report: same batch one line, other batch / item own line, photos and time on the bill',async()=>{
  const b=await bill('8001',[[sku.rg,100],[sku.pp,50]],'GJ05CC0001'),u=await start('GJ05CC0001');await assert.rejects(submit(u),/First press/);await act(u,'DAMAGE');await assert.rejects(submit(u),/Add the damaged plate/);
  const a=await plate(u,{...P(1),batch:'B1',cs:'10'});await plate(u,{...P(2),batch:'B1',cs:'5',pc:'3'});await plate(u,{...P(3),batch:'B2',cs:'4'});await plate(u,{...P(4),batch:'B1',cs:'1',issue:'GASLESS'});await plate(u,{...P(5),batch:'B1',cs:'2',sku:sku.pp});
  await photo(a,'1-endx');await assert.rejects(submit(u,'acc'),/Only Admin/);const r=await submit(u);assert.deepEqual(r,{sent:['8001'],left:[],bills:1});
  assert.deepEqual(await lines(b),['PASS PASS|DAMAGE|B1|2|0','RG 4G|DAMAGE|B1|15|3','RG 4G|DAMAGE|B2|4|0','RG 4G|GASLESS|B1|1|0']);assert.equal(await docs(b),1);const t=await T(b);assert.ok(t.time_in&&t.time_out);
  assert.match((await db.query("select message m from erp_notifications where ref_id=$1 and notification_type='PURCHASE_DAMAGE' limit 1",[b])).rows[0].m,/Photos 1\./);
  assert.deepEqual((await submit(u)).sent,[],'pressed twice: nothing new');
  await plate(u,{...P(6),batch:'B2',cs:'1'});assert.deepEqual((await submit(u)).sent,['8001']);assert.deepEqual((await lines(b))[2],'RG 4G|DAMAGE|B2|5|0','a plate found later is added');
  await db.query("update lwb_purchase_checks set claim_status='SENT' where inward_id=$1",[b]);await plate(u,{...P(7),batch:'B2',cs:'1'});await assert.rejects(submit(u),/already with the company/);assert.equal((await lines(b)).length,4);
});
test('two bills, no damage, item in no bill, more than the bill',async()=>{
  const ck=async b=>(await db.query('select has_damage d from lwb_purchase_checks where inward_id=$1',[b])).rows[0]?.d;
  let a=await bill('8011',[[sku.pp,5]],'GJ05CC0002'),b=await bill('8012',[[sku.rg,10]],'GJ05CC0002'),u=await start('GJ05CC0002');await plate(u,P(11));
  assert.deepEqual((await submit(u)).sent.sort(),['8011','8012']);assert.deepEqual([await ck(a),await ck(b)],[false,true]);
  a=await bill('8013',[[sku.pp,5]],'GJ05CC0003');u=await start('GJ05CC0003');await act(u,'NO_DAMAGE');assert.deepEqual((await submit(u)).sent,['8013']);assert.equal(await ck(a),false);
  a=await bill('8014',[[sku.pp,5]],'GJ05CC0004');u=await start('GJ05CC0004');const p=await plate(u,P(12));let r=await submit(u);assert.deepEqual([r.sent,r.left],[[],['RG 4G']]);assert.equal(await ck(a),undefined,'not called All OK');
  await plate(u,{...P(12),id:p,sku:sku.pp,cs:'6'});r=await submit(u);assert.deepEqual(r.left,['PASS PASS'],'6 cases, bill has 5');await plate(u,{...P(12),id:p,sku:sku.pp,cs:'5'});assert.deepEqual((await submit(u)).left,[]);assert.equal(await ck(a),true);
});
test('bill made after the report: checked by itself, stock moved, never stops the bill',async()=>{
  await gate('8021','GJ05CC0005');const u=await start('GJ05CC0005'),p=await plate(u,P(21));await photo(p,'2-endx');assert.deepEqual(await submit(u),{sent:[],left:['RG 4G'],bills:0});
  const b=await bill('8021',[[sku.rg,10]],'GJ05CC0005');assert.deepEqual(await lines(b),['RG 4G|DAMAGE|6L03MA1C1B|2|0']);assert.equal(await docs(b),1);assert.ok((await T(b)).time_out);
  const s=(await db.query("select tgname from pg_trigger where tgname='trg_lwb_pdr_stock'")).rows.length;assert.equal(s,1);
  await gate('8022','GJ05CC0006');const u2=await start('GJ05CC0006');await act(u2,'NO_DAMAGE');const early=await bill('8022',[[sku.rg,1]],'GJ05CC0006');assert.deepEqual(await lines(early),[]);assert.equal((await db.query('select 1 from lwb_purchase_checks where inward_id=$1',[early])).rows.length,0,'unloading not finished: waits');
  await gate('8031','GJ05CC0008');await gate('8032','GJ05CC0008');const u4=await start('GJ05CC0008');await plate(u4,P(24));await submit(u4);const w1=await bill('8032',[[sku.pp,5]],'GJ05CC0008'),ch=async b=>(await db.query('select has_damage d from lwb_purchase_checks where inward_id=$1',[b])).rows[0]?.d;assert.equal(await ch(w1),undefined);const w2=await bill('8031',[[sku.rg,5]],'GJ05CC0008');assert.deepEqual([await ch(w1),await ch(w2)],[false,true],'the first bill waited for the plate');
  await gate('8023','GJ05CC0007');const u3=await start('GJ05CC0007');await plate(u3,{...P(23),cs:'9'});await submit(u3);const small=await bill('8023',[[sku.rg,1]],'GJ05CC0007');assert.ok(small);assert.deepEqual(await lines(small),[]);
  await db.query('select lwb_gate_tablet_gate($1)',['/rest/v1/rpc/lwb_unload_submit']);
  assert.equal((await db.query("select has_function_privilege('authenticated','public.lwb_unload_report(uuid)','execute') a")).rows[0].a,false);
});

// One list and a task for a vehicle with a query (Mohit, 30 Dec 2026).
const tasks=async v=>(await db.query("select t.*,p.full_name who from lwb_tasks t join user_profiles p on p.id=t.assigned_to where auto_key like 'VEHICLE_QUERY:%' and auto_data->>'veh'=$1 order by id",[v])).rows;
const update=async(who,id,st,note)=>{await as(who);return v1('select lwb_task_update($1,$2,$3)',[id,st,note])};
test('query: one task per vehicle for the Sales Head, update shows in the list, settled closes it; All OK gives none',async()=>{
  const V='GJ05DD0001',b1=await bill('9001',[[sku.rg,100]],V),b2=await bill('9002',[[sku.pp,50]],V);let x=(await veh(V))[0];assert.equal(x.unload,null);assert.deepEqual(x.query,[]);assert.equal(x.task,null);assert.equal(x.bills[0].cs,100);
  const u=await start(V);x=(await veh(V))[0];assert.ok(x.unload&&!x.unload.end);await plate(u,{...P(31),batch:'Q1',cs:'10'});await plate(u,{...P(32),batch:'Q2',cs:'2',sku:sku.pp,issue:'GASLESS'});assert.equal((await tasks(V)).length,0,'not before the report');
  await submit(u);let t=await tasks(V);assert.equal(t.length,1);assert.equal(t[0].who,'Name head');assert.equal(t[0].title,'🚛 '+V+' · Damage 10 cs, Gasless 2 cs');assert.match(t[0].details,/Damage · RG 4G · 10 cs · Batch Q1 · Inv 9001\nGasless · PASS PASS · 2 cs · Batch Q2 · Inv 9002/);assert.equal(t[0].proof,'NOTE');assert.equal(t[0].auto_data.by,'Name godown');
  x=(await veh(V))[0];assert.deepEqual(x.query.map(q=>[q.what,q.qty,q.batch]),[['Damage','10 cs','Q1'],['Gasless','2 cs','Q2']]);assert.deepEqual([x.task.status,x.task.to,x.task.note,x.task.mine],['OPEN','Name head',null,false]);
  assert.equal(Number((await db.query("select count(*) n from erp_notifications where user_id=$1 and notification_type='TASK_NEW' and message like '%'||$2||'%'",[ids.head,V])).rows[0].n),1);
  await update('head',t[0].id,'IN_PROGRESS','Mail sent to the company');x=(await veh(V))[0];assert.deepEqual([x.task.status,x.task.note.t,x.task.note.by],['IN_PROGRESS','Mail sent to the company','Name head']);
  await db.query("update lwb_purchase_checks set claim_status='SENT' where inward_id=$1",[b1]);assert.equal((await tasks(V))[0].status,'IN_PROGRESS','the claim changes nothing here');
  await assert.rejects(update('head',t[0].id,'DONE',''),/note needed/);await update('head',t[0].id,'DONE','Credit note received');x=(await veh(V))[0];assert.deepEqual([x.task.status,x.task.note.t],['DONE','Credit note received']);
  await db.query("update lwb_purchase_checks set claim_status='APPROVED' where inward_id=$1",[b1]);assert.equal((await tasks(V)).length,1,'no second task for the same goods');
  const k=await bill('9003',[[sku.rg,5]],'GJ05DD0002'),u2=await start('GJ05DD0002');await act(u2,'NO_DAMAGE');await submit(u2);assert.equal((await tasks('GJ05DD0002')).length,0);x=(await veh('GJ05DD0002'))[0];assert.ok(x.unload.end&&x.bills[0].checked);assert.deepEqual(x.query,[]);
});
test('query: no bill yet, bill later keeps one task; more goods ask again; corrected to All OK closes; mismatch; old report makes none',async()=>{
  let V='GJ05DD0003';await gate('9011',V);let u=await start(V);await plate(u,{...P(41),cs:'3'});await submit(u);let t=await tasks(V);assert.equal(t.length,1);assert.equal(t[0].who,'Name head','most purchase bills');assert.match(t[0].details,/bill not made yet/);
  const b=await bill('9011',[[sku.rg,10]],V);t=await tasks(V);assert.equal(t.length,1);assert.match(t[0].details,/Inv 9011/);assert.match(t[0].link_id,/report=/);await update('head',t[0].id,'IN_PROGRESS','Looking');
  await plate(u,{...P(42),cs:'1'});await submit(u);t=await tasks(V);assert.deepEqual([t.length,t[0].status,t[0].title],[1,'OPEN','🚛 '+V+' · Damage 4 cs']);
  await report(b,[]);t=await tasks(V);assert.equal(t[0].status,'DONE');assert.equal(t[0].closed_by_name,'System');
  V='GJ05DD0004';const m=await bill('9021',[[sku.rg,10]],V);await db.query("insert into lwb_gate_log(kind,inward_id,detail) values('MISMATCH',$1,$2)",[m,JSON.stringify([{what:'WRONG_SKU',billed_sku:'RG 4G',got_sku:'PASS PASS',cs:'5',pcs:''}])]);
  t=await tasks(V);assert.equal(t[0].title,'🚛 '+V+' · Wrong item 5 cs');u=await start(V);await act(u,'NO_DAMAGE');await submit(u);t=await tasks(V);assert.deepEqual([t.length,t[0].status],[1,'OPEN'],'All OK does not remove the wrong item');assert.equal((await veh(V))[0].query[0].note,'billed RG 4G');
  const o=await bill('9031',[[sku.rg,10]],'GJ05DD0005');await db.exec('alter table lwb_purchase_checks disable trigger trg_lwb_vehicle_query');await report(o,[{sku_id:sku.rg,sku_name:'RG 4G',pcs_per_case:24,issue:'DAMAGE',cases:2,pcs:0}]);await db.query("update lwb_purchase_checks set created_at=now()-interval '9 days' where inward_id=$1",[o]);await db.exec('alter table lwb_purchase_checks enable trigger trg_lwb_vehicle_query');
  await db.query("update lwb_purchase_checks set claim_status='SENT' where inward_id=$1",[o]);assert.equal((await tasks('GJ05DD0005')).length,0);
  const od=(await board()).vehicles.filter(x=>x.veh==='GJ05DD0005'&&x.chk);assert.equal(od.length,0,'9 days old');const ow=await bill('9041',[[sku.rg,10]],'GJ05DD0006');await report(ow,[{sku_id:sku.rg,sku_name:'RG 4G',pcs_per_case:24,issue:'GASLESS',cases:2,pcs:0}]);const oc=(await board()).vehicles.filter(x=>x.veh==='GJ05DD0006');assert.equal(oc.length,1);assert.deepEqual([oc[0].query[0].what,oc[0].task.status,oc[0].unload],['Gasless','OPEN',null],'checked without Start unloading: in the list with its task');
  await db.query('update lwb_unload set day=day-5,started_at=started_at-interval \'5 days\',ended_at=ended_at-interval \'5 days\' where vehicle_no=$1',['GJ05DD0002']);await db.query("update lwb_goods_inward set received_date=received_date-5 where vehicle_no='GJ05DD0002'");
  const l=await veh('GJ05DD0002');assert.equal(l.length,1);assert.equal(l[0].bills.length,1,'unloaded vehicles stay 7 days with their bill');
  for(const f of ['lwb_vehicle_query(bigint,uuid[])','lwb_vehicle_query_sync(bigint,uuid)'])assert.equal((await db.query("select has_function_privilege('authenticated',$1,'execute') a",['public.'+f])).rows[0].a,false);
});

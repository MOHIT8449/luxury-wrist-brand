import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_gate_photo_setup.sql with the real document functions: who may add and see the photos of a return.
const f=n=>readFile(new URL('../../'+n,import.meta.url),'utf8'),id=n=>'00000000-0000-4000-8000-00000000000'+n;
const U={admin:id(1),head:id(2),godown:id(3),acc:id(4),mine:id(5),other:id(6),driver:id(7)},R={wait:id(8),done:id(9)},BILL='10000000-0000-4000-8000-000000000001';
const db=new PGlite();
await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('t.uid',true),'')::uuid $$;
CREATE TABLE user_profiles(id uuid primary key,role text,active boolean,full_name text);
CREATE FUNCTION lwb_has_page(p text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id bigserial,bucket_id text,name text);
CREATE FUNCTION storage.foldername(n text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(n,'/'))[1:array_length(string_to_array(n,'/'),1)-1] $$;
CREATE FUNCTION storage.filename(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(n,'/'))[array_length(string_to_array(n,'/'),1)] $$;
CREATE TABLE lwb_gate_returns(id uuid primary key,status text,salesman uuid);CREATE TABLE lwb_goods_inward(id uuid primary key);
CREATE FUNCTION lwb_gate_tablet_gate(p text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF p IN ('lwb_gate_return_add','x') THEN RETURN; END IF; RAISE EXCEPTION 'only Gate Pass work'; END $$;
INSERT INTO lwb_goods_inward VALUES('${BILL}');INSERT INTO lwb_gate_returns VALUES('${R.wait}','WAITING','${U.mine}'),('${R.done}','VERIFIED','${U.mine}');`);
for(const [k,r] of Object.entries({admin:'admin',head:'manager',godown:'warehouse',acc:'accounts',mine:'sales',other:'sales',driver:'driver'}))await db.query('insert into user_profiles values($1,$2,true,$3)',[U[k],r,k]);
await db.exec(await f('lwb_documents_setup.sql'));const mine=await f('lwb_gate_photo_setup.sql');await db.exec(mine);await db.exec(mine);
const as=async(w,q,a)=>{await db.query("select set_config('t.uid',$1,false)",[U[w]]);try{return {v:(await db.query(q,a)).rows[0].v}}catch(e){return {error:e.message}}};
const add=async(w,kind,rid,{file=true,by=w}={})=>{const p=`${kind}/${rid}/DAMAGE/${U[by].replace(/-/g,'')}-${Math.random()}.jpg`;if(file)await db.query("insert into storage.objects(bucket_id,name) values('lwb-documents',$1)",[p]);return as(w,'select lwb_gate_photo_add($1,$2,$3,5) v',[kind,rid,p])};
const list=(w,kind,ids)=>as(w,'select lwb_gate_photo_list($1,$2) v',[kind,ids]);
test('photos of a return: godown adds until it is verified; each sees only what is allowed',async()=>{
  assert.equal((await add('godown','GATE_RETURN',R.wait)).error,undefined);assert.match((await add('godown','GATE_RETURN',R.done)).error,/already verified/);
  for(const w of ['mine','driver','acc'])assert.match((await add(w,'GATE_RETURN',R.wait)).error,/can not upload/,w);
  assert.match((await add('godown','GATE_RETURN',R.wait,{file:false})).error,/File not found/);assert.match((await add('godown','GATE_RETURN',R.wait,{by:'admin'})).error,/Wrong file path/);
  for(const w of ['admin','head','godown','acc','mine'])assert.equal((await list(w,'GATE_RETURN',[R.wait])).v.length,1,w);
  assert.equal((await list('other','GATE_RETURN',[R.wait])).v.length,0,'another salesman');assert.match((await list('driver','GATE_RETURN',[R.wait])).error,/can not view/);
});
test('purchase bill damage photos; nothing else through these functions; the tablet may call both',async()=>{
  assert.equal((await add('godown','PURCHASE_BILL',BILL)).error,undefined);assert.equal((await list('godown','PURCHASE_BILL',[BILL])).v[0].id,BILL);assert.match((await list('mine','PURCHASE_BILL',[BILL])).error,/can not view/);
  assert.match((await add('admin','STAFF',R.wait)).error,/Unknown record/);assert.match((await list('admin','STAFF',[R.wait])).error,/can not view/);
  for(const n of ['lwb_gate_photo_add','lwb_gate_photo_list','lwb_gate_return_add'])assert.equal((await as('godown','select lwb_gate_tablet_gate($1)::text v',[n])).error,undefined,n);
  assert.match((await as('godown','select lwb_gate_tablet_gate($1)::text v',['lwb_doc_list'])).error,/only Gate Pass/);
  for(const n of ['lwb_gate_photo_add(text,text,text,integer)','lwb_gate_photo_list(text,text[])'])assert.equal((await db.query("select has_function_privilege('anon',$1,'execute') v",[n])).rows[0].v,false);
});

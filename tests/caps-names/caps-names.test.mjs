import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_caps_names_setup.sql on a small PGlite database: name columns turn capital, keys / e-mail /
// Tally copies / status words stay, old values kept, masters capital on save. Run twice.
const sql=await readFile(new URL('../../lwb_caps_names_setup.sql',import.meta.url),'utf8');
async function fresh(){
  const db=new PGlite();
  await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
  CREATE TABLE public.user_profiles(id uuid primary key default gen_random_uuid(),role text,active boolean,full_name text,email text,username text);
  INSERT INTO user_profiles(role,active,full_name,email,username) VALUES('admin',true,'Mohit Vaghela','mohit@x.com','mohit');
  CREATE TABLE public.lwb_transport_master(id uuid primary key default gen_random_uuid(),transport_name text not null,is_active boolean default true);
  CREATE UNIQUE INDEX ON lwb_transport_master(upper(btrim(transport_name)));
  INSERT INTO lwb_transport_master(transport_name) VALUES('buraq logistics'),('mehta excel'),('DEVANSHI SHIPPING');
  CREATE TABLE public.lwb_customer_master(id bigserial primary key,name text unique,city text,address text,status text,gst_no text,map_url text);
  INSERT INTO lwb_customer_master(name,city,address,status,map_url) VALUES('Shree Traders','surat','Ring road','pending','https://maps.app/AbC'),('SHREE TRADERS','SURAT',null,'ok',null),('Om Store',null,null,'pending',null);
  CREATE TABLE public.orders(id uuid primary key default gen_random_uuid(),customer_name text,status text,notes text);
  INSERT INTO orders(customer_name,status,notes) VALUES('om store','pending','call before');
  CREATE FUNCTION public.order_bell() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'bell fired'; END $$;
  CREATE TRIGGER order_bell BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION order_bell();
  CREATE TABLE public.lwb_tally_parties(id bigserial primary key,name text);
  INSERT INTO lwb_tally_parties(name) VALUES('Shree Traders');
  CREATE TABLE public.lwb_sku_alias(alias_key text primary key,sku_name text);
  INSERT INTO lwb_sku_alias VALUES('maaza 250','maaza 250');
  CREATE TABLE public.lwb_documents(id bigserial primary key,doc_name text,file_name text);
  INSERT INTO lwb_documents(doc_name,file_name) VALUES('gst certificate','gst.pdf');
  CREATE TABLE public.lwb_nokey(name text); INSERT INTO lwb_nokey VALUES('abc');`);
  return db;
}
const q=async(db,s)=>(await db.query(s)).rows;

test('names turn capital, everything else stays',async()=>{
  const db=await fresh();
  await db.exec(sql);await db.exec(sql);
  assert.deepEqual((await q(db,`SELECT transport_name n FROM lwb_transport_master ORDER BY 1`)).map(r=>r.n),['BURAQ LOGISTICS','DEVANSHI SHIPPING','MEHTA EXCEL']);
  const c=await q(db,`SELECT name,city,address,status,map_url FROM lwb_customer_master ORDER BY id`);
  // name is unique: 'Shree Traders' would clash with 'SHREE TRADERS' -> left and counted as skipped
  assert.deepEqual(c[0],{name:'Shree Traders',city:'SURAT',address:'RING ROAD',status:'pending',map_url:'https://maps.app/AbC'});
  assert.equal(c[2].name,'OM STORE');
  const sk=(await q(db,`SELECT changed,skipped FROM lwb_caps_report WHERE tbl='lwb_customer_master' AND col='name' ORDER BY id LIMIT 1`))[0];
  assert.deepEqual(sk,{changed:1,skipped:1});
  const o=(await q(db,`SELECT customer_name,status,notes FROM orders`))[0];
  assert.deepEqual(o,{customer_name:'OM STORE',status:'pending',notes:'call before'},'page trigger paused, notes kept');
  assert.equal((await q(db,`SELECT name FROM lwb_tally_parties`))[0].name,'Shree Traders','Tally copy kept');
  assert.equal((await q(db,`SELECT sku_name FROM lwb_sku_alias`))[0].sku_name,'maaza 250','alias table kept');
  assert.deepEqual((await q(db,`SELECT doc_name,file_name FROM lwb_documents`))[0],{doc_name:'GST CERTIFICATE',file_name:'gst.pdf'});
  const u=(await q(db,`SELECT full_name,email,username FROM user_profiles`))[0];
  assert.deepEqual(u,{full_name:'MOHIT VAGHELA',email:'mohit@x.com',username:'mohit'});
  assert.equal((await q(db,`SELECT name FROM lwb_nokey`))[0].name,'abc','no id column: left');
  // backup has the old text, report has counts; second run changed nothing
  const b=await q(db,`SELECT tbl,col,old_value FROM lwb_caps_backup ORDER BY tbl,col,old_value`);
  assert.ok(b.some(x=>x.tbl==='lwb_transport_master'&&x.old_value==='buraq logistics'));
  assert.equal(b.length,8,JSON.stringify(b));
  const rep=await q(db,`SELECT tbl,col,changed FROM lwb_caps_report WHERE changed>0 ORDER BY 1,2`);
  assert.deepEqual(rep.map(r=>r.tbl+'.'+r.col+'='+r.changed),['lwb_customer_master.address=1','lwb_customer_master.city=1','lwb_customer_master.name=1','lwb_documents.doc_name=1','lwb_transport_master.transport_name=2','orders.customer_name=1','user_profiles.full_name=1']);
  // order trigger is back on
  await assert.rejects(db.query(`UPDATE orders SET notes='x'`),/bell fired/);
});

test('masters turn capital on save',async()=>{
  const db=await fresh();
  await db.exec(sql);
  await db.exec(`INSERT INTO lwb_transport_master(transport_name) VALUES('vikas road lines')`);
  await db.exec(`UPDATE lwb_customer_master SET city='navsari', status='done' WHERE name='OM STORE'`);
  assert.ok((await q(db,`SELECT 1 FROM lwb_transport_master WHERE transport_name='VIKAS ROAD LINES'`)).length);
  assert.deepEqual((await q(db,`SELECT city,status FROM lwb_customer_master WHERE name='OM STORE'`))[0],{city:'NAVSARI',status:'done'});
  // a non-master table has no save trigger
  await db.exec(`INSERT INTO lwb_documents(doc_name) VALUES('pan card')`);
  assert.ok((await q(db,`SELECT 1 FROM lwb_documents WHERE doc_name='pan card'`)).length);
});

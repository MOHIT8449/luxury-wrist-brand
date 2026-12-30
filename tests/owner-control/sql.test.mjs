// lwb_owner_popup_setup.sql on an empty PGlite database shaped like the live tables.
import {test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {PGlite} from '@electric-sql/pglite';
const U=n=>'00000000-0000-4000-8000-00000000000'+n,ids={admin:U(1),cash:U(2),head:U(3),admin2:U(4)};
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE user_profiles(id uuid primary key,full_name text,role text,active boolean);
CREATE FUNCTION lwb_active_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT lower(btrim(role)) FROM public.user_profiles WHERE id=auth.uid() AND active IS TRUE $$;
CREATE TABLE orders(id uuid primary key,customer_name text);
CREATE TABLE erp_notifications(id uuid default gen_random_uuid() primary key,user_id uuid not null,title text not null,message text not null,notification_type text not null,order_id uuid,is_read boolean not null default false,created_at timestamptz not null default now(),ref_type text,ref_id text);
CREATE TABLE lwb_acc_categories(id bigint primary key,kind text,name text);
CREATE TABLE lwb_acc_entries(id uuid default gen_random_uuid() primary key,entry_date date default current_date,kind text not null,category_id bigint,mode text not null,bank_id bigint,amount numeric not null,party text,ref_no text,remark text,created_by uuid not null,created_at timestamptz not null default now(),cancelled_by uuid,cancelled_at timestamptz,cancel_reason text);
CREATE TABLE lwb_tally_payments(id uuid default gen_random_uuid() primary key,receipt_id uuid not null,order_id uuid,mode text not null,amount numeric not null,remark text,created_by uuid not null,cancelled_by uuid,cancelled_at timestamptz,party text);
CREATE TABLE lwb_push_config(id int,enabled boolean,vapid_public text);INSERT INTO lwb_push_config VALUES(1,true,'x');
CREATE TABLE lwb_push_subscriptions(user_id uuid,origin text);CREATE TABLE lwb_push_jobs(notification_id text primary key);
CREATE FUNCTION lwb_pay_hidden() RETURNS boolean LANGUAGE sql AS 'select false';CREATE FUNCTION lwb_pay_note(text,text) RETURNS boolean LANGUAGE sql AS 'select false';
CREATE FUNCTION lwb_push_notify(text) RETURNS void LANGUAGE sql AS '';
CREATE FUNCTION lwb_push_enqueue() RETURNS trigger LANGUAGE plpgsql AS 'begin return new; end';
CREATE TRIGGER trg_lwb_phone_push AFTER INSERT ON erp_notifications FOR EACH ROW EXECUTE FUNCTION lwb_push_enqueue();
INSERT INTO user_profiles VALUES('${ids.admin}','MOHIT','ADMIN',true),('${ids.cash}','CASHIER','cashier',true),('${ids.head}','HEAD','manager',true),('${ids.admin2}','OLD ADMIN','admin',false);
INSERT INTO lwb_push_subscriptions VALUES('${ids.admin}','https://luxurywristbrand.com'),('${ids.head}','https://luxurywristbrand.com');
INSERT INTO lwb_acc_categories VALUES(1,'OUT','DIESEL / FUEL'),(2,'OUT','SUPPLIER PAYMENT'),(3,'IN','SCRAP SALE'),(4,'OUT','GST / TAX PAID'),(5,'OUT','CONTRA (BANK TRANSFER)');`);
const sql=await readFile(new URL('../../lwb_owner_popup_setup.sql',import.meta.url),'utf8');
await db.exec(sql);await db.exec(sql);   // safe to run again
const who=w=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[w?ids[w]:'']);
const as=async(w,q,a)=>{await who(w);await db.exec('SET ROLE '+(w?'authenticated':'anon'));try{return (await db.query(q,a)).rows}finally{await db.exec('RESET ROLE')}};
const bells=async()=>{const r=(await db.query('select user_id,notification_type t,title,message m from erp_notifications order by created_at,id')).rows;await db.exec('truncate erp_notifications,lwb_push_jobs');return r};
const entry=async(w,kind,cat,mode,amount,party,remark)=>{await who(w);return (await db.query('insert into lwb_acc_entries(kind,category_id,mode,amount,party,remark,created_by) values($1,$2,$3,$4,$5,$6,$7) returning id',[kind,cat,mode,amount,party,remark,ids[w]])).rows[0].id};
const one=async()=>{const b=await bells();assert.equal(b.length,1,JSON.stringify(b));assert.equal(b[0].user_id,ids.admin);return [b[0].t,b[0].title,b[0].m]};

test('cash entries: expense, cash out, cash in, bank and cancel each give the active Admin one bell',async()=>{
  const id=await entry('cash','OUT',1,'CASH',3500,'RAMESH','GJ05');
  assert.deepEqual(await one(),['ACC_EXPENSE','Expense','₹3,500 · Diesel / Fuel · RAMESH · Cash · GJ05. By CASHIER']);
  await db.query("update lwb_acc_entries set cancelled_at=now(),cancelled_by=$2,cancel_reason='entered twice' where id=$1",[id,ids.cash]);
  assert.deepEqual(await one(),['ACC_MONEY_CANCEL','Expense cancelled','₹3,500 · Diesel / Fuel · RAMESH · Cash · Reason: entered twice. By CASHIER']);
  for(const c of [2,4,5]){await entry('cash','OUT',c,'CASH',1234567,null,null);const b=await one();assert.equal(b[0],'ACC_MONEY_OUT');assert.match(b[2],/^₹12,34,567 · /)}
  await entry('cash','IN',3,'CASH',500);assert.equal((await one())[0],'ACC_MONEY_IN');
  await entry('cash','DEPOSIT',null,'CASH',500);assert.deepEqual((await one()).slice(0,2),['ACC_MONEY_BANK','Cash out: sent to bank']);
  await entry('admin','OUT',1,'CASH',10);assert.deepEqual(await bells(),[],'own entry');
});
test('bank statement upload does not flood',async()=>{for(let i=0;i<9;i++)await entry('cash','OUT',1,'BANK',10);assert.equal((await bells()).length,3);await entry('cash','IN',3,'BANK',10);assert.equal((await bells()).length,0)});
test('a party receipt with two cash lines and UPI = one bell with the cash; cancel = one bell',async()=>{
  await who('cash');const r='aaaaaaaa-0000-4000-8000-000000000001';
  await db.query(`insert into lwb_tally_payments(receipt_id,mode,amount,created_by,party) values('${r}','CASH',1000,'${ids.cash}','JAGDISH'),('${r}','CASH',500,'${ids.cash}','JAGDISH'),('${r}','UPI',70,'${ids.cash}','JAGDISH')`);
  assert.deepEqual(await one(),['ACC_MONEY_IN','Cash in','₹1,500 · JAGDISH · Party payment. By CASHIER']);
  await db.query('update lwb_tally_payments set cancelled_at=now()');
  assert.deepEqual((await one()).slice(1),['Cash in cancelled','₹1,500 · JAGDISH · Party payment. By CASHIER']);
  await db.query(`insert into lwb_tally_payments(receipt_id,mode,amount,created_by,party) values(gen_random_uuid(),'UPI',70,'${ids.cash}','X')`);assert.deepEqual(await bells(),[]);
});
test('a bell that fails never stops the entry',async()=>{
  await db.exec('alter table erp_notifications add constraint no check (false) not valid');
  await entry('cash','OUT',1,'CASH',7);await db.query(`insert into lwb_tally_payments(receipt_id,mode,amount,created_by) values(gen_random_uuid(),'CASH',7,'${ids.cash}')`);
  await db.exec('alter table erp_notifications drop constraint no');
  assert.equal(+(await db.query('select (select count(*) from lwb_acc_entries where amount=7)+(select count(*) from lwb_tally_payments where amount=7) n')).rows[0].n,2);
});
test('settings: Admin only; phone alert follows them for Admin and stays as before for others',async()=>{
  const put=async(u,t)=>{await db.query("insert into erp_notifications(user_id,title,message,notification_type) values($1,'t','m',$2)",[ids[u],t]);const n=(await db.query('select 1 from lwb_push_jobs')).rows.length;await db.exec('truncate lwb_push_jobs');return n};
  for(const [t,n] of [['ORDER_NEW',1],['GATE_PURCHASE_IN',1],['ACC_EXPENSE',1],['RATE_ASK',1],['BILL_TYPE_MISMATCH',1],['TALLY_BILL_DONE',0],['GPS_OUT',0],['BILL_TYPE_CHANGED',0],['ANYTHING',0],['CHAT_MSG',1]])assert.equal(await put('admin',t),n,t);
  assert.equal(await put('head','TALLY_BILL_DONE'),1);
  await as('admin',"select lwb_owner_popup_set('bills',true)");await as('admin',"select lwb_owner_popup_set('order',false)");
  assert.deepEqual([await put('admin','TALLY_BILL_DONE'),await put('admin','ORDER_NEW')],[1,0]);
  const g=(await as('admin','select lwb_owner_popup_get() g'))[0].g;
  assert.equal(g.length,11);assert.deepEqual(g.filter(x=>x.on).map(x=>x.key),['purchase','cash','expense','ok','mismatch','bills']);
  assert.equal(g.find(x=>x.key==='bills').week,3);
  for(const w of ['cash','head',null]){await assert.rejects(as(w,'select lwb_owner_popup_get()'),/Only Admin|permission denied/);await assert.rejects(as(w,"select lwb_owner_popup_set('order',true)"),/Only Admin|permission denied/)}
  await assert.rejects(as('admin',"select lwb_owner_popup_set('nope',true)"),/Unknown/);await assert.rejects(as('admin','select * from lwb_owner_popup'),/permission denied/);
});

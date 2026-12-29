import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_speed_money_calls_2_setup.sql (25 Dec 2026) must only make the money calls faster: every row, amount and right stays.
// Live functions of 25 Dec (after the Viha and bank statement changes) with made-up data, before and after the file.
const read=f=>readFile(new URL(f,import.meta.url),'utf8');
const speed=await read('../../lwb_speed_money_calls_2_setup.sql'),structure=await read('live-structure-2.sql');
const db=new PGlite();
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'authenticated'::text $$;
SET app.n = 240;`);
await db.exec(structure);await db.exec(await read('seed.sql'));await db.exec(await read('seed-2.sql'));
const norm=v=>Array.isArray(v)?v.map(norm).map(x=>JSON.stringify(x)).sort():v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,norm(v[k])])):v;
const user=i=>db.query("select set_config('request.jwt.claim.sub',md5('user'||$1::text)::uuid::text,false)",[i]);
const as=async(i,sql)=>{await user(i);try{return norm((await db.query(sql)).rows)}catch(e){return 'refused: '+e.message}};
const PARTIES="(select 'PARTY '||g n from generate_series(1,14) g union all values ('VIHA TEST'),('CASH SALE') union all select distinct lwb_order_party(customer_name,cash_buyer_name,cash_buyer_mobile) from orders where customer_name='CASH SALE')";
const CALLS={ledger:'select to_jsonb(l) j from lwb_party_ledger_b() l',balance:'select lwb_party_ledger_bal() j',billing:'select lwb_party_billing(400) j',
  outstanding:'select lwb_sales_outstanding(400) j',viha:'select lwb_viha_split() j',bank:'select lwb_bank_reco_preview(null) j',claims:'select lwb_payment_claim_list() j',
  status:'select lwb_tally_bill_status(400) j',overview:'select lwb_company_overview(d0()-90,d0()) j',
  credit:`select x.n,lwb_party_credit(x.n) a,lwb_party_credit(x.n,u('c1')) b from ${PARTIES} x`,poCredit:'select id,lwb_order_credit(id) j from (select id from orders order by id limit 40) z'};
const USERS={admin:1,accounts:2,cashier:3,manager:4,sales:5,driver:6};
const all=async()=>{const o={};for(const [u,i] of Object.entries(USERS))for(const [k,s] of Object.entries(CALLS))o[u+' '+k]=await as(i,s);return o};
const before=await all();
const src=async()=>(await db.query("select md5(string_agg(prosrc||prosecdef,'' order by proname,oid::regprocedure::text)) m from pg_proc where proname like 'lwb%'")).rows[0].m;
await db.exec(speed);const once=await src();await db.exec(speed);
const after=await all();

test('same rows, amounts and rights for every role',()=>{
  for(const k of Object.keys(before))assert.deepEqual(after[k],before[k],k);
  assert.match(before['driver billing'],/^refused/);assert.match(before['driver poCredit'],/^refused/);
  for(const k of Object.keys(CALLS))assert.ok(!/^refused/.test(before['admin '+k]),'admin '+k+': '+String(before['admin '+k]).slice(0,120));
});
test('the made-up data reaches Viha, cash sale and name groups',async()=>{
  const n=async q=>Number((await db.query(q)).rows[0].n);
  assert.ok(await n("select count(*) n from orders where billed_by='VIHA'")>5);
  assert.ok(await n("select count(*) n from orders where customer_name='CASH SALE' and cash_buyer_mobile is not null")>5);
  assert.match(JSON.stringify(before['admin ledger']),/VIHA TEST/);assert.match(JSON.stringify(before['admin ledger']),/BUYER \d \(/);
  assert.match(JSON.stringify(before['admin ledger']),/PO party PARTY 3/);
});
test('brand of every PO is the same as asked one by one',async()=>
  assert.equal(Number((await db.query('select count(*) n from orders o left join lwb_order_companies() c on c.order_id=o.id where c.company_id is distinct from lwb_order_company(o.id)')).rows[0].n),0));
test('the new helper functions stay closed to the app',async()=>{
  for(const f of ['lwb_order_companies()','lwb_viha_order_party(text)','lwb_order_party(text,text,text,text)','lwb_tally_bill_rows(integer,text[])'])
    for(const r of ['anon','authenticated'])assert.equal((await db.query('select has_function_privilege($1,$2,$3) p',[r,'public.'+f,'execute'])).rows[0].p,false,r+' '+f);
});
test('running the file twice changes nothing more',async()=>assert.equal(await src(),once));
test('a changed live function stops the file',async()=>{
  await db.exec("CREATE OR REPLACE FUNCTION public.lwb_viha_split() RETURNS jsonb LANGUAGE sql AS 'SELECT NULL::jsonb'");
  await assert.rejects(db.exec(speed),/lwb_speed2: .*lwb_viha_split.* not found/);await db.exec('ROLLBACK');
});

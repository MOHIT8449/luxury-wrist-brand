import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_speed_money_calls_setup.sql must only make the money calls faster: every row, amount and right stays the same.
// Two databases with the same made-up data: live functions as they were, and the same after the file.
const read=f=>readFile(new URL(f,import.meta.url),'utf8');
const speed=await read('../../lwb_speed_money_calls_setup.sql'),structure=await read('live-structure.sql'),seed=await read('seed.sql');
const db=new PGlite();
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
SET app.n = 240;`);
await db.exec(structure);await db.exec(seed);
// lists with no fixed order (party balances, advances) may come in another order: compare them sorted
const norm=v=>Array.isArray(v)?v.map(norm).map(x=>JSON.stringify(x)).sort():v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,norm(v[k])])):v;
const as=async(i,sql)=>{await db.query("select set_config('request.jwt.claim.sub',md5('user'||$1::text)::uuid::text,false)",[i]);
  try{return norm((await db.query(sql)).rows)}catch(e){return 'refused: '+e.message}};
const CALLS={lines:'select to_jsonb(l) j from lwb_acc_lines() l',
  today:'select lwb_acc_dashboard(d0(),d0()) j',month:'select lwb_acc_dashboard(d0()-30,d0()) j',
  bank:'select lwb_bank_reco_preview(null) j',bank1:'select lwb_bank_reco_preview(1) j',
  ledger:'select to_jsonb(l) j from lwb_party_ledger() l',brand:'select to_jsonb(l) j from lwb_party_ledger_b() l',
  balance:'select lwb_party_ledger_bal() j',billing:'select lwb_party_billing(400) j'};
const USERS={admin:1,accounts:2,cashier:3,manager:4,sales:5,driver:6};
const all=async()=>{const o={};for(const [u,i] of Object.entries(USERS))for(const [k,s] of Object.entries(CALLS))o[u+' '+k]=await as(i,s);return o};
const before=await all();
await db.query("select set_config('request.jwt.claim.sub',md5('user1')::uuid::text,false)");
const remainders=Number((await db.query("select count(*) n from jsonb_array_elements(lwb_bank_reco_preview(null)->'proposals') x where jsonb_typeof(x->'also')='object'")).rows[0].n);
await db.exec(speed);
const src=async()=>(await db.query("select md5(string_agg(prosrc,'' order by proname)) m from pg_proc where proname like 'lwb%'")).rows[0].m;
const once=await src();
await db.exec(speed); // safe to run again
const after=await all();

test('same rows, amounts and rights for every role',()=>{
  for(const k of Object.keys(before))assert.deepEqual(after[k],before[k],k);
  assert.match(before['driver billing'],/^refused/);assert.match(before['sales today'],/^refused/);
});
test('the made-up data reaches the special cases',()=>{
  assert.ok(remainders>=1,'deposits that went in with an earlier machine remainder: '+remainders);
  assert.match(JSON.stringify(before['admin ledger']),/PO party PARTY 3/,'a name two steps under its main party');
  assert.ok(before['admin brand'].length>300&&before['accounts brand'].length<before['admin brand'].length,'manager POs stay hidden from accounts');
});
test('running the file twice changes nothing more',async()=>assert.equal(await src(),once));
test('a changed live function stops the file instead of being half patched',async()=>{
  await db.exec("CREATE OR REPLACE FUNCTION public.lwb_party_ledger_b() RETURNS TABLE(entry_date date, entry_kind text, customer_name text, ref_no text, order_no text, debit numeric, credit numeric, note text, created_at timestamptz, company_id uuid) LANGUAGE sql AS 'SELECT l.*, NULL::uuid FROM public.lwb_party_ledger() l'");
  await assert.rejects(db.exec(speed),/lwb_speed: .*lwb_party_ledger_b.* not found/);await db.exec('ROLLBACK');
});

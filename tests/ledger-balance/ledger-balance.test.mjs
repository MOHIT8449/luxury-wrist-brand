import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_party_ledger_balance_setup.sql: party balance = ledger closing per party per brand, and POs paid more than billed.
// Mohit (1 Dec 2026): SHIV TOBECO ledger Rs 85,824 Cr but not in "Advance with us".
const db=new PGlite();
const sql=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.user_profiles(id uuid primary key,role text,active boolean);
INSERT INTO public.user_profiles VALUES ('00000000-0000-4000-8000-000000000001','accounts',true),('00000000-0000-4000-8000-000000000009','driver',true);
CREATE TABLE public.l(entry_date date, entry_kind text, customer_name text, ref_no text, order_no text, debit numeric, credit numeric, note text, created_at timestamptz, company_id uuid);
INSERT INTO public.l VALUES
 ('2026-11-04','OPENING','SHIV','Opening Balance',NULL,53820,0,'',now(),'00000000-0000-4000-8000-0000000000aa'),
 ('2026-11-06','PARTY_PAYMENT','SHIV','UPI',NULL,0,53820,'',now(),'00000000-0000-4000-8000-0000000000aa'),
 ('2026-11-12','TALLY_BILL','SHIV','3790','LXY-241',85824,0,'',now(),'00000000-0000-4000-8000-0000000000aa'),
 ('2026-11-12','DRIVER_PAYMENT','SHIV','UPI','LXY-241',0,85824,'',now(),'00000000-0000-4000-8000-0000000000aa'),
 ('2026-11-12','OFFICE_PAYMENT','SHIV','UPI','LXY-241',0,85824,'',now(),'00000000-0000-4000-8000-0000000000aa'),
 ('2026-11-15','TALLY_BILL','SHIV','90','KO-1',1000,0,'',now(),'00000000-0000-4000-8000-0000000000bb'),
 ('2026-11-15','TALLY_BILL','MAHADEV','91','LXY-300',5000,0,'',now(),NULL);
CREATE FUNCTION public.lwb_party_ledger_b()
RETURNS TABLE(entry_date date, entry_kind text, customer_name text, ref_no text, order_no text,
              debit numeric, credit numeric, note text, created_at timestamptz, company_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT * FROM public.l
  WHERE EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active AND p.role IN ('admin','accounts'));
$$;
GRANT EXECUTE ON FUNCTION public.lwb_party_ledger_b() TO authenticated;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
`);
await db.exec(await sql('lwb_party_ledger_balance_setup.sql'));
await db.exec(await sql('lwb_party_ledger_balance_setup.sql')); // safe to run again
async function as(id){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id])}
async function call(q){await db.exec('SET ROLE authenticated');try{return (await db.query(q)).rows}finally{await db.exec('RESET ROLE')}}

test('closing per party per brand + POs paid more than the bill',async()=>{
  await as('00000000-0000-4000-8000-000000000001');
  const j=(await call('select public.lwb_party_ledger_bal() j'))[0].j;
  const b=(p,c)=>Number(j.rows.find(r=>r.parent===p&&r.company_id===c).bal);
  assert.equal(b('SHIV','00000000-0000-4000-8000-0000000000aa'),-85824);   // advance, same as the ledger closing
  assert.equal(b('SHIV','00000000-0000-4000-8000-0000000000bb'),1000);     // other brand kept apart
  assert.equal(b('MAHADEV',null),5000);
  assert.deepEqual(j.over.map(z=>[z.parent,z.order_no,Number(z.amount)]),[['SHIV','LXY-241',85824]]);
});
test('same viewer rule as the ledger: others get nothing, anon can not call',async()=>{
  await as('00000000-0000-4000-8000-000000000009');
  assert.deepEqual((await call('select public.lwb_party_ledger_bal() j'))[0].j,{rows:[],over:[]});
  await db.exec('SET ROLE anon');
  await assert.rejects(db.query('select public.lwb_party_ledger_bal()'));
  await db.exec('RESET ROLE');
});

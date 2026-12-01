import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// lwb_party_ledger_brand_fix.sql: a bill row gets the brand of the PO of THAT party (two POs with one number).
// Mohit (1 Dec 2026): SHIV TOBECO bill 3742 · PO LXY-00566 in Bills made but not in the Rajnigandha ledger.
// Also: every inline script of the ledger pages must parse (a typo stopped the whole page).
const db=new PGlite();
const sql=f=>readFile(new URL('../../'+f,import.meta.url),'utf8');
const RJ='00000000-0000-4000-8000-0000000000aa',CC='00000000-0000-4000-8000-0000000000bb';
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE TABLE public.orders(id uuid primary key, order_no text, customer_name text, order_date date);
CREATE TABLE public.lwb_tally_invoices(order_id uuid);
CREATE TABLE public.co(order_id uuid, c uuid);
CREATE TABLE public.lwb_party_opening_balances(customer_name text, as_of_date date, amount numeric, updated_at timestamptz, company_id uuid);
CREATE TABLE public.lwb_tally_payments(party text, pay_date date, amount numeric, created_at timestamptz, company_id uuid, order_id uuid, cancelled_at timestamptz);
CREATE FUNCTION public.lwb_party_parent(t text) RETURNS text LANGUAGE sql AS $$ SELECT btrim(t) $$;
CREATE FUNCTION public.lwb_party_key(t text) RETURNS text LANGUAGE sql AS $$ SELECT upper(btrim(t)) $$;
CREATE FUNCTION public.lwb_order_company(p uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT c FROM public.co WHERE order_id = p $$;
INSERT INTO public.orders VALUES ('00000000-0000-4000-8000-000000000001','LXY-00566','SHIV TOBECO','2026-11-22'),
                                 ('00000000-0000-4000-8000-000000000002','LXY-00566','OTHER PARTY','2026-11-25');
INSERT INTO public.co VALUES ('00000000-0000-4000-8000-000000000001','${RJ}'),('00000000-0000-4000-8000-000000000002','${CC}');
INSERT INTO public.lwb_tally_invoices VALUES ('00000000-0000-4000-8000-000000000001');
CREATE FUNCTION public.lwb_party_ledger()
RETURNS TABLE(entry_date date, entry_kind text, customer_name text, ref_no text, order_no text, debit numeric, credit numeric, note text, created_at timestamptz)
LANGUAGE sql AS $$ SELECT DATE '2026-11-23','TALLY_BILL','SHIV TOBECO','3742','LXY-00566',42912::numeric,0::numeric,'Tally bill',now() $$;
`);
await db.exec(await sql('lwb_party_ledger_brand_fix.sql'));
await db.exec(await sql('lwb_party_ledger_brand_fix.sql')); // safe to run again

test('bill gets the brand of its own party PO, not of another PO with the same number',async()=>{
  const r=(await db.query('select * from public.lwb_party_ledger_b()')).rows;
  assert.equal(r.length,1);
  assert.equal(r[0].company_id,RJ);
  assert.equal(Number(r[0].debit),42912);
});
test('inline scripts of the ledger pages parse',async()=>{
  for(const f of ['accounts-books.html','party-ledger.html','party-billing.html','sales-outstanding.html']){
    const h=await sql(f);
    for(const m of h.matchAll(/<script>([\s\S]*?)<\/script>/g))assert.doesNotThrow(()=>new Function(m[1]),f);
  }
  assert.doesNotThrow(()=>new Function(''),'party-pay.js');
  new Function(await sql('party-pay.js'));
});

-- LUXURY WRIST BRAND ERP — OUTSTANDING / ADVANCE = PARTY LEDGER CLOSING (one number everywhere)
--
-- Runs by itself when merged to main (after lwb_party_ledger_all_rows_fix.sql). Safe to run again. Read only.
--
-- Mohit (1 Dec 2026): Ledger & Outstanding, SHIV TOBECO (PARVAT PATIYA) · Rajnigandha. The party ledger
-- closes at Rs 85,824 Cr (advance) but the top cards ("Advance with us Rs 4,552 · 4 parties") do not show
-- this party at all. The two figures must agree.
-- Cause: the cards and every Outstanding screen add up the bill list of lwb_party_billing() (bills still
-- due + opening - free advance - goods return). That list keeps only bills with something still due, so
-- money that sits on a bill which is paid MORE than the bill (driver money + office payment + a party
-- payment split on the same bill), or a payment against a PO that has no Tally bill, is dropped there.
-- The ledger keeps every debit and credit, so it showed the advance and the cards did not.
-- Fix: the party balance (to collect / advance) is the ledger closing per party per brand.
--   lwb_party_ledger_bal() -> {"rows":[{parent, company_id, bal}],
--                              "over":[{parent, company_id, order_no, amount}]}
--   rows : ledger closing (debit - credit) per main party and brand, same rows as lwb_party_ledger_b()
--          (goods returns with no bill are added on the screen, as in the ledger).
--   over : POs whose own ledger rows have more credit than debit (paid more than the bill, or paid
--          with no bill yet), so Accounts can see where the extra money is.
-- Same viewer rule as the ledger (lwb_ledger_viewer inside lwb_party_ledger_b).

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_party_ledger_bal()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $fn$
  WITH l AS (SELECT * FROM public.lwb_party_ledger_b())
  SELECT jsonb_build_object(
    'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('parent', z.parent, 'company_id', z.company_id, 'bal', z.bal)), '[]'::jsonb)
             FROM (SELECT l.customer_name AS parent, l.company_id, round(sum(coalesce(l.debit,0) - coalesce(l.credit,0)), 2) AS bal
                   FROM l GROUP BY 1, 2) z),
    'over', (SELECT coalesce(jsonb_agg(jsonb_build_object('parent', z.parent, 'company_id', z.company_id, 'order_no', z.order_no, 'amount', z.amt)), '[]'::jsonb)
             FROM (SELECT l.customer_name AS parent, l.company_id, l.order_no, round(sum(coalesce(l.credit,0) - coalesce(l.debit,0)), 2) AS amt
                   FROM l WHERE nullif(btrim(l.order_no),'') IS NOT NULL GROUP BY 1, 2, 3) z
             WHERE z.amt > 0.5));
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_ledger_bal() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_ledger_bal() TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

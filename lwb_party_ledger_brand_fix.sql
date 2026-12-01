-- LUXURY WRIST BRAND ERP — PARTY LEDGER: EVERY BILL UNDER ITS OWN BRAND (no bill hidden)
--
-- Runs by itself when merged to main (after lwb_brand_money_setup.sql). Safe to run again. Read only.
--
-- Mohit (1 Dec 2026): SHIV TOBECO (PARVAT PATIYA) · Rajnigandha. Bills made shows Bill 3742, PO LXY-00566,
-- 23/11/2026, Rs 42,912, but the party ledger does not show this bill, so the ledger closes wrongly in Cr.
-- Cause: lwb_party_ledger_b() found the brand of a bill row from the PO NUMBER only
-- (DISTINCT ON order_no = any one PO with that number). When two POs carry the same number, the bill
-- could get the brand of the other PO (or none), and the Rajnigandha ledger then left the bill out,
-- while Bills made (brand of the PO itself, lwb_order_company) showed it.
-- Fix: the brand of a bill / PO row is lwb_order_company() of the PO of THAT party with that number
-- (the one that has the Tally bill first). Same rows and columns as before, only company_id is right.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_party_ledger_b()
RETURNS TABLE(entry_date date, entry_kind text, customer_name text, ref_no text, order_no text,
              debit numeric, credit numeric, note text, created_at timestamptz, company_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH op AS (
    SELECT public.lwb_party_parent(ob.customer_name) AS parent, ob.as_of_date, ob.amount, ob.updated_at, ob.company_id
    FROM public.lwb_party_opening_balances ob
  ), pp AS (
    SELECT public.lwb_party_parent(p.party) AS parent, p.pay_date, p.amount, p.created_at, p.company_id
    FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
  )
  SELECT l.entry_date, l.entry_kind, l.customer_name, l.ref_no, l.order_no, l.debit, l.credit, l.note, l.created_at,
         CASE l.entry_kind WHEN 'OPENING' THEN o1.company_id WHEN 'PARTY_PAYMENT' THEN p1.company_id ELSE b.c END
  FROM public.lwb_party_ledger() l
  -- the PO of this party with this number (the one with the Tally bill first), then its brand
  LEFT JOIN LATERAL (
    SELECT public.lwb_order_company(o.id) AS c
    FROM public.orders o
    WHERE nullif(btrim(l.order_no),'') IS NOT NULL AND o.order_no::text = l.order_no
    ORDER BY (public.lwb_party_key(public.lwb_party_parent(o.customer_name)) = public.lwb_party_key(l.customer_name)) DESC,
             EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id) DESC,
             o.order_date DESC NULLS LAST, o.id
    LIMIT 1) b ON true
  LEFT JOIN LATERAL (SELECT op.company_id FROM op WHERE l.entry_kind = 'OPENING' AND op.parent = l.customer_name
                       AND op.as_of_date = l.entry_date AND op.updated_at IS NOT DISTINCT FROM l.created_at
                       AND GREATEST(op.amount,0) = l.debit AND GREATEST(-op.amount,0) = l.credit LIMIT 1) o1 ON true
  LEFT JOIN LATERAL (SELECT pp.company_id FROM pp WHERE l.entry_kind = 'PARTY_PAYMENT' AND pp.parent = l.customer_name
                       AND pp.pay_date = l.entry_date AND pp.created_at IS NOT DISTINCT FROM l.created_at
                       AND pp.amount = l.credit LIMIT 1) p1 ON true;
$function$;
REVOKE ALL ON FUNCTION public.lwb_party_ledger_b() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_ledger_b() TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

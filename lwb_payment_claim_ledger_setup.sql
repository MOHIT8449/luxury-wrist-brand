-- LUXURY WRIST BRAND ERP — PARTY LEDGER: BANK PAYMENTS THAT WAIT FOR CONFIRM (accounts-books.html)
--
-- Runs by itself when merged to main. Safe to run again. Nothing is dropped or deleted. Needs lwb_payment_claim_setup.sql.
--
-- Mohit (25 Dec 2026): a bank payment entered by a Sales Head must show in the party ledger at once, marked
-- "Verify pending from bank", and be taken off the ledger balance.
-- The money tables do not change: the page adds these rows to the ledger. Outstanding, receipts, day book and
-- reports still count the payment only after Confirm.
--
--   lwb_payment_claim_pending()   the waiting entries, for everybody who sees the ledger (Sales Head: his brands).

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_payment_claim_pending()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'party', c.party, 'company_id', c.company_id, 'mode', c.mode,
           'amount', c.amount, 'pay_date', c.pay_date, 'by', u.full_name, 'at', c.created_at) ORDER BY c.pay_date, c.created_at), '[]'::jsonb)
  FROM public.lwb_payment_claims c
  LEFT JOIN public.user_profiles u ON u.id = c.created_by
  WHERE c.status = 'PENDING' AND public.lwb_ledger_viewer()
    AND (public.lwb_my_companies() IS NULL OR c.company_id = ANY (public.lwb_my_companies()));
$fn$;
REVOKE ALL ON FUNCTION public.lwb_payment_claim_pending() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_payment_claim_pending() TO authenticated;

-- the task text said the payment is not in the ledger before Confirm
DO $$
DECLARE d text := pg_get_functiondef('public.lwb_payment_claim_task_sync()'::regprocedure);
BEGIN
  IF position('It goes in the party ledger only after Confirm.' IN d) > 0 THEN
    EXECUTE replace(d, 'It goes in the party ledger only after Confirm.', 'Till then the party ledger shows it as Verify pending from bank.');
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

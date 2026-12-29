-- LUXURY WRIST BRAND ERP — ONE ENTRY: cash payment of 26/12/2026 saved on the wrong party.
-- Mohit (29 Dec 2026) approved moving this one payment to the party of PO LXY-01558.
-- Runs once, by itself, after lwb_receipt_party_change_setup.sql. Running it again changes nothing.
-- Uses the same function as Edit payment, so bills, balances and the history on the receipt are right.
-- Changes only this receipt; stops without a change if the entry is not as it was when approved.
BEGIN;
SET LOCAL lock_timeout = '15s';
DO $$
DECLARE v_rid constant uuid := '3dedf03f-3666-446e-bb34-dbc5f073e6b6'; v_admin uuid; v_to text; v_co uuid; v_total numeric; r jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM public.lwb_ledger_edit_log WHERE ref_id = v_rid AND action = 'PARTY') THEN RETURN; END IF;
  SELECT sum(p.amount), (array_agg(p.company_id))[1] INTO v_total, v_co FROM public.lwb_tally_payments p WHERE p.receipt_id = v_rid AND p.cancelled_at IS NULL;
  IF v_total IS DISTINCT FROM 53880 OR v_co IS NULL THEN RAISE NOTICE 'Entry changed or cancelled meanwhile: nothing done'; RETURN; END IF;
  SELECT public.lwb_party_parent(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)) INTO v_to
  FROM public.orders o WHERE o.order_no::text = 'LXY-01558';
  SELECT u.id INTO v_admin FROM public.user_profiles u WHERE lower(btrim(u.role)) = 'admin' AND u.active ORDER BY u.id LIMIT 1;
  IF v_to IS NULL OR v_admin IS NULL THEN RAISE EXCEPTION 'PO or Admin not found'; END IF;
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);   -- this transaction only
  r := public.lwb_receipt_move_core(v_rid, v_co, v_to, 'Entered on the wrong party. Moved on the owner''s OK of 29/12/2026', NULL, NULL);
  IF NOT (r->>'moved')::boolean THEN RAISE EXCEPTION 'Payment was not moved'; END IF;
END $$;
COMMIT;

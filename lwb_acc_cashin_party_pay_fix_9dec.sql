-- Day book vs party ledger (Mohit, 11 Dec 2026).
-- On 9 Dec 2026 two party payments were saved as a plain Cash In with the head "PARTY PAYMENT":
--   RUDRA TRADERS (SHYAMDHAM)     ₹45,850 cash  (bill 11170 · PO LXY-01094)
--   SHREE OM TRADERS (A.K. ROAD)  ₹58,523 cash  (bill · PO LXY-01079 ₹58,725)
-- A plain Cash In is only in the cash book (Day book), not in the party ledger, so the ledger still showed
-- the bill as due. This moves each one to a real Party payment (same day, same time, same cash, same person),
-- set against the party's bills, and cancels the Cash In row, so cash in hand does not change.
-- Runs once: a row already moved (cancelled) is skipped.
DO $$
DECLARE
  r record; v_receipt uuid; v_co uuid; v_parent text;
BEGIN
  FOR r IN
    SELECT e.* FROM public.lwb_acc_entries e
    WHERE e.id IN ('0ed97485-db44-40c2-86fd-871defde6267'::uuid, 'e44cf663-1521-4ba0-8031-fa8b5cac8b3f'::uuid)
      AND e.cancelled_at IS NULL AND e.kind = 'IN'
  LOOP
    v_parent := public.lwb_party_parent(r.party);
    -- brand of the party's bills (both are Coca-Cola)
    SELECT public.lwb_order_company(o.id) INTO v_co
    FROM public.orders o JOIN public.lwb_tally_invoices t ON t.order_id = o.id
    WHERE public.lwb_party_key(public.lwb_party_parent(o.customer_name)) = public.lwb_party_key(v_parent)
    ORDER BY t.invoice_date DESC LIMIT 1;
    v_receipt := gen_random_uuid();
    -- the split rows carry the name of the person who took the money
    PERFORM set_config('request.jwt.claim.sub', r.created_by::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', r.created_by::text, 'role', 'authenticated')::text, true);

    INSERT INTO public.lwb_tally_payments (receipt_id, order_id, party, pay_date, mode, amount, ref_no, cash_notes, remark, created_by, created_at, company_id)
    VALUES (v_receipt, NULL, v_parent, r.entry_date, r.mode, r.amount, r.ref_no, r.cash_notes,
            'Moved from Cash In (head PARTY PAYMENT) so it shows in the party ledger', r.created_by, r.created_at, v_co);

    IF v_co IS NOT NULL THEN PERFORM public.lwb_party_apply_b(v_parent, v_co, NULL); END IF;

    UPDATE public.lwb_acc_entries
       SET cancelled_at = now(), cancelled_by = r.created_by,
           cancel_reason = 'Moved to Party payment (party ledger); same cash, same day'
     WHERE id = r.id;
    RAISE NOTICE 'Moved % % to party payment %', v_parent, r.amount, v_receipt;
  END LOOP;
END $$;

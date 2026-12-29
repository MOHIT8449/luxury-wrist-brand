-- LUXURY WRIST BRAND ERP — CHANGE THE PARTY (AND / OR BRAND) OF A SAVED PARTY PAYMENT (Edit payment)
--
-- Runs by itself when merged to main. Safe to run again. No payment is changed by this file.
-- Run after lwb_receipt_brand_change_setup.sql and everything named there. If that file or
-- lwb_receipt_past_edit_setup.sql is applied again, apply this file after it.
--
-- Mohit (29 Dec 2026): a cash payment was entered on the wrong party; Edit payment could not change the party.
--   * lwb_receipt_move_check(receipt, brand, total, party)  the plan, nothing is written.
--   * lwb_receipt_edit_move(...)  = lwb_receipt_edit + party + brand. Same people as Edit payment.
--     The money comes off the old party's bills (due again) and goes to the new party's oldest due bills of that
--     brand; the rest is the new party's advance. Amount, cash box, cash difference and bank match stay.
--   * Entered on an earlier day / confirmed in the bank = Admin; Accounts send lwb_receipt_move_ask.
--   * What follows the payment: the Sales Head's claim, duplicate / torn notes of this payment, and the learned
--     payer name of a matched bank line (so the next payment of that payer is not put on the wrong party).
--   * Record: lwb_ledger_edit_log, action PARTY (or BRAND when only the brand changed).
--   * Refused: refunded money, Viha margin paid, payment of one PO, CASH SALE itself, a party not in the Party
--     Master, a payment that replaced a duplicate note of the old party.
--   * lwb_receipt_brand_check / _edit_brand / _brand_ask stay for pages opened before this update.

BEGIN;
SET LOCAL lock_timeout = '15s';

ALTER TABLE public.lwb_receipt_edit_ask ADD COLUMN IF NOT EXISTS company_old uuid;
ALTER TABLE public.lwb_receipt_edit_ask ADD COLUMN IF NOT EXISTS company_new uuid;
ALTER TABLE public.lwb_receipt_edit_ask ADD COLUMN IF NOT EXISTS party_new text;

-- ---------------------------------------------------------------------------
-- The plan: used by the preview and by the save, so both always say the same
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_receipt_move_plan(p_receipt_id uuid, p_company_id uuid, p_total numeric DEFAULT NULL, p_party text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_party text; v_parent text; v_total numeric; v_old uuid; v_n int; v_po boolean; v_new_name text; v_old_name text;
  v_rel jsonb; v_kept numeric; v_left numeric; v_take numeric; v_sets jsonb := '[]'::jsonb; v_back numeric; v_why text; v_auto boolean; r record;
  v_to text; v_moved boolean := false;
BEGIN
  SELECT c.name INTO v_new_name FROM public.lwb_companies c WHERE c.id = p_company_id AND c.active;
  IF v_new_name IS NULL THEN RAISE EXCEPTION 'Choose the brand'; END IF;
  SELECT min(p.party), sum(p.amount), (array_agg(p.company_id))[1], count(DISTINCT coalesce(p.company_id::text, '-')), bool_or(p.order_id IS NOT NULL)
    INTO v_party, v_total, v_old, v_n, v_po
  FROM public.lwb_tally_payments p WHERE p.receipt_id = p_receipt_id AND p.cancelled_at IS NULL;
  IF v_total IS NULL THEN RAISE EXCEPTION 'Payment not found or cancelled'; END IF;
  IF v_po OR v_party IS NULL THEN RAISE EXCEPTION 'This payment belongs to one PO, so its brand is the brand of that PO'; END IF;
  IF v_n > 1 THEN RAISE EXCEPTION 'This payment has lines of two brands. Its brand can not be changed here.'; END IF;
  v_parent := public.lwb_party_parent(v_party);
  SELECT c.name INTO v_old_name FROM public.lwb_companies c WHERE c.id = v_old;
  v_to := v_parent;
  IF nullif(btrim(coalesce(p_party, '')), '') IS NOT NULL THEN
    v_to := public.lwb_party_parent(p_party);
    v_moved := public.lwb_party_key(v_to) <> public.lwb_party_key(v_parent);
    IF v_moved THEN
      IF public.lwb_is_cash_sale_party(v_to) THEN RAISE EXCEPTION 'Cash Sale: pick the buyer (name and mobile), not CASH SALE.'; END IF;
      IF NOT public.lwb_party_known(v_to) THEN RAISE EXCEPTION 'Party % is not in the Party Master', v_to; END IF;
      IF EXISTS (SELECT 1 FROM public.lwb_dup_notes d WHERE d.collect_receipt_id = p_receipt_id AND d.status = 'COLLECTED') THEN
        RAISE EXCEPTION 'This payment replaced a duplicate / torn note of %, so its party can not be changed.', v_parent;
      END IF;
    ELSE v_to := v_parent; END IF;
  END IF;
  IF NOT v_moved AND v_old IS NOT DISTINCT FROM p_company_id THEN
    RETURN jsonb_build_object('same', true, 'party', v_parent, 'from_id', v_old, 'from', v_old_name, 'to_id', p_company_id, 'to', v_new_name, 'needs_admin', false);
  END IF;

  SELECT sum(a.amount) INTO v_back FROM public.lwb_party_allocs a
  WHERE a.receipt_id = p_receipt_id AND a.cancelled_at IS NULL AND a.refund_id IS NOT NULL;
  IF v_back > 0 THEN
    RAISE EXCEPTION 'Rs % of this payment was given back to the party as % money. Cancel that refund first.', round(v_back, 2), coalesce(v_old_name, 'no-brand');
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_viha_margin m WHERE m.receipt_id = p_receipt_id AND m.kind = 'PAID') THEN
    RAISE EXCEPTION 'The margin of this payment is already paid to Viha, so it can not be moved.';
  END IF;

  -- same rule as the trigger lwb_money_lock_payment; giving a brand to no-brand money is never locked
  IF v_old IS NOT NULL OR v_moved THEN
    SELECT CASE WHEN bool_or(p.mode <> 'CASH' AND public.lwb_money_bank_confirmed('PAYMENT', p.id)) THEN 'Confirmed in the bank'
                WHEN min((p.created_at AT TIME ZONE 'Asia/Kolkata')::date) < public.lwb_acc_today()
                THEN 'Entered on an old day (' || to_char(min(p.created_at) AT TIME ZONE 'Asia/Kolkata', 'DD/MM') || ')' END
      INTO v_why FROM public.lwb_tally_payments p WHERE p.receipt_id = p_receipt_id AND p.cancelled_at IS NULL;
  END IF;

  -- another party: all of it comes off. Another brand: money on bills of another brand comes off; a bill without one clear brand keeps its money
  SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', x.order_id, 'order_no', x.order_no, 'invoice_no', x.invoice_no, 'amount', x.amt)
                            ORDER BY x.invoice_date, x.order_no) FILTER (WHERE x.off), '[]'::jsonb),
         coalesce(sum(x.amt) FILTER (WHERE NOT x.off), 0)
    INTO v_rel, v_kept
  FROM (SELECT a.order_id, o.order_no::text AS order_no, t.invoice_no, t.invoice_date, sum(a.amount) AS amt,
               (v_moved OR coalesce(public.lwb_order_company(a.order_id) <> p_company_id, false)) AS off
        FROM public.lwb_party_allocs a JOIN public.orders o ON o.id = a.order_id
        LEFT JOIN public.lwb_tally_invoices t ON t.order_id = a.order_id
        WHERE a.receipt_id = p_receipt_id AND a.cancelled_at IS NULL
        GROUP BY a.order_id, o.order_no, t.invoice_no, t.invoice_date) x;

  v_auto := public.lwb_viha_live() AND public.lwb_viha_is(v_to);   -- Viha has its own order of bills
  v_left := greatest(round(coalesce(p_total, v_total) - v_kept, 2), 0);
  IF NOT v_auto THEN
    FOR r IN
      SELECT t.order_id, o.order_no::text AS order_no, t.invoice_no, public.lwb_order_tally_due(t.order_id) AS due
      FROM public.lwb_tally_invoices t JOIN public.orders o ON o.id = t.order_id
      WHERE t.amount IS NOT NULL
        AND public.lwb_party_key(public.lwb_party_parent(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by))) = public.lwb_party_key(v_to)
        AND public.lwb_order_company(t.order_id) = p_company_id
      ORDER BY t.invoice_date, t.entered_at, o.order_no
    LOOP
      EXIT WHEN v_left < 0.01;
      CONTINUE WHEN r.due IS NULL OR r.due < 0.01;
      v_take := least(r.due, v_left);
      v_sets := v_sets || jsonb_build_object('order_id', r.order_id, 'order_no', r.order_no, 'invoice_no', r.invoice_no, 'amount', v_take);
      v_left := round(v_left - v_take, 2);
    END LOOP;
  END IF;
  RETURN jsonb_build_object('same', false, 'party', v_parent, 'to_party', v_to, 'moved', v_moved, 'total', v_total, 'from_id', v_old, 'from', v_old_name,
    'to_id', p_company_id, 'to', v_new_name, 'released', v_rel, 'sets', v_sets, 'advance', CASE WHEN v_auto THEN NULL ELSE v_left END,
    'auto', v_auto, 'needs_admin', v_why IS NOT NULL, 'why', v_why);
END $$;

-- "PARTY A -> PARTY B, COCA-COLA -> RAJNIGANDHA" for bells
CREATE OR REPLACE FUNCTION public.lwb_receipt_move_text(P jsonb) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN (P->>'moved')::boolean THEN (P->>'party') || ' -> ' || (P->>'to_party') ELSE P->>'party' END ||
         CASE WHEN P->>'from_id' IS DISTINCT FROM P->>'to_id' THEN ', ' || coalesce(P->>'from', 'no brand') || ' -> ' || (P->>'to') ELSE ' (' || (P->>'to') || ')' END;
$$;

CREATE OR REPLACE FUNCTION public.lwb_receipt_move_check(p_receipt_id uuid, p_company_id uuid, p_total numeric DEFAULT NULL, p_party text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.lwb_ledger_admin() THEN RAISE EXCEPTION 'Only Admin / Accounts can change the party or brand of a payment'; END IF;
  RETURN public.lwb_receipt_move_plan(p_receipt_id, p_company_id, p_total, p_party);
END $$;

-- ---------------------------------------------------------------------------
-- The change itself
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_receipt_move_core(p_receipt_id uuid, p_company_id uuid, p_party text, p_reason text, p_ask_id bigint, p_asker uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE P jsonb; v_reason text := public.lwb_ledger_reason(p_reason); v_party text; v_old uuid; v_before jsonb; s jsonb; v_to text; v_moved boolean; k record;
BEGIN
  IF NOT public.lwb_ledger_admin() THEN RAISE EXCEPTION 'Only Admin / Accounts can change the party or brand of a payment'; END IF;
  SELECT public.lwb_party_parent(min(p1.party)) INTO v_party FROM public.lwb_tally_payments p1
  WHERE p1.receipt_id = p_receipt_id AND p1.cancelled_at IS NULL;
  IF v_party IS NULL THEN RAISE EXCEPTION 'Payment not found or cancelled'; END IF;
  v_to := coalesce(public.lwb_party_parent(nullif(btrim(coalesce(p_party, '')), '')), '');
  IF v_to = '' THEN v_to := v_party; END IF;
  -- both parties, always in the same order, so two saves never wait for each other
  FOR k IN SELECT DISTINCT hashtext('lwb_party|' || public.lwb_party_key(x)) AS h FROM unnest(ARRAY[v_party, v_to]) x ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(k.h);
  END LOOP;
  P := public.lwb_receipt_move_plan(p_receipt_id, p_company_id, NULL, p_party);
  IF (P->>'same')::boolean THEN RETURN P; END IF;
  IF (P->>'needs_admin')::boolean AND NOT public.lwb_acc_admin() THEN
    RAISE EXCEPTION 'Needs Admin OK: %. Send this change to Admin.', P->>'why';
  END IF;
  v_old := (P->>'from_id')::uuid; v_to := P->>'to_party'; v_moved := (P->>'moved')::boolean;
  v_before := public.lwb_receipt_snap(p_receipt_id) || jsonb_build_object('party', v_party, 'company_id', v_old, 'brand', P->>'from');

  UPDATE public.lwb_party_allocs SET cancelled_at = now(), cancelled_by = auth.uid()
  WHERE receipt_id = p_receipt_id AND cancelled_at IS NULL
    AND order_id IN (SELECT (x->>'order_id')::uuid FROM jsonb_array_elements(P->'released') x);
  DELETE FROM public.lwb_viha_margin WHERE receipt_id = p_receipt_id;   -- made again for the new brand (as lwb_viha_receipt_for)
  UPDATE public.lwb_tally_payments SET company_id = p_company_id, party = CASE WHEN v_moved THEN v_to ELSE party END,
         for_party = CASE WHEN v_moved THEN NULL ELSE for_party END
  WHERE receipt_id = p_receipt_id AND cancelled_at IS NULL;
  UPDATE public.lwb_payment_claims SET company_id = p_company_id, party = CASE WHEN v_moved THEN v_to ELSE party END WHERE receipt_id = p_receipt_id;
  UPDATE public.lwb_dup_notes SET company_id = p_company_id, party = CASE WHEN v_moved THEN v_to ELSE party END WHERE receipt_id = p_receipt_id;
  IF v_moved THEN   -- the bank page learned "this payer = old party" from the match: correct it
    FOR k IN SELECT DISTINCT public.lwb_bank_payer(b.narration)->>'key' AS pkey FROM public.lwb_bank_stmt_lines b
             WHERE b.link_src = 'PAYMENT' AND b.status IN ('MATCHED','ASSIGNED') AND b.credit > 0 AND coalesce(b.how, '') NOT IN ('SAME','SPLIT','PART')
               AND b.link_id IN (SELECT t.id FROM public.lwb_tally_payments t WHERE t.receipt_id = p_receipt_id AND t.cancelled_at IS NULL) LOOP
      CONTINUE WHEN k.pkey IS NULL;
      UPDATE public.lwb_bank_payer_map m SET n = m.n - 1 WHERE m.pkey = k.pkey AND public.lwb_party_key(m.party) = public.lwb_party_key(v_party);
      DELETE FROM public.lwb_bank_payer_map m WHERE m.pkey = k.pkey AND public.lwb_party_key(m.party) = public.lwb_party_key(v_party) AND m.n <= 0;
      INSERT INTO public.lwb_bank_payer_map AS m (pkey, party, company_id, n, last_at) VALUES (k.pkey, upper(v_to), p_company_id, 1, now())
      ON CONFLICT (pkey, party) DO UPDATE SET n = m.n + 1, company_id = EXCLUDED.company_id, last_at = now();
    END LOOP;
    UPDATE public.lwb_bank_stmt_lines SET party = v_to WHERE receipt_id = p_receipt_id AND party IS NOT NULL;
  END IF;

  FOR s IN SELECT * FROM jsonb_array_elements(P->'sets') LOOP
    INSERT INTO public.lwb_party_allocs (receipt_id, order_id, amount, created_by)
    VALUES (p_receipt_id, (s->>'order_id')::uuid, (s->>'amount')::numeric, auth.uid());
  END LOOP;
  -- one balance per brand: advance of either brand pays that brand's oldest due bills, as after every payment
  PERFORM public.lwb_party_apply_b(v_to, p_company_id, NULL);
  IF v_old IS NOT NULL THEN PERFORM public.lwb_party_apply_b(v_party, v_old, NULL); END IF;

  INSERT INTO public.lwb_ledger_edit_log (kind, action, ref_id, party, before, after, reason, changed_by)
  VALUES ('RECEIPT', CASE WHEN v_moved THEN 'PARTY' ELSE 'BRAND' END, p_receipt_id, v_to, v_before,
          public.lwb_receipt_snap(p_receipt_id) || jsonb_build_object('party', v_to, 'company_id', p_company_id, 'brand', P->>'to'), v_reason, auth.uid());
  IF (P->>'needs_admin')::boolean THEN
    PERFORM public.lwb_receipt_edit_bell(p_ask_id, 'RECEIPT_EDIT_DONE', 'Payment ' || CASE WHEN v_moved THEN 'party' ELSE 'brand' END || ' changed: ' || v_to,
      to_char((v_before->>'pay_date')::date, 'DD/MM') || ' ' || public.lwb_receipt_rs((P->>'total')::numeric) || ': ' || public.lwb_receipt_move_text(P) ||
      ' by ' || public.lwb_acc_shift_name(auth.uid()) || coalesce('. Reason: ' || v_reason, ''), NULL, p_asker);
  END IF;
  RETURN P;
END $$;

-- amount / mode / date / remark first (only when they changed), then party and brand; all or nothing
CREATE OR REPLACE FUNCTION public.lwb_receipt_apply_move(p_receipt_id uuid, p_date date, p_lines jsonb, p_remark text, p_reason text,
                                                          p_company_id uuid, p_party text, p_ask_id bigint, p_asker uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r jsonb; v_same boolean;
BEGIN
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN RAISE EXCEPTION 'Enter at least one amount'; END IF;
  SELECT count(*) = jsonb_array_length(p_lines) AND bool_and(p.pay_date = p_date
           AND coalesce(p.remark, '') = btrim(coalesce(p_remark, ''))
           AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE x->>'id' = p.id::text AND upper(btrim(x->>'mode')) = p.mode
                       AND x->>'amount' ~ '^[0-9]+(\.[0-9]+)?$' AND round((x->>'amount')::numeric, 2) = p.amount
                       AND (p.mode = 'CASH' OR coalesce(btrim(x->>'ref'), '') = coalesce(btrim(p.ref_no), ''))))
    INTO v_same FROM public.lwb_tally_payments p WHERE p.receipt_id = p_receipt_id AND p.cancelled_at IS NULL;
  IF NOT coalesce(v_same, false) THEN
    r := public.lwb_receipt_apply(p_receipt_id, p_date, p_lines, p_remark, p_reason, p_ask_id, p_asker);
  END IF;
  RETURN coalesce(r, '{}'::jsonb) || jsonb_build_object('brand', public.lwb_receipt_move_core(p_receipt_id, p_company_id, p_party, p_reason, p_ask_id, p_asker));
END $$;

CREATE OR REPLACE FUNCTION public.lwb_receipt_edit_move(p_receipt_id uuid, p_date date, p_lines jsonb, p_remark text, p_reason text, p_company_id uuid, p_party text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.lwb_ledger_admin() THEN RAISE EXCEPTION 'Only Admin / Accounts can edit a payment'; END IF;
  RETURN public.lwb_receipt_apply_move(p_receipt_id, p_date, p_lines, p_remark, p_reason, p_company_id, p_party, NULL, NULL);
END $$;

-- ---------------------------------------------------------------------------
-- Accounts ask, Admin decides (same list as the old cash payment change)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_receipt_move_ask(p_receipt_id uuid, p_date date, p_lines jsonb, p_remark text, p_reason text, p_company_id uuid, p_party text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE P jsonb; K jsonb; v_reason text := nullif(btrim(coalesce(p_reason,'')),''); v_id bigint;
BEGIN
  IF NOT public.lwb_ledger_admin() THEN RAISE EXCEPTION 'Only Admin / Accounts can ask for a payment change'; END IF;
  IF v_reason IS NULL OR length(v_reason) < 3 THEN RAISE EXCEPTION 'Write the reason for the change'; END IF;
  IF length(v_reason) > 300 THEN RAISE EXCEPTION 'Reason is too long'; END IF;
  IF p_date IS NULL OR p_date > public.lwb_acc_today() THEN RAISE EXCEPTION 'Choose a date, not in the future'; END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN RAISE EXCEPTION 'Enter at least one amount'; END IF;
  K := public.lwb_receipt_edit_check(p_receipt_id, p_date, p_lines);
  IF (K->>'total_new')::numeric <= 0 THEN RAISE EXCEPTION 'Enter at least one amount'; END IF;
  P := public.lwb_receipt_move_plan(p_receipt_id, p_company_id, (K->>'total_new')::numeric, p_party);
  IF (P->>'same')::boolean THEN RAISE EXCEPTION 'The payment is already of this party and brand'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_receipt_edit_ask a WHERE a.receipt_id = p_receipt_id AND a.status = 'WAITING') THEN
    RAISE EXCEPTION 'A change of this payment is already waiting for Admin';
  END IF;
  INSERT INTO public.lwb_receipt_edit_ask (receipt_id, party, action, date_old, date_new, lines, remark, reason,
         total_old, total_new, cash_old, cash_new, asked_by, adjust, company_old, company_new, party_new)
  VALUES (p_receipt_id, K->>'party', 'EDIT', (K->>'pay_date')::date, p_date, p_lines, nullif(btrim(coalesce(p_remark,'')),''), v_reason,
          (K->>'total')::numeric, (K->>'total_new')::numeric, (K->>'cash')::numeric, (K->>'cash_new')::numeric, auth.uid(), K->'adjust',
          (P->>'from_id')::uuid, p_company_id, CASE WHEN (P->>'moved')::boolean THEN P->>'to_party' END)
  RETURNING id INTO v_id;
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  SELECT u.id, left('Payment change to approve: ' || coalesce(K->>'party',''), 200),
         left(public.lwb_acc_shift_name(auth.uid()) || ' asks: ' || to_char((K->>'pay_date')::date, 'DD/MM') || ' ' ||
              public.lwb_receipt_rs((K->>'total')::numeric) || ': ' || public.lwb_receipt_move_text(P) ||
              CASE WHEN K->>'total' <> K->>'total_new' THEN ', new amount ' || public.lwb_receipt_rs((K->>'total_new')::numeric) ELSE '' END ||
              '. Reason: ' || v_reason, 900), 'RECEIPT_EDIT_ASK'
  FROM public.user_profiles u WHERE u.active = true AND lower(btrim(u.role)) = 'admin' AND u.id <> auth.uid();
  RETURN jsonb_build_object('id', v_id, 'check', K, 'brand', P);
END $$;

-- as in lwb_receipt_brand_change_setup.sql + the party
CREATE OR REPLACE FUNCTION public.lwb_receipt_edit_decide(p_id bigint, p_ok boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a public.lwb_receipt_edit_ask%ROWTYPE; r jsonb; v_note text := nullif(btrim(coalesce(p_note,'')),''); v_why text;
BEGIN
  IF NOT public.lwb_acc_admin() THEN RAISE EXCEPTION 'Only Admin can approve a payment change'; END IF;
  SELECT * INTO a FROM public.lwb_receipt_edit_ask WHERE id = p_id FOR UPDATE;
  IF a.id IS NULL OR a.status <> 'WAITING' THEN RAISE EXCEPTION 'This ask is not waiting any more'; END IF;
  IF NOT coalesce(p_ok, false) THEN
    IF v_note IS NULL THEN RAISE EXCEPTION 'Write why it is rejected'; END IF;
    UPDATE public.lwb_receipt_edit_ask SET status = 'REJECTED', decided_by = auth.uid(), decided_at = now(), decide_note = left(v_note, 300) WHERE id = a.id;
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
    VALUES (a.asked_by, left('Payment change rejected: ' || coalesce(a.party,''), 200),
            left(public.lwb_acc_shift_name(auth.uid()) || ' rejected ' || coalesce(a.party,'') || ' ' || to_char(a.date_old, 'DD/MM') || '. ' || v_note, 900), 'RECEIPT_EDIT_REJECT');
    RETURN jsonb_build_object('id', a.id, 'status', 'REJECTED');
  END IF;
  v_why := left(a.reason || ' (asked by ' || public.lwb_acc_shift_name(a.asked_by) || ', OK by ' || public.lwb_acc_shift_name(auth.uid()) || ')', 300);
  IF a.company_new IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.receipt_id = a.receipt_id AND p.cancelled_at IS NULL AND (p.company_id IS DISTINCT FROM a.company_old OR public.lwb_party_key(public.lwb_party_parent(p.party)) <> public.lwb_party_key(public.lwb_party_parent(a.party)))) THEN
      RAISE EXCEPTION 'The party or brand of this payment was changed after the ask. Reject it and ask again.';
    END IF;
    r := public.lwb_receipt_apply_move(a.receipt_id, a.date_new, a.lines, a.remark, v_why, a.company_new, a.party_new, a.id, a.asked_by);
  ELSE
    r := public.lwb_receipt_apply(a.receipt_id, a.date_new, a.lines, a.remark, v_why, a.id, a.asked_by);
  END IF;
  UPDATE public.lwb_receipt_edit_ask SET status = 'APPROVED', decided_by = auth.uid(), decided_at = now(), decide_note = left(v_note, 300),
         adjust = coalesce(r->'adjust', 'null'::jsonb) WHERE id = a.id;
  RETURN jsonb_build_object('id', a.id, 'status', 'APPROVED', 'adjust', r->'adjust', 'left', r->'left');
END $$;

CREATE OR REPLACE FUNCTION public.lwb_receipt_edit_asks(p_status text DEFAULT 'WAITING', p_days integer DEFAULT 60)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT (public.lwb_ledger_admin() OR public.lwb_acc_admin()) THEN RAISE EXCEPTION 'Admin / Accounts only'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', a.id, 'receipt_id', a.receipt_id, 'party', a.party, 'action', a.action,
      'date_old', a.date_old, 'date_new', a.date_new, 'lines', a.lines, 'remark', a.remark, 'reason', a.reason,
      'total_old', a.total_old, 'total_new', a.total_new, 'cash_old', a.cash_old, 'cash_new', a.cash_new,
      'status', a.status, 'by', public.lwb_acc_shift_name(a.asked_by), 'mine', a.asked_by = auth.uid(), 'at', a.asked_at,
      'decided_by', public.lwb_acc_shift_name(a.decided_by), 'decided_at', a.decided_at, 'decide_note', a.decide_note,
      'brand_old', (SELECT c.name FROM public.lwb_companies c WHERE c.id = a.company_old),
      'brand_new', (SELECT c.name FROM public.lwb_companies c WHERE c.id = a.company_new),
      'party_new', a.party_new, 'adjust', a.adjust, 'can_decide', public.lwb_acc_admin() AND a.status = 'WAITING') ORDER BY a.asked_at DESC)
    FROM public.lwb_receipt_edit_ask a
    WHERE (p_status IS NULL OR a.status = upper(p_status)) AND a.asked_at > now() - make_interval(days => greatest(coalesce(p_days, 60), 1))
      AND (public.lwb_acc_admin() OR a.asked_by = auth.uid() OR a.status = 'WAITING')), '[]'::jsonb);
END $$;

-- pages opened before this update still call these
CREATE OR REPLACE FUNCTION public.lwb_receipt_brand_check(p_receipt_id uuid, p_company_id uuid, p_total numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public.lwb_receipt_move_check(p_receipt_id, p_company_id, p_total, NULL) $$;
CREATE OR REPLACE FUNCTION public.lwb_receipt_edit_brand(p_receipt_id uuid, p_date date, p_lines jsonb, p_remark text, p_reason text, p_company_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT public.lwb_receipt_edit_move(p_receipt_id, p_date, p_lines, p_remark, p_reason, p_company_id, NULL) $$;
CREATE OR REPLACE FUNCTION public.lwb_receipt_brand_ask(p_receipt_id uuid, p_date date, p_lines jsonb, p_remark text, p_reason text, p_company_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT public.lwb_receipt_move_ask(p_receipt_id, p_date, p_lines, p_remark, p_reason, p_company_id, NULL) $$;
DROP FUNCTION IF EXISTS public.lwb_receipt_apply_brand(uuid,date,jsonb,text,text,uuid,bigint,uuid);
DROP FUNCTION IF EXISTS public.lwb_receipt_brand_core(uuid,uuid,text,bigint,uuid);
DROP FUNCTION IF EXISTS public.lwb_receipt_brand_plan(uuid,uuid,numeric);

REVOKE ALL ON FUNCTION public.lwb_receipt_move_plan(uuid,uuid,numeric,text), public.lwb_receipt_move_text(jsonb), public.lwb_receipt_move_core(uuid,uuid,text,text,bigint,uuid),
  public.lwb_receipt_apply_move(uuid,date,jsonb,text,text,uuid,text,bigint,uuid), public.lwb_receipt_move_check(uuid,uuid,numeric,text),
  public.lwb_receipt_edit_move(uuid,date,jsonb,text,text,uuid,text), public.lwb_receipt_move_ask(uuid,date,jsonb,text,text,uuid,text),
  public.lwb_receipt_brand_check(uuid,uuid,numeric), public.lwb_receipt_edit_brand(uuid,date,jsonb,text,text,uuid), public.lwb_receipt_brand_ask(uuid,date,jsonb,text,text,uuid),
  public.lwb_receipt_edit_decide(bigint,boolean,text), public.lwb_receipt_edit_asks(text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_receipt_move_check(uuid,uuid,numeric,text), public.lwb_receipt_edit_move(uuid,date,jsonb,text,text,uuid,text),
  public.lwb_receipt_move_ask(uuid,date,jsonb,text,text,uuid,text), public.lwb_receipt_brand_check(uuid,uuid,numeric),
  public.lwb_receipt_edit_brand(uuid,date,jsonb,text,text,uuid), public.lwb_receipt_brand_ask(uuid,date,jsonb,text,text,uuid),
  public.lwb_receipt_edit_decide(bigint,boolean,text), public.lwb_receipt_edit_asks(text,integer) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- LUXURY WRIST BRAND ERP — CHANGE THE BRAND OF A SAVED PARTY PAYMENT (Edit payment)
--
-- Runs by itself when merged to main. Safe to run again. Nothing is dropped, no payment is changed by this file.
-- Run after: lwb_ledger_admin_edit_setup.sql, lwb_ledger_accounts_edit_setup.sql, lwb_receipt_past_edit_setup.sql,
-- lwb_money_lock_setup.sql, lwb_party_refund, lwb_viha_* and lwb_payment_claim_* files.
-- NOTE: running lwb_receipt_past_edit_setup.sql again puts back lwb_receipt_edit_decide / _asks without the
-- brand; run this file again after it.
--
-- Mohit (29 Dec 2026): a payment was saved under the wrong brand and Edit payment could not change it.
--   * lwb_receipt_brand_check(receipt, brand, total)  what will happen, nothing is written: bills of the old brand
--     that become due again, bills of the new brand that get the money (oldest first), what stays as advance.
--   * lwb_receipt_edit_brand(...)  = lwb_receipt_edit + the brand. Same people as Edit payment (Admin, Accounts).
--     Money on bills of another brand is released, then set to the new brand's oldest due bills; the rest is that
--     brand's advance. Amount, cash box, cash difference and bank match stay as they are.
--   * A payment entered on an earlier day, or confirmed in the bank, needs Admin (the same rule as
--     lwb_money_lock_payment): Accounts send lwb_receipt_brand_ask, Admin decides in Approvals.
--   * Who / when / old and new brand / old and new bills: lwb_ledger_edit_log, action BRAND.
--   * Refused: money already given back to the party (refund), Viha margin already paid, payment of one PO.

BEGIN;
SET LOCAL lock_timeout = '15s';

ALTER TABLE public.lwb_receipt_edit_ask ADD COLUMN IF NOT EXISTS company_old uuid;
ALTER TABLE public.lwb_receipt_edit_ask ADD COLUMN IF NOT EXISTS company_new uuid;

-- ---------------------------------------------------------------------------
-- The plan: used by the preview and by the save, so both always say the same
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_receipt_brand_plan(p_receipt_id uuid, p_company_id uuid, p_total numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_party text; v_parent text; v_total numeric; v_old uuid; v_n int; v_po boolean; v_new_name text; v_old_name text;
  v_rel jsonb; v_kept numeric; v_left numeric; v_take numeric; v_sets jsonb := '[]'::jsonb; v_back numeric; v_why text; v_auto boolean; r record;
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
  IF v_old IS NOT DISTINCT FROM p_company_id THEN
    RETURN jsonb_build_object('same', true, 'party', v_parent, 'from_id', v_old, 'from', v_old_name, 'to_id', p_company_id, 'to', v_new_name, 'needs_admin', false);
  END IF;

  SELECT sum(a.amount) INTO v_back FROM public.lwb_party_allocs a
  WHERE a.receipt_id = p_receipt_id AND a.cancelled_at IS NULL AND a.refund_id IS NOT NULL;
  IF v_back > 0 THEN
    RAISE EXCEPTION 'Rs % of this payment was given back to the party as % money. Cancel that refund first.', round(v_back, 2), coalesce(v_old_name, 'no-brand');
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_viha_margin m WHERE m.receipt_id = p_receipt_id AND m.kind = 'PAID') THEN
    RAISE EXCEPTION 'The margin of this payment is already paid to Viha, so its brand can not be changed.';
  END IF;

  -- same rule as the trigger lwb_money_lock_payment; giving a brand to no-brand money is never locked
  IF v_old IS NOT NULL THEN
    SELECT CASE WHEN bool_or(p.mode <> 'CASH' AND public.lwb_money_bank_confirmed('PAYMENT', p.id)) THEN 'Confirmed in the bank'
                WHEN min((p.created_at AT TIME ZONE 'Asia/Kolkata')::date) < public.lwb_acc_today()
                THEN 'Entered on an old day (' || to_char(min(p.created_at) AT TIME ZONE 'Asia/Kolkata', 'DD/MM') || ')' END
      INTO v_why FROM public.lwb_tally_payments p WHERE p.receipt_id = p_receipt_id AND p.cancelled_at IS NULL;
  END IF;

  -- money on bills of another brand comes off; a bill without one clear brand keeps its money
  SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', x.order_id, 'order_no', x.order_no, 'invoice_no', x.invoice_no, 'amount', x.amt)
                            ORDER BY x.invoice_date, x.order_no) FILTER (WHERE x.off), '[]'::jsonb),
         coalesce(sum(x.amt) FILTER (WHERE NOT x.off), 0)
    INTO v_rel, v_kept
  FROM (SELECT a.order_id, o.order_no::text AS order_no, t.invoice_no, t.invoice_date, sum(a.amount) AS amt,
               coalesce(public.lwb_order_company(a.order_id) <> p_company_id, false) AS off
        FROM public.lwb_party_allocs a JOIN public.orders o ON o.id = a.order_id
        LEFT JOIN public.lwb_tally_invoices t ON t.order_id = a.order_id
        WHERE a.receipt_id = p_receipt_id AND a.cancelled_at IS NULL
        GROUP BY a.order_id, o.order_no, t.invoice_no, t.invoice_date) x;

  v_auto := public.lwb_viha_live() AND public.lwb_viha_is(v_parent);   -- Viha has its own order of bills
  v_left := greatest(round(coalesce(p_total, v_total) - v_kept, 2), 0);
  IF NOT v_auto THEN
    FOR r IN
      SELECT t.order_id, o.order_no::text AS order_no, t.invoice_no, public.lwb_order_tally_due(t.order_id) AS due
      FROM public.lwb_tally_invoices t JOIN public.orders o ON o.id = t.order_id
      WHERE t.amount IS NOT NULL
        AND public.lwb_party_key(public.lwb_party_parent(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by))) = public.lwb_party_key(v_parent)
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
  RETURN jsonb_build_object('same', false, 'party', v_parent, 'total', v_total, 'from_id', v_old, 'from', v_old_name,
    'to_id', p_company_id, 'to', v_new_name, 'released', v_rel, 'sets', v_sets, 'advance', CASE WHEN v_auto THEN NULL ELSE v_left END,
    'auto', v_auto, 'needs_admin', v_why IS NOT NULL, 'why', v_why);
END $$;

CREATE OR REPLACE FUNCTION public.lwb_receipt_brand_check(p_receipt_id uuid, p_company_id uuid, p_total numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.lwb_ledger_admin() THEN RAISE EXCEPTION 'Only Admin / Accounts can change the brand of a payment'; END IF;
  RETURN public.lwb_receipt_brand_plan(p_receipt_id, p_company_id, p_total);
END $$;

-- ---------------------------------------------------------------------------
-- The change itself
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_receipt_brand_core(p_receipt_id uuid, p_company_id uuid, p_reason text, p_ask_id bigint, p_asker uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE P jsonb; v_reason text := public.lwb_ledger_reason(p_reason); v_party text; v_old uuid; v_before jsonb; s jsonb;
BEGIN
  IF NOT public.lwb_ledger_admin() THEN RAISE EXCEPTION 'Only Admin / Accounts can change the brand of a payment'; END IF;
  SELECT public.lwb_party_parent(min(p1.party)) INTO v_party FROM public.lwb_tally_payments p1
  WHERE p1.receipt_id = p_receipt_id AND p1.cancelled_at IS NULL;
  IF v_party IS NULL THEN RAISE EXCEPTION 'Payment not found or cancelled'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_party|' || public.lwb_party_key(v_party)));
  P := public.lwb_receipt_brand_plan(p_receipt_id, p_company_id, NULL);
  IF (P->>'same')::boolean THEN RETURN P; END IF;
  IF (P->>'needs_admin')::boolean AND NOT public.lwb_acc_admin() THEN
    RAISE EXCEPTION 'Needs Admin OK: %. Send this change to Admin.', P->>'why';
  END IF;
  v_old := (P->>'from_id')::uuid;
  v_before := public.lwb_receipt_snap(p_receipt_id) || jsonb_build_object('company_id', v_old, 'brand', P->>'from');

  UPDATE public.lwb_party_allocs SET cancelled_at = now(), cancelled_by = auth.uid()
  WHERE receipt_id = p_receipt_id AND cancelled_at IS NULL
    AND order_id IN (SELECT (x->>'order_id')::uuid FROM jsonb_array_elements(P->'released') x);
  DELETE FROM public.lwb_viha_margin WHERE receipt_id = p_receipt_id;   -- made again for the new brand (as lwb_viha_receipt_for)
  UPDATE public.lwb_tally_payments SET company_id = p_company_id WHERE receipt_id = p_receipt_id AND cancelled_at IS NULL;
  UPDATE public.lwb_payment_claims SET company_id = p_company_id WHERE receipt_id = p_receipt_id AND company_id IS DISTINCT FROM p_company_id;

  FOR s IN SELECT * FROM jsonb_array_elements(P->'sets') LOOP
    INSERT INTO public.lwb_party_allocs (receipt_id, order_id, amount, created_by)
    VALUES (p_receipt_id, (s->>'order_id')::uuid, (s->>'amount')::numeric, auth.uid());
  END LOOP;
  -- one balance per brand: advance of either brand pays that brand's oldest due bills, as after every payment
  PERFORM public.lwb_party_apply_b(v_party, p_company_id, NULL);
  IF v_old IS NOT NULL THEN PERFORM public.lwb_party_apply_b(v_party, v_old, NULL); END IF;

  INSERT INTO public.lwb_ledger_edit_log (kind, action, ref_id, party, before, after, reason, changed_by)
  VALUES ('RECEIPT', 'BRAND', p_receipt_id, v_party, v_before,
          public.lwb_receipt_snap(p_receipt_id) || jsonb_build_object('company_id', p_company_id, 'brand', P->>'to'), v_reason, auth.uid());
  IF (P->>'needs_admin')::boolean THEN
    PERFORM public.lwb_receipt_edit_bell(p_ask_id, 'RECEIPT_EDIT_DONE', 'Payment brand changed: ' || v_party,
      v_party || ' ' || to_char((v_before->>'pay_date')::date, 'DD/MM') || ' ' || public.lwb_receipt_rs((P->>'total')::numeric) || ': ' ||
      coalesce(P->>'from', 'no brand') || ' -> ' || (P->>'to') || ' by ' || public.lwb_acc_shift_name(auth.uid()) ||
      coalesce('. Reason: ' || v_reason, ''), NULL, p_asker);
  END IF;
  RETURN P;
END $$;

-- amount / mode / date / remark first (only when they changed), then the brand; both or nothing
CREATE OR REPLACE FUNCTION public.lwb_receipt_apply_brand(p_receipt_id uuid, p_date date, p_lines jsonb, p_remark text, p_reason text,
                                                          p_company_id uuid, p_ask_id bigint, p_asker uuid)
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
  RETURN coalesce(r, '{}'::jsonb) || jsonb_build_object('brand', public.lwb_receipt_brand_core(p_receipt_id, p_company_id, p_reason, p_ask_id, p_asker));
END $$;

CREATE OR REPLACE FUNCTION public.lwb_receipt_edit_brand(p_receipt_id uuid, p_date date, p_lines jsonb, p_remark text, p_reason text, p_company_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.lwb_ledger_admin() THEN RAISE EXCEPTION 'Only Admin / Accounts can edit a payment'; END IF;
  RETURN public.lwb_receipt_apply_brand(p_receipt_id, p_date, p_lines, p_remark, p_reason, p_company_id, NULL, NULL);
END $$;

-- ---------------------------------------------------------------------------
-- Accounts ask, Admin decides (same list as the old cash payment change)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_receipt_brand_ask(p_receipt_id uuid, p_date date, p_lines jsonb, p_remark text, p_reason text, p_company_id uuid)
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
  P := public.lwb_receipt_brand_plan(p_receipt_id, p_company_id, (K->>'total_new')::numeric);
  IF (P->>'same')::boolean THEN RAISE EXCEPTION 'The payment is already of this brand'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_receipt_edit_ask a WHERE a.receipt_id = p_receipt_id AND a.status = 'WAITING') THEN
    RAISE EXCEPTION 'A change of this payment is already waiting for Admin';
  END IF;
  INSERT INTO public.lwb_receipt_edit_ask (receipt_id, party, action, date_old, date_new, lines, remark, reason,
         total_old, total_new, cash_old, cash_new, asked_by, adjust, company_old, company_new)
  VALUES (p_receipt_id, K->>'party', 'EDIT', (K->>'pay_date')::date, p_date, p_lines, nullif(btrim(coalesce(p_remark,'')),''), v_reason,
          (K->>'total')::numeric, (K->>'total_new')::numeric, (K->>'cash')::numeric, (K->>'cash_new')::numeric, auth.uid(), K->'adjust',
          (P->>'from_id')::uuid, p_company_id)
  RETURNING id INTO v_id;
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  SELECT u.id, left('Payment brand change to approve: ' || coalesce(K->>'party',''), 200),
         left(public.lwb_acc_shift_name(auth.uid()) || ' asks: ' || coalesce(K->>'party','') || ' ' || to_char((K->>'pay_date')::date, 'DD/MM') || ' ' ||
              public.lwb_receipt_rs((K->>'total')::numeric) || ' ' || coalesce(P->>'from','no brand') || ' -> ' || (P->>'to') ||
              CASE WHEN K->>'total' <> K->>'total_new' THEN ', new amount ' || public.lwb_receipt_rs((K->>'total_new')::numeric) ELSE '' END ||
              '. Reason: ' || v_reason, 900), 'RECEIPT_EDIT_ASK'
  FROM public.user_profiles u WHERE u.active = true AND lower(btrim(u.role)) = 'admin' AND u.id <> auth.uid();
  RETURN jsonb_build_object('id', v_id, 'check', K, 'brand', P);
END $$;

-- live body of 29 Dec 2026 + the brand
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
    IF EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.receipt_id = a.receipt_id AND p.cancelled_at IS NULL AND p.company_id IS DISTINCT FROM a.company_old) THEN
      RAISE EXCEPTION 'The brand of this payment was changed after the ask. Reject it and ask again.';
    END IF;
    r := public.lwb_receipt_apply_brand(a.receipt_id, a.date_new, a.lines, a.remark, v_why, a.company_new, a.id, a.asked_by);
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
      'adjust', a.adjust, 'can_decide', public.lwb_acc_admin() AND a.status = 'WAITING') ORDER BY a.asked_at DESC)
    FROM public.lwb_receipt_edit_ask a
    WHERE (p_status IS NULL OR a.status = upper(p_status)) AND a.asked_at > now() - make_interval(days => greatest(coalesce(p_days, 60), 1))
      AND (public.lwb_acc_admin() OR a.asked_by = auth.uid() OR a.status = 'WAITING')), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.lwb_receipt_brand_plan(uuid,uuid,numeric), public.lwb_receipt_brand_core(uuid,uuid,text,bigint,uuid),
  public.lwb_receipt_apply_brand(uuid,date,jsonb,text,text,uuid,bigint,uuid), public.lwb_receipt_brand_check(uuid,uuid,numeric),
  public.lwb_receipt_edit_brand(uuid,date,jsonb,text,text,uuid), public.lwb_receipt_brand_ask(uuid,date,jsonb,text,text,uuid),
  public.lwb_receipt_edit_decide(bigint,boolean,text), public.lwb_receipt_edit_asks(text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_receipt_brand_check(uuid,uuid,numeric), public.lwb_receipt_edit_brand(uuid,date,jsonb,text,text,uuid),
  public.lwb_receipt_brand_ask(uuid,date,jsonb,text,text,uuid), public.lwb_receipt_edit_decide(bigint,boolean,text),
  public.lwb_receipt_edit_asks(text,integer) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

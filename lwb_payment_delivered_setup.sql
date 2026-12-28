-- Payment entered = Delivered (Mohit, 28 Dec 2026). When the vehicle is back and the cashier enters the party's payment,
-- that PO is delivered: no separate step, with or without the app on the driver's phone.
-- The Party payment popup (party-pay.js) shows the POs that are out for delivery, ticks "Delivered", and after the payment
-- is saved calls lwb_pay_delivered. Run after lwb_vehicle_return_setup.sql (this file replaces its lwb_vret_list and
-- lwb_vret_deliver: if that file is run again, run this one again).
--   lwb_vret_rows()            open POs that left the godown (internal)
--   lwb_pay_out_list()         the same for everyone who may enter a party payment; plain = may tick Delivered without money
--   lwb_vret_deliver_core()    writes the mark (internal)
--   lwb_vret_deliver()         Vehicle Return page: Admin / Cashier, now also for drivers with the app
--   lwb_pay_delivered()        payment popup: Admin / Cashier always; Accounts only together with a payment of that party
-- A PO still in the godown is never closed (advance / old due). Payments confirmed from Bank Payments, a new split of an
-- old advance and a bill made later do not mark anything: nobody saw the vehicle come back.

CREATE OR REPLACE FUNCTION public.lwb_vret_rows()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce((SELECT jsonb_agg(r ORDER BY r->>'vehicle_no', r->>'out_at') FROM (
    SELECT jsonb_build_object(
      'order_id', o.id, 'order_no', o.order_no, 'party', btrim(o.customer_name::text),
      'pay_party', btrim(public.lwb_order_party(o.customer_name::text, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)),
      'company_id', public.lwb_order_company(o.id),
      'vehicle_no', coalesce(nullif(btrim(a.vehicle_no),''),'-'), 'driver_name', a.driver_name, 'driver_mobile', a.driver_mobile,
      'has_app', public.lwb_vret_has_app(a.driver_mobile),
      'out_at', coalesce(x.out_at, (SELECT min(t.started_at) FROM public.lwb_dtrip t WHERE o.id = ANY (t.stops)), a.loading_completed_at),
      'bill_no', t.invoice_no, 'bill_amount', t.amount,
      'paid', public.lwb_order_office_paid(o.id),
      'returned', EXISTS (SELECT 1 FROM public.lwb_gate_returns g WHERE g.order_id = o.id AND upper(coalesce(g.status,'')) <> 'CANCELLED')) r
    FROM public.orders o
    JOIN LATERAL (SELECT * FROM public.dispatch_assignments da WHERE da.order_id = o.id
                  ORDER BY da.updated_at DESC NULLS LAST LIMIT 1) a ON true
    LEFT JOIN public.lwb_po_out_delivery x ON x.order_id = o.id
    LEFT JOIN public.lwb_tally_invoices t ON t.order_id = o.id
    WHERE lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched')
      AND upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) NOT LIKE 'SELF%'
      AND upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) NOT LIKE 'DIRECT%'
      AND (x.order_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.lwb_dtrip d WHERE o.id = ANY (d.stops) AND d.status IN ('STARTED','RETURNING','CLOSED')))
      AND NOT EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = o.id)
      AND NOT EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'DELIVERED')
      AND o.order_date >= now() - interval '60 days') q(r)), '[]'::jsonb)
$fn$;
REVOKE ALL ON FUNCTION public.lwb_vret_rows() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_vret_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF public.lwb_vret_staff() IS NULL THEN RAISE EXCEPTION 'Only Admin or the Cashier can open Vehicle Return'; END IF;
  RETURN public.lwb_vret_rows();
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_vret_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_vret_list() TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_pay_out_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF public.lwb_vret_staff() IS NULL AND NOT (public.lwb_tally_staff() OR public.lwb_acc_cashier()) THEN
    RAISE EXCEPTION 'Only Admin, Accounts or the Cashier can see this list';
  END IF;
  RETURN jsonb_build_object('plain', public.lwb_vret_staff() IS NOT NULL, 'rows', public.lwb_vret_rows());
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_pay_out_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_pay_out_list() TO authenticated;

-- p_skip: a PO closed by somebody else in the meantime (the driver on the app) is left alone instead of an error.
CREATE OR REPLACE FUNCTION public.lwb_vret_deliver_core(p_ids uuid[], p_note text, p_role text, p_src text, p_skip boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_me text; v_id uuid; v_o public.orders%ROWTYPE;
  v_st text; v_note text := nullif(btrim(coalesce(p_note,'')),''); v_txt text; v_bill numeric; v_paid numeric;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_done text[] := '{}';
BEGIN
  IF coalesce(cardinality(p_ids),0) = 0 THEN RAISE EXCEPTION 'Choose at least one PO'; END IF;
  IF cardinality(p_ids) > 50 THEN RAISE EXCEPTION 'Too many POs at once (50 max)'; END IF;
  IF length(coalesce(v_note,'')) > 200 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  SELECT full_name INTO v_me FROM public.user_profiles WHERE id = auth.uid();

  FOREACH v_id IN ARRAY (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(p_ids) x) LOOP
    SELECT * INTO v_o FROM public.orders WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'PO not found'; END IF;
    v_st := lower(btrim(coalesce(v_o.status::text,'')));
    IF v_st IN ('delivered','closed','completed')
       OR EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = v_id)
       OR EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = v_id AND m.kind = 'DELIVERED') THEN
      CONTINUE WHEN p_skip;
      RAISE EXCEPTION 'PO % is already delivered', v_o.order_no;
    END IF;
    IF v_st NOT IN ('loaded','invoiced','dispatched') THEN
      RAISE EXCEPTION 'PO % is not loaded (status %)', v_o.order_no, coalesce(nullif(v_st,''),'-');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.lwb_po_out_delivery x WHERE x.order_id = v_id)
       AND NOT EXISTS (SELECT 1 FROM public.lwb_dtrip d WHERE v_id = ANY (d.stops) AND d.status IN ('STARTED','RETURNING','CLOSED')) THEN
      RAISE EXCEPTION 'PO % has not gone out for delivery yet', v_o.order_no;
    END IF;

    SELECT t.amount INTO v_bill FROM public.lwb_tally_invoices t WHERE t.order_id = v_id;
    v_paid := public.lwb_order_office_paid(v_id);
    v_txt := p_src || ' · ' || CASE WHEN v_bill IS NULL THEN 'bill not made'
                                    ELSE 'paid Rs ' || rtrim(to_char(v_paid,'FM999999990.##'),'.') || ' of Rs ' || rtrim(to_char(v_bill,'FM999999990.##'),'.') END
             || coalesce(' · ' || v_note, '');
    BEGIN
      UPDATE public.orders SET status = 'delivered' WHERE id = v_id;
    EXCEPTION WHEN check_violation THEN NULL;  -- the live status list has no 'delivered': the mark still counts
    END;
    INSERT INTO public.lwb_admin_order_marks(order_id, kind, mark_date, old_status, note, marked_by, marked_by_name, marked_by_role)
    VALUES (v_id, 'DELIVERED', v_today, v_st, left(v_txt, 300), auth.uid(), v_me, upper(p_role));

    IF v_bill IS NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = v_id) THEN
      INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
      SELECT p.id, 'Delivered (' || p_src || ') — Make Tally bill',
        coalesce(v_o.order_no,'PO') || ' · ' || coalesce(btrim(v_o.customer_name),'') || ': marked Delivered by ' ||
        coalesce(v_me,'Cashier') || '. Make the bill (Billing & Outstanding > Bills to make).',
        'TALLY_BILL_PENDING', v_id
      FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'accounts';
    END IF;
    v_done := array_append(v_done, v_o.order_no::text);
  END LOOP;
  RETURN jsonb_build_object('delivered', cardinality(v_done), 'orders', to_jsonb(v_done));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_vret_deliver_core(uuid[], text, text, text, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_vret_deliver(p_ids uuid[], p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_vret_staff();
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Only Admin or the Cashier can mark a PO Delivered on Vehicle Return'; END IF;
  RETURN public.lwb_vret_deliver_core(p_ids, p_note, v_role, 'Vehicle Return', false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_vret_deliver(uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_vret_deliver(uuid[], text) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_pay_delivered(p_ids uuid[], p_receipt uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_vret_staff(); v_party text; v_no text;
BEGIN
  IF v_role IS NULL THEN
    IF NOT (public.lwb_tally_staff() OR public.lwb_acc_cashier()) THEN
      RAISE EXCEPTION 'Only Admin, Accounts or the Cashier can mark a PO Delivered with a payment';
    END IF;
    -- Accounts: only with the payment just entered, and only POs of the party that paid
    SELECT p.party INTO v_party FROM public.lwb_tally_payments p
    WHERE p.receipt_id = p_receipt AND p.cancelled_at IS NULL AND p.created_by = auth.uid()
      AND p.created_at > now() - interval '1 hour' LIMIT 1;
    IF v_party IS NULL THEN RAISE EXCEPTION 'Accounts can mark Delivered only together with a payment. Without a payment the Cashier does it.'; END IF;
    SELECT o.order_no INTO v_no FROM public.orders o
    WHERE o.id = ANY (p_ids)
      AND public.lwb_party_key(public.lwb_party_parent(public.lwb_order_party(o.customer_name::text, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)))
          <> public.lwb_party_key(public.lwb_party_parent(v_party)) LIMIT 1;
    IF v_no IS NOT NULL THEN RAISE EXCEPTION 'PO % is not of %', v_no, v_party; END IF;
    v_role := 'accounts';
  END IF;
  RETURN public.lwb_vret_deliver_core(p_ids, NULL, v_role, CASE WHEN p_receipt IS NULL THEN 'Cashier' ELSE 'With payment' END, true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_pay_delivered(uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_pay_delivered(uuid[], uuid) TO authenticated;

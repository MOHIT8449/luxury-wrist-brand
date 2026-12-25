-- Vehicle Return (Mohit, 25 Dec 2026): some drivers have no phone / no app, so nobody presses Delivered after
-- Out for delivery. The PO then stays open and the vehicle stays busy (no new Transport). When the vehicle comes
-- back, the Cashier presses Mark Delivered on the Vehicle Return page (Mohit: only the Cashier, one plain button).
-- It writes the same mark Admin uses (lwb_admin_order_marks), so the busy-vehicle rule frees the vehicle once all
-- its POs close. Money and returns are entered as today (Payment Collection / party payment, Gate return); the mark
-- only notes what was paid at that time. App drivers go on as now: only Admin can mark a PO whose driver has the app.
-- Cashier = role 'cashier', or a login Admin gave the Cashier page (accounts-dashboard.html#cash) or this page.

-- Driver mobile has an active driver login (the app).
CREATE OR REPLACE FUNCTION public.lwb_vret_has_app(p_mobile text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT length(right(regexp_replace(coalesce(p_mobile,''), '\D', '', 'g'), 10)) = 10 AND EXISTS (
    SELECT 1 FROM public.user_profiles p
    WHERE p.active = true AND lower(btrim(p.role)) = 'driver'
      AND right(regexp_replace(coalesce(p.mobile,''), '\D', '', 'g'), 10) = right(regexp_replace(coalesce(p_mobile,''), '\D', '', 'g'), 10))
$fn$;
REVOKE ALL ON FUNCTION public.lwb_vret_has_app(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_vret_staff()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN lower(btrim(p.role)) = 'admin' THEN 'admin' ELSE 'cashier' END
  FROM public.user_profiles p
  WHERE p.id = auth.uid() AND p.active = true
    AND (lower(btrim(p.role)) IN ('admin','cashier')
         OR EXISTS (SELECT 1 FROM public.lwb_user_page_access a WHERE a.user_id = p.id
                    AND a.extra && ARRAY['accounts-dashboard.html#cash','vehicle-return.html']::text[]))
$fn$;
REVOKE ALL ON FUNCTION public.lwb_vret_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_vret_staff() TO authenticated;

-- Open POs: left the godown (Gate Pass Out for delivery, or trip started), no delivery entry, not marked Delivered.
CREATE OR REPLACE FUNCTION public.lwb_vret_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF public.lwb_vret_staff() IS NULL THEN RAISE EXCEPTION 'Only Admin or the Cashier can open Vehicle Return'; END IF;
  RETURN coalesce((SELECT jsonb_agg(r ORDER BY r->>'vehicle_no', r->>'out_at') FROM (
    SELECT jsonb_build_object(
      'order_id', o.id, 'order_no', o.order_no, 'party', btrim(o.customer_name::text),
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
      AND o.order_date >= now() - interval '60 days') q(r)), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_vret_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_vret_list() TO authenticated;

-- Mark Delivered. p_ids = the POs ticked (one vehicle, or one PO).
DROP FUNCTION IF EXISTS public.lwb_vret_deliver(jsonb, text);
CREATE OR REPLACE FUNCTION public.lwb_vret_deliver(p_ids uuid[], p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_vret_staff();
  v_me text; v_id uuid; v_o public.orders%ROWTYPE; v_a public.dispatch_assignments%ROWTYPE;
  v_st text; v_note text := nullif(btrim(coalesce(p_note,'')),''); v_txt text; v_bill numeric; v_paid numeric;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_done text[] := '{}';
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Only Admin or the Cashier can mark a PO Delivered on Vehicle Return'; END IF;
  IF coalesce(cardinality(p_ids),0) = 0 THEN RAISE EXCEPTION 'Choose at least one PO'; END IF;
  IF cardinality(p_ids) > 50 THEN RAISE EXCEPTION 'Too many POs at once (50 max)'; END IF;
  IF length(coalesce(v_note,'')) > 200 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  SELECT full_name INTO v_me FROM public.user_profiles WHERE id = auth.uid();

  FOREACH v_id IN ARRAY (SELECT array_agg(DISTINCT x) FROM unnest(p_ids) x) LOOP
    SELECT * INTO v_o FROM public.orders WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'PO not found'; END IF;
    v_st := lower(btrim(coalesce(v_o.status::text,'')));
    IF v_st IN ('delivered','closed','completed')
       OR EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = v_id)
       OR EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = v_id AND m.kind = 'DELIVERED') THEN
      RAISE EXCEPTION 'PO % is already delivered', v_o.order_no;
    END IF;
    IF v_st NOT IN ('loaded','invoiced','dispatched') THEN
      RAISE EXCEPTION 'PO % is not loaded (status %)', v_o.order_no, coalesce(nullif(v_st,''),'-');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.lwb_po_out_delivery x WHERE x.order_id = v_id)
       AND NOT EXISTS (SELECT 1 FROM public.lwb_dtrip d WHERE v_id = ANY (d.stops) AND d.status IN ('STARTED','RETURNING','CLOSED')) THEN
      RAISE EXCEPTION 'PO % has not gone out for delivery yet', v_o.order_no;
    END IF;
    SELECT * INTO v_a FROM public.dispatch_assignments WHERE order_id = v_id ORDER BY updated_at DESC NULLS LAST LIMIT 1;
    IF v_role <> 'admin' AND public.lwb_vret_has_app(v_a.driver_mobile) THEN
      RAISE EXCEPTION 'PO %: driver % has the app, so the driver marks it Delivered (or Admin)', v_o.order_no, coalesce(v_a.driver_name,'');
    END IF;

    SELECT t.amount INTO v_bill FROM public.lwb_tally_invoices t WHERE t.order_id = v_id;
    v_paid := public.lwb_order_office_paid(v_id);
    v_txt := 'Vehicle Return · ' || CASE WHEN v_bill IS NULL THEN 'bill not made'
                                         ELSE 'paid Rs ' || to_char(v_paid,'FM999999990.##') || ' of Rs ' || to_char(v_bill,'FM999999990.##') END
             || coalesce(' · ' || v_note, '');
    BEGIN
      UPDATE public.orders SET status = 'delivered' WHERE id = v_id;
    EXCEPTION WHEN check_violation THEN NULL;  -- the live status list has no 'delivered': the mark still counts
    END;
    INSERT INTO public.lwb_admin_order_marks(order_id, kind, mark_date, old_status, note, marked_by, marked_by_name, marked_by_role)
    VALUES (v_id, 'DELIVERED', v_today, v_st, left(v_txt, 300), auth.uid(), v_me, upper(v_role));

    IF v_bill IS NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = v_id) THEN
      INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
      SELECT p.id, 'Delivered on Vehicle Return — Make Tally bill',
        coalesce(v_o.order_no,'PO') || ' · ' || coalesce(btrim(v_o.customer_name),'') || ': marked Delivered by ' ||
        coalesce(v_me,'Cashier') || ' on Vehicle Return. Make the bill (Billing & Outstanding > Bills to make).',
        'TALLY_BILL_PENDING', v_id
      FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'accounts';
    END IF;
    v_done := array_append(v_done, v_o.order_no::text);
  END LOOP;
  RETURN jsonb_build_object('delivered', cardinality(v_done), 'orders', to_jsonb(v_done));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_vret_deliver(uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_vret_deliver(uuid[], text) TO authenticated;

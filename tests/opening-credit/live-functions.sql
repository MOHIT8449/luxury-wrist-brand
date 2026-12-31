-- Live functions of 31 Dec 2026 that set money against bills (no data). Used by opening-credit.test.mjs.
SET check_function_bodies=off;
CREATE OR REPLACE FUNCTION public.lwb_order_payments(p_ids uuid[])
 RETURNS TABLE(order_id uuid, pay_date date, at timestamp with time zone, src text, mode text, amount numeric, ref text, by_name text, status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.lwb_outstanding_viewer() THEN
    RAISE EXCEPTION 'Admin / Accounts / Sales Head only.';
  END IF;
  IF coalesce(cardinality(p_ids), 0) > 1000 THEN
    RAISE EXCEPTION 'Max 1000 orders at a time.';
  END IF;
  RETURN QUERY
  WITH ids AS (SELECT DISTINCT x AS id FROM unnest(p_ids) AS x),
  chq AS (
    SELECT c.src AS s, c.src_id AS i, c.deposited_on FROM public.lwb_acc_cheques c
  ),
  ver AS (
    SELECT v.src AS s, v.src_id AS i, v.status AS st FROM public.lwb_acc_verify v
  ),
  -- driver money (older rows have only cash_reported + payment_mode)
  d AS (
    SELECT r.id, r.order_id AS oid, coalesce(r.payment_reviewed_at, r.reported_at) AS at,
           coalesce(dp.full_name, 'Driver') AS driver,
           CASE WHEN r.payment_status = 'VERIFIED' THEN 'RECEIVED' ELSE 'WITH_DRIVER' END AS st,
           coalesce(r.cash_amount, CASE WHEN r.online_amount IS NULL AND coalesce(r.payment_mode,'CASH') = 'CASH'
                                        THEN r.cash_reported ELSE 0 END) AS cash,
           coalesce(r.online_amount, CASE WHEN r.cash_amount IS NULL AND coalesce(r.payment_mode,'CASH') <> 'CASH'
                                          THEN r.cash_reported ELSE 0 END) AS online,
           coalesce(nullif(r.online_mode,''), nullif(regexp_replace(coalesce(r.payment_mode,''), '^CASH\+?', ''), ''), 'UPI') AS omode,
           coalesce(nullif(btrim(r.bank_ref),''), nullif(btrim(r.online_reference),''), nullif(btrim(r.payment_reference),'')) AS ref
    FROM public.lwb_delivery_reports r
    JOIN ids ON ids.id = r.order_id
    LEFT JOIN public.user_profiles dp ON dp.id = r.driver_user_id
    WHERE coalesce(r.cash_reported,0) > 0 AND coalesce(r.payment_status,'') <> 'REJECTED'
  ),
  rc AS (  -- party payment receipts that were split to these POs
    SELECT p.receipt_id, min(p.pay_date) AS pay_date, min(p.created_at) AS at,
           string_agg(DISTINCT p.mode, '+') AS mode,
           string_agg(DISTINCT nullif(btrim(p.ref_no),''), ', ') AS ref,
           (SELECT u.full_name FROM public.user_profiles u WHERE u.id = min(p.created_by::text)::uuid) AS by_name,
           min(CASE WHEN p.mode <> 'CHEQUE' THEN NULL
                    WHEN v.st = 'REJECTED' THEN 1 WHEN v.st = 'VERIFIED' THEN 4
                    WHEN c.deposited_on IS NOT NULL THEN 3 ELSE 2 END) AS chq
    FROM public.lwb_tally_payments p
    LEFT JOIN chq c ON c.s = 'PAYMENT' AND c.i = p.id
    LEFT JOIN ver v ON v.s = 'PAYMENT' AND v.i = p.id
    WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
      AND p.receipt_id IN (SELECT a.receipt_id FROM public.lwb_party_allocs a JOIN ids ON ids.id = a.order_id WHERE a.cancelled_at IS NULL)
    GROUP BY p.receipt_id
  )
  SELECT d.oid, (d.at AT TIME ZONE 'Asia/Kolkata')::date, d.at, 'DRIVER'::text, 'CASH'::text, round(d.cash,2),
         NULL::text, d.driver, d.st
  FROM d WHERE d.cash > 0
  UNION ALL
  SELECT d.oid, (d.at AT TIME ZONE 'Asia/Kolkata')::date, d.at, 'DRIVER'::text,
         CASE WHEN d.omode IN ('UPI','BANK','CHEQUE') THEN d.omode ELSE 'UPI' END, round(d.online,2),
         d.ref, d.driver,
         CASE WHEN d.st = 'WITH_DRIVER' THEN d.st
              WHEN d.omode <> 'CHEQUE' THEN 'RECEIVED'
              WHEN v.st = 'REJECTED' THEN 'CHEQUE_BOUNCED' WHEN v.st = 'VERIFIED' THEN 'CHEQUE_CLEARED'
              WHEN c.deposited_on IS NOT NULL THEN 'CHEQUE_DEPOSITED' ELSE 'CHEQUE_IN_HAND' END
  FROM d
  LEFT JOIN chq c ON c.s = 'DRIVER_ONLINE' AND c.i = d.id
  LEFT JOIN ver v ON v.s = 'DRIVER_ONLINE' AND v.i = d.id
  WHERE d.online > 0
  UNION ALL
  SELECT p.order_id, p.pay_date, p.created_at, 'OFFICE'::text, p.mode, p.amount, nullif(btrim(p.ref_no),''),
         u.full_name,
         CASE WHEN p.mode <> 'CHEQUE' THEN 'RECEIVED'
              WHEN v.st = 'REJECTED' THEN 'CHEQUE_BOUNCED' WHEN v.st = 'VERIFIED' THEN 'CHEQUE_CLEARED'
              WHEN c.deposited_on IS NOT NULL THEN 'CHEQUE_DEPOSITED' ELSE 'CHEQUE_IN_HAND' END
  FROM public.lwb_tally_payments p
  JOIN ids ON ids.id = p.order_id
  LEFT JOIN public.user_profiles u ON u.id = p.created_by
  LEFT JOIN chq c ON c.s = 'PAYMENT' AND c.i = p.id
  LEFT JOIN ver v ON v.s = 'PAYMENT' AND v.i = p.id
  WHERE p.cancelled_at IS NULL
  UNION ALL
  SELECT a.order_id, rc.pay_date, a.created_at, 'PARTY'::text, coalesce(rc.mode,'CASH'), a.amount, rc.ref, rc.by_name,
         CASE rc.chq WHEN 1 THEN 'CHEQUE_BOUNCED' WHEN 2 THEN 'CHEQUE_IN_HAND' WHEN 3 THEN 'CHEQUE_DEPOSITED'
                     WHEN 4 THEN 'CHEQUE_CLEARED' ELSE 'RECEIVED' END
  FROM public.lwb_party_allocs a
  JOIN ids ON ids.id = a.order_id
  JOIN rc ON rc.receipt_id = a.receipt_id
  WHERE a.cancelled_at IS NULL
  ORDER BY 1, 3;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.lwb_out_new_money(p_order uuid, p_since timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.order_id = p_order AND p.cancelled_at IS NULL AND p.amount > 0 AND p.created_at > p_since)
      OR EXISTS (SELECT 1 FROM public.lwb_party_allocs a WHERE a.order_id = p_order AND a.cancelled_at IS NULL AND a.amount > 0
                 AND (SELECT min(r.created_at) FROM public.lwb_tally_payments r WHERE r.receipt_id = a.receipt_id) > p_since)
$function$
;
CREATE OR REPLACE FUNCTION public.lwb_paid_deliver_sweep()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date;
  v_r record; v_n integer := 0;
BEGIN
  FOR v_r IN
    WITH o AS (
      SELECT o.id, lower(btrim(o.status::text)) AS st, t.amount AS bill, public.lwb_order_office_paid(o.id) AS paid,
        upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) LIKE 'SELF%'
          OR upper(btrim(coalesce(to_jsonb(a) ->> 'transporter_name',''))) LIKE 'SELF%' AS self,
        a.loading_completed_at AS loaded_at, coalesce((to_jsonb(o) ->> 'created_at')::timestamptz, o.order_date) AS made_at
      FROM public.orders o
      JOIN public.lwb_tally_invoices t ON t.order_id = o.id
      LEFT JOIN LATERAL (SELECT * FROM public.dispatch_assignments da WHERE da.order_id = o.id
                         ORDER BY da.updated_at DESC NULLS LAST LIMIT 1) a ON true
      WHERE lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched')
        AND upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) NOT LIKE 'DIRECT%'
        AND (EXISTS (SELECT 1 FROM public.lwb_po_out_delivery x WHERE x.order_id = o.id)
             OR EXISTS (SELECT 1 FROM public.lwb_dtrip d WHERE o.id = ANY (d.stops) AND d.status IN ('STARTED','RETURNING','CLOSED')))
        AND NOT EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = o.id)
        AND NOT EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'DELIVERED')
        AND NOT EXISTS (SELECT 1 FROM public.lwb_paid_deliver_skip s WHERE s.order_id = o.id)
        AND o.order_date >= now() - interval '60 days')
    SELECT o.*, p.created_by
    FROM o JOIN LATERAL (
      SELECT q.created_by, q.created_at FROM (
        SELECT y.created_by, y.created_at FROM public.lwb_tally_payments y WHERE y.order_id = o.id AND y.cancelled_at IS NULL
        UNION ALL
        SELECT z.created_by, z.created_at FROM public.lwb_party_allocs z WHERE z.order_id = o.id AND z.cancelled_at IS NULL) q
      WHERE q.created_by IS NOT NULL ORDER BY q.created_at DESC LIMIT 1) p ON true
    WHERE o.bill > 0 AND o.paid > 0
      AND (public.lwb_out_new_money(o.id, CASE WHEN o.self THEN o.made_at ELSE o.loaded_at END)
           OR (o.bill - o.paid <= greatest(0.5, least(500, o.bill * 0.02)) AND (o.self OR p.created_at > o.loaded_at)))
      AND (o.self OR ((o.loaded_at AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date < v_today))
  LOOP
    INSERT INTO public.lwb_admin_order_marks(order_id, kind, mark_date, old_status, note, marked_by, marked_by_name, marked_by_role)
    VALUES (v_r.id, 'DELIVERED', (now() AT TIME ZONE 'Asia/Kolkata')::date, v_r.st,
      'Payment collected · paid Rs ' || rtrim(to_char(v_r.paid,'FM999999990.##'),'.') || ' of Rs ' || rtrim(to_char(v_r.bill,'FM999999990.##'),'.'),
      v_r.created_by, 'Payment received', 'AUTO')
    ON CONFLICT (order_id, kind) DO NOTHING;
    CONTINUE WHEN NOT FOUND;
    -- the rest is not asked again at night
    IF v_r.bill - v_r.paid > 0.5 THEN
      INSERT INTO public.lwb_out_reports(order_id, day, answer, by_user, by_name)
      VALUES (v_r.id, v_today, 'CREDIT', v_r.created_by, 'Payment received');
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.lwb_party_apply_b(p_parent text, p_company uuid, p_allocs jsonb)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_free numeric; v_left numeric; v_want jsonb := '[]'::jsonb; v_line jsonb;
  v_order uuid; v_amt numeric; v_due numeric; v_party text; v_no text; v_oc uuid;
  v_seen uuid[] := '{}'; v_total numeric := 0; v_take numeric; v_bname text; r record;
BEGIN
  SELECT COALESCE(sum(f.free),0) INTO v_free FROM public.lwb_party_receipt_free_b(p_parent, p_company) f;
  SELECT c.name INTO v_bname FROM public.lwb_companies c WHERE c.id = p_company;

  IF p_allocs IS NULL AND public.lwb_viha_live() AND public.lwb_viha_is(p_parent) THEN RETURN public.lwb_viha_apply(p_parent, p_company); END IF;
  IF p_allocs IS NULL THEN
    IF p_company IS NULL THEN RETURN 0; END IF;
    v_left := v_free;
    FOR r IN
      SELECT t.order_id, public.lwb_order_tally_due(t.order_id) AS due
      FROM public.lwb_tally_invoices t JOIN public.orders o ON o.id = t.order_id
      WHERE t.amount IS NOT NULL
        AND public.lwb_party_key(public.lwb_party_parent(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by))) = public.lwb_party_key(p_parent)
        AND public.lwb_order_company(t.order_id) = p_company
      ORDER BY t.invoice_date, t.entered_at, o.order_no
    LOOP
      EXIT WHEN v_left < 0.01;
      CONTINUE WHEN r.due IS NULL OR r.due < 0.01;
      v_take := least(r.due, v_left);
      v_want := v_want || jsonb_build_object('order_id', r.order_id, 'amount', v_take);
      v_left := v_left - v_take;
    END LOOP;
  ELSE
    IF jsonb_typeof(p_allocs) <> 'array' THEN RAISE EXCEPTION 'Bad split list'; END IF;
    IF jsonb_array_length(p_allocs) > 200 THEN RAISE EXCEPTION 'Too many bills in one split'; END IF;
    v_want := p_allocs;
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(v_want) LOOP
    BEGIN
      v_order := (v_line->>'order_id')::uuid;
      v_amt := round(coalesce(nullif(v_line->>'amount',''),'0')::numeric, 2);
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'Bad bill or amount in the split';
    END;
    CONTINUE WHEN v_amt = 0;
    IF v_amt < 0 THEN RAISE EXCEPTION 'Split amount can not be less than zero'; END IF;
    IF v_order = ANY (v_seen) THEN RAISE EXCEPTION 'A bill is in the split twice'; END IF;
    v_seen := v_seen || v_order;
    SELECT public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by), o.order_no::text INTO v_party, v_no FROM public.orders o WHERE o.id = v_order;
    IF NOT FOUND THEN RAISE EXCEPTION 'Bill not found'; END IF;
    IF public.lwb_party_key(public.lwb_party_parent(v_party)) <> public.lwb_party_key(p_parent) THEN
      RAISE EXCEPTION 'PO % (%) is not under %', v_no, v_party, p_parent;
    END IF;
    v_oc := public.lwb_order_company(v_order);
    IF p_company IS NOT NULL AND v_oc IS NOT NULL AND v_oc <> p_company THEN
      RAISE EXCEPTION 'PO % is of another brand. % money can not go to it.', v_no, coalesce(v_bname,'This');
    END IF;
    PERFORM 1 FROM public.lwb_tally_invoices t WHERE t.order_id = v_order FOR UPDATE;
    v_due := public.lwb_order_tally_due(v_order);
    IF v_due IS NULL THEN RAISE EXCEPTION 'PO % has no Tally bill amount yet', v_no; END IF;
    IF v_amt > v_due + 1 THEN
      RAISE EXCEPTION 'Rs % on PO % is more than its due Rs %', v_amt, v_no, greatest(v_due,0);
    END IF;
    v_total := v_total + v_amt;
    IF v_total > v_free + 0.5 THEN
      RAISE EXCEPTION 'Split Rs % is more than the % money of % not split yet (Rs %)', v_total, coalesce(v_bname,'no-brand'), p_parent, v_free;
    END IF;
    v_left := v_amt;
    FOR r IN SELECT f.receipt_id, f.free FROM public.lwb_party_receipt_free_b(p_parent, p_company) f WHERE f.free > 0.004 LOOP
      EXIT WHEN v_left < 0.005;
      v_take := least(r.free, v_left);
      INSERT INTO public.lwb_party_allocs (receipt_id, order_id, amount, created_by)
      VALUES (r.receipt_id, v_order, round(v_take,2), auth.uid());
      v_left := v_left - v_take;
    END LOOP;
    IF v_left > 0.5 THEN RAISE EXCEPTION 'Not enough advance for PO %', v_no; END IF;
  END LOOP;
  RETURN round(v_total, 2);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.lwb_party_refund_take(p_refund uuid, p_parent text, p_company uuid, p_amount numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_left numeric := round(coalesce(p_amount,0),2); v_take numeric; r record;
BEGIN
  FOR r IN SELECT f.receipt_id, f.free FROM public.lwb_party_receipt_free_b(p_parent, p_company) f WHERE f.free > 0.004 LOOP
    EXIT WHEN v_left < 0.005;
    v_take := round(least(r.free, v_left), 2);
    INSERT INTO public.lwb_party_allocs (receipt_id, order_id, refund_id, amount, created_by)
    VALUES (r.receipt_id, NULL, p_refund, v_take, coalesce(auth.uid(), (SELECT x.created_by FROM public.lwb_party_refunds x WHERE x.id = p_refund)));
    v_left := round(v_left - v_take, 2);
  END LOOP;
  RETURN round(coalesce(p_amount,0) - v_left, 2);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.lwb_party_trim_over(p_order_id uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_over numeric; v_take numeric; v_trim numeric := 0; v_new uuid; a record;
BEGIN
  v_over := -public.lwb_order_tally_due(p_order_id);
  IF v_over IS NULL OR v_over < 0.5 THEN RETURN 0; END IF;
  FOR a IN SELECT * FROM public.lwb_party_allocs x
           WHERE x.order_id = p_order_id AND x.cancelled_at IS NULL
           ORDER BY x.created_at DESC, x.id DESC FOR UPDATE LOOP
    EXIT WHEN v_over < 0.005;
    v_take := least(a.amount, round(v_over, 2));
    UPDATE public.lwb_party_allocs SET cancelled_at = now(), cancelled_by = a.created_by WHERE id = a.id;
    v_new := NULL;
    IF a.amount - v_take >= 0.01 THEN
      INSERT INTO public.lwb_party_allocs (receipt_id, order_id, amount, created_by)
      VALUES (a.receipt_id, a.order_id, round(a.amount - v_take, 2), a.created_by) RETURNING id INTO v_new;
    END IF;
    INSERT INTO public.lwb_party_trim_log (order_id, receipt_id, old_alloc_id, old_amount, new_alloc_id, new_amount)
    VALUES (a.order_id, a.receipt_id, a.id, a.amount, v_new, CASE WHEN v_new IS NOT NULL THEN round(a.amount - v_take, 2) END);
    v_over := v_over - v_take; v_trim := v_trim + v_take;
  END LOOP;
  RETURN round(v_trim, 2);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.lwb_viha_apply(p_parent text, p_company uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r record; b record; v_left numeric; v_take numeric; v_sum numeric := 0;
  v_first text := coalesce(current_setting('lwb.viha_first', true), '');   -- POs picked in the payment popup
BEGIN
  IF p_company IS NULL THEN RETURN 0; END IF;
  FOR r IN SELECT f.receipt_id, f.free, (SELECT max(p.for_party) FROM public.lwb_tally_payments p WHERE p.receipt_id = f.receipt_id AND p.cancelled_at IS NULL) AS fp,
                  (SELECT (array_agg(p.created_by))[1] FROM public.lwb_tally_payments p WHERE p.receipt_id = f.receipt_id) AS by_id
           FROM public.lwb_party_receipt_free_b(p_parent, p_company) f WHERE f.free > 0.004 LOOP
    v_left := r.free;
    FOR b IN SELECT t.order_id FROM public.lwb_tally_invoices t JOIN public.orders o ON o.id = t.order_id
             WHERE t.amount IS NOT NULL AND public.lwb_order_company(t.order_id) = p_company
               AND (o.billed_by = 'VIHA' OR public.lwb_viha_is(o.customer_name))
               AND (r.fp IS NULL OR (o.billed_by = 'VIHA' AND public.lwb_party_key(o.customer_name) = public.lwb_party_key(r.fp)))
             ORDER BY position(t.order_id::text IN v_first) = 0, t.invoice_date, t.entered_at, o.order_no LOOP
      EXIT WHEN v_left < 0.01;
      v_take := least(v_left, greatest(coalesce(public.lwb_order_tally_due(b.order_id), 0), 0));
      IF v_take >= 0.01 THEN
        INSERT INTO public.lwb_party_allocs (receipt_id, order_id, amount, created_by) VALUES (r.receipt_id, b.order_id, round(v_take, 2), coalesce(auth.uid(), r.by_id));
        v_left := v_left - v_take; v_sum := v_sum + v_take;
      END IF;
      IF r.fp IS NOT NULL AND v_left >= 0.01 THEN
        v_take := least(v_left, public.lwb_viha_margin_due(b.order_id));
        IF v_take >= 0.01 THEN
          INSERT INTO public.lwb_viha_margin (kind, receipt_id, order_id, company_id, amount) VALUES ('CLAIM', r.receipt_id, b.order_id, p_company, round(v_take, 2));
          v_left := v_left - v_take;
        END IF;
      END IF;
    END LOOP;
  END LOOP;
  RETURN round(v_sum, 2);
END $function$
;
CREATE OR REPLACE FUNCTION public.lwb_party_refit(p_order_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_parent text; v_co uuid;
BEGIN
  SELECT public.lwb_party_parent(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)) INTO v_parent FROM public.orders o WHERE o.id = p_order_id;
  IF v_parent IS NULL OR v_parent = '' THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_party|' || public.lwb_party_key(v_parent)));
  PERFORM public.lwb_party_trim_over(p_order_id);
  v_co := public.lwb_order_company(p_order_id);
  IF v_co IS NOT NULL AND auth.uid() IS NOT NULL THEN PERFORM public.lwb_party_apply_b(v_parent, v_co, NULL); END IF;
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_party_auto_adjust() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
  IF NEW.amount IS NULL THEN RETURN NULL; END IF;
  BEGIN PERFORM public.lwb_party_refit(NEW.order_id); EXCEPTION WHEN others THEN NULL; END;
  RETURN NULL;
END;
$function$;
CREATE TRIGGER trg_lwb_party_auto_adjust AFTER INSERT OR UPDATE OF amount ON public.lwb_tally_invoices FOR EACH ROW EXECUTE FUNCTION public.lwb_party_auto_adjust();

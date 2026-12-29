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
--
-- Day report (Mohit, 28 Dec 2026): every PO that went out needs an answer the same night, so the count comes to 0.
--   lwb_out_reports            the answers: CREDIT (goods delivered, money later) or why the vehicle / PO is not back
--   lwb_out_day(day)           every PO that went out up to that day: todo = an answer is still needed
--   lwb_out_answer()           save an answer (Admin / Cashier)
--   lwb_out_back()             "Vehicle back": its POs are Delivered, the money is asked next (Admin / Cashier)
-- Any money the party gave for the PO = no answer needed: the rest is Outstanding and the sales side is told at night
-- (lwb_out_sales_night_setup.sql). Money left over from a receipt older than the PO does not count, unless it pays the bill
-- (up to Rs 500 and 2% short).
-- Self Pickup = chosen on the PO, or as the transporter when the vehicle was given (LXY-01622, 28 Dec 2026).
-- CREDIT closes the question for good (the party's Outstanding goes on as before). A PO that is not
-- back is asked again the next day. Self Pickup, Cash Sale, Direct dispatch and a PO without a vehicle are "collect only":
-- money or CREDIT, never Delivered here. The day changes at 4 AM.

CREATE TABLE IF NOT EXISTS public.lwb_out_reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  day date NOT NULL,
  answer text NOT NULL CHECK (answer IN ('CREDIT','MARKET','BREAKDOWN','SHOP_CLOSED','COMING_BACK')),
  note text CHECK (length(note) <= 200),
  by_user uuid NOT NULL,
  by_name text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_out_reports_order_idx ON public.lwb_out_reports(order_id, id DESC);
ALTER TABLE public.lwb_out_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_out_reports FROM PUBLIC, anon, authenticated;

-- first day of the report: older POs that are already delivered are not asked
CREATE TABLE IF NOT EXISTS public.lwb_out_rule (id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1), from_day date NOT NULL);
INSERT INTO public.lwb_out_rule(id, from_day) VALUES (1, (now() AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date) ON CONFLICT (id) DO NOTHING;
-- Goods delivered before the two-button list went live are not asked: Delivered, the money stays in Outstanding (Mohit,
-- 28 Dec 2026: "I started today, the old ones are delivered, show them delivered"). Set once, on the first run.
-- Delivered by the driver alone is still asked: the PO stays in To update until the Cashier has the bill (Mohit, same day).
ALTER TABLE public.lwb_out_rule ADD COLUMN IF NOT EXISTS closed_until timestamptz;
UPDATE public.lwb_out_rule SET closed_until = now() WHERE id = 1 AND closed_until IS NULL;
ALTER TABLE public.lwb_out_rule ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_out_rule FROM PUBLIC, anon, authenticated;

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
      AND upper(btrim(coalesce(to_jsonb(a) ->> 'transporter_name',''))) NOT LIKE 'SELF%'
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
-- p_credit: money left = on credit, no more questions. false = the money is still asked (Collect / Credit).
DROP FUNCTION IF EXISTS public.lwb_vret_deliver_core(uuid[], text, text, text, boolean);
CREATE OR REPLACE FUNCTION public.lwb_vret_deliver_core(p_ids uuid[], p_note text, p_role text, p_src text, p_skip boolean, p_credit boolean DEFAULT true)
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
    -- orders.status is not touched: the live status list has no 'delivered', and lwb_orders_step_role_guard stops
    -- everybody but Admin and the driver from setting it (28 Dec 2026, the Cashier could not save). The mark is Delivered.
    INSERT INTO public.lwb_admin_order_marks(order_id, kind, mark_date, old_status, note, marked_by, marked_by_name, marked_by_role)
    VALUES (v_id, 'DELIVERED', v_today, v_st, left(v_txt, 300), auth.uid(), v_me, upper(p_role));
    -- whoever marks it here has seen what was paid: the rest is on credit
    IF p_credit AND (v_bill IS NULL OR v_bill - v_paid > 0.5) THEN
      INSERT INTO public.lwb_out_reports(order_id, day, answer, by_user, by_name)
      VALUES (v_id, (now() AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date, 'CREDIT', auth.uid(), v_me);
    END IF;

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
REVOKE ALL ON FUNCTION public.lwb_vret_deliver_core(uuid[], text, text, text, boolean, boolean) FROM PUBLIC, anon, authenticated;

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

CREATE OR REPLACE FUNCTION public.lwb_out_back(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_vret_staff();
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Only Admin or the Cashier can give this update'; END IF;
  RETURN public.lwb_vret_deliver_core(p_ids, NULL, v_role, 'Vehicle back', true, false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_out_back(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_out_back(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_out_day(p_day date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_vret_staff();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date;
  v_day date := coalesce(p_day, v_today);
  v_from date; v_old timestamptz; v_rows jsonb;
BEGIN
  IF v_role IS NULL THEN
    IF NOT (public.lwb_tally_staff() OR public.lwb_acc_cashier()) THEN RAISE EXCEPTION 'Only Admin, Accounts or the Cashier can see this list'; END IF;
    v_role := 'accounts';
  END IF;
  SELECT from_day, coalesce(closed_until, '-infinity') INTO v_from, v_old FROM public.lwb_out_rule WHERE id = 1;
  WITH o AS (
    SELECT o.id, coalesce((to_jsonb(o) ->> 'created_at')::timestamptz, o.order_date) AS made_at, o.order_no, o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by,
      upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) AS tr,
      a.order_id IS NOT NULL AS has_veh, upper(btrim(coalesce(to_jsonb(a) ->> 'transporter_name',''))) LIKE 'SELF%' AS self_tp, a.vehicle_no, a.driver_name, a.driver_mobile, a.loading_completed_at,
      x.out_at AS gate_at, t.invoice_no, t.amount, t.entered_at AS bill_at,
      m.marked_at, m.marked_by_name, d.delivery_status, d.created_at AS rep_at
    FROM public.orders o
    LEFT JOIN LATERAL (SELECT * FROM public.dispatch_assignments da WHERE da.order_id = o.id
                       ORDER BY da.updated_at DESC NULLS LAST LIMIT 1) a ON true
    LEFT JOIN public.lwb_po_out_delivery x ON x.order_id = o.id
    LEFT JOIN public.lwb_tally_invoices t ON t.order_id = o.id
    LEFT JOIN public.lwb_admin_order_marks m ON m.order_id = o.id AND m.kind = 'DELIVERED'
    LEFT JOIN LATERAL (SELECT * FROM public.lwb_delivery_reports z WHERE z.order_id = o.id ORDER BY z.created_at DESC LIMIT 1) d ON true
    WHERE lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched','delivered','closed','completed')
      AND o.order_date >= now() - interval '60 days'),
  k AS (
    SELECT o.*,
      CASE WHEN o.tr LIKE 'DIRECT%' THEN 'DIRECT' WHEN public.lwb_is_cash_sale_party(o.customer_name::text) THEN 'CASH'
           WHEN o.tr LIKE 'SELF%' OR o.self_tp THEN 'SELF' WHEN NOT o.has_veh THEN 'NOVEH' ELSE 'VEH' END AS kind,
      (SELECT min(s.started_at) FROM public.lwb_dtrip s WHERE o.id = ANY (s.stops) AND s.status IN ('STARTED','RETURNING','CLOSED')) AS trip_at
    FROM o),
  w AS (
    SELECT k.*, (k.marked_at IS NOT NULL OR k.rep_at IS NOT NULL) AS closed,
      -- no gate / trip record (marked by hand): the loading day counts, not the day of the mark
      CASE WHEN k.kind = 'DIRECT' THEN coalesce(k.gate_at, k.bill_at)
           -- the gate can press Out days later (28 Dec 2026: 48 old POs in one go): a PO delivered before that went out before that
           WHEN k.gate_at IS NOT NULL OR k.trip_at IS NOT NULL THEN
             CASE WHEN least(k.marked_at, k.rep_at) < k.gate_at THEN least(k.gate_at, k.trip_at, coalesce(k.loading_completed_at, k.marked_at, k.rep_at), k.marked_at, k.rep_at)
                  ELSE coalesce(k.gate_at, k.trip_at) END
           WHEN k.marked_at IS NOT NULL OR k.rep_at IS NOT NULL THEN coalesce(k.loading_completed_at, k.rep_at, k.marked_at) END AS out_at
    FROM k),
  r AS (
    SELECT w.*, (w.out_at AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date AS out_day,
      u.answer, u.day AS ans_day, u.note, u.by_name, u.at AS ans_at,
      EXISTS (SELECT 1 FROM public.lwb_out_reports c WHERE c.order_id = w.id AND c.answer = 'CREDIT') AS credit
    FROM w LEFT JOIN LATERAL (SELECT * FROM public.lwb_out_reports q WHERE q.order_id = w.id ORDER BY q.id DESC LIMIT 1) u ON true
    WHERE w.out_at IS NOT NULL),
  p AS (
    SELECT r.*, (r.kind = 'VEH' AND NOT r.closed) AS open, public.lwb_order_office_paid(r.id) AS paid
    FROM r
    WHERE r.out_day <= v_day
      AND ((r.kind = 'VEH' AND NOT r.closed) OR r.out_day >= greatest(v_from, v_day - 30))
      -- finished on an earlier day: not shown again
      AND NOT (r.credit AND r.out_day < v_day AND coalesce(r.ans_day, v_day) < v_day)),
  f AS (
    SELECT p.*,
      CASE WHEN p.open THEN NOT (p.answer IS NOT NULL AND p.answer <> 'CREDIT' AND p.ans_day >= v_day)
           WHEN upper(coalesce(p.delivery_status,'')) = 'NOT_DELIVERED' AND p.marked_at IS NULL THEN false
           -- old: Delivered, rest in Outstanding. Not when only the driver pressed Delivered: his money still comes to the Cashier
           WHEN CASE WHEN p.kind = 'VEH' THEN p.marked_at ELSE coalesce(least(p.marked_at, p.rep_at), p.out_at) END < v_old THEN false
           ELSE NOT (p.credit OR (p.paid > 0 AND public.lwb_out_new_money(p.id, p.made_at)) OR (p.amount IS NOT NULL AND p.amount - p.paid <= CASE WHEN p.paid > 0 THEN greatest(0.5, least(500, p.amount * 0.02)) ELSE 0.5 END)) END AS todo
    FROM p)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'order_id', f.id, 'order_no', f.order_no, 'party', btrim(f.customer_name::text),
      'pay_party', btrim(public.lwb_order_party(f.customer_name::text, f.cash_buyer_name, f.cash_buyer_mobile, f.billed_by)),
      'company_id', public.lwb_order_company(f.id), 'kind', f.kind, 'open', f.open, 'todo', f.todo,
      'vehicle_no', coalesce(nullif(btrim(f.vehicle_no),''),'-'), 'driver_name', f.driver_name, 'driver_mobile', f.driver_mobile,
      'out_at', f.out_at, 'out_day', f.out_day, 'bill_no', f.invoice_no, 'bill_amount', f.amount, 'paid', f.paid,
      'returned', EXISTS (SELECT 1 FROM public.lwb_gate_returns g WHERE g.order_id = f.id AND upper(coalesce(g.status,'')) <> 'CANCELLED'),
      'not_delivered', NOT f.open AND f.marked_at IS NULL AND upper(coalesce(f.delivery_status,'')) = 'NOT_DELIVERED',
      'answer', CASE WHEN f.open AND f.todo THEN NULL WHEN f.open THEN f.answer WHEN f.credit THEN 'CREDIT' END,
      'last', CASE WHEN f.open AND f.todo THEN f.answer END,
      'note', f.note, 'by', f.by_name, 'at', f.ans_at) ORDER BY f.out_at, f.order_no), '[]'::jsonb)
    INTO v_rows
  FROM f
  WHERE f.todo OR f.out_day = v_day OR f.ans_day = v_day OR (f.marked_at AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date = v_day;
  RETURN jsonb_build_object('day', v_day, 'role', v_role, 'rows', v_rows);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_out_day(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_out_day(date) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_out_answer(p_ids uuid[], p_answer text, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date;
  v_ans text := upper(btrim(coalesce(p_answer,''))); v_note text := nullif(btrim(coalesce(p_note,'')),'');
  v_me text; v_r jsonb; v_n integer := 0; v_ids uuid[];
BEGIN
  IF public.lwb_vret_staff() IS NULL THEN RAISE EXCEPTION 'Only Admin or the Cashier can give this update'; END IF;
  IF v_ans NOT IN ('CREDIT','MARKET','BREAKDOWN','SHOP_CLOSED','COMING_BACK') THEN RAISE EXCEPTION 'Choose what happened'; END IF;
  IF length(coalesce(v_note,'')) > 200 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  SELECT array_agg(DISTINCT i) INTO v_ids FROM unnest(p_ids) i;
  IF coalesce(cardinality(v_ids),0) = 0 THEN RAISE EXCEPTION 'Choose at least one PO'; END IF;
  SELECT full_name INTO v_me FROM public.user_profiles WHERE id = auth.uid();
  FOR v_r IN SELECT e FROM jsonb_array_elements(public.lwb_out_day(NULL) -> 'rows') e WHERE (e ->> 'order_id')::uuid = ANY (v_ids) LOOP
    IF v_ans = 'CREDIT' AND (v_r ->> 'open')::boolean THEN
      RAISE EXCEPTION 'PO % is not delivered yet. Open it and press Mark Delivered.', v_r ->> 'order_no';
    ELSIF v_ans <> 'CREDIT' AND NOT (v_r ->> 'open')::boolean THEN
      RAISE EXCEPTION 'PO % is not on the way any more. Refresh the list.', v_r ->> 'order_no';
    END IF;
    INSERT INTO public.lwb_out_reports(order_id, day, answer, note, by_user, by_name)
    VALUES ((v_r ->> 'order_id')::uuid, v_today, v_ans, v_note, auth.uid(), v_me);
    v_n := v_n + 1;
  END LOOP;
  IF v_n <> cardinality(v_ids) THEN RAISE EXCEPTION 'The list has changed. Refresh and try again.'; END IF;
  RETURN jsonb_build_object('saved', v_n);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_out_answer(uuid[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_out_answer(uuid[], text, text) TO authenticated;

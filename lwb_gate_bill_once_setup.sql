-- LUXURY WRIST BRAND ERP — GATE PASS: THE BILL IS ENTERED ONCE (Mohit, 24 Dec 2026)
--
-- Mohit: the Cashier enters the bill number and amount, and then the gate person is asked to type them again.
-- "If the Cashier has entered it, the gate need not enter it; only when it is not entered." (decision card, 24 Dec:
-- "only for Cash Sale the gate enters it").
--
--   1. Bill already in the ERP (Accounts / Cashier made it): the gate types nothing, Out for delivery at once.
--      (The paper bill is no longer matched with Accounts at the gate: lwb_gate_bill_check / _tell stay for old pages.)
--   2. No bill yet, CASH SALE party: the gate types bill number + amount from the paper bill. It is saved as the Tally
--      bill (made_by_role 'gate', "to verify" like a Cashier bill: bell to Accounts / Admin) and the vehicle goes out.
--   3. No bill yet, any other party: the vehicle waits for the bill, as before.
--
--   lwb_gate_bill_need(ids)   gate holder / Admin: {"<order id>": "made" | "cash"}; missing id = bill pending
--   lwb_gate_cash_bill(order, lines)   internal: saves the gate's bill of a CASH SALE PO
--   lwb_gate_out_bills(...)   same call as before; p_bills is read only for CASH SALE POs without a bill
-- Needs: lwb_gate_bill_check_setup.sql, lwb_cashier_bill_verify_setup.sql, lwb_cash_sale_party_setup.sql.
-- Nothing is dropped or deleted. Safe to run again.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_gate_bill_need(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  PERFORM public.lwb_gate_bill_guard();
  RETURN coalesce((SELECT jsonb_object_agg(o.id::text, CASE WHEN t.order_id IS NOT NULL THEN 'made' ELSE 'cash' END)
                   FROM public.orders o LEFT JOIN public.lwb_tally_invoices t ON t.order_id = o.id
                   WHERE o.id = ANY(p_ids) AND (t.order_id IS NOT NULL OR public.lwb_is_cash_sale_party(o.customer_name))), '{}'::jsonb);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_cash_bill(p_order uuid, p_lines jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_no text; v_party text; v_line jsonb; v_bill text; v_txt text; v_amt numeric;
  v_nos text[] := '{}'; v_seen text[] := '{}'; v_lines jsonb := '[]'; v_total numeric := 0;
BEGIN
  SELECT coalesce(order_no, id::text), btrim(customer_name) INTO v_no, v_party FROM public.orders WHERE id = p_order;
  IF coalesce(jsonb_typeof(p_lines), '') <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Enter the bill number and amount of % from the paper bill.', v_no;
  END IF;
  IF jsonb_array_length(p_lines) > 20 THEN RAISE EXCEPTION 'At most 20 bills for one PO.'; END IF;
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_bill := btrim(coalesce(v_line->>'no', ''));
    v_txt := regexp_replace(coalesce(v_line->>'amount', ''), '[,\s₹]', '', 'g');
    IF v_bill = '' THEN RAISE EXCEPTION 'Enter the bill number of %.', v_no; END IF;
    IF length(v_bill) > 100 THEN RAISE EXCEPTION 'Bill number is too long.'; END IF;
    IF v_txt !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' OR v_txt::numeric <= 0 THEN RAISE EXCEPTION 'Enter the amount of bill % (%).', v_bill, v_no; END IF;
    v_amt := round(v_txt::numeric, 2);
    IF public.lwb_tally_no_key(v_bill) = ANY(v_seen) THEN RAISE EXCEPTION 'Bill number % is entered twice.', v_bill; END IF;
    v_seen := v_seen || public.lwb_tally_no_key(v_bill);
    v_nos := v_nos || v_bill; v_total := v_total + v_amt;
    v_lines := v_lines || jsonb_build_object('firm', v_party, 'no', v_bill, 'amount', v_amt);
  END LOOP;
  IF length(array_to_string(v_nos, ', ')) > 200 THEN RAISE EXCEPTION 'Bill numbers are too long.'; END IF;
  -- the same bill number on another PO is refused by the trigger lwb_tally_invoice_no_guard
  INSERT INTO public.lwb_tally_invoices(order_id, invoice_no, invoice_date, note, entered_by, amount, bills, made_by_role, verify_needed)
  VALUES (p_order, array_to_string(v_nos, ', '), (now() AT TIME ZONE 'Asia/Kolkata')::date, 'Entered at the gate (Cash Sale)',
          auth.uid(), v_total, v_lines, 'gate', true);
  UPDATE public.erp_notifications SET is_read = true
  WHERE order_id = p_order AND notification_type = 'TALLY_BILL_PENDING' AND is_read = false;
  INSERT INTO public.erp_notifications(user_id, title, message, notification_type, order_id)
  SELECT p.id, left('Bill to verify: ' || v_no, 200),
    left(coalesce(v_party, '') || ': the gate entered the Tally bill ' || array_to_string(v_nos, ', ') || ' (₹' || v_total::text ||
         ') from the paper bill and the party took the goods. Check it in Accounts > Bills made and tap Verify.', 600),
    'TALLY_BILL_VERIFY', p_order
  FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) IN ('accounts', 'admin') AND p.id IS DISTINCT FROM auth.uid();
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_out_bills(p_ids uuid[], p_vehicle text, p_checks jsonb, p_note text, p_bills jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id uuid; v_no text; v_party text; v_n integer; v_cash uuid[] := '{}';
BEGIN
  PERFORM public.lwb_gate_bill_guard();
  IF coalesce(cardinality(p_ids), 0) = 0 THEN RAISE EXCEPTION 'Pick a PO.'; END IF;
  IF cardinality(p_ids) > 60 THEN RAISE EXCEPTION 'Max 60 POs on one vehicle.'; END IF;
  FOREACH v_id IN ARRAY p_ids LOOP
    SELECT coalesce(order_no, id::text), customer_name INTO v_no, v_party FROM public.orders WHERE id = v_id;
    IF public.lwb_gate_bill_lines(v_id) IS NOT NULL THEN CONTINUE; END IF;  -- made by Accounts / Cashier: nothing to type
    IF NOT public.lwb_is_cash_sale_party(v_party) THEN
      RAISE EXCEPTION 'Tally bill not made yet: %. The vehicle cannot go out without the bill.', v_no;
    END IF;
    PERFORM public.lwb_gate_cash_bill(v_id, p_bills->v_id::text);
    v_cash := v_cash || v_id;
  END LOOP;
  -- lwb_gate_out still asks for its two old ticks, so they are passed here; "entry" in the register row says nobody ticked.
  v_n := public.lwb_gate_out(p_ids, p_vehicle, '{"bill": true, "count": true, "entry": "BILL_ONLY"}'::jsonb, p_note);
  INSERT INTO public.lwb_gate_bill_entries(order_id, kind, vehicle_no, lines, by_user, by_name)
  SELECT DISTINCT i, 'OUT', left(p_vehicle, 20), CASE WHEN i = ANY(v_cash) THEN p_bills->i::text ELSE '[]'::jsonb END, auth.uid(), public.lwb_gate_name(auth.uid())
  FROM unnest(p_ids) i;
  RETURN v_n;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_gate_cash_bill(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_gate_bill_need(uuid[]), public.lwb_gate_out_bills(uuid[], text, jsonb, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_bill_need(uuid[]), public.lwb_gate_out_bills(uuid[], text, jsonb, text, jsonb) TO authenticated;

COMMIT;

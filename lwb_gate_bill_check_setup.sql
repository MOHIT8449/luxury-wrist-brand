-- LUXURY WRIST BRAND ERP — GATE PASS: BILL NO. + AMOUNT TYPED AT THE GATE, MATCHED WITH ACCOUNTS (Mohit, 23 Dec 2026)
--
-- Mohit: the Gate Pass holder takes every bill of the vehicle and enters bill number and amount; only then the vehicle
-- goes Out for delivery. He chose: the entry must match the bill Accounts entered (lwb_tally_invoices).
--   lwb_gate_bill_info(ids)              how many bills each PO has (not the numbers or amounts)
--   lwb_gate_bill_check(order, lines)    lines [{no, amount}] -> {ok, lines:[{no, amount}]} true / false; never the right value
--   lwb_gate_bill_tell(order, lines, vehicle)  bill does not match -> bell GATE_BILL to Accounts + Admin
--   lwb_gate_out_bills(ids, vehicle, checks (not used), note, bills)  bills {"<order id>": [{no, amount}]}: all must match, then lwb_gate_out
--   lwb_gate_bill_entries                what was typed at the gate, per PO (OUT / TOLD)
-- Match: same number (spaces, capitals, leading zeros ignored; the last digits of LWB/26-27/3701 are enough), amount up to ₹1
-- more or less (24 Dec 2026: exactly ₹1 is allowed too; Tally's round off can make the paper bill ₹1 different from the PO value).
-- lwb_gate_out can no longer be called by a login directly, so the bill entry cannot be skipped. Admin's Out for delivery
-- in the PO list (backup) is unchanged. No bill, payment, ledger, stock or Tally data is changed.
-- Needs: lwb_gate_pass_setup.sql, lwb_tally_subfirm_bills_setup.sql, lwb_tally_invoice_no_rules_setup.sql. Safe to run again.
-- If lwb_gate_pass_setup.sql is ever run again, run this file after it (it grants lwb_gate_out back).

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_gate_bill_entries (
  id         bigserial PRIMARY KEY,
  order_id   uuid NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('OUT','TOLD')),
  vehicle_no text,
  lines      jsonb NOT NULL,
  by_user    uuid NOT NULL,
  by_name    text,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_gate_bill_entries_order ON public.lwb_gate_bill_entries (order_id, at DESC);
ALTER TABLE public.lwb_gate_bill_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gate_bill_entries FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_gate_bill_entries_id_seq FROM PUBLIC, anon, authenticated;

-- same people as lwb_gate_out: today's holder or Admin
CREATE OR REPLACE FUNCTION public.lwb_gate_bill_guard()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT (public.lwb_gate_is_holder(auth.uid()) OR public.lwb_gate_role(auth.uid()) IS NOT DISTINCT FROM 'admin') THEN
    RAISE EXCEPTION 'Only today''s gate duty holder (or Admin) can enter the bills.';
  END IF;
END;
$fn$;

-- bills of a PO as Accounts entered them: [{no, amount}]
CREATE OR REPLACE FUNCTION public.lwb_gate_bill_lines(p_order uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN jsonb_typeof(t.bills) = 'array' AND jsonb_array_length(t.bills) > 0
              THEN (SELECT jsonb_agg(jsonb_build_object('no', b->>'no', 'amount', b->>'amount')) FROM jsonb_array_elements(t.bills) b)
              ELSE jsonb_build_array(jsonb_build_object('no', t.invoice_no, 'amount', t.amount)) END
  FROM public.lwb_tally_invoices t WHERE t.order_id = p_order
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_bill_same_no(p_typed text, p_bill text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT coalesce(btrim(p_typed), '') <> '' AND (public.lwb_tally_no_key(p_typed) = public.lwb_tally_no_key(p_bill)
    OR (btrim(p_typed) ~ '^[0-9]+$'
        AND public.lwb_tally_no_key(p_typed) = public.lwb_tally_no_key(substring(btrim(coalesce(p_bill,'')) from '([0-9]+)$'))))
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_bill_match(p_order uuid, p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_bills jsonb := public.lwb_gate_bill_lines(p_order);
  v_used int[] := '{}'; v_out jsonb := '[]'; v_ok boolean := true;
  l jsonb; i int; v_hit int; v_amt boolean; v_txt text;
BEGIN
  IF v_bills IS NULL THEN RAISE EXCEPTION 'Accounts has not entered the bill of this PO yet.'; END IF;
  IF coalesce(jsonb_typeof(p_lines), '') <> 'array' OR jsonb_array_length(p_lines) > 20 THEN RAISE EXCEPTION 'Enter bill number and amount.'; END IF;
  FOR l IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_hit := NULL; v_amt := false;
    v_txt := regexp_replace(coalesce(l->>'amount',''), '[,\s₹]', '', 'g');
    FOR i IN 0 .. jsonb_array_length(v_bills) - 1 LOOP
      IF NOT i = ANY(v_used) AND public.lwb_gate_bill_same_no(l->>'no', v_bills->i->>'no') THEN v_hit := i; EXIT; END IF;
    END LOOP;
    IF v_hit IS NOT NULL THEN
      v_used := v_used || v_hit;
      -- a bill Accounts saved without an amount (old way) is matched by its number, but an amount must still be typed
      IF v_txt ~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' AND v_txt::numeric > 0 THEN
        v_amt := v_bills->v_hit->>'amount' IS NULL OR abs(v_txt::numeric - (v_bills->v_hit->>'amount')::numeric) <= 1;
      END IF;
    END IF;
    v_ok := v_ok AND v_hit IS NOT NULL AND v_amt;
    v_out := v_out || jsonb_build_object('no', v_hit IS NOT NULL, 'amount', v_amt);
  END LOOP;
  RETURN jsonb_build_object('ok', v_ok AND coalesce(cardinality(v_used), 0) = jsonb_array_length(v_bills), 'lines', v_out);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_bill_info(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  PERFORM public.lwb_gate_bill_guard();
  RETURN coalesce((SELECT jsonb_object_agg(t.order_id::text, jsonb_array_length(public.lwb_gate_bill_lines(t.order_id)))
                   FROM public.lwb_tally_invoices t WHERE t.order_id = ANY(p_ids)), '{}'::jsonb);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_bill_check(p_order uuid, p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  PERFORM public.lwb_gate_bill_guard();
  RETURN public.lwb_gate_bill_match(p_order, p_lines);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_bill_tell(p_order uuid, p_lines jsonb, p_vehicle text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_no text; v_party text; v_typed text; v_lines jsonb; v_users uuid[];
BEGIN
  PERFORM public.lwb_gate_bill_guard();
  IF (public.lwb_gate_bill_match(p_order, p_lines)->>'ok')::boolean THEN RAISE EXCEPTION 'This bill matches. Nothing to tell.'; END IF;
  SELECT jsonb_agg(jsonb_build_object('no', left(btrim(coalesce(x->>'no','')),100), 'amount', left(btrim(coalesce(x->>'amount','')),20))),
         string_agg(left(btrim(coalesce(x->>'no','')),100) || ' ₹' || left(btrim(coalesce(x->>'amount','')),20), ', ')
  INTO v_lines, v_typed FROM jsonb_array_elements(p_lines) x;
  -- the same entry told once is enough for the day
  IF v_lines IS NULL OR EXISTS (SELECT 1 FROM public.lwb_gate_bill_entries e WHERE e.order_id = p_order AND e.kind = 'TOLD' AND e.lines = v_lines
             AND e.at >= public.lwb_gate_today()::timestamp AT TIME ZONE 'Asia/Kolkata') THEN RETURN false; END IF;
  SELECT order_no, customer_name INTO v_no, v_party FROM public.orders WHERE id = p_order;
  INSERT INTO public.lwb_gate_bill_entries(order_id, kind, vehicle_no, lines, by_user, by_name)
  VALUES (p_order, 'TOLD', left(p_vehicle,20), v_lines, auth.uid(), public.lwb_gate_name(auth.uid()));
  SELECT array_agg(p.id) INTO v_users FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) IN ('accounts','admin');
  PERFORM public.lwb_gate_bell(v_users, 'GATE_BILL', 'Bill does not match at the gate: ' || coalesce(v_no,'PO') || ' ' || coalesce(v_party,''),
    'Paper bill: ' || v_typed || '. Vehicle ' || coalesce(nullif(p_vehicle,''),'-') || ' is waiting. Check the bill number and amount in the ERP. By '
      || coalesce(public.lwb_gate_name(auth.uid()),'') || '.', 'GATE_BILL', p_order::text);
  RETURN true;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_out_bills(p_ids uuid[], p_vehicle text, p_checks jsonb, p_note text, p_bills jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id uuid; v_no text; v_n integer;
BEGIN
  PERFORM public.lwb_gate_bill_guard();
  IF coalesce(cardinality(p_ids), 0) = 0 THEN RAISE EXCEPTION 'Pick a PO.'; END IF;
  IF cardinality(p_ids) > 60 THEN RAISE EXCEPTION 'Max 60 POs on one vehicle.'; END IF;
  FOREACH v_id IN ARRAY p_ids LOOP
    SELECT coalesce(order_no, id::text) INTO v_no FROM public.orders WHERE id = v_id;
    IF public.lwb_gate_bill_lines(v_id) IS NULL THEN
      RAISE EXCEPTION 'Tally bill not made yet: %. The vehicle cannot go out without the bill.', v_no;
    END IF;
    IF NOT (public.lwb_gate_bill_match(v_id, coalesce(p_bills->v_id::text, '[]'::jsonb))->>'ok')::boolean THEN
      RAISE EXCEPTION 'Bill number or amount of % does not match Accounts.', v_no;
    END IF;
  END LOOP;
  -- Mohit, 23 Dec 2026: bill number and amount is the only entry at the gate, no other tick. lwb_gate_out still asks for its two old
  -- ticks, so they are passed here; "entry" in the register row says that nobody ticked the cases.
  v_n := public.lwb_gate_out(p_ids, p_vehicle, '{"bill": true, "count": true, "entry": "BILL_ONLY"}'::jsonb, p_note);
  INSERT INTO public.lwb_gate_bill_entries(order_id, kind, vehicle_no, lines, by_user, by_name)
  SELECT DISTINCT i, 'OUT', left(p_vehicle,20), p_bills->i::text, auth.uid(), public.lwb_gate_name(auth.uid()) FROM unnest(p_ids) i;
  RETURN v_n;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_gate_bill_guard(), public.lwb_gate_bill_lines(uuid), public.lwb_gate_bill_same_no(text,text),
  public.lwb_gate_bill_match(uuid,jsonb), public.lwb_gate_out(uuid[],text,jsonb,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_gate_bill_info(uuid[]), public.lwb_gate_bill_check(uuid,jsonb), public.lwb_gate_bill_tell(uuid,jsonb,text),
  public.lwb_gate_out_bills(uuid[],text,jsonb,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_bill_info(uuid[]), public.lwb_gate_bill_check(uuid,jsonb), public.lwb_gate_bill_tell(uuid,jsonb,text),
  public.lwb_gate_out_bills(uuid[],text,jsonb,text,jsonb) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

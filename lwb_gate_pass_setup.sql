-- LUXURY WRIST BRAND ERP — GATE PASS DUTY FOR GODOWN MANAGERS (Mohit, 30 Nov 2026)
--
-- Mohit: like Accounts / Cashier were split, one of the 4 Godown Managers holds the "Gate Pass" duty of the day.
-- If he does not come, the duty is handed to another one. No cash. The gate-pass holder stands at the gate and:
--   1. Out for delivery: a billed + loaded vehicle leaves the godown -> he presses "Out for delivery"
--      (same lwb_po_out_delivery row Accounts used to make; Accounts / Admin keep their old button as backup).
--   2. Market return: checks the return goods that come back on the vehicle (lwb_receive_return_goods3).
--   3. Purchase vehicle: checks the goods of every purchase vehicle (short / damage / leakage / gasless as before,
--      lwb_purchase_damage_report) and records a MISMATCH (wrong SKU / extra / bill-vehicle mismatch) per item.
--   4. Gate register: every vehicle / material going out or coming in (other than the above) with time.
--
--   lwb_gate_duty                  one row per duty of a day: ACTIVE (holder now), PENDING (handover waiting), DONE, CANCELLED
--   lwb_gate_log                   gate register: OUT / UNDO_OUT / MISMATCH / OTHER_IN / OTHER_OUT / DUTY
--   lwb_gate_holder()              today's holder (IST day); nobody = NULL (yesterday's duty never carries over)
--   lwb_gate_is_holder(user)       true = that login holds today's gate duty
--   lwb_gate_start(note)           a Godown Manager starts the duty when nobody holds it today
--   lwb_gate_assign(user, note)    Admin / Sales Head give today's duty to a Godown Manager (at once)
--   lwb_gate_handover(user, note)  holder hands the duty to another Godown Manager -> he presses "Take duty ✓"
--   lwb_gate_accept(id)            the receiver (or Admin / Sales Head) takes it
--   lwb_gate_cancel(id)            the giver (or Admin / Sales Head) takes a waiting handover back
--   lwb_gate_out(ids, vehicle, checks, note)  holder (or Admin; not Sales Head since 30 Nov 2026): POs loaded + Tally bill -> Out for delivery
--   lwb_gate_undo_out(order, reason)          same people, today's gate-out only (older: Admin), back to Loaded
--   lwb_gate_note(p)               MISMATCH lines of a purchase bill (bell to Admin + Sales Head) or OTHER_IN / OTHER_OUT
--   lwb_gate_board()               everything the Gate Pass page shows (Godown Manager / Sales Head / Admin)
-- Patched in place (text replace, safe to run again):
--   lwb_gm_bell_ok                 GATE_* bells reach Godown Managers; holder also gets PURCHASE_ARRIVED / DELIVERY_RETURN_RECEIVE
--   lwb_receive_return_goods3      the holder may check any return (not only the loading Godown Manager's)
--   lwb_my_verify_queue            the holder sees every return in Pending Work
-- Trigger: a PURCHASE_ARRIVED / DELIVERY_RETURN_RECEIVE bell also goes to today's holder as GATE_PURCHASE / GATE_RETURN.
-- Needs: lwb_po_out_for_delivery_setup.sql. Nothing is dropped or deleted (only own trigger re-created). Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_gate_duty (
  id          bigserial PRIMARY KEY,
  day         date NOT NULL,
  holder      uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('START','ASSIGN','HANDOVER')),
  status      text NOT NULL CHECK (status IN ('PENDING','ACTIVE','DONE','CANCELLED')),
  from_user   uuid,
  note        text CHECK (note IS NULL OR length(note) <= 300),
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  started_at  timestamptz,
  ended_at    timestamptz,
  ended_by    uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_gate_duty_one_active ON public.lwb_gate_duty (day) WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX IF NOT EXISTS lwb_gate_duty_one_pending ON public.lwb_gate_duty (day) WHERE status = 'PENDING';
ALTER TABLE public.lwb_gate_duty ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gate_duty FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_gate_duty_id_seq FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_gate_log (
  id          bigserial PRIMARY KEY,
  day         date NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  kind        text NOT NULL CHECK (kind IN ('OUT','UNDO_OUT','MISMATCH','OTHER_IN','OTHER_OUT','DUTY')),
  vehicle_no  text CHECK (vehicle_no IS NULL OR length(vehicle_no) <= 20),
  order_ids   uuid[],
  inward_id   uuid,
  title       text NOT NULL CHECK (length(title) <= 200),
  detail      jsonb,
  note        text CHECK (note IS NULL OR length(note) <= 300),
  by_user     uuid NOT NULL,
  by_name     text
);
CREATE INDEX IF NOT EXISTS lwb_gate_log_day ON public.lwb_gate_log (day, at DESC);
CREATE INDEX IF NOT EXISTS lwb_gate_log_inward ON public.lwb_gate_log (inward_id) WHERE inward_id IS NOT NULL;
ALTER TABLE public.lwb_gate_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gate_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_gate_log_id_seq FROM PUBLIC, anon, authenticated;

-- ---------- helpers ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_today()
RETURNS date LANGUAGE sql STABLE SET search_path = ''
AS $fn$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_role(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = p_user AND p.active = true $fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_name(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT coalesce(nullif(btrim(p.full_name),''), 'User') FROM public.user_profiles p WHERE p.id = p_user $fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_holder()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT d.holder FROM public.lwb_gate_duty d WHERE d.day = public.lwb_gate_today() AND d.status = 'ACTIVE' LIMIT 1 $fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_is_holder(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT p_user IS NOT NULL AND public.lwb_gate_holder() IS NOT DISTINCT FROM p_user $fn$;

-- Admin / Sales Head always (backup), else only today's holder.
CREATE OR REPLACE FUNCTION public.lwb_gate_can(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT coalesce(public.lwb_gate_role(p_user) IN ('admin','manager'), false) OR public.lwb_gate_is_holder(p_user) $fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_bell(p_users uuid[], p_type text, p_title text, p_msg text,
  p_ref_type text DEFAULT 'GATE', p_ref_id text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  INSERT INTO public.erp_notifications(user_id, title, message, notification_type, ref_type, ref_id)
  SELECT DISTINCT u, left(p_title,150), left(p_msg,600), p_type, p_ref_type, coalesce(p_ref_id, public.lwb_gate_today()::text)
  FROM unnest(p_users) u WHERE u IS NOT NULL AND u IS DISTINCT FROM auth.uid();
EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_heads()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT coalesce(array_agg(p.id), '{}') FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) IN ('admin','manager') $fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_add_log(p_kind text, p_title text, p_vehicle text, p_orders uuid[], p_inward uuid, p_detail jsonb, p_note text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v bigint;
BEGIN
  INSERT INTO public.lwb_gate_log(day, kind, vehicle_no, order_ids, inward_id, title, detail, note, by_user, by_name)
  VALUES (public.lwb_gate_today(), p_kind, nullif(upper(regexp_replace(coalesce(p_vehicle,''),'[^A-Za-z0-9]','','g')),''),
          p_orders, p_inward, left(p_title,200), p_detail, nullif(btrim(coalesce(p_note,'')),''), auth.uid(), public.lwb_gate_name(auth.uid()))
  RETURNING id INTO v;
  RETURN v;
END;
$fn$;

-- ---------- duty ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_start(p_note text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v bigint; v_h uuid;
BEGIN
  IF public.lwb_gate_role(auth.uid()) IS DISTINCT FROM 'warehouse' THEN RAISE EXCEPTION 'Only a Godown Manager can start gate duty.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_gate_duty'));
  v_h := public.lwb_gate_holder();
  IF v_h = auth.uid() THEN RAISE EXCEPTION 'You already have gate duty today.'; END IF;
  IF v_h IS NOT NULL THEN RAISE EXCEPTION '% has gate duty today. Ask him to hand it over, or ask a Sales Head.', public.lwb_gate_name(v_h); END IF;
  UPDATE public.lwb_gate_duty SET status = 'CANCELLED', ended_at = now(), ended_by = auth.uid()
  WHERE day = public.lwb_gate_today() AND status = 'PENDING';
  INSERT INTO public.lwb_gate_duty(day, holder, kind, status, note, created_by, started_at)
  VALUES (public.lwb_gate_today(), auth.uid(), 'START', 'ACTIVE', nullif(btrim(coalesce(p_note,'')),''), auth.uid(), now()) RETURNING id INTO v;
  PERFORM public.lwb_gate_add_log('DUTY', 'Gate duty started by ' || public.lwb_gate_name(auth.uid()), NULL, NULL, NULL, NULL, p_note);
  PERFORM public.lwb_gate_bell(public.lwb_gate_heads(), 'GATE_DUTY', 'Gate duty today: ' || public.lwb_gate_name(auth.uid()),
    public.lwb_gate_name(auth.uid()) || ' started today''s gate pass duty.');
  RETURN v;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_assign(p_user uuid, p_note text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v bigint; v_old uuid;
BEGIN
  IF public.lwb_gate_role(auth.uid()) NOT IN ('admin','manager') OR public.lwb_gate_role(auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Only Admin / Sales Head can assign gate duty.';
  END IF;
  IF public.lwb_gate_role(p_user) IS DISTINCT FROM 'warehouse' THEN RAISE EXCEPTION 'Pick an active Godown Manager.'; END IF;
  IF length(coalesce(p_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_gate_duty'));
  v_old := public.lwb_gate_holder();
  IF v_old = p_user THEN RAISE EXCEPTION '% already has gate duty today.', public.lwb_gate_name(p_user); END IF;
  UPDATE public.lwb_gate_duty SET status = CASE status WHEN 'ACTIVE' THEN 'DONE' ELSE 'CANCELLED' END, ended_at = now(), ended_by = auth.uid()
  WHERE day = public.lwb_gate_today() AND status IN ('ACTIVE','PENDING');
  INSERT INTO public.lwb_gate_duty(day, holder, kind, status, from_user, note, created_by, started_at)
  VALUES (public.lwb_gate_today(), p_user, 'ASSIGN', 'ACTIVE', v_old, nullif(btrim(coalesce(p_note,'')),''), auth.uid(), now()) RETURNING id INTO v;
  PERFORM public.lwb_gate_add_log('DUTY', 'Gate duty given to ' || public.lwb_gate_name(p_user) || ' by ' || public.lwb_gate_name(auth.uid())
    || coalesce(' (was ' || public.lwb_gate_name(v_old) || ')', ''), NULL, NULL, NULL, NULL, p_note);
  PERFORM public.lwb_gate_bell(ARRAY[p_user], 'GATE_DUTY', 'You have gate pass duty today',
    public.lwb_gate_name(auth.uid()) || ' gave you today''s gate pass duty: Out for delivery, market returns, purchase vehicle check.'
    || coalesce(' Note: ' || nullif(btrim(p_note),''), ''));
  IF v_old IS NOT NULL THEN
    PERFORM public.lwb_gate_bell(ARRAY[v_old], 'GATE_DUTY_OFF', 'Gate duty moved to ' || public.lwb_gate_name(p_user),
      public.lwb_gate_name(auth.uid()) || ' gave today''s gate pass duty to ' || public.lwb_gate_name(p_user) || '.');
  END IF;
  RETURN v;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_handover(p_user uuid, p_note text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v bigint; v_h uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('lwb_gate_duty'));
  v_h := public.lwb_gate_holder();
  IF v_h IS NULL THEN RAISE EXCEPTION 'Nobody has gate duty today. Start it, or ask a Sales Head to assign.'; END IF;
  IF v_h <> auth.uid() AND coalesce(public.lwb_gate_role(auth.uid()),'') NOT IN ('admin','manager') THEN
    RAISE EXCEPTION 'Only today''s gate duty holder can hand it over.';
  END IF;
  IF public.lwb_gate_role(p_user) IS DISTINCT FROM 'warehouse' THEN RAISE EXCEPTION 'Pick an active Godown Manager.'; END IF;
  IF p_user = v_h THEN RAISE EXCEPTION 'Pick another Godown Manager.'; END IF;
  IF length(coalesce(p_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long.'; END IF;
  UPDATE public.lwb_gate_duty SET status = 'CANCELLED', ended_at = now(), ended_by = auth.uid()
  WHERE day = public.lwb_gate_today() AND status = 'PENDING';
  INSERT INTO public.lwb_gate_duty(day, holder, kind, status, from_user, note, created_by)
  VALUES (public.lwb_gate_today(), p_user, 'HANDOVER', 'PENDING', v_h, nullif(btrim(coalesce(p_note,'')),''), auth.uid()) RETURNING id INTO v;
  PERFORM public.lwb_gate_bell(ARRAY[p_user], 'GATE_HANDOVER', 'Take gate duty from ' || public.lwb_gate_name(v_h),
    public.lwb_gate_name(v_h) || ' is handing today''s gate pass duty to you. Open Gate Pass and press Take duty.'
    || coalesce(' Note: ' || nullif(btrim(p_note),''), ''));
  RETURN v;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_accept(p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_gate_duty%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('lwb_gate_duty'));
  SELECT * INTO r FROM public.lwb_gate_duty WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'PENDING' OR r.day <> public.lwb_gate_today() THEN RAISE EXCEPTION 'This handover is no longer waiting.'; END IF;
  IF r.holder <> auth.uid() AND coalesce(public.lwb_gate_role(auth.uid()),'') NOT IN ('admin','manager') THEN
    RAISE EXCEPTION 'Only % can take this gate duty.', public.lwb_gate_name(r.holder);
  END IF;
  UPDATE public.lwb_gate_duty SET status = 'DONE', ended_at = now(), ended_by = auth.uid()
  WHERE day = r.day AND status = 'ACTIVE';
  UPDATE public.lwb_gate_duty SET status = 'ACTIVE', started_at = now() WHERE id = p_id;
  PERFORM public.lwb_gate_add_log('DUTY', 'Gate duty handed over: ' || coalesce(public.lwb_gate_name(r.from_user) || ' → ', '')
    || public.lwb_gate_name(r.holder), NULL, NULL, NULL, NULL, r.note);
  PERFORM public.lwb_gate_bell(public.lwb_gate_heads() || r.from_user || r.holder, 'GATE_DUTY',
    'Gate duty now: ' || public.lwb_gate_name(r.holder),
    coalesce(public.lwb_gate_name(r.from_user), 'Gate duty') || ' handed today''s gate pass duty to ' || public.lwb_gate_name(r.holder) || '.');
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_cancel(p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_gate_duty%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.lwb_gate_duty WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'PENDING' THEN RAISE EXCEPTION 'This handover is no longer waiting.'; END IF;
  IF r.from_user IS DISTINCT FROM auth.uid() AND r.created_by <> auth.uid()
     AND coalesce(public.lwb_gate_role(auth.uid()),'') NOT IN ('admin','manager') THEN
    RAISE EXCEPTION 'Only who handed it over (or Admin / Sales Head) can take it back.';
  END IF;
  UPDATE public.lwb_gate_duty SET status = 'CANCELLED', ended_at = now(), ended_by = auth.uid() WHERE id = p_id;
  UPDATE public.erp_notifications SET is_read = true
  WHERE user_id = r.holder AND notification_type = 'GATE_HANDOVER' AND is_read = false;
END;
$fn$;

-- ---------- 1. Out for delivery at the gate ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_out(p_ids uuid[], p_vehicle text, p_checks jsonb, p_note text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_bad text; v_n integer; v_nos text; v_by text;
BEGIN
  -- 30 Nov 2026 (Mohit): Out for delivery = today's holder or Admin only; a Sales Head views and follows up.
  IF NOT (public.lwb_gate_is_holder(auth.uid()) OR public.lwb_gate_role(auth.uid()) IS NOT DISTINCT FROM 'admin') THEN
    RAISE EXCEPTION 'Only today''s gate duty holder (or Admin) can send a vehicle out.';
  END IF;
  IF coalesce(cardinality(p_ids), 0) = 0 THEN RAISE EXCEPTION 'Pick a PO.'; END IF;
  IF cardinality(p_ids) > 60 THEN RAISE EXCEPTION 'Max 60 POs on one vehicle.'; END IF;
  IF coalesce((p_checks->>'bill')::boolean, false) IS NOT TRUE OR coalesce((p_checks->>'count')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Tick both: Tally bill given to the driver, and cases counted on the vehicle.';
  END IF;
  IF length(coalesce(p_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long.'; END IF;

  SELECT string_agg(coalesce(o.order_no, o.id::text), ', ') INTO v_bad FROM public.orders o
  WHERE o.id = ANY(p_ids) AND lower(btrim(coalesce(o.status::text,''))) NOT IN ('loaded','invoiced','dispatched');
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Not loaded yet (or already delivered / cancelled): %', v_bad; END IF;
  SELECT string_agg(coalesce(o.order_no, o.id::text), ', ') INTO v_bad FROM public.orders o
  WHERE o.id = ANY(p_ids) AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Tally bill not made yet: %. The vehicle cannot go out without the bill.', v_bad; END IF;
  SELECT string_agg(coalesce(o.order_no, o.id::text), ', ') INTO v_bad FROM public.orders o
  WHERE o.id = ANY(p_ids) AND EXISTS (SELECT 1 FROM public.lwb_po_out_delivery d WHERE d.order_id = o.id);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Already out for delivery: %', v_bad; END IF;

  v_by := public.lwb_gate_name(auth.uid());
  INSERT INTO public.lwb_po_out_delivery(order_id, out_by, out_by_name)
  SELECT o.id, auth.uid(), left(v_by || ' (Gate)', 80) FROM public.orders o WHERE o.id = ANY(p_ids)
  ON CONFLICT (order_id) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  SELECT string_agg(coalesce(o.order_no,'PO') || ' ' || coalesce(o.customer_name,''), ', ' ORDER BY o.order_no) INTO v_nos
  FROM public.orders o WHERE o.id = ANY(p_ids);
  PERFORM public.lwb_gate_add_log('OUT', 'Out for delivery: ' || v_n || ' PO' || CASE WHEN v_n = 1 THEN '' ELSE 's' END || ' · ' || coalesce(v_nos,''),
    p_vehicle, p_ids, NULL, p_checks, p_note);
  RETURN v_n;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_undo_out(p_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_po_out_delivery%ROWTYPE; v_no text;
BEGIN
  IF NOT (public.lwb_gate_is_holder(auth.uid()) OR public.lwb_gate_role(auth.uid()) IS NOT DISTINCT FROM 'admin') THEN
    RAISE EXCEPTION 'Only today''s gate duty holder (or Admin) can change this.';
  END IF;
  IF nullif(btrim(coalesce(p_reason,'')),'') IS NULL THEN RAISE EXCEPTION 'Write why the vehicle did not go.'; END IF;
  SELECT * INTO r FROM public.lwb_po_out_delivery WHERE order_id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This PO is not out for delivery.'; END IF;
  IF (r.out_at AT TIME ZONE 'Asia/Kolkata')::date <> public.lwb_gate_today()
     AND coalesce(public.lwb_gate_role(auth.uid()),'') <> 'admin' THEN
    RAISE EXCEPTION 'Only today''s gate-out can be taken back here. Ask Admin.';
  END IF;
  DELETE FROM public.lwb_po_out_delivery WHERE order_id = p_id;
  SELECT order_no INTO v_no FROM public.orders WHERE id = p_id;
  PERFORM public.lwb_gate_add_log('UNDO_OUT', 'Out for delivery taken back: ' || coalesce(v_no,'PO'), NULL, ARRAY[p_id], NULL, NULL, p_reason);
END;
$fn$;

-- ---------- 3. purchase mismatch + 4. other gate entries ----------
-- p = {kind:'MISMATCH', inward_id, note, lines:[{what:'WRONG_SKU'|'EXTRA'|'NOT_BILLED'|'OTHER', billed_sku, got_sku, cs, pcs}]}
--     {kind:'OTHER_IN'|'OTHER_OUT', vehicle_no, what, party, note}
CREATE OR REPLACE FUNCTION public.lwb_gate_note(p jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_kind text := upper(btrim(coalesce(p->>'kind','')));
  v_lines jsonb := CASE WHEN jsonb_typeof(p->'lines') = 'array' THEN p->'lines' ELSE '[]'::jsonb END;
  v_inv uuid; v_bill text; v_veh text; v_txt text; v_id bigint; v_what text;
BEGIN
  IF NOT public.lwb_gate_can(auth.uid()) THEN RAISE EXCEPTION 'Only today''s gate duty holder (or Admin / Sales Head) can write the gate register.'; END IF;
  IF length(coalesce(p->>'note','')) > 300 THEN RAISE EXCEPTION 'Note is too long.'; END IF;
  IF v_kind = 'MISMATCH' THEN
    v_inv := nullif(p->>'inward_id','')::uuid;
    SELECT coalesce(g.invoice_no,'') || ' · ' || coalesce(g.supplier_name,''), g.vehicle_no INTO v_bill, v_veh
    FROM public.lwb_goods_inward g WHERE g.id = v_inv;
    IF NOT FOUND THEN RAISE EXCEPTION 'Purchase bill not found.'; END IF;
    IF jsonb_array_length(v_lines) = 0 OR jsonb_array_length(v_lines) > 50 THEN RAISE EXCEPTION 'Add 1 to 50 mismatch lines.'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_lines) x
               WHERE upper(coalesce(x->>'what','')) NOT IN ('WRONG_SKU','EXTRA','NOT_BILLED','OTHER')
                  OR coalesce(nullif(x->>'cs',''),'0') !~ '^\d{1,6}$' OR coalesce(nullif(x->>'pcs',''),'0') !~ '^\d{1,7}$'
                  OR (nullif(btrim(coalesce(x->>'billed_sku','')),'') IS NULL AND nullif(btrim(coalesce(x->>'got_sku','')),'') IS NULL)) THEN
      RAISE EXCEPTION 'Each line needs the type, an SKU and the quantity.';
    END IF;
    SELECT string_agg(CASE upper(x->>'what') WHEN 'WRONG_SKU' THEN 'Wrong SKU: billed ' || coalesce(x->>'billed_sku','?') || ', came ' || coalesce(x->>'got_sku','?')
                        WHEN 'EXTRA' THEN 'Extra: ' || coalesce(nullif(x->>'got_sku',''), x->>'billed_sku')
                        WHEN 'NOT_BILLED' THEN 'Not in bill: ' || coalesce(nullif(x->>'got_sku',''), x->>'billed_sku')
                        ELSE coalesce(nullif(x->>'got_sku',''), x->>'billed_sku') END
                      || ' ' || concat_ws(' + ', CASE WHEN coalesce(nullif(x->>'cs',''),'0')::int > 0 THEN (x->>'cs') || ' cs' END,
                                                 CASE WHEN coalesce(nullif(x->>'pcs',''),'0')::int > 0 THEN (x->>'pcs') || ' pcs' END), '; ')
    INTO v_txt FROM jsonb_array_elements(v_lines) x;
    v_id := public.lwb_gate_add_log('MISMATCH', 'Purchase mismatch · ' || v_bill, v_veh, NULL, v_inv, v_lines, p->>'note');
    PERFORM public.lwb_gate_bell(public.lwb_gate_heads(), 'GATE_MISMATCH', 'Purchase mismatch at gate: ' || v_bill,
      v_txt || '.' || coalesce(' Note: ' || nullif(btrim(p->>'note'),'') || '.', '') || ' By ' || public.lwb_gate_name(auth.uid()) || '.',
      'PURCHASE_BILL', v_inv::text);
    RETURN v_id;
  ELSIF v_kind IN ('OTHER_IN','OTHER_OUT') THEN
    v_what := nullif(btrim(coalesce(p->>'what','')),'');
    IF v_what IS NULL OR length(v_what) > 120 THEN RAISE EXCEPTION 'Write what came in / went out.'; END IF;
    RETURN public.lwb_gate_add_log(v_kind, CASE v_kind WHEN 'OTHER_IN' THEN 'In: ' ELSE 'Out: ' END || v_what
      || coalesce(' · ' || nullif(btrim(p->>'party'),''), ''), p->>'vehicle_no', NULL, NULL,
      jsonb_build_object('what', v_what, 'party', nullif(btrim(p->>'party'),'')), p->>'note');
  END IF;
  RAISE EXCEPTION 'Unknown gate entry.';
END;
$fn$;

-- ---------- board ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_board()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_gate_role(auth.uid());
  v_day date := public.lwb_gate_today();
  -- Gate Pass went live on 1 Dec 2026: older loaded POs, returns and purchase vehicles are not gate work
  v_from timestamptz := greatest((v_day - 15)::timestamp AT TIME ZONE 'Asia/Kolkata', timestamptz '2026-12-01 00:00+05:30');
  v_day0 timestamptz := v_day::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_holder jsonb; v_pending jsonb; v_gms jsonb; v_out jsonb; v_done jsonb; v_ret jsonb; v_pur jsonb; v_log jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','warehouse') THEN RAISE EXCEPTION 'Godown Manager / Sales Head / Admin only.'; END IF;

  SELECT jsonb_build_object('id', d.id, 'user_id', d.holder, 'name', public.lwb_gate_name(d.holder), 'since', d.started_at, 'kind', d.kind,
           'from', public.lwb_gate_name(d.from_user), 'by', public.lwb_gate_name(d.created_by),
           'mobile', (SELECT nullif(btrim(to_jsonb(p)->>'mobile'),'') FROM public.user_profiles p WHERE p.id = d.holder))
  INTO v_holder FROM public.lwb_gate_duty d WHERE d.day = v_day AND d.status = 'ACTIVE';
  SELECT jsonb_build_object('id', d.id, 'to_id', d.holder, 'to', public.lwb_gate_name(d.holder), 'from', public.lwb_gate_name(d.from_user),
           'from_id', d.from_user, 'at', d.created_at, 'note', d.note)
  INTO v_pending FROM public.lwb_gate_duty d WHERE d.day = v_day AND d.status = 'PENDING';
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name),''),'User')) ORDER BY p.full_name), '[]')
  INTO v_gms FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'warehouse';

  -- loaded POs not out yet (last 15 days, from go-live), with or without the Tally bill
  WITH o AS (
    SELECT o.id, o.order_no, o.customer_name, lower(btrim(o.status::text)) AS st, to_jsonb(o) AS oj
    FROM public.orders o
    WHERE lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched')
      AND NOT EXISTS (SELECT 1 FROM public.lwb_po_out_delivery d WHERE d.order_id = o.id)
  ), a AS (
    SELECT o.*, da.j, t.invoice_no, coalesce(t.updated_at, t.entered_at) AS bill_at,
           (SELECT round(sum(coalesce(nullif(to_jsonb(i)->>'loaded_qty','')::numeric,0)),2) FROM public.order_items i WHERE i.order_id = o.id) AS cases,
           (SELECT count(*) FROM public.order_items i WHERE i.order_id = o.id AND coalesce(nullif(to_jsonb(i)->>'loaded_qty','')::numeric,0) > 0) AS skus
    FROM o
    LEFT JOIN LATERAL (SELECT to_jsonb(x) AS j FROM public.dispatch_assignments x WHERE x.order_id = o.id
                       ORDER BY (to_jsonb(x)->>'assigned_at') DESC NULLS LAST LIMIT 1) da ON true
    LEFT JOIN public.lwb_tally_invoices t ON t.order_id = o.id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', a.id, 'order_no', a.order_no, 'party', a.customer_name, 'status', a.st,
           'vehicle_no', upper(regexp_replace(coalesce(a.j->>'vehicle_no',''),'[^A-Za-z0-9]','','g')),
           'driver', coalesce(nullif(a.j->>'driver_name',''), nullif(a.j->>'transporter_name','')), 'driver_mobile', a.j->>'driver_mobile',
           'loaded_at', nullif(a.j->>'loading_completed_at',''), 'loaded_from', a.j->>'loaded_from',
           'loaded_by', public.lwb_gate_name(nullif(a.j->>'loading_manager_id','')::uuid),
           'bill_no', a.invoice_no, 'bill_at', a.bill_at, 'cases', a.cases, 'skus', a.skus)
         ORDER BY a.j->>'vehicle_no', a.order_no), '[]')
  INTO v_out FROM a
  WHERE coalesce(nullif(a.j->>'loading_completed_at','')::timestamptz, (a.oj->>'updated_at')::timestamptz, now()) >= v_from;

  -- went out today
  SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'party', o.customer_name, 'out_at', d.out_at,
           'out_by', d.out_by_name, 'vehicle_no', upper(regexp_replace(coalesce(da.j->>'vehicle_no',''),'[^A-Za-z0-9]','','g')),
           'gate', d.out_by_name LIKE '%(Gate)', 'can_undo', lower(btrim(o.status::text)) IN ('loaded','invoiced','dispatched'))
         ORDER BY d.out_at DESC), '[]')
  INTO v_done FROM public.lwb_po_out_delivery d JOIN public.orders o ON o.id = d.order_id
  LEFT JOIN LATERAL (SELECT to_jsonb(x) AS j FROM public.dispatch_assignments x WHERE x.order_id = o.id
                     ORDER BY (to_jsonb(x)->>'assigned_at') DESC NULLS LAST LIMIT 1) da ON true
  WHERE d.out_at >= v_day0;

  -- market returns: waiting office approval, approved but goods not checked, checked today
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'sort'), '[]') INTO v_ret FROM (
    SELECT jsonb_build_object('id', r.id, 'order_id', r.order_id, 'order_no', o.order_no, 'party', o.customer_name, 'status', r.status,
             'created_at', r.created_at, 'driver', public.lwb_gate_name(r.driver_user_id), 'amount', r.total_return_amount,
             'received_at', rj->>'goods_received_at', 'received_by', public.lwb_gate_name(nullif(rj->>'goods_received_by','')::uuid),
             'received_note', rj->>'goods_received_note',
             'cases', (SELECT round(sum(i.qty_cases),2) FROM public.lwb_driver_delivery_return_items i WHERE i.return_id = r.id),
             'lines', (SELECT count(*) FROM public.lwb_driver_delivery_return_items i WHERE i.return_id = r.id),
             'reasons', (SELECT string_agg(DISTINCT i.reason, ',') FROM public.lwb_driver_delivery_return_items i WHERE i.return_id = r.id),
             'gm', public.lwb_gate_name((SELECT a.loading_manager_id FROM public.dispatch_assignments a WHERE a.order_id = r.order_id
                                          AND a.loading_manager_id IS NOT NULL ORDER BY a.id DESC LIMIT 1)),
             'sort', CASE WHEN r.status = 'APPROVED' AND rj->>'goods_received_at' IS NULL THEN '1' WHEN r.status = 'PENDING_OFFICE' THEN '2' ELSE '3' END
                     || to_char(r.created_at, 'YYYYMMDDHH24MISS')) AS x
    FROM public.lwb_driver_delivery_returns r
    CROSS JOIN LATERAL (SELECT to_jsonb(r) AS rj) z
    JOIN public.orders o ON o.id = r.order_id
    WHERE r.created_at >= v_from AND r.status <> 'REJECTED'
      AND (r.status = 'PENDING_OFFICE' OR rj->>'goods_received_at' IS NULL OR (rj->>'goods_received_at')::timestamptz >= v_day0)
  ) s;

  -- purchase vehicles: not checked yet (15 days) or checked today
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'sort'), '[]') INTO v_pur FROM (
    SELECT jsonb_build_object('id', g.id, 'invoice_no', g.invoice_no, 'supplier', g.supplier_name,
             'vehicle_no', upper(regexp_replace(coalesce(g.vehicle_no,''),'[^A-Za-z0-9]','','g')),
             'received_date', gj->>'received_date', 'time_in', g.time_in, 'time_out', g.time_out,
             'gm', public.lwb_gate_name(g.godown_user_id), 'created_at', gj->>'created_at',
             'checked_at', c.created_at, 'checked_by', public.lwb_gate_name(coalesce(c.updated_by, c.created_by)), 'damage', c.has_damage,
             'issues', (SELECT jsonb_object_agg(q.issue, q.cs) FROM (SELECT i.issue, round(sum(i.cases + i.pcs::numeric / greatest(i.pcs_per_case,1)),1) AS cs
                          FROM public.lwb_purchase_check_items i WHERE c.id IS NOT NULL AND i.check_id = c.id GROUP BY i.issue) q),
             'cases', (SELECT round(sum(coalesce(nullif(to_jsonb(it)->>'cases','')::numeric,0)),1) FROM public.lwb_goods_inward_items it WHERE it.inward_id = g.id),
             'skus', (SELECT count(*) FROM public.lwb_goods_inward_items it WHERE it.inward_id = g.id),
             'mismatch', (SELECT count(*) FROM public.lwb_gate_log l WHERE l.inward_id = g.id AND l.kind = 'MISMATCH'),
             'photo_due', c.id IS NOT NULL AND c.has_damage AND to_regclass('public.lwb_documents') IS NOT NULL
                          AND public.lwb_purchase_todo(g.id) = 'PHOTO',
             'sort', CASE WHEN c.id IS NULL THEN '1' ELSE '2' END || coalesce(gj->>'created_at','')) AS x
    FROM public.lwb_goods_inward g
    CROSS JOIN LATERAL (SELECT to_jsonb(g) AS gj) z
    LEFT JOIN public.lwb_purchase_checks c ON c.inward_id = g.id
    WHERE coalesce((gj->>'created_at')::timestamptz, now()) >= v_from
      AND coalesce(gj->>'invoice_no','') NOT LIKE '~%'
      AND (c.id IS NULL OR c.created_at >= v_day0 OR c.updated_at >= v_day0)
  ) s;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'kind', l.kind, 'vehicle_no', l.vehicle_no, 'title', l.title,
           'note', l.note, 'by', l.by_name, 'detail', l.detail) ORDER BY l.at DESC), '[]')
  INTO v_log FROM public.lwb_gate_log l WHERE l.day = v_day;

  RETURN jsonb_build_object('day', v_day, 'me', auth.uid(), 'role', v_role,
    'is_holder', public.lwb_gate_is_holder(auth.uid()), 'can_act', public.lwb_gate_can(auth.uid()),
    'can_out', public.lwb_gate_is_holder(auth.uid()) OR v_role = 'admin',
    'can_assign', v_role IN ('admin','manager'), 'holder', v_holder, 'pending', v_pending, 'gms', v_gms,
    'out_wait', v_out, 'out_today', v_done, 'returns', v_ret, 'purchases', v_pur, 'log', v_log);
END;
$fn$;

-- Small call for other pages (driver-returns.html, top chip): who holds the gate today, am I.
CREATE OR REPLACE FUNCTION public.lwb_gate_me()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT jsonb_build_object('holder', public.lwb_gate_name(public.lwb_gate_holder()), 'holder_id', public.lwb_gate_holder(),
    'is_holder', public.lwb_gate_is_holder(auth.uid()),
    'pending_to_me', EXISTS (SELECT 1 FROM public.lwb_gate_duty d WHERE d.day = public.lwb_gate_today() AND d.status = 'PENDING' AND d.holder = auth.uid()))
  WHERE public.lwb_gate_role(auth.uid()) IN ('admin','manager','warehouse');
$fn$;

-- ---------- bells to today's holder ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_mirror_bell()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_h uuid; v_t text;
BEGIN
  v_h := public.lwb_gate_holder();
  IF v_h IS NULL OR v_h = NEW.user_id THEN RETURN NULL; END IF;
  v_t := CASE NEW.notification_type WHEN 'PURCHASE_ARRIVED' THEN 'GATE_PURCHASE' ELSE 'GATE_RETURN' END;
  IF EXISTS (SELECT 1 FROM public.erp_notifications n WHERE n.user_id = v_h AND n.notification_type IN (v_t, NEW.notification_type) AND n.is_read = false
             AND n.order_id IS NOT DISTINCT FROM NEW.order_id AND n.ref_id IS NOT DISTINCT FROM NEW.ref_id) THEN RETURN NULL; END IF;
  INSERT INTO public.erp_notifications(user_id, title, message, notification_type, order_id, ref_type, ref_id)
  VALUES (v_h, left('Gate: ' || coalesce(NEW.title,''), 150), NEW.message, v_t, NEW.order_id, NEW.ref_type, NEW.ref_id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'lwb_gate_mirror_bell: %', SQLERRM; RETURN NULL;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_lwb_gate_mirror_bell ON public.erp_notifications;
CREATE TRIGGER trg_lwb_gate_mirror_bell AFTER INSERT ON public.erp_notifications
  FOR EACH ROW WHEN (NEW.notification_type IN ('PURCHASE_ARRIVED','DELIVERY_RETURN_RECEIVE'))
  EXECUTE FUNCTION public.lwb_gate_mirror_bell();

-- ---------- patches in place ----------
DO $do$
DECLARE d text; n text;
BEGIN
  -- Godown Manager bell filter: GATE_* always; the holder also gets purchase-arrived / return-to-check bells.
  IF to_regprocedure('public.lwb_gm_bell_ok(uuid,text,uuid,text,text,text)') IS NOT NULL THEN
    d := pg_get_functiondef('public.lwb_gm_bell_ok(uuid,text,uuid,text,text,text)'::regprocedure);
    IF position('lwb_gate_is_holder' IN d) = 0 THEN
      n := replace(d, $s$IF t LIKE 'TASK\_%'$s$,
        $s$IF t LIKE 'GATE\_%' OR (t IN ('PURCHASE_ARRIVED','DELIVERY_RETURN_RECEIVE') AND public.lwb_gate_is_holder(p_user)) THEN RETURN true; END IF;
  IF t LIKE 'TASK\_%'$s$);
      IF n <> d THEN EXECUTE n; ELSE RAISE EXCEPTION 'lwb_gm_bell_ok text has changed: GATE bells not added'; END IF;
    END IF;
  END IF;

  -- Return check: the gate holder may check any vehicle's return.
  IF to_regprocedure('public.lwb_receive_return_goods3(uuid,jsonb,text)') IS NOT NULL THEN
    d := pg_get_functiondef('public.lwb_receive_return_goods3(uuid,jsonb,text)'::regprocedure);
    IF position('lwb_gate_is_holder' IN d) = 0 THEN
      n := replace(d, $s$IF v_role = 'warehouse' AND v_gm IS NOT NULL AND v_gm <> auth.uid() THEN$s$,
        $s$IF v_role = 'warehouse' AND v_gm IS NOT NULL AND v_gm <> auth.uid() AND NOT public.lwb_gate_is_holder(auth.uid()) THEN$s$);
      n := replace(n, $s$'Checked by Godown Manager'$s$,
        $s$CASE WHEN public.lwb_gate_is_holder(auth.uid()) THEN 'Checked at gate' ELSE 'Checked by Godown Manager' END$s$);
      IF n <> d THEN EXECUTE n; ELSE RAISE EXCEPTION 'lwb_receive_return_goods3 text has changed: gate holder not added'; END IF;
    END IF;
  END IF;

  -- Pending Work: the gate holder sees every return.
  IF to_regprocedure('public.lwb_my_verify_queue()') IS NOT NULL THEN
    d := pg_get_functiondef('public.lwb_my_verify_queue()'::regprocedure);
    IF position('lwb_gate_is_holder' IN d) = 0 AND position('public.lwb_return_gm(r.order_id) = auth.uid())' IN d) > 0 THEN
      n := replace(d, 'public.lwb_return_gm(r.order_id) = auth.uid())',
                      'public.lwb_return_gm(r.order_id) = auth.uid() OR public.lwb_gate_is_holder(auth.uid()))');
      EXECUTE n;
    END IF;
  END IF;
END
$do$;

REVOKE ALL ON FUNCTION public.lwb_gate_today(), public.lwb_gate_role(uuid), public.lwb_gate_name(uuid), public.lwb_gate_holder(),
  public.lwb_gate_is_holder(uuid), public.lwb_gate_can(uuid), public.lwb_gate_bell(uuid[],text,text,text,text,text), public.lwb_gate_heads(),
  public.lwb_gate_add_log(text,text,text,uuid[],uuid,jsonb,text), public.lwb_gate_start(text), public.lwb_gate_assign(uuid,text),
  public.lwb_gate_handover(uuid,text), public.lwb_gate_accept(bigint), public.lwb_gate_cancel(bigint),
  public.lwb_gate_out(uuid[],text,jsonb,text), public.lwb_gate_undo_out(uuid,text), public.lwb_gate_note(jsonb),
  public.lwb_gate_board(), public.lwb_gate_me(), public.lwb_gate_mirror_bell() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.lwb_gate_bell(uuid[],text,text,text,text,text), public.lwb_gate_add_log(text,text,text,uuid[],uuid,jsonb,text),
  public.lwb_gate_mirror_bell(), public.lwb_gate_heads() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_gate_is_holder(uuid), public.lwb_gate_holder(), public.lwb_gate_start(text), public.lwb_gate_assign(uuid,text),
  public.lwb_gate_handover(uuid,text), public.lwb_gate_accept(bigint), public.lwb_gate_cancel(bigint),
  public.lwb_gate_out(uuid[],text,jsonb,text), public.lwb_gate_undo_out(uuid,text), public.lwb_gate_note(jsonb),
  public.lwb_gate_board(), public.lwb_gate_me() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

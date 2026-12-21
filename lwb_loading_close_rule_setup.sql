-- LUXURY WRIST BRAND ERP — NO NEW LOADING UNTIL THE LAST DELIVERY IS CLOSED (19 Dec 2026, Mohit)
--
-- Mohit (voice): a driver / vehicle was given a new loading while the deliveries of the earlier loading were
-- still open (no delivery entry, no payment entry). From now on:
--   * A PO that went out of the godown (Gate Pass "Out for delivery", its driver trip started with the gate OTP, or a
--     driver delivery entry) is OPEN until
--       - the driver enters the delivery (Not delivered = closed), AND
--       - the driver enters the payment (cash notes / UPI photo / Rs 0 when the party took credit);
--         a payment that Accounts sent back (REJECTED) is open again until the driver corrects it;
--     or Admin marks the PO Delivered (office close).
--   * While such a PO is open, the same driver (mobile) or the same vehicle number cannot be given a new PO on
--     Transport Assignment, and the Godown Manager cannot start loading another PO for them.
--     POs of the same trip (same trip no.) do not block each other. Self Pickup / Direct Vehicle / quick slip POs never count.
--   * Admin can "Allow once" for a PO with a reason (kept in lwb_load_rule_allow).
--   * Only POs loaded on / after lwb_load_rule.count_from count for the block.
--   * Task (auto, every 10 minutes): each driver with an ERP login gets "Close N deliveries before next loading",
--     one step per open PO (last 7 days). Open POs of drivers without a login go to Admin as one task.
--     A task closes by itself when nothing is open.
--
--   * 21 Dec 2026 (Mohit, voice): a vehicle IN LOADING (Start loading pressed, or loaded and waiting in the godown) is busy too.
--     It cannot get another PO of a different trip on Transport Assignment, and the Godown Manager cannot start / confirm
--     another trip's loading on it, until that trip goes out; then the rule above holds it until delivery + payment.
--     Same trip, Self Pickup, Direct Vehicle and quick slip POs never count. Driver tasks are unchanged.
--   * 21 Dec 2026 (Mohit, voice): "Driver: assign later" — the guard lets lwb_load_set_driver (lwb_driver_later_setup.sql)
--     write the driver of a PO; that function does its own free-driver check first.
--
--   * 21 Dec 2026 (Mohit): drivers now only press Reached + Deliver (payment / returns on hold in driver-trip.html,
--     COLLECT_ON=false). So a PO is closed as soon as the delivery is entered; a missing payment no longer blocks the
--     next loading (lwb_load_rule.need_payment = false). Set need_payment = true when driver payment entry comes back.
--
-- Nothing is deleted. Runs by itself on merge; safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_load_rule (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_on boolean NOT NULL DEFAULT true,
  count_from timestamptz NOT NULL,
  task_days integer NOT NULL DEFAULT 7 CHECK (task_days BETWEEN 1 AND 60),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.lwb_load_rule(id, is_on, count_from) VALUES (1, true, '2026-12-19 00:00:00+05:30')
ON CONFLICT (id) DO NOTHING;
-- 21 Dec 2026: payment entry by the driver is on hold, so only the delivery entry is needed to close a PO.
ALTER TABLE public.lwb_load_rule ADD COLUMN IF NOT EXISTS need_payment boolean NOT NULL DEFAULT false;
ALTER TABLE public.lwb_load_rule ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_load_rule FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_load_rule_allow (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL,
  driver_mobile text,
  vehicle_no text,
  reason text NOT NULL CHECK (length(reason) BETWEEN 3 AND 300),
  open_pos jsonb,
  allowed_by uuid,
  allowed_by_name text,
  allowed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_load_rule_allow_order_idx ON public.lwb_load_rule_allow(order_id, allowed_at DESC);
ALTER TABLE public.lwb_load_rule_allow ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_load_rule_allow FROM PUBLIC, anon, authenticated;

-- Keys: last 10 digits of a mobile; vehicle number letters + digits only.
CREATE OR REPLACE FUNCTION public.lwb_load_mkey(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT right(regexp_replace(coalesce(p,''), '\D', '', 'g'), 10) $fn$;

CREATE OR REPLACE FUNCTION public.lwb_load_vkey(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT upper(regexp_replace(coalesce(p,''), '[^A-Za-z0-9]', '', 'g')) $fn$;

-- Every open PO (out of the godown, delivery or payment not entered) loaded on / after p_from.
CREATE OR REPLACE FUNCTION public.lwb_load_open_all(p_from timestamptz)
RETURNS TABLE(order_id uuid, order_no text, party text, vehicle_no text, driver_name text, driver_mobile text,
              trip_id bigint, loaded_at timestamptz, need text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT DISTINCT ON (o.id) o.id, o.order_no::text, btrim(o.customer_name::text), a.vehicle_no, a.driver_name, a.driver_mobile,
    a.trip_id, coalesce(a.loading_completed_at, a.loading_started_at, a.assigned_at, a.created_at),
    CASE WHEN d.order_id IS NULL THEN 'DELIVERY'
         WHEN d.payment_status = 'REJECTED' THEN 'PAYMENT_REJECTED'
         ELSE 'PAYMENT' END
  FROM public.dispatch_assignments a
  JOIN public.orders o ON o.id = a.order_id
  LEFT JOIN public.lwb_delivery_reports d ON d.order_id = o.id
  WHERE lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','rejected','deleted')
    -- Self Pickup / Direct Vehicle / quick slip: goods left with the party at loading, no driver entry.
    AND upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) NOT LIKE 'SELF%'
    AND upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) NOT LIKE 'DIRECT%'
    AND NOT EXISTS (SELECT 1 FROM public.lwb_quick_slips q WHERE q.order_id = o.id)
    AND coalesce(a.loading_completed_at, a.loading_started_at, a.assigned_at, a.created_at) >= p_from
    AND (EXISTS (SELECT 1 FROM public.lwb_po_out_delivery x WHERE x.order_id = o.id)          -- Gate Pass: Out for delivery
         OR EXISTS (SELECT 1 FROM public.lwb_dtrip t WHERE o.id = ANY (t.stops)                   -- trip started with the gate OTP
                    AND t.status IN ('STARTED','RETURNING','CLOSED'))
         OR d.order_id IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'DELIVERED')
    AND (d.order_id IS NULL
         OR (d.delivery_status <> 'NOT_DELIVERED' AND (d.payment_saved_at IS NULL OR d.payment_status = 'REJECTED')
             AND coalesce((SELECT rr.need_payment FROM public.lwb_load_rule rr WHERE rr.id = 1), false)))
  ORDER BY o.id, a.updated_at DESC NULLS LAST
$fn$;

-- 21 Dec 2026 (Mohit, voice): a vehicle that is IN LOADING (Start loading pressed, or loaded and still in the godown)
-- cannot be given or loaded with another PO either, until that trip goes out and its delivery is entered.
-- Every PO in loading / loaded on / after p_from that has not left the godown yet (need = 'LOADING').
-- Same exclusions as above. Never used for the driver tasks (lwb_load_close_task_sync reads lwb_load_open_all only).
CREATE OR REPLACE FUNCTION public.lwb_load_busy_all(p_from timestamptz)
RETURNS TABLE(order_id uuid, order_no text, party text, vehicle_no text, driver_name text, driver_mobile text,
              trip_id bigint, loaded_at timestamptz, need text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT DISTINCT ON (o.id) o.id, o.order_no::text, btrim(o.customer_name::text), a.vehicle_no, a.driver_name, a.driver_mobile,
    a.trip_id, coalesce(a.loading_completed_at, a.loading_started_at, a.assigned_at, a.created_at), 'LOADING'
  FROM public.dispatch_assignments a
  JOIN public.orders o ON o.id = a.order_id
  WHERE lower(btrim(coalesce(o.status::text,''))) IN ('loading','loaded','invoiced')
    AND upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) NOT LIKE 'SELF%'
    AND upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) NOT LIKE 'DIRECT%'
    AND NOT EXISTS (SELECT 1 FROM public.lwb_quick_slips q WHERE q.order_id = o.id)
    AND coalesce(a.loading_completed_at, a.loading_started_at, a.assigned_at, a.created_at) >= p_from
    -- still in the godown: not out at the gate, trip not started, no delivery entry (those are handled above)
    AND NOT EXISTS (SELECT 1 FROM public.lwb_po_out_delivery x WHERE x.order_id = o.id)
    AND NOT EXISTS (SELECT 1 FROM public.lwb_dtrip t WHERE o.id = ANY (t.stops) AND t.status IN ('STARTED','RETURNING','CLOSED'))
    AND NOT EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = o.id)
    AND NOT EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'DELIVERED')
  ORDER BY o.id, a.updated_at DESC NULLS LAST
$fn$;

-- Open POs of one driver mobile or vehicle (out and not closed, or still in loading), leaving out one PO and its trip.
CREATE OR REPLACE FUNCTION public.lwb_load_open(p_mobile text, p_vehicle text, p_skip uuid[], p_trip bigint, p_from timestamptz)
RETURNS TABLE(order_id uuid, order_no text, party text, vehicle_no text, driver_name text, driver_mobile text,
              trip_id bigint, loaded_at timestamptz, need text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT x.* FROM (SELECT * FROM public.lwb_load_open_all(p_from) UNION ALL SELECT * FROM public.lwb_load_busy_all(p_from)) x
  WHERE NOT (x.order_id = ANY (coalesce(p_skip, '{}'::uuid[])))
    AND (p_trip IS NULL OR x.trip_id IS DISTINCT FROM p_trip)
    AND ((length(public.lwb_load_mkey(p_mobile)) = 10 AND public.lwb_load_mkey(x.driver_mobile) = public.lwb_load_mkey(p_mobile))
      OR (length(public.lwb_load_vkey(p_vehicle)) >= 4 AND public.lwb_load_vkey(x.vehicle_no) = public.lwb_load_vkey(p_vehicle)))
  ORDER BY x.loaded_at
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_load_need_text(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT CASE p WHEN 'DELIVERY' THEN 'delivery not entered' WHEN 'PAYMENT_REJECTED' THEN 'payment sent back, correct it'
                     WHEN 'LOADING' THEN 'in loading, not out for delivery yet'
                     ELSE 'payment not entered' END $fn$;

-- The block message (also used by the pages).
CREATE OR REPLACE FUNCTION public.lwb_load_block_text(p_mobile text, p_vehicle text, p_skip uuid[], p_trip bigint)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_load_rule%ROWTYPE; v_n integer; v_list text; v_who text; v_loading boolean;
BEGIN
  SELECT * INTO r FROM public.lwb_load_rule WHERE id = 1;
  IF NOT FOUND OR NOT r.is_on THEN RETURN NULL; END IF;
  SELECT count(*), string_agg(coalesce(x.order_no,'PO') || ' ' || coalesce(x.party,'') || ' (' || public.lwb_load_need_text(x.need) || ')', '; ' ORDER BY x.loaded_at),
         max(coalesce(nullif(btrim(x.driver_name),''),'') || ' / ' || coalesce(nullif(btrim(x.vehicle_no),''),'-')),
         bool_and(x.need = 'LOADING')
    INTO v_n, v_list, v_who, v_loading
  FROM public.lwb_load_open(p_mobile, p_vehicle, p_skip, p_trip, r.count_from) x;
  IF coalesce(v_n,0) = 0 THEN RETURN NULL; END IF;
  IF v_loading THEN
    RETURN left('Vehicle busy in loading. ' || coalesce(v_who,'This driver / vehicle') || ' has ' || v_n ||
      CASE WHEN v_n = 1 THEN ' PO' ELSE ' POs' END || ' of another trip in loading: ' || v_list ||
      '. Load it again only after that trip goes out and its delivery is entered. To add this PO to the same load, choose Same trip. Admin can Allow once.', 1500);
  END IF;
  RETURN left('Close the earlier delivery first. ' || coalesce(v_who,'This driver / vehicle') || ' has ' || v_n ||
    CASE WHEN v_n = 1 THEN ' PO' ELSE ' POs' END || ' not closed: ' || v_list ||
    CASE WHEN r.need_payment THEN '. The driver enters delivery + payment on the Delivery page, or Admin marks it Delivered. Admin can Allow once.'
         ELSE '. The driver presses Deliver on the Driver Trip page, or Admin marks it Delivered. Admin can Allow once.' END, 1500);
END;
$fn$;

-- Guard on Transport Assignment (new driver / vehicle), Start loading and Confirm loaded (when Start was skipped).
CREATE OR REPLACE FUNCTION public.lwb_load_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_st text; v_msg text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;  -- system jobs
  -- Driver picked later for a loaded vehicle (lwb_driver_later_setup.sql): lwb_load_set_driver checked the driver itself.
  IF current_setting('lwb.driver_later', true) = NEW.order_id::text THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF public.lwb_load_mkey(NEW.driver_mobile) IS NOT DISTINCT FROM public.lwb_load_mkey(OLD.driver_mobile)
       AND public.lwb_load_vkey(NEW.vehicle_no) IS NOT DISTINCT FROM public.lwb_load_vkey(OLD.vehicle_no)
       AND NOT (OLD.loading_started_at IS NULL AND NEW.loading_started_at IS NOT NULL)
       AND NOT (OLD.loading_completed_at IS NULL AND NEW.loading_completed_at IS NOT NULL) THEN
      RETURN NEW;
    END IF;
  END IF;
  IF length(public.lwb_load_mkey(NEW.driver_mobile)) < 10 AND length(public.lwb_load_vkey(NEW.vehicle_no)) < 4 THEN RETURN NEW; END IF;
  SELECT lower(btrim(coalesce(o.status::text,''))) INTO v_st FROM public.orders o WHERE o.id = NEW.order_id;
  IF v_st IN ('loaded','invoiced','dispatched','out_for_delivery','delivered','partially_delivered','closed','completed','cancelled') THEN
    RETURN NEW;  -- not a new loading
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_load_rule_allow w WHERE w.order_id = NEW.order_id AND w.allowed_at > now() - interval '2 days') THEN
    RETURN NEW;
  END IF;
  v_msg := public.lwb_load_block_text(NEW.driver_mobile, NEW.vehicle_no, ARRAY[NEW.order_id], NEW.trip_id);
  IF v_msg IS NOT NULL THEN
    RAISE EXCEPTION '%', v_msg USING ERRCODE = 'P0001', HINT = 'LOAD_BLOCK';
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_lwb_load_close_guard ON public.dispatch_assignments;
CREATE TRIGGER trg_lwb_load_close_guard
BEFORE INSERT OR UPDATE OF driver_mobile, vehicle_no, loading_started_at, loading_completed_at ON public.dispatch_assignments
FOR EACH ROW EXECUTE FUNCTION public.lwb_load_close_guard();

-- Pages: what is open for this driver / vehicle (Admin, Sales Head, Transport, Godown Manager).
CREATE OR REPLACE FUNCTION public.lwb_load_rule_check(p_mobile text, p_vehicle text, p_order_ids uuid[], p_trip bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_load_rule%ROWTYPE; v_role text; v_rows jsonb; v_allowed uuid[];
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','transport','warehouse') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO r FROM public.lwb_load_rule WHERE id = 1;
  IF NOT FOUND OR NOT r.is_on THEN RETURN jsonb_build_object('on', false, 'open', '[]'::jsonb, 'admin', v_role = 'admin'); END IF;
  SELECT coalesce(array_agg(DISTINCT w.order_id), '{}') INTO v_allowed FROM public.lwb_load_rule_allow w
  WHERE w.order_id = ANY (coalesce(p_order_ids,'{}')) AND w.allowed_at > now() - interval '2 days';
  SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', x.order_id, 'order_no', x.order_no, 'party', x.party, 'vehicle_no', x.vehicle_no,
           'driver_name', x.driver_name, 'loaded_at', x.loaded_at, 'need', x.need, 'need_text', public.lwb_load_need_text(x.need)) ORDER BY x.loaded_at), '[]'::jsonb)
    INTO v_rows
  FROM public.lwb_load_open(p_mobile, p_vehicle, p_order_ids, p_trip, r.count_from) x;
  RETURN jsonb_build_object('on', true, 'open', v_rows, 'admin', v_role = 'admin', 'allowed', to_jsonb(v_allowed),
    'text', public.lwb_load_block_text(p_mobile, p_vehicle, p_order_ids, p_trip));
END;
$fn$;

-- Pages (21 Dec 2026): every busy vehicle / driver now, so the vehicle list can mark it before anyone picks it.
-- state: LOADING (in loading, still in the godown) or OUT (out for delivery, delivery / payment not entered).
CREATE OR REPLACE FUNCTION public.lwb_load_busy_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_load_rule%ROWTYPE; v_role text;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','transport','warehouse') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO r FROM public.lwb_load_rule WHERE id = 1;
  IF NOT FOUND OR NOT r.is_on THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('vkey', z.vkey, 'mkey', z.mkey, 'vehicle_no', z.vehicle_no, 'trip_id', z.trip_id,
      'state', z.state, 'orders', z.orders) ORDER BY z.vkey)
    FROM (SELECT public.lwb_load_vkey(x.vehicle_no) vkey, public.lwb_load_mkey(x.driver_mobile) mkey, max(x.vehicle_no) vehicle_no, x.trip_id,
            CASE WHEN bool_and(x.need = 'LOADING') THEN 'LOADING' ELSE 'OUT' END state,
            jsonb_agg(DISTINCT x.order_no) orders
          FROM (SELECT * FROM public.lwb_load_open_all(r.count_from) UNION ALL SELECT * FROM public.lwb_load_busy_all(r.count_from)) x
          GROUP BY 1, 2, 4) z), '[]'::jsonb);
END;
$fn$;

-- Admin: allow these POs once (2 days) for this driver / vehicle, with a reason.
CREATE OR REPLACE FUNCTION public.lwb_load_rule_allow(p_order_ids uuid[], p_mobile text, p_vehicle text, p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_name text; v_reason text := btrim(coalesce(p_reason,'')); v_open jsonb; v_n integer; r public.lwb_load_rule%ROWTYPE;
BEGIN
  SELECT coalesce(nullif(btrim(p.full_name),''),'Admin') INTO v_name FROM public.user_profiles p
  WHERE p.id = auth.uid() AND p.active AND lower(btrim(p.role)) = 'admin';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only Admin can allow a loading while the earlier delivery is open.'; END IF;
  IF length(v_reason) < 3 THEN RAISE EXCEPTION 'Write the reason (why this loading is allowed).'; END IF;
  IF coalesce(cardinality(p_order_ids),0) = 0 OR cardinality(p_order_ids) > 50 THEN RAISE EXCEPTION 'Pick 1 to 50 POs.'; END IF;
  SELECT * INTO r FROM public.lwb_load_rule WHERE id = 1;
  SELECT coalesce(jsonb_agg(jsonb_build_object('order_no', x.order_no, 'party', x.party, 'need', x.need)), '[]'::jsonb) INTO v_open
  FROM public.lwb_load_open(p_mobile, p_vehicle, p_order_ids, NULL, coalesce(r.count_from, now())) x;
  INSERT INTO public.lwb_load_rule_allow(order_id, driver_mobile, vehicle_no, reason, open_pos, allowed_by, allowed_by_name)
  SELECT DISTINCT u, nullif(btrim(coalesce(p_mobile,'')),''), nullif(btrim(coalesce(p_vehicle,'')),''), left(v_reason,300), v_open, auth.uid(), v_name
  FROM unnest(p_order_ids) u;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;

-- Tasks: one per driver login (open POs of the last task_days days); drivers without a login -> Admin.
CREATE OR REPLACE FUNCTION public.lwb_load_close_task_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  r public.lwb_load_rule%ROWTYPE; v_admin uuid; v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  g record; t record; v_res text; v_out jsonb := '{}'::jsonb; v_keys text[] := '{}';
BEGIN
  SELECT * INTO r FROM public.lwb_load_rule WHERE id = 1;
  IF NOT FOUND OR NOT r.is_on OR to_regprocedure('public.lwb_task_auto_put(text,uuid,text,text,date,text,jsonb,jsonb,boolean)') IS NULL THEN
    RETURN jsonb_build_object('skipped', true);
  END IF;
  SELECT p.id INTO v_admin FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;

  FOR g IN
    WITH o AS (
      SELECT x.*, (SELECT p.id FROM public.user_profiles p
                   WHERE p.active AND lower(btrim(p.role)) = 'driver' AND length(public.lwb_load_mkey(p.mobile)) = 10
                     AND public.lwb_load_mkey(p.mobile) = public.lwb_load_mkey(x.driver_mobile) LIMIT 1) AS drv
      FROM public.lwb_load_open_all(now() - make_interval(days => r.task_days)) x)
    SELECT coalesce(o.drv, v_admin) AS owner, o.drv IS NULL AS office, count(*) AS n,
      jsonb_agg(jsonb_build_object('t', left(coalesce(o.order_no,'PO') || ' · ' || coalesce(o.party,'') ||
        CASE WHEN o.drv IS NULL THEN ' · ' || coalesce(nullif(btrim(o.driver_name),''),'driver?') || ' ' || coalesce(o.vehicle_no,'') ELSE '' END ||
        ' · ' || public.lwb_load_need_text(o.need), 150), 'd', false) ORDER BY o.loaded_at) AS steps
    FROM o WHERE coalesce(o.drv, v_admin) IS NOT NULL GROUP BY 1, 2
  LOOP
    v_res := public.lwb_task_auto_put(CASE WHEN g.office THEN 'LOAD_CLOSE_OFFICE' ELSE 'LOAD_CLOSE' END, g.owner,
      CASE WHEN g.office THEN '🚚 Close ' || g.n || ' deliveries (drivers with no ERP login)'
           ELSE '🚚 Close ' || g.n || CASE WHEN g.n = 1 THEN ' delivery' ELSE ' deliveries' END || ' before your next loading' END,
      CASE WHEN g.office THEN 'These POs left the godown but the delivery' || CASE WHEN r.need_payment THEN ' / payment' ELSE '' END || ' is not entered, and the driver has no ERP login. '
             || 'Confirm with the driver and mark each PO Delivered in PO List (or give the driver a Driver login). '
             || 'That driver / vehicle gets no new loading until these are closed.'
           WHEN r.need_payment THEN 'Your next loading stays blocked until these are closed. Open Delivery, enter the delivery (receiver + photo) '
             || 'and the payment (cash notes / UPI photo; Rs 0 if the party took credit). Each PO is ticked by itself.'
           ELSE 'Your next loading stays blocked until these are closed. Open Driver Trip and press Deliver at each party. '
             || 'Each PO is ticked by itself.' END,
      v_today, CASE WHEN g.office THEN 'warehouse-orders.html' WHEN r.need_payment THEN 'driver-delivery.html' ELSE 'driver-trip.html' END,
      jsonb_build_object('open', g.n), (SELECT jsonb_agg(e) FROM (SELECT e FROM jsonb_array_elements(g.steps) e LIMIT 30) z), true);
    v_keys := v_keys || ((CASE WHEN g.office THEN 'LOAD_CLOSE_OFFICE' ELSE 'LOAD_CLOSE' END) || ':' || g.owner::text);
    v_out := jsonb_set(v_out, ARRAY[v_res], to_jsonb(coalesce((v_out->>v_res)::int,0) + 1));
  END LOOP;
  -- Nothing open any more: close the task.
  FOR t IN SELECT x.auto_key, x.assigned_to FROM public.lwb_tasks x
    WHERE x.auto_key IN ('LOAD_CLOSE','LOAD_CLOSE_OFFICE') AND x.status IN ('OPEN','IN_PROGRESS')
      AND NOT ((x.auto_key || ':' || x.assigned_to::text) = ANY (v_keys))
  LOOP
    PERFORM public.lwb_task_auto_put(t.auto_key, t.assigned_to, NULL, NULL, NULL, NULL, NULL, NULL, false);
    v_out := jsonb_set(v_out, '{closed}', to_jsonb(coalesce((v_out->>'closed')::int,0) + 1));
  END LOOP;
  RETURN v_out;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_load_open_all(timestamptz), public.lwb_load_busy_all(timestamptz), public.lwb_load_busy_list(),
  public.lwb_load_open(text,text,uuid[],bigint,timestamptz),
  public.lwb_load_block_text(text,text,uuid[],bigint), public.lwb_load_close_guard(), public.lwb_load_close_task_sync(),
  public.lwb_load_rule_check(text,text,uuid[],bigint), public.lwb_load_rule_allow(uuid[],text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_load_rule_check(text,text,uuid[],bigint), public.lwb_load_rule_allow(uuid[],text,text,text),
  public.lwb_load_busy_list() TO authenticated;

DO $do$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'lwb_load_close_tasks';
    PERFORM cron.schedule('lwb_load_close_tasks', '2-59/10 * * * *', 'SELECT public.lwb_load_close_task_sync()');
  END IF;
END $do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT public.lwb_load_close_task_sync() AS first_tasks;
SELECT 'guard trigger' AS item, EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_lwb_load_close_guard') AS ok
UNION ALL SELECT 'rule row', EXISTS (SELECT 1 FROM public.lwb_load_rule WHERE id = 1);

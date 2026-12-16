-- Driver trip, Porter / Rapido style (Mohit, 16 Dec 2026).
-- Mohit: "ड्राइवर को पिक होते वक्त OTP, फिर पूरा मैप दिखे कि यहाँ से यहाँ तक जाना है, पहुँचे तो डेस्टिनेशन डन,
--         और वहाँ से रिटर्न गोडाउन तक ऑटोमेटिक."
--
--   * One open trip per driver (lwb_dtrip): READY (loaded, at the godown) -> STARTED (gate OTP) ->
--     RETURNING (every stop done) -> CLOSED (back inside the godown circle: phone GPS or vehicle GPS).
--   * Stops = the driver's loaded POs (last 3 days) with no delivery report / Admin "Delivered" mark,
--     sorted godown -> nearest pinned party -> next nearest; parties without a pin go last.
--   * Gate OTP: today's Gate Pass holder (Sales Head / Admin as backup) shows a 4-digit code
--     (30 min), the driver types it to start (like the Porter pickup OTP). Admin can start without it.
--   * No party OTP (Mohit, 16 Dec: "पार्टी वाला ऑप्शन नहीं रखना"): at the shop the driver uses 📍 Reached and
--     the Driver Delivery / POD form as before; a stop is done when its delivery report / Admin mark is saved.
--   * Live trips for Admin / Sales Head / Godown Manager: lwb_dtrip_live(day).
-- Needs: lwb_driver_delivery_setup.sql, lwb_live_tracking_setup.sql, lwb_gate_pass_setup.sql,
--        lwb_gps_trip_events_setup.sql. Safe to run again.
BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_dtrip (
  id bigserial PRIMARY KEY,
  day date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
  driver_id uuid NOT NULL,
  driver_name text,
  vehicle_no text,
  vehicle_key text,
  status text NOT NULL DEFAULT 'READY' CHECK (status IN ('READY','STARTED','RETURNING','CLOSED','CANCELLED')),
  stops uuid[] NOT NULL DEFAULT '{}',
  gate_hash text,
  gate_at timestamptz,
  gate_by uuid,
  gate_tries int NOT NULL DEFAULT 0,
  start_how text,
  started_at timestamptz,
  start_lat double precision,
  start_lng double precision,
  returning_at timestamptz,
  closed_at timestamptz,
  close_how text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_dtrip_open_one ON public.lwb_dtrip (driver_id) WHERE status IN ('READY','STARTED','RETURNING');
CREATE INDEX IF NOT EXISTS lwb_dtrip_day_idx ON public.lwb_dtrip (day);
ALTER TABLE public.lwb_dtrip ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_dtrip FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_dtrip_role(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = p_user AND p.active = true $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_role(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_dtrip_hash(p_trip bigint, p_code text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT md5('lwb-dtrip:' || p_trip::text || ':' || coalesce(p_code, '')) $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_hash(bigint, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_dtrip_code()
RETURNS text LANGUAGE sql VOLATILE SET search_path = ''
AS $fn$ SELECT lpad((floor(random() * 9000) + 1000)::int::text, 4, '0') $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_code() FROM PUBLIC, anon, authenticated;

-- Delivered = a delivery report (any status) or Admin "Delivered" mark.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_done(p_order uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = p_order)
      OR EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = p_order AND m.kind = 'DELIVERED')
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_done(uuid) FROM PUBLIC, anon, authenticated;

-- Party of an order (pin, mobile, address).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_party(p_name text)
RETURNS TABLE(lat double precision, lng double precision, mobile text, address text, city text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT c.geo_lat, c.geo_lng, c.mobile, c.billing_address, c.city FROM public.lwb_customer_master c
  WHERE lower(btrim(c.customer_name)) = lower(btrim(p_name))
  ORDER BY c.geo_lat IS NULL, c.customer_code LIMIT 1
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_party(text) FROM PUBLIC, anon, authenticated;

-- Loaded, not delivered POs of this driver mobile, loaded in the last 3 days.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_pending(p_mobile text)
RETURNS TABLE(order_id uuid, vehicle_no text, loaded_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT DISTINCT ON (o.id) o.id, a.vehicle_no, coalesce(a.loading_completed_at, o.order_date::timestamptz)
  FROM public.dispatch_assignments a JOIN public.orders o ON o.id = a.order_id
  WHERE coalesce(p_mobile, '') <> '' AND public.lwb_driver_phone_matches(p_mobile, a.driver_mobile)
    AND lower(btrim(coalesce(o.status::text, ''))) IN ('loaded', 'invoiced', 'dispatched')
    AND coalesce(a.loading_completed_at, o.order_date::timestamptz) > now() - interval '3 days'
    AND NOT public.lwb_dtrip_done(o.id)
  ORDER BY o.id, a.loading_completed_at DESC NULLS LAST
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_pending(text) FROM PUBLIC, anon, authenticated;

-- Route order: godown -> nearest pinned party -> next nearest ...; no pin = last, loading order.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_sort(p_ids uuid[])
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE g record; cur_lat double precision; cur_lng double precision; r record; out uuid[] := '{}'; left_ids uuid[];
BEGIN
  SELECT godown_lat, godown_lng INTO g FROM public.lwb_tracking_settings ORDER BY id LIMIT 1;
  cur_lat := g.godown_lat; cur_lng := g.godown_lng;
  LOOP
    SELECT x.id, p.lat, p.lng INTO r
    FROM unnest(p_ids) WITH ORDINALITY x(id, n) JOIN public.orders o ON o.id = x.id
    JOIN LATERAL public.lwb_dtrip_party(o.customer_name) p ON true
    WHERE p.lat IS NOT NULL AND NOT (x.id = ANY(out))
    ORDER BY CASE WHEN cur_lat IS NULL THEN x.n ELSE public.lwb_geo_m(cur_lat, cur_lng, p.lat, p.lng) END LIMIT 1;
    EXIT WHEN NOT FOUND;
    out := out || r.id; cur_lat := r.lat; cur_lng := r.lng;
  END LOOP;
  SELECT coalesce(array_agg(x.id ORDER BY x.n), '{}') INTO left_ids FROM unnest(p_ids) WITH ORDINALITY x(id, n) WHERE NOT (x.id = ANY(out));
  RETURN out || left_ids;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_sort(uuid[]) FROM PUBLIC, anon, authenticated;

-- Bell to Admin, Sales Head, Godown Manager.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_bell(p_type text, p_title text, p_msg text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $fn$
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  SELECT p.id, left(p_title, 150), left(p_msg, 600), p_type
  FROM public.user_profiles p
  WHERE p.active = true AND lower(btrim(p.role)) IN ('admin', 'manager', 'warehouse');
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_bell(text, text, text) FROM PUBLIC, anon, authenticated;

-- Keep the driver's open trip right: make a READY trip when he has loaded POs, refresh stops while READY,
-- STARTED -> RETURNING when every stop is done. Returns the open trip id (or NULL).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_ensure(p_driver uuid)
RETURNS bigint LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE u record; t public.lwb_dtrip%ROWTYPE; ids uuid[]; v_veh text; v_all boolean;
BEGIN
  SELECT p.id, p.full_name, p.mobile INTO u FROM public.user_profiles p
  WHERE p.id = p_driver AND p.active = true AND lower(btrim(p.role)) = 'driver';
  IF u.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO t FROM public.lwb_dtrip d WHERE d.driver_id = p_driver AND d.status IN ('READY','STARTED','RETURNING') LIMIT 1;

  IF t.id IS NULL OR t.status = 'READY' THEN
    SELECT array_agg(x.order_id ORDER BY x.loaded_at), (array_agg(x.vehicle_no ORDER BY x.loaded_at DESC))[1]
      INTO ids, v_veh FROM public.lwb_dtrip_pending(u.mobile) x;
    IF coalesce(cardinality(ids), 0) = 0 THEN
      IF t.id IS NOT NULL THEN UPDATE public.lwb_dtrip SET status = 'CANCELLED', closed_at = now(), close_how = 'NO_STOPS' WHERE id = t.id; END IF;
      RETURN NULL;
    END IF;
    IF t.id IS NULL THEN
      INSERT INTO public.lwb_dtrip (driver_id, driver_name, vehicle_no, vehicle_key, stops)
      VALUES (p_driver, u.full_name, v_veh, nullif(upper(regexp_replace(coalesce(v_veh, ''), '[^A-Za-z0-9]', '', 'g')), ''), public.lwb_dtrip_sort(ids))
      RETURNING * INTO t;
    ELSIF NOT (t.stops @> ids AND ids @> t.stops) THEN
      UPDATE public.lwb_dtrip SET stops = public.lwb_dtrip_sort(ids), vehicle_no = v_veh,
        vehicle_key = nullif(upper(regexp_replace(coalesce(v_veh, ''), '[^A-Za-z0-9]', '', 'g')), ''),
        day = (now() AT TIME ZONE 'Asia/Kolkata')::date
      WHERE id = t.id;
    END IF;
    RETURN t.id;
  END IF;

  IF t.status = 'STARTED' THEN
    SELECT bool_and(public.lwb_dtrip_done(x)) INTO v_all FROM unnest(t.stops) x;
    IF coalesce(v_all, true) THEN
      UPDATE public.lwb_dtrip SET status = 'RETURNING', returning_at = now() WHERE id = t.id;
      PERFORM public.lwb_dtrip_bell('TRIP_RETURN', '🏠 ' || coalesce(t.driver_name, 'Driver') || ' going back to godown',
        'Trip T-' || t.id || ' · all ' || cardinality(t.stops) || ' stops done · ' || coalesce(t.vehicle_no, ''));
    END IF;
  END IF;
  RETURN t.id;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_ensure(uuid) FROM PUBLIC, anon, authenticated;

-- One trip as the page needs it.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_json(p_trip bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT jsonb_build_object(
    'id', t.id, 'trip_no', 'T-' || t.id, 'day', t.day, 'status', t.status,
    'driver_id', t.driver_id, 'driver_name', t.driver_name, 'vehicle_no', t.vehicle_no,
    'started_at', t.started_at, 'start_how', t.start_how, 'returning_at', t.returning_at,
    'closed_at', t.closed_at, 'close_how', t.close_how,
    'gate_live', t.gate_hash IS NOT NULL AND t.gate_at > now() - interval '30 minutes',
    'driver_loc', (SELECT jsonb_build_object('lat', l.lat, 'lng', l.lng, 'at', l.updated_at, 'speed', l.speed_kmph)
                   FROM public.lwb_staff_location l WHERE l.user_id = t.driver_id AND l.lat IS NOT NULL),
    'stops', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'n', x.n, 'order_id', o.id, 'order_no', o.order_no, 'party', o.customer_name,
        'address', p.address, 'city', p.city, 'lat', p.lat, 'lng', p.lng,
        'mobile', CASE WHEN right(regexp_replace(coalesce(p.mobile, ''), '\D', '', 'g'), 10) ~ '^[6-9][0-9]{9}$'
                        THEN right(regexp_replace(p.mobile, '\D', '', 'g'), 10) END,
        'cases', (SELECT sum(i.loaded_qty) FROM public.order_items i WHERE i.order_id = o.id AND coalesce(i.loaded_qty, 0) > 0),
        'value', (SELECT round(sum(i.loaded_qty::numeric * coalesce(i.rate, 0)::numeric)) FROM public.order_items i WHERE i.order_id = o.id AND coalesce(i.loaded_qty, 0) > 0),
        'done', public.lwb_dtrip_done(o.id),
        'report', (SELECT jsonb_build_object('status', d.delivery_status, 'at', d.reported_at, 'cash', d.cash_reported, 'mode', d.payment_mode)
                   FROM public.lwb_delivery_reports d WHERE d.order_id = o.id),
        'reached_at', (SELECT r.at FROM public.lwb_driver_reached r WHERE r.order_id = o.id)
      ) ORDER BY x.n)
      FROM unnest(t.stops) WITH ORDINALITY x(id, n)
      JOIN public.orders o ON o.id = x.id
      LEFT JOIN LATERAL public.lwb_dtrip_party(o.customer_name) p ON true), '[]'::jsonb))
  FROM public.lwb_dtrip t WHERE t.id = p_trip
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_json(bigint) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_dtrip_godown()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT jsonb_build_object('lat', s.godown_lat, 'lng', s.godown_lng, 'radius_m', greatest(coalesce(s.godown_radius_m, 0), 300),
                            'address', s.godown_address)
  FROM public.lwb_tracking_settings s ORDER BY s.id LIMIT 1
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_godown() FROM PUBLIC, anon, authenticated;

-- Driver: my trip.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_my()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id bigint; v_last bigint;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Driver login only'; END IF;
  v_id := public.lwb_dtrip_ensure(auth.uid());
  IF v_id IS NULL THEN
    SELECT d.id INTO v_last FROM public.lwb_dtrip d WHERE d.driver_id = auth.uid() AND d.status = 'CLOSED'
      AND d.closed_at > now() - interval '12 hours' ORDER BY d.closed_at DESC LIMIT 1;
  END IF;
  RETURN jsonb_build_object('trip', public.lwb_dtrip_json(v_id), 'last', public.lwb_dtrip_json(v_last), 'godown', public.lwb_dtrip_godown());
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_my() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_my() TO authenticated;

-- Who can show the gate OTP: today's Gate Pass holder, Godown Manager, Sales Head, Admin.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_gate_ok()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(public.lwb_dtrip_role(auth.uid()) IN ('admin', 'manager', 'warehouse'), false)
      OR coalesce(public.lwb_gate_is_holder(auth.uid()), false)
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_gate_ok() FROM PUBLIC, anon, authenticated;

-- Office: every trip of a day (open trips of every driver are refreshed first).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_live(p_day date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_day date := coalesce(p_day, (now() AT TIME ZONE 'Asia/Kolkata')::date); u record;
BEGIN
  IF NOT public.lwb_dtrip_gate_ok() THEN RAISE EXCEPTION 'Admin, Sales Head or Godown Manager only'; END IF;
  IF v_day = (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
    FOR u IN SELECT p.id FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'driver' LOOP
      PERFORM public.lwb_dtrip_ensure(u.id);
    END LOOP;
  END IF;
  RETURN jsonb_build_object('day', v_day, 'godown', public.lwb_dtrip_godown(),
    'can_admin', public.lwb_dtrip_role(auth.uid()) = 'admin',
    'trips', coalesce((SELECT jsonb_agg(public.lwb_dtrip_json(t.id)
                ORDER BY CASE t.status WHEN 'STARTED' THEN 0 WHEN 'RETURNING' THEN 1 WHEN 'READY' THEN 2 ELSE 3 END, t.id DESC)
              FROM public.lwb_dtrip t
              WHERE t.status <> 'CANCELLED' AND (t.day = v_day OR (v_day = (now() AT TIME ZONE 'Asia/Kolkata')::date AND t.status IN ('READY','STARTED','RETURNING')))), '[]'::jsonb));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_live(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_live(date) TO authenticated;

-- Gate: show a 4-digit code (valid 30 min) for a READY trip.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_gate_code(p_trip bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE; v_code text := public.lwb_dtrip_code();
BEGIN
  -- Mohit (16 Dec): the gate person who sends the vehicle out gives the OTP (Admin / Sales Head as backup).
  IF NOT coalesce(public.lwb_gate_can(auth.uid()), false) THEN RAISE EXCEPTION 'Only today''s gate duty holder (or Sales Head / Admin) can give the trip OTP'; END IF;
  SELECT * INTO t FROM public.lwb_dtrip WHERE id = p_trip FOR UPDATE;
  IF t.id IS NULL OR t.status <> 'READY' THEN RAISE EXCEPTION 'This trip is not waiting at the gate'; END IF;
  UPDATE public.lwb_dtrip SET gate_hash = public.lwb_dtrip_hash(t.id, v_code), gate_at = now(), gate_by = auth.uid(), gate_tries = 0 WHERE id = t.id;
  RETURN jsonb_build_object('code', v_code, 'trip_no', 'T-' || t.id, 'valid_till', now() + interval '30 minutes');
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_gate_code(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_gate_code(bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_dtrip_mark_started(t public.lwb_dtrip, p_how text, p_lat double precision, p_lng double precision)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  UPDATE public.lwb_dtrip SET status = 'STARTED', started_at = now(), start_how = p_how, start_lat = p_lat, start_lng = p_lng,
    gate_hash = NULL, day = (now() AT TIME ZONE 'Asia/Kolkata')::date WHERE id = t.id;
  PERFORM public.lwb_dtrip_bell('TRIP_START', '🚚 ' || coalesce(t.driver_name, 'Driver') || ' started trip T-' || t.id,
    cardinality(t.stops) || ' stops · ' || coalesce(t.vehicle_no, '') || CASE WHEN p_how = 'ADMIN' THEN ' · started by Admin (no OTP)' ELSE ' · gate OTP ok' END);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_mark_started(public.lwb_dtrip, text, double precision, double precision) FROM PUBLIC, anon, authenticated;

-- Driver: start with the gate OTP.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_start(p_code text, p_lat double precision DEFAULT NULL, p_lng double precision DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Driver login only'; END IF;
  PERFORM public.lwb_dtrip_ensure(auth.uid());
  SELECT * INTO t FROM public.lwb_dtrip WHERE driver_id = auth.uid() AND status = 'READY' FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'No loaded trip waiting to start'; END IF;
  IF t.gate_hash IS NULL OR t.gate_at < now() - interval '30 minutes' THEN RAISE EXCEPTION 'Ask the gate for a new OTP'; END IF;
  IF t.gate_tries >= 5 THEN RAISE EXCEPTION 'Too many wrong OTPs. Ask the gate for a new OTP'; END IF;
  IF public.lwb_dtrip_hash(t.id, btrim(coalesce(p_code, ''))) <> t.gate_hash THEN
    UPDATE public.lwb_dtrip SET gate_tries = gate_tries + 1 WHERE id = t.id;
    RETURN jsonb_build_object('ok', false, 'error', 'Wrong OTP', 'left', 4 - t.gate_tries);
  END IF;
  PERFORM public.lwb_dtrip_mark_started(t, 'OTP', p_lat, p_lng);
  RETURN jsonb_build_object('ok', true, 'trip', public.lwb_dtrip_json(t.id));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_start(text, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_start(text, double precision, double precision) TO authenticated;

-- Admin backup: start / close a trip without OTP / GPS.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_admin(p_trip bigint, p_action text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Admin only'; END IF;
  SELECT * INTO t FROM public.lwb_dtrip WHERE id = p_trip FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Trip not found'; END IF;
  IF p_action = 'START' AND t.status = 'READY' THEN
    PERFORM public.lwb_dtrip_mark_started(t, 'ADMIN', NULL, NULL);
  ELSIF p_action = 'CLOSE' AND t.status IN ('STARTED', 'RETURNING') THEN
    UPDATE public.lwb_dtrip SET status = 'CLOSED', closed_at = now(), close_how = 'ADMIN' WHERE id = t.id;
  ELSE RAISE EXCEPTION 'Not possible now (trip is %)', t.status;
  END IF;
  RETURN public.lwb_dtrip_json(t.id);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_admin(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_admin(bigint, text) TO authenticated;

-- Close a trip + bell.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_closed_msg(t public.lwb_dtrip, p_how text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  UPDATE public.lwb_dtrip SET status = 'CLOSED', closed_at = now(), close_how = p_how WHERE id = t.id;
  PERFORM public.lwb_dtrip_bell('TRIP_BACK', '🏭 ' || coalesce(t.driver_name, 'Driver') || ' back at godown',
    'Trip T-' || t.id || ' closed · ' || cardinality(t.stops) || ' stops · '
    || CASE WHEN t.started_at IS NOT NULL THEN round(extract(epoch FROM now() - t.started_at) / 60) || ' min' ELSE '' END
    || CASE p_how WHEN 'GPS' THEN ' · vehicle GPS' WHEN 'PHONE' THEN ' · phone GPS' ELSE '' END);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_closed_msg(public.lwb_dtrip, text) FROM PUBLIC, anon, authenticated;

-- Driver: back at the godown (phone inside the godown circle; page calls it by itself).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_back(p_lat double precision, p_lng double precision)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE; g jsonb := public.lwb_dtrip_godown(); v_m int;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Driver login only'; END IF;
  PERFORM public.lwb_dtrip_ensure(auth.uid());
  SELECT * INTO t FROM public.lwb_dtrip WHERE driver_id = auth.uid() AND status = 'RETURNING' FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Deliver every stop first'; END IF;
  IF p_lat IS NULL OR g->>'lat' IS NULL THEN RAISE EXCEPTION 'Phone location not found'; END IF;
  v_m := round(public.lwb_geo_m(p_lat, p_lng, (g->>'lat')::float8, (g->>'lng')::float8));
  IF v_m > (g->>'radius_m')::int THEN
    RETURN jsonb_build_object('ok', false, 'away_m', v_m);
  END IF;
  PERFORM public.lwb_dtrip_closed_msg(t, 'PHONE');
  RETURN jsonb_build_object('ok', true, 'trip', public.lwb_dtrip_json(t.id));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_back(double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_back(double precision, double precision) TO authenticated;

-- Vehicle GPS says BACK_GODOWN: close that vehicle's trip when every stop is done (phone closed too).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_on_gps_back()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE; v_all boolean;
BEGIN
  IF NEW.kind <> 'BACK_GODOWN' OR NEW.vehicle_key IS NULL THEN RETURN NULL; END IF;
  BEGIN
    FOR t IN SELECT * FROM public.lwb_dtrip WHERE vehicle_key = NEW.vehicle_key AND status IN ('STARTED','RETURNING') LOOP
      SELECT bool_and(public.lwb_dtrip_done(x)) INTO v_all FROM unnest(t.stops) x;
      IF t.status = 'RETURNING' OR coalesce(v_all, true) THEN PERFORM public.lwb_dtrip_closed_msg(t, 'GPS'); END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'lwb_dtrip_on_gps_back: %', SQLERRM;
  END;
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_on_gps_back() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_dtrip_on_gps_back ON public.lwb_gps_events;
CREATE TRIGGER trg_lwb_dtrip_on_gps_back AFTER INSERT ON public.lwb_gps_events
  FOR EACH ROW EXECUTE FUNCTION public.lwb_dtrip_on_gps_back();

COMMIT;
NOTIFY pgrst, 'reload schema';

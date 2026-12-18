-- Driver trip v2 (Mohit, 18 Dec 2026).
-- Mohit: "गेट से निकलते समय OTP, रास्ते की ट्रैकिंग, पहली बार 'पहुँच गया' से पार्टी की लोकेशन, अगली बार रास्ता,
--         ड्राइवर को कौन सा माल दिया वो दिखे, फ़ोटो से वेरीफाई, अगली ट्रिप भी दिखे."
-- Gate OTP, map, turn-by-turn and 📍 Reached already exist (lwb_driver_trip_setup.sql, 16 Dec). This file adds:
--
--   1. Old trips close by themselves: a trip still STARTED / RETURNING from an earlier day (started 6+ hours ago)
--      is closed as DAY_END when the driver's next trip is worked out, with a bell to the office listing the stops
--      that got no delivery entry. On 18 Dec three trips of 16 Dec were still "on the road", so those drivers could
--      never get a new trip.
--   2. Load check before the gate OTP: the driver sees every SKU loaded for every party, ticks "checked" and takes a
--      photo of the loaded vehicle (lwb_dtrip.load_photo / load_ok_at; lwb_dtrip_load_check). The gate and the office
--      see the photo. Photo in the private bucket lwb-delivery-pod, folder <driver id>/trip-<trip id>/.
--   3. Goods per stop for the driver (lwb_dtrip_goods): next stop card shows what to give there.
--   4. Shop photo (POD) upload fixed: the upload rule now checks through a SECURITY DEFINER function
--      (lwb_driver_can_upload_pod), like the payment photo. The old rule read dispatch_assignments / orders as the
--      driver, and the driver guard (lwb_driver_disallow_other_modules) hides those tables from a driver, so every
--      POD upload was refused ("row-level security"). That is why the photo was made optional on 27 Oct.
--   5. Party locations: every pin change is written to lwb_party_pin_log (who, how: DRIVER / OFFICE / RESET).
--      lwb_party_pins() lists every party with its pin state and drivers' Reached points far (> 500 m) from the pin;
--      lwb_party_pin_reset(id) clears a wrong pin (next Reached at the shop pins it again);
--      lwb_party_pin_move(id, lat, lng) sets it (e.g. to the driver's Reached point). Admin / Sales Head.
--   6. First time at a party the driver's 📍 Reached also asks for a shop photo + landmark (lwb_dtrip_shop_save,
--      lwb_customer_master.shop_photo (board) / shop_photo2 (front) / landmark); the next driver sees them on the stop card.
--      Trip JSON far_m per stop = a driver's Reached far (> 500 m) from the saved pin: the driver sees 📍 Check.
--   7. Money and return per stop in the trip JSON (cash, UPI/bank/cheque, office received, return cases / Rs), for
--      the driver's "Cash in vehicle" card and the office's cash-with-drivers totals.
--
-- Also defined here: lwb_dtrip_ensure, lwb_dtrip_json (run this file again after lwb_driver_trip_setup.sql or
-- lwb_driver_trip_fixes_setup.sql). Safe to run again. Nothing in orders, stock, payments or Tally changes.
SET lock_timeout = '20s';
BEGIN;

ALTER TABLE public.lwb_dtrip ADD COLUMN IF NOT EXISTS load_photo text;
ALTER TABLE public.lwb_dtrip ADD COLUMN IF NOT EXISTS load_ok_at timestamptz;
-- 6. Shop photo + landmark saved by the driver the first time at a party (Mohit, 18 Dec 2026).
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS shop_photo text;
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS landmark text;
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS shop_photo2 text;   -- shop front (shop_photo = shop board)

-- 1. Open trip of a driver; old trips from an earlier day close first (DAY_END).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_ensure(p_driver uuid)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE u record; t public.lwb_dtrip%ROWTYPE; ids uuid[]; v_veh text; v_all boolean; v_left int;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  SELECT p.id, p.full_name, p.mobile INTO u FROM public.user_profiles p
  WHERE p.id = p_driver AND p.active = true AND lower(btrim(p.role)) = 'driver';
  IF u.id IS NULL THEN RETURN NULL; END IF;
  -- One call per driver at a time (no duplicate key when two screens refresh together).
  PERFORM pg_advisory_xact_lock(hashtextextended('lwb_dtrip_ensure:' || p_driver::text, 0));

  -- v2 (18 Dec 2026): a trip left on the road from an earlier day closes by itself.
  FOR t IN SELECT * FROM public.lwb_dtrip d WHERE d.driver_id = p_driver AND d.status IN ('STARTED', 'RETURNING')
             AND (coalesce(d.started_at, d.created_at) AT TIME ZONE 'Asia/Kolkata')::date < v_today
             AND coalesce(d.started_at, d.created_at) < now() - interval '6 hours' LOOP
    SELECT count(*) INTO v_left FROM unnest(t.stops) x WHERE NOT public.lwb_dtrip_done(x);
    UPDATE public.lwb_dtrip SET status = 'CLOSED', closed_at = now(), close_how = 'DAY_END' WHERE id = t.id;
    PERFORM public.lwb_dtrip_bell('TRIP_AUTO_CLOSE', '🕛 Trip T-' || t.id || ' of ' || coalesce(t.driver_name, 'driver') || ' closed (day over)',
      'Started ' || to_char(t.started_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon HH12:MI AM') || ' · ' || coalesce(t.vehicle_no, '')
      || CASE WHEN v_left > 0 THEN ' · ' || v_left || ' of ' || cardinality(t.stops) || ' stops have no delivery entry: mark them Delivered or ask the driver'
              ELSE ' · every stop delivered, driver did not come back inside the godown circle' END);
  END LOOP;
  t := NULL;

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
      -- New load on the vehicle: the goods changed, so the load check is asked again.
      UPDATE public.lwb_dtrip SET stops = public.lwb_dtrip_sort(ids), vehicle_no = v_veh,
        vehicle_key = nullif(upper(regexp_replace(coalesce(v_veh, ''), '[^A-Za-z0-9]', '', 'g')), ''),
        day = v_today, load_ok_at = CASE WHEN ids <@ t.stops THEN t.load_ok_at END
      WHERE id = t.id;
    END IF;
    RETURN t.id;
  END IF;

  IF t.status = 'STARTED' THEN
    -- A stop whose PO left the vehicle (cancelled / returned / back to loading) also counts as finished.
    SELECT bool_and(public.lwb_dtrip_done(x) OR NOT EXISTS (
             SELECT 1 FROM public.orders o WHERE o.id = x
               AND lower(btrim(coalesce(o.status::text, ''))) IN ('loaded', 'invoiced', 'dispatched')))
      INTO v_all FROM unnest(t.stops) x;
    IF coalesce(v_all, true) THEN
      UPDATE public.lwb_dtrip SET status = 'RETURNING', returning_at = now() WHERE id = t.id;
      PERFORM public.lwb_dtrip_bell('TRIP_RETURN', '🏠 ' || coalesce(t.driver_name, 'Driver') || ' going back to godown',
        'Trip T-' || t.id || ' · all ' || cardinality(t.stops) || ' stops done · ' || coalesce(t.vehicle_no, ''));
    END IF;
  END IF;
  RETURN t.id;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_ensure(uuid) FROM PUBLIC, anon, authenticated;

-- Trip as JSON: + load check (photo path, time).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_json(p_trip bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT jsonb_build_object(
    'id', t.id, 'trip_no', 'T-' || t.id, 'day', t.day, 'status', t.status,
    'driver_id', t.driver_id, 'driver_name', t.driver_name, 'vehicle_no', t.vehicle_no,
    'started_at', t.started_at, 'start_how', t.start_how, 'returning_at', t.returning_at,
    'closed_at', t.closed_at, 'close_how', t.close_how,
    'load_ok_at', t.load_ok_at, 'load_photo', t.load_photo,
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
        'reached_at', (SELECT r.at FROM public.lwb_driver_reached r WHERE r.order_id = o.id),
        -- 6 / 7 (below): shop photo + landmark of the party, money taken and return at this stop.
        'landmark', (SELECT c.landmark FROM public.lwb_customer_master c WHERE lower(btrim(c.customer_name)) = lower(btrim(o.customer_name))
                     AND c.landmark IS NOT NULL ORDER BY c.customer_code LIMIT 1),
        'shop_photo', (SELECT c.shop_photo FROM public.lwb_customer_master c WHERE lower(btrim(c.customer_name)) = lower(btrim(o.customer_name))
                       AND c.shop_photo IS NOT NULL ORDER BY c.customer_code LIMIT 1),
        'shop_photo2', (SELECT c.shop_photo2 FROM public.lwb_customer_master c WHERE lower(btrim(c.customer_name)) = lower(btrim(o.customer_name))
                        AND c.shop_photo2 IS NOT NULL ORDER BY c.customer_code LIMIT 1),
        -- 📍 Check: a driver pressed Reached more than 500 m from the saved pin (after the pin was last set).
        'far_m', (SELECT max(r.far_m) FROM public.lwb_driver_reached r
                  WHERE lower(btrim(r.party_name)) = lower(btrim(o.customer_name)) AND r.far_m IS NOT NULL
                    AND r.at > coalesce((SELECT max(c.geo_set_at) FROM public.lwb_customer_master c
                                         WHERE lower(btrim(c.customer_name)) = lower(btrim(o.customer_name))), '-infinity'::timestamptz)),
        -- Money hidden while the secret payment-hide switch is ON (lwb_pay_hide_setup.sql).
        'money', (SELECT jsonb_build_object(
                    'cash', coalesce(d.cash_amount, CASE WHEN d.payment_mode = 'CASH' THEN d.cash_reported ELSE 0 END, 0),
                    'online', coalesce(d.online_amount, CASE WHEN d.payment_mode IN ('UPI','BANK','CHEQUE') THEN d.cash_reported ELSE 0 END, 0),
                    'online_mode', coalesce(d.online_mode, CASE WHEN d.payment_mode IN ('UPI','BANK','CHEQUE') THEN d.payment_mode END),
                    'office_received', coalesce(d.office_received, false))
                  FROM public.lwb_delivery_reports d WHERE d.order_id = o.id AND NOT public.lwb_pay_hidden()),
        'ret', (SELECT jsonb_build_object('cases', round(sum(ri.qty_cases), 2), 'amount', round(sum(ri.return_amount)))
                FROM public.lwb_driver_delivery_returns rr JOIN public.lwb_driver_delivery_return_items ri ON ri.return_id = rr.id
                WHERE rr.order_id = o.id AND rr.status <> 'REJECTED' HAVING count(*) > 0)
      ) ORDER BY x.n)
      FROM unnest(t.stops) WITH ORDINALITY x(id, n)
      JOIN public.orders o ON o.id = x.id
      LEFT JOIN LATERAL public.lwb_dtrip_party(o.customer_name) p ON true), '[]'::jsonb))
  FROM public.lwb_dtrip t WHERE t.id = p_trip
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_json(bigint) FROM PUBLIC, anon, authenticated;

-- 3. Goods of the driver's open trip, per stop (SKU + loaded cases).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_goods()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Driver login only'; END IF;
  SELECT * INTO t FROM public.lwb_dtrip d WHERE d.driver_id = auth.uid() AND d.status IN ('READY', 'STARTED', 'RETURNING') LIMIT 1;
  IF t.id IS NULL THEN RETURN jsonb_build_object('trip_id', NULL, 'stops', '[]'::jsonb); END IF;
  RETURN jsonb_build_object('trip_id', t.id, 'stops', coalesce((
    SELECT jsonb_agg(jsonb_build_object('order_id', x.id, 'items', coalesce((
        SELECT jsonb_agg(jsonb_build_object('sku', i.sku_name, 'cases', i.loaded_qty) ORDER BY i.sku_name)
        FROM public.order_items i WHERE i.order_id = x.id AND coalesce(i.loaded_qty, 0) > 0), '[]'::jsonb)) ORDER BY x.n)
    FROM unnest(t.stops) WITH ORDINALITY x(id, n)), '[]'::jsonb));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_goods() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_goods() TO authenticated;

-- 2. Load check: driver's photo of the loaded vehicle (uploaded first to <driver id>/trip-<id>/load-*.jpg).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_can_upload(p_folder text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT p_folder ~ '^trip-[0-9]{1,18}$' AND EXISTS (
    SELECT 1 FROM public.lwb_dtrip d WHERE d.id = substr(p_folder, 6)::bigint AND d.driver_id = auth.uid()
      AND d.status IN ('READY', 'STARTED')
      AND public.lwb_dtrip_role(auth.uid()) = 'driver')
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_can_upload(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_can_upload(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_dtrip_load_check(p_photo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Driver login only'; END IF;
  SELECT * INTO t FROM public.lwb_dtrip d WHERE d.driver_id = auth.uid() AND d.status = 'READY' FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'No loaded trip waiting at the gate'; END IF;
  IF coalesce(p_photo, '') !~ ('^' || auth.uid()::text || '/trip-' || t.id || '/load-[A-Za-z0-9_-]{6,80}\.(jpg|png|webp)$') THEN
    RAISE EXCEPTION 'Take the photo of the loaded vehicle again';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'lwb-delivery-pod' AND o.name = p_photo) THEN
    RAISE EXCEPTION 'The photo was not uploaded. Take it again';
  END IF;
  UPDATE public.lwb_dtrip SET load_photo = p_photo, load_ok_at = now() WHERE id = t.id;
  RETURN public.lwb_dtrip_json(t.id);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_load_check(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_load_check(text) TO authenticated;

-- 4. POD (shop photo) upload rule through a SECURITY DEFINER check (same pattern as the payment photo).
CREATE OR REPLACE FUNCTION public.lwb_driver_can_upload_pod(p_order text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles p
    JOIN public.dispatch_assignments a ON public.lwb_driver_phone_matches(p.mobile, a.driver_mobile)
    JOIN public.orders o ON o.id = a.order_id
    WHERE p.id = auth.uid() AND p.active = true AND lower(btrim(p.role)) = 'driver'
      AND o.id::text = p_order
      AND lower(btrim(coalesce(o.status::text, ''))) IN ('loaded', 'invoiced', 'dispatched'))
$fn$;
REVOKE ALL ON FUNCTION public.lwb_driver_can_upload_pod(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_driver_can_upload_pod(text) TO authenticated;

-- 5. Party pin log (who / how / when every party location changed).
CREATE TABLE IF NOT EXISTS public.lwb_party_pin_log (
  id bigserial PRIMARY KEY,
  customer_id uuid NOT NULL,
  party text,
  old_lat double precision, old_lng double precision,
  lat double precision, lng double precision,
  how text NOT NULL,
  by_id uuid,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_party_pin_log_cust_idx ON public.lwb_party_pin_log (customer_id, at DESC);
ALTER TABLE public.lwb_party_pin_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_party_pin_log FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_pin_log_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_dtrip_role(auth.uid());
BEGIN
  INSERT INTO public.lwb_party_pin_log (customer_id, party, old_lat, old_lng, lat, lng, how, by_id)
  VALUES (NEW.id, NEW.customer_name, OLD.geo_lat, OLD.geo_lng, NEW.geo_lat, NEW.geo_lng,
          CASE WHEN NEW.geo_lat IS NULL THEN 'RESET' WHEN v_role = 'driver' THEN 'DRIVER' WHEN v_role IS NULL THEN 'SYSTEM' ELSE 'OFFICE' END,
          auth.uid());
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;   -- the log never stops a party save
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_pin_log_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_party_pin_log ON public.lwb_customer_master;
CREATE TRIGGER trg_lwb_party_pin_log AFTER UPDATE OF geo_lat, geo_lng ON public.lwb_customer_master
  FOR EACH ROW WHEN (OLD.geo_lat IS DISTINCT FROM NEW.geo_lat OR OLD.geo_lng IS DISTINCT FROM NEW.geo_lng)
  EXECUTE FUNCTION public.lwb_party_pin_log_trg();

CREATE OR REPLACE FUNCTION public.lwb_party_pin_can(p_edit boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(public.lwb_dtrip_role(auth.uid()) = ANY (CASE WHEN p_edit THEN ARRAY['admin', 'manager'] ELSE ARRAY['admin', 'manager', 'warehouse'] END), false)
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_pin_can(boolean) FROM PUBLIC, anon, authenticated;

-- Every active party: pin, who / how it was set, orders in the last 30 days, a driver's Reached point far from the pin.
CREATE OR REPLACE FUNCTION public.lwb_party_pins()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_party_pin_can(false) THEN RAISE EXCEPTION 'Admin, Sales Head or Godown Manager only'; END IF;
  RETURN jsonb_build_object(
    'can_edit', public.lwb_party_pin_can(true),
    'godown', public.lwb_dtrip_godown(),
    'parties', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'party', c.customer_name, 'city', c.city, 'area', c.area, 'address', c.billing_address,
        'lat', c.geo_lat, 'lng', c.geo_lng, 'set_at', c.geo_set_at,
        'how', lg.how, 'by', lg.by_name,
        'orders_30d', (SELECT count(*) FROM public.orders o WHERE lower(btrim(o.customer_name)) = lower(btrim(c.customer_name))
                         AND o.order_date > current_date - 30),
        'far', (SELECT jsonb_build_object('lat', r.lat, 'lng', r.lng, 'at', r.at, 'far_m', r.far_m, 'driver', dp.full_name)
                FROM public.lwb_driver_reached r LEFT JOIN public.user_profiles dp ON dp.id = r.driver_id
                WHERE lower(btrim(r.party_name)) = lower(btrim(c.customer_name)) AND r.far_m IS NOT NULL
                  AND c.geo_lat IS NOT NULL AND r.at > coalesce(c.geo_set_at, '-infinity'::timestamptz)
                ORDER BY r.at DESC LIMIT 1)
      ) ORDER BY c.customer_name)
      FROM public.lwb_customer_master c
      LEFT JOIN LATERAL (SELECT l.how, up.full_name AS by_name FROM public.lwb_party_pin_log l
                         LEFT JOIN public.user_profiles up ON up.id = l.by_id
                         WHERE l.customer_id = c.id ORDER BY l.at DESC LIMIT 1) lg ON true
      WHERE coalesce(c.is_active, true) AND c.merged_into IS NULL), '[]'::jsonb));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_pins() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_pins() TO authenticated;

-- Clear a wrong pin: the next 📍 Reached at the shop saves it again.
CREATE OR REPLACE FUNCTION public.lwb_party_pin_reset(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_party_pin_can(true) THEN RAISE EXCEPTION 'Admin or Sales Head only'; END IF;
  UPDATE public.lwb_customer_master SET geo_lat = NULL, geo_lng = NULL, geo_set_at = NULL WHERE id = p_id AND geo_lat IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'This party has no location saved'; END IF;
  RETURN jsonb_build_object('ok', true);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_pin_reset(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_pin_reset(uuid) TO authenticated;

-- Set / move a pin (office). Never inside the godown circle.
CREATE OR REPLACE FUNCTION public.lwb_party_pin_move(p_id uuid, p_lat double precision, p_lng double precision)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE g jsonb := public.lwb_dtrip_godown();
BEGIN
  IF NOT public.lwb_party_pin_can(true) THEN RAISE EXCEPTION 'Admin or Sales Head only'; END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180
     OR (abs(p_lat) < 0.001 AND abs(p_lng) < 0.001) THEN RAISE EXCEPTION 'Invalid location'; END IF;
  IF g->>'lat' IS NOT NULL AND public.lwb_geo_m(p_lat, p_lng, (g->>'lat')::double precision, (g->>'lng')::double precision)
       <= coalesce((g->>'radius_m')::int, 300) THEN
    RAISE EXCEPTION 'This point is inside the godown circle, not at the shop';
  END IF;
  UPDATE public.lwb_customer_master SET geo_lat = p_lat, geo_lng = p_lng, geo_set_at = now() WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Party not found'; END IF;
  RETURN jsonb_build_object('ok', true);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_pin_move(uuid, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_pin_move(uuid, double precision, double precision) TO authenticated;

-- 6. First time at a party (no shop photo / landmark yet): the driver's 📍 Reached also saves a shop photo and a
--    landmark. Only empty fields are filled; the office keeps what is already saved. Photo: <driver>/trip-<id>/shop-*.jpg.
DROP FUNCTION IF EXISTS public.lwb_dtrip_shop_save(uuid, text, text);
CREATE OR REPLACE FUNCTION public.lwb_dtrip_shop_save(p_order_id uuid, p_photo text, p_landmark text, p_photo2 text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_party text; v_lm text := nullif(btrim(coalesce(p_landmark, '')), ''); n int;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Only the driver can save the shop'; END IF;
  IF (p_photo IS NOT NULL AND p_photo !~ ('^' || auth.uid()::text || '/trip-[0-9]{1,18}/shop-[a-z0-9]{6,20}\.jpg$'))
     OR (p_photo2 IS NOT NULL AND p_photo2 !~ ('^' || auth.uid()::text || '/trip-[0-9]{1,18}/shop-[a-z0-9]{6,20}\.jpg$')) THEN
    RAISE EXCEPTION 'Wrong photo';
  END IF;
  IF length(v_lm) > 120 THEN RAISE EXCEPTION 'Landmark: up to 120 letters'; END IF;
  IF p_photo IS NULL AND p_photo2 IS NULL AND v_lm IS NULL THEN RETURN jsonb_build_object('ok', true, 'saved', 0); END IF;
  SELECT o.customer_name INTO v_party FROM public.lwb_dtrip d JOIN public.orders o ON o.id = p_order_id
   WHERE d.driver_id = auth.uid() AND d.status IN ('READY', 'STARTED', 'RETURNING') AND p_order_id = ANY (d.stops) LIMIT 1;
  IF v_party IS NULL THEN RAISE EXCEPTION 'This order is not on your trip'; END IF;
  UPDATE public.lwb_customer_master c
     SET shop_photo = coalesce(c.shop_photo, p_photo), shop_photo2 = coalesce(c.shop_photo2, p_photo2), landmark = coalesce(c.landmark, v_lm)
   WHERE lower(btrim(c.customer_name)) = lower(btrim(v_party))
     AND ((c.shop_photo IS NULL AND p_photo IS NOT NULL) OR (c.shop_photo2 IS NULL AND p_photo2 IS NOT NULL) OR (c.landmark IS NULL AND v_lm IS NOT NULL));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'saved', n);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_shop_save(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_shop_save(uuid, text, text, text) TO authenticated;

COMMIT;

-- Storage rules (own small transaction: short lock on storage.objects).
BEGIN;
DROP POLICY IF EXISTS lwb_delivery_pod_upload ON storage.objects;
CREATE POLICY lwb_delivery_pod_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'lwb-delivery-pod'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND storage.filename(name) NOT LIKE 'upi-%'
    AND public.lwb_driver_can_upload_pod((storage.foldername(name))[2]));
DROP POLICY IF EXISTS lwb_dtrip_load_photo_upload ON storage.objects;
CREATE POLICY lwb_dtrip_load_photo_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'lwb-delivery-pod'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (storage.filename(name) LIKE 'load-%' OR storage.filename(name) LIKE 'shop-%')
    AND public.lwb_dtrip_can_upload((storage.foldername(name))[2]));
COMMIT;
NOTIFY pgrst, 'reload schema';

-- Driver "📍 Reached" button (Mohit, 10 Dec 2026).
-- Mohit: driver taps "पहुँच गया" at the party; his phone GPS is saved, and a party with no location
-- gets pinned from it, so next time the vehicle GPS knows by itself when the party is reached.
--
--   * lwb_driver_reached(order, lat, lng, accuracy): driver only, and only for an order in his own
--     delivery list. Saves the tap (lwb_driver_reached). Once per order (a second tap updates it).
--   * Party has no pin and the phone fix is good (accuracy 150 m or better): the pin is set from it.
--     Party already pinned: the pin is NOT changed; if the tap is more than 500 m away it is marked "far".
--   * Adds a REACHED_PARTY trip event (if GPS did not already see it) for Reports > Deliveries, and a
--     bell to Admin, Sales Head and Godown Manager (no siren for Admin).
--   * lwb_driver_my_reached(): the driver's taps of the last 3 days (to show "Reached 11:20" on the card).
-- Needs lwb_gps_trip_events_setup.sql. Only lwb_driver_reached, lwb_customer_master (empty pins only),
-- lwb_gps_events and erp_notifications are written. Safe to run again.
BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_driver_reached (
  order_id uuid PRIMARY KEY,
  driver_id uuid NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  accuracy_m numeric,
  party_name text,
  vehicle_key text,
  pinned boolean NOT NULL DEFAULT false,
  far_m int
);
CREATE INDEX IF NOT EXISTS lwb_driver_reached_at_idx ON public.lwb_driver_reached (at);
ALTER TABLE public.lwb_driver_reached ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_driver_reached FROM PUBLIC, anon, authenticated;

ALTER TABLE public.lwb_gps_events ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'gps';

CREATE OR REPLACE FUNCTION public.lwb_driver_reached(p_order_id uuid, p_lat double precision, p_lng double precision, p_accuracy numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  v_role text; o jsonb; v_party text; v_order_no text; k text;
  c record; v_pin boolean := false; v_far int; s public.lwb_gps_vstate%ROWTYPE; v_round timestamptz;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Only the driver can mark Reached'; END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180
     OR (abs(p_lat) < 0.001 AND abs(p_lng) < 0.001) THEN
    RAISE EXCEPTION 'Phone location not found. Turn on location and try again.';
  END IF;
  SELECT x INTO o FROM public.lwb_driver_list_delivery_orders() x WHERE (x->>'order_id')::uuid = p_order_id LIMIT 1;
  IF o IS NULL THEN RAISE EXCEPTION 'This order is not in your delivery list'; END IF;
  v_party := o->>'party_name'; v_order_no := o->>'order_no';
  k := nullif(upper(regexp_replace(coalesce(o->>'vehicle_no',''), '[^A-Za-z0-9]', '', 'g')), '');

  -- Party pin: set it only when the party has none and the phone fix is good.
  SELECT cc.customer_code, cc.geo_lat, cc.geo_lng INTO c FROM public.lwb_customer_master cc
  WHERE lower(btrim(cc.customer_name)) = lower(btrim(v_party))
  ORDER BY cc.geo_lat IS NULL, cc.customer_code LIMIT 1;
  IF c.customer_code IS NOT NULL THEN
    IF c.geo_lat IS NULL AND coalesce(p_accuracy, 0) <= 150 THEN
      UPDATE public.lwb_customer_master SET geo_lat = p_lat, geo_lng = p_lng, geo_set_at = now()
      WHERE customer_code = c.customer_code AND geo_lat IS NULL;
      v_pin := FOUND;
    ELSIF c.geo_lat IS NOT NULL THEN
      v_far := round(public.lwb_geo_m(p_lat, p_lng, c.geo_lat, c.geo_lng));
      IF v_far <= 500 THEN v_far := NULL; END IF;
    END IF;
  END IF;

  INSERT INTO public.lwb_driver_reached (order_id, driver_id, at, lat, lng, accuracy_m, party_name, vehicle_key, pinned, far_m)
  VALUES (p_order_id, auth.uid(), now(), p_lat, p_lng, p_accuracy, v_party, k, v_pin, v_far)
  ON CONFLICT (order_id) DO UPDATE SET at = now(), lat = EXCLUDED.lat, lng = EXCLUDED.lng, accuracy_m = EXCLUDED.accuracy_m,
    pinned = public.lwb_driver_reached.pinned OR EXCLUDED.pinned, far_m = EXCLUDED.far_m;

  -- Trip event for Reports > Deliveries (only if GPS did not see it today).
  IF k IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_gps_events e WHERE e.vehicle_key = k AND e.kind = 'REACHED_PARTY'
       AND e.order_no = v_order_no AND e.at >= ((now() AT TIME ZONE 'Asia/Kolkata')::date::timestamp AT TIME ZONE 'Asia/Kolkata')) THEN
    SELECT * INTO s FROM public.lwb_gps_vstate WHERE vehicle_key = k;
    v_round := CASE WHEN s.phase = 'out' THEN s.round_from END;
    INSERT INTO public.lwb_gps_events (vehicle_key, at, kind, order_no, party_name, minutes, round_from, lat, lng, source)
    VALUES (k, now(), 'REACHED_PARTY', v_order_no, v_party,
            CASE WHEN v_round IS NOT NULL THEN round(extract(epoch FROM (now() - v_round)) / 60) END, v_round, p_lat, p_lng, 'driver');
    PERFORM public.lwb_gps_bell('GPS_REACHED', '📍 ' || coalesce(k, 'Driver') || ' reached ' || v_party,
      coalesce(v_order_no, '') || ' · ' || v_party || ' · driver tapped Reached at ' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM')
      || CASE WHEN v_pin THEN ' · party location saved' WHEN v_far IS NOT NULL THEN ' · ' || v_far || ' m away from the party pin' ELSE '' END);
  END IF;
  RETURN jsonb_build_object('ok', true, 'pinned', v_pin, 'far_m', v_far, 'at', now());
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_driver_reached(uuid, double precision, double precision, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_driver_reached(uuid, double precision, double precision, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_driver_my_reached()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', r.order_id, 'at', r.at, 'pinned', r.pinned)), '[]'::jsonb)
  FROM public.lwb_driver_reached r
  WHERE r.driver_id = auth.uid() AND r.at > now() - interval '3 days';
$fn$;
REVOKE ALL ON FUNCTION public.lwb_driver_my_reached() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_driver_my_reached() TO authenticated;

COMMIT;

SELECT 'driver reached function' AS item,
  to_regprocedure('public.lwb_driver_reached(uuid,double precision,double precision,numeric)') IS NOT NULL AS ok;

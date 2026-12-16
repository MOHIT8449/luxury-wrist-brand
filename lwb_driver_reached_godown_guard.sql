-- 📍 Reached: never at the godown (Mohit, 16 Dec 2026).
-- Two parties got the GODOWN as their shop pin today: their driver tapped Reached while still at the
-- godown, and the first Reached tap pins a party that has no location. The next trip would then
-- navigate the driver back to the godown.
--
--   * lwb_driver_reached: a tap inside the godown circle (lwb_dtrip_godown radius, at least 300 m)
--     is refused with a plain message. Everything else is the same as lwb_driver_reached_setup.sql.
--   * Clears party pins that sit inside the godown circle (they are wrong), so the next real Reached
--     at the shop saves the right location.
-- Writes only lwb_customer_master geo_lat / geo_lng / geo_set_at of those rows. Safe to run again.
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_driver_reached(p_order_id uuid, p_lat double precision, p_lng double precision, p_accuracy numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_role text; o jsonb; v_party text; v_order_no text; k text; g jsonb;
  c record; v_pin boolean := false; v_far int; s public.lwb_gps_vstate%ROWTYPE; v_round timestamptz;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Only the driver can mark Reached'; END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180
     OR (abs(p_lat) < 0.001 AND abs(p_lng) < 0.001) THEN
    RAISE EXCEPTION 'Phone location not found. Turn on location and try again.';
  END IF;
  -- Still at the godown: not a party visit, and it must never become the party's pin.
  g := public.lwb_dtrip_godown();
  IF g->>'lat' IS NOT NULL AND public.lwb_geo_m(p_lat, p_lng, (g->>'lat')::double precision, (g->>'lng')::double precision)
       <= coalesce((g->>'radius_m')::int, 300) THEN
    RAISE EXCEPTION 'You are still at the godown. Press Reached when you are at the shop.';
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
END $function$;

REVOKE ALL ON FUNCTION public.lwb_driver_reached(uuid, double precision, double precision, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_driver_reached(uuid, double precision, double precision, numeric) TO authenticated;

-- Wrong pins: party location inside the godown circle.
UPDATE public.lwb_customer_master c SET geo_lat = NULL, geo_lng = NULL, geo_set_at = NULL
FROM (SELECT public.lwb_dtrip_godown() g) x
WHERE c.geo_lat IS NOT NULL AND x.g->>'lat' IS NOT NULL
  AND public.lwb_geo_m(c.geo_lat, c.geo_lng, (x.g->>'lat')::double precision, (x.g->>'lng')::double precision)
      <= coalesce((x.g->>'radius_m')::int, 300);

COMMIT;

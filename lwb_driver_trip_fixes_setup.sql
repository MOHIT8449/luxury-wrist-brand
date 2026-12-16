-- LUXURY WRIST BRAND ERP — Driver trip fixes from the bug check (16 Dec 2026).
--
-- lwb_dtrip_ensure (opens / updates a driver's trip) gets two fixes:
-- 1. Two screens at once (driver phone + office Live Trips, or two office screens) could both try to
--    open the same trip. The second hit the one-open-trip-per-driver index (lwb_dtrip_open_one) and
--    Live Trips showed a "duplicate key" error. Now one call per driver runs at a time
--    (transaction advisory lock on the driver), so the second one finds the trip the first opened.
-- 2. A started trip waited for every stop to be delivered. A stop whose PO was taken off the vehicle
--    (cancelled, returned, back to loading) never got a delivery report, so the trip stayed "on road"
--    and the driver could not get a new trip until Admin closed it. Now a stop also counts as finished
--    when its PO is no longer loaded / invoiced / dispatched.
--
-- NOTE: lwb_driver_trip_setup.sql defines lwb_dtrip_ensure. If it is run again, run this file after it.
-- No data is changed.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_dtrip_ensure(p_driver uuid)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE u record; t public.lwb_dtrip%ROWTYPE; ids uuid[]; v_veh text; v_all boolean;
BEGIN
  SELECT p.id, p.full_name, p.mobile INTO u FROM public.user_profiles p
  WHERE p.id = p_driver AND p.active = true AND lower(btrim(p.role)) = 'driver';
  IF u.id IS NULL THEN RETURN NULL; END IF;
  -- Bug check fix: one call per driver at a time (no duplicate key when two screens refresh together).
  PERFORM pg_advisory_xact_lock(hashtextextended('lwb_dtrip_ensure:' || p_driver::text, 0));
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
    -- Bug check fix: a stop whose PO left the vehicle (cancelled / returned / back to loading) also counts as finished.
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

COMMIT;
NOTIFY pgrst, 'reload schema';

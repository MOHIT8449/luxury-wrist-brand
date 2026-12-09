-- GPS Vehicles (Reflect Tracker) — Mohit, 9 Dec 2026.
-- The vehicle GPS company (Reflect Tracker, app1.multitrackvts.com) gives live positions by an API token.
-- The token is a Cloudflare Pages secret (REFLECT_GPS_TOKEN); the page calls /api/gps on our own domain,
-- which asks this function (with the user's login) whether the user may see the GPS map, then fetches.
-- Who: Admin, Sales Head, Godown Manager only (real role, page overrides do not grant it). Mohit 9 Dec: nobody else, nowhere else.

CREATE OR REPLACE FUNCTION public.lwb_gps_can_view()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT jsonb_build_object(
    'ok', coalesce(lower(btrim(p.role)) IN ('admin','manager','warehouse'), false),
    'role', lower(btrim(p.role)))
  FROM public.user_profiles p
  WHERE p.id = auth.uid() AND p.active IS TRUE
  UNION ALL SELECT jsonb_build_object('ok', false, 'role', null)
  LIMIT 1;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_gps_can_view() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gps_can_view() TO authenticated;

-- Vehicle Master numbers for matching GPS device names to our vehicles (same roles).
CREATE OR REPLACE FUNCTION public.lwb_gps_vehicles()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v jsonb;
BEGIN
  IF NOT coalesce((public.lwb_gps_can_view()->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'GPS Vehicles is only for Admin, Sales Head and Godown Manager';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'vehicle_no', x.vehicle_no, 'vehicle_type', x.vehicle_type, 'ownership', x.ownership,
      'driver_name', d.driver_name, 'driver_mobile', d.mobile) ORDER BY x.vehicle_no), '[]'::jsonb)
  INTO v
  FROM public.lwb_vehicles x
  LEFT JOIN LATERAL (SELECT dr.driver_name, dr.mobile FROM public.lwb_drivers dr
                     WHERE dr.default_vehicle_id = x.id AND dr.is_active ORDER BY dr.updated_at DESC NULLS LAST LIMIT 1) d ON true
  WHERE x.is_active;
  RETURN v;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gps_vehicles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gps_vehicles() TO authenticated;

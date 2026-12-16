-- Order popup live map: driver's phone location (Mohit, 16 Dec 2026).
-- The popup map showed only the vehicle GPS device ("No GPS data" when it is silent), never the
-- driver's phone, so a working phone location looked like "location not showing".
--   * lwb_po_driver_phone(order_no): the assigned driver's last phone location (Driver login whose
--     mobile matches the vehicle assignment). Same viewers as the popup map (lwb_gps_can_view:
--     Admin, Sales Head, Godown Manager). Read only. Safe to run again.
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_po_driver_phone(p_order_no text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE r jsonb;
BEGIN
  IF coalesce((public.lwb_gps_can_view()->>'ok')::boolean, false) IS NOT TRUE THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('name', p.full_name, 'lat', l.lat, 'lng', l.lng, 'accuracy', l.accuracy_m,
           'speed', l.speed_kmph, 'status', l.status, 'at', l.updated_at)
    INTO r
  FROM public.orders o
  JOIN public.dispatch_assignments a ON a.order_id = o.id
  JOIN public.user_profiles p ON p.active = true AND lower(btrim(p.role)) = 'driver'
       AND public.lwb_driver_phone_matches(p.mobile, a.driver_mobile)
  JOIN public.lwb_staff_location l ON l.user_id = p.id AND l.lat IS NOT NULL
  WHERE o.order_no = p_order_no
  ORDER BY l.updated_at DESC
  LIMIT 1;
  RETURN r;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_po_driver_phone(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_po_driver_phone(text) TO authenticated;

COMMIT;

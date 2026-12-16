-- Driver sees only today's work (Mohit, 16 Dec 2026).
-- Mohit: "ड्राइवर को आज का सुबह से शाम तक का काम ही दिखाना चाहिए, पुराना नहीं ... टोटल ऑर्डर, टोटल पेंडिंग,
--         टोटल डिलीवर्ड, लोडिंग में कौन सी गाड़ी है वो शॉर्ट में."
--   lwb_dtrip_today() (driver only) = one list of today's POs of this driver:
--     LOADING  = given to him, the vehicle is being loaded (transport_allocated / loading);
--     PENDING  = loaded on his vehicle, not delivered yet (same rule as the trip: loaded in the last 3 days,
--                no delivery report, no Admin "Delivered" mark);
--     DELIVERED / PARTIAL / NOT_DELIVERED = his delivery report made today (IST);
--     OFFICE   = office marked it delivered today.
-- Needs lwb_driver_trip_setup.sql. Safe to run again.
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_dtrip_today()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_mob text; v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v jsonb;
BEGIN
  SELECT p.mobile INTO v_mob FROM public.user_profiles p
  WHERE p.id = auth.uid() AND p.active = true AND lower(btrim(p.role)) = 'driver';
  IF NOT FOUND THEN RAISE EXCEPTION 'Driver login only'; END IF;
  IF coalesce(v_mob, '') = '' THEN RETURN jsonb_build_object('day', v_day, 'orders', '[]'::jsonb); END IF;

  WITH mine AS (
    SELECT DISTINCT ON (o.id) o.id, o.order_no, o.customer_name, lower(btrim(coalesce(o.status::text, ''))) AS st,
           a.vehicle_no, a.loading_completed_at, a.loading_person
    FROM public.dispatch_assignments a JOIN public.orders o ON o.id = a.order_id
    WHERE public.lwb_driver_phone_matches(v_mob, a.driver_mobile)
      AND coalesce(a.assigned_at, a.created_at, now()) > now() - interval '10 days'
    ORDER BY o.id, a.created_at DESC NULLS LAST
  ), pend AS (SELECT x.order_id FROM public.lwb_dtrip_pending(v_mob) x),
  x AS (
    SELECT m.*, d.delivery_status, d.reported_at, d.cash_reported, d.payment_mode,
      (SELECT mk.marked_at FROM public.lwb_admin_order_marks mk WHERE mk.order_id = m.id AND mk.kind = 'DELIVERED'
         AND mk.mark_date = v_day LIMIT 1) AS office_at,
      CASE
        WHEN d.id IS NOT NULL AND (d.reported_at AT TIME ZONE 'Asia/Kolkata')::date = v_day THEN d.delivery_status
        WHEN d.id IS NULL AND EXISTS (SELECT 1 FROM public.lwb_admin_order_marks mk WHERE mk.order_id = m.id AND mk.kind = 'DELIVERED' AND mk.mark_date = v_day) THEN 'OFFICE'
        WHEN m.st IN ('transport_allocated', 'loading') THEN 'LOADING'
        WHEN m.id IN (SELECT order_id FROM pend) THEN 'PENDING'
      END AS state
    FROM mine m LEFT JOIN public.lwb_delivery_reports d ON d.order_id = m.id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'order_id', x.id, 'order_no', x.order_no, 'party', x.customer_name, 'state', x.state,
      'vehicle_no', x.vehicle_no, 'loading_person', x.loading_person,
      'city', (SELECT p.city FROM public.lwb_dtrip_party(x.customer_name) p),
      'cases', coalesce((SELECT sum(CASE WHEN x.state = 'LOADING' THEN coalesce(i.approved_qty, i.ordered_qty, 0) ELSE coalesce(i.loaded_qty, 0) END)
                         FROM public.order_items i WHERE i.order_id = x.id), 0),
      'value', coalesce((SELECT round(sum(coalesce(i.loaded_qty, 0)::numeric * coalesce(i.rate, 0)::numeric)) FROM public.order_items i WHERE i.order_id = x.id), 0),
      'at', coalesce(x.reported_at, x.office_at, x.loading_completed_at),
      'cash', x.cash_reported, 'mode', x.payment_mode)
    ORDER BY CASE x.state WHEN 'PENDING' THEN 0 WHEN 'LOADING' THEN 1 WHEN 'NOT_DELIVERED' THEN 2 ELSE 3 END,
             coalesce(x.reported_at, x.office_at, x.loading_completed_at) DESC NULLS LAST), '[]'::jsonb)
  INTO v FROM x WHERE x.state IS NOT NULL;
  RETURN jsonb_build_object('day', v_day, 'orders', v);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_today() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_today() TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

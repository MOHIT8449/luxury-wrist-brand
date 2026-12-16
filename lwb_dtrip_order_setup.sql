-- My Trip: tap an order to see it (Mohit, 16 Dec 2026).
-- On My Trip the "Loading now" PO and the "Done today" rows did nothing when tapped, so the driver
-- could not see how many cases of each item, or what to do next.
--   * lwb_dtrip_order(order_id): one order of this driver (assignment mobile = driver login mobile,
--     same rule as lwb_dtrip_today): party, address, phone, status, every item with ordered /
--     approved / loaded cases, rate value, delivery report and office mark.
-- Driver login only. Read only. Safe to run again.
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_dtrip_order(p_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_mob text; v jsonb;
BEGIN
  SELECT p.mobile INTO v_mob FROM public.user_profiles p
  WHERE p.id = auth.uid() AND p.active = true AND lower(btrim(p.role)) = 'driver';
  IF NOT FOUND THEN RAISE EXCEPTION 'Driver login only'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.dispatch_assignments a WHERE a.order_id = p_order
                 AND public.lwb_driver_phone_matches(v_mob, a.driver_mobile)) THEN
    RAISE EXCEPTION 'This order is not assigned to you';
  END IF;
  SELECT jsonb_build_object(
    'order_id', o.id, 'order_no', o.order_no, 'party', o.customer_name,
    'status', lower(btrim(coalesce(o.status::text, ''))),
    'address', pp.address, 'city', pp.city, 'mobile', pp.mobile, 'lat', pp.lat, 'lng', pp.lng,
    'vehicle_no', a.vehicle_no, 'loading_person', a.loading_person, 'loaded_from', a.loaded_from,
    'loaded_at', a.loading_completed_at,
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'sku', i.sku_name, 'ordered', i.ordered_qty, 'approved', i.approved_qty, 'loaded', i.loaded_qty,
        'value', round(coalesce(nullif(i.loaded_qty, 0), i.approved_qty, i.ordered_qty, 0)::numeric * coalesce(i.rate, 0)::numeric))
        ORDER BY i.sku_name) FROM public.order_items i WHERE i.order_id = o.id), '[]'::jsonb),
    'report', (SELECT jsonb_build_object('status', d.delivery_status, 'at', d.reported_at, 'cash', d.cash_reported,
                 'mode', d.payment_mode, 'received_by', d.received_by)
               FROM public.lwb_delivery_reports d WHERE d.order_id = o.id),
    'office_at', (SELECT max(mk.marked_at) FROM public.lwb_admin_order_marks mk WHERE mk.order_id = o.id AND mk.kind = 'DELIVERED'),
    'reached_at', (SELECT r.at FROM public.lwb_driver_reached r WHERE r.order_id = o.id))
  INTO v
  FROM public.orders o
  JOIN LATERAL (SELECT * FROM public.dispatch_assignments a WHERE a.order_id = o.id
                ORDER BY a.created_at DESC NULLS LAST LIMIT 1) a ON true
  LEFT JOIN LATERAL public.lwb_dtrip_party(o.customer_name) pp ON true
  WHERE o.id = p_order;
  RETURN v;
END $fn$;

REVOKE ALL ON FUNCTION public.lwb_dtrip_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_order(uuid) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

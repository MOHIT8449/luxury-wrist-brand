-- LUXURY WRIST BRAND ERP — RAJNIGANDHA RUNS EXACTLY LIKE COCA-COLA (28 Dec 2026, Mohit)
--
-- Runs by itself when merged to main (after lwb_quick_slip_setup.sql, lwb_rajni_direct_out_setup.sql and
-- lwb_cc_rate_limit_setup.sql). Safe to run again. No PO is changed, nothing is dropped.
--
-- Mohit: nothing separate for Rajnigandha. Approval, Transport Assign, Loading, Loaded and Delivery, all as Coca-Cola.
--   * lwb_companies: quick_slip and direct_out are switched off for RAJNIGANDHA. Every special rule reads these two
--     switches, so with both off its POs take the normal path: no slip, Transport does not skip Loading, the Godown
--     Manager gets the loading bell, and a rate below min goes to Admin first (lwb_rate_po_punch / lwb_rate_po_route).
--   * lwb_rate_waiting: slip = true means "goods already gone" (it was "Rajnigandha slip PO"), so the older
--     requests on loaded POs still show no "Wait Admin ₹ OK" badge.
-- POs already loaded / out stay as they are. Approved POs without transport go through Loading from now on.
-- If this file is undone, switch BOTH columns back on: quick_slip alone would bring the old slip at PO save back.

BEGIN;

UPDATE public.lwb_companies SET quick_slip = false, direct_out = false
 WHERE upper(btrim(name)) = 'RAJNIGANDHA' AND (quick_slip OR direct_out);

CREATE OR REPLACE FUNCTION public.lwb_rate_waiting()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_admin boolean := public.lwb_price_admin(); v_see boolean := public.lwb_price_can_see();
        v_role text := public.lwb_quick_slip_role();
BEGIN
  IF v_role NOT IN ('admin','manager','sales','salesman') THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'order_id', o.id, 'order_no', o.order_no, 'order_date', o.order_date, 'party', btrim(o.customer_name),
      'sales_person', o.sales_person, 'status', o.status, 'requested_at', a.requested_at, 'note', a.note,
      'driver_name', a.slip->>'driver_name', 'vehicle_no', a.slip->>'vehicle_no', 'can_approve', v_admin,
      'slip', lower(btrim(coalesce(o.status,''))) NOT IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new',
                                                                 'approved','approved_next','manager_approved','warehouse_approved'), 'transportation', o.transportation,
      'brand', (SELECT c.name FROM public.order_items i JOIN public.sku_master s ON upper(btrim(s.sku_name)) = upper(btrim(i.sku_name))
                JOIN public.lwb_companies c ON c.id = s.company_id WHERE i.order_id = o.id LIMIT 1),
      'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                  'sku', i.sku_name, 'qty', coalesce(i.approved_qty, i.ordered_qty, 0), 'rate', coalesce(i.rate, 0),
                  'min_rate', l.min_rate,
                  'landing', CASE WHEN v_see THEN l.landing END) ORDER BY i.sku_name), '[]'::jsonb)
                FROM public.order_items i LEFT JOIN public.lwb_sku_price_limits l ON l.sku_key = upper(btrim(i.sku_name))
                WHERE i.order_id = o.id)) ORDER BY a.requested_at DESC)
    FROM public.lwb_rate_approvals a JOIN public.orders o ON o.id = a.order_id
    WHERE a.status = 'WAITING'
      AND NOT EXISTS (SELECT 1 FROM public.lwb_quick_slips s WHERE s.order_id = o.id)
      AND lower(btrim(coalesce(o.status,''))) NOT IN ('cancelled','canceled','rejected')
      AND (v_role IN ('admin','manager') OR o.created_by = auth.uid())
      AND public.lwb_company_ok(public.lwb_quick_slip_company(o.id))), '[]'::jsonb);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_rate_waiting() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_waiting() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

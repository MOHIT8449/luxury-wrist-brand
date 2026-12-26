-- LUXURY WRIST BRAND ERP — RAJNIGANDHA BELOW THE MIN RATE GOES TO ADMIN FOR A RATE OK (26 Dec 2026, Mohit)
--
-- Runs by itself when merged to main (after lwb_cc_rate_limit_setup.sql, lwb_rate_approve_loaded_fix.sql and
-- lwb_rajni_direct_out_setup.sql). Safe to run again; run it again after any of those three. No data is changed.
--
-- Why: the min rate of a Rajnigandha PO was checked when its quick slip was made. Since 21 Dec 2026 it is a normal
-- PO without a slip (lwb_companies.direct_out), but the normal check still skipped the brand, so a Sales Head could
-- approve any rate. Now a direct_out PO follows the same rule as Coca-Cola:
--   * lwb_rate_po_punch: a new pending PO below min tells Admin at once.
--   * lwb_rate_po_route: approved below min by a non-Admin -> back to Approval Pending, Admin gets the bell.
--   * lwb_rate_waiting: slip = false for these POs while they are pending / approved (Wait Admin ₹ OK, ₹ Rate OK).
--   * lwb_rate_approve: Admin's OK approves the PO; it no longer tries to make a slip.
-- POs approved before this file ran are not touched. A quick-slip brand without direct_out keeps its slip check.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_rate_po_punch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_o public.orders%ROWTYPE; v_b jsonb; v_msg text;
BEGIN
  IF auth.uid() IS NULL OR public.lwb_price_admin() THEN RETURN NULL; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id = NEW.order_id;
  IF NOT FOUND OR lower(btrim(coalesce(v_o.status,''))) NOT IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new') THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_rate_approvals a WHERE a.order_id = v_o.id) THEN RETURN NULL; END IF;  -- already told / OK
  IF public.lwb_quick_slip_company(v_o.id) IS NOT NULL AND public.lwb_direct_out_company(v_o.id) IS NULL THEN RETURN NULL; END IF;  -- Rajnigandha slip: own flow
  v_b := public.lwb_rate_breaches(v_o.id);
  IF jsonb_array_length(v_b) = 0 THEN RETURN NULL; END IF;

  INSERT INTO public.lwb_rate_approvals (order_id, status, slip, requested_by, requested_at)
  VALUES (v_o.id, 'WAITING', '{}'::jsonb, auth.uid(), now()) ON CONFLICT (order_id) DO NOTHING;
  v_msg := coalesce(v_o.order_no,'PO') || ' · ' || coalesce(btrim(v_o.customer_name),'') || ' · ' || coalesce(v_o.sales_person,'') || ' · ' ||
    (SELECT string_agg((x->>'sku') || ' ₹' || (x->>'rate') || ' (min ₹' || (x->>'min_rate') || ')', ', ') FROM jsonb_array_elements(v_b) x);
  BEGIN
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
    SELECT p.id, 'Rate below min — Admin OK needed', v_msg, 'PO_RATE_APPROVAL', v_o.id
    FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'admin';
  EXCEPTION WHEN others THEN NULL;  -- a popup never stops the PO
  END;
  RETURN NULL;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_rate_po_route()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_o public.orders%ROWTYPE; v_b jsonb; v_msg text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id = NEW.id;
  IF NOT FOUND OR lower(btrim(coalesce(v_o.status,''))) NOT IN ('approved','approved_next','manager_approved','warehouse_approved') THEN
    RETURN NULL;
  END IF;
  IF public.lwb_quick_slip_company(v_o.id) IS NOT NULL AND public.lwb_direct_out_company(v_o.id) IS NULL THEN RETURN NULL; END IF;  -- Rajnigandha slip: own check
  IF public.lwb_price_admin() THEN
    -- Admin approved the PO himself (PO Approval page): that is the rate OK too.
    UPDATE public.lwb_rate_approvals SET status = 'APPROVED', approved_by = auth.uid(), approved_at = now()
     WHERE order_id = v_o.id AND status = 'WAITING';
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_rate_approvals a WHERE a.order_id = v_o.id AND a.status = 'APPROVED') THEN RETURN NULL; END IF;
  v_b := public.lwb_rate_breaches(v_o.id);
  IF jsonb_array_length(v_b) = 0 THEN RETURN NULL; END IF;

  UPDATE public.orders SET status = 'pending_approval', approved_by = NULL, approved_at = NULL WHERE id = v_o.id;
  INSERT INTO public.lwb_rate_approvals (order_id, status, slip, requested_by, requested_at)
  VALUES (v_o.id, 'WAITING', '{}'::jsonb, auth.uid(), now())
  ON CONFLICT (order_id) DO UPDATE SET status = 'WAITING', requested_by = auth.uid(), requested_at = now(),
    approved_by = NULL, approved_at = NULL;
  v_msg := coalesce(v_o.order_no,'PO') || ' · ' || coalesce(btrim(v_o.customer_name),'') || ' · ' || coalesce(v_o.sales_person,'') || ' · ' ||
    (SELECT string_agg((x->>'sku') || ' ₹' || (x->>'rate') || ' (min ₹' || (x->>'min_rate') || ')', ', ') FROM jsonb_array_elements(v_b) x);
  BEGIN
    UPDATE public.erp_notifications SET is_read = true WHERE order_id = v_o.id AND is_read = false
      AND notification_type IN ('PO_APPROVED_LOADING','PO_APPROVED_BILL','PO_RATE_APPROVAL');
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
    SELECT p.id, 'Rate below min — Admin OK needed', v_msg, 'PO_RATE_APPROVAL', v_o.id
    FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'admin';
  EXCEPTION WHEN others THEN NULL;  -- a popup never stops the PO
  END;
  RETURN NULL;
END;
$fn$;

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
      'slip', public.lwb_quick_slip_company(o.id) IS NOT NULL
              AND NOT (public.lwb_direct_out_company(o.id) IS NOT NULL
                       AND lower(btrim(coalesce(o.status,''))) IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new',
                                                                   'approved','approved_next','manager_approved','warehouse_approved')), 'transportation', o.transportation,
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

CREATE OR REPLACE FUNCTION public.lwb_rate_approve(p_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_a public.lwb_rate_approvals%ROWTYPE; v_r jsonb; v_o public.orders%ROWTYPE; v_slip boolean; v_st text; v_gone boolean;
BEGIN
  IF NOT public.lwb_price_admin() THEN RAISE EXCEPTION 'Only Admin can approve the rate.'; END IF;
  SELECT * INTO v_a FROM public.lwb_rate_approvals WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This PO is not waiting for a rate OK.'; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.'; END IF;
  IF lower(btrim(coalesce(v_o.status,''))) IN ('cancelled','canceled','rejected') THEN
    RAISE EXCEPTION 'PO % is %.', v_o.order_no, v_o.status;
  END IF;
  v_slip := public.lwb_quick_slip_company(p_order_id) IS NOT NULL AND public.lwb_direct_out_company(p_order_id) IS NULL;
  v_st := lower(btrim(coalesce(v_o.status,'')));
  -- Goods already went (PO loaded / billed / delivered, or the slip is there): only the rate OK is recorded.
  v_gone := v_st NOT IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new',
                         'approved','approved_next','manager_approved','warehouse_approved')
            OR EXISTS (SELECT 1 FROM public.lwb_quick_slips s WHERE s.order_id = p_order_id);
  UPDATE public.lwb_rate_approvals SET status = 'APPROVED', approved_by = auth.uid(), approved_at = now() WHERE order_id = p_order_id;
  IF v_gone THEN
    v_r := jsonb_build_object('order_id', v_o.id, 'order_no', v_o.order_no, 'status', v_o.status, 'already', true);
  ELSIF v_slip THEN
    v_r := public.lwb_quick_slip_dispatch(p_order_id, v_a.slip);
  ELSE
    UPDATE public.order_items SET approved_qty = coalesce(approved_qty, ordered_qty, 0) WHERE order_id = p_order_id;
    IF lower(btrim(coalesce(v_o.status,''))) IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new') THEN
      UPDATE public.orders SET status = 'approved', approved_by = auth.uid(), approved_at = now() WHERE id = p_order_id;
    END IF;
    v_r := jsonb_build_object('order_id', v_o.id, 'order_no', v_o.order_no, 'status', 'approved');
  END IF;
  BEGIN
    UPDATE public.erp_notifications SET is_read = true WHERE order_id = p_order_id AND is_read = false AND notification_type IN ('RATE_APPROVAL','PO_RATE_APPROVAL');
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
    SELECT DISTINCT u, CASE WHEN v_gone THEN 'Rate OK by Admin' WHEN v_slip THEN 'Rate OK by Admin — slip made' ELSE 'Rate OK by Admin — PO approved' END,
           coalesce(v_o.order_no,'PO') || ' · ' || coalesce(btrim(v_o.customer_name),'') ||
           CASE WHEN v_gone THEN '. Rate approved (PO is already ' || coalesce(v_o.status,'') || ').' WHEN v_slip THEN '. Slip ready to print, sent to Accounts.' ELSE '. Assign transport next.' END,
           CASE WHEN v_slip THEN 'RATE_APPROVED' ELSE 'PO_RATE_APPROVED' END, p_order_id
    FROM unnest(ARRAY[v_a.requested_by, v_o.created_by]) u WHERE u IS NOT NULL AND u IS DISTINCT FROM auth.uid();
  EXCEPTION WHEN others THEN NULL;
  END;
  RETURN v_r;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_rate_po_punch(), public.lwb_rate_po_route() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_rate_waiting(), public.lwb_rate_approve(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_waiting(), public.lwb_rate_approve(uuid) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

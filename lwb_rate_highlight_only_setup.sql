-- LUXURY WRIST BRAND ERP — LOW RATE: ONLY A HIGHLIGHT, NO ADMIN OK (28 Dec 2026, Mohit)
--
-- Runs by itself when merged to main (after lwb_cc_rate_limit_setup.sql, lwb_rate_approve_loaded_fix.sql and
-- lwb_rajni_same_flow_setup.sql). Safe to run again. No PO, rate or approval row is changed, nothing is dropped.
-- If lwb_cc_rate_limit_setup.sql or lwb_rajni_same_flow_setup.sql runs again, run this file after it.
--
-- Mohit: a PO below the min rate must not wait for Admin. The Sales Head makes and approves it as any other PO;
-- the PO is only marked "Low rate". Every brand.
--   * lwb_rate_po_route: no longer sends an approved PO back to pending.
--   * lwb_rate_po_punch: no "Admin OK needed" bell and no new waiting request.
--   * lwb_rate_item_guard: a rate below min can be typed on an approved PO too. Once loading has started (or on an
--     old slip PO) only Admin can lower a line below min, as before.
--   * lwb_rate_waiting: always empty, so the older requests (LXY-01625 and 39 loaded POs on 28 Dec) stop waiting.
--     Their rows stay in lwb_rate_approvals.
--   * NEW lwb_rate_low(ids): the POs with a line below the min rate that was set on the day the PO was made
--     (lwb_sku_price_history), so raising a min later does not mark old POs. Admin / Sales Head: every PO;
--     Salesman: own POs. No landing or profit in it.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_rate_po_route()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  RETURN NULL;  -- low rate is only highlighted (lwb_rate_low), the PO stays approved
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_rate_po_punch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  RETURN NULL;  -- low rate is only highlighted (lwb_rate_low), nobody is asked
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_rate_item_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_min numeric; v_st text; v_slip boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.rate IS NOT DISTINCT FROM OLD.rate AND NEW.sku_name IS NOT DISTINCT FROM OLD.sku_name THEN RETURN NEW; END IF;
  SELECT lower(btrim(coalesce(o.status,''))) INTO v_st FROM public.orders o WHERE o.id = NEW.order_id;
  v_slip := EXISTS (SELECT 1 FROM public.lwb_quick_slips s WHERE s.order_id = NEW.order_id);
  IF NOT v_slip AND (v_st IS NULL OR v_st IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new',
       'approved','approved_next','manager_approved','warehouse_approved','transport_allocated','cancelled','canceled')) THEN RETURN NEW; END IF;
  SELECT l.min_rate INTO v_min FROM public.lwb_sku_price_limits l WHERE l.sku_key = upper(btrim(NEW.sku_name));
  IF v_min IS NOT NULL AND coalesce(NEW.rate, 0) < v_min AND auth.uid() IS NOT NULL AND NOT public.lwb_price_admin()
     AND (TG_OP = 'INSERT' OR coalesce(NEW.rate, 0) < coalesce(OLD.rate, 0) OR NEW.sku_name IS DISTINCT FROM OLD.sku_name) THEN
    RAISE EXCEPTION 'RATE_BELOW_MIN: % ₹% is below the min ₹%. After loading starts only Admin can give this rate.', NEW.sku_name, coalesce(NEW.rate, 0), v_min;
  END IF;
  IF v_slip THEN
    INSERT INTO public.lwb_order_landing (order_id, sku_key, landing)
    SELECT NEW.order_id, l.sku_key, l.landing FROM public.lwb_sku_price_limits l
    WHERE l.sku_key = upper(btrim(NEW.sku_name)) AND l.landing IS NOT NULL
    ON CONFLICT (order_id, sku_key) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_rate_waiting()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT '[]'::jsonb;  -- nothing waits for a rate OK any more; kept for pages still open from before
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_rate_low(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_quick_slip_role();
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','sales','salesman') THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', x.id, 'less', x.less, 'lines', x.lines))
    FROM (
      SELECT o.id, round(sum((m.min_rate - i.rate) * coalesce(i.approved_qty, i.ordered_qty, 0)), 2) AS less,
        jsonb_agg(jsonb_build_object('sku', i.sku_name, 'rate', i.rate, 'min', m.min_rate) ORDER BY i.sku_name) AS lines
      FROM public.orders o
      JOIN public.order_items i ON i.order_id = o.id
      JOIN public.lwb_sku_price_limits l ON l.sku_key = upper(btrim(i.sku_name))
      CROSS JOIN LATERAL (SELECT CASE WHEN h.id IS NULL THEN l.min_rate ELSE h.min_rate END AS min_rate
        FROM (SELECT 1) one LEFT JOIN LATERAL (SELECT p.id, p.min_rate FROM public.lwb_sku_price_history p
          WHERE p.sku_key = l.sku_key AND p.created_at <= coalesce(o.created_at, o.order_date)
          ORDER BY p.created_at DESC, p.id DESC LIMIT 1) h ON true) m
      WHERE o.id = ANY (p_ids[1:500]) AND i.rate > 0 AND i.rate < m.min_rate
        AND coalesce(i.approved_qty, i.ordered_qty, 0) > 0
        AND (v_role IN ('admin','manager') OR o.created_by = auth.uid())
      GROUP BY o.id) x), '[]'::jsonb);
END;
$fn$;

-- The old "Admin OK needed" bells need nothing any more.
UPDATE public.erp_notifications SET is_read = true
 WHERE is_read = false AND notification_type IN ('PO_RATE_APPROVAL','RATE_APPROVAL');

REVOKE ALL ON FUNCTION public.lwb_rate_po_route(), public.lwb_rate_po_punch(), public.lwb_rate_item_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_rate_waiting(), public.lwb_rate_low(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_waiting(), public.lwb_rate_low(uuid[]) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

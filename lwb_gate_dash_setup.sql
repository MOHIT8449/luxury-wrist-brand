-- LUXURY WRIST BRAND ERP — GATE PASS DAY VIEW (Mohit, 23 Dec 2026, voice + sketch "Your role today: Gate pass")
--
--   lwb_gate_dash(range)   range = TODAY (default) / YDAY / WEEK (last 7 days), nothing older.
--     One read for the boxes and their details: sales POs with items, purchase bills with items, returns, pallets, cash
--     sale, guests, night audit, tasks, vehicles / drivers / labour, Coca-Cola stock.
--   Counts and quantities only: no rate and no amount leaves this function.
--   For today's Gate Pass holder, Sales Head and Admin.
-- A sales PO belongs to one day, so nothing is counted twice: the day it went out, else the day it was loaded. A PO that
-- is still at the godown (vehicle given, loading, loaded) is shown under Today.
-- Read only: no table is made and no data is changed. Needs lwb_gate_pass_setup.sql, lwb_gate_pallet_setup.sql,
-- lwb_gate_cash_guest_setup.sql, lwb_return_no_bill_setup.sql, lwb_daily_labour_setup.sql, lwb_stock_transfer_setup.sql.
-- Safe to run again.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_gate_dash(p_range text DEFAULT 'TODAY')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_gate_role(auth.uid());
  v_r text := upper(btrim(coalesce(p_range, 'TODAY')));
  v_day date := public.lwb_gate_today(); v_from date; v_to date; t0 timestamptz; t1 timestamptz;
  v_open timestamptz; v_sales jsonb; v_pur jsonb; v_ret jsonb; v_pal jsonb; v_cash jsonb; v_gst jsonb; v_audit jsonb; v_task jsonb; v_lab integer; v_stock jsonb;
BEGIN
  IF NOT (public.lwb_gate_is_holder(auth.uid()) OR coalesce(v_role, '') IN ('admin', 'manager')) THEN
    RAISE EXCEPTION 'Only today''s gate duty holder, Sales Head or Admin.';
  END IF;
  IF v_r NOT IN ('TODAY', 'YDAY', 'WEEK') THEN RAISE EXCEPTION 'Pick Today, Yesterday or Last 7 days.'; END IF;
  v_from := CASE v_r WHEN 'TODAY' THEN v_day WHEN 'YDAY' THEN v_day - 1 ELSE v_day - 6 END;
  v_to := CASE v_r WHEN 'YDAY' THEN v_day - 1 ELSE v_day END;
  t0 := v_from::timestamp AT TIME ZONE 'Asia/Kolkata'; t1 := (v_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata';
  -- the same 15 days as the Gate Pass page: older open POs are not gate work
  v_open := greatest((v_day - 15)::timestamp AT TIME ZONE 'Asia/Kolkata', timestamptz '2026-12-01 00:00+05:30');

  WITH u AS ( -- CASE (Coca-Cola) or BOX (Rajnigandha)
    SELECT DISTINCT ON (upper(btrim(m.sku_name))) upper(btrim(m.sku_name)) AS key, coalesce(m.pack_unit, c.pack_unit, 'CASE') AS unit
    FROM public.sku_master m LEFT JOIN public.lwb_companies c ON c.id = m.company_id ORDER BY 1, m.is_active DESC
  ), a AS (
    SELECT DISTINCT ON (x.order_id) x.order_id, upper(regexp_replace(coalesce(x.vehicle_no, ''), '[^A-Za-z0-9]', '', 'g')) AS veh, x.driver_name,
           x.driver_mobile, x.assigned_at, x.loading_started_at, x.loading_completed_at, x.loaded_from
    FROM public.dispatch_assignments x ORDER BY x.order_id, x.assigned_at DESC NULLS LAST
  ), o AS (
    SELECT o.id, o.order_no, btrim(o.customer_name) AS party, lower(btrim(coalesce(o.status::text, ''))) AS st, a.veh, a.driver_name, a.driver_mobile, a.loaded_from,
           a.assigned_at, a.loading_started_at, a.loading_completed_at, d.out_at, r.delivery_status, r.reported_at,
           EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'DELIVERED') AS marked
    FROM public.orders o JOIN a ON a.order_id = o.id
    LEFT JOIN public.lwb_po_out_delivery d ON d.order_id = o.id
    LEFT JOIN public.lwb_delivery_reports r ON r.order_id = o.id
    WHERE lower(btrim(coalesce(o.status::text, ''))) IN ('transport_allocated', 'loading', 'loaded', 'invoiced', 'dispatched', 'out_for_delivery', 'delivered')
      AND greatest(d.out_at, a.loading_completed_at, a.assigned_at) >= least(t0, v_open)
  ), s AS (
    SELECT o.*, CASE WHEN o.delivery_status IN ('DELIVERED', 'PARTIAL') OR o.marked OR o.st = 'delivered' THEN 'DELIVERED'
                     WHEN o.delivery_status = 'NOT_DELIVERED' THEN 'NOT_DELIVERED'
                     WHEN o.out_at IS NOT NULL OR o.st = 'out_for_delivery' THEN 'ROAD'
                     WHEN o.st = 'transport_allocated' THEN 'PENDING' WHEN o.st = 'loading' THEN 'LOADING' ELSE 'GATE' END AS state
    FROM o
  ), k AS (
    SELECT s.* FROM s
    WHERE CASE WHEN s.state IN ('PENDING', 'LOADING', 'GATE') THEN v_r <> 'YDAY' AND coalesce(s.loading_completed_at, s.assigned_at) >= v_open
               ELSE coalesce(s.out_at, s.loading_completed_at, s.assigned_at) >= t0 AND coalesce(s.out_at, s.loading_completed_at, s.assigned_at) < t1 END
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'no', k.order_no, 'party', k.party, 'state', k.state, 'veh', k.veh, 'driver', k.driver_name,
           'mobile', k.driver_mobile, 'bay', k.loaded_from, 'load_at', k.loading_started_at, 'loaded_at', k.loading_completed_at, 'out_at', k.out_at,
           'done_at', CASE WHEN k.state IN ('DELIVERED', 'NOT_DELIVERED') THEN k.reported_at END,
           'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('s', i.sku_name, 'q', i.q, 'u', u.unit) ORDER BY i.sku_name), '[]')
                     FROM (SELECT i.sku_name, round(sum(CASE WHEN k.state IN ('PENDING', 'LOADING') THEN coalesce(i.approved_qty, i.ordered_qty, 0)
                                                             ELSE coalesce(i.loaded_qty, i.approved_qty, i.ordered_qty, 0) END)::numeric, 2) AS q
                           FROM public.order_items i WHERE i.order_id = k.id GROUP BY i.sku_name) i
                     LEFT JOIN u ON u.key = upper(btrim(i.sku_name)) WHERE i.q > 0))
         ORDER BY coalesce(k.out_at, k.loading_completed_at, k.assigned_at) DESC NULLS LAST, k.order_no), '[]') INTO v_sales FROM k;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'inv', g.invoice_no, 'sup', g.supplier_name, 'day', g.received_date,
           'veh', upper(regexp_replace(coalesce(g.vehicle_no, ''), '[^A-Za-z0-9]', '', 'g')), 'driver', g.driver_name, 'mobile', g.driver_mobile, 'in_at', g.time_in, 'out_at', g.time_out,
           'checked_at', c.created_at, 'damage', coalesce(c.has_damage, false),
           'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('s', m.sku_name, 'q', i.q, 'u', coalesce(m.pack_unit, co.pack_unit, 'CASE')) ORDER BY m.sku_name), '[]')
                     FROM (SELECT x.sku_id, round(sum(coalesce(x.cases, 0) + coalesce(x.loose_pcs, 0)::numeric / greatest(coalesce(x.pcs_per_case_snapshot, 1), 1)), 2) AS q
                           FROM public.lwb_goods_inward_items x WHERE x.inward_id = g.id GROUP BY 1) i
                     JOIN public.sku_master m ON m.id = i.sku_id LEFT JOIN public.lwb_companies co ON co.id = m.company_id WHERE i.q > 0))
         ORDER BY (c.id IS NOT NULL), g.created_at DESC), '[]')
  INTO v_pur FROM public.lwb_goods_inward g LEFT JOIN public.lwb_purchase_checks c ON c.inward_id = g.id
  WHERE coalesce(g.invoice_no, '') NOT LIKE '~%' AND g.received_date BETWEEN v_from AND v_to;

  -- returns: a driver's PO return and a return without a bill are two different lists, each entry is in one of them only
  SELECT jsonb_build_object(
    'todo', (SELECT count(*) FROM public.lwb_driver_delivery_returns r WHERE r.status = 'APPROVED' AND r.goods_received_at IS NULL AND r.created_at >= v_open AND r.count_status IS DISTINCT FROM 'WAITING')
          + (SELECT count(*) FROM public.lwb_gate_returns r WHERE r.status IN ('DRIVER', 'SENT_BACK')),
    'done', (SELECT count(*) FROM public.lwb_driver_delivery_returns r WHERE r.count_status IS DISTINCT FROM 'SENT_BACK'
               AND coalesce(r.count_at, r.goods_received_at) >= t0 AND coalesce(r.count_at, r.goods_received_at) < t1)
          + (SELECT count(*) FROM public.lwb_gate_returns r WHERE r.status IN ('WAITING', 'VERIFIED') AND r.count_at >= t0 AND r.count_at < t1)) INTO v_ret;

  SELECT jsonb_build_object('out_p', coalesce(sum(o.sp_pallets), 0), 'out_s', coalesce(sum(o.sp_sheets), 0),
    'back_p', (SELECT coalesce(sum(c.back_pallets), 0) FROM public.lwb_gate_pallet_checks c WHERE c.check_day BETWEEN v_from AND v_to)
            + (SELECT coalesce(sum(i.pallets), 0) FROM public.lwb_gate_pallet_ins i WHERE i.day BETWEEN v_from AND v_to AND i.status <> 'REJECTED'),
    'back_s', (SELECT coalesce(sum(c.back_sheets), 0) FROM public.lwb_gate_pallet_checks c WHERE c.check_day BETWEEN v_from AND v_to)
            + (SELECT coalesce(sum(i.sheets), 0) FROM public.lwb_gate_pallet_ins i WHERE i.day BETWEEN v_from AND v_to AND i.status <> 'REJECTED'))
  INTO v_pal FROM public.lwb_po_out_delivery d JOIN public.orders o ON o.id = d.order_id WHERE d.out_at >= t0 AND d.out_at < t1;

  SELECT jsonb_build_object('wait', count(*) FILTER (WHERE c.status = 'WAITING'), 'ok', count(*) FILTER (WHERE c.status = 'APPROVED'),
    'done', count(*) FILTER (WHERE c.status = 'OUT' AND c.day BETWEEN v_from AND v_to)) INTO v_cash FROM public.lwb_gate_cash_sales c;
  SELECT jsonb_build_object('inside', count(*) FILTER (WHERE v.out_at IS NULL), 'n', count(*) FILTER (WHERE v.day BETWEEN v_from AND v_to))
  INTO v_gst FROM public.lwb_gate_visitors v;
  SELECT jsonb_build_object('done', count(*) FILTER (WHERE a.status = 'SUBMITTED'), 'draft', count(*) FILTER (WHERE a.status = 'DRAFT'),
    'nights', v_to - v_from + 1) INTO v_audit FROM public.lwb_stock_audits a WHERE a.audit_date BETWEEN v_from AND v_to;
  SELECT jsonb_build_object('open', count(*), 'late', count(*) FILTER (WHERE t.due_date < v_day), 'urgent', count(*) FILTER (WHERE t.priority = 'URGENT'))
  INTO v_task FROM public.lwb_tasks t WHERE t.assigned_to = auth.uid() AND t.status IN ('OPEN', 'IN_PROGRESS');
  SELECT count(*) INTO v_lab FROM public.lwb_labour l WHERE l.day BETWEEN v_from AND v_to AND l.removed_at IS NULL;

  SELECT coalesce(jsonb_agg(jsonb_build_object('s', x.sku_name, 'c', x.cs, 'p', x.pcs) ORDER BY x.seq NULLS LAST, x.sku_name), '[]') INTO v_stock FROM (
    SELECT m.sku_name, m.seq_no AS seq, div(l.pcs, greatest(m.pcs_per_case, 1))::bigint AS cs, mod(l.pcs, greatest(m.pcs_per_case, 1))::bigint AS pcs
    FROM (SELECT x.sku_id::uuid AS sku_id, sum(coalesce(x.saleable_pcs, 0))::numeric AS pcs FROM public.lwb_live_stock x GROUP BY 1) l
    JOIN public.sku_master m ON m.id = l.sku_id JOIN public.lwb_companies c ON c.id = m.company_id
    WHERE upper(btrim(c.name)) = 'COCA-COLA' AND l.pcs <> 0) x;

  RETURN jsonb_build_object('range', v_r, 'day', v_day, 'from', v_from, 'to', v_to, 'holder', public.lwb_gate_is_holder(auth.uid()),
    'sales', v_sales, 'purchase', v_pur, 'returns', v_ret, 'pallet', v_pal, 'cash', v_cash, 'guest', v_gst, 'audit', v_audit, 'task', v_task,
    'labour', v_lab, 'stock', v_stock);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_gate_dash(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_dash(text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

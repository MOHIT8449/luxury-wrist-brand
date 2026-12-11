-- LUXURY WRIST BRAND ERP — GODOWN STOCK: COUNT SHEET + LOADED POs TAKE STOCK OUT (11 Dec 2026)
--
-- Mohit (10 Dec 2026, Coca-Cola godown count sheet): set the 10 Dec evening count as today's
-- opening. POs whose vehicle is loaded / out for delivery / delivered are already out of the godown;
-- POs still waiting for loading are godown stock until loading starts.
--
-- Before this, live stock (lwb_live_stock_base) = Opening + Purchase rows only: loading never took
-- stock out, so Coca-Cola showed far more than the godown had (e.g. 150 ml Maaza 21,842 cs, real 1,731).
--
-- 1) Done once on 11 Dec 2026 (directly, not by this file): ADJUSTMENT rows in lwb_inventory_movements,
--    reference_no 'COUNT-10-12-2026', time 10 Dec 2026 8:00 PM IST, so each Coca-Cola SKU's saleable
--    stock = the sheet. Undo: delete those rows.
-- 2) This file: from a SKU's latest count (reference_no 'COUNT-...') on, every loaded PO line takes
--    loaded qty x pack out of saleable stock, at the vehicle's loading time (Loading & Dispatch done,
--    else Admin LOADED mark, else Rajnigandha quick slip). Loaded / out for delivery / delivered POs
--    loaded before the count are not taken out again (the count already has them out). SKUs with no
--    count (Rajnigandha now) are not changed.
--    A cancelled / rejected PO is never taken out. Bill changes after loading still move stock by
--    their own rows only for the part this view does not already move (lwb_bill_change_stock_*).

CREATE OR REPLACE FUNCTION public.lwb_count_load_out()
RETURNS TABLE(sku_id uuid, out_pcs bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  WITH cut AS (
    SELECT m.sku_id, max(m.created_at) AS at
    FROM public.lwb_inventory_movements m
    WHERE m.reference_no LIKE 'COUNT-%'
    GROUP BY 1
  ), lo AS (
    SELECT o.id, coalesce(
      (SELECT max(a.loading_completed_at) FROM public.dispatch_assignments a WHERE a.order_id = o.id),
      (SELECT CASE WHEN mk.mark_date = (mk.marked_at AT TIME ZONE 'Asia/Kolkata')::date THEN mk.marked_at
                   ELSE (mk.mark_date + time '12:00') AT TIME ZONE 'Asia/Kolkata' END
         FROM public.lwb_admin_order_marks mk WHERE mk.order_id = o.id AND mk.kind = 'LOADED' LIMIT 1),
      (SELECT q.created_at FROM public.lwb_quick_slips q WHERE q.order_id = o.id LIMIT 1),
      -- status says loaded / later but no loading time kept anywhere: the PO's own time
      CASE WHEN lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched','out_for_delivery',
                'delivered','partially_delivered','partial','closed','completed')
           THEN coalesce(nullif(to_jsonb(o)->>'loaded_at','')::timestamptz, o.created_at) END) AS at
    FROM public.orders o
    WHERE lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','canceled','rejected','draft','deleted')
      AND o.created_at > now() - interval '120 days'
  )
  SELECT s.id, sum(i.loaded_qty * greatest(coalesce(s.pcs_per_case,1),1))::bigint
  FROM lo
  JOIN public.order_items i ON i.order_id = lo.id AND coalesce(i.loaded_qty,0) > 0
  JOIN LATERAL (
    SELECT x.id, x.pcs_per_case FROM public.sku_master x
    WHERE upper(btrim(x.sku_name)) = upper(btrim(coalesce(i.sku_name,''))) OR x.id = public.lwb_sku_id_of(i.sku_name)
    ORDER BY (upper(btrim(x.sku_name)) = upper(btrim(coalesce(i.sku_name,'')))) DESC, coalesce(x.is_active,true) DESC
    LIMIT 1) s ON true
  JOIN cut c ON c.sku_id = s.id
  WHERE lo.at IS NOT NULL AND lo.at >= c.at
  GROUP BY s.id;
$$;
REVOKE ALL ON FUNCTION public.lwb_count_load_out() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.lwb_count_load_out() TO authenticated, service_role;

CREATE OR REPLACE VIEW public.lwb_live_stock_base WITH (security_invoker = true) AS
 SELECT s.id AS sku_id,
    s.sku_name,
    s.pcs_per_case,
    COALESCE(sum(m.quantity_pcs) FILTER (WHERE m.stock_bucket = 'SALEABLE'::text), 0::bigint)
      - COALESCE(lo.out_pcs, 0::bigint) AS saleable_pcs,
    COALESCE(sum(m.quantity_pcs) FILTER (WHERE m.stock_bucket = 'DAMAGED'::text), 0::bigint) AS damaged_pcs
   FROM public.sku_master s
     LEFT JOIN public.lwb_inventory_movements m ON m.sku_id = s.id AND m.warehouse_id = (( SELECT lwb_warehouses.id
           FROM public.lwb_warehouses
          WHERE lwb_warehouses.warehouse_code = 'MAIN'::text))
     LEFT JOIN public.lwb_count_load_out() lo ON lo.sku_id = s.id
  WHERE s.is_active = true
  GROUP BY s.id, s.sku_name, s.pcs_per_case, lo.out_pcs;

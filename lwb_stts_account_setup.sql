-- LUXURY WRIST BRAND ERP — STTS LEDGER > MONTHLY ACCOUNT (Mohit, 31 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. Reads only: no order, bill, stock, rate or STTS data is changed.
--
-- Two books are kept apart: what left our godown (ERP) and what is billed in the company system (DMS Sales Register).
-- The company pays (STTS) only for what is billed there. lwb_stts_account(to) gives, from the start day, per SKU / item and day:
--   sold  : cases loaded out of the godown and their bill value      punched : Sales Register cases (paid, free)
--   stts  : money accepted in the STTS Ledger (SI lines)             packs   : Rate & Scheme packs, SKUs, terms by date, list rate by date
-- The sums are made in stts-account.js. Start day: 1 Jan 2027 (older months are left out, Mohit).

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_stts_account(p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_start constant date := DATE '2027-01-01'; v_to date := coalesce(p_to, (now() AT TIME ZONE 'Asia/Kolkata')::date); v_base text;
BEGIN
  IF public.lwb_stts_role() IS NULL THEN RAISE EXCEPTION 'Only Admin, Sales Head or Accounts can open the STTS Ledger.'; END IF;
  SELECT s.code INTO v_base FROM public.lwb_rate_slabs s WHERE s.is_base ORDER BY s.active DESC LIMIT 1;
  RETURN jsonb_build_object('start', v_start, 'to', v_to,
    'sold', coalesce((SELECT jsonb_agg(jsonb_build_object('sku',t.sku,'day',t.day,'q',t.q,'amt',t.amt,'roi',t.roi)) FROM (
        SELECT upper(btrim(i.sku_name)) AS sku, (w.at AT TIME ZONE 'Asia/Kolkata')::date AS day, sum(i.loaded_qty) AS q,
               sum(i.loaded_qty * coalesce(i.rate,0)) AS amt, sum(i.loaded_qty * coalesce(i.roi_used,0)) AS roi
          FROM public.orders o
          -- same "left the godown" time as the Inventory ledger
          CROSS JOIN LATERAL (SELECT coalesce(
              (SELECT max(a.loading_completed_at) FROM public.dispatch_assignments a WHERE a.order_id = o.id),
              (SELECT CASE WHEN mk.mark_date = (mk.marked_at AT TIME ZONE 'Asia/Kolkata')::date THEN mk.marked_at
                           ELSE (mk.mark_date + time '12:00') AT TIME ZONE 'Asia/Kolkata' END
                 FROM public.lwb_admin_order_marks mk WHERE mk.order_id = o.id AND mk.kind = 'LOADED' LIMIT 1),
              CASE WHEN lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched','out_for_delivery','delivered',
                     'partially_delivered','partial','closed','completed') THEN o.created_at END) AS at) w
          JOIN public.order_items i ON i.order_id = o.id
          JOIN public.lwb_rate_pack_skus k ON k.sku_key = upper(btrim(i.sku_name))
         WHERE w.at >= v_start::timestamp AT TIME ZONE 'Asia/Kolkata' AND w.at < (v_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'
           AND lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','canceled','rejected','draft','deleted')
           AND coalesce(i.loaded_qty,0) > 0
         GROUP BY 1, 2) t), '[]'::jsonb),
    'punched', coalesce((SELECT jsonb_agg(jsonb_build_object('item',t.item,'brand',t.brand,'day',t.day,'paid',t.paid,'free',t.free)) FROM (
        SELECT s.item, max(s.brand) AS brand, s.day, coalesce(sum(s.pc) FILTER (WHERE NOT s.free),0) AS paid, coalesce(sum(s.pc) FILTER (WHERE s.free),0) AS free
          FROM public.lwb_stts_sales s WHERE s.day BETWEEN v_start AND v_to GROUP BY s.item, s.day) t), '[]'::jsonb),
    'stts', coalesce((SELECT jsonb_agg(jsonb_build_object('item',t.item,'type',t.sale_type,'day',t.day,'amt',t.amt)) FROM (
        SELECT c.item, c.sale_type, c.day, sum(c.amt) AS amt
          FROM public.lwb_stts_claims c WHERE c.doc_type = 'SI' AND c.day BETWEEN v_start AND v_to GROUP BY 1, 2, 3) t), '[]'::jsonb),
    'sales_to', (SELECT max(s.day) FROM public.lwb_stts_sales s WHERE s.day BETWEEN v_start AND v_to),
    'stts_to', (SELECT max(c.day) FROM public.lwb_stts_claims c WHERE c.day BETWEEN v_start AND v_to),
    'links', coalesce((SELECT jsonb_object_agg(l.hccb_pack, l.rate_pack) FROM public.lwb_stts_pack_links l), '{}'::jsonb),
    'mepd_pct', (SELECT r.mepd_pct FROM public.lwb_rate_settings r WHERE r.id = 1),
    'mepd', coalesce((SELECT jsonb_agg(to_jsonb(m)) FROM public.lwb_mepd_schemes m WHERE m.valid_to >= v_start), '[]'::jsonb),
    'packs', coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.pack_name,'case_config',p.case_config,'rate',p.slab3_rate,
        'now',jsonb_build_object('gr',p.gr,'mode',CASE WHEN coalesce(p.free_bottle,0) > 0 THEN 'bottles' ELSE 'cash' END,
          'oms',CASE WHEN coalesce(p.free_bottle,0) > 0 THEN p.free_bottle ELSE p.oms END,'mepd',p.mepd_pct,'qps',p.qps,'wpl',p.wpl),
        'skus',(SELECT coalesce(jsonb_agg(jsonb_build_object('sku',k.sku_key,'cat',(SELECT s.category FROM public.sku_master s
                  WHERE upper(btrim(s.sku_name)) = k.sku_key LIMIT 1)) ORDER BY k.sku_key),'[]'::jsonb) FROM public.lwb_rate_pack_skus k WHERE k.pack_id = p.id),
        'terms',(SELECT coalesce(jsonb_agg(jsonb_build_object('f',t.field,'mode',t.mode,'v',t.value,'from',t.valid_from,'to',t.valid_to) ORDER BY t.created_at, t.id),'[]'::jsonb)
                  FROM public.lwb_pack_terms t WHERE t.pack_id = p.id AND t.field IN ('gr','oms','mepd','qps','wpl')),
        'rates',(SELECT coalesce(jsonb_agg(jsonb_build_object('from',h.d,'v',h.v) ORDER BY h.d, h.created_at),'[]'::jsonb) FROM (
                  SELECT coalesce(h.valid_from,(h.created_at AT TIME ZONE 'Asia/Kolkata')::date) AS d, h.created_at, (r->>v_base)::numeric AS v
                    FROM public.lwb_rate_history h CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(h.rows)='array' THEN h.rows ELSE '[]'::jsonb END) r
                   WHERE upper(btrim(r->>'name')) = upper(btrim(p.pack_name)) AND (r->>v_base) ~ '^[0-9.]+$') h)
        ) ORDER BY p.sort_no, p.pack_name) FROM public.lwb_rate_packs p WHERE p.active IS NOT FALSE), '[]'::jsonb));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_stts_account(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_stts_account(date) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

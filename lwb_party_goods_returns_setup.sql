-- LUXURY WRIST BRAND ERP — PARTY-WISE RETURNS, AS COUNTED IN THE GODOWN (Mohit, 1 Jan 2027)
--
-- Inventory > Damage & Leakage > "Party-wise returns": which party sent back how much damage, leakage, gasless,
-- expiry and good stock between two dates, with the items. Read only: it changes no data and no other function.
--   lwb_party_goods_returns(from, to)   Admin, Sales Head, Godown Manager, Accounts (the roles of inventory.html).
--     One row per return and SKU, in pcs. Day = the day the return was entered (IST).
--     Returns without a bill (lwb_gate_returns) and driver returns counted by the godown (lwb_driver_delivery_returns).
--     WAITING / SENT_BACK are given too, so the page can say how many are not in the totals; CANCELLED never.
--     dates = expiry dates of the line, when they were entered (lwb_return_exp_date_setup.sql).
--     Money returns of Accounts (lwb_party_returns) have no damage type and are not here: Owner Control shows those.
-- Needs: lwb_return_edit_setup.sql, lwb_return_expiry_setup.sql, the admin PO filter. Safe to run again.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_party_goods_returns(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_gr_role(); v jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','warehouse','accounts') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN RAISE EXCEPTION 'Select a valid From and To date'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'no', r.no, 'party', r.party, 'day', r.day, 'status', r.status,
      'sku_id', x->>'sku_id', 'sku_name', x->>'sku_name', 'per', greatest(coalesce((x->>'per')::numeric, 1), 1),
      'damage', coalesce((x->>'damage')::numeric, 0), 'leak', coalesce((x->>'leak')::numeric, 0),
      'gasless', coalesce((x->>'gasless')::numeric, 0), 'expiry', coalesce((x->>'expiry')::numeric, 0),
      'good', coalesce((x->>'good')::numeric, 0), 'dates', coalesce(x->'dates', '[]'::jsonb)) ORDER BY r.day DESC, r.no DESC, x->>'sku_name'), '[]'::jsonb)
  INTO v
  FROM (
    SELECT g.id, g.return_no AS no, upper(btrim(g.party)) AS party, (g.created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, g.status, g.lines
    FROM public.lwb_gate_returns g
    WHERE g.status IN ('WAITING','SENT_BACK','VERIFIED')
      AND g.created_at >= (p_from::timestamp AT TIME ZONE 'Asia/Kolkata') AND g.created_at < ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
    UNION ALL
    SELECT d.id, o.order_no::text, upper(btrim(o.customer_name)), (d.created_at AT TIME ZONE 'Asia/Kolkata')::date, d.count_status, d.count_lines
    FROM public.lwb_driver_delivery_returns d
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = d.order_id
    WHERE d.count_status IN ('WAITING','SENT_BACK','VERIFIED')
      AND d.created_at >= (p_from::timestamp AT TIME ZONE 'Asia/Kolkata') AND d.created_at < ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
  ) r CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.lines) = 'array' THEN r.lines ELSE '[]'::jsonb END) x;
  RETURN v;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_goods_returns(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_party_goods_returns(date, date) TO authenticated;

COMMIT;

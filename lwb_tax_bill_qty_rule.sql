-- Tax invoice qty rule (Mohit, 1 Dec 2026), replaces lwb_tax_bill_items_fix.sql:
-- * PO not loaded yet (no line has a loaded qty): every line comes in with its approved qty (else ordered qty).
--   Before loading, lines keep loaded_qty 0, so the bill used to show no items (LXY-00781).
-- * PO loaded: the loaded qty (none saved = approved qty); a line loaded 0 (cut at loading) stays out of the bill.
-- Same rule for the bill list total (lwb_tax_bill_orders).

CREATE OR REPLACE FUNCTION public.lwb_tax_bill_orders(p_days integer DEFAULT 30)
RETURNS TABLE(order_id uuid, order_no text, order_date date, party text, status text, qty numeric, amount numeric,
              bill_total numeric, bill_saved_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
BEGIN
  IF NOT public.lwb_tax_bill_can() THEN RAISE EXCEPTION 'Tax invoice print is off. Ask Admin to turn it on.'; END IF;
  RETURN QUERY
  SELECT o.id, o.order_no::text, o.order_date::date, btrim(o.customer_name::text), lower(o.status::text),
         x.qty, x.amount, b.grand_total, b.updated_at
  FROM public.orders o
  LEFT JOIN LATERAL (
    SELECT sum(q.v) AS qty, round(sum(q.v * coalesce(q.rate,0)), 2) AS amount
    FROM (SELECT CASE WHEN max(coalesce(nullif(j->>'loaded_qty','')::numeric, 0)) OVER (PARTITION BY i.order_id) > 0
                       THEN coalesce(nullif(j->>'loaded_qty','')::numeric, nullif(j->>'approved_qty','')::numeric, nullif(j->>'ordered_qty','')::numeric, 0)
                       ELSE coalesce(nullif(nullif(j->>'approved_qty','')::numeric, 0), nullif(j->>'ordered_qty','')::numeric, 0) END AS v,
                 nullif(j->>'rate','')::numeric AS rate
          FROM public.order_items i, LATERAL to_jsonb(i) j WHERE i.order_id = o.id) q) x ON true
  LEFT JOIN public.lwb_tax_bills b ON b.order_id = o.id
  WHERE lower(coalesce(o.status::text,'')) NOT IN ('pending','draft','cancelled','canceled','rejected','deleted')
    AND o.order_date::date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - greatest(1, least(coalesce(p_days,30), 400))
  ORDER BY o.order_date DESC, o.order_no DESC
  LIMIT 1000;
END
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_tax_bill_data(p_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE
  o jsonb;
  v_party jsonb;
  v_items jsonb;
  v_saved jsonb;
BEGIN
  IF NOT public.lwb_tax_bill_can() THEN RAISE EXCEPTION 'Tax invoice print is off. Ask Admin to turn it on.'; END IF;
  SELECT to_jsonb(x) INTO o FROM public.orders x WHERE x.id = p_order_id;
  IF o IS NULL THEN RAISE EXCEPTION 'PO not found'; END IF;
  SELECT to_jsonb(c) INTO v_party FROM public.lwb_customer_master c
  WHERE (o ? 'customer_id' AND nullif(o->>'customer_id','') IS NOT NULL AND c.id::text = o->>'customer_id')
     OR upper(btrim(c.customer_name::text)) = upper(btrim(o->>'customer_name'))
  ORDER BY coalesce(c.id::text = o->>'customer_id', false) DESC, coalesce(to_jsonb(c)->>'is_active', 'true') = 'true' DESC
  LIMIT 1;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'sku', l.j->>'sku_name',
           'qty', l.qty,
           'rate', coalesce(nullif(l.j->>'rate','')::numeric, 0),
           'hsn', coalesce(s.j->>'hsn_code', ''),
           'gst', coalesce(nullif(s.j->>'gst_rate','')::numeric, 0),
           'cess', coalesce(nullif(s.j->>'cess_rate','')::numeric, 0)) ORDER BY l.n), '[]'::jsonb)
  INTO v_items
  FROM (SELECT j, row_number() OVER (ORDER BY length(j->>'id'), j->>'id') AS n,
               CASE WHEN max(coalesce(nullif(j->>'loaded_qty','')::numeric, 0)) OVER () > 0
                    THEN coalesce(nullif(j->>'loaded_qty','')::numeric, nullif(j->>'approved_qty','')::numeric, nullif(j->>'ordered_qty','')::numeric, 0)
                    ELSE coalesce(nullif(nullif(j->>'approved_qty','')::numeric, 0), nullif(j->>'ordered_qty','')::numeric, 0) END AS qty
        FROM public.order_items i, LATERAL to_jsonb(i) j WHERE i.order_id = p_order_id) l
  LEFT JOIN LATERAL (SELECT to_jsonb(m) AS j FROM public.sku_master m
                     WHERE upper(btrim(m.sku_name::text)) = upper(btrim(l.j->>'sku_name')) LIMIT 1) s ON true
  WHERE l.qty > 0;
  SELECT jsonb_build_object('bill_date', b.bill_date, 'data', b.data, 'total', b.grand_total, 'saves', b.saves,
           'updated_at', b.updated_at,
           'by', (SELECT p.full_name FROM public.user_profiles p WHERE p.id = coalesce(b.updated_by, b.made_by)))
  INTO v_saved FROM public.lwb_tax_bills b WHERE b.order_id = p_order_id;
  RETURN jsonb_build_object(
    'order', jsonb_build_object('id', o->>'id', 'order_no', o->>'order_no', 'order_date', o->>'order_date',
                                'party', btrim(o->>'customer_name'), 'status', o->>'status'),
    'party', CASE WHEN v_party IS NULL THEN NULL ELSE jsonb_build_object(
               'name', v_party->>'customer_name', 'gstin', v_party->>'gstin', 'pan', v_party->>'pan',
               'address', v_party->>'billing_address', 'city', v_party->>'city', 'state', v_party->>'state',
               'pincode', v_party->>'pincode', 'mobile', v_party->>'mobile') END,
    'items', v_items,
    'saved', v_saved,
    'seller', (SELECT s.seller FROM public.lwb_tax_bill_settings s WHERE s.id = 1),
    'today', (now() AT TIME ZONE 'Asia/Kolkata')::date);
END
$fn$;

REVOKE ALL ON FUNCTION public.lwb_tax_bill_orders(integer), public.lwb_tax_bill_data(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_tax_bill_orders(integer), public.lwb_tax_bill_data(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';

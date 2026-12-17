-- LUXURY WRIST BRAND ERP — WhatsApp / website order: the party's own grade rate and the order weight (17 Dec 2026, Mohit)
--
-- Before: a WhatsApp or website order from a known party's number became a PO at the party's LAST PO rate
-- (0 when never bought), and the party saw no rate and no weight ("our team will confirm the rate").
-- After: the rate is the party's own grade rate, picked the same way as New PO (lwb_rate_grade_pick):
-- from the party's grade down, the first grade whose condition (transport / kg / pallets) the order meets,
-- and that grade's rate for the product's pack (Rate & Scheme > Slab Rate). A product with no grade rate
-- keeps the last PO rate. The order weight is cases x the product's unit weight (SKU master), the same sum
-- as New PO (orderWeightKg) and orders.total_weight.
--
-- Who sees the rate: only the owner of the number. WhatsApp proves the number itself; the website needs the
-- WhatsApp code first (lwb_web_otp_verify token). A number on 0 or 2+ parties sees the weight only.
--
--   * lwb_web_order_quote(party, items, transport): the rates, weight, pallets, total and the "order X kg more
--     for a better rate" hint. Internal (no anon / staff call).
--   * lwb_web_order_quote_web(p): order.html, needs the verify token. lwb_wa_order_quote: the WhatsApp Edge
--     Function (service role).
--   * lwb_web_order_po: the PO now takes the quote's rates (same rates the party was shown).
--   * lwb_web_catalog: each product also gives its unit weight (kg), so the page and the chat add the weight live.
--
-- Safe to run again. No order, bill, stock or ledger data is changed.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_web_order_quote(p_party text, p_items jsonb, p_transport text DEFAULT 'DELIVERY')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_party text := upper(btrim(coalesce(p_party, '')));
  v_tp text := upper(btrim(split_part(coalesce(nullif(p_transport, ''), 'DELIVERY'), '|', 1)));
  v_item jsonb;
  v_sku public.sku_master%ROWTYPE;
  v_qty numeric;
  v_rows jsonb := '[]'::jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_seen text[] := ARRAY[]::text[];
  v_kg numeric := 0;
  v_pal numeric := 0;
  v_cases numeric := 0;
  v_amount numeric := 0;
  v_rated integer := 0;
  v_rate numeric;
  v_from text;
  v_g public.lwb_rate_slabs%ROWTYPE;
  v_start public.lwb_rate_slabs%ROWTYPE;
  v_up public.lwb_rate_slabs%ROWTYPE;
  v_more jsonb;
  v_cash boolean;
  r jsonb;
BEGIN
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;

  -- 1. Products, weight and pallets (same sums as New PO).
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LIMIT 60 LOOP
    CONTINUE WHEN jsonb_typeof(v_item) IS DISTINCT FROM 'object';
    SELECT * INTO v_sku FROM public.sku_master s
      WHERE upper(btrim(s.sku_name)) = upper(btrim(coalesce(v_item->>'sku', ''))) AND s.is_active = true LIMIT 1;
    CONTINUE WHEN NOT FOUND OR upper(btrim(v_sku.sku_name)) = ANY(v_seen);
    v_qty := CASE WHEN coalesce(v_item->>'qty', '') ~ '^[0-9]{1,4}$' THEN (v_item->>'qty')::numeric ELSE 0 END;
    CONTINUE WHEN v_qty <= 0;
    v_seen := array_append(v_seen, upper(btrim(v_sku.sku_name)));
    v_rows := v_rows || jsonb_build_array(jsonb_build_object('sku', v_sku.sku_name, 'qty', v_qty, 'wt', coalesce(v_sku.unit_weight_kg, 0)));
    v_cases := v_cases + v_qty;
    v_kg := v_kg + v_qty * coalesce(v_sku.unit_weight_kg, 0);
    IF coalesce(v_sku.cases_per_pallet, 0) > 0 THEN v_pal := v_pal + v_qty / v_sku.cases_per_pallet; END IF;
  END LOOP;
  v_kg := round(v_kg, 1);
  v_pal := round(v_pal, 2);

  -- 2. The grade this order gets (party's grade, then down the ladder by transport / kg / pallets).
  IF v_party <> '' THEN v_g := public.lwb_rate_grade_pick(v_party, v_tp, v_kg, v_pal); END IF;

  -- 3. Rates: the grade's rate of the pack; else the party's last PO rate.
  FOR r IN SELECT value FROM jsonb_array_elements(v_rows) LOOP
    v_rate := NULL; v_from := NULL;
    IF v_g.code IS NOT NULL THEN
      SELECT sr.rate INTO v_rate FROM public.lwb_rate_pack_skus l
        JOIN public.lwb_rate_slab_rates sr ON sr.pack_id = l.pack_id AND sr.code = v_g.code
        WHERE l.sku_key = upper(btrim(r->>'sku')) AND sr.rate > 0 LIMIT 1;
      IF v_rate IS NOT NULL THEN v_from := 'grade'; END IF;
    END IF;
    IF v_rate IS NULL AND v_party <> '' THEN
      SELECT i.rate INTO v_rate FROM public.orders o JOIN public.order_items i ON i.order_id = o.id
        WHERE upper(btrim(o.customer_name)) = v_party AND upper(btrim(i.sku_name)) = upper(btrim(r->>'sku'))
          AND lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled', 'rejected') AND i.rate > 0
        ORDER BY o.order_date DESC NULLS LAST, o.created_at DESC NULLS LAST LIMIT 1;
      IF v_rate IS NOT NULL THEN v_from := 'last'; END IF;
    END IF;
    IF v_rate IS NOT NULL THEN
      v_rated := v_rated + 1;
      v_amount := v_amount + (r->>'qty')::numeric * v_rate;
    END IF;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'sku', r->>'sku', 'qty', (r->>'qty')::numeric, 'kg', round((r->>'qty')::numeric * (r->>'wt')::numeric, 1),
      'rate', v_rate, 'amount', CASE WHEN v_rate IS NULL THEN NULL ELSE round((r->>'qty')::numeric * v_rate, 2) END, 'from', v_from));
  END LOOP;

  -- 4. Hint: the next better grade of this party's own ladder that a bigger order would get (same transport).
  IF v_g.code IS NOT NULL THEN
    SELECT s.* INTO v_start FROM public.lwb_rate_slabs s
      WHERE s.kind = 'grade' AND s.code = (SELECT c.rate_slab_code FROM public.lwb_customer_master c
                                           WHERE c.rate_slab_code IS NOT NULL AND upper(btrim(c.customer_name)) = v_party
                                           ORDER BY c.rate_slab_at DESC NULLS LAST LIMIT 1);
    IF NOT FOUND THEN
      v_cash := v_party ~ '^CASH\s+SALES?$' OR EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE c.is_cash_sale AND upper(btrim(c.customer_name)) = v_party);
      SELECT s.* INTO v_start FROM public.lwb_rate_slabs s
        WHERE s.kind = 'grade' AND s.active AND s.auto_for = CASE WHEN v_cash THEN 'cash' ELSE 'nograde' END;
    END IF;
    IF v_start.code IS NOT NULL THEN
      SELECT s.* INTO v_up FROM public.lwb_rate_slabs s
        WHERE s.kind = 'grade' AND s.active
          AND (s.sort_no, s.code) >= (v_start.sort_no, v_start.code) AND (s.sort_no, s.code) < (v_g.sort_no, v_g.code)
          AND (s.transport IS NULL OR s.transport = v_tp)
        ORDER BY s.sort_no DESC, s.code DESC LIMIT 1;
      IF v_up.code IS NOT NULL AND (v_up.below_kg IS NULL OR v_up.below_kg > coalesce(v_up.min_kg, 0)) THEN
        v_more := jsonb_strip_nulls(jsonb_build_object(
          'kg', CASE WHEN v_up.min_kg IS NOT NULL AND v_kg < v_up.min_kg THEN ceil(v_up.min_kg - v_kg) END,
          'pallets', CASE WHEN v_up.min_pallets IS NOT NULL AND v_pal < v_up.min_pallets THEN round(v_up.min_pallets - v_pal, 2) END));
        IF v_more = '{}'::jsonb THEN v_more := NULL; END IF;
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object('lines', v_lines, 'cases', v_cases, 'kg', v_kg, 'pallets', v_pal,
    'amount', CASE WHEN v_rated > 0 THEN round(v_amount, 2) END, 'rated', v_rated,
    'grade', v_g.name, 'more', v_more);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_quote(text, jsonb, text) FROM PUBLIC, anon, authenticated;

-- The one active party of this mobile (null when the number is on 0 or 2+ parties).
CREATE OR REPLACE FUNCTION public.lwb_web_order_party_of(p_mobile text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN count(*) = 1 THEN min(c.customer_name) END
  FROM public.lwb_customer_master c
  WHERE c.is_active = true
    AND right(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g'), 10) ~ '^[6-9][0-9]{9}$'
    AND right(regexp_replace(coalesce(c.mobile, ''), '[^0-9]', '', 'g'), 10) = right(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g'), 10);
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_party_of(text) FROM PUBLIC, anon, authenticated;

-- WhatsApp chat (Edge Function lwb-wa-order, service role). WhatsApp itself proves the number.
CREATE OR REPLACE FUNCTION public.lwb_wa_order_quote(p_mobile text, p_items jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT public.lwb_web_order_quote(public.lwb_web_order_party_of(p_mobile), p_items, 'DELIVERY');
$fn$;
REVOKE ALL ON FUNCTION public.lwb_wa_order_quote(text, jsonb) FROM PUBLIC, anon, authenticated;

-- Website order page (no login): rates only with the token from lwb_web_otp_verify for this mobile.
-- Without a good token: the weight only. p = {mobile, token, items:[{sku, qty}]}.
CREATE OR REPLACE FUNCTION public.lwb_web_order_quote_web(p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_mobile text := right(regexp_replace(coalesce(p->>'mobile', ''), '[^0-9]', '', 'g'), 10);
  v_token text := coalesce(p->>'token', '');
  v_ok boolean := false;
  v_q jsonb;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR jsonb_typeof(p->'items') IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  IF v_mobile ~ '^[6-9][0-9]{9}$' AND v_token <> '' THEN
    SELECT EXISTS (SELECT 1 FROM public.lwb_web_order_otp o WHERE o.mobile = v_mobile AND o.token_hash IS NOT NULL
                     AND o.token_expires > now() AND o.token_hash = encode(sha256(convert_to('tok:' || v_token, 'UTF8')), 'hex'))
      INTO v_ok;
  END IF;
  IF v_ok THEN
    RETURN public.lwb_web_order_quote(public.lwb_web_order_party_of(v_mobile), p->'items', 'DELIVERY');
  END IF;
  v_q := public.lwb_web_order_quote(NULL, p->'items', 'DELIVERY');
  RETURN jsonb_build_object('lines', '[]'::jsonb, 'cases', v_q->'cases', 'kg', v_q->'kg', 'pallets', v_q->'pallets');
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_quote_web(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_web_order_quote_web(jsonb) TO anon, authenticated;

-- Known party: the PO, now at the quote's rates (the rates the party was shown).
CREATE OR REPLACE FUNCTION public.lwb_web_order_po(p_web_id bigint, p_customer_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  w public.lwb_web_orders%ROWTYPE;
  v_party public.lwb_customer_master%ROWTYPE;
  v_salesman uuid;
  v_quote jsonb;
  v_lines jsonb;
  v_qty numeric; v_amount numeric; v_weight numeric;
  v_order public.orders%ROWTYPE;
  v_try integer := 0;
BEGIN
  SELECT * INTO w FROM public.lwb_web_orders WHERE id = p_web_id FOR UPDATE;
  IF NOT FOUND OR w.status <> 'WAITING' THEN RAISE EXCEPTION 'Website order not waiting'; END IF;
  SELECT * INTO v_party FROM public.lwb_customer_master WHERE id = p_customer_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Party not found'; END IF;
  SELECT a.salesman_id INTO v_salesman FROM public.lwb_party_salesman a
    JOIN public.user_profiles u ON u.id = a.salesman_id AND u.active = true
    WHERE a.customer_id = v_party.id;

  v_quote := public.lwb_web_order_quote(v_party.customer_name, w.items, 'DELIVERY');

  SELECT jsonb_agg(jsonb_build_object('sku', s.sku_name, 'qty', (x.value->>'qty')::numeric,
           'rate', coalesce((SELECT (q->>'rate')::numeric FROM jsonb_array_elements(v_quote->'lines') q
                             WHERE upper(btrim(q->>'sku')) = upper(btrim(s.sku_name)) AND q->>'rate' IS NOT NULL LIMIT 1), 0),
           'wt', coalesce(s.unit_weight_kg, 0)) ORDER BY x.ordinality)
    INTO v_lines
    FROM jsonb_array_elements(w.items) WITH ORDINALITY x
    JOIN public.sku_master s ON upper(btrim(s.sku_name)) = upper(btrim(x.value->>'sku')) AND s.is_active = true;
  IF v_lines IS NULL OR jsonb_array_length(v_lines) = 0 THEN RAISE EXCEPTION 'No active product left in this order'; END IF;

  SELECT sum((l->>'qty')::numeric), sum((l->>'qty')::numeric * (l->>'rate')::numeric), sum((l->>'qty')::numeric * (l->>'wt')::numeric)
    INTO v_qty, v_amount, v_weight FROM jsonb_array_elements(v_lines) l;

  -- Next LXY- number (same rule as lwb_next_order_no); two orders at the same moment: try again.
  LOOP
    BEGIN
      INSERT INTO public.orders(order_no, order_date, customer_name, transportation, sales_person, status,
          total_qty, total_amount, total_weight, created_by)
      VALUES ((SELECT 'LXY-' || lpad((coalesce(max(substring(o.order_no FROM '^LXY-([0-9]+)$')::bigint), 0) + 1)::text, 5, '0')
                 FROM public.orders o WHERE o.order_no ~ '^LXY-[0-9]+$'),
              now(), v_party.customer_name, 'DELIVERY', 'WEBSITE ORDER', 'pending_approval',
              v_qty, v_amount, v_weight, v_salesman)
      RETURNING * INTO v_order;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      v_try := v_try + 1;
      IF v_try >= 3 THEN RAISE; END IF;
    END;
  END LOOP;

  INSERT INTO public.order_items(order_id, sku_name, ordered_qty, approved_qty, loaded_qty, rate, unit_weight, amount, total_weight)
  SELECT v_order.id, l->>'sku', (l->>'qty')::numeric, (l->>'qty')::numeric, 0, (l->>'rate')::numeric, (l->>'wt')::numeric,
         (l->>'qty')::numeric * (l->>'rate')::numeric, (l->>'qty')::numeric * (l->>'wt')::numeric
  FROM jsonb_array_elements(v_lines) l;

  UPDATE public.lwb_web_orders SET status = 'PO_MADE', customer_name = v_party.customer_name,
    order_id = v_order.id, order_no = v_order.order_no, handled_at = now(),
    handled_by_name = 'Auto (mobile matched' || coalesce(', ' || (v_quote->>'grade') || ' rate', '') || ')'
  WHERE id = w.id;

  RETURN jsonb_build_object('order_id', v_order.id, 'order_no', v_order.order_no);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_po(bigint, uuid) FROM PUBLIC, anon, authenticated;

-- Public product list: + unit weight per case (kg), so the order page and the chat add the weight.
CREATE OR REPLACE FUNCTION public.lwb_web_catalog()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  RETURN jsonb_build_object(
    'brands', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color) ORDER BY c.sort_no, c.name)
      FROM public.lwb_companies c
      WHERE c.active = true
        AND EXISTS (SELECT 1 FROM public.sku_master s WHERE s.company_id = c.id AND s.is_active = true)), '[]'::jsonb),
    'skus', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'name', s.sku_name, 'brand', s.company_id,
          'category', nullif(btrim(coalesce(to_jsonb(s)->>'category','')),''),
          'pcs', nullif(to_jsonb(s)->>'pcs_per_case','')::numeric,
          'unit', coalesce(nullif(to_jsonb(s)->>'pack_unit',''),'CASE'),
          'kg', nullif(to_jsonb(s)->>'unit_weight_kg','')::numeric,
          'img', nullif(to_jsonb(s)->>'image_url',''))
        ORDER BY coalesce(to_jsonb(s)->>'category',''), s.sku_name)
      FROM public.sku_master s
      JOIN public.lwb_companies c ON c.id = s.company_id AND c.active = true
      WHERE s.is_active = true), '[]'::jsonb));
END;
$fn$;

COMMIT;

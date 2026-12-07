-- ROI on a party / order line (Mohit, 7 Dec 2026).
-- "Rate not working for this party -> I use the company ROI (₹ / case) for it." Then that line is not a loss:
-- profit = rate - (landing - ROI), and the line / party shows "ROI ₹X used" in red.
--   * lwb_rate_card_save(p): lines[].roi kept when Admin saves (Rate card "Use ROI").
--   * order_items.roi_used: ₹ / case of ROI used on that PO line.
--   * lwb_order_roi_mark(order_id, lines [{sku, roi}]): Admin marks the PO lines right after saving the PO.
-- Safe to run again.

ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS roi_used numeric(12,2) CHECK (roi_used IS NULL OR roi_used >= 0);

CREATE OR REPLACE FUNCTION public.lwb_rate_card_save(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_party text := btrim(coalesce(p->>'party_name', ''));
  v_date date := public.lwb_party_rate_today();
  v_id bigint; v_no text; v_n integer; v_l jsonb; v_line integer := 0; v_item text; v_rate numeric; v_land numeric; v_roi numeric; v_seen text[] := '{}';
BEGIN
  IF NOT public.lwb_rate_card_can_edit() THEN RAISE EXCEPTION 'You cannot change party rates. Ask Admin for Rate card permission.'; END IF;
  IF v_party = '' THEN RAISE EXCEPTION 'Pick the party.'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION 'Change at least one rate.'; END IF;
  IF jsonb_array_length(p->'lines') > 100 THEN RAISE EXCEPTION 'At most 100 rates at once.'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('lwb_party_rate_offer_no'));
  SELECT count(*) + 1 INTO v_n FROM public.lwb_party_rate_offers WHERE offer_no LIKE 'RO-' || to_char(v_date, 'DDMM') || '-%'
     AND extract(year FROM offer_date) = extract(year FROM v_date);
  LOOP
    v_no := 'RO-' || to_char(v_date, 'DDMM') || '-' || lpad(v_n::text, 2, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.lwb_party_rate_offers WHERE offer_no = v_no);
    v_n := v_n + 1;
  END LOOP;

  INSERT INTO public.lwb_party_rate_offers(offer_no, party_name, party_key, party_code, offer_date, note, created_by, offer_type, valid_from, valid_to)
  VALUES (v_no, v_party, public.lwb_party_rate_key(v_party), nullif(btrim(coalesce(p->>'party_code', '')), ''), v_date,
          'Rate card (Order Entry, on call)', auth.uid(), 'CONTINUOUS', v_date, NULL)
  RETURNING id INTO v_id;

  FOR v_l IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    v_item := btrim(coalesce(v_l->>'item', ''));
    IF v_item = '' THEN CONTINUE; END IF;
    IF public.lwb_party_rate_key(v_item) = ANY(v_seen) THEN RAISE EXCEPTION '% is added twice.', v_item; END IF;
    v_seen := v_seen || public.lwb_party_rate_key(v_item);
    BEGIN v_rate := (v_l->>'rate')::numeric; EXCEPTION WHEN others THEN v_rate := NULL; END;
    IF v_rate IS NULL OR v_rate <= 0 THEN RAISE EXCEPTION 'Enter the rate for %.', v_item; END IF;
    -- landing is kept only when Admin / Sales Head sent it (a salesman's page has no landing)
    BEGIN v_land := CASE WHEN public.lwb_rate_editor() THEN nullif(v_l->>'landing', '')::numeric END; EXCEPTION WHEN others THEN v_land := NULL; END;
    -- ROI passed on to the party (₹ / case): Admin only (Mohit, 7 Dec 2026)
    BEGIN v_roi := CASE WHEN public.lwb_rate_card_is_admin() THEN nullif(v_l->>'roi', '')::numeric END; EXCEPTION WHEN others THEN v_roi := NULL; END;
    IF v_roi IS NOT NULL AND (v_roi <= 0 OR v_roi > 1000) THEN v_roi := NULL; END IF;
    v_line := v_line + 1;
    INSERT INTO public.lwb_party_rate_offer_lines(offer_id, line_no, item, item_key, rate, note, roi, landing)
    VALUES (v_id, v_line, v_item, public.lwb_party_rate_key(v_item), round(v_rate, 2), NULL, round(v_roi, 2), round(v_land, 2));
  END LOOP;
  IF v_line = 0 THEN RAISE EXCEPTION 'Change at least one rate.'; END IF;
  RETURN jsonb_build_object('id', v_id, 'offer_no', v_no);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_card_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_card_save(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_order_roi_mark(p_order_id uuid, p_lines jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_l jsonb; v_roi numeric; v_n integer := 0; v_c integer;
BEGIN
  IF NOT public.lwb_rate_card_is_admin() THEN RAISE EXCEPTION 'Only Admin can use ROI on a PO line.'; END IF;
  IF p_order_id IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RETURN 0; END IF;
  FOR v_l IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    BEGIN v_roi := nullif(v_l->>'roi', '')::numeric; EXCEPTION WHEN others THEN v_roi := NULL; END;
    IF v_roi IS NOT NULL AND (v_roi <= 0 OR v_roi > 1000) THEN v_roi := NULL; END IF;
    UPDATE public.order_items SET roi_used = round(v_roi, 2)
     WHERE order_id = p_order_id AND upper(btrim(sku_name)) = upper(btrim(coalesce(v_l->>'sku', '')));
    GET DIAGNOSTICS v_c = ROW_COUNT; v_n := v_n + v_c;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_order_roi_mark(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_order_roi_mark(uuid, jsonb) TO authenticated;

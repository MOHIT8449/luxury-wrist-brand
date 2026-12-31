-- LUXURY WRIST BRAND ERP — LIST RATE, GRADE RATES AND NEW PACK FROM ALL LISTINGS (31 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_listing_calculator_setup.sql and lwb_roi_when_used_setup.sql).
-- Safe to run again. Nothing is dropped and no rate, party rate, order or bill is changed by running this file.
--
-- Mohit asked (31 Dec 2026): remove the old Rate & Scheme and Slab Rate list pages. What only they could do is now here:
--   * lwb_listing_rates_save(pack, rates, roi grades): list rate, grade rates and order size rates of one pack, all or none,
--     with one Rate Ledger entry. Each rate is sent with the one seen on the screen, so nobody's change is lost.
--   * lwb_rate_pack_new(name, case, GR, MRP, list rate, SKU): a new pack, linked to the SKU in the same step.
--   * lwb_rate_ledger_add(note): the ledger entry of every pack as it is now (used by the two above; not callable by users).

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_rate_ledger_add(p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_rows jsonb; v_settings jsonb;
BEGIN
  -- Same row as lwb_listing_calc_apply writes.
  SELECT coalesce(jsonb_agg(jsonb_build_object('name', a.pack_name, 'gr', a.gr, 'mepd', b.parts->'mepd', 'fb', a.free_bottle,
           'oms', b.parts->'oms', 'qps', a.qps, 'wpl', a.wpl, 'roi', 0, 'land', b.parts->'landing')
         || coalesce((SELECT jsonb_object_agg(s.code, CASE WHEN s.is_base THEN a.slab3_rate ELSE sr.rate END)
                        FROM public.lwb_rate_slabs s
                        LEFT JOIN public.lwb_rate_slab_rates sr ON sr.pack_id = a.id AND sr.code = s.code
                       WHERE s.active), '{}'::jsonb) ORDER BY a.sort_no, a.pack_name), '[]'::jsonb)
    INTO v_rows
    FROM public.lwb_rate_packs a CROSS JOIN LATERAL (SELECT public.lwb_calc_pack_parts(a.id) AS parts) b
   WHERE a.active IS NOT FALSE;
  SELECT to_jsonb(s) INTO v_settings FROM public.lwb_rate_settings s WHERE id = 1;
  INSERT INTO public.lwb_rate_history (created_by, note, settings, rows, valid_from)
  VALUES (auth.uid(), left(p_note, 200), coalesce(v_settings, '{}'::jsonb), v_rows, public.lwb_ist_today());
END
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_listing_rates_save(p_pack uuid, p_rates jsonb, p_roi text[] DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE p public.lwb_rate_packs%ROWTYPE; s public.lwb_rate_slabs%ROWTYPE; x jsonb;
        v_rate numeric; v_old numeric; v_seen numeric; v_n integer := 0; v_parts jsonb; v_msg text := '';
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can change rates.'; END IF;
  IF p_rates IS NOT NULL AND jsonb_typeof(p_rates) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Rates are missing.'; END IF;
  SELECT * INTO p FROM public.lwb_rate_packs WHERE id = p_pack AND active IS NOT FALSE FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pack not found. Refresh the page.'; END IF;

  FOR x IN SELECT * FROM jsonb_array_elements(coalesce(p_rates, '[]'::jsonb)) LOOP
    SELECT * INTO s FROM public.lwb_rate_slabs WHERE code = x->>'code' AND active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Rate not found. Refresh the page.'; END IF;
    v_rate := nullif(x->>'rate', '')::numeric;
    v_seen := nullif(x->>'old', '')::numeric;
    IF v_rate IS NULL OR v_rate::text IN ('NaN', 'Infinity', '-Infinity') OR v_rate <= 0 OR v_rate > 9999999 OR v_rate <> round(v_rate, 2) THEN
      RAISE EXCEPTION '%: enter a rate above 0 with at most 2 decimals.', s.name; END IF;
    IF s.is_base THEN v_old := nullif(p.slab3_rate, 0);
    ELSE
      v_old := NULL;
      SELECT r.rate INTO v_old FROM public.lwb_rate_slab_rates r WHERE r.pack_id = p_pack AND r.code = s.code FOR UPDATE;
    END IF;
    IF v_old IS DISTINCT FROM v_seen THEN
      RAISE EXCEPTION '% was changed by someone else just now. Close this and open it again.', CASE WHEN s.is_base THEN 'List rate' ELSE s.name END; END IF;
    IF v_old IS NOT DISTINCT FROM v_rate THEN CONTINUE; END IF;
    IF s.is_base THEN
      UPDATE public.lwb_rate_packs SET slab3_rate = v_rate, updated_at = now(), updated_by = auth.uid() WHERE id = p_pack;
    ELSE
      INSERT INTO public.lwb_rate_slab_rates (pack_id, code, rate) VALUES (p_pack, s.code, v_rate)
      ON CONFLICT (pack_id, code) DO UPDATE SET rate = EXCLUDED.rate;
    END IF;
    v_msg := v_msg || CASE WHEN v_n > 0 THEN ', ' ELSE '' END || CASE WHEN s.is_base THEN 'List rate' ELSE s.name END || ' ' || trim_scale(v_rate);
    v_n := v_n + 1;
  END LOOP;

  IF p_roi IS NOT NULL THEN
    IF cardinality(p_roi) > 0 AND coalesce(p.roi, 0) <= 0 THEN RAISE EXCEPTION 'This pack has no ROI. Type it in the calculator first.'; END IF;
    PERFORM public.lwb_rate_slab_roi_set(p_pack, p_roi);
  END IF;

  v_parts := public.lwb_calc_pack_parts(p_pack);
  IF v_n > 0 THEN
    -- The landing of a free bottle pack follows the list rate, so the landing kept per SKU (PO profit) is written again.
    PERFORM public.lwb_pack_limits_sync(jsonb_build_array(jsonb_build_object('pack_id', p_pack, 'landing', (v_parts->>'landing')::numeric)));
    PERFORM public.lwb_rate_ledger_add(p.pack_name || ': ' || v_msg);
  END IF;
  RETURN v_parts || jsonb_build_object('changed', v_n);
END
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_rate_pack_new(p_name text, p_case numeric, p_gr numeric, p_mrp numeric DEFAULT NULL,
                                                    p_list numeric DEFAULT NULL, p_sku text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'); v_sku text := upper(btrim(coalesce(p_sku, ''))); v_id uuid; v_parts jsonb;
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can add a pack.'; END IF;
  IF v_name = '' OR length(v_name) > 80 THEN RAISE EXCEPTION 'Enter the pack name (up to 80 letters).'; END IF;
  IF p_case IS NULL OR p_case::text IN ('NaN', 'Infinity') OR p_case <= 0 OR p_case <> round(p_case) OR p_case > 9999 THEN RAISE EXCEPTION 'Enter the pieces in one case.'; END IF;
  IF p_gr IS NULL OR p_gr::text IN ('NaN', 'Infinity') OR p_gr <= 0 OR p_gr <> round(p_gr, 2) OR p_gr > 9999999 THEN RAISE EXCEPTION 'Enter the GR of one case.'; END IF;
  IF p_mrp IS NOT NULL AND (p_mrp::text IN ('NaN', 'Infinity') OR p_mrp <= 0 OR p_mrp > 9999999) THEN RAISE EXCEPTION 'MRP must be above 0.'; END IF;
  IF p_list IS NOT NULL AND (p_list::text IN ('NaN', 'Infinity') OR p_list <= 0 OR p_list <> round(p_list, 2) OR p_list > 9999999) THEN RAISE EXCEPTION 'List rate must be above 0.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_rate_pack_new'));
  IF EXISTS (SELECT 1 FROM public.lwb_rate_packs k WHERE upper(regexp_replace(btrim(k.pack_name), '\s+', ' ', 'g')) = upper(v_name)) THEN
    RAISE EXCEPTION 'A pack named % is already there. Link that one.', v_name; END IF;
  IF v_sku <> '' AND NOT EXISTS (SELECT 1 FROM public.sku_master m WHERE upper(btrim(m.sku_name)) = v_sku) THEN
    RAISE EXCEPTION 'SKU not found. Refresh the page.'; END IF;

  INSERT INTO public.lwb_rate_packs (sort_no, pack_name, case_config, gr, slab3_rate, active, updated_by)
  VALUES ((SELECT coalesce(max(k.sort_no), 0) + 1 FROM public.lwb_rate_packs k), v_name, p_case, p_gr, coalesce(p_list, 0), true, auth.uid())
  RETURNING id INTO v_id;
  PERFORM public.lwb_pack_terms_save(v_id, jsonb_build_array(jsonb_build_object('field', 'gr', 'value', p_gr, 'note', 'New pack'))
    || CASE WHEN p_mrp IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('field', 'mrp', 'value', p_mrp, 'note', 'New pack')) END);
  IF v_sku <> '' THEN
    PERFORM public.lwb_link_rate_skus(jsonb_build_array(jsonb_build_object('sku_name', v_sku, 'pack_id', v_id)));
    v_parts := public.lwb_calc_pack_parts(v_id);
    PERFORM public.lwb_pack_limits_sync(jsonb_build_array(jsonb_build_object('pack_id', v_id, 'landing', (v_parts->>'landing')::numeric)));
  END IF;
  PERFORM public.lwb_rate_ledger_add('New pack: ' || v_name);
  RETURN v_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.lwb_rate_ledger_add(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_listing_rates_save(uuid, jsonb, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.lwb_rate_pack_new(text, numeric, numeric, numeric, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_listing_rates_save(uuid, jsonb, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_rate_pack_new(text, numeric, numeric, numeric, numeric, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

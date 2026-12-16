-- LUXURY WRIST BRAND ERP — "Landing Rate" card on the staff WhatsApp menu (16 Dec 2026, Mohit).
-- Gives the WhatsApp bot the same inputs the Rate List page (rates.html) uses, so the bot works out
-- today's landing / base rate / margin with the same formula. Admin and Sales Head only.
-- Service role only (called by the lwb-wa-order Edge Function). Safe to run again.

CREATE OR REPLACE FUNCTION public.lwb_wa_staff_landing(p_user uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  r text;
  d date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  co uuid;
BEGIN
  SELECT lower(btrim(p.role)) INTO r FROM public.user_profiles p WHERE p.id = p_user AND p.active IS TRUE;
  IF r IS NULL OR r NOT IN ('admin', 'manager') THEN RETURN jsonb_build_object('error', 'not_allowed'); END IF;
  -- Rate List is Coca-Cola only (same as rates.html); no company found = all categories.
  SELECT c.id INTO co FROM public.lwb_companies c WHERE c.name ~* 'coca' LIMIT 1;
  RETURN jsonb_build_object(
    'today', d,
    'settings', (SELECT jsonb_build_object('mepd_pct', s.mepd_pct, 'roi_main', s.roi_main)
                   FROM public.lwb_rate_settings s WHERE s.id = 1),
    'packs', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', k.id, 'pack_name', k.pack_name, 'case_config', k.case_config, 'gr', k.gr,
               'mepd_pct', k.mepd_pct, 'free_bottle', k.free_bottle, 'oms', k.oms, 'qps', k.qps,
               'slab3_rate', k.slab3_rate,
               'cats', (SELECT coalesce(jsonb_agg(DISTINCT upper(btrim(regexp_replace(m.category, '\s+', ' ', 'g')))), '[]'::jsonb)
                          FROM public.lwb_rate_pack_skus l
                          JOIN public.sku_master m ON upper(btrim(m.sku_name)) = l.sku_key
                         WHERE l.pack_id = k.id AND m.is_active IS TRUE AND nullif(btrim(m.category), '') IS NOT NULL
                           AND (co IS NULL OR m.company_id = co)))
             ORDER BY k.sort_no, k.pack_name)
        FROM public.lwb_rate_packs k WHERE k.active IS NOT FALSE), '[]'::jsonb),
    'schemes', coalesce((
      SELECT jsonb_agg(jsonb_build_object('categories', x.categories, 'mepd_pct', x.mepd_pct, 'created_at', x.created_at))
        FROM public.lwb_mepd_schemes x WHERE x.valid_from <= d AND d <= x.valid_to), '[]'::jsonb));
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_wa_staff_landing(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_wa_staff_landing(uuid) TO service_role;

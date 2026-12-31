-- LWB All Listings compact calculator. WPL is an independent pack term, not part of QPS.
-- Apply only through the regular approved migration workflow. No production rates are changed by this migration.
BEGIN;
ALTER TABLE public.lwb_rate_packs ADD COLUMN IF NOT EXISTS wpl numeric(12,2) NOT NULL DEFAULT 0 CHECK (wpl >= 0);
ALTER TABLE public.lwb_pack_terms DROP CONSTRAINT IF EXISTS lwb_pack_terms_field_check;
ALTER TABLE public.lwb_pack_terms ADD CONSTRAINT lwb_pack_terms_field_check CHECK (field IN ('gr','mrp','oms','mepd','roi','qps','wpl'));

CREATE OR REPLACE FUNCTION public.lwb_pack_terms_apply(p_pack uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $f$
DECLARE
  v_day date := public.lwb_ist_today();
  p public.lwb_rate_packs%ROWTYPE;
  t public.lwb_pack_terms%ROWTYPE;
  n_gr numeric; n_mrp numeric; n_oms numeric; n_fb numeric; n_mepd numeric; n_roi numeric; n_qps numeric; n_wpl numeric;
  v_n integer := 0;
BEGIN
  PERFORM set_config('lwb.term_set', '1', true);
  FOR p IN SELECT * FROM public.lwb_rate_packs WHERE p_pack IS NULL OR id = p_pack LOOP
    n_gr := p.gr; n_mrp := p.mrp; n_oms := p.oms; n_fb := p.free_bottle; n_mepd := p.mepd_pct; n_roi := p.roi; n_qps := p.qps; n_wpl := p.wpl;
    t := public.lwb_pack_term_on(p.id, 'gr', v_day);   IF t.id IS NOT NULL THEN n_gr := t.value; END IF;
    t := public.lwb_pack_term_on(p.id, 'mrp', v_day);  IF t.id IS NOT NULL THEN n_mrp := t.value; END IF;
    t := public.lwb_pack_term_on(p.id, 'mepd', v_day); IF t.id IS NOT NULL THEN n_mepd := t.value; END IF;
    t := public.lwb_pack_term_on(p.id, 'roi', v_day);  IF t.id IS NOT NULL THEN n_roi := t.value; END IF;
    t := public.lwb_pack_term_on(p.id, 'qps', v_day);
    IF t.id IS NOT NULL THEN n_qps := t.value;
    ELSIF EXISTS (SELECT 1 FROM public.lwb_pack_terms x WHERE x.pack_id = p.id AND x.field = 'qps') THEN n_qps := 0;  -- QPS scheme over
    END IF;
    t := public.lwb_pack_term_on(p.id, 'wpl', v_day);
    IF t.id IS NOT NULL THEN n_wpl := t.value;
    ELSIF EXISTS (SELECT 1 FROM public.lwb_pack_terms x WHERE x.pack_id = p.id AND x.field = 'wpl') THEN n_wpl := 0;
    END IF;
    t := public.lwb_pack_term_on(p.id, 'oms', v_day);
    IF t.id IS NOT NULL THEN
      IF t.mode = 'bottles' THEN n_fb := t.value; n_oms := NULL; ELSE n_oms := t.value; n_fb := 0; END IF;
    END IF;
    IF (n_gr, n_mrp, n_oms, n_fb, n_mepd, n_roi, n_qps, n_wpl) IS DISTINCT FROM (p.gr, p.mrp, p.oms, p.free_bottle, p.mepd_pct, p.roi, p.qps, p.wpl) THEN
      UPDATE public.lwb_rate_packs SET gr = n_gr, mrp = n_mrp, oms = n_oms, free_bottle = n_fb, mepd_pct = n_mepd,
        roi = n_roi, qps = n_qps, wpl = n_wpl, updated_at = now() WHERE id = p.id;
      v_n := v_n + 1;
    END IF;
  END LOOP;
  PERFORM set_config('lwb.term_set', '', true);
  RETURN v_n;
END
$f$;


CREATE OR REPLACE FUNCTION public.lwb_pack_terms_log()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $f$
DECLARE v_day date := public.lwb_ist_today();
BEGIN
  IF coalesce(current_setting('lwb.term_set', true), '') = '1' THEN RETURN NEW; END IF;
  IF NEW.gr IS DISTINCT FROM OLD.gr THEN
    INSERT INTO public.lwb_pack_terms(pack_id, field, value, valid_from, source) VALUES (NEW.id, 'gr', NEW.gr, v_day, 'rate_page'); END IF;
  IF NEW.mrp IS DISTINCT FROM OLD.mrp AND NEW.mrp IS NOT NULL THEN
    INSERT INTO public.lwb_pack_terms(pack_id, field, value, valid_from, source) VALUES (NEW.id, 'mrp', NEW.mrp, v_day, 'rate_page'); END IF;
  IF NEW.mepd_pct IS DISTINCT FROM OLD.mepd_pct AND NEW.mepd_pct IS NOT NULL THEN
    INSERT INTO public.lwb_pack_terms(pack_id, field, value, valid_from, source) VALUES (NEW.id, 'mepd', NEW.mepd_pct, v_day, 'rate_page'); END IF;
  IF NEW.roi IS DISTINCT FROM OLD.roi AND NEW.roi IS NOT NULL THEN
    INSERT INTO public.lwb_pack_terms(pack_id, field, value, valid_from, source) VALUES (NEW.id, 'roi', NEW.roi, v_day, 'rate_page'); END IF;
  IF NEW.qps IS DISTINCT FROM OLD.qps THEN
    INSERT INTO public.lwb_pack_terms(pack_id, field, value, valid_from, source) VALUES (NEW.id, 'qps', NEW.qps, v_day, 'rate_page'); END IF;
  IF NEW.wpl IS DISTINCT FROM OLD.wpl THEN
    INSERT INTO public.lwb_pack_terms(pack_id, field, value, valid_from, source) VALUES (NEW.id, 'wpl', NEW.wpl, v_day, 'rate_page'); END IF;
  IF (NEW.oms, NEW.free_bottle) IS DISTINCT FROM (OLD.oms, OLD.free_bottle) THEN
    IF coalesce(NEW.free_bottle, 0) > 0 THEN
      INSERT INTO public.lwb_pack_terms(pack_id, field, mode, value, valid_from, source) VALUES (NEW.id, 'oms', 'bottles', NEW.free_bottle, v_day, 'rate_page');
    ELSIF NEW.oms IS NOT NULL THEN
      INSERT INTO public.lwb_pack_terms(pack_id, field, mode, value, valid_from, source) VALUES (NEW.id, 'oms', 'cash', NEW.oms, v_day, 'rate_page');
    END IF;
  END IF;
  RETURN NEW;
END
$f$;

CREATE OR REPLACE FUNCTION public.lwb_pack_terms_save(p_pack uuid, p_terms jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $f$
DECLARE
  x jsonb; v_field text; v_mode text; v_val numeric; v_from date; v_to date;
  v_name text; v_n integer := 0; v_msg text := ''; v_lab text;
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can change SKU prices.'; END IF;
  SELECT pack_name INTO v_name FROM public.lwb_rate_packs WHERE id = p_pack;
  IF v_name IS NULL THEN RAISE EXCEPTION 'Pack not found. Refresh the page.'; END IF;
  IF p_terms IS NULL OR jsonb_typeof(p_terms) <> 'array' OR jsonb_array_length(p_terms) = 0 THEN RAISE EXCEPTION 'Nothing to save.'; END IF;
  FOR x IN SELECT * FROM jsonb_array_elements(p_terms) LOOP
    v_field := lower(btrim(coalesce(x->>'field', '')));
    IF v_field NOT IN ('gr','mrp','oms','mepd','roi','qps','wpl') THEN RAISE EXCEPTION 'Unknown field %', v_field; END IF;
    v_mode := CASE WHEN v_field = 'oms' THEN coalesce(nullif(x->>'mode', ''), 'cash') END;
    IF v_mode IS NOT NULL AND v_mode NOT IN ('cash','bottles') THEN RAISE EXCEPTION 'OMS type must be Cash-off or Free bottles.'; END IF;
    v_val := nullif(x->>'value', '')::numeric;
    IF v_val IS NULL OR v_val < 0 THEN RAISE EXCEPTION 'Enter a number for %', upper(v_field); END IF;
    IF v_field = 'mepd' AND v_val > 100 THEN RAISE EXCEPTION 'MEPD must be 0 to 100 %%.'; END IF;
    v_from := coalesce(nullif(x->>'from', '')::date, public.lwb_ist_today());
    v_to := nullif(x->>'to', '')::date;
    IF v_to IS NOT NULL AND v_to < v_from THEN RAISE EXCEPTION '% : "To" date is before "From" date.', upper(v_field); END IF;
    INSERT INTO public.lwb_pack_terms(pack_id, field, mode, value, valid_from, valid_to, note)
      VALUES (p_pack, v_field, v_mode, v_val, v_from, v_to, nullif(btrim(coalesce(x->>'note', '')), ''));
    v_lab := CASE v_field WHEN 'mepd' THEN 'MEPD ' || trim_scale(v_val) || '%'
      WHEN 'oms' THEN CASE v_mode WHEN 'bottles' THEN 'OMS ' || trim_scale(v_val) || ' free bottles' ELSE 'OMS ₹' || trim_scale(v_val) END
      ELSE upper(v_field) || ' ₹' || trim_scale(v_val) END
      || ' from ' || to_char(v_from, 'DD Mon') || coalesce(' to ' || to_char(v_to, 'DD Mon'), '');
    v_msg := v_msg || CASE WHEN v_n > 0 THEN ', ' ELSE '' END || v_lab;
    v_n := v_n + 1;
  END LOOP;
  PERFORM public.lwb_pack_terms_apply(p_pack);
  BEGIN
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
    SELECT u.id, 'SKU price changed', left(v_name || ': ' || v_msg, 480), 'RATE_CHANGE'
      FROM public.user_profiles u
     WHERE u.active AND lower(btrim(u.role)) IN ('admin','manager') AND u.id IS DISTINCT FROM auth.uid();
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN v_n;
END
$f$;


CREATE OR REPLACE FUNCTION public.lwb_profit_landing()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_admin boolean := public.lwb_price_admin();
        v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
        v_set public.lwb_rate_settings%ROWTYPE;
        v_parts jsonb := '{}'::jsonb;
BEGIN
  IF NOT public.lwb_price_can_see() THEN RETURN NULL; END IF;
  SELECT * INTO v_set FROM public.lwb_rate_settings WHERE id = 1;
  SELECT coalesce(jsonb_object_agg(x.k, x.v), '{}'::jsonb) INTO v_parts FROM (
    SELECT s.sku_key AS k, jsonb_build_object(
      'pack', p.pack_name, 'category', c.category,
      'case_config', p.case_config, 'gr', p.gr, 'free_bottle', p.free_bottle, 'oms', p.oms, 'qps', p.qps, 'wpl', p.wpl,
      'slab3_rate', p.slab3_rate, 'roi', 0,  -- landing is without ROI; the page takes off the ROI used on the line
      'mepd_pct', coalesce(m.mepd_pct, p.mepd_pct, v_set.mepd_pct, 0),
      'mepd_from', CASE WHEN m.mepd_pct IS NOT NULL THEN 'scheme' WHEN p.mepd_pct IS NOT NULL THEN 'pack' ELSE 'default' END,
      'scheme_to', m.valid_to, 'scheme_note', m.note) AS v
    FROM public.lwb_rate_pack_skus s
    JOIN public.lwb_rate_packs p ON p.id = s.pack_id AND p.active IS NOT FALSE
    LEFT JOIN LATERAL (SELECT sm.category FROM public.sku_master sm
                       WHERE upper(btrim(sm.sku_name)) = s.sku_key AND nullif(btrim(sm.category), '') IS NOT NULL
                       LIMIT 1) c ON true
    LEFT JOIN LATERAL (SELECT ms.mepd_pct, ms.valid_to, ms.note FROM public.lwb_mepd_schemes ms
                       WHERE c.category IS NOT NULL AND v_day BETWEEN ms.valid_from AND ms.valid_to
                         AND EXISTS (SELECT 1 FROM unnest(ms.categories) x
                                     WHERE upper(regexp_replace(btrim(x), '\s+', ' ', 'g'))
                                         = upper(regexp_replace(btrim(c.category), '\s+', ' ', 'g')))
                       ORDER BY ms.created_at DESC LIMIT 1) m ON true) x;
  RETURN jsonb_build_object(
    'admin', v_admin,
    'landing', coalesce((SELECT jsonb_object_agg(x.k, x.landing) FROM (
        SELECT DISTINCT ON (upper(btrim(l.sku_key))) upper(btrim(l.sku_key)) AS k, l.landing
        FROM public.lwb_sku_price_limits l WHERE l.landing IS NOT NULL
        ORDER BY upper(btrim(l.sku_key)), l.updated_at DESC NULLS LAST) x), '{}'::jsonb),
    'parts', v_parts,
    'viewers', CASE WHEN v_admin THEN coalesce((SELECT jsonb_agg(v.user_id) FROM public.lwb_price_viewers v), '[]'::jsonb)
                    ELSE '[]'::jsonb END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_profit_landing() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_profit_landing() TO authenticated;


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
               'mepd_pct', k.mepd_pct, 'free_bottle', k.free_bottle, 'oms', k.oms, 'qps', k.qps, 'wpl', k.wpl,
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

CREATE OR REPLACE FUNCTION public.lwb_party_rate_pack_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_keys text[];
BEGIN
  IF (NEW.gr, NEW.mepd_pct, NEW.oms, NEW.qps, NEW.wpl, NEW.free_bottle, NEW.case_config)
     IS NOT DISTINCT FROM (OLD.gr, OLD.mepd_pct, OLD.oms, OLD.qps, OLD.wpl, OLD.free_bottle, OLD.case_config) THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT k) INTO v_keys FROM (
    SELECT public.lwb_party_rate_key(NEW.pack_name) AS k
    UNION SELECT public.lwb_party_rate_key(OLD.pack_name)
    UNION SELECT public.lwb_party_rate_key(s.sku_key) FROM public.lwb_rate_pack_skus s WHERE s.pack_id = NEW.id) x;
  -- Grade lines: landing changed = special rate ends, back to the grade rate (Mohit, 4 Dec 2026).
  UPDATE public.lwb_party_rate_offer_lines l
     SET diff = 0, rate = coalesce((SELECT r.rate FROM public.lwb_rate_slab_rates r WHERE r.pack_id = NEW.id AND r.code = l.grade_code), l.rate),
         recheck_at = NULL, recheck_note = NULL
    FROM public.lwb_party_rate_offers o
   WHERE o.id = l.offer_id AND l.item_key = ANY(v_keys) AND l.grade_code IS NOT NULL
     AND o.status = 'ACTIVE' AND public.lwb_party_rate_state(o) IN ('RUNNING','UPCOMING');
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_rate_pack_changed() FROM PUBLIC, anon, authenticated;


DROP TRIGGER IF EXISTS lwb_rate_ask_rate_end_pack ON public.lwb_rate_packs;
CREATE TRIGGER lwb_rate_ask_rate_end_pack AFTER UPDATE ON public.lwb_rate_packs FOR EACH ROW
  WHEN ((NEW.gr, NEW.mepd_pct, NEW.oms, NEW.qps, NEW.wpl, NEW.free_bottle, NEW.case_config)
        IS DISTINCT FROM (OLD.gr, OLD.mepd_pct, OLD.oms, OLD.qps, OLD.wpl, OLD.free_bottle, OLD.case_config))
  EXECUTE FUNCTION public.lwb_rate_ask_rate_end();


-- Same precedence as All Listings / Rate & Scheme, covering every SKU linked to the pack.
CREATE OR REPLACE FUNCTION public.lwb_calc_effective_mepd(p_pack uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
SELECT jsonb_build_object('pct',coalesce(s.mepd_pct,p.mepd_pct,(SELECT mepd_pct FROM public.lwb_rate_settings WHERE id=1),0),
                          'scheme',s.mepd_pct IS NOT NULL)
FROM public.lwb_rate_packs p
LEFT JOIN LATERAL (
  SELECT ms.mepd_pct
  FROM public.lwb_mepd_schemes ms
  WHERE public.lwb_ist_today() BETWEEN ms.valid_from AND ms.valid_to
    AND EXISTS (
      SELECT 1 FROM public.lwb_rate_pack_skus k
      JOIN public.sku_master sm ON upper(btrim(sm.sku_name))=k.sku_key
      CROSS JOIN LATERAL unnest(ms.categories) a(cat)
      WHERE k.pack_id=p.id AND upper(regexp_replace(btrim(a.cat),'\s+',' ','g'))=upper(regexp_replace(btrim(sm.category),'\s+',' ','g'))
    )
  ORDER BY ms.created_at DESC LIMIT 1
) s ON true WHERE p.id=p_pack
$fn$;
REVOKE ALL ON FUNCTION public.lwb_calc_effective_mepd(uuid) FROM PUBLIC, anon, authenticated;

-- Invert the existing Slab 3 free-bottle margin equation. Explicit margin is before ROI;
-- applicable party ROI is a separate preview, never changes the standard list rate.
CREATE OR REPLACE FUNCTION public.lwb_calc_pack_parts(p_pack uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE p public.lwb_rate_packs%ROWTYPE; e numeric; h numeric; g numeric; gross numeric; m numeric; j numeric;
BEGIN
  SELECT * INTO p FROM public.lwb_rate_packs WHERE id=p_pack;
  IF NOT FOUND THEN RETURN NULL; END IF;
  e := p.gr * (public.lwb_calc_effective_mepd(p_pack)->>'pct')::numeric / 100;
  h := coalesce(p.qps,0)+coalesce(p.wpl,0);
  IF p.free_bottle>0 AND p.case_config>0 THEN
    gross := p.gr/p.case_config*p.free_bottle;
    m := round((p.slab3_rate-(p.gr-e-h-gross))/(1+p.free_bottle/p.case_config),2);
    g := gross-m/p.case_config*p.free_bottle;
  ELSE
    g := coalesce(p.oms,0);
    m := round(p.slab3_rate-(p.gr-e-h-g),2);
  END IF;
  j := round(p.gr-e-g-h,2);
  RETURN jsonb_build_object('mepd',round(e,2),'oms',round(g,2),'landing',j,'margin',m,'list_rate',p.slab3_rate);
END
$fn$;
REVOKE ALL ON FUNCTION public.lwb_calc_pack_parts(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_listing_calc_apply(
  p_pack uuid, p_sku text, p_updated_at timestamptz, p_effective_mepd numeric,
  p_values jsonb, p_expected_rate numeric, p_rates jsonb DEFAULT '[]'::jsonb  -- p_rates = [{code, rate}]: grade rates changed in the same save
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  p public.lwb_rate_packs%ROWTYPE; cur jsonb; after_parts jsonb; terms jsonb := '[]'::jsonb;
  pct numeric; q numeric; w numeric; ro numeric; om numeric; m numeric;
  mode text; gross numeric; deduction numeric; land numeric; rate numeric; current_oms numeric;
  inherited_roi numeric; v_day date := public.lwb_ist_today(); snapshot jsonb; v_settings jsonb;
  g jsonb; g_rate numeric;
BEGIN
  -- ROI and pricing details are Admin-only here, matching the listing's With ROI visibility.
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE id=auth.uid() AND active IS TRUE AND lower(btrim(role))='admin')
    THEN RAISE EXCEPTION 'Only Admin may apply this calculator.'; END IF;
  IF jsonb_typeof(p_values) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid pricing values.'; END IF;
  SELECT * INTO p FROM public.lwb_rate_packs WHERE id=p_pack AND active IS NOT FALSE FOR UPDATE;
  IF NOT FOUND OR p.updated_at IS DISTINCT FROM p_updated_at THEN RAISE EXCEPTION 'Rate pack changed; reload and retry.'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.lwb_rate_pack_skus WHERE pack_id=p_pack AND sku_key=upper(btrim(p_sku)))
    THEN RAISE EXCEPTION 'SKU linkage changed; reload and retry.'; END IF;
  cur := public.lwb_calc_effective_mepd(p_pack);
  IF (cur->>'pct')::numeric IS DISTINCT FROM p_effective_mepd THEN RAISE EXCEPTION 'MEPD scheme changed; reload and retry.'; END IF;
  pct := (p_values->>'mepd')::numeric; q := (p_values->>'qps')::numeric; w := (p_values->>'wpl')::numeric;
  ro := (p_values->>'roi')::numeric; om := (p_values->>'oms')::numeric; m := (p_values->>'margin')::numeric;
  mode := p_values->>'mode';
  IF mode NOT IN ('cash','bottles') OR mode IS NULL OR EXISTS (
    SELECT 1 FROM unnest(ARRAY[pct,q,w,ro,om,m]) AS v(x) WHERE x IS NULL OR x::text IN ('NaN','Infinity','-Infinity') OR abs(x)>99999999
  ) OR least(pct,q,w,ro,om)<0  -- only the margin may be below 0 (a pack sold under its landing)
   OR pct>100 OR pct<>round(pct,4) OR q<>round(q,2) OR w<>round(w,2) OR ro<>round(ro,2) OR om<>round(om,2) OR m<>round(m,2)
    THEN RAISE EXCEPTION 'Enter valid pricing values.'; END IF;
  IF (cur->>'scheme')::boolean AND pct<>p_effective_mepd THEN RAISE EXCEPTION 'Active MEPD category scheme takes precedence.'; END IF;
  IF p.gr<=0 OR (mode='bottles' AND (p.case_config<=0 OR om<=0)) THEN RAISE EXCEPTION 'Set GR and case configuration / free bottles.'; END IF;
  gross := CASE WHEN mode='bottles' THEN p.gr/p.case_config*om ELSE om END;
  deduction := CASE WHEN mode='bottles' THEN gross-m/p.case_config*om ELSE gross END;
  land := p.gr-p.gr*pct/100-deduction-q-w;
  rate := round(land+m,2);
  -- The margin is kept in paise, so a free bottle pack can come 1 paisa off its whole-rupee rate (675 -> 675.01):
  -- take the whole rupee when it gives the same margin. Same rule as listing-calculator.js.
  IF rate<>round(rate) AND abs(round(rate)-rate)<=0.01 AND round(CASE WHEN mode='bottles'
      THEN (round(rate)-(p.gr-p.gr*pct/100-q-w-gross))/(1+om/p.case_config) ELSE round(rate)-land END,2)=m THEN rate := round(rate); END IF;
  IF deduction<0 OR land<0 OR rate<=0 OR p_expected_rate IS DISTINCT FROM rate THEN RAISE EXCEPTION 'Invalid or changed calculation; refresh and review.'; END IF;

  -- Save only changed terms. Explicit zero is valid; inherited MEPD / ROI stay inherited if unchanged.
  IF pct<>p_effective_mepd THEN terms := terms||jsonb_build_array(jsonb_build_object('field','mepd','value',pct)); END IF;
  current_oms := CASE WHEN coalesce(p.free_bottle,0)>0 THEN p.free_bottle ELSE coalesce(p.oms,0) END;
  IF om<>current_oms OR mode<>(CASE WHEN coalesce(p.free_bottle,0)>0 THEN 'bottles' ELSE 'cash' END)
    THEN terms := terms||jsonb_build_array(jsonb_build_object('field','oms','mode',mode,'value',om)); END IF;
  IF q<>coalesce(p.qps,0) THEN terms := terms||jsonb_build_array(jsonb_build_object('field','qps','value',q)); END IF;
  IF w<>coalesce(p.wpl,0) THEN terms := terms||jsonb_build_array(jsonb_build_object('field','wpl','value',w)); END IF;
  -- Match LWBLandingList.roiOf: pack override wins, otherwise company ROI unless a linked category is excluded.
  SELECT coalesce(p.roi,(SELECT CASE WHEN EXISTS(
    SELECT 1 FROM public.lwb_rate_pack_skus k JOIN public.sku_master sm ON upper(btrim(sm.sku_name))=k.sku_key
      CROSS JOIN LATERAL unnest(coalesce(s.no_roi_categories,ARRAY[]::text[])) z(cat)
     WHERE k.pack_id=p_pack AND upper(btrim(sm.category))=upper(btrim(z.cat))
  ) THEN 0 ELSE coalesce(s.roi_per_case,0) END FROM public.lwb_party_roi_settings s WHERE s.id=1),0) INTO inherited_roi;
  IF inherited_roi IS DISTINCT FROM (p_values->>'old_roi')::numeric THEN RAISE EXCEPTION 'ROI settings changed; reload and retry.'; END IF;
  IF ro<>inherited_roi THEN terms := terms||jsonb_build_array(jsonb_build_object('field','roi','value',ro)); END IF;
  IF jsonb_array_length(terms)>0 THEN
    SELECT jsonb_agg(v||jsonb_build_object('from',v_day,'note','All Listings calculator')) INTO terms FROM jsonb_array_elements(terms) AS t(v);
    PERFORM public.lwb_pack_terms_save(p_pack,terms);
  END IF;
  IF rate IS DISTINCT FROM p.slab3_rate THEN
    UPDATE public.lwb_rate_packs SET slab3_rate=rate,updated_at=now(),updated_by=auth.uid() WHERE id=p_pack;
  END IF;
  -- Grade rates picked in the same step (same checks as lwb_grade_rates_change; the ledger entry below has them).
  FOR g IN SELECT * FROM jsonb_array_elements(coalesce(p_rates,'[]'::jsonb)) LOOP
    g_rate := round(nullif(g->>'rate','')::numeric,2);
    IF NOT EXISTS (SELECT 1 FROM public.lwb_rate_slabs s WHERE s.code=g->>'code' AND s.kind IN ('grade','focus') AND s.active AND NOT s.is_base)
      THEN RAISE EXCEPTION 'Grade not found. Refresh the page.'; END IF;
    IF g_rate IS NULL OR g_rate::text IN ('NaN','Infinity') OR g_rate<=0 THEN RAISE EXCEPTION 'Enter a grade rate above 0.'; END IF;
    INSERT INTO public.lwb_rate_slab_rates(pack_id,code,rate) VALUES(p_pack,g->>'code',g_rate)
      ON CONFLICT (pack_id,code) DO UPDATE SET rate=EXCLUDED.rate WHERE lwb_rate_slab_rates.rate IS DISTINCT FROM EXCLUDED.rate;
  END LOOP;
  after_parts := public.lwb_calc_pack_parts(p_pack);
  IF abs((after_parts->>'margin')::numeric-m)>0.01 OR abs((after_parts->>'landing')::numeric-round(land,2))>0.01
    THEN RAISE EXCEPTION 'Saved calculation differs from Rate & Scheme; nothing was changed.'; END IF;
  PERFORM public.lwb_pack_limits_sync(jsonb_build_array(jsonb_build_object('pack_id',p_pack,'landing',(after_parts->>'landing')::numeric)));

  -- Snapshot all packs as in Rate & Scheme; slab rates not changed above stay as they are.
  SELECT coalesce(jsonb_agg(jsonb_build_object('name',a.pack_name,'gr',a.gr,'mepd',parts->'mepd',
      'fb',a.free_bottle,'oms',parts->'oms','qps',a.qps,'wpl',a.wpl,'roi',0,'land',parts->'landing')
      || coalesce((SELECT jsonb_object_agg(s.code,CASE WHEN s.is_base THEN a.slab3_rate ELSE sr.rate END)
                    FROM public.lwb_rate_slabs s LEFT JOIN public.lwb_rate_slab_rates sr ON sr.pack_id=a.id AND sr.code=s.code
                    WHERE s.active),'{}'::jsonb) ORDER BY a.sort_no,a.pack_name),'[]'::jsonb)
    INTO snapshot FROM public.lwb_rate_packs a CROSS JOIN LATERAL (SELECT public.lwb_calc_pack_parts(a.id) AS parts) b
    WHERE a.active IS NOT FALSE;
  SELECT to_jsonb(s) INTO v_settings FROM public.lwb_rate_settings s WHERE id=1;
  INSERT INTO public.lwb_rate_history(created_by,note,settings,rows,valid_from)
    VALUES(auth.uid(),'All Listings calculator: '||p.pack_name,coalesce(v_settings,'{}'::jsonb),snapshot,v_day);
  RETURN after_parts;
END
$fn$;
REVOKE ALL ON FUNCTION public.lwb_listing_calc_apply(uuid,text,timestamptz,numeric,jsonb,numeric,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_listing_calc_apply(uuid,text,timestamptz,numeric,jsonb,numeric,jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION public.lwb_rate_history_fix(
  p_id bigint, p_pack text, p_values jsonb, p_valid_from date, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_h public.lwb_rate_history%ROWTYPE;
  v_rows jsonb := '[]'::jsonb; v_r jsonb; v_old jsonb; v_new jsonb; v_k text; v_v jsonb;
  v_found boolean := false; v_vf date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) = 'admin') THEN
    RAISE EXCEPTION 'Only Admin can fix an old Rate Ledger entry.';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN RAISE EXCEPTION 'Write why this entry is being fixed.'; END IF;
  SELECT * INTO v_h FROM public.lwb_rate_history WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rate Ledger entry not found.'; END IF;
  v_vf := coalesce(p_valid_from, v_h.valid_from);
  IF v_vf IS NOT NULL AND v_vf > (now() AT TIME ZONE 'Asia/Kolkata')::date + 60 THEN
    RAISE EXCEPTION 'Valid from date is too far ahead.';
  END IF;

  IF nullif(btrim(coalesce(p_pack, '')), '') IS NOT NULL THEN
    IF jsonb_typeof(coalesce(p_values, 'null'::jsonb)) <> 'object' THEN RAISE EXCEPTION 'New values are missing.'; END IF;
    FOR v_r IN SELECT * FROM jsonb_array_elements(coalesce(v_h.rows, '[]'::jsonb)) LOOP
      IF NOT v_found AND upper(btrim(v_r->>'name')) = upper(btrim(p_pack)) THEN
        v_found := true; v_old := v_r; v_new := v_r;
        FOR v_k, v_v IN SELECT * FROM jsonb_each(p_values) LOOP
          IF v_k NOT IN ('gr','mepd','fb','oms','qps','wpl','roi','land') AND v_k !~ '^s[0-9]+$' THEN
            RAISE EXCEPTION 'Unknown field %', v_k;
          END IF;
          IF jsonb_typeof(v_v) <> 'number' OR (v_v)::text::numeric < 0 THEN
            RAISE EXCEPTION 'Enter a number 0 or more for %', v_k;
          END IF;
          v_new := jsonb_set(v_new, ARRAY[v_k], v_v, true);
        END LOOP;
        v_r := v_new;
      END IF;
      v_rows := v_rows || jsonb_build_array(v_r);
    END LOOP;
    IF NOT v_found THEN RAISE EXCEPTION 'Pack % is not in this ledger entry.', p_pack; END IF;
  ELSE
    v_rows := v_h.rows;
  END IF;

  IF v_old IS NOT DISTINCT FROM v_new AND v_vf IS NOT DISTINCT FROM v_h.valid_from THEN
    RAISE EXCEPTION 'Nothing changed.';
  END IF;

  UPDATE public.lwb_rate_history SET rows = v_rows, valid_from = v_vf, fixed_at = now(), fix_count = fix_count + 1
   WHERE id = p_id;
  INSERT INTO public.lwb_rate_history_fixes(history_id, pack_name, old_row, new_row, old_valid_from, new_valid_from, reason, created_by)
  VALUES (p_id, nullif(btrim(coalesce(p_pack, '')), ''), v_old, v_new, v_h.valid_from, v_vf, btrim(p_reason), auth.uid());
  RETURN jsonb_build_object('id', p_id, 'row', v_new, 'valid_from', v_vf);
END;
$fn$;

COMMIT;
NOTIFY pgrst, 'reload schema';

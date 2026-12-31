-- Free bottle OMS, ₹1 less per bottle (Mohit, 31 Dec 2026):
--   OMS = free bottles x (GR / case - 1) - free bottles x (margin / case)
--   GR 496, 28 a case, 3.2 free, margin 10: 3.2 x 16.71 - 3.2 x 0.357 = 52.34.
-- The calculator saves the landing only; the list rate stays (keep_rate).
-- Replaces two functions of lwb_listing_calculator_setup.sql: run this file again after that one. Safe to run twice.
BEGIN;
SET LOCAL lock_timeout = '60s';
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
    gross := (p.gr/p.case_config-1)*p.free_bottle;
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
  gross := CASE WHEN mode='bottles' THEN (p.gr/p.case_config-1)*om ELSE om END;
  deduction := CASE WHEN mode='bottles' THEN gross-m/p.case_config*om ELSE gross END;
  -- keep_rate: only the landing is worked out, the list rate stays and our margin follows from it (Mohit, 31 Dec 2026).
  IF (p_values->>'keep_rate')::boolean THEN
    IF mode='bottles' AND coalesce(p.slab3_rate,0)<=0 THEN RAISE EXCEPTION 'Set the list rate of this pack first.'; END IF;
    m := CASE WHEN coalesce(p.slab3_rate,0)<=0 THEN 0 WHEN mode='bottles' THEN round((p.slab3_rate-(p.gr-p.gr*pct/100-q-w-gross))/(1+om/p.case_config),2)
              ELSE round(p.slab3_rate-(p.gr-p.gr*pct/100-gross-q-w),2) END;
    deduction := CASE WHEN mode='bottles' THEN gross-m/p.case_config*om ELSE gross END;
  END IF;
  land := p.gr-p.gr*pct/100-deduction-q-w;
  rate := round(land+m,2);
  -- The margin is kept in paise, so a free bottle pack can come 1 paisa off its whole-rupee rate (675 -> 675.01):
  -- take the whole rupee when it gives the same margin. Same rule as listing-calculator.js.
  IF rate<>round(rate) AND abs(round(rate)-rate)<=0.01 AND round(CASE WHEN mode='bottles'
      THEN (round(rate)-(p.gr-p.gr*pct/100-q-w-gross))/(1+om/p.case_config) ELSE round(rate)-land END,2)=m THEN rate := round(rate); END IF;
  IF (p_values->>'keep_rate')::boolean THEN
    rate := p.slab3_rate;
    IF coalesce(abs((p_values->>'landing')::numeric-land),1)>0.011 THEN RAISE EXCEPTION 'Invalid or changed calculation; refresh and review.'; END IF;
  END IF;
  IF deduction<0 OR land<0 OR (rate<=0 AND NOT coalesce((p_values->>'keep_rate')::boolean,false)) OR p_expected_rate IS DISTINCT FROM rate THEN RAISE EXCEPTION 'Invalid or changed calculation; refresh and review.'; END IF;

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
  IF (coalesce(p.slab3_rate,0)>0 AND abs((after_parts->>'margin')::numeric-m)>0.01) OR abs((after_parts->>'landing')::numeric-round(land,2))>0.01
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

-- Stored landing of the free bottle SKUs (profit, minimum rate) with the new sum, and one Rate Ledger entry with the new landings.
-- The formula changed, not the company rate: the trigger that ends special rates on a new landing rests during this update.
DO $do$
DECLARE v_rows jsonb; v_last jsonb; v_settings jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='lwb_rate_ask_min_end' AND tgrelid='public.lwb_sku_price_limits'::regclass) THEN
    ALTER TABLE public.lwb_sku_price_limits DISABLE TRIGGER lwb_rate_ask_min_end; END IF;
  WITH n AS (
    SELECT s.sku_key, (public.lwb_calc_pack_parts(p.id)->>'landing')::numeric AS land, p.min_margin
      FROM public.lwb_rate_packs p JOIN public.lwb_rate_pack_skus s ON s.pack_id=p.id
     WHERE p.free_bottle>0 AND p.case_config>0 AND p.gr>0 AND p.slab3_rate>0 AND p.active IS NOT FALSE),
  u AS (
    UPDATE public.lwb_sku_price_limits l SET landing=n.land, min_rate=CASE WHEN n.min_margin IS NOT NULL THEN n.land+n.min_margin ELSE l.min_rate END, updated_at=now()
      FROM n WHERE l.sku_key=n.sku_key AND l.landing IS NOT NULL AND l.landing IS DISTINCT FROM n.land
    RETURNING l.sku_key,l.landing,l.min_rate,l.std_rate)
  INSERT INTO public.lwb_sku_price_history(sku_key,landing,min_rate,std_rate) SELECT sku_key,landing,min_rate,std_rate FROM u;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='lwb_rate_ask_min_end' AND tgrelid='public.lwb_sku_price_limits'::regclass) THEN
    ALTER TABLE public.lwb_sku_price_limits ENABLE TRIGGER lwb_rate_ask_min_end; END IF;

  SELECT h.rows,h.settings INTO v_last,v_settings FROM public.lwb_rate_history h ORDER BY h.created_at DESC,h.id DESC LIMIT 1;
  IF jsonb_typeof(v_last)='array' THEN
    SELECT jsonb_agg(CASE WHEN p.id IS NULL THEN r ELSE r||jsonb_build_object('oms',public.lwb_calc_pack_parts(p.id)->'oms','land',public.lwb_calc_pack_parts(p.id)->'landing') END ORDER BY i)
      INTO v_rows FROM jsonb_array_elements(v_last) WITH ORDINALITY t(r,i)
      LEFT JOIN public.lwb_rate_packs p ON upper(btrim(p.pack_name))=upper(btrim(r->>'name')) AND p.free_bottle>0 AND p.case_config>0 AND p.active IS NOT FALSE;
    IF v_rows IS DISTINCT FROM v_last THEN
      INSERT INTO public.lwb_rate_history(note,settings,rows,valid_from)
        VALUES('Free bottle OMS: ₹1 less per bottle',coalesce(v_settings,'{}'::jsonb),v_rows,public.lwb_ist_today());
    END IF;
  END IF;
END $do$;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- LUXURY WRIST BRAND ERP — ROI ONLY WHERE IT IS USED + GRADE RATES ASKED AT THE RATE CHANGE (23 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_cc_rate_limit_setup.sql, lwb_profit_breakdown_setup.sql,
-- lwb_party_grade_setup.sql, lwb_party_offer_reset_setup.sql, lwb_grade_roi_setup.sql and lwb_pack_terms_setup.sql).
-- Safe to run again. Nothing is dropped.
--
-- Mohit asked (23 Dec 2026):
--   1. The company gives ROI ₹5 only when it is used on a party. So landing is always WITHOUT ROI; ROI comes off once,
--      only on a grade / party / PO line where it is used (lwb_rate_slab_roi, offer line roi, order_items.roi_used).
--      The ROI saved on Rate & Scheme no longer lowers the landing of every pack.
--        * lwb_profit_landing(): ROI of a pack = 0 in the landing parts (ROI used on a PO line is added by the page).
--        * Once: the landing kept per SKU (lwb_sku_price_limits, PO profit) is worked out again without ROI.
--          Min rate follows only where the pack has a Min margin (as on every Rate & Scheme save).
--   2. "Do you want to change the grade rates?" is asked on the same screen when a rate / scheme is changed, not days later:
--        * lwb_pack_terms_save_grades(pack, terms, rates): Edit SKU price & scheme + the grade rates, both or none.
--        * lwb_grade_rates_change(rates, note): changes only the grade rates sent, with a Rate Ledger entry.
--        * lwb_pack_party_rates(packs): parties with their own rate on these packs, to see their new margin there.
--        * lwb_rate_change_bell(): bell as before, no "Verify rates: landing changed" task (its popup came later).
--          Open tasks of that name are closed.
--        * lwb_party_rate_pack_changed(): fixed party rates are no longer marked "Recheck". Lines on a grade work as before.
-- No grade rate, List rate, party rate, order, bill, stock or Tally data is changed by running this file.

BEGIN;

-- ---------- 1. Landing without ROI ----------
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
      'case_config', p.case_config, 'gr', p.gr, 'free_bottle', p.free_bottle, 'oms', p.oms, 'qps', p.qps,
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

-- Landing kept per SKU: same formula as Rate & Scheme, without ROI. Only packs with GR (free bottles: and a List rate).
WITH m AS (
  SELECT p.*, coalesce((
      SELECT ms.mepd_pct FROM public.lwb_mepd_schemes ms
       WHERE (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ms.valid_from AND ms.valid_to
         AND EXISTS (SELECT 1 FROM public.lwb_rate_pack_skus s
                       JOIN public.sku_master sm ON upper(btrim(sm.sku_name)) = s.sku_key
                       CROSS JOIN LATERAL unnest(ms.categories) x
                      WHERE s.pack_id = p.id AND upper(regexp_replace(btrim(x), '\s+', ' ', 'g')) = upper(regexp_replace(btrim(sm.category), '\s+', ' ', 'g')))
       ORDER BY ms.created_at DESC LIMIT 1), p.mepd_pct, (SELECT mepd_pct FROM public.lwb_rate_settings WHERE id = 1), 0) AS pct
    FROM public.lwb_rate_packs p
   WHERE p.active IS NOT FALSE AND p.gr > 0 AND NOT (coalesce(p.free_bottle, 0) > 0 AND NOT coalesce(p.slab3_rate, 0) > 0)
), c AS (
  SELECT m.id, m.min_margin, m.gr - m.gr * m.pct / 100 - coalesce(m.qps, 0) AS net,
         m.gr / nullif(m.case_config, 0) AS btl, m.free_bottle / nullif(m.case_config, 0) AS f, coalesce(m.free_bottle, 0) AS fb,
         coalesce(m.oms, 0) AS oms, m.slab3_rate AS p3, coalesce(m.case_config, 0) AS cc
    FROM m
), l AS (
  SELECT c.id, c.min_margin, round(CASE WHEN c.fb > 0 AND c.cc > 0
           THEN c.net - (c.btl * c.fb - round((c.p3 - (c.net - c.btl * c.fb)) / (1 + c.f), 2) * c.f)
           ELSE c.net - c.oms END, 2) AS land
    FROM c
)
UPDATE public.lwb_sku_price_limits x
   SET landing = l.land, min_rate = CASE WHEN l.min_margin IS NOT NULL THEN l.land + l.min_margin ELSE x.min_rate END, updated_at = now()
  FROM l JOIN public.lwb_rate_pack_skus s ON s.pack_id = l.id
 WHERE x.sku_key = s.sku_key AND x.landing IS NOT NULL AND abs(x.landing - l.land) > 0.01;

-- ---------- 2. Grade rates asked at the rate change ----------
-- p_rates = [{pack_id, code, rate}]: only these grade rates change; every other rate stays.
CREATE OR REPLACE FUNCTION public.lwb_grade_rates_change(p_rates jsonb, p_note text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE x jsonb; v_pack uuid; v_name text; v_code text; v_rate numeric; v_old numeric; v_n integer := 0;
        v_patch jsonb := '{}'::jsonb; v_h public.lwb_rate_history%ROWTYPE;
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can change grade rates.'; END IF;
  IF jsonb_typeof(p_rates) IS DISTINCT FROM 'array' THEN RETURN 0; END IF;
  FOR x IN SELECT * FROM jsonb_array_elements(p_rates) LOOP
    v_pack := nullif(x->>'pack_id', '')::uuid; v_code := x->>'code'; v_rate := round(nullif(x->>'rate', '')::numeric, 2);
    SELECT p.pack_name INTO v_name FROM public.lwb_rate_packs p WHERE p.id = v_pack;
    IF v_name IS NULL THEN RAISE EXCEPTION 'Pack not found. Refresh the page.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.lwb_rate_slabs s WHERE s.code = v_code AND s.kind IN ('grade','focus') AND s.active) THEN
      RAISE EXCEPTION 'Grade not found. Refresh the page.'; END IF;
    IF v_rate IS NULL OR v_rate <= 0 THEN RAISE EXCEPTION '%: enter a grade rate above 0.', v_name; END IF;
    SELECT r.rate INTO v_old FROM public.lwb_rate_slab_rates r WHERE r.pack_id = v_pack AND r.code = v_code;
    IF v_old IS NOT DISTINCT FROM v_rate THEN CONTINUE; END IF;
    INSERT INTO public.lwb_rate_slab_rates (pack_id, code, rate) VALUES (v_pack, v_code, v_rate)
    ON CONFLICT (pack_id, code) DO UPDATE SET rate = EXCLUDED.rate;
    v_name := upper(btrim(v_name));
    v_patch := v_patch || jsonb_build_object(v_name, coalesce(v_patch->v_name, '{}'::jsonb) || jsonb_build_object(v_code, v_rate));
    v_n := v_n + 1;
  END LOOP;
  IF v_n = 0 THEN RETURN 0; END IF;
  -- Rate Ledger: the last entry again with the new grade rates (the bell to Admin / Sales Head comes from it).
  SELECT * INTO v_h FROM public.lwb_rate_history h ORDER BY h.created_at DESC, h.id DESC LIMIT 1;
  IF FOUND AND jsonb_typeof(v_h.rows) = 'array' THEN
    INSERT INTO public.lwb_rate_history (created_by, note, settings, rows)
    SELECT auth.uid(), left(coalesce(nullif(btrim(p_note), ''), 'Grade rates changed'), 200), v_h.settings,
           (SELECT jsonb_agg(r || coalesce(v_patch->upper(btrim(r->>'name')), '{}'::jsonb) ORDER BY i)
              FROM jsonb_array_elements(v_h.rows) WITH ORDINALITY t(r, i));
  END IF;
  RETURN v_n;
END;
$fn$;

-- Edit SKU > Price & Scheme: the changed values and the grade rates in one go.
CREATE OR REPLACE FUNCTION public.lwb_pack_terms_save_grades(p_pack uuid, p_terms jsonb, p_rates jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_n integer;
BEGIN
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rates) x WHERE x->>'pack_id' IS DISTINCT FROM p_pack::text) THEN
    RAISE EXCEPTION 'Grade rate of another pack. Refresh the page.'; END IF;
  v_n := public.lwb_pack_terms_save(p_pack, p_terms);
  PERFORM public.lwb_grade_rates_change(p_rates, (SELECT pack_name FROM public.lwb_rate_packs WHERE id = p_pack) || ': grade rates changed with the price');
  RETURN v_n;
END;
$fn$;

-- Parties with their own rate (Party Rate Offer, running or upcoming) on these packs; the latest offer of a party.
CREATE OR REPLACE FUNCTION public.lwb_pack_party_rates(p_packs uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can see party rates.'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('pack_id', y.pack_id, 'party', y.party_name, 'rate', y.rate, 'roi', y.roi, 'grade', y.grade_code, 'diff', y.diff)
                     ORDER BY y.party_name)
      FROM (SELECT DISTINCT ON (k.pack_id, o.party_key) k.pack_id, o.party_name, l.rate, l.roi, l.grade_code, l.diff
              FROM (SELECT p.id AS pack_id, public.lwb_party_rate_key(p.pack_name) AS item_key FROM public.lwb_rate_packs p WHERE p.id = ANY(p_packs)
                    UNION SELECT s.pack_id, public.lwb_party_rate_key(s.sku_key) FROM public.lwb_rate_pack_skus s WHERE s.pack_id = ANY(p_packs)) k
              JOIN public.lwb_party_rate_offer_lines l ON l.item_key = k.item_key
              JOIN public.lwb_party_rate_offers o ON o.id = l.offer_id
             WHERE o.status = 'ACTIVE' AND public.lwb_party_rate_state(o) IN ('RUNNING','UPCOMING')
             ORDER BY k.pack_id, o.party_key, o.valid_from DESC, o.id DESC) y), '[]'::jsonb);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_grade_rates_change(jsonb, text), public.lwb_pack_terms_save_grades(uuid, jsonb, jsonb),
  public.lwb_pack_party_rates(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_grade_rates_change(jsonb, text), public.lwb_pack_terms_save_grades(uuid, jsonb, jsonb),
  public.lwb_pack_party_rates(uuid[]) TO authenticated;

-- ---------- 3. No reminder later ----------
CREATE OR REPLACE FUNCTION public.lwb_rate_change_bell()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_prev jsonb; v_msg text; v_n integer; v_by text;
BEGIN
  BEGIN
    SELECT h.rows INTO v_prev FROM public.lwb_rate_history h WHERE h.id < NEW.id ORDER BY h.id DESC LIMIT 1;
    WITH n AS (SELECT r->>'name' AS name, r FROM jsonb_array_elements(coalesce(NEW.rows, '[]'::jsonb)) r),
         o AS (SELECT r->>'name' AS name, r FROM jsonb_array_elements(coalesce(v_prev, '[]'::jsonb)) r),
         k AS (SELECT n.name, key, (n.r->>key) AS nv, (o.r->>key) AS ov
               FROM n LEFT JOIN o ON o.name = n.name
               CROSS JOIN LATERAL jsonb_object_keys(n.r) key
               WHERE (key IN ('land','oms','mepd') OR key ~ '^s[0-9]+$') AND (n.r->>key) IS DISTINCT FROM (o.r->>key)),
         p AS (SELECT k.name, string_agg(
                 CASE k.key WHEN 'land' THEN 'Landing' WHEN 'oms' THEN 'OMS' WHEN 'mepd' THEN 'MEPD'
                   ELSE coalesce((SELECT s.name FROM public.lwb_rate_slabs s WHERE s.code = k.key), k.key) END
                 || ' ' || coalesce(to_char(k.ov::numeric, 'FM9999990.##'), '—') || '→' || coalesce(to_char(k.nv::numeric, 'FM9999990.##'), '—'),
                 ', ' ORDER BY k.key = 'land' DESC, k.key) AS t
               FROM k GROUP BY k.name)
    SELECT count(*), string_agg(p.name || ': ' || p.t, ' | ' ORDER BY p.name) INTO v_n, v_msg FROM (SELECT * FROM p ORDER BY name LIMIT 6) p;
    IF coalesce(v_n, 0) = 0 THEN RETURN NULL; END IF;
    SELECT u2.full_name INTO v_by FROM public.user_profiles u2 WHERE u2.id = coalesce(NEW.created_by, auth.uid());
    v_msg := concat_ws(' · ', nullif(btrim(coalesce(NEW.note, '')), ''), v_by) || ' — ' || v_msg;
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
    SELECT p.id, 'Rate changed', left(v_msg, 900), 'RATE_CHANGE'
    FROM public.user_profiles p
    WHERE p.active = true AND p.id IS DISTINCT FROM coalesce(NEW.created_by, auth.uid()) AND lower(btrim(p.role)) IN ('admin','manager');
  EXCEPTION WHEN others THEN NULL;  -- a bell never stops a rate save
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_change_bell() FROM PUBLIC, anon, authenticated;

UPDATE public.lwb_tasks SET status = 'DONE', done_at = now(), last_activity_at = now()
 WHERE title = 'Verify rates: landing changed' AND status IN ('OPEN','IN_PROGRESS');

CREATE OR REPLACE FUNCTION public.lwb_party_rate_pack_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_keys text[];
BEGIN
  IF (NEW.gr, NEW.mepd_pct, NEW.oms, NEW.qps, NEW.free_bottle, NEW.case_config)
     IS NOT DISTINCT FROM (OLD.gr, OLD.mepd_pct, OLD.oms, OLD.qps, OLD.free_bottle, OLD.case_config) THEN RETURN NEW; END IF;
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

COMMIT;

NOTIFY pgrst, 'reload schema';

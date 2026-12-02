-- LUXURY WRIST BRAND ERP — SKU MASTER PRICE TERMS WITH DATES (Flipkart-style price history)
--
-- Runs by itself when merged to main (after lwb_rate_scheme_setup.sql). Safe to run again.
--
-- Mohit, 2 Dec 2026: every pack (price group of SKUs) keeps a dated record of
--   GR, MRP (per bottle), OMS (Cash-off ₹ per case, or Free bottles per case), MEPD %, ROI, QPS.
--   A value is valid from a date, and optionally to a date (OMS / MEPD / QPS change week to week).
--   SKU Master > Edit price shows a month calendar and the history of each field.
--
--   * lwb_pack_terms: one row per change. Never edited or deleted. On a day, the newest row
--     whose dates cover that day wins (a later entry overrides an older one).
--   * lwb_pack_terms_save(pack, terms[]): Admin / Sales Head. Saves the rows, puts the values
--     that cover today on the pack (Rate & Scheme / PO Entry use them) and rings Admin + Sales Head.
--   * Every morning (00:05 IST) the values of the day are put on the packs, so OMS 90 "from 8 Dec"
--     starts by itself. When a dated QPS ends, QPS is 0. When a dated OMS / GR / MEPD / ROI / MRP ends and
--     nothing new is entered, the last value stays and the page shows it in orange ("enter the new one").
--   * A change typed on Rate & Scheme is written here too (from that day, no end date).
--   * lwb_rate_packs.roi: ROI of the pack (NULL = main ROI of Rate & Scheme). lwb_rate_packs.mrp: MRP per bottle.
-- No order, bill, stock or Tally data is changed.

BEGIN;

ALTER TABLE public.lwb_rate_packs ADD COLUMN IF NOT EXISTS roi numeric(12,2) CHECK (roi IS NULL OR roi >= 0);
ALTER TABLE public.lwb_rate_packs ADD COLUMN IF NOT EXISTS mrp numeric(12,2) CHECK (mrp IS NULL OR mrp >= 0);

CREATE TABLE IF NOT EXISTS public.lwb_pack_terms (
  id bigserial PRIMARY KEY,
  pack_id uuid NOT NULL REFERENCES public.lwb_rate_packs(id) ON DELETE CASCADE,
  field text NOT NULL CHECK (field IN ('gr','mrp','oms','mepd','roi','qps')),
  mode text CHECK (mode IS NULL OR mode IN ('cash','bottles')),   -- OMS only
  value numeric(12,4) NOT NULL CHECK (value >= 0),
  valid_from date NOT NULL,
  valid_to date,
  note text,
  source text NOT NULL DEFAULT 'sku_master',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  CHECK (valid_to IS NULL OR valid_to >= valid_from),
  CHECK ((field = 'oms') = (mode IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS lwb_pack_terms_pack_idx ON public.lwb_pack_terms (pack_id, field, valid_from);

ALTER TABLE public.lwb_pack_terms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lwb_pack_terms_read ON public.lwb_pack_terms;
CREATE POLICY lwb_pack_terms_read ON public.lwb_pack_terms
  FOR SELECT TO authenticated USING (public.lwb_rate_editor());
REVOKE ALL ON TABLE public.lwb_pack_terms FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.lwb_pack_terms TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_ist_today()
RETURNS date LANGUAGE sql STABLE SET search_path = ''
AS $f$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $f$;

-- Value of one field of one pack on a day (newest entry covering the day).
CREATE OR REPLACE FUNCTION public.lwb_pack_term_on(p_pack uuid, p_field text, p_day date)
RETURNS public.lwb_pack_terms LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $f$
  SELECT t.* FROM public.lwb_pack_terms t
   WHERE t.pack_id = p_pack AND t.field = p_field
     AND t.valid_from <= p_day AND (t.valid_to IS NULL OR t.valid_to >= p_day)
   ORDER BY t.created_at DESC, t.id DESC LIMIT 1
$f$;

-- Put the values of the day on the pack(s). NULL = every pack. Returns packs changed.
CREATE OR REPLACE FUNCTION public.lwb_pack_terms_apply(p_pack uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $f$
DECLARE
  v_day date := public.lwb_ist_today();
  p public.lwb_rate_packs%ROWTYPE;
  t public.lwb_pack_terms%ROWTYPE;
  n_gr numeric; n_mrp numeric; n_oms numeric; n_fb numeric; n_mepd numeric; n_roi numeric; n_qps numeric;
  v_n integer := 0;
BEGIN
  PERFORM set_config('lwb.term_set', '1', true);
  FOR p IN SELECT * FROM public.lwb_rate_packs WHERE p_pack IS NULL OR id = p_pack LOOP
    n_gr := p.gr; n_mrp := p.mrp; n_oms := p.oms; n_fb := p.free_bottle; n_mepd := p.mepd_pct; n_roi := p.roi; n_qps := p.qps;
    t := public.lwb_pack_term_on(p.id, 'gr', v_day);   IF t.id IS NOT NULL THEN n_gr := t.value; END IF;
    t := public.lwb_pack_term_on(p.id, 'mrp', v_day);  IF t.id IS NOT NULL THEN n_mrp := t.value; END IF;
    t := public.lwb_pack_term_on(p.id, 'mepd', v_day); IF t.id IS NOT NULL THEN n_mepd := t.value; END IF;
    t := public.lwb_pack_term_on(p.id, 'roi', v_day);  IF t.id IS NOT NULL THEN n_roi := t.value; END IF;
    t := public.lwb_pack_term_on(p.id, 'qps', v_day);
    IF t.id IS NOT NULL THEN n_qps := t.value;
    ELSIF EXISTS (SELECT 1 FROM public.lwb_pack_terms x WHERE x.pack_id = p.id AND x.field = 'qps') THEN n_qps := 0;  -- QPS scheme over
    END IF;
    t := public.lwb_pack_term_on(p.id, 'oms', v_day);
    IF t.id IS NOT NULL THEN
      IF t.mode = 'bottles' THEN n_fb := t.value; n_oms := NULL; ELSE n_oms := t.value; n_fb := 0; END IF;
    END IF;
    IF (n_gr, n_mrp, n_oms, n_fb, n_mepd, n_roi, n_qps) IS DISTINCT FROM (p.gr, p.mrp, p.oms, p.free_bottle, p.mepd_pct, p.roi, p.qps) THEN
      UPDATE public.lwb_rate_packs SET gr = n_gr, mrp = n_mrp, oms = n_oms, free_bottle = n_fb, mepd_pct = n_mepd,
        roi = n_roi, qps = n_qps, updated_at = now() WHERE id = p.id;
      v_n := v_n + 1;
    END IF;
  END LOOP;
  PERFORM set_config('lwb.term_set', '', true);
  RETURN v_n;
END
$f$;

-- A change typed on Rate & Scheme goes into the history too (from today, no end date).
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
DROP TRIGGER IF EXISTS lwb_pack_terms_log ON public.lwb_rate_packs;
CREATE TRIGGER lwb_pack_terms_log AFTER UPDATE ON public.lwb_rate_packs
  FOR EACH ROW EXECUTE FUNCTION public.lwb_pack_terms_log();

-- Save from SKU Master > Edit price.
-- p_terms = [{field, mode (oms: cash | bottles), value, from 'YYYY-MM-DD', to 'YYYY-MM-DD' or null, note}]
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
    IF v_field NOT IN ('gr','mrp','oms','mepd','roi','qps') THEN RAISE EXCEPTION 'Unknown field %', v_field; END IF;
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

-- Names of the people in the history (SKU Master > Price history "By").
CREATE OR REPLACE FUNCTION public.lwb_pack_terms_people()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $f$
  SELECT CASE WHEN public.lwb_rate_editor() THEN coalesce((SELECT jsonb_object_agg(p.id::text, coalesce(nullif(btrim(p.full_name), ''), p.role))
    FROM public.user_profiles p WHERE p.id IN (SELECT DISTINCT t.created_by FROM public.lwb_pack_terms t WHERE t.created_by IS NOT NULL)), '{}'::jsonb)
  ELSE '{}'::jsonb END
$f$;
REVOKE ALL ON FUNCTION public.lwb_pack_terms_people() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_pack_terms_people() TO authenticated;

REVOKE ALL ON FUNCTION public.lwb_pack_terms_apply(uuid), public.lwb_pack_terms_log(), public.lwb_pack_term_on(uuid, text, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_pack_terms_save(uuid, jsonb), public.lwb_ist_today() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_pack_terms_save(uuid, jsonb), public.lwb_ist_today() TO authenticated;

-- First run only: start the history from the Rate Ledger (GR, QPS, OMS / free bottles of every
-- saved entry, at the entry's date), then today's values for anything not in it yet.
DO $seed$
DECLARE e record; r jsonb; v_pack uuid; v_day date; v_prev jsonb := '{}'::jsonb; k text; v_new text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.lwb_pack_terms) THEN RETURN; END IF;
  FOR e IN SELECT h.* FROM public.lwb_rate_history h ORDER BY h.created_at, h.id LOOP
    v_day := coalesce((to_jsonb(e)->>'valid_from')::date, (e.created_at AT TIME ZONE 'Asia/Kolkata')::date);
    FOR r IN SELECT * FROM jsonb_array_elements(coalesce(e.rows, '[]'::jsonb)) LOOP
      SELECT id INTO v_pack FROM public.lwb_rate_packs WHERE upper(btrim(pack_name)) = upper(btrim(coalesce(r->>'name', '')));
      CONTINUE WHEN v_pack IS NULL;
      FOREACH k IN ARRAY ARRAY['gr','qps','oms'] LOOP
        v_new := CASE k WHEN 'oms' THEN CASE WHEN coalesce((r->>'fb')::numeric, 0) > 0 THEN 'b' || (r->>'fb') ELSE 'c' || coalesce(r->>'oms', '') END ELSE r->>k END;
        CONTINUE WHEN v_new IS NULL OR v_new IN ('', 'c');
        IF v_prev->>(v_pack::text || k) IS DISTINCT FROM v_new THEN
          INSERT INTO public.lwb_pack_terms(pack_id, field, mode, value, valid_from, source, created_at, created_by)
          VALUES (v_pack, k, CASE WHEN k = 'oms' THEN CASE WHEN left(v_new, 1) = 'b' THEN 'bottles' ELSE 'cash' END END,
                  CASE WHEN k = 'oms' THEN substr(v_new, 2)::numeric ELSE v_new::numeric END, v_day, 'rate_ledger', e.created_at, e.created_by);
          v_prev := v_prev || jsonb_build_object(v_pack::text || k, v_new);
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  -- today's values where the ledger had none (or differs)
  INSERT INTO public.lwb_pack_terms(pack_id, field, mode, value, valid_from, source)
  SELECT p.id, f.field, f.mode, f.value, public.lwb_ist_today(), 'opening'
    FROM public.lwb_rate_packs p
    CROSS JOIN LATERAL (VALUES
      ('gr', NULL::text, p.gr), ('qps', NULL, p.qps), ('mepd', NULL, p.mepd_pct), ('mrp', NULL, p.mrp), ('roi', NULL, p.roi),
      ('oms', CASE WHEN p.free_bottle > 0 THEN 'bottles' ELSE 'cash' END, CASE WHEN p.free_bottle > 0 THEN p.free_bottle ELSE p.oms END)
    ) f(field, mode, value)
   WHERE f.value IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.lwb_pack_term_on(p.id, f.field, public.lwb_ist_today()) t
                      WHERE t.id IS NOT NULL AND t.value = f.value AND t.mode IS NOT DISTINCT FROM f.mode);
END
$seed$;

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'lwb_pack_terms_apply';
    PERFORM cron.schedule('lwb_pack_terms_apply', '35 18 * * *', 'SELECT public.lwb_pack_terms_apply(NULL)');
  END IF;
END
$cron$;

COMMIT;

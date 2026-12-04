-- LUXURY WRIST BRAND ERP — PARTY RATE OFFER = GRADE RATE ± DIFFERENCE, MANY PARTIES AT ONCE (4 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_party_rate_offer_setup.sql, lwb_party_rate_offer_dates_setup.sql,
-- lwb_party_rate_roi_setup.sql and lwb_party_grade_setup.sql). Safe to run again. Nothing is dropped.
--
-- Mohit asked (4 Dec 2026, chose "Grade ± difference, follows"):
--   * A Party Rate Offer line can follow a grade: it keeps the grade (lwb_rate_slabs.code) and the ± difference.
--     The line rate = that grade's Slab Rate of the pack + difference. When a grade rate changes on the Slab Rate
--     page, every running / upcoming offer line on that grade moves with it, so PO Entry and the party get the new
--     rate without a recheck. A line with no grade keeps its fixed rate (as before).
--   * lwb_party_rate_offer_save_many(p): the same lines for many parties in one go (one offer per party).
-- Only party rate offer rows are written. No stock, bill, ledger or Tally change.

BEGIN;

ALTER TABLE public.lwb_party_rate_offer_lines ADD COLUMN IF NOT EXISTS grade_code text;
ALTER TABLE public.lwb_party_rate_offer_lines ADD COLUMN IF NOT EXISTS diff numeric(12,2);
CREATE INDEX IF NOT EXISTS lwb_party_rate_offer_lines_grade_idx ON public.lwb_party_rate_offer_lines (grade_code, item_key)
  WHERE grade_code IS NOT NULL;

-- Slab Rate of one pack (by pack name, same key as offer lines) for one slab code.
CREATE OR REPLACE FUNCTION public.lwb_offer_grade_rate(p_item text, p_code text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT r.rate FROM public.lwb_rate_slab_rates r JOIN public.lwb_rate_packs pk ON pk.id = r.pack_id
   WHERE r.code = p_code AND public.lwb_party_rate_key(pk.pack_name) = public.lwb_party_rate_key(p_item)
   ORDER BY pk.active IS NOT FALSE DESC LIMIT 1
$fn$;
REVOKE ALL ON FUNCTION public.lwb_offer_grade_rate(text, text) FROM PUBLIC, anon, authenticated;

-- Save (same as lwb_party_rate_roi_setup.sql) + grade / diff on a line.
CREATE OR REPLACE FUNCTION public.lwb_party_rate_offer_save(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_party text := btrim(coalesce(p->>'party_name', ''));
  v_type text := upper(coalesce(nullif(btrim(p->>'offer_type'), ''), 'CONTINUOUS'));
  v_date date := coalesce(nullif(p->>'valid_from', '')::date, nullif(p->>'offer_date', '')::date, public.lwb_party_rate_today());
  v_to date := nullif(p->>'valid_to', '')::date;
  v_id bigint; v_no text; v_n integer; v_l jsonb; v_line integer := 0; v_item text; v_rate numeric; v_roi numeric; v_land numeric;
  v_seen text[] := '{}'; v_grade text; v_diff numeric; v_gr numeric;
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can give a party rate.'; END IF;
  IF v_party = '' THEN RAISE EXCEPTION 'Pick the party.'; END IF;
  IF v_type NOT IN ('ONE_TIME','CONTINUOUS','DATED') THEN RAISE EXCEPTION 'Pick the offer type.'; END IF;
  IF v_type = 'DATED' THEN
    IF v_to IS NULL THEN RAISE EXCEPTION 'Pick the end date.'; END IF;
    IF v_to < v_date THEN RAISE EXCEPTION 'End date is before the start date.'; END IF;
  ELSE v_to := NULL; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN
    RAISE EXCEPTION 'Add at least one item with its rate.';
  END IF;
  IF jsonb_array_length(p->'lines') > 100 THEN RAISE EXCEPTION 'At most 100 items in one rate offer.'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('lwb_party_rate_offer_no'));
  SELECT count(*) + 1 INTO v_n FROM public.lwb_party_rate_offers WHERE offer_no LIKE 'RO-' || to_char(v_date, 'DDMM') || '-%'
     AND extract(year FROM offer_date) = extract(year FROM v_date);
  LOOP
    v_no := 'RO-' || to_char(v_date, 'DDMM') || '-' || lpad(v_n::text, 2, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.lwb_party_rate_offers WHERE offer_no = v_no);
    v_n := v_n + 1;
  END LOOP;

  INSERT INTO public.lwb_party_rate_offers(offer_no, party_name, party_key, party_code, offer_date, note, created_by,
                                           offer_type, valid_from, valid_to)
  VALUES (v_no, v_party, public.lwb_party_rate_key(v_party), nullif(btrim(coalesce(p->>'party_code', '')), ''),
          v_date, nullif(btrim(coalesce(p->>'note', '')), ''), auth.uid(), v_type, v_date, v_to)
  RETURNING id INTO v_id;

  FOR v_l IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    v_item := btrim(coalesce(v_l->>'item', ''));
    IF v_item = '' THEN CONTINUE; END IF;
    IF public.lwb_party_rate_key(v_item) = ANY(v_seen) THEN RAISE EXCEPTION '% is added twice.', v_item; END IF;
    v_seen := v_seen || public.lwb_party_rate_key(v_item);
    BEGIN v_rate := (v_l->>'rate')::numeric; EXCEPTION WHEN others THEN v_rate := NULL; END;
    -- Grade line: rate = grade's Slab Rate of the pack + difference (the grade's rate wins over the sent rate).
    v_grade := nullif(btrim(coalesce(v_l->>'grade', '')), ''); v_diff := NULL; v_gr := NULL;
    IF v_grade IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.lwb_rate_slabs s WHERE s.code = v_grade) THEN RAISE EXCEPTION 'Grade % is not in the Slab List.', v_grade; END IF;
      BEGIN v_diff := coalesce(nullif(v_l->>'diff', '')::numeric, 0); EXCEPTION WHEN others THEN RAISE EXCEPTION 'Enter the ± for %.', v_item; END;
      v_gr := public.lwb_offer_grade_rate(v_item, v_grade);
      IF v_gr IS NULL THEN v_grade := NULL; v_diff := NULL;   -- grade has no rate for this pack: fixed rate line
      ELSE v_rate := v_gr + v_diff; END IF;
    END IF;
    IF v_rate IS NULL OR v_rate < 0 THEN RAISE EXCEPTION 'Enter the rate for %.', v_item; END IF;
    BEGIN v_roi := nullif(v_l->>'roi', '')::numeric; EXCEPTION WHEN others THEN v_roi := NULL; END;
    IF v_roi IS NOT NULL AND v_roi <= 0 THEN v_roi := NULL; END IF;
    BEGIN v_land := nullif(v_l->>'landing', '')::numeric; EXCEPTION WHEN others THEN v_land := NULL; END;
    v_line := v_line + 1;
    INSERT INTO public.lwb_party_rate_offer_lines(offer_id, line_no, item, item_key, rate, note, roi, landing, grade_code, diff)
    VALUES (v_id, v_line, v_item, public.lwb_party_rate_key(v_item), round(v_rate, 2), nullif(btrim(coalesce(v_l->>'note', '')), ''),
            round(v_roi, 2), round(v_land, 2), v_grade, round(v_diff, 2));
  END LOOP;
  IF v_line = 0 THEN RAISE EXCEPTION 'Add at least one item with its rate.'; END IF;
  RETURN jsonb_build_object('id', v_id, 'offer_no', v_no);
END;
$fn$;

-- Same lines for many parties: one offer per party (all or none).
CREATE OR REPLACE FUNCTION public.lwb_party_rate_offer_save_many(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_party text; v_out jsonb := '[]'::jsonb; v_r jsonb; v_seen text[] := '{}';
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can give a party rate.'; END IF;
  IF jsonb_typeof(p->'parties') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'parties') = 0 THEN RAISE EXCEPTION 'Pick the parties.'; END IF;
  IF jsonb_array_length(p->'parties') > 300 THEN RAISE EXCEPTION 'At most 300 parties at once.'; END IF;
  FOR v_party IN SELECT btrim(x) FROM jsonb_array_elements_text(p->'parties') x LOOP
    IF v_party = '' OR public.lwb_party_rate_key(v_party) = ANY(v_seen) THEN CONTINUE; END IF;
    v_seen := v_seen || public.lwb_party_rate_key(v_party);
    v_r := public.lwb_party_rate_offer_save((p - 'parties') || jsonb_build_object('party_name', v_party, 'party_code', NULL));
    v_out := v_out || jsonb_build_object('party_name', v_party, 'offer_no', v_r->>'offer_no', 'id', (v_r->>'id')::bigint);
  END LOOP;
  RETURN v_out;
END;
$fn$;

-- List (same as lwb_party_rate_roi_setup.sql) + grade name / diff on each line.
CREATE OR REPLACE FUNCTION public.lwb_party_rate_offer_list(p_days integer DEFAULT 90, p_party text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can see party rates.'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', o.id, 'offer_no', o.offer_no, 'party_name', o.party_name, 'party_code', o.party_code,
      'offer_date', o.offer_date, 'note', o.note, 'status', o.status, 'cancel_note', o.cancel_note,
      'created_at', o.created_at, 'created_by', o.created_by, 'by', public.lwb_party_rate_who(o.created_by),
      'mine', o.created_by = auth.uid(),
      'offer_type', o.offer_type, 'valid_from', o.valid_from, 'valid_to', o.valid_to,
      'used_order_no', o.used_order_no, 'used_at', o.used_at, 'state', o.state,
      'roi_lines', (SELECT count(*) FROM public.lwb_party_rate_offer_lines l WHERE l.offer_id = o.id AND l.roi > 0),
      'recheck_lines', CASE WHEN o.state IN ('RUNNING','UPCOMING')
                            THEN (SELECT count(*) FROM public.lwb_party_rate_offer_lines l WHERE l.offer_id = o.id AND l.recheck_at IS NOT NULL)
                            ELSE 0 END,
      'lines', coalesce((SELECT jsonb_agg(jsonb_build_object('item', l.item, 'rate', l.rate, 'note', l.note, 'roi', l.roi,
                                  'landing', l.landing, 'recheck_at', l.recheck_at, 'recheck_note', l.recheck_note,
                                  'grade', l.grade_code, 'grade_name', (SELECT s.name FROM public.lwb_rate_slabs s WHERE s.code = l.grade_code),
                                  'diff', l.diff) ORDER BY l.line_no)
                FROM public.lwb_party_rate_offer_lines l WHERE l.offer_id = o.id), '[]'::jsonb))
      ORDER BY o.offer_date DESC, o.id DESC)
    FROM (SELECT o.*, public.lwb_party_rate_state(o) AS state FROM public.lwb_party_rate_offers o
           WHERE (p_party IS NULL OR o.party_key = public.lwb_party_rate_key(p_party))
             AND (o.offer_date >= public.lwb_party_rate_today() - greatest(coalesce(p_days, 90), 1)
                  OR public.lwb_party_rate_state(o) IN ('RUNNING','UPCOMING'))
           ORDER BY o.offer_date DESC, o.id DESC LIMIT 500) o), '[]'::jsonb);
END;
$fn$;

-- A grade rate changes on the Slab Rate page (rows are written again on every save): running / upcoming offer lines
-- on that grade follow it (rate = new grade rate + diff).
CREATE OR REPLACE FUNCTION public.lwb_party_offer_follow_grade()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_key text;
BEGIN
  SELECT public.lwb_party_rate_key(pk.pack_name) INTO v_key FROM public.lwb_rate_packs pk WHERE pk.id = NEW.pack_id;
  IF v_key IS NULL OR NEW.rate IS NULL THEN RETURN NEW; END IF;
  UPDATE public.lwb_party_rate_offer_lines l SET rate = greatest(round(NEW.rate + coalesce(l.diff, 0), 2), 0)
    FROM public.lwb_party_rate_offers o
   WHERE o.id = l.offer_id AND l.grade_code = NEW.code AND l.item_key = v_key
     AND l.rate IS DISTINCT FROM greatest(round(NEW.rate + coalesce(l.diff, 0), 2), 0)
     AND o.status = 'ACTIVE' AND public.lwb_party_rate_state(o) IN ('RUNNING','UPCOMING');
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_offer_follow_grade() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_party_offer_follow_grade ON public.lwb_rate_slab_rates;
CREATE TRIGGER lwb_party_offer_follow_grade AFTER INSERT OR UPDATE OF rate ON public.lwb_rate_slab_rates
  FOR EACH ROW EXECUTE FUNCTION public.lwb_party_offer_follow_grade();

REVOKE ALL ON FUNCTION public.lwb_party_rate_offer_save(jsonb), public.lwb_party_rate_offer_save_many(jsonb),
  public.lwb_party_rate_offer_list(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_rate_offer_save(jsonb), public.lwb_party_rate_offer_save_many(jsonb),
  public.lwb_party_rate_offer_list(integer, text) TO authenticated;

COMMIT;

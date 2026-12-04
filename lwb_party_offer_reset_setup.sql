-- LUXURY WRIST BRAND ERP — PARTY OFFER SPECIAL RATE ENDS WHEN THE LANDING CHANGES (4 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_party_rate_roi_setup.sql and lwb_party_offer_grade_setup.sql).
-- Safe to run again. Nothing is dropped.
--
-- Mohit asked (4 Dec 2026): a party may get a special rate (grade rate 605, party given 600 = B −5). It holds only
-- until the landing changes (OMS, GR, MEPD %, QPS, free bottle, case). Then the party goes back to the grade rate
-- (difference 0) and follows the new grade rate; Admin / Sales Head can give a new special rate after that, and the
-- latest one is used. Offer lines with no grade (fixed rate) still get the "recheck" mark as before.
-- Only party rate offer lines are written. No stock, bill, ledger or Tally change.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_party_rate_pack_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_note text := ''; v_keys text[]; v_land boolean;
BEGIN
  IF NEW.gr IS DISTINCT FROM OLD.gr THEN v_note := v_note || ' · GR ' || trim_scale(OLD.gr)::text || '→' || trim_scale(NEW.gr)::text; END IF;
  IF NEW.slab3_rate IS DISTINCT FROM OLD.slab3_rate THEN v_note := v_note || ' · List ' || trim_scale(OLD.slab3_rate)::text || '→' || trim_scale(NEW.slab3_rate)::text; END IF;
  IF NEW.mepd_pct IS DISTINCT FROM OLD.mepd_pct THEN v_note := v_note || ' · MEPD % ' || coalesce(trim_scale(OLD.mepd_pct)::text, '-') || '→' || coalesce(trim_scale(NEW.mepd_pct)::text, '-'); END IF;
  IF NEW.oms IS DISTINCT FROM OLD.oms THEN v_note := v_note || ' · OMS ' || coalesce(trim_scale(OLD.oms)::text, '-') || '→' || coalesce(trim_scale(NEW.oms)::text, '-'); END IF;
  IF NEW.qps IS DISTINCT FROM OLD.qps THEN v_note := v_note || ' · QPS ' || trim_scale(OLD.qps)::text || '→' || trim_scale(NEW.qps)::text; END IF;
  IF NEW.free_bottle IS DISTINCT FROM OLD.free_bottle THEN v_note := v_note || ' · Free btl ' || trim_scale(OLD.free_bottle)::text || '→' || trim_scale(NEW.free_bottle)::text; END IF;
  IF NEW.case_config IS DISTINCT FROM OLD.case_config THEN v_note := v_note || ' · Case ' || trim_scale(OLD.case_config)::text || '→' || trim_scale(NEW.case_config)::text; END IF;
  IF v_note = '' THEN RETURN NEW; END IF;
  v_land := NEW.gr IS DISTINCT FROM OLD.gr OR NEW.mepd_pct IS DISTINCT FROM OLD.mepd_pct OR NEW.oms IS DISTINCT FROM OLD.oms
         OR NEW.qps IS DISTINCT FROM OLD.qps OR NEW.free_bottle IS DISTINCT FROM OLD.free_bottle OR NEW.case_config IS DISTINCT FROM OLD.case_config;
  v_note := 'Rate changed ' || to_char(public.lwb_party_rate_today(), 'DD Mon') || v_note;
  SELECT array_agg(DISTINCT k) INTO v_keys FROM (
    SELECT public.lwb_party_rate_key(NEW.pack_name) AS k
    UNION SELECT public.lwb_party_rate_key(OLD.pack_name)
    UNION SELECT public.lwb_party_rate_key(s.sku_key) FROM public.lwb_rate_pack_skus s WHERE s.pack_id = NEW.id) x;
  -- Grade lines: landing changed = special rate ends, back to the grade rate (the grade rate row, when it is written
  -- again, moves the line by lwb_party_offer_follow_grade).
  IF v_land THEN
    UPDATE public.lwb_party_rate_offer_lines l
       SET diff = 0, rate = coalesce((SELECT r.rate FROM public.lwb_rate_slab_rates r WHERE r.pack_id = NEW.id AND r.code = l.grade_code), l.rate),
           recheck_at = NULL, recheck_note = NULL
      FROM public.lwb_party_rate_offers o
     WHERE o.id = l.offer_id AND l.item_key = ANY(v_keys) AND l.grade_code IS NOT NULL
       AND o.status = 'ACTIVE' AND public.lwb_party_rate_state(o) IN ('RUNNING','UPCOMING');
  END IF;
  -- Fixed-rate lines: recheck mark as before.
  UPDATE public.lwb_party_rate_offer_lines l SET recheck_at = now(), recheck_note = left(v_note, 300)
    FROM public.lwb_party_rate_offers o
   WHERE o.id = l.offer_id AND l.item_key = ANY(v_keys) AND l.grade_code IS NULL
     AND public.lwb_party_rate_state(o) IN ('RUNNING','UPCOMING');
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_rate_pack_changed() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_party_rate_pack_changed ON public.lwb_rate_packs;
CREATE TRIGGER lwb_party_rate_pack_changed AFTER UPDATE ON public.lwb_rate_packs
  FOR EACH ROW EXECUTE FUNCTION public.lwb_party_rate_pack_changed();

COMMIT;

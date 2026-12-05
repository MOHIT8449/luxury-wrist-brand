-- LUXURY WRIST BRAND ERP — PARTY RATE OFFER vs GRADE / FOCUS RATE (5 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_party_rate_offer_dates_setup.sql and lwb_party_grade_setup.sql).
-- Safe to run again. Nothing is dropped.
--
-- Mohit (5 Dec 2026): HARDIK AGENCY (Grade A, focus party) got ₹455 from an old Party Rate Offer (RO-1811-01) while
-- its Focus rate for 250ML CSD is ₹450. Rule now: the party gets the LOWER of its offer and its Grade / Focus rate.
--   * lwb_party_grade_rate(party, sku): the party's own fixed rate for that SKU's pack today: Focus rate when the
--     party is a focus party today, else its Grade rate (NULL when none is typed).
--   * lwb_party_offer_item_lock: a salesman may save a rate from that Grade / Focus rate up to the offer.
-- Only these two functions change. No order, bill, stock, ledger or Tally data is written.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_party_grade_rate(p_party text, p_sku text)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_pack uuid; v_code text; v numeric;
BEGIN
  SELECT l.pack_id INTO v_pack FROM public.lwb_rate_pack_skus l WHERE l.sku_key = upper(btrim(coalesce(p_sku, ''))) LIMIT 1;
  IF v_pack IS NULL THEN RETURN NULL; END IF;
  IF public.lwb_party_focus_today(p_party) THEN
    SELECT r.rate INTO v FROM public.lwb_rate_slab_rates r JOIN public.lwb_rate_slabs s ON s.code = r.code AND s.kind = 'focus' AND s.active
     WHERE r.pack_id = v_pack LIMIT 1;
    IF v IS NOT NULL THEN RETURN v; END IF;
  END IF;
  SELECT c.rate_slab_code INTO v_code FROM public.lwb_customer_master c
   WHERE c.rate_slab_code IS NOT NULL AND upper(btrim(c.customer_name)) = upper(btrim(coalesce(p_party, '')))
   ORDER BY c.rate_slab_at DESC NULLS LAST LIMIT 1;
  IF v_code IS NULL THEN RETURN NULL; END IF;
  SELECT r.rate INTO v FROM public.lwb_rate_slab_rates r JOIN public.lwb_rate_slabs s ON s.code = r.code AND s.kind = 'grade'
   WHERE r.pack_id = v_pack AND r.code = v_code;
  RETURN v;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_grade_rate(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_offer_item_lock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_party text; v_no text; r record; v_role text; v_floor numeric;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.rate IS NOT DISTINCT FROM OLD.rate AND NEW.sku_name IS NOT DISTINCT FROM OLD.sku_name THEN RETURN NEW; END IF;
  SELECT o.customer_name, o.order_no INTO v_party, v_no FROM public.orders o WHERE o.id = NEW.order_id;
  IF btrim(coalesce(v_party, '')) = '' THEN RETURN NEW; END IF;
  SELECT * INTO r FROM public.lwb_party_offer_rate_rows(v_party, NEW.order_id) x WHERE x.sku_key = upper(btrim(coalesce(NEW.sku_name, '')));
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT lower(btrim(coalesce(u.role, ''))) INTO v_role FROM public.user_profiles u WHERE u.id = auth.uid();
  -- 5 Dec 2026 (Mohit): the party's Grade / Focus rate wins when it is lower than the offer; a salesman may bill
  -- any rate from that Grade / Focus rate up to the offer (never below the Grade / Focus rate).
  v_floor := public.lwb_party_grade_rate(v_party, NEW.sku_name);
  IF auth.uid() IS NOT NULL AND v_role IN ('sales','salesman') AND NOT public.lwb_rate_editor()
     AND coalesce(NEW.rate, -1) <> r.rate
     AND NOT (v_floor IS NOT NULL AND v_floor < r.rate AND NEW.rate >= v_floor AND NEW.rate < r.rate) THEN
    RAISE EXCEPTION 'OFFER_RATE_FIXED: % rate is fixed at ₹% for this party (%). Only Admin or Sales Head can change it.',
      NEW.sku_name, r.rate, r.offer_no;
  END IF;
  IF TG_OP = 'INSERT' AND r.offer_type = 'ONE_TIME' THEN
    UPDATE public.lwb_party_rate_offers SET used_at = now(), used_order_id = NEW.order_id, used_order_no = v_no
     WHERE id = r.offer_id AND used_order_id IS DISTINCT FROM NEW.order_id;
  END IF;
  RETURN NEW;
END;
$fn$;

COMMIT;

NOTIFY pgrst, 'reload schema';

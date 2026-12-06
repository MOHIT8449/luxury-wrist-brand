-- LUXURY WRIST BRAND ERP — RATE CARD: WHO MAY CHANGE A PARTY RATE + RATE HISTORY (6 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_rate_card_setup.sql and lwb_party_rate_roi_setup.sql). Safe to run again.
--
-- Mohit asked (6 Dec 2026):
--   * In the Order Entry Rate card only Admin and the sales-side logins Admin picks (Sales Head / Salesman) may change
--     a party's rate. Everyone else only sees it.
--   * An (i) on each pack shows when this party's rate was changed (date, rate, ± change, who, offer no.).
-- Objects:
--   * lwb_rate_card_editors(user_id)                 Sales Head / Salesman allowed to change rates in the Rate card
--   * lwb_rate_card_can_edit()                       Admin, or an active allowed Sales Head / Salesman
--   * lwb_rate_card_info()                           {can_edit, is_admin} for the page
--   * lwb_rate_card_people()                         Admin: sales-side logins with allowed yes / no
--   * lwb_rate_card_people_set(user, on)             Admin: allow / stop one login
--   * lwb_rate_card_save(p)                          allowed login: saves the changed rates as one Party Rate Offer
--                                                    (continuous, from today), same tables as the Party Rate Offer page
--   * lwb_rate_card_history(party, item)             Admin / Sales Head / allowed login: this party's rates of one pack
-- Only party rate offer rows are written. No order, stock, bill, ledger or Tally change.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_rate_card_editors (
  user_id uuid PRIMARY KEY,
  added_by uuid,
  added_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_rate_card_editors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_rate_card_editors FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_rate_card_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true AND lower(btrim(p.role)) = 'admin')
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_card_is_admin() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_rate_card_can_edit()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT public.lwb_rate_card_is_admin() OR EXISTS (
    SELECT 1 FROM public.user_profiles p JOIN public.lwb_rate_card_editors e ON e.user_id = p.id
     WHERE p.id = auth.uid() AND p.active = true AND lower(btrim(p.role)) IN ('manager','sales'))
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_card_can_edit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_card_can_edit() TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_rate_card_info()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Login needed.'; END IF;
  RETURN jsonb_build_object('can_edit', public.lwb_rate_card_can_edit(), 'is_admin', public.lwb_rate_card_is_admin());
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_card_info() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_card_info() TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_rate_card_people()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rate_card_is_admin() THEN RAISE EXCEPTION 'Only Admin can choose who changes rates.'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), p.role), 'role', lower(btrim(p.role)),
                                        'allowed', e.user_id IS NOT NULL)
                     ORDER BY CASE WHEN lower(btrim(p.role)) = 'manager' THEN 0 ELSE 1 END, p.full_name)
    FROM public.user_profiles p LEFT JOIN public.lwb_rate_card_editors e ON e.user_id = p.id
    WHERE p.active = true AND lower(btrim(p.role)) IN ('manager','sales')), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_card_people() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_card_people() TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_rate_card_people_set(p_user uuid, p_on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rate_card_is_admin() THEN RAISE EXCEPTION 'Only Admin can choose who changes rates.'; END IF;
  IF p_on THEN
    IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_user AND lower(btrim(p.role)) IN ('manager','sales')) THEN
      RAISE EXCEPTION 'Only a Sales Head or Salesman can be allowed.';
    END IF;
    INSERT INTO public.lwb_rate_card_editors(user_id, added_by) VALUES (p_user, auth.uid()) ON CONFLICT (user_id) DO NOTHING;
  ELSE
    DELETE FROM public.lwb_rate_card_editors WHERE user_id = p_user;
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_card_people_set(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_card_people_set(uuid, boolean) TO authenticated;

-- Changed rates from the Rate card -> one continuous Party Rate Offer from today (same numbering as lwb_party_rate_offer_save).
CREATE OR REPLACE FUNCTION public.lwb_rate_card_save(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_party text := btrim(coalesce(p->>'party_name', ''));
  v_date date := public.lwb_party_rate_today();
  v_id bigint; v_no text; v_n integer; v_l jsonb; v_line integer := 0; v_item text; v_rate numeric; v_land numeric; v_seen text[] := '{}';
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
    v_line := v_line + 1;
    INSERT INTO public.lwb_party_rate_offer_lines(offer_id, line_no, item, item_key, rate, note, landing)
    VALUES (v_id, v_line, v_item, public.lwb_party_rate_key(v_item), round(v_rate, 2), NULL, round(v_land, 2));
  END LOOP;
  IF v_line = 0 THEN RAISE EXCEPTION 'Change at least one rate.'; END IF;
  RETURN jsonb_build_object('id', v_id, 'offer_no', v_no);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_card_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_card_save(jsonb) TO authenticated;

-- (i) history: every rate this party got for one pack, newest first (same rows as lwb_party_rate_history) + ROI mark.
CREATE OR REPLACE FUNCTION public.lwb_rate_card_history(p_party text, p_item text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT (public.lwb_rate_editor() OR public.lwb_rate_card_can_edit()) THEN RAISE EXCEPTION 'Only Admin / Sales Head can see the rate history.'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('offer_date', h.offer_date, 'rate', h.rate, 'offer_no', h.offer_no, 'status', h.status,
                                        'by', public.lwb_party_rate_who(h.created_by), 'created_at', h.created_at, 'roi', h.roi,
                                        'offer_type', h.offer_type, 'valid_to', h.valid_to)
                     ORDER BY h.offer_date DESC, h.id DESC)
    FROM (SELECT o.id, o.offer_date, o.offer_no, o.created_by, o.status, o.created_at, o.offer_type, o.valid_to, l.rate, l.roi
            FROM public.lwb_party_rate_offer_lines l JOIN public.lwb_party_rate_offers o ON o.id = l.offer_id
           WHERE o.party_key = public.lwb_party_rate_key(p_party) AND l.item_key = public.lwb_party_rate_key(p_item)
           ORDER BY o.offer_date DESC, o.id DESC LIMIT 50) h), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_card_history(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_card_history(text, text) TO authenticated;

COMMIT;

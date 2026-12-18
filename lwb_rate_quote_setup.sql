-- LUXURY WRIST BRAND ERP — RATE CARD: SEND SELECTED PACKS TO THE PARTY + KEEP EVERY SENT LIST (18 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_party_rate_offer_setup.sql and lwb_rate_scheme_setup.sql). Safe to run again.
--
-- Mohit asked (18 Dec 2026): in the Order Entry Rate card, tick only some packs and send that list (pack, category, rate)
-- to the party, and keep each sent list so we can see later "on this day we gave this party these rates".
-- Objects:
--   * lwb_party_rate_quotes                  one row per list sent: party, brand, lines [{pack, category, rate}], how, who, when
--   * lwb_rate_quote_save(p)                 any active login: keeps one sent list (Image share / copy / download, WhatsApp text)
--   * lwb_rate_quote_list(party)             sent lists of one party, newest first (Admin / Sales Head: all; others: their own)
-- Only this new table is written. No rate, offer, order, stock, bill, ledger or Tally change.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_party_rate_quotes (
  id bigserial PRIMARY KEY,
  party_name text NOT NULL,
  party_key text NOT NULL,
  party_code text,
  brand text,
  lines jsonb NOT NULL,
  line_count integer NOT NULL,
  via text NOT NULL DEFAULT 'IMAGE',
  sent_by uuid,
  sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_party_rate_quotes_party_idx ON public.lwb_party_rate_quotes (party_key, sent_at DESC);
ALTER TABLE public.lwb_party_rate_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_party_rate_quotes FROM PUBLIC, anon, authenticated;

-- p = {party_name, party_code?, brand?, via?, lines:[{pack, category?, rate}]}
CREATE OR REPLACE FUNCTION public.lwb_rate_quote_save(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_party text := btrim(coalesce(p->>'party_name', ''));
  v_via text := upper(btrim(coalesce(p->>'via', 'IMAGE')));
  v_l jsonb; v_pack text; v_cat text; v_rate numeric; v_out jsonb := '[]'::jsonb; v_seen text[] := '{}';
  v_id bigint; v_at timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles u WHERE u.id = auth.uid() AND u.active = true) THEN
    RAISE EXCEPTION 'Login needed.';
  END IF;
  IF v_party = '' THEN RAISE EXCEPTION 'Pick the party.'; END IF;
  IF v_via NOT IN ('IMAGE','WHATSAPP','COPY','DOWNLOAD') THEN v_via := 'IMAGE'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION 'Pick at least one pack.'; END IF;
  IF jsonb_array_length(p->'lines') > 300 THEN RAISE EXCEPTION 'At most 300 packs in one list.'; END IF;

  FOR v_l IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    v_pack := left(btrim(coalesce(v_l->>'pack', '')), 120);
    IF v_pack = '' OR public.lwb_party_rate_key(v_pack) = ANY(v_seen) THEN CONTINUE; END IF;
    BEGIN v_rate := (v_l->>'rate')::numeric; EXCEPTION WHEN others THEN v_rate := NULL; END;
    IF v_rate IS NULL OR v_rate <= 0 THEN RAISE EXCEPTION 'No rate for %.', v_pack; END IF;
    v_cat := nullif(left(btrim(coalesce(v_l->>'category', '')), 60), '');
    v_seen := v_seen || public.lwb_party_rate_key(v_pack);
    v_out := v_out || jsonb_build_array(jsonb_build_object('pack', v_pack, 'category', v_cat, 'rate', round(v_rate, 2)));
  END LOOP;
  IF jsonb_array_length(v_out) = 0 THEN RAISE EXCEPTION 'Pick at least one pack.'; END IF;

  INSERT INTO public.lwb_party_rate_quotes(party_name, party_key, party_code, brand, lines, line_count, via, sent_by)
  VALUES (v_party, public.lwb_party_rate_key(v_party), nullif(btrim(coalesce(p->>'party_code', '')), ''),
          nullif(left(btrim(coalesce(p->>'brand', '')), 80), ''), v_out, jsonb_array_length(v_out), v_via, auth.uid())
  RETURNING id, sent_at INTO v_id, v_at;
  RETURN jsonb_build_object('id', v_id, 'sent_at', v_at, 'count', jsonb_array_length(v_out));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_quote_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_quote_save(jsonb) TO authenticated;

-- Sent lists of one party, newest first (last 50). Admin / Sales Head see every list; other logins only the ones they sent.
CREATE OR REPLACE FUNCTION public.lwb_rate_quote_list(p_party text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_all boolean := public.lwb_rate_editor();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles u WHERE u.id = auth.uid() AND u.active = true) THEN
    RAISE EXCEPTION 'Login needed.';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', q.id, 'sent_at', q.sent_at, 'brand', q.brand, 'via', q.via, 'lines', q.lines,
                                        'count', q.line_count, 'by', public.lwb_party_rate_who(q.sent_by))
                     ORDER BY q.sent_at DESC, q.id DESC)
    FROM (SELECT * FROM public.lwb_party_rate_quotes x
           WHERE x.party_key = public.lwb_party_rate_key(p_party) AND (v_all OR x.sent_by = auth.uid())
           ORDER BY x.sent_at DESC, x.id DESC LIMIT 50) q), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_quote_list(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_quote_list(text) TO authenticated;

COMMIT;

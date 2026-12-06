-- LUXURY WRIST BRAND ERP — PARTY ASKED RATE: ONLY FOR ITEMS THE PARTY IS NOT TAKING (6 Dec 2026)
--
-- Applied automatically when the PR is merged. Safe to run again. Needs lwb_party_sku_push_setup.sql.
--
-- Mohit: salesmen should not ask a new rate every time. A rate ask is allowed only for an item this party
-- has never bought, or has not ordered for 30+ days (stopping / discontinuing). Rules (in the database):
--   1. Item bought by this party in the last 30 days -> no rate ask.
--   2. One ask per party + item in 30 days: after Sales Head / Admin Give / Counter / Reject, the same item
--      cannot be asked again for 30 days. An open (pending) ask can be corrected (it is replaced).
--   3. At most 5 open asks per party.
-- A Rate card pack counts as bought when any SKU of the pack was bought (lwb_rate_pack_skus).

BEGIN;

-- Last PO date of an item (SKU name or Rate card pack) for one party. Same PO rule as lwb_party_sku_last.
CREATE OR REPLACE FUNCTION public.lwb_ask_item_last(p_party text, p_item text)
RETURNS date LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_keys text[] := ARRAY[upper(regexp_replace(btrim(coalesce(p_item,'')), '\s+', ' ', 'g'))]; v_more text[]; v_d date;
BEGIN
  IF to_regclass('public.lwb_rate_pack_skus') IS NOT NULL AND to_regclass('public.lwb_rate_packs') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(array_agg(upper(btrim(s.sku_key))), ''{}'') FROM public.lwb_rate_pack_skus s JOIN public.lwb_rate_packs p ON p.id = s.pack_id
              WHERE upper(regexp_replace(btrim(p.pack_name), ''\s+'', '' '', ''g'')) = $1' INTO v_more USING v_keys[1];
    v_keys := v_keys || v_more;
  END IF;
  SELECT max(coalesce(o.order_date, o.created_at) AT TIME ZONE 'Asia/Kolkata')::date INTO v_d
  FROM public.orders o JOIN public.order_items i ON i.order_id = o.id
  WHERE upper(btrim(coalesce(o.customer_name,''))) = upper(btrim(p_party))
    AND lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','canceled','rejected','draft','deleted')
    AND upper(regexp_replace(btrim(coalesce(i.sku_name,'')), '\s+', ' ', 'g')) = ANY(v_keys)
    AND greatest(coalesce(i.loaded_qty, i.approved_qty, i.ordered_qty, 0), coalesce(i.approved_qty, i.ordered_qty, 0)) > 0;
  RETURN v_d;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ask_item_last(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_rate_ask_add(p jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_party text := btrim(coalesce(p->>'party_name',''));
  v_order uuid; v_l jsonb; v_item text; v_rate numeric; v_our numeric; v_n integer := 0; v_last date; v_prev record; v_open integer;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF public.lwb_push_role() NOT IN ('admin','manager','sales') THEN RAISE EXCEPTION 'You cannot send a rate ask.'; END IF;
  IF v_party = '' THEN RAISE EXCEPTION 'Pick the party.'; END IF;
  IF NOT public.lwb_push_party_ok(v_party) THEN RAISE EXCEPTION 'This party is not yours.'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION 'Type the rate the party asks.'; END IF;
  IF jsonb_array_length(p->'lines') > 60 THEN RAISE EXCEPTION 'At most 60 rates at once.'; END IF;
  BEGIN v_order := nullif(p->>'order_id','')::uuid; EXCEPTION WHEN others THEN v_order := NULL; END;
  FOR v_l IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    v_item := left(upper(regexp_replace(btrim(coalesce(v_l->>'item','')), '\s+', ' ', 'g')), 120);
    IF v_item = '' THEN CONTINUE; END IF;
    BEGIN v_rate := (v_l->>'asked')::numeric; EXCEPTION WHEN others THEN v_rate := NULL; END;
    IF v_rate IS NULL OR v_rate <= 0 THEN RAISE EXCEPTION 'Enter the asked rate for %.', v_item; END IF;
    BEGIN v_our := nullif(v_l->>'our_rate','')::numeric; EXCEPTION WHEN others THEN v_our := NULL; END;
    -- 1. only an item this party is not taking (never / 30+ days)
    v_last := public.lwb_ask_item_last(v_party, v_item);
    IF v_last IS NOT NULL AND v_last > v_today - 30 THEN
      RAISE EXCEPTION '%: party bought it on % (in the last 30 days). Rate ask is only for items not taken for 30+ days.', v_item, to_char(v_last, 'DD-Mon');
    END IF;
    -- 2. one ask per item in 30 days
    SELECT a.status, a.decided_at INTO v_prev FROM public.lwb_party_rate_asks a
     WHERE a.party_key = upper(btrim(v_party)) AND a.item_key = v_item AND a.status <> 'PENDING' AND a.decided_at > now() - interval '30 days'
     ORDER BY a.decided_at DESC LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION '%: rate ask was % on %. Ask again after %.', v_item,
        CASE v_prev.status WHEN 'REJECTED' THEN 'rejected' WHEN 'GIVEN' THEN 'given' ELSE 'countered' END,
        to_char(v_prev.decided_at AT TIME ZONE 'Asia/Kolkata', 'DD-Mon'),
        to_char((v_prev.decided_at AT TIME ZONE 'Asia/Kolkata') + interval '30 days', 'DD-Mon');
    END IF;
    DELETE FROM public.lwb_party_rate_asks WHERE party_key = upper(btrim(v_party)) AND item_key = v_item AND status = 'PENDING';
    -- 3. at most 5 open asks per party
    SELECT count(*) INTO v_open FROM public.lwb_party_rate_asks WHERE party_key = upper(btrim(v_party)) AND status = 'PENDING';
    IF v_open >= 5 THEN RAISE EXCEPTION 'This party already has 5 open rate asks. Wait for Sales Head / Admin to decide.'; END IF;
    INSERT INTO public.lwb_party_rate_asks(party_name, party_key, item, item_key, asked_rate, our_rate, reason, order_id)
    VALUES (v_party, upper(btrim(v_party)), v_item, v_item, round(v_rate, 2), round(v_our, 2),
            left(nullif(btrim(coalesce(v_l->>'reason','')), ''), 200), v_order);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_ask_add(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_ask_add(jsonb) TO authenticated;

COMMIT;

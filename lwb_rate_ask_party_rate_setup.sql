-- LUXURY WRIST BRAND ERP — APPROVED RATE REQUEST = PARTY'S RATE UNTIL THE NEXT RATE CARD; RATE CARD FROM / TILL DATE (29 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. Nothing is dropped, no old row is changed.
--
-- Mohit asked (29 Dec 2026):
--   * A rate approved for a party (442 instead of 445) stays that party's rate. When the company scheme of the pack
--     (OMS, GR, MEPD %, QPS, free bottle, case) or the party's grade rate changes, every party takes the new grade
--     rate; a rate approved after that counts again. The newest event wins.
--   * A changed rate in the Rate card may have a From and a Till date.
-- Objects:
--   * lwb_party_rate_offers.ask_item / ask_grade_code / ask_grade_rate   set only on a rate made by an approved request
--   * lwb_rate_ask_decide(item, ok, keep)      same as before + fills those columns
--   * lwb_rate_ask_rate_end()                  triggers: scheme / grade rate changed = the approved rate ends (cancelled
--                                              with a note, still in the history)
--   * lwb_rate_card_save(p)                    + p.valid_from, p.valid_to
--   * lwb_pack_party_rates(packs)              + asked (true = ends with this change), for the Grade rates step
-- Rates typed on the Rate card / Party Rate Offer page do not end here (unchanged). No PO, stock, bill or ledger row is
-- written by the triggers.

BEGIN;

ALTER TABLE public.lwb_party_rate_offers ADD COLUMN IF NOT EXISTS ask_item uuid;
ALTER TABLE public.lwb_party_rate_offers ADD COLUMN IF NOT EXISTS ask_grade_code text;
ALTER TABLE public.lwb_party_rate_offers ADD COLUMN IF NOT EXISTS ask_grade_rate numeric;

CREATE OR REPLACE FUNCTION public.lwb_rate_ask_decide(p_item uuid, p_ok boolean, p_keep boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE i public.order_items%ROWTYPE; o public.orders%ROWTYPE; v_pack text; v_code text; v_offer jsonb; v_left integer;
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can approve a lower rate.'; END IF;
  SELECT * INTO i FROM public.order_items WHERE id = p_item FOR UPDATE;
  IF NOT FOUND OR i.asked_rate IS NULL THEN RAISE EXCEPTION 'This rate ask is not found.'; END IF;
  IF NOT public.lwb_rate_ask_mine(i.ask_by, (SELECT x.customer_name FROM public.orders x WHERE x.id = i.order_id)) THEN
    RAISE EXCEPTION 'This rate ask is for another Sales Head''s team.';
  END IF;
  IF i.ask_status IS DISTINCT FROM 'PENDING' THEN RAISE EXCEPTION 'This rate ask is already %.', lower(coalesce(i.ask_status,'closed')); END IF;
  SELECT * INTO o FROM public.orders WHERE id = i.order_id;
  IF p_ok AND lower(btrim(coalesce(o.status,''))) NOT IN ('pending_approval','pending','approved') THEN
    RAISE EXCEPTION 'PO % has moved ahead (%). Change the rate in Order Review instead.', o.order_no, o.status;
  END IF;
  PERFORM set_config('lwb.rate_ask_decide', '1', true);
  IF p_ok THEN
    UPDATE public.order_items SET rate = i.asked_rate, amount = round(coalesce(ordered_qty,0) * i.asked_rate, 2),
           ask_status = 'APPROVED', ask_decided_by = auth.uid(), ask_decided_at = now()
     WHERE id = i.id;
    UPDATE public.orders SET total_amount = (SELECT round(sum(coalesce(x.amount,0)), 2) FROM public.order_items x WHERE x.order_id = o.id)
     WHERE id = o.id;
  ELSE
    UPDATE public.order_items SET ask_status = 'REJECTED', ask_decided_by = auth.uid(), ask_decided_at = now() WHERE id = i.id;
  END IF;
  PERFORM set_config('lwb.rate_ask_decide', '', true);
  IF p_ok AND p_keep THEN
    SELECT p.pack_name INTO v_pack FROM public.lwb_rate_pack_skus k JOIN public.lwb_rate_packs p ON p.id = k.pack_id
     WHERE k.sku_key = upper(btrim(i.sku_name)) LIMIT 1;
    v_offer := public.lwb_party_rate_offer_save(jsonb_build_object('party_name', btrim(o.customer_name), 'offer_type', 'CONTINUOUS',
      'note', 'Lower rate approved on ' || coalesce(o.order_no, 'PO'),
      'lines', jsonb_build_array(jsonb_build_object('item', coalesce(v_pack, upper(btrim(i.sku_name))), 'rate', i.asked_rate))));
    -- this rate came from an approved rate request: it holds until the pack's scheme or the party's grade rate changes
    SELECT c.rate_slab_code INTO v_code FROM public.lwb_customer_master c
     WHERE c.rate_slab_code IS NOT NULL AND upper(btrim(c.customer_name)) = upper(btrim(coalesce(o.customer_name, '')))
     ORDER BY c.rate_slab_at DESC NULLS LAST LIMIT 1;
    UPDATE public.lwb_party_rate_offers SET ask_item = i.id, ask_grade_code = v_code,
           ask_grade_rate = (SELECT r.rate FROM public.lwb_rate_slab_rates r JOIN public.lwb_rate_pack_skus k ON k.pack_id = r.pack_id
                              WHERE k.sku_key = upper(btrim(i.sku_name)) AND r.code = v_code LIMIT 1)
     WHERE id = (v_offer->>'id')::bigint;
  END IF;
  SELECT count(*) INTO v_left FROM public.order_items x WHERE x.order_id = o.id AND x.ask_status = 'PENDING';
  IF v_left = 0 THEN
    DELETE FROM public.erp_notifications WHERE order_id = o.id AND notification_type IN ('RATE_ASK','RATE_ASK_INFO') AND is_read = false;
    IF to_regclass('public.lwb_tasks') IS NOT NULL THEN
      UPDATE public.lwb_tasks SET status = 'DONE', done_at = now(), closed_by = auth.uid(), last_activity_at = now()
       WHERE status IN ('OPEN','IN_PROGRESS') AND title = left('Lower rate asked: ' || btrim(coalesce(o.customer_name,'')) || ' · ' || coalesce(o.order_no,''), 150);
    END IF;
  END IF;
  IF i.ask_by IS NOT NULL AND i.ask_by IS DISTINCT FROM auth.uid() THEN
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
    VALUES (i.ask_by, CASE WHEN p_ok THEN 'Lower rate approved' ELSE 'Lower rate not approved' END,
            left(concat_ws(' · ', o.order_no, btrim(o.customer_name), upper(btrim(i.sku_name))) || ': ' ||
                 CASE WHEN p_ok THEN 'rate ₹' || to_char(i.asked_rate,'FM9999990.##') ELSE 'rate stays ₹' || to_char(i.rate,'FM9999990.##') END, 600),
            'RATE_ASK_DONE', o.id);
  END IF;
  RETURN jsonb_build_object('status', CASE WHEN p_ok THEN 'APPROVED' ELSE 'REJECTED' END, 'pending_left', v_left, 'offer', v_offer);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_rate_ask_rate_end()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_pack uuid; v_name text; v_old text; v_code text; v_rate numeric; v_grade boolean := TG_TABLE_NAME = 'lwb_rate_slab_rates';
BEGIN
  IF v_grade THEN
    v_pack := NEW.pack_id; v_code := NEW.code; v_rate := NEW.rate;
    SELECT p.pack_name INTO v_name FROM public.lwb_rate_packs p WHERE p.id = v_pack;
  ELSE
    v_pack := NEW.id; v_name := NEW.pack_name; v_old := OLD.pack_name;
  END IF;
  UPDATE public.lwb_party_rate_offers o
     SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_note = CASE WHEN v_grade THEN 'Ended: new grade rate' ELSE 'Ended: company scheme changed' END
   WHERE o.ask_item IS NOT NULL AND o.status = 'ACTIVE'
     AND (NOT v_grade OR (o.ask_grade_code = v_code AND o.ask_grade_rate IS DISTINCT FROM v_rate))
     AND EXISTS (SELECT 1 FROM public.lwb_party_rate_offer_lines l WHERE l.offer_id = o.id
                  AND (l.item_key IN (public.lwb_party_rate_key(v_name), public.lwb_party_rate_key(v_old))
                       OR l.item_key IN (SELECT public.lwb_party_rate_key(s.sku_key) FROM public.lwb_rate_pack_skus s WHERE s.pack_id = v_pack)));
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_ask_rate_end() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS lwb_rate_ask_rate_end_pack ON public.lwb_rate_packs;
CREATE TRIGGER lwb_rate_ask_rate_end_pack AFTER UPDATE ON public.lwb_rate_packs FOR EACH ROW
  WHEN ((NEW.gr, NEW.mepd_pct, NEW.oms, NEW.qps, NEW.free_bottle, NEW.case_config)
        IS DISTINCT FROM (OLD.gr, OLD.mepd_pct, OLD.oms, OLD.qps, OLD.free_bottle, OLD.case_config))
  EXECUTE FUNCTION public.lwb_rate_ask_rate_end();
DROP TRIGGER IF EXISTS lwb_rate_ask_rate_end_grade ON public.lwb_rate_slab_rates;
CREATE TRIGGER lwb_rate_ask_rate_end_grade AFTER INSERT OR UPDATE ON public.lwb_rate_slab_rates FOR EACH ROW
  EXECUTE FUNCTION public.lwb_rate_ask_rate_end();

CREATE OR REPLACE FUNCTION public.lwb_rate_card_save(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_party text := btrim(coalesce(p->>'party_name', ''));
  v_date date := public.lwb_party_rate_today(); v_from date; v_to date;
  v_id bigint; v_no text; v_n integer; v_l jsonb; v_line integer := 0; v_item text; v_rate numeric; v_land numeric; v_roi numeric; v_seen text[] := '{}';
BEGIN
  IF NOT public.lwb_rate_card_can_edit() THEN RAISE EXCEPTION 'You cannot change party rates. Ask Admin for Rate card permission.'; END IF;
  IF v_party = '' THEN RAISE EXCEPTION 'Pick the party.'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION 'Change at least one rate.'; END IF;
  IF jsonb_array_length(p->'lines') > 100 THEN RAISE EXCEPTION 'At most 100 rates at once.'; END IF;

  -- From / Till date (Mohit, 29 Dec 2026): both optional; Till = the rate holds up to and with that day.
  BEGIN v_from := coalesce(nullif(p->>'valid_from', '')::date, v_date); v_to := nullif(p->>'valid_to', '')::date;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Check the From and Till dates.'; END;
  IF v_from < v_date THEN RAISE EXCEPTION 'From date cannot be before today.'; END IF;
  IF v_to < v_from THEN RAISE EXCEPTION 'Till date is before the From date.'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('lwb_party_rate_offer_no'));
  SELECT count(*) + 1 INTO v_n FROM public.lwb_party_rate_offers WHERE offer_no LIKE 'RO-' || to_char(v_date, 'DDMM') || '-%'
     AND extract(year FROM offer_date) = extract(year FROM v_date);
  LOOP
    v_no := 'RO-' || to_char(v_date, 'DDMM') || '-' || lpad(v_n::text, 2, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.lwb_party_rate_offers WHERE offer_no = v_no);
    v_n := v_n + 1;
  END LOOP;

  INSERT INTO public.lwb_party_rate_offers(offer_no, party_name, party_key, party_code, offer_date, note, created_by, offer_type, valid_from, valid_to)
  VALUES (v_no, v_party, public.lwb_party_rate_key(v_party), nullif(btrim(coalesce(p->>'party_code', '')), ''), v_from,
          'Rate card (Order Entry, on call)', auth.uid(), CASE WHEN v_to IS NULL THEN 'CONTINUOUS' ELSE 'DATED' END, v_from, v_to)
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
    -- ROI passed on to the party (₹ / case): Admin only (Mohit, 7 Dec 2026)
    BEGIN v_roi := CASE WHEN public.lwb_rate_card_is_admin() THEN nullif(v_l->>'roi', '')::numeric END; EXCEPTION WHEN others THEN v_roi := NULL; END;
    IF v_roi IS NOT NULL AND (v_roi <= 0 OR v_roi > 1000) THEN v_roi := NULL; END IF;
    v_line := v_line + 1;
    INSERT INTO public.lwb_party_rate_offer_lines(offer_id, line_no, item, item_key, rate, note, roi, landing)
    VALUES (v_id, v_line, v_item, public.lwb_party_rate_key(v_item), round(v_rate, 2), NULL, round(v_roi, 2), round(v_land, 2));
  END LOOP;
  IF v_line = 0 THEN RAISE EXCEPTION 'Change at least one rate.'; END IF;
  RETURN jsonb_build_object('id', v_id, 'offer_no', v_no);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_pack_party_rates(p_packs uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can see party rates.'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('pack_id', y.pack_id, 'party', y.party_name, 'rate', y.rate, 'roi', y.roi, 'grade', y.grade_code, 'diff', y.diff, 'asked', y.asked)
                     ORDER BY y.party_name)
      FROM (SELECT DISTINCT ON (k.pack_id, o.party_key) k.pack_id, o.party_name, l.rate, l.roi, l.grade_code, l.diff, o.ask_item IS NOT NULL AS asked
              FROM (SELECT p.id AS pack_id, public.lwb_party_rate_key(p.pack_name) AS item_key FROM public.lwb_rate_packs p WHERE p.id = ANY(p_packs)
                    UNION SELECT s.pack_id, public.lwb_party_rate_key(s.sku_key) FROM public.lwb_rate_pack_skus s WHERE s.pack_id = ANY(p_packs)) k
              JOIN public.lwb_party_rate_offer_lines l ON l.item_key = k.item_key
              JOIN public.lwb_party_rate_offers o ON o.id = l.offer_id
             WHERE o.status = 'ACTIVE' AND public.lwb_party_rate_state(o) IN ('RUNNING','UPCOMING')
             ORDER BY k.pack_id, o.party_key, o.valid_from DESC, o.id DESC) y), '[]'::jsonb);
END;
$fn$;

-- Offer numbers: lpad(…, 2) cut the 100th offer of a day to "10", and the search for a free number never ended.
-- One approval is now one offer, so a busy day could reach it.
DO $do$
DECLARE f record; d text;
BEGIN
  FOR f IN SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
            AND position('lwb_party_rate_offer_no' IN p.prosrc) > 0 AND position('lpad(v_n::text, 2, ''0'')' IN p.prosrc) > 0 LOOP
    d := replace(pg_get_functiondef(f.oid), 'lpad(v_n::text, 2, ''0'')', 'lpad(v_n::text, greatest(2, length(v_n::text)), ''0'')');
    EXECUTE d;
  END LOOP;
END;
$do$;

REVOKE ALL ON FUNCTION public.lwb_rate_ask_decide(uuid, boolean, boolean), public.lwb_rate_card_save(jsonb), public.lwb_pack_party_rates(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_ask_decide(uuid, boolean, boolean), public.lwb_rate_card_save(jsonb), public.lwb_pack_party_rates(uuid[]) TO authenticated;

COMMIT;

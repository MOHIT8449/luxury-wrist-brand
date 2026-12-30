-- LUXURY WRIST BRAND ERP — RATE REQUESTS APPROVED BEFORE 29 DEC 2026 BECOME THE PARTY'S RATE (one time)
--
-- Runs by itself when merged to main, after lwb_rate_ask_party_rate_setup.sql. A second run does nothing.
--
-- Mohit chose on 29 Dec 2026: "Yes, apply the old ones too". For each party + pack the newest approved request counts, when:
--   * it is lower than what the party gets today,
--   * the pack's scheme (GR, MEPD %, OMS, QPS, free bottle, case) did not change after the approval,
--   * the fixed rate it was asked against is still a grade rate of that pack (the grade rates did not move),
--   * nobody typed a party rate for that pack after the approval.
-- Writes only new party rate offers, numbered RO-OLD-001 and on. They end like every approved rate (new scheme / grade
-- rate) and can be cancelled on the Party Rate Offer page. No PO, bill, stock or ledger row is changed.

BEGIN;

DO $do$
DECLARE x record; v_id bigint; v_n integer := 0; v_code text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.lwb_party_rate_offers WHERE offer_no LIKE 'RO-OLD-%') THEN RETURN; END IF;
  FOR x IN
    SELECT a.* FROM (
      SELECT DISTINCT ON (upper(btrim(o.customer_name)), k.pack_id)
             i.id AS item_id, o.id AS order_id, o.order_no, btrim(o.customer_name) AS party, upper(btrim(i.sku_name)) AS sku,
             i.asked_rate, i.ask_fixed_rate, i.ask_decided_at, i.ask_decided_by, k.pack_id, p.pack_name
        FROM public.order_items i
        JOIN public.orders o ON o.id = i.order_id
        JOIN public.lwb_rate_pack_skus k ON k.sku_key = upper(btrim(i.sku_name))
        JOIN public.lwb_rate_packs p ON p.id = k.pack_id
       WHERE i.ask_status = 'APPROVED' AND i.asked_rate > 0 AND i.ask_decided_at IS NOT NULL AND btrim(coalesce(o.customer_name, '')) <> ''
       ORDER BY upper(btrim(o.customer_name)), k.pack_id, i.ask_decided_at DESC, i.id) a
     WHERE a.asked_rate < least((SELECT r.rate FROM public.lwb_party_offer_rate_rows(a.party, a.order_id) r WHERE r.sku_key = a.sku),
                                public.lwb_party_grade_rate(a.party, a.sku))
       AND EXISTS (SELECT 1 FROM public.lwb_rate_slab_rates r JOIN public.lwb_rate_slabs s ON s.code = r.code AND s.kind IN ('grade','focus')
                    WHERE r.pack_id = a.pack_id AND r.rate = a.ask_fixed_rate)
       AND NOT EXISTS (SELECT 1 FROM public.lwb_change_log l
                        WHERE l.table_name = 'lwb_rate_packs' AND l.action = 'UPDATE' AND l.row_id = a.pack_id::text AND l.changed_at > a.ask_decided_at
                          AND l.changes ?| ARRAY['gr','mepd_pct','oms','qps','free_bottle','case_config'])
       AND NOT EXISTS (SELECT 1 FROM public.lwb_party_rate_offers f JOIN public.lwb_party_rate_offer_lines l ON l.offer_id = f.id
                        WHERE f.party_key = public.lwb_party_rate_key(a.party) AND f.created_at > a.ask_decided_at
                          AND l.item_key IN (public.lwb_party_rate_key(a.pack_name), public.lwb_party_rate_key(a.sku)))
     ORDER BY a.ask_decided_at, a.item_id
  LOOP
    v_n := v_n + 1;
    SELECT c.rate_slab_code INTO v_code FROM public.lwb_customer_master c
     WHERE c.rate_slab_code IS NOT NULL AND upper(btrim(c.customer_name)) = upper(x.party) ORDER BY c.rate_slab_at DESC NULLS LAST LIMIT 1;
    INSERT INTO public.lwb_party_rate_offers (offer_no, party_name, party_key, offer_date, note, created_by, offer_type, valid_from,
                                              ask_item, ask_grade_code, ask_grade_rate)
    VALUES ('RO-OLD-' || lpad(v_n::text, greatest(3, length(v_n::text)), '0'), x.party, public.lwb_party_rate_key(x.party),
            (x.ask_decided_at AT TIME ZONE 'Asia/Kolkata')::date, 'Lower rate approved on ' || coalesce(x.order_no, 'PO'), x.ask_decided_by,
            'CONTINUOUS', (x.ask_decided_at AT TIME ZONE 'Asia/Kolkata')::date, x.item_id, v_code,
            (SELECT r.rate FROM public.lwb_rate_slab_rates r WHERE r.pack_id = x.pack_id AND r.code = v_code))
    RETURNING id INTO v_id;
    INSERT INTO public.lwb_party_rate_offer_lines (offer_id, line_no, item, item_key, rate)
    VALUES (v_id, 1, x.pack_name, public.lwb_party_rate_key(x.pack_name), round(x.asked_rate, 2));
  END LOOP;
  RAISE NOTICE 'LWB-REPORT old approved rates made party rates: %', v_n;
END;
$do$;

COMMIT;

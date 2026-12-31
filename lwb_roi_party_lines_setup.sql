-- LUXURY WRIST BRAND ERP - OLD ROI MARKS OF PARTY RATES COUNT ONLY ON A PACK THAT HAS ROI (31 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_roi_per_listing_setup.sql). Safe to run again. No row is changed.
--
-- Mohit (31 Dec 2026): ROI shows and counts only on the listings where it is typed. A party rate saved earlier with ROI 5 on
-- another pack kept its ROI in the Rate card, the grade step and the PO List.
--   * lwb_pack_party_rates: a party's ROI only when the pack has its own ROI.
--   * lwb_party_roi_orders (green ROI mark in the PO List): the same for orders from 31 Dec 2026; older orders stay as they were.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_pack_party_rates(p_packs uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can see party rates.'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('pack_id', y.pack_id, 'party', y.party_name, 'rate', y.rate,
                       'roi', CASE WHEN (SELECT rp.roi FROM public.lwb_rate_packs rp WHERE rp.id = y.pack_id) > 0 THEN y.roi END,
                       'grade', y.grade_code, 'diff', y.diff, 'asked', y.asked)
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
REVOKE ALL ON FUNCTION public.lwb_pack_party_rates(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_pack_party_rates(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_roi_orders(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rate_editor() OR p_ids IS NULL THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    WITH lines AS (
      SELECT i.id AS item_id, o.id AS order_id, public.lwb_party_rate_key(o.customer_name) AS party_key,
             upper(btrim(coalesce(i.sku_name, ''))) AS sku_key,
             timezone('Asia/Kolkata', o.order_date::timestamptz)::date AS d,
             coalesce(nullif(i.loaded_qty, 0), i.approved_qty, i.ordered_qty, 0)::numeric AS cases
      FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o JOIN public.order_items i ON i.order_id = o.id
      WHERE o.id = ANY(p_ids[1:500])
    ), hit AS (
      SELECT DISTINCT ON (x.item_id) x.order_id, x.cases, x.d, x.sku_key, l.roi
      FROM lines x
      JOIN public.lwb_party_rate_offers ofr ON ofr.party_key = x.party_key AND ofr.status = 'ACTIVE'
        AND ofr.valid_from <= x.d AND (ofr.offer_type <> 'DATED' OR ofr.valid_to >= x.d)
        AND (ofr.offer_type <> 'ONE_TIME' OR ofr.used_order_id = x.order_id)
      JOIN public.lwb_party_rate_offer_lines l ON l.offer_id = ofr.id AND l.roi > 0
      WHERE l.item_key = x.sku_key
         OR EXISTS (SELECT 1 FROM public.lwb_rate_pack_skus ps JOIN public.lwb_rate_packs pk ON pk.id = ps.pack_id
                     WHERE public.lwb_party_rate_key(pk.pack_name) = l.item_key AND upper(btrim(ps.sku_key)) = x.sku_key)
      ORDER BY x.item_id, ofr.valid_from DESC, ofr.id DESC
    )
    SELECT jsonb_agg(jsonb_build_object('id', g.order_id, 'cases', g.cases, 'amount', g.amount))
    FROM (SELECT h.order_id, round(sum(h.cases), 2) AS cases, round(sum(h.cases * h.roi), 2) AS amount FROM hit h
           WHERE h.d < DATE '2026-12-31' OR EXISTS (SELECT 1 FROM public.lwb_rate_pack_skus ps JOIN public.lwb_rate_packs pk ON pk.id = ps.pack_id
                                                     WHERE upper(btrim(ps.sku_key)) = h.sku_key AND pk.roi > 0)
           GROUP BY h.order_id) g), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_roi_orders(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_roi_orders(uuid[]) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

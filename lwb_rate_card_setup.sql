-- LUXURY WRIST BRAND ERP — ORDER ENTRY "RATE CARD" (6 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_rate_scheme_setup.sql and lwb_order_rates_setup.sql). Safe to run again.
--
-- Mohit asked (6 Dec 2026): on Order Entry, after picking a party, a "Rate card" button shows every pack
-- (250 ml, 600 ml ...) with this party's rate in one popup, so all rates can be told to the party on a call.
-- Salesman: view only. Admin / Sales Head: change a rate there (saved as a Party Rate Offer, same as before).
--   * lwb_rate_card_packs() -> [{pack, sort_no, skus:[sku_key,...]}] active rate packs with their SKUs.
--     Names only: no landing, GR, scheme or margin (a salesman may call it). Rates come from lwb_order_rates etc.
-- Read only. No order, rate, stock, bill, ledger or Tally data is changed.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_rate_card_packs()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_po_entry_user() THEN RAISE EXCEPTION 'Only Admin, Sales Head or Salesman can see the rate card.'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('pack', p.pack_name, 'sort_no', p.sort_no, 'skus', s.skus) ORDER BY p.sort_no, p.pack_name)
    FROM public.lwb_rate_packs p
    JOIN LATERAL (SELECT jsonb_agg(l.sku_key ORDER BY l.sku_key) skus FROM public.lwb_rate_pack_skus l WHERE l.pack_id = p.id) s ON s.skus IS NOT NULL
    WHERE p.active IS NOT FALSE), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_card_packs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_card_packs() TO authenticated;

COMMIT;

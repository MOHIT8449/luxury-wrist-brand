-- Shop Location + Photo: Godown pickup parties (Mohit, 23 and 24 Dec 2026). Safe to run again.
-- They are not in the pending list, the count or the task (lwb_party_shop_base leaves them out).
--   * By itself: every PO of the party is Self Pickup.
--   * Marked (Mohit, 24 Dec 2026): Admin / Sales Head tick parties in Pending and press Godown pickup, or tick "Only picks up from
--     our godown" in Party Master. Undo puts the party back in Pending. A delivery decided after the mark also puts it back.
-- lwb_party_shop_pickup() = the Godown pickup tab and the search: a salesman sees his own parties, and may still save the shop.
-- lwb_party_shop_pickup_mark(parties, on) = mark / undo, Admin and Sales Head only.
-- No order, stock, payment or saved location changes. Run after lwb_party_shop_task_setup.sql. Test: tests/party-shop-task.
SET lock_timeout = '20s';
BEGIN;

DROP FUNCTION IF EXISTS public.lwb_party_shop_pickup();   -- more columns since 24 Dec 2026
CREATE FUNCTION public.lwb_party_shop_pickup()
RETURNS TABLE(customer_id uuid, customer_code text, customer_name text, city text, area text, address text, mobile text,
  need_loc boolean, need_photo boolean, owner_id uuid, owner_name text, marked boolean, marked_at timestamptz, marked_by text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_party_shop_role(auth.uid());
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin', 'manager', 'helper', 'sales', 'salesman') THEN RETURN; END IF;
  RETURN QUERY SELECT m.id, m.customer_code::text, m.customer_name::text, m.city::text, m.area::text, m.billing_address::text, m.mobile::text,
      m.geo_lat IS NULL OR dr.pin, (m.shop_photo IS NULL AND m.shop_photo2 IS NULL) OR (m.geo_lat IS NOT NULL AND dr.pin), p.id, nullif(btrim(p.full_name), ''),
      coalesce(m.pickup_only, false), m.pickup_at, nullif(btrim(k.full_name), '')
    FROM public.lwb_customer_master m
    CROSS JOIN LATERAL (SELECT public.lwb_party_pin_by_driver(m.geo_by, m.geo_status) AS pin) dr
    LEFT JOIN public.lwb_party_salesman a ON a.customer_id = m.id
    LEFT JOIN public.user_profiles p ON p.id = a.salesman_id
    LEFT JOIN public.user_profiles k ON k.id = m.pickup_by
    WHERE coalesce(m.is_active, true) AND m.merged_into IS NULL AND NOT coalesce(m.is_cash_sale, false)
      AND (v_role IN ('admin', 'manager', 'helper') OR a.salesman_id = auth.uid())
      AND NOT EXISTS (SELECT 1 FROM public.lwb_party_shop_base() b WHERE b.customer_id = m.id)
    ORDER BY m.customer_name;
END $fn$;

-- Mark (p_on) or undo. Only parties with something still missing can be marked. Returns how many changed.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_pickup_mark(p_ids uuid[], p_on boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE n integer;
BEGIN
  IF NOT coalesce(public.lwb_party_pin_can(true), false) THEN RAISE EXCEPTION 'Admin or Sales Head only'; END IF;
  IF p_on IS NULL OR coalesce(cardinality(p_ids), 0) = 0 THEN RAISE EXCEPTION 'Select a party first'; END IF;
  IF p_on THEN   -- pickup_at is set here too: a party marked before and back after a delivery is marked again from now
    UPDATE public.lwb_customer_master m SET pickup_only = true, pickup_at = now(), pickup_by = auth.uid()
     WHERE m.id = ANY (p_ids) AND EXISTS (SELECT 1 FROM public.lwb_party_shop_base() b WHERE b.customer_id = m.id AND (b.need_loc OR b.need_photo));
  ELSE
    UPDATE public.lwb_customer_master m SET pickup_only = false WHERE m.id = ANY (p_ids) AND m.pickup_only;
  END IF;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_shop_pickup(), public.lwb_party_shop_pickup_mark(uuid[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_shop_pickup(), public.lwb_party_shop_pickup_mark(uuid[], boolean) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

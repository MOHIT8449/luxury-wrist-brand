-- Shop Location + Photo: self pickup parties in the search (Mohit, 23 Dec 2026). Safe to run again; read-only.
-- They are not in the pending list, the count or the task (lwb_party_shop_base leaves them out), but a salesman who
-- searches one must see why it is not pending, and may save the shop now (lwb_party_shop_save already allows it).
-- Run after lwb_party_shop_task_setup.sql. Test: tests/party-shop-task.
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_party_shop_pickup()
RETURNS TABLE(customer_id uuid, customer_code text, customer_name text, city text, area text, address text, mobile text,
  need_loc boolean, need_photo boolean, owner_id uuid, owner_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_party_shop_role(auth.uid());
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin', 'manager', 'helper', 'sales', 'salesman') THEN RETURN; END IF;
  RETURN QUERY SELECT m.id, m.customer_code::text, m.customer_name::text, m.city::text, m.area::text, m.billing_address::text, m.mobile::text,
      true, m.shop_photo IS NULL AND m.shop_photo2 IS NULL, p.id, nullif(btrim(p.full_name), '')
    FROM public.lwb_customer_master m
    LEFT JOIN public.lwb_party_salesman a ON a.customer_id = m.id
    LEFT JOIN public.user_profiles p ON p.id = a.salesman_id
    WHERE m.geo_lat IS NULL AND coalesce(m.is_active, true) AND m.merged_into IS NULL AND NOT coalesce(m.is_cash_sale, false)
      AND (v_role IN ('admin', 'manager', 'helper') OR a.salesman_id = auth.uid())
      AND NOT EXISTS (SELECT 1 FROM public.lwb_party_shop_base() b WHERE b.customer_id = m.id)
    ORDER BY m.customer_name;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_shop_pickup() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_shop_pickup() TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

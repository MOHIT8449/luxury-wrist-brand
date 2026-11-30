-- LUXURY WRIST BRAND ERP — DIAL BOOK: CHANGE / REMOVE A PARTY'S WRONG MOBILE (28 Nov 2026)
--
-- Mohit asked (28 Nov 2026): a party shows "⚠ Same no." because a wrong (duplicate) number was saved on it.
-- From the Dial Book, Admin / Sales Head / Accounts can put the right number, or remove the wrong one.
-- 30 Nov 2026: a salesman too, for his own parties (the daily "duplicate number" task, lwb_party_mobile_daily_setup.sql).
--
--   lwb_dial_party_mobile_change(customer_id, mobile)
--       mobile = 10-digit  -> party mobile changed (refused quietly when that number is already someone else's)
--       mobile = '' / NULL -> party mobile removed (the party then shows in the "mobile missing" task list)
--       Every change is kept in lwb_party_mobile_fills (who, when, old number; mobile '' = removed).
--
-- Only lwb_customer_master.mobile and lwb_party_mobile_fills are written. Safe to run again.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_dial_party_mobile_change(p_customer_id uuid, p_mobile text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE r text := public.lwb_dial_role(); v_mob text := public.lwb_dial_mob(p_mobile); v_own jsonb; v_name text; m record;
BEGIN
  IF coalesce(r, '') NOT IN ('admin','manager','accounts')
     AND NOT (r = 'sales' AND EXISTS (SELECT 1 FROM public.lwb_party_salesman a WHERE a.customer_id = p_customer_id AND a.salesman_id = auth.uid())) THEN
    RAISE EXCEPTION 'Only Admin, Sales Head, Accounts or the party''s salesman can change a party number';
  END IF;
  IF v_mob IS NULL AND nullif(btrim(coalesce(p_mobile, '')), '') IS NOT NULL THEN RAISE EXCEPTION 'Enter a 10-digit mobile'; END IF;
  SELECT c.id, c.customer_name, c.mobile INTO m FROM public.lwb_customer_master c
   WHERE c.id = p_customer_id AND coalesce(c.is_active, true) FOR UPDATE;
  IF m.id IS NULL THEN RAISE EXCEPTION 'Party not found'; END IF;
  IF v_mob IS NOT NULL THEN
    IF public.lwb_dial_mob(m.mobile) = v_mob THEN RETURN jsonb_build_object('saved', false, 'same', true); END IF;
    v_own := public.lwb_dial_owner(v_mob);
    IF v_own IS NOT NULL AND NOT (v_own->>'kind' = 'PARTY' AND v_own->>'ref' = m.id::text AND (v_own->>'extra')::boolean IS NOT TRUE) THEN
      RETURN jsonb_build_object('saved', false, 'owner', v_own->>'name', 'owner_kind', v_own->>'kind');
    END IF;
  END IF;
  SELECT coalesce(nullif(btrim(x.full_name), ''), 'Staff') INTO v_name FROM public.user_profiles x WHERE x.id = auth.uid();
  UPDATE public.lwb_customer_master SET mobile = v_mob WHERE id = m.id;
  INSERT INTO public.lwb_party_mobile_fills(customer_id, old_mobile, mobile, filled_by, filled_by_name)
  VALUES (m.id, nullif(btrim(coalesce(m.mobile, '')), ''), coalesce(v_mob, ''), auth.uid(), v_name);
  RETURN jsonb_build_object('saved', true, 'removed', v_mob IS NULL, 'masked', public.lwb_dial_mask(v_mob));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dial_party_mobile_change(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dial_party_mobile_change(uuid, text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

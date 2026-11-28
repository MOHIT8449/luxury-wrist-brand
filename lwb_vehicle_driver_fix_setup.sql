-- LUXURY WRIST BRAND ERP — DIAL BOOK: FIX OR REMOVE A TRUCK DRIVER (28 Nov 2026)
--
-- Mohit asked (28 Nov 2026): a driver saved for testing (or with a wrong name / number) must be changed or removed
-- from the Dial Book Drivers tab.
--
--   lwb_vehicle_driver_fix(ref, name, mobile, remove)     Admin / Sales Head
--     ref = vehicle_key (current driver of the gaadi) or vehicle_key:mobile (old driver), as lwb_dial_all gives it.
--     remove = true  -> this driver is deleted from the gaadi (history row too). When it was the current driver, the
--                       newest old driver of that gaadi becomes current again; none left = the gaadi leaves the list.
--     else           -> name and / or mobile changed (mobile blank = same). Refused when the gaadi already has
--                       that number on another driver.
--
-- Only lwb_vehicle_driver and lwb_vehicle_driver_hist are written. Purchase bills (Goods Inward) are not touched.
-- Safe to run again.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_vehicle_driver_fix(p_ref text, p_name text DEFAULT NULL, p_mobile text DEFAULT NULL, p_remove boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_ref text := btrim(coalesce(p_ref, '')); v_key text; v_mob text; v_cur boolean; d public.lwb_vehicle_driver;
        v_new text := public.lwb_dial_mob(p_mobile); v_name text := left(upper(nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), '')), 80);
        h public.lwb_vehicle_driver_hist;
BEGIN
  IF coalesce(public.lwb_dial_role(), '') NOT IN ('admin','manager') THEN
    RAISE EXCEPTION 'Only Admin or Sales Head can change or remove a driver';
  END IF;
  IF v_new IS NULL AND nullif(btrim(coalesce(p_mobile, '')), '') IS NOT NULL THEN RAISE EXCEPTION 'Enter a 10-digit mobile'; END IF;
  v_cur := position(':' in v_ref) = 0;
  v_key := split_part(v_ref, ':', 1);
  SELECT * INTO d FROM public.lwb_vehicle_driver WHERE vehicle_key = v_key FOR UPDATE;
  v_mob := CASE WHEN v_cur THEN d.driver_mobile ELSE split_part(v_ref, ':', 2) END;
  IF v_mob IS NULL OR (v_cur AND d.vehicle_key IS NULL)
     OR (NOT v_cur AND NOT EXISTS (SELECT 1 FROM public.lwb_vehicle_driver_hist x WHERE x.vehicle_key = v_key AND x.driver_mobile = v_mob)) THEN
    RAISE EXCEPTION 'Driver not found';
  END IF;

  IF coalesce(p_remove, false) THEN
    DELETE FROM public.lwb_vehicle_driver_hist WHERE vehicle_key = v_key AND driver_mobile = v_mob;
    IF v_cur OR d.driver_mobile = v_mob THEN
      DELETE FROM public.lwb_vehicle_driver WHERE vehicle_key = v_key;
      SELECT * INTO h FROM public.lwb_vehicle_driver_hist WHERE vehicle_key = v_key ORDER BY last_at DESC LIMIT 1;
      IF h.vehicle_key IS NOT NULL THEN
        INSERT INTO public.lwb_vehicle_driver(vehicle_key, vehicle_no, driver_mobile, driver_name, transport_name, updated_by, updated_at)
        VALUES (h.vehicle_key, h.vehicle_no, h.driver_mobile, h.driver_name, h.transport_name, auth.uid(), h.last_at);
      END IF;
      RETURN jsonb_build_object('removed', true, 'now_driver', h.driver_name, 'now_masked', public.lwb_dial_mask(h.driver_mobile));
    END IF;
    RETURN jsonb_build_object('removed', true);
  END IF;

  v_new := coalesce(v_new, v_mob);
  IF v_new <> v_mob AND EXISTS (SELECT 1 FROM public.lwb_vehicle_driver_hist x WHERE x.vehicle_key = v_key AND x.driver_mobile = v_new) THEN
    RETURN jsonb_build_object('saved', false, 'same_vehicle', true);
  END IF;
  UPDATE public.lwb_vehicle_driver_hist SET driver_mobile = v_new, driver_name = coalesce(v_name, driver_name), updated_by = auth.uid()
   WHERE vehicle_key = v_key AND driver_mobile = v_mob;
  IF d.driver_mobile = v_mob THEN
    UPDATE public.lwb_vehicle_driver SET driver_mobile = v_new, driver_name = coalesce(v_name, driver_name), updated_by = auth.uid()
     WHERE vehicle_key = v_key;
  END IF;
  RETURN jsonb_build_object('saved', true, 'masked', public.lwb_dial_mask(v_new));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_vehicle_driver_fix(text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_vehicle_driver_fix(text, text, text, boolean) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

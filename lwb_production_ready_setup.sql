-- LUXURY WRIST BRAND ERP — production checks from Mohit's reel (26 Dec 2026).
-- 1. Two functions failed when called from a page: "DELETE requires a WHERE clause" (the API refuses a DELETE
--    without WHERE; the 30-minute job is not affected).
--      lwb_rent_km_save               Admin > Fleet Master > Save rent chart
--      lwb_order_delay_notify_internal  the late-PO bell when PO / Sales opens
--    Changed in place, only those DELETE lines. Run this file again after lwb_rent_km_chart_setup.sql or
--    lwb_order_delay_alert_setup.sql.
-- 2. lwb_page_errors: script errors on staff screens, so Admin sees them in System Test Report. Error text,
--    page name and role only: no form values, no party or money data. Kept 30 days.
BEGIN;

DO $fix$
DECLARE r record; d text;
BEGIN
  FOR r IN SELECT p.oid FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('lwb_rent_km_save', 'lwb_order_delay_notify_internal') LOOP
    d := pg_get_functiondef(r.oid);
    d := replace(d, 'DELETE FROM public.lwb_rent_km_rates;', 'DELETE FROM public.lwb_rent_km_rates WHERE true;');
    d := replace(d, 'DELETE FROM public.lwb_rent_km_perkm;', 'DELETE FROM public.lwb_rent_km_perkm WHERE true;');
    d := replace(d, 'DELETE FROM pg_temp.lwb_delay_new;', 'DELETE FROM pg_temp.lwb_delay_new WHERE true;');
    EXECUTE d;
  END LOOP;
END
$fix$;

CREATE TABLE IF NOT EXISTS public.lwb_page_errors (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day        date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
  page       text NOT NULL,
  message    text NOT NULL,
  place      text NOT NULL DEFAULT '',
  role       text NOT NULL DEFAULT '',
  phone      boolean NOT NULL DEFAULT false,
  times      integer NOT NULL DEFAULT 1,
  first_at   timestamptz NOT NULL DEFAULT now(),
  last_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (day, page, message, place, role, phone)
);
ALTER TABLE public.lwb_page_errors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_page_errors FROM PUBLIC, anon, authenticated;

-- One error from the page of an active login. The same error on the same day only raises the count;
-- at most 300 different ones a day, so a broken page can never fill the table.
CREATE OR REPLACE FUNCTION public.lwb_page_trouble(p_page text, p_message text, p_place text, p_phone boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text; v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_page text := left(regexp_replace(coalesce(p_page, ''), '[^a-zA-Z0-9_-]', '', 'g'), 60);
  v_msg text := left(btrim(coalesce(p_message, '')), 200);
  v_place text := left(regexp_replace(coalesce(p_place, ''), '[^a-zA-Z0-9_.:-]', '', 'g'), 80);
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active IS TRUE;
  IF v_role IS NULL OR v_page = '' OR v_msg = '' THEN RETURN; END IF;
  UPDATE public.lwb_page_errors e SET times = e.times + 1, last_at = now()
  WHERE e.day = v_day AND e.page = v_page AND e.message = v_msg AND e.place = v_place
    AND e.role = v_role AND e.phone = coalesce(p_phone, false);
  IF FOUND THEN RETURN; END IF;
  IF (SELECT count(*) FROM public.lwb_page_errors e WHERE e.day = v_day) >= 300 THEN RETURN; END IF;
  DELETE FROM public.lwb_page_errors e WHERE e.day < v_day - 30;
  INSERT INTO public.lwb_page_errors (page, message, place, role, phone)
  VALUES (v_page, v_msg, v_place, v_role, coalesce(p_phone, false))
  ON CONFLICT (day, page, message, place, role, phone) DO UPDATE SET times = public.lwb_page_errors.times + 1, last_at = now();
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_page_trouble(text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_page_trouble(text, text, text, boolean) TO authenticated;

-- Admin: errors of the last 7 days, one line per page and error, newest first.
CREATE OR REPLACE FUNCTION public.lwb_page_trouble_list()
RETURNS TABLE (page text, message text, place text, roles text, phone boolean, times bigint, last_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Only Admin can see page errors'; END IF;
  RETURN QUERY
    SELECT e.page, e.message, e.place, string_agg(DISTINCT e.role, ', '), bool_and(e.phone), sum(e.times)::bigint, max(e.last_at)
    FROM public.lwb_page_errors e
    WHERE e.day > (now() AT TIME ZONE 'Asia/Kolkata')::date - 7
    GROUP BY e.page, e.message, e.place ORDER BY max(e.last_at) DESC LIMIT 100;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_page_trouble_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_page_trouble_list() TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';
SELECT 'delete lines fixed' AS item, NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('lwb_rent_km_save', 'lwb_order_delay_notify_internal') AND prosrc ~ 'DELETE FROM [a-z_.]+;') AS ok
UNION ALL SELECT 'page errors table', to_regclass('public.lwb_page_errors') IS NOT NULL;

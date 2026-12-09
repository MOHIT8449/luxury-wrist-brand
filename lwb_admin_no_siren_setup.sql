-- LUXURY WRIST BRAND ERP — 🔕 NO SIREN FOR ADMIN (Mohit, 9 Dec 2026)
--
-- Mohit: "एडमिन के पेज पे कोई भी जात का सायरन का ऐसा कुछ नहीं बजना चाहिए।"
--
--   * A task given to an Admin never gets the siren (urgent or not). Admin still sees the task and
--     its normal bell; only the 20-minute siren / full-screen alarm / phone alarm is gone.
--   * Turning the siren ON for a task that sits with an Admin does nothing (stays off).
--   * lwb_task_my_sirens() returns nothing for an Admin login, so neither the website nor the
--     Android app can ring a siren for Admin. The Admin "demo siren" is switched off.
--   * Clean-up: open siren tasks sitting with an Admin get siren = off, and unread TASK_SIREN bells
--     of Admins are marked read.
--   * Everyone else (Sales Head, salesman, godown, ...) keeps the siren exactly as before.
--
-- Needs lwb_task_siren_setup.sql + lwb_task_siren_native_setup.sql. Safe to run again.

BEGIN;

-- Is this user an active Admin?
CREATE OR REPLACE FUNCTION public.lwb_is_admin_user(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p
                 WHERE p.id = p_user AND lower(btrim(p.role)) = 'admin');
$fn$;
REVOKE ALL ON FUNCTION public.lwb_is_admin_user(uuid) FROM PUBLIC, anon, authenticated;

-- Runs after the other siren triggers (names sort after trg_lwb_task_siren_ins / _upd):
-- a task with an Admin never keeps the siren.
CREATE OR REPLACE FUNCTION public.lwb_task_siren_admin_off()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.siren AND public.lwb_is_admin_user(NEW.assigned_to) THEN
    NEW.siren := false;
    NEW.siren_next_at := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_lwb_task_siren_zz_admin_off ON public.lwb_tasks;
CREATE TRIGGER trg_lwb_task_siren_zz_admin_off BEFORE INSERT OR UPDATE ON public.lwb_tasks
  FOR EACH ROW EXECUTE FUNCTION public.lwb_task_siren_admin_off();

-- Website + Android app: an Admin login gets no siren at all (no demo either).
CREATE OR REPLACE FUNCTION public.lwb_task_my_sirens()
RETURNS TABLE(id bigint, title text, details text, due_date date, assigned_by_name text, assigned_by_role text,
  status text, siren_count integer, siren_last_at timestamptz, siren_next_at timestamptz, every_min integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT * FROM (
    SELECT t.id, t.title, t.details, t.due_date, t.assigned_by_name, public.lwb_task_role_label(t.assigned_by_role),
      t.status, t.siren_count, t.siren_last_at, t.siren_next_at,
      coalesce((SELECT c.every_min FROM public.lwb_task_siren_config c WHERE c.id = 1), 20)
    FROM public.lwb_tasks t
    WHERE public.lwb_task_my_role() NOT IN ('', 'admin') AND t.assigned_to = auth.uid() AND t.siren
      AND t.status IN ('OPEN','IN_PROGRESS') AND t.siren_count > t.siren_seen_count
      AND t.siren_last_at > now() - interval '12 hours'
    UNION ALL
    SELECT 0::bigint, 'DEMO: urgent task siren', 'This is how an urgent task rings on the phone. Tap Later or Done to stop it.',
      public.lwb_task_today(), 'Admin', 'Admin', 'OPEN',
      (extract(epoch FROM d.rang_at)::bigint % 1000000)::integer, d.rang_at, NULL::timestamptz,
      coalesce((SELECT c.every_min FROM public.lwb_task_siren_config c WHERE c.id = 1), 20)
    FROM public.lwb_task_siren_demo d
    WHERE d.user_id = auth.uid() AND d.rang_at > now() - interval '10 minutes'
      AND public.lwb_task_my_role() NOT IN ('', 'admin')
  ) x
  ORDER BY x.siren_last_at DESC;
$fn$;

-- The demo siren was Admin-only; Admin must not hear a siren, so it is off.
CREATE OR REPLACE FUNCTION public.lwb_task_siren_test()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  RAISE EXCEPTION 'Siren is off for Admin';
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_task_my_sirens(), public.lwb_task_siren_test() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_task_my_sirens(), public.lwb_task_siren_test() TO authenticated;

-- Clean-up of what is already there.
UPDATE public.lwb_tasks SET siren = false, siren_next_at = NULL
WHERE siren AND public.lwb_is_admin_user(assigned_to);
DELETE FROM public.lwb_task_siren_demo d WHERE public.lwb_is_admin_user(d.user_id);
UPDATE public.erp_notifications SET is_read = true
WHERE is_read = false AND notification_type = 'TASK_SIREN' AND public.lwb_is_admin_user(user_id);

COMMIT;

SELECT 'admin siren tasks left' AS item,
  (SELECT count(*) FROM public.lwb_tasks WHERE siren AND public.lwb_is_admin_user(assigned_to)) = 0 AS ok;

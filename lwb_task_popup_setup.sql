-- LUXURY WRIST BRAND ERP — NO SIREN FOR ANYONE: POPUP + TWO VIBRATIONS (Mohit, 1 Jan 2027)
--
-- Runs by itself when merged to main. Safe to run again. No task, PO or rate is changed.
--
-- Mohit: stop the siren for everyone; show a popup in its place (Done / Approve / Later as before) and vibrate twice.
--   * lwb_task_my_sirens()         : what the installed Android app asks every minute to ring its loud siren. Always empty
--                                    now, so phones with the OLD app go silent at once, without an update.
--   * lwb_task_my_sirens(boolean)  : the same list as before, for the popup (website and the new Android app). Same name, so
--                                    the login OTP / punch gate (lwb_maintenance_gate) lets it through as before.
--   * Times stay: every 20 minutes, 9 AM - 8 PM, till done. Admin still gets none.
--   * Bell / phone alert and task note texts say "reminder", not "siren".

BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION public.lwb_task_my_sirens(p_popup boolean)
RETURNS TABLE(id bigint, title text, details text, due_date date, assigned_by_name text, assigned_by_role text,
  status text, siren_count integer, siren_last_at timestamptz, siren_next_at timestamptz, every_min integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT t.id, t.title, t.details, t.due_date, t.assigned_by_name, public.lwb_task_role_label(t.assigned_by_role),
    t.status, t.siren_count, t.siren_last_at, t.siren_next_at,
    coalesce((SELECT c.every_min FROM public.lwb_task_siren_config c WHERE c.id = 1), 20)
  FROM public.lwb_tasks t
  WHERE p_popup AND public.lwb_task_my_role() NOT IN ('', 'admin') AND t.assigned_to = auth.uid() AND t.siren
    AND t.status IN ('OPEN','IN_PROGRESS') AND t.siren_count > t.siren_seen_count
    AND t.siren_last_at > now() - interval '12 hours'
  ORDER BY t.siren_last_at DESC;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_task_my_sirens()
RETURNS TABLE(id bigint, title text, details text, due_date date, assigned_by_name text, assigned_by_role text,
  status text, siren_count integer, siren_last_at timestamptz, siren_next_at timestamptz, every_min integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT * FROM public.lwb_task_my_sirens(false); $fn$;

REVOKE ALL ON FUNCTION public.lwb_task_my_sirens(), public.lwb_task_my_sirens(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_task_my_sirens(), public.lwb_task_my_sirens(boolean) TO authenticated;

-- Texts only; the rest of both functions stays as it is in the database.
DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.lwb_task_siren_tick(timestamptz)'::regprocedure);
  d := replace(d, '🚨 URGENT task · ring ', 'Urgent task · reminder ');
  d := replace(d, 'The siren rings every ', 'You get a reminder every ');
  EXECUTE d;
  d := pg_get_functiondef('public.lwb_task_siren_set(bigint,boolean)'::regprocedure);
  d := replace(d, 'can change the siren', 'can change the reminder');
  d := replace(d, '🚨 Siren turned on (', 'Reminder popup turned on (');
  d := replace(d, '🔕 Siren turned off', 'Reminder popup turned off');
  EXECUTE d;
END;
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'old siren list is empty' AS item, (SELECT count(*) FROM public.lwb_task_my_sirens()) = 0 AS ok
UNION ALL SELECT 'popup list', to_regprocedure('public.lwb_task_my_sirens(boolean)') IS NOT NULL;

-- LUXURY WRIST BRAND ERP — ERP opens only while the staff is punched in on PagarGuru (Mohit, 18 Dec 2026).
--
-- Mohit: Sales Head, Accounts, Drivers and Godown Managers may use the ERP only between their PagarGuru
-- punch-in and punch-out of today, so nobody can use the system from outside without us knowing.
-- No grace after punch-out. Admin (any time, anywhere) and Salesman (in the market, no punch) are free.
--
-- How:
--   * lwb_punch_state(user): who is checked, PagarGuru code, today's in / out, open or not and why.
--   * The PostgREST pre-request hook (lwb_maintenance_gate) refuses every API call of a checked login
--     that is not punched in now, with HTTP 403 and hint 'lwb_punch'. Only the login page calls stay open.
--     So it is the database that says no, not only the web page (a phone left open also stops).
--   * Admin page punch-login.html: switch ON / OFF (OFF after this file runs; Admin turns it ON after
--     linking everybody), link a login to a PagarGuru employee, "no punch needed" for one login,
--     open the ERP for one person or for everybody for TODAY with a reason (PagarGuru down), close it again.
--   * Edge Function lwb-pagarguru-sync: action "punch" (pg_cron lwb-pg-punch every 3 min, 7:30 AM - 10:30 PM
--     IST, only checked logins, only today, only while the switch is ON) and action "me" (the person's own
--     "Check my punch" button: one PagarGuru call for that person, once per 45 s).
--   * PagarGuru itself saves a punch about 4-5 min after it is made, so the ERP opens about 5-8 min
--     after punch-in and closes about 5-8 min after punch-out.
--
-- Login <-> PagarGuru employee: hand link (this page) first, else the staff row linked to the login
-- (lwb_acc_staff.user_id -> lwb_pg_code_of), else an active PagarGuru employee with the same 10-digit
-- mobile as the login, else the same name. A checked login with no link can not use the ERP.
-- If this check itself fails for any reason, the call is let through (same as the other checks in the
-- hook), so a mistake here can not lock everyone out. Realtime and Storage do not go through the hook.
--
-- NOTE: this file defines lwb_maintenance_gate() again (OTP + maintenance + payment hide + view as + punch).
--       If lwb_login_otp_enforce_setup.sql, lwb_maintenance_mode_setup.sql, lwb_pay_hide_setup.sql or
--       lwb_view_as_setup.sql is run again, run this file again after it.
-- No order, stock, bill, payment, ledger or Tally data is changed. Safe to run again.

BEGIN;

-- ---------- settings, hand links, Admin opens ----------
CREATE TABLE IF NOT EXISTS public.lwb_punch_cfg (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  changed_at timestamptz, changed_by text
);
INSERT INTO public.lwb_punch_cfg (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.lwb_punch_link (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  pg_code text,
  no_punch boolean NOT NULL DEFAULT false,
  changed_at timestamptz DEFAULT now(), changed_by text
);

CREATE TABLE IF NOT EXISTS public.lwb_punch_open (
  id bigserial PRIMARY KEY,
  day date NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,   -- NULL = everybody
  reason text NOT NULL,
  by_id uuid, by_name text, at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz, closed_by text
);
CREATE INDEX IF NOT EXISTS lwb_punch_open_day ON public.lwb_punch_open (day);

-- every change on the Admin page
CREATE TABLE IF NOT EXISTS public.lwb_punch_log (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
  by_name text, action text NOT NULL, detail text
);

ALTER TABLE public.lwb_punch_cfg ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_punch_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_punch_open ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_punch_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_punch_cfg, public.lwb_punch_link, public.lwb_punch_open, public.lwb_punch_log
  FROM PUBLIC, anon, authenticated;

-- ---------- helpers ----------
CREATE OR REPLACE FUNCTION public.lwb_punch_today()
RETURNS date LANGUAGE sql STABLE SET search_path = ''
AS $fn$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $fn$;

-- Roles that must be punched in: everybody except Admin and Salesman.
CREATE OR REPLACE FUNCTION public.lwb_punch_role_checked(p_role text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT lower(btrim(coalesce(p_role,''))) NOT IN ('admin','sales','') $fn$;

-- PagarGuru employee code of a login.
CREATE OR REPLACE FUNCTION public.lwb_punch_code(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(
    (SELECT nullif(btrim(l.pg_code),'') FROM public.lwb_punch_link l WHERE l.user_id = p_user),
    (SELECT public.lwb_pg_code_of(s.id) FROM public.lwb_acc_staff s
      WHERE s.user_id = p_user AND s.active AND public.lwb_pg_code_of(s.id) IS NOT NULL ORDER BY s.id LIMIT 1),
    (SELECT e.employee_code FROM public.user_profiles p JOIN public.lwb_pg_employee e ON e.active = 'Yes'
      WHERE p.id = p_user AND length(regexp_replace(coalesce(p.mobile,''),'\D','','g')) >= 10
        AND right(regexp_replace(coalesce(e.mobile,''),'\D','','g'),10) = right(regexp_replace(p.mobile,'\D','','g'),10)
      ORDER BY e.employee_code LIMIT 1),
    (SELECT e.employee_code FROM public.user_profiles p JOIN public.lwb_pg_employee e ON e.active = 'Yes'
      WHERE p.id = p_user AND btrim(coalesce(p.full_name,'')) <> ''
        AND lower(regexp_replace(coalesce(e.employee_name,''),'\s+','','g')) = lower(regexp_replace(p.full_name,'\s+','','g'))
      ORDER BY e.employee_code LIMIT 1));
$fn$;

-- Where one login stands now. why: off | not_checked | no_punch_needed | admin_open | in | no_link | no_punch | out
CREATE OR REPLACE FUNCTION public.lwb_punch_state(p_user uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_today date := public.lwb_punch_today();
  v_role text; v_on boolean; v_code text; v_in timestamp; v_out timestamp; v_open bigint; v_why text; v_np boolean;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = p_user;
  SELECT c.enabled INTO v_on FROM public.lwb_punch_cfg c WHERE c.id = 1;
  v_code := public.lwb_punch_code(p_user);
  SELECT a.in_time, a.out_time INTO v_in, v_out FROM public.lwb_pg_attendance a
   WHERE v_code IS NOT NULL AND a.empl_code = v_code AND a.att_date = v_today;
  SELECT coalesce(l.no_punch, false) INTO v_np FROM public.lwb_punch_link l WHERE l.user_id = p_user;
  SELECT o.id INTO v_open FROM public.lwb_punch_open o
   WHERE o.day = v_today AND o.closed_at IS NULL AND (o.user_id IS NULL OR o.user_id = p_user)
   ORDER BY (o.user_id IS NULL), o.id DESC LIMIT 1;
  v_why := CASE
    WHEN NOT public.lwb_punch_role_checked(v_role) THEN 'not_checked'
    WHEN coalesce(v_np, false) THEN 'no_punch_needed'
    WHEN NOT coalesce(v_on, false) THEN 'off'
    WHEN v_in IS NOT NULL AND v_out IS NULL THEN 'in'
    WHEN v_open IS NOT NULL THEN 'admin_open'
    WHEN v_code IS NULL THEN 'no_link'
    WHEN v_in IS NULL THEN 'no_punch'
    ELSE 'out' END;
  RETURN jsonb_build_object(
    'ok', v_why IN ('not_checked','no_punch_needed','off','in','admin_open'),
    'why', v_why, 'role', v_role, 'checked', public.lwb_punch_role_checked(v_role), 'on', coalesce(v_on,false),
    'code', v_code, 'in', v_in, 'out', v_out, 'day', v_today,
    'open_reason', (SELECT o.reason FROM public.lwb_punch_open o WHERE o.id = v_open),
    'last_sync', (SELECT max(a.synced_at) FROM public.lwb_pg_attendance a WHERE v_code IS NOT NULL AND a.empl_code = v_code AND a.att_date = v_today));
END;
$fn$;

-- Fast yes / no for the pre-request hook (current login).
CREATE OR REPLACE FUNCTION public.lwb_punch_blocked()
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_uid uuid := auth.uid(); v_role text;
BEGIN
  IF v_uid IS NULL THEN RETURN false; END IF;
  IF NOT coalesce((SELECT c.enabled FROM public.lwb_punch_cfg c WHERE c.id = 1), false) THEN RETURN false; END IF;
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = v_uid;
  IF NOT public.lwb_punch_role_checked(v_role) THEN RETURN false; END IF;
  RETURN NOT coalesce((public.lwb_punch_state(v_uid) ->> 'ok')::boolean, true);
END;
$fn$;

-- The login page / every page asks: may I use the ERP now?
CREATE OR REPLACE FUNCTION public.lwb_punch_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_va text := 'none';
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 'no_login'); END IF;
  BEGIN v_va := public.lwb_view_as_mode(); EXCEPTION WHEN OTHERS THEN v_va := 'none'; END;
  IF v_va <> 'none' THEN RETURN jsonb_build_object('ok', true, 'why', 'view_as'); END IF;
  RETURN public.lwb_punch_state(auth.uid());
END;
$fn$;

-- ---------- Admin page ----------
CREATE OR REPLACE FUNCTION public.lwb_punch_admin()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_today date := public.lwb_punch_today();
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  RETURN jsonb_build_object(
    'today', v_today,
    'cfg', (SELECT to_jsonb(c) FROM public.lwb_punch_cfg c WHERE c.id = 1),
    'last_punch_sync', (SELECT max(l.ran_at) FROM public.lwb_pg_sync_log l WHERE l.ok AND l.action IN ('punch','attendance')),
    'last_error', (SELECT l.message FROM public.lwb_pg_sync_log l WHERE NOT l.ok AND l.ran_at > now() - interval '1 hour' ORDER BY l.id DESC LIMIT 1),
    'users', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'role', lower(btrim(p.role)), 'mobile', p.mobile,
        'hand_code', (SELECT nullif(btrim(l.pg_code),'') FROM public.lwb_punch_link l WHERE l.user_id = p.id),
        'pg_name', (SELECT e.employee_name FROM public.lwb_pg_employee e WHERE e.employee_code = st->>'code'),
        'state', st) ORDER BY (st->>'ok')::boolean, lower(btrim(p.role)), p.full_name)
      FROM public.user_profiles p CROSS JOIN LATERAL (SELECT public.lwb_punch_state(p.id) st) x
      WHERE p.active IS TRUE AND public.lwb_punch_role_checked(p.role)), '[]'::jsonb),
    'opens', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', o.id, 'user_id', o.user_id,
        'name', (SELECT p.full_name FROM public.user_profiles p WHERE p.id = o.user_id),
        'reason', o.reason, 'by', o.by_name, 'at', o.at, 'closed_at', o.closed_at, 'closed_by', o.closed_by) ORDER BY o.id DESC)
      FROM public.lwb_punch_open o WHERE o.day = v_today), '[]'::jsonb),
    'employees', coalesce((
      SELECT jsonb_agg(jsonb_build_object('code', e.employee_code, 'name', e.employee_name) ORDER BY e.employee_name)
      FROM public.lwb_pg_employee e WHERE e.active = 'Yes'), '[]'::jsonb),
    'log', coalesce((
      SELECT jsonb_agg(jsonb_build_object('at', g.at, 'by', g.by_name, 'action', g.action, 'detail', g.detail) ORDER BY g.id DESC)
      FROM (SELECT * FROM public.lwb_punch_log ORDER BY id DESC LIMIT 15) g), '[]'::jsonb));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_punch_me_name()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT coalesce((SELECT nullif(btrim(p.full_name),'') FROM public.user_profiles p WHERE p.id = auth.uid()), 'Admin') $fn$;

CREATE OR REPLACE FUNCTION public.lwb_punch_set(p_on boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  UPDATE public.lwb_punch_cfg SET enabled = coalesce(p_on, false), changed_at = now(), changed_by = public.lwb_punch_me_name() WHERE id = 1;
  INSERT INTO public.lwb_punch_log (by_name, action) VALUES (public.lwb_punch_me_name(), CASE WHEN p_on THEN 'Switch ON' ELSE 'Switch OFF' END);
  RETURN coalesce(p_on, false);
END;
$fn$;

-- Open the ERP for TODAY: one login (p_user) or everybody (NULL). Reason needed.
CREATE OR REPLACE FUNCTION public.lwb_punch_open_today(p_user uuid, p_reason text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id bigint; v_r text := btrim(coalesce(p_reason,''));
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  IF length(v_r) < 3 THEN RAISE EXCEPTION 'Write the reason'; END IF;
  IF p_user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_user) THEN RAISE EXCEPTION 'Login not found'; END IF;
  INSERT INTO public.lwb_punch_open (day, user_id, reason, by_id, by_name)
  VALUES (public.lwb_punch_today(), p_user, left(v_r, 200), auth.uid(), public.lwb_punch_me_name()) RETURNING id INTO v_id;
  INSERT INTO public.lwb_punch_log (by_name, action, detail) VALUES (public.lwb_punch_me_name(),
    'Open today: ' || coalesce((SELECT p.full_name FROM public.user_profiles p WHERE p.id = p_user), 'everybody'), left(v_r, 200));
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_punch_close_open(p_id bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  UPDATE public.lwb_punch_open SET closed_at = now(), closed_by = public.lwb_punch_me_name() WHERE id = p_id AND closed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Already closed'; END IF;
  INSERT INTO public.lwb_punch_log (by_name, action, detail) VALUES (public.lwb_punch_me_name(), 'Closed open #' || p_id, NULL);
  RETURN true;
END;
$fn$;

-- Hand link a login to a PagarGuru employee (blank = automatic again) and / or "no punch needed".
CREATE OR REPLACE FUNCTION public.lwb_punch_link_set(p_user uuid, p_code text, p_no_punch boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_code text := nullif(btrim(coalesce(p_code,'')),'');
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_user) THEN RAISE EXCEPTION 'Login not found'; END IF;
  IF v_code IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_pg_employee e WHERE e.employee_code = v_code) THEN
    RAISE EXCEPTION 'PagarGuru employee not found';
  END IF;
  INSERT INTO public.lwb_punch_link (user_id, pg_code, no_punch, changed_at, changed_by)
  VALUES (p_user, v_code, coalesce(p_no_punch, false), now(), public.lwb_punch_me_name())
  ON CONFLICT (user_id) DO UPDATE SET pg_code = EXCLUDED.pg_code, no_punch = EXCLUDED.no_punch,
    changed_at = EXCLUDED.changed_at, changed_by = EXCLUDED.changed_by;
  INSERT INTO public.lwb_punch_log (by_name, action, detail) VALUES (public.lwb_punch_me_name(),
    'Link: ' || coalesce((SELECT p.full_name FROM public.user_profiles p WHERE p.id = p_user), '?'),
    CASE WHEN coalesce(p_no_punch,false) THEN 'no punch needed' ELSE coalesce(v_code, 'automatic') END);
  RETURN true;
END;
$fn$;

-- ---------- for the Edge Function (service role only) ----------
-- PagarGuru codes to check every 3 min: checked logins, only while the switch is ON.
CREATE OR REPLACE FUNCTION public.lwb_punch_codes()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(array_agg(DISTINCT c.code), '{}')
  FROM public.user_profiles p
  CROSS JOIN LATERAL (SELECT public.lwb_punch_code(p.id) AS code) c
  WHERE (SELECT x.enabled FROM public.lwb_punch_cfg x WHERE x.id = 1)
    AND p.active IS TRUE AND public.lwb_punch_role_checked(p.role) AND c.code IS NOT NULL
    AND NOT coalesce((SELECT l.no_punch FROM public.lwb_punch_link l WHERE l.user_id = p.id), false);
$fn$;

REVOKE ALL ON FUNCTION public.lwb_punch_today(), public.lwb_punch_role_checked(text), public.lwb_punch_code(uuid),
  public.lwb_punch_state(uuid), public.lwb_punch_blocked(), public.lwb_punch_status(), public.lwb_punch_admin(),
  public.lwb_punch_me_name(), public.lwb_punch_set(boolean), public.lwb_punch_open_today(uuid,text),
  public.lwb_punch_close_open(bigint), public.lwb_punch_link_set(uuid,text,boolean), public.lwb_punch_codes()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_punch_status(), public.lwb_punch_admin(), public.lwb_punch_set(boolean),
  public.lwb_punch_open_today(uuid,text), public.lwb_punch_close_open(bigint), public.lwb_punch_link_set(uuid,text,boolean)
  TO authenticated;
-- the hook runs as the API caller and needs these two
GRANT EXECUTE ON FUNCTION public.lwb_punch_blocked(), public.lwb_punch_today() TO authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_punch_state(uuid), public.lwb_punch_code(uuid), public.lwb_punch_codes() TO service_role;

-- ---------- the pre-request hook: same as lwb_login_otp_enforce_setup.sql + the punch check ----------
CREATE OR REPLACE FUNCTION public.lwb_maintenance_gate()
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_block boolean := false;
  v_pay boolean := false;
  v_otp boolean := false;
  v_punch boolean := false;
  v_path text;
  v_rpc text;
  v_va text := 'none';
BEGIN
  IF current_user <> 'authenticated' THEN RETURN; END IF;
  v_path := coalesce(current_setting('request.path', true), '');
  -- View as user (7 Dec 2026). Read only; only the Exit call may write (its own row).
  BEGIN
    v_va := public.lwb_view_as_mode();
  EXCEPTION WHEN OTHERS THEN
    v_va := 'none';
  END;
  IF v_va = 'ended' AND v_path NOT LIKE '%/rpc/lwb_view_as_end' THEN
    RAISE SQLSTATE 'PT403' USING MESSAGE = 'View as user has ended.', HINT = 'lwb_view_as_end';
  END IF;
  IF v_va = 'on' AND v_path NOT LIKE '%/rpc/lwb_view_as_end' THEN
    PERFORM set_config('transaction_read_only', 'on', true);
  END IF;
  -- Login OTP (16 Dec 2026): a login that has not passed the OTP gets only the calls listed above.
  BEGIN
    IF v_va = 'none' AND NOT public.lwb_login_otp_ok() THEN
      v_rpc := CASE WHEN v_path LIKE '%/rpc/%' THEN substring(v_path FROM '/rpc/([A-Za-z0-9_]+)/?$') END;
      v_otp := NOT (
        coalesce(v_rpc, '') IN ('lwb_login_otp_ok', 'lwb_login_otp_today', 'lwb_login_otp_remember',
                                'lwb_mpin_status', 'lwb_mpin_remove', 'lwb_reset_own_password',
                                'lwb_maintenance_status', 'lwb_view_as_end',
                                'lwb_track_me', 'lwb_driver_track_ping', 'lwb_gps_agree',
                                'lwb_task_my_sirens', 'lwb_task_siren_seen', 'lwb_task_update')
        OR ((v_path LIKE '%/user_profiles' OR v_path LIKE '%/lwb_user_page_access')
            AND current_setting('request.method', true) IN ('GET', 'HEAD'))
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_otp := false;
  END;
  IF v_otp THEN
    RAISE SQLSTATE 'PT403' USING
      MESSAGE = 'Please log in again with the OTP.',
      HINT = 'lwb_otp';
  END IF;
  -- Punch login (18 Dec 2026): Sales Head / Accounts / Driver / Godown Manager only while punched in
  -- on PagarGuru (or opened by Admin for today). Outside that only the login page calls work.
  BEGIN
    IF v_va = 'none' AND public.lwb_punch_blocked() THEN
      v_rpc := CASE WHEN v_path LIKE '%/rpc/%' THEN substring(v_path FROM '/rpc/([A-Za-z0-9_]+)/?$') END;
      v_punch := NOT (
        coalesce(v_rpc, '') IN ('lwb_punch_status', 'lwb_login_otp_ok', 'lwb_login_otp_today', 'lwb_login_otp_remember',
                                'lwb_mpin_status', 'lwb_mpin_remove', 'lwb_reset_own_password',
                                'lwb_maintenance_status', 'lwb_view_as_end',
                                'lwb_task_my_sirens', 'lwb_task_siren_seen')
        OR ((v_path LIKE '%/user_profiles' OR v_path LIKE '%/lwb_user_page_access')
            AND current_setting('request.method', true) IN ('GET', 'HEAD'))
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_punch := false;
  END;
  IF v_punch THEN
    RAISE SQLSTATE 'PT403' USING
      MESSAGE = 'Punch in on PagarGuru first. The ERP opens only while you are punched in.',
      HINT = 'lwb_punch';
  END IF;
  BEGIN
    v_block := public.lwb_maintenance_on()
      AND v_path NOT LIKE '%/rpc/lwb_maintenance_status'
      AND NOT (v_path LIKE '%/user_profiles' AND current_setting('request.method', true) IN ('GET', 'HEAD')
               AND coalesce((SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid = 'public.user_profiles'::regclass), false))
      AND NOT public.lwb_is_admin();
  EXCEPTION WHEN OTHERS THEN
    v_block := false;
  END;
  IF v_block THEN
    RAISE SQLSTATE 'PT423' USING
      MESSAGE = 'System under maintenance. Please try again later.',
      HINT = 'lwb_maintenance';
  END IF;
  BEGIN
    v_pay := public.lwb_pay_hide_blocks(v_path);
  EXCEPTION WHEN OTHERS THEN
    v_pay := false;
  END;
  IF v_pay THEN
    RAISE SQLSTATE 'PT404' USING
      MESSAGE = 'Not found',
      HINT = 'lwb_ph';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.lwb_maintenance_gate() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_maintenance_gate() TO anon, authenticated, service_role;

COMMIT;

-- ---------- pg_cron: punch check every 3 min, 7:30 AM - 10:30 PM IST (02:00-16:59 UTC) ----------
-- Made from the existing lwb-pg-attendance job (same URL and key), only the body changes.
-- The Edge Function does nothing while the switch is OFF.
DO $cron$
DECLARE v_cmd text; v_new text;
BEGIN
  SELECT j.command INTO v_cmd FROM cron.job j WHERE j.jobname = 'lwb-pg-attendance';
  IF v_cmd IS NULL THEN RAISE NOTICE 'lwb-pg-attendance job not found, punch job not made'; RETURN; END IF;
  v_new := regexp_replace(v_cmd, 'body\s*:=\s*jsonb_build_object\(.*\)\s*,\s*timeout_milliseconds',
                          'body:=jsonb_build_object(''action'',''punch''), timeout_milliseconds');
  IF v_new = v_cmd THEN RAISE NOTICE 'lwb-pg-attendance command not as expected, punch job not made'; RETURN; END IF;
  PERFORM cron.schedule('lwb-pg-punch', '*/3 2-16 * * *', v_new);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'punch cron job not made: %', SQLERRM;
END;
$cron$;

NOTIFY pgrst, 'reload schema';

SELECT 'punch state' AS item, (to_regprocedure('public.lwb_punch_state(uuid)') IS NOT NULL)::text AS ok
UNION ALL SELECT 'hook has punch check', (pg_get_functiondef('public.lwb_maintenance_gate'::regproc) LIKE '%lwb_punch_blocked%')::text
UNION ALL SELECT 'switch', (SELECT CASE WHEN enabled THEN 'ON' ELSE 'OFF' END FROM public.lwb_punch_cfg WHERE id = 1);
-- The cron job is checked in the DO block above (NOTICE if it could not be made); test databases have no pg_cron.

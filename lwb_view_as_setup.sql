-- LUXURY WRIST BRAND ERP — "View as user" for Admin (Mohit, 7 Dec 2026).
--
-- Admin picks any non-Admin login (e.g. Nadim) and opens the website / app exactly as that person:
-- same menu, pages, brand, role rules and data (the database row rules run for that login).
--   * The Edge Function lwb-view-as (Admin JWT checked) opens a real login session for the person
--     (same one-time link as lwb-mpin-login) and records it here with lwb_view_as_open().
--   * Every API call of such a session is READ ONLY: the PostgREST pre-request hook
--     (lwb_maintenance_gate) sets transaction_read_only for it, so no insert / update / delete can run,
--     inside RPCs too. After Exit or 2 hours the session is refused (hint lwb_view_as_end).
--   * Payment hide and Maintenance stay as they are for that person.
-- NOTE: lwb_maintenance_mode_setup.sql and lwb_pay_hide_setup.sql also define lwb_maintenance_gate().
--       If either is run again, run this file again after it.
BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_view_as_sessions (
  session_id   uuid PRIMARY KEY,
  admin_id     uuid NOT NULL,
  admin_name   text,
  target_id    uuid NOT NULL,
  target_name  text,
  target_role  text,
  started_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL DEFAULT now() + interval '2 hours',
  ended_at     timestamptz
);
CREATE INDEX IF NOT EXISTS lwb_view_as_sessions_started ON public.lwb_view_as_sessions(started_at DESC);
ALTER TABLE public.lwb_view_as_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_view_as_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.lwb_view_as_sessions TO service_role;

-- Session id of the calling login (JWT claim session_id), '' when none.
CREATE OR REPLACE FUNCTION public.lwb_view_as_sid()
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $fn$
  SELECT coalesce(nullif(current_setting('request.jwt.claim.session_id', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id'), '');
$fn$;
REVOKE ALL ON FUNCTION public.lwb_view_as_sid() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_view_as_sid() TO anon, authenticated, service_role;

-- 'none' = normal login, 'on' = Admin viewing as this person, 'ended' = Exit pressed / 2 hours over.
CREATE OR REPLACE FUNCTION public.lwb_view_as_mode()
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_sid text := public.lwb_view_as_sid(); r record;
BEGIN
  IF v_sid !~ '^[0-9a-fA-F-]{36}$' THEN RETURN 'none'; END IF;
  SELECT s.ended_at, s.expires_at INTO r FROM public.lwb_view_as_sessions s WHERE s.session_id = v_sid::uuid;
  IF NOT FOUND THEN RETURN 'none'; END IF;
  IF r.ended_at IS NOT NULL OR r.expires_at < now() THEN RETURN 'ended'; END IF;
  RETURN 'on';
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_view_as_mode() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_view_as_mode() TO anon, authenticated, service_role;

-- Banner text for the page: who is viewing whom, till when.
CREATE OR REPLACE FUNCTION public.lwb_view_as_me()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_sid text := public.lwb_view_as_sid(); r record;
BEGIN
  IF v_sid !~ '^[0-9a-fA-F-]{36}$' THEN RETURN jsonb_build_object('on', false); END IF;
  SELECT * INTO r FROM public.lwb_view_as_sessions s WHERE s.session_id = v_sid::uuid;
  IF NOT FOUND THEN RETURN jsonb_build_object('on', false); END IF;
  RETURN jsonb_build_object('on', r.ended_at IS NULL AND r.expires_at >= now(),
    'admin_name', r.admin_name, 'target_id', r.target_id, 'target_name', r.target_name,
    'target_role', r.target_role, 'started_at', r.started_at, 'expires_at', r.expires_at);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_view_as_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_view_as_me() TO authenticated;

-- Called only by the Edge Function lwb-view-as (service role) right after it opened the session.
-- Checks again that the caller is an active Admin and the person is an active non-Admin login,
-- marks the session OTP-verified (lwb_login_otp_ok) and puts back the person's "Last sign-in".
CREATE OR REPLACE FUNCTION public.lwb_view_as_open(p_session uuid, p_admin uuid, p_target uuid, p_last_sign_in timestamptz)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE a record; t record;
BEGIN
  SELECT p.full_name, lower(btrim(p.role)) AS role, p.active INTO a FROM public.user_profiles p WHERE p.id = p_admin;
  IF NOT FOUND OR a.active IS NOT TRUE OR a.role <> 'admin' THEN RAISE EXCEPTION 'Admin permission required'; END IF;
  SELECT p.full_name, lower(btrim(p.role)) AS role, p.active INTO t FROM public.user_profiles p WHERE p.id = p_target;
  IF NOT FOUND OR t.active IS NOT TRUE THEN RAISE EXCEPTION 'This login is not active'; END IF;
  IF t.role = 'admin' OR coalesce(t.role, '') = '' THEN RAISE EXCEPTION 'Pick a non-Admin login'; END IF;
  INSERT INTO public.lwb_view_as_sessions(session_id, admin_id, admin_name, target_id, target_name, target_role)
  VALUES (p_session, p_admin, a.full_name, p_target, t.full_name, t.role)
  ON CONFLICT (session_id) DO NOTHING;
  IF to_regclass('public.lwb_login_otp_sessions') IS NOT NULL THEN
    EXECUTE 'INSERT INTO public.lwb_login_otp_sessions(session_id, user_id, verified_at) VALUES ($1, $2, now())
             ON CONFLICT (session_id) DO NOTHING' USING p_session, p_target;
  END IF;
  -- Manage Users shows "Last sign-in": viewing is not the person's own sign-in.
  BEGIN
    UPDATE auth.users SET last_sign_in_at = p_last_sign_in WHERE id = p_target;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('ok', true, 'target_name', t.full_name, 'target_role', t.role, 'admin_name', a.full_name);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_view_as_open(uuid, uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_view_as_open(uuid, uuid, uuid, timestamptz) TO service_role;

-- Exit: the view session ends itself (the gate lets only this call write).
CREATE OR REPLACE FUNCTION public.lwb_view_as_end()
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_sid text := public.lwb_view_as_sid();
BEGIN
  IF v_sid !~ '^[0-9a-fA-F-]{36}$' THEN RETURN false; END IF;
  UPDATE public.lwb_view_as_sessions SET ended_at = now() WHERE session_id = v_sid::uuid AND ended_at IS NULL;
  RETURN FOUND;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_view_as_end() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_view_as_end() TO authenticated;

-- Admin: last 30 "View as" uses (who, whom, when).
CREATE OR REPLACE FUNCTION public.lwb_view_as_log()
RETURNS TABLE (admin_name text, target_name text, target_role text, started_at timestamptz, ended_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Admin permission required'; END IF;
  RETURN QUERY SELECT s.admin_name, s.target_name, s.target_role, s.started_at,
                      coalesce(s.ended_at, CASE WHEN s.expires_at < now() THEN s.expires_at END)
               FROM public.lwb_view_as_sessions s ORDER BY s.started_at DESC LIMIT 30;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_view_as_log() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_view_as_log() TO authenticated;

-- The PostgREST pre-request hook: Maintenance + Payment hide exactly as in lwb_pay_hide_setup.sql,
-- plus View as user (first): read only, refused after Exit / 2 hours.
CREATE OR REPLACE FUNCTION public.lwb_maintenance_gate()
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $fn$
DECLARE
  v_block boolean := false;
  v_pay boolean := false;
  v_path text;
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
$fn$;
REVOKE ALL ON FUNCTION public.lwb_maintenance_gate() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_maintenance_gate() TO anon, authenticated, service_role;

DO $$
DECLARE v_old text;
BEGIN
  SELECT split_part(cfg, '=', 2) INTO v_old
  FROM pg_db_role_setting s, unnest(s.setconfig) cfg
  WHERE s.setrole = 'authenticator'::regrole AND s.setdatabase = 0 AND cfg LIKE 'pgrst.db_pre_request=%';
  IF v_old IS NOT NULL AND v_old NOT IN ('public.lwb_maintenance_gate', 'lwb_maintenance_gate') THEN
    RAISE EXCEPTION 'Another PostgREST pre-request hook (%) is already set; not replacing it', v_old;
  END IF;
END $$;
ALTER ROLE authenticator SET pgrst.db_pre_request TO 'public.lwb_maintenance_gate';

COMMIT;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';

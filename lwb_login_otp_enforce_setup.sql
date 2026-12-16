-- LUXURY WRIST BRAND ERP — Login OTP checked by the database too (bug check, 16 Dec 2026).
--
-- Before: the login OTP (WhatsApp / Authenticator) was only checked by the web pages (erp-shell.js
--   otpGuard). Someone who knew a staff password could sign in straight to Supabase and read or change
--   data through the API without ever entering the OTP.
-- After: the PostgREST pre-request hook (lwb_maintenance_gate) refuses every API call of a login
--   session that has not passed the OTP (lwb_login_otp_ok() = false), with HTTP 403 and hint 'lwb_otp'.
--
-- Still open without the OTP (needed before the OTP is done, or by the Android app's own login):
--   * login page:  user_profiles / lwb_user_page_access (read only), lwb_login_otp_ok, lwb_login_otp_today,
--                  lwb_login_otp_remember, lwb_mpin_status, lwb_mpin_remove, lwb_reset_own_password,
--                  lwb_maintenance_status, lwb_view_as_end
--   * Android app (password login, no OTP; 16 Dec 2026 every live session without OTP is the Android app):
--                  lwb_track_me, lwb_driver_track_ping, lwb_gps_agree, lwb_task_my_sirens,
--                  lwb_task_siren_seen, lwb_task_update
--   * View as user sessions (opened by Admin, who passed the OTP; they are read only anyway).
-- If this check itself fails for any reason, the call is let through (same as the other checks here),
-- so a mistake here can not lock everyone out.
-- Not covered: Realtime and Storage do not go through this hook; their own row rules still apply.
--
-- NOTE: lwb_maintenance_mode_setup.sql, lwb_pay_hide_setup.sql and lwb_view_as_setup.sql also define
--       lwb_maintenance_gate(). If any of them is run again, run this file again after it.
-- No order, stock, bill, payment, ledger or Tally data is changed.

BEGIN;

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

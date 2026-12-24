-- Location for every staff login in the Android app (Mohit, 24 Dec 2026): Salesman, Sales Head, Godown Manager,
-- Accounts, Cashier and Transport go to the market too, so location is a must for every role, not only drivers.
-- Admin is never tracked.
--   * Drivers: as before (lwb_driver_location_on.sql), in the app and in the phone browser.
--   * Other staff: only in the new Android app. It sends the header "x-lwb-app: <build>", and it does so only
--     after it can show the notice that names all staff. Older apps, whose notice speaks of drivers only, and the
--     website (computer or phone browser) send no header, so nothing is asked or saved there.
--   * lwb_tracking_settings.staff_from: first day the other staff count in the Location record.
-- Same work hours as drivers (Live Tracking > Settings). No data is removed. Safe to run again.
BEGIN;

ALTER TABLE public.lwb_tracking_settings ADD COLUMN IF NOT EXISTS staff_from date;
UPDATE public.lwb_tracking_settings SET
  staff_from = coalesce(staff_from, (now() AT TIME ZONE 'Asia/Kolkata')::date + 1),
  tracked_roles = ARRAY['accounts','cashier','driver','manager','sales','transport','warehouse']
WHERE id = 1;

-- Is this login's location wanted on this call? (internal)
CREATE OR REPLACE FUNCTION public.lwb_track_wanted()
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_role text; v_app text;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS NULL OR v_role = 'admin' THEN RETURN false; END IF;
  IF v_role = 'driver' THEN RETURN true; END IF;
  BEGIN
    v_app := nullif(current_setting('request.headers', true), '')::json ->> 'x-lwb-app';
  EXCEPTION WHEN OTHERS THEN v_app := NULL;
  END;
  RETURN coalesce(v_app, '') ~ '^[0-9]{1,9}$';
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_track_me()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_role text; s public.lwb_tracking_settings%ROWTYPE; v_now time := (now() AT TIME ZONE 'Asia/Kolkata')::time; v_on boolean := public.lwb_track_wanted();
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  SELECT * INTO s FROM public.lwb_tracking_settings WHERE id = 1;
  RETURN jsonb_build_object(
    'tracked', v_on,
    'in_hours', v_on AND v_now BETWEEN s.work_start AND s.work_end,
    'work_start', to_char(s.work_start,'HH24:MI'), 'work_end', to_char(s.work_end,'HH24:MI'),
    'role', v_role);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_driver_track_ping(
 p_lat double precision, p_lng double precision, p_accuracy real DEFAULT NULL,
 p_speed_kmph real DEFAULT NULL, p_heading real DEFAULT NULL, p_status text DEFAULT 'ON')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
 IF NOT public.lwb_track_wanted() THEN RETURN jsonb_build_object('tracked',false); END IF;
 RETURN public.lwb_track_ping(p_lat,p_lng,p_accuracy,p_speed_kmph,p_heading,p_status);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_track_wanted() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_track_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_track_me() TO authenticated;
REVOKE ALL ON FUNCTION public.lwb_driver_track_ping(double precision,double precision,real,real,real,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_driver_track_ping(double precision,double precision,real,real,real,text) TO authenticated;

COMMIT;

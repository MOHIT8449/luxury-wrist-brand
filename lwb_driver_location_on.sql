-- Driver location ON again (Mohit, 16 Dec 2026): "give the driver the Allow option in the app so we can track".
-- On 23 Nov all staff location was switched off (lwb_location_tracking_off.sql), so the app and the website
-- never asked a driver for location. Now only DRIVER logins are tracked again; every other staff role and
-- Admin stay off.
--   * lwb_track_me: tracked = true only for an active driver login (work hours from Live Tracking settings).
--     The Android app then shows "Allow location" / "Allow all the time" / "Turn on location" and starts its
--     location service; the website shows its location gate.
--   * lwb_driver_track_ping (Android app GPS): saves for a driver login only.
-- The Admin "Location off" alert stays paused. No data is removed. Safe to run again.
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_track_me()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_role text; s public.lwb_tracking_settings%ROWTYPE; v_now time := (now() AT TIME ZONE 'Asia/Kolkata')::time;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  SELECT * INTO s FROM public.lwb_tracking_settings WHERE id = 1;
  RETURN jsonb_build_object(
    'tracked', v_role = 'driver',
    'in_hours', v_role = 'driver' AND v_now BETWEEN s.work_start AND s.work_end,
    'work_start', to_char(s.work_start,'HH24:MI'), 'work_end', to_char(s.work_end,'HH24:MI'),
    'role', v_role);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_driver_track_ping(
 p_lat double precision, p_lng double precision, p_accuracy real DEFAULT NULL,
 p_speed_kmph real DEFAULT NULL, p_heading real DEFAULT NULL, p_status text DEFAULT 'ON')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.user_profiles WHERE id=auth.uid() AND active=true AND lower(btrim(role))='driver')
 THEN RETURN jsonb_build_object('tracked',false); END IF;
 RETURN public.lwb_track_ping(p_lat,p_lng,p_accuracy,p_speed_kmph,p_heading,p_status);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_track_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_track_me() TO authenticated;
REVOKE ALL ON FUNCTION public.lwb_driver_track_ping(double precision,double precision,real,real,real,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_driver_track_ping(double precision,double precision,real,real,real,text) TO authenticated;

COMMIT;

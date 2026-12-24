-- Location record: who had the phone location on, day by day (Mohit, 23 Dec 2026).
-- Live Tracking > Location record (Admin only).
--   * lwb_location_status_log: every time a phone reports location OFF / blocked / ON again.
--   * lwb_location_day_history: one row per staff login per day (drivers; other staff from staff_from), kept for good (GPS points are deleted after 30 days).
--       ON       = location came all through the work hours
--       PART     = came, but with one or more breaks of over 15 minutes
--       NONE     = nothing came the whole day
--       NO_LOGIN = the driver had orders but has no driver login, so no phone location is possible
--   * A break only says that no location came. "off" is true when the phone itself said off / blocked;
--     otherwise the app was closed, or there was no network, or the phone was off.
-- Drivers are in the record from 16 Dec 2026. Every other staff login except Admin from lwb_tracking_settings.staff_from
-- (lwb_staff_location_on_setup.sql, 24 Dec 2026): nobody is blamed for days before location was asked.
-- Nothing in orders, stock or accounts is changed. Safe to run again: saved days are never overwritten.
BEGIN;

ALTER TABLE public.lwb_tracking_settings ADD COLUMN IF NOT EXISTS staff_from date;

CREATE TABLE IF NOT EXISTS public.lwb_location_status_log(
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL,
  status text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_location_status_log_user_at ON public.lwb_location_status_log(user_id, at);

CREATE TABLE IF NOT EXISTS public.lwb_location_day_history(
  day date NOT NULL,
  person_key text NOT NULL,          -- login id, or "m:" + mobile / name when there is no login
  user_id uuid,
  name text NOT NULL,
  mobile text,
  vehicles text,
  orders int NOT NULL DEFAULT 0,
  state text NOT NULL CHECK (state IN ('ON','PART','NONE','NO_LOGIN')),
  first_at timestamptz,
  last_at timestamptz,
  on_min int NOT NULL DEFAULT 0,
  off_min int NOT NULL DEFAULT 0,
  breaks jsonb NOT NULL DEFAULT '[]'::jsonb,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, person_key)
);
ALTER TABLE public.lwb_location_status_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_location_day_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_location_status_log, public.lwb_location_day_history FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_location_status_note()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.lwb_location_status_log(user_id, status) VALUES (NEW.user_id, NEW.status);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL; -- the record must never stop a location from being saved
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_location_status_note ON public.lwb_staff_location;
CREATE TRIGGER lwb_location_status_note AFTER INSERT OR UPDATE ON public.lwb_staff_location
  FOR EACH ROW EXECUTE FUNCTION public.lwb_location_status_note();

-- One day worked out from the GPS points (internal). Today counts up to now.
CREATE OR REPLACE FUNCTION public.lwb_location_day_calc(p_day date)
RETURNS TABLE(person_key text, user_id uuid, name text, mobile text, vehicles text, orders int, state text,
  first_at timestamptz, last_at timestamptz, on_min int, off_min int, breaks jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  WITH w AS (
    SELECT (p_day + s.work_start) AT TIME ZONE 'Asia/Kolkata' AS a,
           least((p_day + s.work_end) AT TIME ZONE 'Asia/Kolkata', now()) AS b
    FROM public.lwb_tracking_settings s WHERE s.id = 1
  ), po AS (   -- orders loaded or delivered on this day
    SELECT DISTINCT o.id, a.vehicle_no, a.driver_name, a.driver_mobile,
           right(regexp_replace(coalesce(a.driver_mobile,''), '[^0-9]', '', 'g'), 10) AS m10
    FROM public.dispatch_assignments a
    JOIN public.orders o ON o.id = a.order_id
    LEFT JOIN public.lwb_delivery_reports d ON d.order_id = o.id
    WHERE lower(o.status) NOT IN ('cancelled','rejected')
      AND ((a.loading_completed_at AT TIME ZONE 'Asia/Kolkata')::date = p_day
        OR (d.reported_at AT TIME ZONE 'Asia/Kolkata')::date = p_day)
  ), drv AS (
    SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'User') AS name, p.mobile
    FROM public.user_profiles p
    WHERE p.active = true AND lower(btrim(p.role)) <> 'admin'
      AND (lower(btrim(p.role)) = 'driver' OR p_day >= (SELECT s.staff_from FROM public.lwb_tracking_settings s WHERE s.id = 1))
      AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::date <= p_day
  ), pt AS (
    SELECT h.user_id, h.at FROM public.lwb_location_history h, w
    WHERE h.at BETWEEN w.a AND w.b AND h.user_id IN (SELECT d.id FROM drv d)
  ), edge AS ( -- start of work, every point, end of work (or now)
    SELECT pt.user_id, pt.at FROM pt
    UNION ALL SELECT d.id, w.a FROM drv d, w
    UNION ALL SELECT d.id, w.b FROM drv d, w
  ), gap AS (
    SELECT e.user_id, e.at AS f, lead(e.at) OVER (PARTITION BY e.user_id ORDER BY e.at) AS t FROM edge e
  ), brk AS (
    SELECT g.user_id, sum(extract(epoch FROM g.t - g.f))::numeric / 60 AS mins,
      jsonb_agg(jsonb_build_object('from', g.f, 'to', g.t, 'min', round(extract(epoch FROM g.t - g.f) / 60)::int,
        'off', EXISTS (SELECT 1 FROM public.lwb_location_status_log l
                       WHERE l.user_id = g.user_id AND l.status IN ('OFF','DENIED') AND l.at BETWEEN g.f AND g.t)
            OR EXISTS (SELECT 1 FROM public.lwb_staff_location l
                       WHERE l.user_id = g.user_id AND l.status IN ('OFF','DENIED') AND l.updated_at BETWEEN g.f AND g.t)) ORDER BY g.f) AS list
    FROM gap g WHERE g.t - g.f > interval '15 minutes' GROUP BY g.user_id
  ), agg AS (
    SELECT pt.user_id, min(pt.at) AS f, max(pt.at) AS l FROM pt GROUP BY pt.user_id
  )
  SELECT d.id::text, d.id, d.name, d.mobile, x.v, coalesce(x.n, 0)::int,
    CASE WHEN g.f IS NULL THEN 'NONE' WHEN b.user_id IS NULL THEN 'ON' ELSE 'PART' END,
    g.f, g.l,
    CASE WHEN g.f IS NULL THEN 0 ELSE greatest(0, round(extract(epoch FROM w.b - w.a) / 60 - coalesce(b.mins, 0)))::int END,
    CASE WHEN g.f IS NULL THEN round(extract(epoch FROM w.b - w.a) / 60)::int ELSE round(coalesce(b.mins, 0))::int END,
    coalesce(b.list, '[]'::jsonb)
  FROM drv d CROSS JOIN w
  LEFT JOIN agg g ON g.user_id = d.id
  LEFT JOIN brk b ON b.user_id = d.id
  LEFT JOIN LATERAL (SELECT string_agg(DISTINCT po.vehicle_no, ', ') AS v, count(DISTINCT po.id) AS n
                     FROM po WHERE public.lwb_driver_phone_matches(d.mobile, po.driver_mobile)) x ON true
  WHERE w.b > w.a
  UNION ALL
  SELECT 'm:' || coalesce(nullif(po.m10, ''), upper(btrim(po.driver_name))), NULL::uuid,
    coalesce(max(nullif(btrim(po.driver_name), '')), 'Driver'), max(po.driver_mobile),
    string_agg(DISTINCT po.vehicle_no, ', '), count(DISTINCT po.id)::int, 'NO_LOGIN', NULL, NULL, 0, 0, '[]'::jsonb
  FROM po
  WHERE coalesce(nullif(po.m10, ''), nullif(btrim(po.driver_name), '')) IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'driver'
                    AND public.lwb_driver_phone_matches(p.mobile, po.driver_mobile))
  GROUP BY 1
$fn$;

-- Saves finished days (last 7, so a missed night is filled in). A saved day is never changed.
CREATE OR REPLACE FUNCTION public.lwb_location_day_save(p_days int DEFAULT 7)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_day date; n int; v_all int := 0;
BEGIN
  -- 16 Dec 2026 = first day drivers were asked for location; GPS points are kept 30 days.
  FOR v_day IN SELECT g::date FROM generate_series(greatest(v_today - least(p_days, 29), DATE '2026-12-16'), v_today - 1, interval '1 day') g LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.lwb_location_day_history h WHERE h.day = v_day);
    INSERT INTO public.lwb_location_day_history(day, person_key, user_id, name, mobile, vehicles, orders, state, first_at, last_at, on_min, off_min, breaks)
    SELECT v_day, c.* FROM public.lwb_location_day_calc(v_day) c
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n = ROW_COUNT; v_all := v_all + n;
  END LOOP;
  RETURN v_all;
END;
$fn$;

-- The record for the page: saved days + today so far.
CREATE OR REPLACE FUNCTION public.lwb_location_record(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_from date; v_to date; v_rows jsonb;
BEGIN
  IF NOT public.lwb_track_viewer() THEN RAISE EXCEPTION 'Live Tracking is only for Admin'; END IF;
  v_to := least(coalesce(p_to, v_today), v_today);
  v_from := greatest(coalesce(p_from, v_to), v_to - 61);
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.day DESC, r.name), '[]'::jsonb) INTO v_rows FROM (
    SELECT h.day, h.person_key, h.user_id, h.name, h.mobile, h.vehicles, h.orders, h.state, h.first_at, h.last_at, h.on_min, h.off_min, h.breaks
    FROM public.lwb_location_day_history h WHERE h.day BETWEEN v_from AND v_to AND h.day < v_today
    UNION ALL
    -- today, and yesterday until the night job has saved it
    SELECT g.d, c.* FROM (SELECT v_today AS d UNION ALL SELECT v_today - 1
        WHERE NOT EXISTS (SELECT 1 FROM public.lwb_location_day_history h WHERE h.day = v_today - 1)) g
      CROSS JOIN LATERAL public.lwb_location_day_calc(g.d) c
    WHERE g.d BETWEEN v_from AND v_to
  ) r;
  RETURN jsonb_build_object('from', v_from, 'to', v_to, 'today', v_today, 'since', DATE '2026-12-16', 'rows', v_rows);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_location_status_note(), public.lwb_location_day_calc(date), public.lwb_location_day_save(int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_location_record(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_location_record(date, date) TO authenticated;

SELECT public.lwb_location_day_save(29);

-- Every night 00:20 (India).
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('lwb_location_day_save', '50 18 * * *', 'SELECT public.lwb_location_day_save()');
  END IF;
END
$do$;

COMMIT;

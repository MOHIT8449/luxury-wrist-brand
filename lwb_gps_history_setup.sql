-- GPS history, party reach and reports (Mohit, 9 Dec 2026).
-- Mohit: show where each vehicle went (from where to where), the party it must reach and whether it reached,
-- and the same reports as the Reflect Tracker app (Daily, Trip, Stoppage, Ignition, Over speed).
-- The GPS company API gives only the current position, so every minute pg_cron asks our own
-- https://luxurywristbrand.com/api/gps-collect (with a random secret made here, never in the repo) to fetch
-- all vehicles and save them with lwb_gps_save. Reports are worked out from these saved points.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.lwb_gps_config (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  collect_on boolean NOT NULL DEFAULT true,
  collect_url text NOT NULL DEFAULT 'https://luxurywristbrand.com/api/gps-collect',
  secret text NOT NULL DEFAULT encode(extensions.gen_random_bytes(32), 'hex'),
  keep_days int NOT NULL DEFAULT 120 CHECK (keep_days BETWEEN 7 AND 730),
  overspeed_kmph int NOT NULL DEFAULT 60 CHECK (overspeed_kmph BETWEEN 20 AND 150),
  reach_m int NOT NULL DEFAULT 250 CHECK (reach_m BETWEEN 50 AND 2000),
  last_collect_at timestamptz,
  last_saved int
);
INSERT INTO public.lwb_gps_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.lwb_gps_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_gps_config FROM PUBLIC, anon, authenticated;

-- One row per vehicle per GPS fix. vehicle_key = number without spaces (GJ05CY1702).
CREATE TABLE IF NOT EXISTS public.lwb_gps_points (
  id bigserial PRIMARY KEY,
  vehicle_key text NOT NULL CHECK (vehicle_key ~ '^[A-Z0-9]{1,30}$'),
  at timestamptz NOT NULL,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  speed real,
  course real,
  ignition boolean,
  odometer_km numeric(12,1),
  address text,
  saved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vehicle_key, at)
);
CREATE INDEX IF NOT EXISTS lwb_gps_points_at_idx ON public.lwb_gps_points (at);
ALTER TABLE public.lwb_gps_points ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_gps_points FROM PUBLIC, anon, authenticated;

-- /api/gps-collect asks this first, so a stranger cannot make it call the GPS company.
CREATE OR REPLACE FUNCTION public.lwb_gps_collect_ok(p_secret text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT coalesce((SELECT c.collect_on AND p_secret IS NOT NULL AND c.secret = p_secret
                   AND (c.last_collect_at IS NULL OR c.last_collect_at < now() - interval '40 seconds')
                   FROM public.lwb_gps_config c WHERE c.id = 1), false);
$fn$;

-- Saves the positions /api/gps-collect read. p_points: [{key, at, lat, lng, speed, course, ignition, odometer_km, address}]
CREATE OR REPLACE FUNCTION public.lwb_gps_save(p_secret text, p_points jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE c public.lwb_gps_config%ROWTYPE; n int := 0;
BEGIN
  SELECT * INTO c FROM public.lwb_gps_config WHERE id = 1;
  IF c.id IS NULL OR p_secret IS NULL OR c.secret <> p_secret THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF jsonb_typeof(p_points) <> 'array' OR jsonb_array_length(p_points) > 500 THEN RAISE EXCEPTION 'Bad points'; END IF;
  WITH x AS (
    SELECT upper(regexp_replace(coalesce(e->>'key',''), '[^A-Za-z0-9]', '', 'g')) AS k,
           (e->>'at')::timestamptz AS at, (e->>'lat')::double precision AS lat, (e->>'lng')::double precision AS lng,
           nullif(e->>'speed','')::real AS speed, nullif(e->>'course','')::real AS course,
           nullif(e->>'ignition','')::boolean AS ign, nullif(e->>'odometer_km','')::numeric AS odo,
           left(nullif(btrim(e->>'address'),''), 300) AS addr
    FROM jsonb_array_elements(p_points) e
    WHERE e->>'lat' IS NOT NULL AND e->>'lng' IS NOT NULL AND e->>'at' IS NOT NULL
  ), ins AS (
    INSERT INTO public.lwb_gps_points (vehicle_key, at, lat, lng, speed, course, ignition, odometer_km, address)
    SELECT k, at, lat, lng, speed, course, ign, odo, addr FROM x
    WHERE k ~ '^[A-Z0-9]{1,30}$' AND lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180
      AND at > now() - interval '2 days' AND at < now() + interval '10 minutes'
      AND NOT (abs(lat) < 0.001 AND abs(lng) < 0.001)
    ON CONFLICT (vehicle_key, at) DO NOTHING
    RETURNING 1)
  SELECT count(*) INTO n FROM ins;
  UPDATE public.lwb_gps_config SET last_collect_at = now(), last_saved = n WHERE id = 1;
  RETURN n;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gps_collect_ok(text), public.lwb_gps_save(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_gps_collect_ok(text), public.lwb_gps_save(text, jsonb) TO anon, authenticated;

-- Every minute: ask our site to collect. Once a night: remove points older than keep_days.
CREATE OR REPLACE FUNCTION public.lwb_gps_tick()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE c public.lwb_gps_config%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.lwb_gps_config WHERE id = 1;
  IF c.id IS NULL OR NOT c.collect_on THEN RETURN; END IF;
  IF to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL THEN RETURN; END IF;
  EXECUTE 'SELECT net.http_post(url := $1, body := ''{}''::jsonb, params := ''{}''::jsonb, headers := $2, timeout_milliseconds := 30000)'
    USING c.collect_url, jsonb_build_object('Content-Type', 'application/json', 'x-lwb-gps-secret', c.secret);
  IF extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata') = 3 AND extract(minute FROM now()) < 1 THEN
    DELETE FROM public.lwb_gps_points WHERE at < now() - make_interval(days => c.keep_days);
  END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gps_tick() FROM PUBLIC, anon, authenticated;

-- Parties of the vehicles for one IST day (dispatch), with the time the vehicle first came within reach_m.
CREATE OR REPLACE FUNCTION public.lwb_gps_trips(p_day date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE d date := coalesce(p_day, (now() AT TIME ZONE 'Asia/Kolkata')::date); c public.lwb_gps_config%ROWTYPE; v jsonb; g jsonb;
BEGIN
  IF NOT coalesce((public.lwb_gps_can_view()->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'GPS Vehicles is only for Admin, Sales Head and Godown Manager';
  END IF;
  SELECT * INTO c FROM public.lwb_gps_config WHERE id = 1;
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'vehicle_key', x->>'reached_at' NULLS LAST, x->>'order_no'), '[]'::jsonb) INTO v FROM (
    SELECT DISTINCT ON (o.id) jsonb_build_object(
      'vehicle_key', upper(regexp_replace(a.vehicle_no, '[^A-Za-z0-9]', '', 'g')),
      'order_no', o.order_no, 'party_name', o.customer_name, 'city', cm.city,
      'lat', cm.geo_lat, 'lng', cm.geo_lng,
      'report_status', dr.delivery_status, 'reported_at', dr.reported_at,
      'loaded_at', a.loading_completed_at,
      'reached_at', (SELECT min(p.at) FROM public.lwb_gps_points p
                     WHERE cm.geo_lat IS NOT NULL
                       AND p.vehicle_key = upper(regexp_replace(a.vehicle_no, '[^A-Za-z0-9]', '', 'g'))
                       AND p.at >= (d::timestamp AT TIME ZONE 'Asia/Kolkata') AND p.at < ((d + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
                       AND p.lat BETWEEN cm.geo_lat - 0.03 AND cm.geo_lat + 0.03 AND p.lng BETWEEN cm.geo_lng - 0.03 AND cm.geo_lng + 0.03
                       AND public.lwb_geo_m(p.lat, p.lng, cm.geo_lat, cm.geo_lng) <= c.reach_m)) AS x
    FROM public.dispatch_assignments a
    JOIN public.orders o ON o.id = a.order_id
    LEFT JOIN public.lwb_delivery_reports dr ON dr.order_id = o.id
    LEFT JOIN LATERAL (SELECT cc.city, cc.geo_lat, cc.geo_lng FROM public.lwb_customer_master cc
                       WHERE lower(btrim(cc.customer_name)) = lower(btrim(o.customer_name))
                       ORDER BY cc.geo_lat IS NULL, cc.customer_code LIMIT 1) cm ON true
    WHERE nullif(btrim(a.vehicle_no), '') IS NOT NULL
      AND lower(coalesce(o.status, '')) NOT IN ('cancelled', 'canceled', 'rejected')
      AND ((dr.reported_at AT TIME ZONE 'Asia/Kolkata')::date = d
        OR (a.loading_completed_at AT TIME ZONE 'Asia/Kolkata')::date = d
        OR (d = (now() AT TIME ZONE 'Asia/Kolkata')::date AND dr.id IS NULL AND lower(o.status) IN ('loaded', 'invoiced')
            AND coalesce(a.loading_completed_at, o.order_date::timestamptz) > now() - interval '4 days'))
    ORDER BY o.id, a.loading_completed_at DESC NULLS LAST) q;
  IF to_regclass('public.lwb_tracking_settings') IS NOT NULL THEN
    EXECUTE 'SELECT jsonb_build_object(''lat'', godown_lat, ''lng'', godown_lng, ''radius_m'', godown_radius_m) FROM public.lwb_tracking_settings WHERE id = 1' INTO g;
  END IF;
  RETURN jsonb_build_object('day', d, 'trips', v, 'godown', g,
    'overspeed_kmph', c.overspeed_kmph, 'reach_m', c.reach_m, 'last_collect_at', c.last_collect_at);
END $fn$;

-- Saved points of one IST day: one vehicle, or every vehicle (p_vehicle null). Compact rows:
-- [vehicle_key, at, lat, lng, speed, ignition, odometer_km, address]
CREATE OR REPLACE FUNCTION public.lwb_gps_points_day(p_day date DEFAULT NULL, p_vehicle text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE d date := coalesce(p_day, (now() AT TIME ZONE 'Asia/Kolkata')::date);
        k text := nullif(upper(regexp_replace(coalesce(p_vehicle, ''), '[^A-Za-z0-9]', '', 'g')), ''); v jsonb;
BEGIN
  IF NOT coalesce((public.lwb_gps_can_view()->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'GPS Vehicles is only for Admin, Sales Head and Godown Manager';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_array(p.vehicle_key, p.at, round(p.lat::numeric, 6), round(p.lng::numeric, 6),
                  round(p.speed::numeric), p.ignition, p.odometer_km, p.address) ORDER BY p.vehicle_key, p.at), '[]'::jsonb)
  INTO v FROM public.lwb_gps_points p
  WHERE p.at >= (d::timestamp AT TIME ZONE 'Asia/Kolkata') AND p.at < ((d + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
    AND (k IS NULL OR p.vehicle_key = k);
  RETURN v;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gps_trips(date), public.lwb_gps_points_day(date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gps_trips(date), public.lwb_gps_points_day(date, text) TO authenticated;

DO $c$ BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lwb_gps_collect') THEN
      PERFORM cron.schedule('lwb_gps_collect', '* * * * *', 'SELECT public.lwb_gps_tick()');
    END IF;
  END IF;
END $c$;

COMMIT;

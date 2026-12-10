-- GPS trip tracking, Porter / Blinkit style (Mohit, 10 Dec 2026).
-- Mohit: "गाड़ी लोड हुई, पार्टी को डिलीवरी करी, वहाँ से वापस आई ... हर जगह का टाइमिंग रिकॉर्ड हो,
--         और नोटिफिकेशन दे: गाड़ी चालू हुई, रास्ते में है, पार्टी पर डिलीवरी हो गई, वापस आई।"
--
-- Every GPS point we save (lwb_gps_points, every minute) is checked here, per vehicle:
--   START         engine ON for the first time today                      -> bell
--   LEFT_GODOWN   left the godown circle (Settings > godown pin)          -> bell "on the way, N parties"
--   REACHED_PARTY came within reach_m of a party of its dispatch today    -> bell "reached <party>"
--   LEFT_PARTY    left that party again (time spent at the party saved)  -> no bell, report only
--   BACK_GODOWN   back inside the godown circle (trip time + km saved)  -> bell
-- Bells go to Admin, Sales Head and Godown Manager only (same people who see GPS). Admin's bell has
-- no siren (lwb_admin_no_siren_setup.sql). lwb_gps_events_day(day) gives the events for the report.
-- Needs lwb_gps_history_setup.sql. Safe to run again.
BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_gps_vstate (
  vehicle_key text PRIMARY KEY,
  phase text NOT NULL DEFAULT 'godown' CHECK (phase IN ('godown','out')),
  round_from timestamptz,
  party_order text,
  party_name text,
  party_lat double precision,
  party_lng double precision,
  party_since timestamptz,
  start_day date,
  last_at timestamptz,
  last_lat double precision,
  last_lng double precision,
  round_km numeric(10,2) NOT NULL DEFAULT 0
);
ALTER TABLE public.lwb_gps_vstate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_gps_vstate FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_gps_events (
  id bigserial PRIMARY KEY,
  vehicle_key text NOT NULL,
  at timestamptz NOT NULL,
  kind text NOT NULL CHECK (kind IN ('START','LEFT_GODOWN','REACHED_PARTY','LEFT_PARTY','BACK_GODOWN')),
  order_no text,
  party_name text,
  minutes int,
  km numeric(10,1),
  round_from timestamptz,
  lat double precision,
  lng double precision,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_gps_events_at_idx ON public.lwb_gps_events (at);
CREATE INDEX IF NOT EXISTS lwb_gps_events_vk_idx ON public.lwb_gps_events (vehicle_key, at);
ALTER TABLE public.lwb_gps_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_gps_events FROM PUBLIC, anon, authenticated;

-- Parties this vehicle carries today (same rule as lwb_gps_trips), only those pinned on the map.
CREATE OR REPLACE FUNCTION public.lwb_gps_vehicle_parties(p_key text, p_day date)
RETURNS TABLE(order_no text, party_name text, lat double precision, lng double precision)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT DISTINCT ON (o.id) o.order_no::text, o.customer_name::text, cm.geo_lat, cm.geo_lng
  FROM public.dispatch_assignments a
  JOIN public.orders o ON o.id = a.order_id
  LEFT JOIN public.lwb_delivery_reports dr ON dr.order_id = o.id
  JOIN LATERAL (SELECT cc.geo_lat, cc.geo_lng FROM public.lwb_customer_master cc
                WHERE lower(btrim(cc.customer_name)) = lower(btrim(o.customer_name)) AND cc.geo_lat IS NOT NULL
                ORDER BY cc.customer_code LIMIT 1) cm ON true
  WHERE upper(regexp_replace(coalesce(a.vehicle_no,''), '[^A-Za-z0-9]', '', 'g')) = p_key
    AND lower(coalesce(o.status, '')) NOT IN ('cancelled', 'canceled', 'rejected')
    AND ((dr.reported_at AT TIME ZONE 'Asia/Kolkata')::date = p_day
      OR (a.loading_completed_at AT TIME ZONE 'Asia/Kolkata')::date = p_day
      OR (dr.id IS NULL AND lower(o.status) IN ('loaded', 'invoiced')
          AND coalesce(a.loading_completed_at, o.order_date::timestamptz) > now() - interval '4 days'))
  ORDER BY o.id, a.loading_completed_at DESC NULLS LAST;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_gps_vehicle_parties(text, date) FROM PUBLIC, anon, authenticated;

-- Bell to Admin, Sales Head, Godown Manager.
CREATE OR REPLACE FUNCTION public.lwb_gps_bell(p_type text, p_title text, p_msg text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $fn$
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  SELECT p.id, left(p_title, 150), left(p_msg, 600), p_type
  FROM public.user_profiles p
  WHERE p.active = true AND lower(btrim(p.role)) IN ('admin', 'manager', 'warehouse');
$fn$;
REVOKE ALL ON FUNCTION public.lwb_gps_bell(text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_gps_hm(p_min int)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $fn$
  SELECT CASE WHEN coalesce(p_min,0) < 60 THEN coalesce(p_min,0) || ' min'
              ELSE (p_min / 60) || ' h ' || lpad((p_min % 60)::text, 2, '0') || ' min' END;
$fn$;

-- One new GPS point of one vehicle.
CREATE OR REPLACE FUNCTION public.lwb_gps_point_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  s public.lwb_gps_vstate%ROWTYPE;
  c public.lwb_gps_config%ROWTYPE;
  g_lat double precision; g_lng double precision; g_r int := 250;
  reach int; d_g double precision; d_p double precision; step double precision;
  day date := (NEW.at AT TIME ZONE 'Asia/Kolkata')::date;
  k text := NEW.vehicle_key;
  n_party int; pr record; mins int;
BEGIN
  INSERT INTO public.lwb_gps_vstate (vehicle_key) VALUES (k) ON CONFLICT (vehicle_key) DO NOTHING;
  SELECT * INTO s FROM public.lwb_gps_vstate WHERE vehicle_key = k FOR UPDATE;
  IF s.last_at IS NOT NULL AND NEW.at <= s.last_at THEN RETURN NEW; END IF;   -- old / repeated point
  SELECT * INTO c FROM public.lwb_gps_config WHERE id = 1;
  reach := greatest(coalesce(c.reach_m, 250), 100);
  IF to_regclass('public.lwb_tracking_settings') IS NOT NULL THEN
    EXECUTE 'SELECT godown_lat, godown_lng, godown_radius_m FROM public.lwb_tracking_settings WHERE id = 1'
      INTO g_lat, g_lng, g_r;
  END IF;
  g_r := greatest(coalesce(g_r, 200), reach);

  step := CASE WHEN s.last_lat IS NULL THEN 0 ELSE public.lwb_geo_m(s.last_lat, s.last_lng, NEW.lat, NEW.lng) END;
  IF step < 30 OR step > 50000 THEN step := 0; END IF;

  -- Engine ON, first time today.
  IF NEW.ignition IS TRUE AND s.start_day IS DISTINCT FROM day THEN
    s.start_day := day;
    INSERT INTO public.lwb_gps_events (vehicle_key, at, kind, lat, lng) VALUES (k, NEW.at, 'START', NEW.lat, NEW.lng);
    PERFORM public.lwb_gps_bell('GPS_START', '🔑 ' || k || ' started',
      k || ' engine ON at ' || to_char(NEW.at AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM') || coalesce(' · ' || NEW.address, ''));
  END IF;

  IF g_lat IS NOT NULL THEN
    d_g := public.lwb_geo_m(NEW.lat, NEW.lng, g_lat, g_lng);

    IF s.phase = 'godown' AND d_g > g_r + 100 THEN
      -- Left the godown: out for delivery.
      SELECT count(*) INTO n_party FROM public.lwb_gps_vehicle_parties(k, day);
      s.phase := 'out'; s.round_from := coalesce(s.last_at, NEW.at); s.round_km := step;
      INSERT INTO public.lwb_gps_events (vehicle_key, at, kind, round_from, lat, lng) VALUES (k, s.round_from, 'LEFT_GODOWN', s.round_from, NEW.lat, NEW.lng);
      PERFORM public.lwb_gps_bell('GPS_OUT', '🚚 ' || k || ' left godown',
        k || ' is on the way' || CASE WHEN n_party > 0 THEN ' · ' || n_party || ' part' || CASE WHEN n_party = 1 THEN 'y' ELSE 'ies' END || ' today' ELSE '' END
        || ' · left at ' || to_char(s.round_from AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM'));

    ELSIF s.phase = 'out' THEN
      s.round_km := s.round_km + step;
      -- Leaving the party it was standing at: save the time spent there.
      IF s.party_order IS NOT NULL THEN
        d_p := public.lwb_geo_m(NEW.lat, NEW.lng, s.party_lat, s.party_lng);
        IF d_p > reach + 100 OR d_g <= g_r THEN
          mins := round(extract(epoch FROM (NEW.at - s.party_since)) / 60);
          INSERT INTO public.lwb_gps_events (vehicle_key, at, kind, order_no, party_name, minutes, round_from, lat, lng)
          VALUES (k, NEW.at, 'LEFT_PARTY', s.party_order, s.party_name, mins, s.round_from, s.party_lat, s.party_lng);
          s.party_order := NULL; s.party_name := NULL; s.party_lat := NULL; s.party_lng := NULL; s.party_since := NULL;
        END IF;
      END IF;
      -- Reached a party of today (once per order per day).
      IF s.party_order IS NULL AND d_g > g_r THEN
        SELECT q.* INTO pr FROM public.lwb_gps_vehicle_parties(k, day) q
        WHERE q.lat BETWEEN NEW.lat - 0.03 AND NEW.lat + 0.03 AND q.lng BETWEEN NEW.lng - 0.03 AND NEW.lng + 0.03
          AND public.lwb_geo_m(NEW.lat, NEW.lng, q.lat, q.lng) <= reach
          AND NOT EXISTS (SELECT 1 FROM public.lwb_gps_events e WHERE e.vehicle_key = k AND e.kind = 'REACHED_PARTY'
                          AND e.order_no = q.order_no AND e.at >= (day::timestamp AT TIME ZONE 'Asia/Kolkata'))
        ORDER BY public.lwb_geo_m(NEW.lat, NEW.lng, q.lat, q.lng) LIMIT 1;
        IF pr.order_no IS NOT NULL THEN
          mins := round(extract(epoch FROM (NEW.at - s.round_from)) / 60);
          s.party_order := pr.order_no; s.party_name := pr.party_name; s.party_lat := pr.lat; s.party_lng := pr.lng; s.party_since := NEW.at;
          INSERT INTO public.lwb_gps_events (vehicle_key, at, kind, order_no, party_name, minutes, km, round_from, lat, lng)
          VALUES (k, NEW.at, 'REACHED_PARTY', pr.order_no, pr.party_name, mins, round(s.round_km / 1000, 1), s.round_from, pr.lat, pr.lng);
          PERFORM public.lwb_gps_bell('GPS_REACHED', '📍 ' || k || ' reached ' || pr.party_name,
            pr.order_no || ' · ' || pr.party_name || ' · reached ' || to_char(NEW.at AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM')
            || ' · ' || public.lwb_gps_hm(mins) || ' after leaving godown');
        END IF;
      END IF;
      -- Back at the godown: trip over.
      IF d_g <= g_r THEN
        mins := round(extract(epoch FROM (NEW.at - s.round_from)) / 60);
        INSERT INTO public.lwb_gps_events (vehicle_key, at, kind, minutes, km, round_from, lat, lng)
        VALUES (k, NEW.at, 'BACK_GODOWN', mins, round(s.round_km / 1000, 1), s.round_from, NEW.lat, NEW.lng);
        PERFORM public.lwb_gps_bell('GPS_BACK', '🏭 ' || k || ' back at godown',
          k || ' back at ' || to_char(NEW.at AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM') || ' · trip ' || public.lwb_gps_hm(mins)
          || ' · ' || round(s.round_km / 1000, 1) || ' km · '
          || (SELECT count(*) FROM public.lwb_gps_events e WHERE e.vehicle_key = k AND e.kind = 'REACHED_PARTY' AND e.round_from = s.round_from)
          || ' party reached');
        s.phase := 'godown'; s.round_from := NULL; s.round_km := 0;
      END IF;
    END IF;
  END IF;

  UPDATE public.lwb_gps_vstate SET phase = s.phase, round_from = s.round_from, party_order = s.party_order,
    party_name = s.party_name, party_lat = s.party_lat, party_lng = s.party_lng, party_since = s.party_since,
    start_day = s.start_day, last_at = NEW.at, last_lat = NEW.lat, last_lng = NEW.lng, round_km = s.round_km
  WHERE vehicle_key = k;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;   -- never stop saving GPS points because of trip tracking
END $fn$;
DROP TRIGGER IF EXISTS trg_lwb_gps_point_event ON public.lwb_gps_points;
CREATE TRIGGER trg_lwb_gps_point_event AFTER INSERT ON public.lwb_gps_points
  FOR EACH ROW EXECUTE FUNCTION public.lwb_gps_point_event();

-- Report: events of one IST day (all vehicles), for Admin / Sales Head / Godown Manager.
CREATE OR REPLACE FUNCTION public.lwb_gps_events_day(p_day date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE d date := coalesce(p_day, (now() AT TIME ZONE 'Asia/Kolkata')::date); v jsonb;
BEGIN
  IF NOT coalesce((public.lwb_gps_can_view()->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'GPS Vehicles is only for Admin, Sales Head and Godown Manager';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('vehicle_key', e.vehicle_key, 'at', e.at, 'kind', e.kind,
           'order_no', e.order_no, 'party_name', e.party_name, 'minutes', e.minutes, 'km', e.km, 'round_from', e.round_from)
         ORDER BY e.vehicle_key, e.at, e.id), '[]'::jsonb)
  INTO v FROM public.lwb_gps_events e
  WHERE e.at >= (d::timestamp AT TIME ZONE 'Asia/Kolkata') AND e.at < ((d + 1)::timestamp AT TIME ZONE 'Asia/Kolkata');
  RETURN jsonb_build_object('day', d, 'events', v,
    'state', (SELECT coalesce(jsonb_agg(jsonb_build_object('vehicle_key', s.vehicle_key, 'phase', s.phase, 'round_from', s.round_from,
                'party_name', s.party_name, 'party_since', s.party_since, 'last_at', s.last_at)), '[]'::jsonb) FROM public.lwb_gps_vstate s));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gps_events_day(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gps_events_day(date) TO authenticated;

COMMIT;

SELECT 'gps trip events trigger' AS item,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_lwb_gps_point_event') AS ok;

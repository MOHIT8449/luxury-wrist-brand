-- LUXURY WRIST BRAND ERP — DRIVER: "GO TO ANOTHER PLACE" (23 Dec 2026, Mohit, voice)
--
-- After a delivery the vehicle normally comes back to the godown, but sometimes it is sent on to another place.
--   * Office (Admin / Sales Head / Godown Manager, Live Trips page) sends a place to a driver who is out: lwb_dtrip_side_send.
--   * The driver may also choose a shop himself: lwb_dtrip_side_find + lwb_dtrip_side_go. The office gets a bell.
--   * At the place the driver slides "work is done": lwb_dtrip_side_done. Then next order / return to godown as before.
-- A place never touches a PO, stock, payment or the trip's own stops, and the trip functions are unchanged.
--
-- Nothing is deleted. Runs by itself on merge; safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_dtrip_side (
  id          bigserial PRIMARY KEY,
  trip_id     bigint NOT NULL REFERENCES public.lwb_dtrip(id) ON DELETE CASCADE,
  name        text NOT NULL,
  note        text,
  address     text,
  mobile      text,
  lat         double precision,
  lng         double precision,
  how         text NOT NULL CHECK (how IN ('OFFICE', 'DRIVER')),
  status      text NOT NULL DEFAULT 'SENT' CHECK (status IN ('SENT', 'GOING', 'DONE', 'CANCELLED')),
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  going_at    timestamptz,
  done_at     timestamptz,
  done_lat    double precision,
  done_lng    double precision
);
CREATE INDEX IF NOT EXISTS lwb_dtrip_side_trip ON public.lwb_dtrip_side(trip_id);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_dtrip_side_one_going ON public.lwb_dtrip_side(trip_id) WHERE status = 'GOING';
ALTER TABLE public.lwb_dtrip_side ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_dtrip_side FROM PUBLIC, anon, authenticated;   -- only through the functions below

CREATE OR REPLACE FUNCTION public.lwb_dtrip_side_json(p_trip bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'trip_id', s.trip_id, 'name', s.name, 'note', s.note, 'address', s.address,
      'mobile', CASE WHEN right(regexp_replace(coalesce(s.mobile, ''), '\D', '', 'g'), 10) ~ '^[6-9][0-9]{9}$'
                     THEN right(regexp_replace(s.mobile, '\D', '', 'g'), 10) END,
      'lat', s.lat, 'lng', s.lng, 'how', s.how, 'status', s.status, 'at', s.created_at, 'going_at', s.going_at, 'done_at', s.done_at)
    ORDER BY s.id), '[]'::jsonb)
  FROM public.lwb_dtrip_side s WHERE s.trip_id = p_trip AND s.status <> 'CANCELLED'
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_side_json(bigint) FROM PUBLIC, anon, authenticated;

-- The signed-in driver's trip that is on the road, or an error.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_side_trip()
RETURNS public.lwb_dtrip LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Driver login only'; END IF;
  SELECT * INTO t FROM public.lwb_dtrip d WHERE d.driver_id = auth.uid() AND d.status IN ('STARTED', 'RETURNING') LIMIT 1;
  IF t.id IS NULL THEN RAISE EXCEPTION 'No trip on the road now'; END IF;
  RETURN t;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_side_trip() FROM PUBLIC, anon, authenticated;

-- Driver: places of his trip that is on the road.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_side_my()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v bigint;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Driver login only'; END IF;
  SELECT d.id INTO v FROM public.lwb_dtrip d WHERE d.driver_id = auth.uid() AND d.status IN ('STARTED', 'RETURNING') LIMIT 1;
  RETURN public.lwb_dtrip_side_json(v);
END $fn$;

-- Shop search for the driver (trip on the road) and the office: name and city only.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_side_find(p_q text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE q text := lower(btrim(coalesce(p_q, '')));
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) = 'driver' THEN PERFORM public.lwb_dtrip_side_trip();
  ELSIF coalesce(public.lwb_dtrip_role(auth.uid()), '') NOT IN ('admin', 'manager', 'warehouse') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF length(q) < 2 THEN RETURN '[]'::jsonb; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.customer_name, 'city', x.city, 'pin', x.geo_lat IS NOT NULL) ORDER BY x.p, x.customer_name), '[]'::jsonb)
    FROM (SELECT c.id, c.customer_name, c.city, c.geo_lat, CASE WHEN strpos(lower(btrim(c.customer_name)), q) = 1 THEN 0 ELSE 1 END AS p
          FROM public.lwb_customer_master c
          WHERE coalesce(c.is_active, true) AND c.merged_into IS NULL AND strpos(lower(c.customer_name), q) > 0
          ORDER BY 5, 2 LIMIT 8) x);
END $fn$;

-- Driver goes to a place: one the office sent (p_side) or a shop he chose (p_customer).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_side_go(p_side bigint DEFAULT NULL, p_customer uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE; v_name text; v_id bigint;
BEGIN
  t := public.lwb_dtrip_side_trip();
  PERFORM 1 FROM public.lwb_dtrip d WHERE d.id = t.id FOR UPDATE;
  SELECT s.id, s.name INTO v_id, v_name FROM public.lwb_dtrip_side s WHERE s.trip_id = t.id AND s.status = 'GOING';
  IF v_id IS NOT NULL THEN
    IF v_id = p_side THEN RETURN public.lwb_dtrip_side_json(t.id); END IF;   -- pressed twice
    RAISE EXCEPTION 'You are already going to %. Finish it first.', v_name;
  END IF;
  IF p_side IS NOT NULL THEN
    UPDATE public.lwb_dtrip_side s SET status = 'GOING', going_at = now()
    WHERE s.id = p_side AND s.trip_id = t.id AND s.status = 'SENT' RETURNING s.name INTO v_name;
    IF v_name IS NULL THEN RAISE EXCEPTION 'The office took this place back. Refresh the page.'; END IF;
  ELSE
    INSERT INTO public.lwb_dtrip_side (trip_id, name, address, mobile, lat, lng, how, status, created_by, going_at)
    SELECT t.id, c.customer_name, nullif(concat_ws(', ', nullif(btrim(c.billing_address), ''), nullif(btrim(c.city), '')), ''), c.mobile, c.geo_lat, c.geo_lng,
           'DRIVER', 'GOING', auth.uid(), now()
    FROM public.lwb_customer_master c WHERE c.id = p_customer AND coalesce(c.is_active, true) AND c.merged_into IS NULL
    RETURNING name INTO v_name;
    IF v_name IS NULL THEN RAISE EXCEPTION 'Choose a shop from the list.'; END IF;
  END IF;
  PERFORM public.lwb_dtrip_bell('TRIP_SIDE_GO', '📍 ' || coalesce(t.driver_name, 'Driver') || ' going to ' || v_name,
    'Trip T-' || t.id || ' · ' || coalesce(t.vehicle_no, '') || CASE WHEN p_side IS NULL THEN ' · chosen by the driver' ELSE ' · sent by the office' END);
  RETURN public.lwb_dtrip_side_json(t.id);
END $fn$;

-- Driver: work done there, or not going after all (an office place goes back to the list, his own is closed).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_side_done(p_side bigint, p_done boolean DEFAULT true, p_lat double precision DEFAULT NULL, p_lng double precision DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE; s public.lwb_dtrip_side%ROWTYPE;
BEGIN
  t := public.lwb_dtrip_side_trip();
  SELECT * INTO s FROM public.lwb_dtrip_side x WHERE x.id = p_side AND x.trip_id = t.id FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Place not found'; END IF;
  IF s.status <> 'GOING' THEN RETURN public.lwb_dtrip_side_json(t.id); END IF;
  IF p_done THEN
    UPDATE public.lwb_dtrip_side SET status = 'DONE', done_at = now(), done_lat = p_lat, done_lng = p_lng WHERE id = s.id;
  ELSE
    UPDATE public.lwb_dtrip_side SET status = CASE WHEN how = 'OFFICE' THEN 'SENT' ELSE 'CANCELLED' END, going_at = NULL WHERE id = s.id;
  END IF;
  PERFORM public.lwb_dtrip_bell('TRIP_SIDE_DONE', CASE WHEN p_done THEN '✓ ' ELSE '✕ ' END || coalesce(t.driver_name, 'Driver')
      || CASE WHEN p_done THEN ' finished at ' ELSE ' is not going to ' END || s.name, 'Trip T-' || t.id || ' · ' || coalesce(t.vehicle_no, ''));
  RETURN public.lwb_dtrip_side_json(t.id);
END $fn$;

-- Office: places of the trips that are on the road.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_side_live()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF coalesce(public.lwb_dtrip_role(auth.uid()), '') NOT IN ('admin', 'manager', 'warehouse') THEN RAISE EXCEPTION 'Admin, Sales Head or Godown Manager only'; END IF;
  RETURN (SELECT coalesce(jsonb_object_agg(t.id::text, public.lwb_dtrip_side_json(t.id)), '{}'::jsonb)
    FROM public.lwb_dtrip t WHERE t.status IN ('STARTED', 'RETURNING'));
END $fn$;

-- Office: send a driver who is out to a place (a shop of ours, or any name with an optional map point), or take it back.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_side_send(p_trip bigint, p_name text, p_note text DEFAULT NULL, p_customer uuid DEFAULT NULL,
  p_lat double precision DEFAULT NULL, p_lng double precision DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t public.lwb_dtrip%ROWTYPE; c record; v_name text := left(btrim(coalesce(p_name, '')), 120); v_note text := nullif(left(btrim(coalesce(p_note, '')), 200), '');
BEGIN
  IF coalesce(public.lwb_dtrip_role(auth.uid()), '') NOT IN ('admin', 'manager', 'warehouse') THEN RAISE EXCEPTION 'Admin, Sales Head or Godown Manager only'; END IF;
  SELECT * INTO t FROM public.lwb_dtrip d WHERE d.id = p_trip FOR UPDATE;
  IF t.id IS NULL OR t.status NOT IN ('STARTED', 'RETURNING') THEN RAISE EXCEPTION 'This driver is not on the road now'; END IF;
  IF (SELECT count(*) FROM public.lwb_dtrip_side s WHERE s.trip_id = t.id AND s.status = 'SENT') >= 5 THEN RAISE EXCEPTION 'Already 5 places waiting for this driver'; END IF;
  IF p_lat IS NOT NULL AND (p_lng IS NULL OR abs(p_lat) > 90 OR abs(p_lng) > 180) THEN RAISE EXCEPTION 'The map point is not correct'; END IF;
  IF p_customer IS NOT NULL THEN
    SELECT x.customer_name, x.billing_address, x.city, x.mobile, x.geo_lat, x.geo_lng INTO c FROM public.lwb_customer_master x
    WHERE x.id = p_customer AND coalesce(x.is_active, true) AND x.merged_into IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose a shop from the list.'; END IF;
    INSERT INTO public.lwb_dtrip_side (trip_id, name, note, address, mobile, lat, lng, how, created_by)
    VALUES (t.id, c.customer_name, v_note, nullif(concat_ws(', ', nullif(btrim(c.billing_address), ''), nullif(btrim(c.city), '')), ''), c.mobile,
            coalesce(p_lat, c.geo_lat), CASE WHEN p_lat IS NULL THEN c.geo_lng ELSE p_lng END, 'OFFICE', auth.uid());
    v_name := c.customer_name;
  ELSE
    IF length(v_name) < 3 THEN RAISE EXCEPTION 'Type the place name'; END IF;
    INSERT INTO public.lwb_dtrip_side (trip_id, name, note, lat, lng, how, created_by)
    VALUES (t.id, v_name, v_note, p_lat, CASE WHEN p_lat IS NOT NULL THEN p_lng END, 'OFFICE', auth.uid());
  END IF;
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  VALUES (t.driver_id, left('📍 Office: go to ' || v_name, 150), coalesce(v_note, 'Open My Trip to see the way.'), 'TRIP_SIDE_SENT');
  RETURN public.lwb_dtrip_side_json(t.id);
END $fn$;

CREATE OR REPLACE FUNCTION public.lwb_dtrip_side_cancel(p_side bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF coalesce(public.lwb_dtrip_role(auth.uid()), '') NOT IN ('admin', 'manager', 'warehouse') THEN RAISE EXCEPTION 'Admin, Sales Head or Godown Manager only'; END IF;
  UPDATE public.lwb_dtrip_side SET status = 'CANCELLED' WHERE id = p_side AND status = 'SENT';
  IF NOT FOUND THEN RAISE EXCEPTION 'The driver has already started for this place'; END IF;
END $fn$;

REVOKE ALL ON FUNCTION public.lwb_dtrip_side_my(), public.lwb_dtrip_side_find(text), public.lwb_dtrip_side_go(bigint, uuid),
  public.lwb_dtrip_side_done(bigint, boolean, double precision, double precision), public.lwb_dtrip_side_live(),
  public.lwb_dtrip_side_send(bigint, text, text, uuid, double precision, double precision), public.lwb_dtrip_side_cancel(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_side_my(), public.lwb_dtrip_side_find(text), public.lwb_dtrip_side_go(bigint, uuid),
  public.lwb_dtrip_side_done(bigint, boolean, double precision, double precision), public.lwb_dtrip_side_live(),
  public.lwb_dtrip_side_send(bigint, text, text, uuid, double precision, double precision), public.lwb_dtrip_side_cancel(bigint) TO authenticated;

COMMIT;

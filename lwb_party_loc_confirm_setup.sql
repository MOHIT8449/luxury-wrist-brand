-- Shop location saved by a driver: Sales Head / Admin confirm it (Mohit, voice, 21 Dec 2026).
-- Mohit: when a driver presses 📍 Reached at a party with no saved location, the location, shop photo and landmark
-- are saved (lwb_driver_reached / lwb_dtrip_shop_save). Sales Head and Admin must now get a popup, like the new-party
-- check: "this party's location was captured by the driver, please confirm", with map pin, photo, landmark, driver
-- and time, Confirm or Reject. Until it is confirmed the location is not treated as correct: every driver visit asks
-- again and each new capture replaces the one waiting for review. Confirmed = permanent. Reject clears it, so the
-- next driver captures it again. Every location drivers saved before today also goes into the list (backfill).
--
--   * lwb_customer_master.geo_status: PENDING (saved by a driver / the system, waiting) or CONFIRMED; NULL = no pin.
--     geo_by (driver), geo_acc (GPS accuracy m), geo_order_id (PO of that visit), geo_ok_by / geo_ok_at.
--   * Trigger lwb_party_geo_status (BEFORE UPDATE OF geo_lat, geo_lng): driver / system pin -> PENDING;
--     office pin (Admin / Sales Head move / set) -> CONFIRMED; pin removed -> NULL.
--   * Trigger lwb_party_geo_bell (AFTER): a new or replaced PENDING pin rings Admin + Sales Heads
--     (bell PARTY_LOC_CHECK, ref party id); the older unread bell of that party is marked read.
--   * lwb_driver_reached: a PENDING pin is replaced by each new good fix (<= 150 m), not only an empty one.
--   * lwb_dtrip_shop_save: while PENDING a new shop photo / landmark replaces the old one.
--   * lwb_dtrip_loc_todo(): the driver's open-trip order ids whose party has no pin or a PENDING pin (driver page
--     opens "Register shop" on those every visit).
--   * lwb_party_loc_list(): parties waiting (Admin / Sales Head). lwb_party_loc_decide(id, ok, note): Confirm ->
--     CONFIRMED; Reject -> pin, shop photos and landmark cleared. Both mark every PARTY_LOC_CHECK bell of it read.
--   * lwb_party_pins(): also returns geo_status (Party locations sheet shows "Unconfirmed").
-- 22 Dec 2026 (Mohit): a salesman also saves locations at the shop (lwb_party_shop_task_setup.sql). His pin is PENDING
-- too (same check), but the driver is NOT asked to save it again and never replaces it: Reached is not needed there.
-- 22 Dec 2026, later (Mohit): ONLY a salesman's location is confirmed. A driver's pin (lwb_party_pin_by_driver) rings no
-- bell and is not in the check list; it stays on the party for the driver's way only, until the salesman saves the shop
-- (his save replaces it, lwb_party_shop_task_setup.sql). No driver pin is deleted.
-- 24 Dec 2026 (Mohit): one person of another role (Godown Manager) may save every party's shop: tick Shop Location + Photo for him in
-- Manage Users > Pages (lwb_party_shop_role = 'helper'). His location waits for the Sales Head like a salesman's; he cannot confirm.
-- 24 Dec 2026, later (Mohit): a driver can be that person too (tick the page for him). His locations then wait for the Sales Head like
-- any helper's, also those of his own trips. Other drivers: nothing changes.
-- Safe to run again. Nothing in orders, stock, payments or Tally changes.
SET lock_timeout = '20s';
BEGIN;

ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS geo_status text;
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS geo_by uuid;
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS geo_acc numeric;
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS geo_order_id uuid;
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS geo_ok_by uuid;
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS geo_ok_at timestamptz;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lwb_customer_master_geo_status_chk') THEN
    ALTER TABLE public.lwb_customer_master ADD CONSTRAINT lwb_customer_master_geo_status_chk
      CHECK (geo_status IS NULL OR geo_status IN ('PENDING', 'CONFIRMED'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS lwb_customer_master_geo_pending_idx ON public.lwb_customer_master (geo_set_at DESC) WHERE geo_status = 'PENDING';

-- Role on Shop Location + Photo: the login's own role, or 'helper' = another role (also a driver) that Admin ticked
-- party-shops.html for. A helper sees and saves every party, and decides nothing. '' = not active.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_role(p_user uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := coalesce((SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = p_user AND p.active = true), '');
BEGIN
  IF v_role NOT IN ('', 'admin', 'manager', 'sales', 'salesman')
     AND EXISTS (SELECT 1 FROM public.lwb_user_page_access a WHERE a.user_id = p_user AND 'party-shops.html' = ANY (a.extra)) THEN RETURN 'helper'; END IF;
  RETURN v_role;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_shop_role(uuid) FROM PUBLIC, anon, authenticated;

-- Saves shops on Shop Location + Photo: a helper now, or a driver who was one. A driver cannot save there without the tick, so
-- the shops he saved stay saved when Admin takes the tick away.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_saver(p_by uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF public.lwb_party_shop_role(p_by) = 'helper' THEN RETURN true; END IF;
  IF to_regclass('public.lwb_party_shop_fills') IS NULL THEN RETURN false; END IF;   -- that file is applied after this one
  RETURN EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_by AND lower(btrim(p.role)) = 'driver')
    AND EXISTS (SELECT 1 FROM public.lwb_party_shop_fills f WHERE f.filled_by = p_by AND f.lat IS NOT NULL);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_shop_saver(uuid) FROM PUBLIC, anon, authenticated;

-- A pin saved by a salesman or a helper (p_by = geo_by): the driver does not capture that shop again.
CREATE OR REPLACE FUNCTION public.lwb_party_pin_by_sales(p_by uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_by AND lower(btrim(p.role)) IN ('sales', 'salesman'))
  OR public.lwb_party_shop_saver(p_by) $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_pin_by_sales(uuid) FROM PUBLIC, anon, authenticated;

-- A pin saved by a driver (not a helper), or by the system from a delivery (waiting, nobody's name): never asked to confirm.
CREATE OR REPLACE FUNCTION public.lwb_party_pin_by_driver(p_by uuid, p_status text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT CASE WHEN p_by IS NULL THEN p_status IS NOT DISTINCT FROM 'PENDING'
  ELSE EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_by AND lower(btrim(p.role)) = 'driver') AND NOT public.lwb_party_shop_saver(p_by) END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_pin_by_driver(uuid, text) FROM PUBLIC, anon, authenticated;

-- Who set the pin decides its status.
CREATE OR REPLACE FUNCTION public.lwb_party_geo_status_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := (SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true);
BEGIN
  IF NEW.geo_lat IS NULL THEN
    NEW.geo_status := NULL; NEW.geo_by := NULL; NEW.geo_acc := NULL; NEW.geo_order_id := NULL; NEW.geo_ok_by := NULL; NEW.geo_ok_at := NULL;
  ELSIF v_role IS NULL OR v_role IN ('driver', 'sales', 'salesman') OR public.lwb_party_shop_role(auth.uid()) = 'helper' THEN
    NEW.geo_status := 'PENDING'; NEW.geo_by := auth.uid(); NEW.geo_ok_by := NULL; NEW.geo_ok_at := NULL;
  ELSE
    NEW.geo_status := 'CONFIRMED'; NEW.geo_by := NULL; NEW.geo_ok_by := auth.uid(); NEW.geo_ok_at := now();
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_geo_status_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_party_geo_status ON public.lwb_customer_master;
CREATE TRIGGER trg_lwb_party_geo_status BEFORE UPDATE OF geo_lat, geo_lng ON public.lwb_customer_master
  FOR EACH ROW WHEN (OLD.geo_lat IS DISTINCT FROM NEW.geo_lat OR OLD.geo_lng IS DISTINCT FROM NEW.geo_lng)
  EXECUTE FUNCTION public.lwb_party_geo_status_trg();

-- New / replaced salesman pin: bell to Admin + Sales Heads (same people as the new-party bell).
CREATE OR REPLACE FUNCTION public.lwb_party_geo_bell_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_by text;
BEGIN
  IF NEW.geo_status IS DISTINCT FROM 'PENDING' OR public.lwb_party_pin_by_driver(NEW.geo_by, NEW.geo_status) THEN RETURN NULL; END IF;
  SELECT coalesce(nullif(btrim(p.full_name), ''), 'Salesman') INTO v_by FROM public.user_profiles p WHERE p.id = NEW.geo_by;
  UPDATE public.erp_notifications SET is_read = true
   WHERE notification_type = 'PARTY_LOC_CHECK' AND ref_id = NEW.id::text AND NOT is_read;
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id, ref_type, ref_id)
  SELECT p.id, 'Shop location to confirm',
    concat_ws(' · ', NEW.customer_name, nullif(btrim(coalesce(NEW.area, NEW.city, '')), '')) || '. Location saved by '
      || coalesce(v_by, 'the system') || ' at '
      || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'DD Mon HH12:MI AM') || '. Confirm or reject it.',
    'PARTY_LOC_CHECK', NEW.geo_order_id, 'party', NEW.id::text
  FROM public.user_profiles p
  WHERE p.active = true AND lower(btrim(p.role)) IN ('admin', 'manager')
    -- Salesmen save many shops a day: one unread bell is enough, the popup and Approvals list every shop.
    AND NOT (public.lwb_party_pin_by_sales(NEW.geo_by) AND EXISTS (SELECT 1 FROM public.erp_notifications n
             WHERE n.user_id = p.id AND n.notification_type = 'PARTY_LOC_CHECK' AND NOT n.is_read));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;   -- a bell never stops a pin save
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_geo_bell_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_party_geo_bell ON public.lwb_customer_master;
CREATE TRIGGER trg_lwb_party_geo_bell AFTER UPDATE OF geo_lat, geo_lng ON public.lwb_customer_master
  FOR EACH ROW WHEN (NEW.geo_status = 'PENDING' AND (OLD.geo_lat IS DISTINCT FROM NEW.geo_lat OR OLD.geo_lng IS DISTINCT FROM NEW.geo_lng))
  EXECUTE FUNCTION public.lwb_party_geo_bell_trg();

-- 📍 Reached (live body of lwb_driver_reached_godown_guard.sql) + a PENDING pin is replaced by each new good fix.
CREATE OR REPLACE FUNCTION public.lwb_driver_reached(p_order_id uuid, p_lat double precision, p_lng double precision, p_accuracy numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_role text; o jsonb; v_party text; v_order_no text; k text; g jsonb;
  c record; v_open boolean; v_pin boolean := false; v_far int; s public.lwb_gps_vstate%ROWTYPE; v_round timestamptz;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Only the driver can mark Reached'; END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180
     OR (abs(p_lat) < 0.001 AND abs(p_lng) < 0.001) THEN
    RAISE EXCEPTION 'Phone location not found. Turn on location and try again.';
  END IF;
  -- Still at the godown: not a party visit, and it must never become the party's pin.
  g := public.lwb_dtrip_godown();
  IF g->>'lat' IS NOT NULL AND public.lwb_geo_m(p_lat, p_lng, (g->>'lat')::double precision, (g->>'lng')::double precision)
       <= coalesce((g->>'radius_m')::int, 300) THEN
    RAISE EXCEPTION 'You are still at the godown. Press Reached when you are at the shop.';
  END IF;
  SELECT x INTO o FROM public.lwb_driver_list_delivery_orders() x WHERE (x->>'order_id')::uuid = p_order_id LIMIT 1;
  IF o IS NULL THEN RAISE EXCEPTION 'This order is not in your delivery list'; END IF;
  v_party := o->>'party_name'; v_order_no := o->>'order_no';
  k := nullif(upper(regexp_replace(coalesce(o->>'vehicle_no',''), '[^A-Za-z0-9]', '', 'g')), '');

  -- Party pin: set it when the party has none or a driver's pin still waits for the office (PENDING), and the fix is good.
  SELECT cc.customer_code, cc.geo_lat, cc.geo_lng, cc.geo_status, cc.geo_by INTO c FROM public.lwb_customer_master cc
  WHERE lower(btrim(cc.customer_name)) = lower(btrim(v_party))
  ORDER BY cc.geo_lat IS NULL, cc.customer_code LIMIT 1;
  IF c.customer_code IS NOT NULL THEN
    v_open := c.geo_lat IS NULL OR (c.geo_status IS NOT DISTINCT FROM 'PENDING' AND NOT public.lwb_party_pin_by_sales(c.geo_by));
    IF v_open AND coalesce(p_accuracy, 0) <= 150 THEN
      UPDATE public.lwb_customer_master SET geo_lat = p_lat, geo_lng = p_lng, geo_set_at = now(),
             geo_acc = p_accuracy, geo_order_id = p_order_id
      WHERE customer_code = c.customer_code AND (geo_lat IS NULL OR geo_status = 'PENDING');
      v_pin := FOUND;
    ELSIF NOT v_open THEN
      v_far := round(public.lwb_geo_m(p_lat, p_lng, c.geo_lat, c.geo_lng));
      IF v_far <= 500 THEN v_far := NULL; END IF;
    END IF;
  END IF;

  INSERT INTO public.lwb_driver_reached (order_id, driver_id, at, lat, lng, accuracy_m, party_name, vehicle_key, pinned, far_m)
  VALUES (p_order_id, auth.uid(), now(), p_lat, p_lng, p_accuracy, v_party, k, v_pin, v_far)
  ON CONFLICT (order_id) DO UPDATE SET at = now(), lat = EXCLUDED.lat, lng = EXCLUDED.lng, accuracy_m = EXCLUDED.accuracy_m,
    pinned = public.lwb_driver_reached.pinned OR EXCLUDED.pinned, far_m = EXCLUDED.far_m;

  -- Trip event for Reports > Deliveries (only if GPS did not see it today).
  IF k IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_gps_events e WHERE e.vehicle_key = k AND e.kind = 'REACHED_PARTY'
       AND e.order_no = v_order_no AND e.at >= ((now() AT TIME ZONE 'Asia/Kolkata')::date::timestamp AT TIME ZONE 'Asia/Kolkata')) THEN
    SELECT * INTO s FROM public.lwb_gps_vstate WHERE vehicle_key = k;
    v_round := CASE WHEN s.phase = 'out' THEN s.round_from END;
    INSERT INTO public.lwb_gps_events (vehicle_key, at, kind, order_no, party_name, minutes, round_from, lat, lng, source)
    VALUES (k, now(), 'REACHED_PARTY', v_order_no, v_party,
            CASE WHEN v_round IS NOT NULL THEN round(extract(epoch FROM (now() - v_round)) / 60) END, v_round, p_lat, p_lng, 'driver');
    PERFORM public.lwb_gps_bell('GPS_REACHED', '📍 ' || coalesce(k, 'Driver') || ' reached ' || v_party,
      coalesce(v_order_no, '') || ' · ' || v_party || ' · driver tapped Reached at ' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM')
      || CASE WHEN v_pin THEN ' · party location saved' WHEN v_far IS NOT NULL THEN ' · ' || v_far || ' m away from the party pin' ELSE '' END);
  END IF;
  RETURN jsonb_build_object('ok', true, 'pinned', v_pin, 'far_m', v_far, 'at', now());
END $function$;
REVOKE ALL ON FUNCTION public.lwb_driver_reached(uuid, double precision, double precision, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_driver_reached(uuid, double precision, double precision, numeric) TO authenticated;

-- Shop photo + landmark: fill empty fields; while the pin waits (PENDING) the new capture replaces the old one.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_shop_save(p_order_id uuid, p_photo text, p_landmark text, p_photo2 text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_party text; v_lm text := nullif(btrim(coalesce(p_landmark, '')), ''); n int;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Only the driver can save the shop'; END IF;
  IF (p_photo IS NOT NULL AND p_photo !~ ('^' || auth.uid()::text || '/trip-[0-9]{1,18}/shop-[a-z0-9]{6,20}\.jpg$'))
     OR (p_photo2 IS NOT NULL AND p_photo2 !~ ('^' || auth.uid()::text || '/trip-[0-9]{1,18}/shop-[a-z0-9]{6,20}\.jpg$')) THEN
    RAISE EXCEPTION 'Wrong photo';
  END IF;
  IF length(v_lm) > 120 THEN RAISE EXCEPTION 'Landmark: up to 120 letters'; END IF;
  IF p_photo IS NULL AND p_photo2 IS NULL AND v_lm IS NULL THEN RETURN jsonb_build_object('ok', true, 'saved', 0); END IF;
  SELECT o.customer_name INTO v_party FROM public.lwb_dtrip d JOIN public.orders o ON o.id = p_order_id
   WHERE d.driver_id = auth.uid() AND d.status IN ('READY', 'STARTED', 'RETURNING') AND p_order_id = ANY (d.stops) LIMIT 1;
  IF v_party IS NULL THEN RAISE EXCEPTION 'This order is not on your trip'; END IF;
  UPDATE public.lwb_customer_master c
     SET shop_photo  = CASE WHEN c.geo_status = 'PENDING' THEN coalesce(p_photo, c.shop_photo) ELSE coalesce(c.shop_photo, p_photo) END,
         shop_photo2 = CASE WHEN c.geo_status = 'PENDING' THEN coalesce(p_photo2, c.shop_photo2) ELSE coalesce(c.shop_photo2, p_photo2) END,
         landmark    = CASE WHEN c.geo_status = 'PENDING' THEN coalesce(v_lm, c.landmark) ELSE coalesce(c.landmark, v_lm) END
   WHERE lower(btrim(c.customer_name)) = lower(btrim(v_party))
     AND (c.geo_status = 'PENDING'
          OR (c.shop_photo IS NULL AND p_photo IS NOT NULL) OR (c.shop_photo2 IS NULL AND p_photo2 IS NOT NULL) OR (c.landmark IS NULL AND v_lm IS NOT NULL));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'saved', n);
END $function$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_shop_save(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_shop_save(uuid, text, text, text) TO authenticated;

-- Driver: stops of the open trip whose party location is missing or not confirmed yet.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_loc_todo()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(jsonb_agg(o.id), '[]'::jsonb)
  FROM public.lwb_dtrip d CROSS JOIN LATERAL unnest(d.stops) x(id) JOIN public.orders o ON o.id = x.id
  WHERE d.driver_id = auth.uid() AND d.status IN ('READY', 'STARTED', 'RETURNING')
    AND public.lwb_dtrip_role(auth.uid()) = 'driver'
    AND NOT EXISTS (SELECT 1 FROM public.lwb_customer_master c
                    WHERE lower(btrim(c.customer_name)) = lower(btrim(o.customer_name))
                      AND c.geo_lat IS NOT NULL
                      AND (c.geo_status IS DISTINCT FROM 'PENDING' OR public.lwb_party_pin_by_sales(c.geo_by)))
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_loc_todo() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_loc_todo() TO authenticated;

-- Office: parties whose salesman-saved location waits for a check, newest first.
CREATE OR REPLACE FUNCTION public.lwb_party_loc_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_party_pin_can(true) THEN RAISE EXCEPTION 'Admin or Sales Head only'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', c.id, 'code', c.customer_code, 'party', c.customer_name, 'city', c.city, 'area', c.area,
      'address', c.billing_address, 'mobile', c.mobile,
      'lat', c.geo_lat, 'lng', c.geo_lng, 'acc', c.geo_acc, 'at', c.geo_set_at,
      'by', coalesce(dp.full_name, lg.by_name), 'by_sales', public.lwb_party_pin_by_sales(c.geo_by), 'order_no', o.order_no,
      'landmark', c.landmark, 'shop_photo', c.shop_photo, 'shop_photo2', c.shop_photo2,
      'godown_m', (SELECT round(public.lwb_geo_m(c.geo_lat, c.geo_lng, (g->>'lat')::double precision, (g->>'lng')::double precision))
                   FROM (SELECT public.lwb_dtrip_godown() g) z WHERE g->>'lat' IS NOT NULL)
    ) ORDER BY c.geo_set_at DESC NULLS LAST)
    FROM public.lwb_customer_master c
    LEFT JOIN public.user_profiles dp ON dp.id = c.geo_by
    LEFT JOIN public.orders o ON o.id = c.geo_order_id
    LEFT JOIN LATERAL (SELECT up.full_name AS by_name FROM public.lwb_party_pin_log l
                       LEFT JOIN public.user_profiles up ON up.id = l.by_id
                       WHERE l.customer_id = c.id AND l.how IN ('DRIVER', 'SYSTEM') ORDER BY l.at DESC LIMIT 1) lg ON true
    WHERE c.geo_status = 'PENDING' AND c.geo_lat IS NOT NULL AND c.merged_into IS NULL
      AND NOT public.lwb_party_pin_by_driver(c.geo_by, c.geo_status)), '[]'::jsonb);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_loc_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_loc_list() TO authenticated;

-- Confirm (permanent) or Reject (pin, shop photos and landmark cleared; the next driver captures them again).
CREATE OR REPLACE FUNCTION public.lwb_party_loc_decide(p_id uuid, p_ok boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v public.lwb_customer_master%ROWTYPE; v_to text;
BEGIN
  IF NOT public.lwb_party_pin_can(true) THEN RAISE EXCEPTION 'Admin or Sales Head only'; END IF;
  SELECT * INTO v FROM public.lwb_customer_master WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Party not found'; END IF;
  IF v.geo_status IS DISTINCT FROM 'PENDING' OR v.geo_lat IS NULL THEN
    RAISE EXCEPTION 'Already checked: this location is not waiting any more';
  END IF;
  IF coalesce(p_ok, false) THEN
    UPDATE public.lwb_customer_master SET geo_status = 'CONFIRMED', geo_ok_by = auth.uid(), geo_ok_at = now() WHERE id = p_id;
  ELSE
    UPDATE public.lwb_customer_master
       SET geo_lat = NULL, geo_lng = NULL, geo_set_at = NULL, shop_photo = NULL, shop_photo2 = NULL, landmark = NULL
     WHERE id = p_id;
  END IF;
  UPDATE public.erp_notifications SET is_read = true
   WHERE notification_type = 'PARTY_LOC_CHECK' AND ref_id = p_id::text AND NOT is_read;
  -- Rejected: it is back in the salesman's list; he gets a task and a message with the reason (lwb_party_shop_task_setup.sql).
  IF NOT coalesce(p_ok, false) THEN
    BEGIN
      v_to := public.lwb_party_shop_redo_task(p_id, p_note);
    EXCEPTION WHEN undefined_function THEN NULL;   -- that file is applied after this one
    END;
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', CASE WHEN p_ok THEN 'CONFIRMED' ELSE 'REJECTED' END, 'party', v.customer_name, 'to', v_to);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_loc_decide(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_loc_decide(uuid, boolean, text) TO authenticated;

-- Party locations sheet (lwb_driver_trip_v2_setup.sql) + geo_status per party.
CREATE OR REPLACE FUNCTION public.lwb_party_pins()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_party_pin_can(false) THEN RAISE EXCEPTION 'Admin, Sales Head or Godown Manager only'; END IF;
  RETURN jsonb_build_object(
    'can_edit', public.lwb_party_pin_can(true),
    'godown', public.lwb_dtrip_godown(),
    'parties', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'party', c.customer_name, 'city', c.city, 'area', c.area, 'address', c.billing_address,
        'lat', c.geo_lat, 'lng', c.geo_lng, 'set_at', c.geo_set_at, 'geo_status', c.geo_status,
        'how', lg.how, 'by', lg.by_name,
        'orders_30d', (SELECT count(*) FROM public.orders o WHERE lower(btrim(o.customer_name)) = lower(btrim(c.customer_name))
                         AND o.order_date > current_date - 30),
        'far', (SELECT jsonb_build_object('lat', r.lat, 'lng', r.lng, 'at', r.at, 'far_m', r.far_m, 'driver', dp.full_name)
                FROM public.lwb_driver_reached r LEFT JOIN public.user_profiles dp ON dp.id = r.driver_id
                WHERE lower(btrim(r.party_name)) = lower(btrim(c.customer_name)) AND r.far_m IS NOT NULL
                  AND c.geo_lat IS NOT NULL AND r.at > coalesce(c.geo_set_at, '-infinity'::timestamptz)
                ORDER BY r.at DESC LIMIT 1)
      ) ORDER BY c.customer_name)
      FROM public.lwb_customer_master c
      LEFT JOIN LATERAL (SELECT l.how, up.full_name AS by_name FROM public.lwb_party_pin_log l
                         LEFT JOIN public.user_profiles up ON up.id = l.by_id
                         WHERE l.customer_id = c.id ORDER BY l.at DESC LIMIT 1) lg ON true
      WHERE coalesce(c.is_active, true) AND c.merged_into IS NULL), '[]'::jsonb));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_pins() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_pins() TO authenticated;

-- Backfill (Mohit): every pin a driver saved so far waits for a check too. Driver pin = last pin log DRIVER / SYSTEM,
-- (if the pin log has no row: a 📍 Reached that pinned it, or a delivery report of that party within 2 minutes of the pin (the delivery
-- trigger pinned it before the pin log existed)). Other pins were set by the office: CONFIRMED. No bells for these;
-- they show in the popup and on Approvals. Only rows with no status yet, so a re-run changes nothing.
WITH src AS (
  SELECT c.id,
    lg.by_id AS log_by, lg.how AS log_how,
    (SELECT r.driver_id FROM public.lwb_driver_reached r WHERE r.pinned AND lower(btrim(r.party_name)) = lower(btrim(c.customer_name))
     ORDER BY r.at DESC LIMIT 1) AS rch_by,
    (SELECT r.order_id FROM public.lwb_driver_reached r WHERE r.pinned AND lower(btrim(r.party_name)) = lower(btrim(c.customer_name))
     ORDER BY r.at DESC LIMIT 1) AS rch_order,
    (SELECT jsonb_build_object('by', e.driver_user_id, 'order', e.order_id) FROM public.lwb_trip_events e JOIN public.orders o ON o.id = e.order_id
     WHERE e.event = 'DELIVERY_REPORT' AND lower(btrim(o.customer_name)) = lower(btrim(c.customer_name))
       AND c.geo_set_at IS NOT NULL AND abs(extract(epoch FROM (e.at - c.geo_set_at))) <= 120
     ORDER BY abs(extract(epoch FROM (e.at - c.geo_set_at))) LIMIT 1) AS dlv
  FROM public.lwb_customer_master c
  LEFT JOIN LATERAL (SELECT l.how, l.by_id FROM public.lwb_party_pin_log l WHERE l.customer_id = c.id ORDER BY l.at DESC, l.id DESC LIMIT 1) lg ON true
  WHERE c.geo_lat IS NOT NULL AND c.geo_status IS NULL
), d AS (
  SELECT s.*, CASE WHEN s.log_how IS NOT NULL THEN s.log_how IN ('DRIVER', 'SYSTEM')
                   ELSE s.rch_by IS NOT NULL OR s.dlv IS NOT NULL END AS drv
  FROM src s
)
UPDATE public.lwb_customer_master c
   SET geo_status = CASE WHEN d.drv THEN 'PENDING' ELSE 'CONFIRMED' END,
       geo_by = CASE WHEN d.drv THEN coalesce(d.log_by, d.rch_by, (d.dlv->>'by')::uuid) END,
       geo_order_id = CASE WHEN d.drv THEN coalesce(d.rch_order, (d.dlv->>'order')::uuid) END
  FROM d
 WHERE c.id = d.id;

-- Unread "Shop location to confirm" bells of driver pins: nothing to do any more.
UPDATE public.erp_notifications n SET is_read = true
  FROM public.lwb_customer_master c
 WHERE n.notification_type = 'PARTY_LOC_CHECK' AND NOT n.is_read AND n.ref_id = c.id::text
   AND c.geo_lat IS NOT NULL AND public.lwb_party_pin_by_driver(c.geo_by, c.geo_status);

COMMIT;
NOTIFY pgrst, 'reload schema';

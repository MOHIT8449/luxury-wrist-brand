-- LUXURY WRIST BRAND ERP — SHOP LOCATION + PHOTO TASK FOR SALESMEN (Mohit, voice, 22 Dec 2026)
--
-- Mohit: give the sales team a task for every party with no location or no shop photo. The salesman goes to the shop,
-- pins his current location and takes a photo of the shop / godown, so the driver never has to save the location
-- (Reached) and gets the way straight to the shop.
--
--   * Pending party = active, not merged, not the cash-sale party, with no location OR no shop photo.
--   * Each salesman sees and saves only his own parties (lwb_party_salesman). Admin / Sales Head see all and can save too.
--   * lwb_party_shop_save: phone GPS (100 m or better, not at the godown) + photo + optional landmark. Only what is
--     missing is asked. A salesman's location is PENDING until Sales Head / Admin confirm it (same popup as drivers'
--     pins, lwb_party_loc_confirm_setup.sql); Admin / Sales Head's own is confirmed at once.
--   * One task per salesman (auto_key PARTY_SHOP), closes by itself when his list is empty. NOT given by this file:
--     Admin / Sales Head press "Give task" on party-shops.html.
--   * Photo: private bucket lwb-delivery-pod, <user id>/party-<party id>/front-*.jpg, saved as shop_photo2 (shop front).
--   * A driver may open the shop photos of the parties on his open trip (before: only photos he took himself).
--
--   * A driver's location does not count (Mohit, 22 Dec 2026): the party stays in the salesman's list and his location
--     + photo replace the driver's. Until then the driver still uses his own pin.
--
--   * A party with no salesman is its Sales Head's (own task and list). A party that only picks up from the godown (every
--     PO Self Pickup) is not in the list; at its first delivery PO its owner gets a task for that shop (22 Dec 2026).
--   * A shop that is rejected or sent back (Mohit, 22 Dec 2026): its salesman gets one task for that shop with the reason
--     (auto_key PARTY_SHOP_REDO:<party id>, due in 2 days). It closes by itself when the shop is saved again.
--
--   * Godown pickup (Mohit, 24 Dec 2026): Admin / Sales Head mark parties that only collect from our godown (lwb_party_shop_pickup_setup.sql).
--     pickup_only + pickup_at (when) + pickup_by (who). Marked = not in the list, whatever its old POs say; a delivery
--     decided AFTER the mark puts it back with the first-delivery task. A PO with no transport yet does not.
--
-- Run after lwb_task_management_setup.sql and lwb_party_loc_confirm_setup.sql. Safe to run again.
-- Nothing in orders, stock, payments, ledgers or Tally changes.
SET lock_timeout = '20s';
BEGIN;

-- Only when missing: ALTER TABLE waits for every reader, and a database copy made it time out (22 Dec 2026).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lwb_tasks' AND column_name = 'auto_key') THEN
    ALTER TABLE public.lwb_tasks ADD COLUMN auto_key text;
  END IF;
  -- Ticked on the New Party form: only picks up from our godown (no location needed until its first delivery).
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lwb_customer_master' AND column_name = 'pickup_only') THEN
    ALTER TABLE public.lwb_customer_master ADD COLUMN pickup_only boolean;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lwb_customer_master' AND column_name = 'pickup_at') THEN
    ALTER TABLE public.lwb_customer_master ADD COLUMN pickup_at timestamptz, ADD COLUMN pickup_by uuid;
  END IF;
END $$;

-- Every way of ticking it (New Party, Party Master, Shop Location + Photo) keeps who and when; unticked = both empty.
CREATE OR REPLACE FUNCTION public.lwb_party_pickup_stamp_trg()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $fn$
BEGIN
  IF coalesce(NEW.pickup_only, false) THEN NEW.pickup_at := now(); NEW.pickup_by := auth.uid();
  ELSE NEW.pickup_at := NULL; NEW.pickup_by := NULL; END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_pickup_stamp_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_party_pickup_stamp ON public.lwb_customer_master;
CREATE TRIGGER trg_lwb_party_pickup_stamp BEFORE UPDATE OF pickup_only ON public.lwb_customer_master
  FOR EACH ROW WHEN (coalesce(OLD.pickup_only, false) IS DISTINCT FROM coalesce(NEW.pickup_only, false))
  EXECUTE FUNCTION public.lwb_party_pickup_stamp_trg();

-- One row per save (who, when, what).
CREATE TABLE IF NOT EXISTS public.lwb_party_shop_fills (
  id bigserial PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES public.lwb_customer_master(id) ON DELETE CASCADE,
  lat double precision,
  lng double precision,
  accuracy_m numeric,
  photo text,
  landmark text,
  filled_by uuid DEFAULT auth.uid(),
  filled_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_party_shop_fills_by_idx ON public.lwb_party_shop_fills (filled_by, filled_at DESC);
CREATE INDEX IF NOT EXISTS lwb_party_shop_fills_party_idx ON public.lwb_party_shop_fills (customer_id);
ALTER TABLE public.lwb_party_shop_fills ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_party_shop_fills FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_party_shop_fills_id_seq FROM PUBLIC, anon, authenticated;

-- Every party of the drive with its owner and what is missing. Owner = the party's active salesman; no salesman = the
-- Sales Head who makes this party's POs (most POs, then the latest); no PO by a Sales Head = the Sales Head of most
-- salesmen (Mohit, 22 Dec 2026). A party whose every PO is Self Pickup needs no location: left out until it gets a delivery.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_base()
RETURNS TABLE(customer_id uuid, customer_code text, customer_name text, city text, area text, address text, mobile text,
  need_loc boolean, need_photo boolean, waiting boolean, owner_id uuid, owner_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH po AS MATERIALIZED (
    SELECT lower(btrim(o.customer_name)) AS party, o.created_by, o.order_date, o.created_at, btrim(coalesce(o.transportation, '')) <> '' AS named,
      split_part(btrim(coalesce(o.transportation, '')), ' |', 1) = 'SELF PICKUP' AS pickup
    FROM public.orders o WHERE lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled')
  ), pick AS (SELECT x.party FROM po x GROUP BY 1 HAVING bool_and(x.pickup)
  ), heads AS (SELECT h.id, coalesce(nullif(btrim(h.full_name), ''), 'Sales Head') AS name FROM public.user_profiles h WHERE h.active = true AND lower(btrim(h.role)) = 'manager'
  ), po_head AS (
    SELECT DISTINCT ON (y.party) y.party, y.created_by AS id
    FROM (SELECT x.party, x.created_by, count(*) AS n, max(x.order_date) AS d FROM po x JOIN heads h ON h.id = x.created_by GROUP BY 1, 2) y
    ORDER BY y.party, y.n DESC, y.d DESC NULLS LAST
  ), main_head AS (
    SELECT h.id FROM heads h LEFT JOIN public.lwb_salesmen s ON s.head_id = h.id GROUP BY h.id, h.name ORDER BY count(s.user_id) DESC, h.name LIMIT 1
  )
  SELECT m.id, m.customer_code::text, m.customer_name::text, m.city::text, m.area::text, m.billing_address::text, m.mobile::text,
    m.geo_lat IS NULL OR dr.pin, (m.shop_photo IS NULL AND m.shop_photo2 IS NULL) OR (m.geo_lat IS NOT NULL AND dr.pin),
    m.geo_lat IS NOT NULL AND m.geo_status IS NOT DISTINCT FROM 'PENDING' AND NOT dr.pin,
    coalesce(p.id, hd.id), CASE WHEN p.id IS NOT NULL THEN coalesce(nullif(btrim(p.full_name), ''), 'Salesman') ELSE hd.name END
  FROM public.lwb_customer_master m
  CROSS JOIN LATERAL (SELECT public.lwb_party_pin_by_driver(m.geo_by, m.geo_status) AS pin) dr
  LEFT JOIN public.lwb_party_salesman a ON a.customer_id = m.id
  LEFT JOIN public.user_profiles p ON p.id = a.salesman_id AND p.active = true AND lower(btrim(p.role)) IN ('sales', 'salesman')
  LEFT JOIN po_head ph ON ph.party = lower(btrim(m.customer_name))
  LEFT JOIN heads hd ON p.id IS NULL AND hd.id = coalesce(ph.id, (SELECT mh.id FROM main_head mh))
  WHERE coalesce(m.is_active, true) AND m.merged_into IS NULL AND NOT coalesce(m.is_cash_sale, false)
    AND NOT (m.geo_lat IS NULL AND EXISTS (SELECT 1 FROM pick k WHERE k.party = lower(btrim(m.customer_name))))
    -- marked Godown pickup and something still missing: out, until a delivery decided after the mark
    AND NOT (coalesce(m.pickup_only, false) AND (m.geo_lat IS NULL OR dr.pin OR (m.shop_photo IS NULL AND m.shop_photo2 IS NULL))
      AND NOT EXISTS (SELECT 1 FROM po d WHERE d.party = lower(btrim(m.customer_name)) AND NOT d.pickup AND d.named
        AND d.created_at > coalesce(m.pickup_at, '-infinity'::timestamptz)))
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_shop_base() FROM PUBLIC, anon, authenticated;

-- My pending list. Salesman: own parties. Admin / Sales Head / helper: every party.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_pending()
RETURNS TABLE(customer_id uuid, customer_code text, customer_name text, city text, area text, address text, mobile text,
  need_loc boolean, need_photo boolean, owner_id uuid, owner_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_party_shop_role(auth.uid());
BEGIN
  IF v_role NOT IN ('admin', 'manager', 'helper', 'sales', 'salesman') THEN RETURN; END IF;
  RETURN QUERY SELECT b.customer_id, b.customer_code, b.customer_name, b.city, b.area, b.address, b.mobile,
      b.need_loc, b.need_photo, b.owner_id, b.owner_name
    FROM public.lwb_party_shop_base() b
    WHERE (b.need_loc OR b.need_photo) AND (v_role IN ('admin', 'manager', 'helper') OR b.owner_id = auth.uid())
    ORDER BY b.owner_name NULLS LAST, b.area NULLS LAST, b.customer_name;
END $fn$;

CREATE OR REPLACE FUNCTION public.lwb_party_shop_pending_count()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT count(*)::int FROM public.lwb_party_shop_pending() $fn$;

-- Close the tasks whose list is now empty (DONE, note, bell to the giver).
CREATE OR REPLACE FUNCTION public.lwb_party_shop_tasks_close()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t record; n integer := 0;
BEGIN
  FOR t IN SELECT * FROM public.lwb_tasks WHERE auto_key = 'PARTY_SHOP' AND status IN ('OPEN', 'IN_PROGRESS') FOR UPDATE LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.lwb_party_shop_base() b WHERE b.owner_id = t.assigned_to AND (b.need_loc OR b.need_photo));
    UPDATE public.lwb_tasks SET status = 'DONE', done_at = now(), closed_by = t.assigned_to, closed_by_name = t.assigned_to_name,
      last_activity_at = now(), update_count = update_count + 1 WHERE id = t.id;
    INSERT INTO public.lwb_task_updates (task_id, body, by_user, by_name, status_after)
    VALUES (t.id, 'Marked done · no party is pending any more', t.assigned_to, t.assigned_to_name, 'DONE');
    UPDATE public.erp_notifications SET is_read = true
     WHERE is_read = false AND notification_type LIKE 'TASK\_%' AND message LIKE 'TSK-' || t.id || ' %';
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
    SELECT t.assigned_by, left('Task done: ' || t.title, 150),
      left('TSK-' || t.id || ' · ' || t.title || ' · ' || coalesce(t.assigned_to_name, 'Staff') || ' has no party without location and photo any more.', 600), 'TASK_DONE'
    WHERE t.assigned_by IS DISTINCT FROM t.assigned_to;
    n := n + 1;
  END LOOP;
  -- Shops sent back: the party moved to another salesman -> the task goes along; saved again -> done.
  UPDATE public.lwb_tasks k SET assigned_to = b.owner_id, assigned_to_name = b.owner_name, last_activity_at = now()
    FROM public.lwb_party_shop_base() b
   WHERE k.auto_key = 'PARTY_SHOP_REDO:' || b.customer_id AND k.status IN ('OPEN', 'IN_PROGRESS') AND b.owner_id IS NOT NULL AND k.assigned_to <> b.owner_id;
  FOR t IN SELECT * FROM public.lwb_tasks WHERE auto_key LIKE 'PARTY\_SHOP\_REDO:%' AND status IN ('OPEN', 'IN_PROGRESS') FOR UPDATE LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.lwb_party_shop_base() b WHERE b.customer_id::text = substr(t.auto_key, 17) AND (b.need_loc OR b.need_photo));
    UPDATE public.lwb_tasks SET status = 'DONE', done_at = now(), closed_by = t.assigned_to, closed_by_name = t.assigned_to_name,
      last_activity_at = now(), update_count = update_count + 1 WHERE id = t.id;
    INSERT INTO public.lwb_task_updates (task_id, body, by_user, by_name, status_after)
    VALUES (t.id, CASE WHEN EXISTS (SELECT 1 FROM public.lwb_party_shop_base() b WHERE b.customer_id::text = substr(t.auto_key, 17))
      THEN 'Marked done · the shop is saved again' ELSE 'Closed · no shop location is needed for this party now' END, t.assigned_to, t.assigned_to_name, 'DONE');
    UPDATE public.erp_notifications SET is_read = true
     WHERE NOT is_read AND ((notification_type = 'PARTY_SHOP_REDO' AND ref_id = substr(t.auto_key, 17))
        OR (notification_type LIKE 'TASK\_%' AND message LIKE 'TSK-' || t.id || ' %'));
    n := n + 1;
  END LOOP;
  RETURN n;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_shop_tasks_close() FROM PUBLIC, anon, authenticated;

-- One task for one shop to its owner (salesman, or Sales Head when it has none). Returns the owner's name (NULL = nobody).
CREATE OR REPLACE FUNCTION public.lwb_party_shop_one_task(p_customer uuid, p_title text, p_text text, p_bell text, p_by uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  b record; v_key text := 'PARTY_SHOP_REDO:' || p_customer; v_id bigint; v_by uuid; v_name text; v_role text;
  v_due date := public.lwb_task_today() + 2; v_title text;
BEGIN
  SELECT x.*, lower(btrim(p.role)) AS owner_role INTO b FROM public.lwb_party_shop_base() x JOIN public.user_profiles p ON p.id = x.owner_id
   WHERE x.customer_id = p_customer AND (x.need_loc OR x.need_photo);
  IF b.customer_id IS NULL THEN RETURN NULL; END IF;
  SELECT p.id, coalesce(nullif(btrim(p.full_name), ''), 'Office'), lower(btrim(p.role)) INTO v_by, v_name, v_role FROM public.user_profiles p
   WHERE p.id = p_by OR (p.active = true AND lower(btrim(p.role)) = 'admin') ORDER BY p.id IS NOT DISTINCT FROM p_by DESC, p.full_name LIMIT 1;
  v_title := left(p_title || ': ' || b.customer_name, 140);
  SELECT t.id INTO v_id FROM public.lwb_tasks t WHERE t.auto_key = v_key AND t.status IN ('OPEN', 'IN_PROGRESS') ORDER BY t.id DESC LIMIT 1 FOR UPDATE;
  IF v_id IS NOT NULL THEN
    UPDATE public.lwb_tasks SET title = '📍 ' || v_title, details = p_text, due_date = v_due, last_activity_at = now() WHERE id = v_id;
  ELSE
    INSERT INTO public.lwb_tasks (batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
      assigned_by, assigned_by_name, assigned_by_role, auto_key)
    VALUES (nextval('public.lwb_task_batch_seq'), '📍 ' || v_title, p_text, v_due, 'NORMAL', b.owner_id, b.owner_name, b.owner_role, v_by, v_name, v_role, v_key)
    RETURNING id INTO v_id;
  END IF;
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, ref_type, ref_id)
  VALUES (b.owner_id, v_title, left(CASE WHEN p_bell LIKE 'TASK%' THEN 'TSK-' || v_id || ' · ' ELSE '' END || p_text, 600), p_bell, 'party', p_customer::text);
  RETURN b.owner_name;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_shop_one_task(uuid, text, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- Rejected / sent back: task + message with the reason.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_redo_task(p_customer uuid, p_note text DEFAULT NULL)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT public.lwb_party_shop_one_task(p_customer, 'Save the shop again', 'The location and photo of ' || c.customer_name || ' were not accepted'
    || coalesce('. Reason: ' || left(nullif(btrim(coalesce(p_note, '')), ''), 300), '') || '. Go to the shop and save them again.', 'PARTY_SHOP_REDO', auth.uid())
  FROM public.lwb_customer_master c WHERE c.id = p_customer
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_shop_redo_task(uuid, text) FROM PUBLIC, anon, authenticated;

-- First delivery to a party that only picked up from the godown until now: its owner gets the task for that shop.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_first_delivery_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r record; v_party text := lower(btrim(NEW.customer_name)); v_was boolean := false; v_blank boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_was := split_part(btrim(coalesce(OLD.transportation, '')), ' |', 1) = 'SELF PICKUP'; v_blank := btrim(coalesce(OLD.transportation, '')) = '';
  END IF;
  -- Marked Godown pickup: only a delivery decided after the mark counts, not its old POs.
  IF btrim(coalesce(NEW.transportation, '')) <> '' AND (TG_OP = 'INSERT' OR v_was OR v_blank) THEN
    FOR r IN SELECT c.id, c.customer_name, c.pickup_at FROM public.lwb_customer_master c
      WHERE lower(btrim(c.customer_name)) = v_party AND c.merged_into IS NULL AND c.pickup_only AND c.pickup_at IS NOT NULL LOOP
      IF NEW.created_at <= r.pickup_at THEN   -- an older PO that is changed to a delivery now: it counts too
        CONTINUE WHEN TG_OP = 'INSERT';
        UPDATE public.lwb_customer_master SET pickup_at = NEW.created_at - interval '1 second' WHERE id = r.id;
      END IF;
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.orders o WHERE o.id <> NEW.id AND lower(btrim(o.customer_name)) = v_party AND o.created_at > r.pickup_at
        AND lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled') AND split_part(btrim(coalesce(o.transportation, '')), ' |', 1) NOT IN ('SELF PICKUP', ''));
      PERFORM public.lwb_party_shop_one_task(r.id, 'Save shop location + photo', r.customer_name || ' was marked Godown pickup. '
        || coalesce(NEW.order_no, 'This PO') || ' is a delivery: go to the shop, pin the location and take the photo.', 'TASK_NEW', coalesce(auth.uid(), NEW.created_by));
    END LOOP;
  END IF;
  IF EXISTS (SELECT 1 FROM public.orders o WHERE o.id <> NEW.id AND lower(btrim(o.customer_name)) = v_party
       AND lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled') AND split_part(btrim(coalesce(o.transportation, '')), ' |', 1) <> 'SELF PICKUP')
     OR NOT (v_was OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id <> NEW.id AND lower(btrim(o.customer_name)) = v_party
       AND lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled'))
       OR EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE lower(btrim(c.customer_name)) = v_party AND c.pickup_only)) THEN RETURN NULL; END IF;
  FOR r IN SELECT c.id, c.customer_name FROM public.lwb_customer_master c WHERE lower(btrim(c.customer_name)) = v_party AND c.merged_into IS NULL AND c.geo_lat IS NULL
    AND NOT (coalesce(c.pickup_only, false) AND c.pickup_at IS NOT NULL) LOOP
    PERFORM public.lwb_party_shop_one_task(r.id, 'Save shop location + photo', r.customer_name || ' picked up from the godown until now. '
      || coalesce(NEW.order_no, 'This PO') || ' is its first delivery: go to the shop, pin the location and take the photo.', 'TASK_NEW', coalesce(auth.uid(), NEW.created_by));
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;   -- a task never stops a PO
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_shop_first_delivery_trg() FROM PUBLIC, anon, authenticated;
DO $$ BEGIN   -- only when missing: no lock on orders when the file runs again
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_lwb_party_shop_first_delivery' AND tgrelid = 'public.orders'::regclass) THEN
    CREATE TRIGGER trg_lwb_party_shop_first_delivery AFTER INSERT OR UPDATE OF transportation ON public.orders
      FOR EACH ROW WHEN (split_part(btrim(coalesce(NEW.transportation, '')), ' |', 1) <> 'SELF PICKUP' AND lower(btrim(coalesce(NEW.status, ''))) NOT IN ('cancelled', 'canceled'))
      EXECUTE FUNCTION public.lwb_party_shop_first_delivery_trg();
  END IF;
END $$;

-- May this login save this party? (own party / Admin / Sales Head / helper = page ticked in Manage Users, lwb_party_loc_confirm_setup.sql)
CREATE OR REPLACE FUNCTION public.lwb_party_shop_can(p_customer uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE public.lwb_party_shop_role(auth.uid()) WHEN 'admin' THEN true WHEN 'manager' THEN true WHEN 'helper' THEN true
    WHEN 'sales' THEN x.mine WHEN 'salesman' THEN x.mine ELSE false END
  FROM (SELECT EXISTS (SELECT 1 FROM public.lwb_party_salesman a WHERE a.customer_id = p_customer AND a.salesman_id = auth.uid()) AS mine) x
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_shop_can(uuid) FROM PUBLIC, anon, authenticated;

-- Save one shop: what is missing is a must (location and / or photo), landmark optional.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_save(p_customer_id uuid, p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL, p_accuracy numeric DEFAULT NULL, p_photo text DEFAULT NULL, p_landmark text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  m public.lwb_customer_master%ROWTYPE;
  v_lm text := nullif(btrim(coalesce(p_landmark, '')), '');
  v_loc boolean; v_pic boolean; g jsonb;
BEGIN
  IF public.lwb_party_shop_role(auth.uid()) NOT IN ('admin', 'manager', 'helper', 'sales', 'salesman') THEN
    RAISE EXCEPTION 'Only Admin, Sales Head or Salesman can save a shop';
  END IF;
  IF NOT public.lwb_party_shop_can(p_customer_id) THEN RAISE EXCEPTION 'Party not found in your list'; END IF;
  SELECT * INTO m FROM public.lwb_customer_master WHERE id = p_customer_id FOR UPDATE;
  IF m.id IS NULL OR NOT coalesce(m.is_active, true) OR m.merged_into IS NOT NULL THEN RAISE EXCEPTION 'Party not found in your list'; END IF;
  v_loc := m.geo_lat IS NULL OR public.lwb_party_pin_by_driver(m.geo_by, m.geo_status);   -- a driver's pin is replaced
  v_pic := (m.shop_photo IS NULL AND m.shop_photo2 IS NULL) OR (m.geo_lat IS NOT NULL AND v_loc);
  IF NOT v_loc AND NOT v_pic THEN RAISE EXCEPTION 'Location and photo of % are already saved', m.customer_name; END IF;
  IF length(v_lm) > 120 THEN RAISE EXCEPTION 'Landmark: up to 120 letters'; END IF;

  IF v_loc THEN
    IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180
       OR (abs(p_lat) < 0.001 AND abs(p_lng) < 0.001) THEN
      RAISE EXCEPTION 'Pin the shop location first';
    END IF;
    IF p_accuracy IS NULL OR p_accuracy > 100 THEN
      RAISE EXCEPTION 'GPS is not exact enough (100 m or better is needed). Stand outside the shop and pin again.';
    END IF;
    g := public.lwb_dtrip_godown();
    IF g->>'lat' IS NOT NULL AND public.lwb_geo_m(p_lat, p_lng, (g->>'lat')::double precision, (g->>'lng')::double precision)
         <= coalesce((g->>'radius_m')::int, 300) THEN
      RAISE EXCEPTION 'You are at our godown. Save the location when you are at the shop.';
    END IF;
  END IF;
  IF v_pic THEN
    IF p_photo IS NULL THEN RAISE EXCEPTION 'Take a photo of the shop first'; END IF;
    IF p_photo !~ ('^' || auth.uid()::text || '/party-' || m.id::text || '/front-[a-z0-9]{6,20}\.jpg$') THEN RAISE EXCEPTION 'Wrong photo'; END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'lwb-delivery-pod' AND o.name = p_photo) THEN
      RAISE EXCEPTION 'The photo was not uploaded. Take it again';
    END IF;
  END IF;

  UPDATE public.lwb_customer_master
     SET shop_photo2 = CASE WHEN v_pic THEN p_photo ELSE shop_photo2 END, landmark = coalesce(v_lm, landmark)
   WHERE id = m.id;
  IF v_loc THEN   -- its own update: only a real location change goes through the pin triggers (status, log, bell)
    UPDATE public.lwb_customer_master SET geo_lat = p_lat, geo_lng = p_lng, geo_set_at = now(), geo_acc = p_accuracy, geo_order_id = NULL
     WHERE id = m.id;
  END IF;
  INSERT INTO public.lwb_party_shop_fills (customer_id, lat, lng, accuracy_m, photo, landmark, filled_by)
  VALUES (m.id, CASE WHEN v_loc THEN p_lat END, CASE WHEN v_loc THEN p_lng END, CASE WHEN v_loc THEN p_accuracy END,
          CASE WHEN v_pic THEN p_photo END, v_lm, auth.uid());
  BEGIN
    PERFORM public.lwb_party_shop_tasks_close();
  EXCEPTION WHEN OTHERS THEN NULL;   -- a task never stops a save
  END;
  RETURN jsonb_build_object('ok', true, 'party', m.customer_name,
    'status', (SELECT c.geo_status FROM public.lwb_customer_master c WHERE c.id = m.id),
    'pending', public.lwb_party_shop_pending_count());
END $fn$;

-- A driver's save, a party made inactive / merged or moved to another salesman may also finish a task.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_after_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.lwb_tasks WHERE (auto_key = 'PARTY_SHOP' OR auto_key LIKE 'PARTY\_SHOP\_REDO:%') AND status IN ('OPEN', 'IN_PROGRESS')) THEN
    PERFORM public.lwb_party_shop_tasks_close();
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;   -- a task never stops a party save
END $fn$;
DROP TRIGGER IF EXISTS trg_lwb_party_shop_done ON public.lwb_customer_master;
CREATE TRIGGER trg_lwb_party_shop_done AFTER UPDATE OF is_active, merged_into, geo_lat, shop_photo, shop_photo2, pickup_only, pickup_at ON public.lwb_customer_master
  FOR EACH STATEMENT EXECUTE FUNCTION public.lwb_party_shop_after_change();
DROP TRIGGER IF EXISTS trg_lwb_party_shop_done_ps ON public.lwb_party_salesman;
CREATE TRIGGER trg_lwb_party_shop_done_ps AFTER INSERT OR UPDATE OR DELETE ON public.lwb_party_salesman
  FOR EACH STATEMENT EXECUTE FUNCTION public.lwb_party_shop_after_change();

-- Give the task: one per salesman with pending parties. A salesman with an open one is skipped. Due = a week from today.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_tasks_give(p_due date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_due date := coalesce(p_due, public.lwb_task_today() + 7);
  v_batch bigint; v_by_name text; v_given integer := 0; v_skip integer := 0; v_id bigint; v_title text;
  u record;
BEGIN
  IF v_role NOT IN ('admin', 'manager') THEN RAISE EXCEPTION 'Admin or Sales Head required'; END IF;
  IF v_due < public.lwb_task_today() THEN RAISE EXCEPTION 'Due date cannot be before today'; END IF;
  SELECT coalesce(nullif(btrim(p.full_name), ''), 'Admin') INTO v_by_name FROM public.user_profiles p WHERE p.id = auth.uid();
  PERFORM pg_advisory_xact_lock(hashtextextended('lwb_party_shop_tasks_give', 0));   -- two people pressing together: one task each
  v_batch := nextval('public.lwb_task_batch_seq');
  FOR u IN
    SELECT p.id, coalesce(nullif(btrim(p.full_name), ''), 'Salesman') AS name, lower(btrim(p.role)) AS role, count(*)::int AS n
    FROM public.lwb_party_shop_base() b JOIN public.user_profiles p ON p.id = b.owner_id
    WHERE b.need_loc OR b.need_photo GROUP BY 1, 2, 3 ORDER BY 2
  LOOP
    IF EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.auto_key = 'PARTY_SHOP' AND t.assigned_to = u.id AND t.status IN ('OPEN', 'IN_PROGRESS')) THEN
      v_skip := v_skip + 1; CONTINUE;
    END IF;
    v_title := '📍 Save shop location + photo of ' || u.n || CASE WHEN u.n = 1 THEN ' party' ELSE ' parties' END;
    INSERT INTO public.lwb_tasks (batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
      assigned_by, assigned_by_name, assigned_by_role, auto_key)
    VALUES (v_batch, v_title,
      CASE WHEN u.role = 'manager' THEN u.n || ' parties with no salesman have no location or no shop photo.' ELSE u.n || ' of your parties have no location or no shop photo.' END
        || ' Go to the shop, open "📍 Shop Location + Photo" on your phone, '
        || 'pin the location at the shop or godown door, take the photo and press Save. The party leaves the list. '
        || 'This task closes by itself when the list is empty.',
      v_due, 'NORMAL', u.id, u.name, u.role, auth.uid(), v_by_name, v_role, 'PARTY_SHOP')
    RETURNING id INTO v_id;
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
    VALUES (u.id, left('New task: ' || v_title, 150),
      left('TSK-' || v_id || ' · ' || v_title || ' · Due ' || to_char(v_due, 'DD Mon YYYY') || ' · by ' || v_by_name
        || ' (' || public.lwb_task_role_label(v_role) || '). Open Shop Location + Photo at each shop.', 600), 'TASK_NEW');
    v_given := v_given + 1;
  END LOOP;
  RETURN jsonb_build_object('given', v_given, 'skipped', v_skip);
END $fn$;

-- Progress: Admin / Sales Head = one row per salesman + one for parties with no salesman; a salesman = his own row.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_progress()
RETURNS TABLE(person_id uuid, person_name text, total integer, pending integer, no_loc integer, no_photo integer,
  to_confirm integer, done_today integer, task_id bigint, task_status text, task_due date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_party_shop_role(auth.uid());
BEGIN
  IF v_role NOT IN ('admin', 'manager', 'helper', 'sales', 'salesman') THEN RETURN; END IF;
  RETURN QUERY
  WITH b AS (
    SELECT x.owner_id, x.owner_name, count(*)::int AS total, count(*) FILTER (WHERE x.need_loc OR x.need_photo)::int AS pending,
      count(*) FILTER (WHERE x.need_loc)::int AS no_loc, count(*) FILTER (WHERE x.need_photo)::int AS no_photo,
      count(*) FILTER (WHERE x.waiting)::int AS to_confirm,
      count(*) FILTER (WHERE NOT x.need_loc AND NOT x.need_photo AND EXISTS (SELECT 1 FROM public.lwb_party_shop_fills f
        WHERE f.customer_id = x.customer_id AND (f.filled_at AT TIME ZONE 'Asia/Kolkata')::date = public.lwb_task_today()))::int AS done_today
    FROM public.lwb_party_shop_base() x
    WHERE v_role IN ('admin', 'manager', 'helper') OR x.owner_id = auth.uid()
    GROUP BY 1, 2
  ), tk AS (
    SELECT DISTINCT ON (t.assigned_to) t.assigned_to, t.id, t.status, t.due_date FROM public.lwb_tasks t
    WHERE t.auto_key = 'PARTY_SHOP' ORDER BY t.assigned_to, (t.status IN ('OPEN', 'IN_PROGRESS')) DESC, t.id DESC
  )
  SELECT b.owner_id, b.owner_name || CASE WHEN EXISTS (SELECT 1 FROM public.user_profiles h WHERE h.id = b.owner_id AND lower(btrim(h.role)) = 'manager') THEN ' (Sales Head)' ELSE '' END,
    b.total, b.pending, b.no_loc, b.no_photo, b.to_confirm, b.done_today, tk.id, tk.status::text, tk.due_date
  FROM b LEFT JOIN tk ON tk.assigned_to = b.owner_id
  ORDER BY b.owner_id IS NULL, b.pending DESC, b.owner_name;
END $fn$;

-- Photo upload: <my user id>/party-<party id>/front-*.jpg, only for a party this login may save.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_can_upload(p_name text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF auth.uid() IS NULL OR p_name !~ ('^' || auth.uid()::text || '/party-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/front-[a-z0-9]{6,20}\.jpg$') THEN RETURN false; END IF;
  IF coalesce(public.lwb_party_shop_can(substr(split_part(p_name, '/', 2), 7)::uuid), false) THEN RETURN true; END IF;
  -- Accounts or another login that may add a party (PO Entry) also sends the photo of the party just added (it has no salesman).
  RETURN EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE c.id = substr(split_part(p_name, '/', 2), 7)::uuid AND c.created_at > now() - interval '1 hour'
    AND c.geo_lat IS NULL AND c.shop_photo2 IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.lwb_party_salesman a WHERE a.customer_id = c.id)) AND public.lwb_po_entry_user();
END $fn$;

-- Driver: shop photos of the parties on his open trip, whoever took them.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_can_see_shop(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT public.lwb_dtrip_role(auth.uid()) IS NOT DISTINCT FROM 'driver' AND EXISTS (
    SELECT 1 FROM public.lwb_customer_master c
    JOIN public.orders o ON lower(btrim(o.customer_name)) = lower(btrim(c.customer_name))
    JOIN public.lwb_dtrip d ON o.id = ANY (d.stops)
    WHERE p_name IN (c.shop_photo, c.shop_photo2) AND d.driver_id = auth.uid() AND d.status IN ('READY', 'STARTED', 'RETURNING'))
$fn$;

DROP POLICY IF EXISTS lwb_party_shop_photo_upload ON storage.objects;
CREATE POLICY lwb_party_shop_photo_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'lwb-delivery-pod' AND storage.filename(name) LIKE 'front-%' AND public.lwb_party_shop_can_upload(name));
DROP POLICY IF EXISTS lwb_dtrip_shop_photo_read ON storage.objects;
CREATE POLICY lwb_dtrip_shop_photo_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'lwb-delivery-pod' AND (storage.filename(name) LIKE 'front-%' OR storage.filename(name) LIKE 'shop-%')
         AND public.lwb_dtrip_can_see_shop(name));

REVOKE ALL ON FUNCTION public.lwb_party_shop_pending(), public.lwb_party_shop_pending_count(),
  public.lwb_party_shop_save(uuid, double precision, double precision, numeric, text, text), public.lwb_party_shop_tasks_give(date),
  public.lwb_party_shop_progress(), public.lwb_party_shop_can_upload(text), public.lwb_dtrip_can_see_shop(text),
  public.lwb_party_shop_after_change() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_shop_pending(), public.lwb_party_shop_pending_count(),
  public.lwb_party_shop_save(uuid, double precision, double precision, numeric, text, text), public.lwb_party_shop_tasks_give(date),
  public.lwb_party_shop_progress(), public.lwb_party_shop_can_upload(text), public.lwb_dtrip_can_see_shop(text) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

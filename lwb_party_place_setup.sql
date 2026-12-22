-- LUXURY WRIST BRAND ERP: SHOP LOCATION + PHOTO WITH THE PARTY (New Party form and Party Master)
--
-- Mohit (voice, 22 Dec 2026): a new party gets its shop location and photo when it is made. What is not filled then becomes a
-- task by itself: the party's salesman, or the Sales Head when it has none. Party Master shows and saves the same location and
-- photo (lwb_customer_master.geo_lat / geo_lng / shop_photo2 / landmark, the columns Shop Location + Photo fills).
--
-- 1. lwb_party_place_save(party, place, new): saves what is given, after the party is made. place = {lat, lng, acc, how, photo, landmark, pickup_only}
--    how GPS = the phone at the shop (100 m or better); MAP = picked on the map or a Google Maps link.
--    new = true: called right after adding a party (whoever may add it); returns who got the task for what is missing.
--    new = false: Party Master edit, Admin only; also changes a saved location / photo.
-- 2. lwb_party_shop_new_tasks(parties): Bulk add / Excel. One party of a person = a task for that shop; more = his Shop Location list as one task.
-- A salesman's location waits for the Sales Head to confirm, as before (trigger lwb_party_geo_status_trg).
--
-- Run after lwb_party_shop_saved_setup.sql. Safe to run again. Nothing in orders, stock, payments, ledgers or Tally changes.
SET lock_timeout = '20s';
BEGIN;

DO $$ BEGIN   -- only when missing: ALTER TABLE waits for every reader
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lwb_customer_master' AND column_name = 'pickup_only') THEN
    ALTER TABLE public.lwb_customer_master ADD COLUMN pickup_only boolean;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.lwb_party_place_save(p_id uuid, p_place jsonb, p_new boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  m public.lwb_customer_master%ROWTYPE;
  v_lat double precision := (p_place->>'lat')::double precision; v_lng double precision := (p_place->>'lng')::double precision;
  v_acc numeric := (p_place->>'acc')::numeric; v_photo text := nullif(btrim(coalesce(p_place->>'photo', '')), '');
  v_lm text := nullif(btrim(coalesce(p_place->>'landmark', '')), ''); v_pick boolean := (p_place->>'pickup_only')::boolean;
  v_loc boolean; g jsonb; v_to text;
BEGIN
  SELECT * INTO m FROM public.lwb_customer_master WHERE id = p_id FOR UPDATE;
  IF m.id IS NULL OR m.merged_into IS NOT NULL THEN RAISE EXCEPTION 'Party not found'; END IF;
  IF p_new THEN
    IF NOT (coalesce(public.lwb_party_shop_can(p_id), false) OR (public.lwb_po_entry_user()
         AND NOT EXISTS (SELECT 1 FROM public.lwb_party_salesman a WHERE a.customer_id = p_id)))
       OR m.created_at < now() - interval '1 hour' OR m.geo_lat IS NOT NULL OR m.shop_photo2 IS NOT NULL THEN
      RAISE EXCEPTION 'This party is already saved. Open Shop Location + Photo to add its location.';
    END IF;
  ELSIF NOT public.lwb_party_master_admin() THEN RAISE EXCEPTION 'Only Admin can save the Party Master';
  END IF;

  v_loc := public.lwb_check_party_geo(v_lat, v_lng);
  IF v_loc THEN
    IF p_place->>'how' IS DISTINCT FROM 'MAP' AND (v_acc IS NULL OR v_acc > 100) THEN
      RAISE EXCEPTION 'GPS is not exact enough (100 m or better is needed). Stand outside the shop, or pick the shop on the map.';
    END IF;
    g := public.lwb_dtrip_godown();
    IF g->>'lat' IS NOT NULL AND public.lwb_geo_m(v_lat, v_lng, (g->>'lat')::double precision, (g->>'lng')::double precision)
         <= coalesce((g->>'radius_m')::int, 300) THEN
      RAISE EXCEPTION 'This location is our godown. Pick the shop on the map or paste its Google Maps link.';
    END IF;
  END IF;
  IF v_photo IS NOT NULL THEN
    IF v_photo !~ ('^' || auth.uid()::text || '/party-' || m.id::text || '/front-[a-z0-9]{6,20}\.jpg$') THEN RAISE EXCEPTION 'Wrong photo'; END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'lwb-delivery-pod' AND o.name = v_photo) THEN
      RAISE EXCEPTION 'The photo was not uploaded. Add it again';
    END IF;
  END IF;
  IF length(v_lm) > 120 THEN RAISE EXCEPTION 'Landmark: up to 120 letters'; END IF;

  UPDATE public.lwb_customer_master SET shop_photo2 = coalesce(v_photo, shop_photo2), pickup_only = coalesce(v_pick, pickup_only),
    landmark = CASE WHEN p_place ? 'landmark' THEN v_lm ELSE landmark END WHERE id = m.id;
  IF v_loc THEN   -- its own update: the pin triggers set the status, the log and the bell
    UPDATE public.lwb_customer_master SET geo_lat = v_lat, geo_lng = v_lng, geo_set_at = now(),
      geo_acc = CASE WHEN p_place->>'how' = 'MAP' THEN NULL ELSE v_acc END, geo_order_id = NULL WHERE id = m.id;
  END IF;
  IF v_loc OR v_photo IS NOT NULL THEN
    INSERT INTO public.lwb_party_shop_fills (customer_id, lat, lng, accuracy_m, photo, landmark, filled_by)
    VALUES (m.id, CASE WHEN v_loc THEN v_lat END, CASE WHEN v_loc THEN v_lng END,
      CASE WHEN v_loc AND p_place->>'how' IS DISTINCT FROM 'MAP' THEN v_acc END, v_photo, v_lm, auth.uid());
  END IF;
  IF p_new THEN
    BEGIN v_to := public.lwb_party_shop_new_task(m.id); EXCEPTION WHEN OTHERS THEN v_to := NULL; END;   -- a task never stops a party
  END IF;
  RETURN jsonb_build_object('ok', true, 'party', m.customer_name, 'to', v_to,
    'status', (SELECT c.geo_status FROM public.lwb_customer_master c WHERE c.id = m.id));
END $fn$;

-- The task of one new party for what is still missing. Nothing missing, or pickup only = no task (NULL).
CREATE OR REPLACE FUNCTION public.lwb_party_shop_new_task(p_id uuid)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT public.lwb_party_shop_one_task(b.customer_id,
    'Save shop ' || CASE WHEN b.need_loc AND b.need_photo THEN 'location + photo' WHEN b.need_loc THEN 'location' ELSE 'photo' END,
    b.customer_name || ' is a new party with no shop ' || CASE WHEN b.need_loc AND b.need_photo THEN 'location and photo' WHEN b.need_loc THEN 'location' ELSE 'photo' END
      || '. Go to the shop and save it on Shop Location + Photo. This task closes by itself.', 'TASK_NEW', auth.uid())
  FROM public.lwb_party_shop_base() b WHERE b.customer_id = p_id AND (b.need_loc OR b.need_photo)
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_party_shop_new_tasks(p_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  u record; v_name text; v_role text := public.lwb_task_my_role(); v_id bigint; v_title text; v_due date := public.lwb_task_today() + 7; n integer := 0;
BEGIN
  IF v_role NOT IN ('admin', 'manager') THEN RAISE EXCEPTION 'Admin or Sales Head required'; END IF;
  SELECT coalesce(nullif(btrim(p.full_name), ''), 'Admin') INTO v_name FROM public.user_profiles p WHERE p.id = auth.uid();
  PERFORM pg_advisory_xact_lock(hashtextextended('lwb_party_shop_tasks_give', 0));
  FOR u IN
    WITH b AS MATERIALIZED (SELECT * FROM public.lwb_party_shop_base() x WHERE (x.need_loc OR x.need_photo) AND x.owner_id IS NOT NULL)
    SELECT p.id, coalesce(nullif(btrim(p.full_name), ''), 'Salesman') AS name, lower(btrim(p.role)) AS role, count(*)::int AS total,
      count(*) FILTER (WHERE b.customer_id = ANY (p_ids))::int AS fresh, (array_agg(b.customer_id) FILTER (WHERE b.customer_id = ANY (p_ids)))[1] AS one
    FROM b JOIN public.user_profiles p ON p.id = b.owner_id GROUP BY 1, 2, 3 HAVING bool_or(b.customer_id = ANY (p_ids))
  LOOP
    IF u.fresh = 1 THEN PERFORM public.lwb_party_shop_new_task(u.one); n := n + 1; CONTINUE; END IF;
    SELECT t.id INTO v_id FROM public.lwb_tasks t WHERE t.auto_key = 'PARTY_SHOP' AND t.assigned_to = u.id AND t.status IN ('OPEN', 'IN_PROGRESS') ORDER BY t.id DESC LIMIT 1;
    v_title := '📍 Save shop location + photo of ' || u.total || ' parties';
    IF v_id IS NOT NULL THEN   -- his list is open already: the new parties are in it, the count goes up
      UPDATE public.lwb_tasks SET title = v_title, last_activity_at = now() WHERE id = v_id;
    ELSE
      INSERT INTO public.lwb_tasks (batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
        assigned_by, assigned_by_name, assigned_by_role, auto_key)
      VALUES (nextval('public.lwb_task_batch_seq'), v_title, u.total || ' parties have no location or no shop photo (' || u.fresh || ' new). Go to the shop, open '
          || '"📍 Shop Location + Photo" on your phone, pin the location, take the photo and press Save. This task closes by itself when the list is empty.',
        v_due, 'NORMAL', u.id, u.name, u.role, auth.uid(), v_name, v_role, 'PARTY_SHOP') RETURNING id INTO v_id;
    END IF;
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
    VALUES (u.id, left(u.fresh || ' new parties: shop location + photo', 150),
      'TSK-' || v_id || ' · ' || u.fresh || ' new parties need a shop location and photo. Open Shop Location + Photo at each shop.', 'TASK_NEW');
    n := n + 1;
  END LOOP;
  RETURN n;
END $fn$;

REVOKE ALL ON FUNCTION public.lwb_party_shop_new_task(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_party_place_save(uuid, jsonb, boolean), public.lwb_party_shop_new_tasks(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_place_save(uuid, jsonb, boolean), public.lwb_party_shop_new_tasks(uuid[]) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

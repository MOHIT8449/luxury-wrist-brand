-- LUXURY WRIST BRAND ERP — SAVED SHOPS LIST (Mohit, 22 Dec 2026)
--
-- Mohit: after a salesman saves a shop's location and photo, nobody can see where it went, who sent it and whether it is
-- confirmed. party-shops.html > Saved shops: photo, map, who / when and the status of every saved shop.
--   * WAITING = Sales Head / Admin must confirm · CONFIRMED (by whom, when) · REJECTED = removed, to be saved again (reason).
--   * A driver's location is not in this list (Mohit, 22 Dec 2026): that shop is still to be saved by the salesman.
--   * Admin / Sales Head see every shop. A salesman sees his own parties and their photos.
--
--   * Undo (Mohit, 22 Dec 2026): lwb_party_loc_undo puts a confirmed shop back to WAITING; then Confirm or Reject as usual.
--     Nothing is deleted by Undo itself. Admin / Sales Head only.
--   * Send back (Mohit, 22 Dec 2026): lwb_party_loc_send_back removes a wrong location + photo, also a confirmed one, in one
--     step; the shop is back in the salesman's Pending list and he gets a task with the reason. Admin / Sales Head only.
--
-- Run after lwb_party_shop_task_setup.sql. Safe to run again. Changes no order, stock, payment or Tally data.
SET lock_timeout = '20s';
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_party_shop_saved()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_party_shop_role(auth.uid()); g jsonb := public.lwb_dtrip_godown();
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin', 'manager', 'helper', 'sales', 'salesman') THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(to_jsonb(z) ORDER BY (z.status = 'WAITING') DESC, z.at DESC NULLS LAST)
    FROM (
      SELECT c.id, c.customer_code AS code, c.customer_name AS party, c.city, c.area, c.billing_address AS address,
        b.owner_id, b.owner_name,
        NOT b.need_loc AND NOT b.need_photo AS done,   -- same rules as the Done / Done today numbers (lwb_party_shop_progress)
        NOT b.need_loc AND NOT b.need_photo AND EXISTS (SELECT 1 FROM public.lwb_party_shop_fills t
          WHERE t.customer_id = c.id AND (t.filled_at AT TIME ZONE 'Asia/Kolkata')::date = public.lwb_task_today()) AS today,
        CASE WHEN b.need_loc THEN 'REJECTED' WHEN c.geo_status IS NOT DISTINCT FROM 'PENDING' THEN 'WAITING' ELSE 'CONFIRMED' END AS status,
        CASE WHEN b.need_loc THEN f.lat ELSE c.geo_lat END AS lat, CASE WHEN b.need_loc THEN f.lng ELSE c.geo_lng END AS lng,
        CASE WHEN b.need_loc THEN f.accuracy_m ELSE c.geo_acc END AS acc,
        CASE WHEN b.need_loc THEN f.landmark ELSE c.landmark END AS landmark,
        CASE WHEN NOT b.need_loc THEN c.shop_photo END AS shop_photo, CASE WHEN b.need_loc THEN f.photo ELSE c.shop_photo2 END AS shop_photo2,
        CASE WHEN b.need_loc OR c.geo_set_at IS NULL THEN f.filled_at ELSE greatest(c.geo_set_at, f.filled_at) END AS at,
        nullif(btrim(coalesce(sv.full_name, '')), '') AS by,
        public.lwb_party_pin_by_sales(sv.id) AS by_sales,
        CASE WHEN NOT b.need_loc THEN nullif(btrim(coalesce(ok.full_name, '')), '') END AS ok_by,
        CASE WHEN NOT b.need_loc THEN c.geo_ok_at END AS ok_at,
        CASE WHEN b.need_loc THEN (SELECT substring(n.message FROM 'Reason: (.*)\. Go to the shop') FROM public.erp_notifications n
          WHERE n.notification_type = 'PARTY_SHOP_REDO' AND n.ref_id = c.id::text ORDER BY n.id DESC LIMIT 1) END AS reason,
        CASE WHEN g->>'lat' IS NOT NULL THEN round(public.lwb_geo_m(CASE WHEN b.need_loc THEN f.lat ELSE c.geo_lat END, CASE WHEN b.need_loc THEN f.lng ELSE c.geo_lng END,
          (g->>'lat')::double precision, (g->>'lng')::double precision)) END AS godown_m
      FROM public.lwb_party_shop_base() b
      JOIN public.lwb_customer_master c ON c.id = b.customer_id
      LEFT JOIN LATERAL (SELECT x.* FROM public.lwb_party_shop_fills x WHERE x.customer_id = c.id
                         ORDER BY (x.lat IS NOT NULL) DESC, x.id DESC LIMIT 1) f ON true
      LEFT JOIN public.user_profiles sv ON sv.id = coalesce(CASE WHEN NOT b.need_loc THEN c.geo_by END, f.filled_by, c.geo_ok_by)
      LEFT JOIN public.user_profiles ok ON ok.id = c.geo_ok_by
      WHERE (NOT b.need_loc OR f.lat IS NOT NULL)
        AND (v_role IN ('admin', 'manager', 'helper') OR b.owner_id = auth.uid())
    ) z), '[]'::jsonb);
END $fn$;

-- Undo a confirmed location: back to WAITING, so it can be checked again (Confirm or Reject).
CREATE OR REPLACE FUNCTION public.lwb_party_loc_undo(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v public.lwb_customer_master%ROWTYPE;
BEGIN
  IF NOT public.lwb_party_pin_can(true) THEN RAISE EXCEPTION 'Admin or Sales Head only'; END IF;
  SELECT * INTO v FROM public.lwb_customer_master WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Party not found'; END IF;
  IF v.geo_lat IS NULL OR v.geo_status IS NOT DISTINCT FROM 'PENDING' THEN RAISE EXCEPTION 'This location is not confirmed'; END IF;
  UPDATE public.lwb_customer_master SET geo_status = 'PENDING', geo_ok_by = NULL, geo_ok_at = NULL,
    geo_by = coalesce(geo_by, (SELECT f.filled_by FROM public.lwb_party_shop_fills f WHERE f.customer_id = p_id AND f.lat IS NOT NULL ORDER BY f.id DESC LIMIT 1), geo_ok_by, auth.uid())
   WHERE id = p_id;
  RETURN jsonb_build_object('ok', true, 'party', v.customer_name);
END $fn$;

-- Send a wrong shop back to its salesman (confirmed or waiting): same as Undo + Reject, in one step.
CREATE OR REPLACE FUNCTION public.lwb_party_loc_send_back(p_id uuid, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_party_pin_can(true) THEN RAISE EXCEPTION 'Admin or Sales Head only'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE c.id = p_id AND c.geo_lat IS NULL) THEN
    RAISE EXCEPTION 'This shop is already back in the Pending list';
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE c.id = p_id AND c.geo_status IS DISTINCT FROM 'PENDING') THEN
    PERFORM public.lwb_party_loc_undo(p_id);
  END IF;
  RETURN public.lwb_party_loc_decide(p_id, false, p_note);
END $fn$;

-- Salesman: may open the shop photos of his own parties (saved or rejected). Helper: of every party. Admin / Sales Head already can.
CREATE OR REPLACE FUNCTION public.lwb_party_shop_can_see(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT public.lwb_task_my_role() IN ('sales', 'salesman') AND EXISTS (
    SELECT 1 FROM public.lwb_party_salesman a JOIN public.lwb_customer_master c ON c.id = a.customer_id
    WHERE a.salesman_id = auth.uid() AND (p_name IN (c.shop_photo, c.shop_photo2)
      OR EXISTS (SELECT 1 FROM public.lwb_party_shop_fills f WHERE f.customer_id = c.id AND f.photo = p_name)))
  OR public.lwb_party_shop_role(auth.uid()) = 'helper' AND (EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE p_name IN (c.shop_photo, c.shop_photo2))
    OR EXISTS (SELECT 1 FROM public.lwb_party_shop_fills f WHERE f.photo = p_name))
$fn$;
DROP POLICY IF EXISTS lwb_party_shop_photo_read ON storage.objects;
CREATE POLICY lwb_party_shop_photo_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'lwb-delivery-pod' AND (storage.filename(name) LIKE 'front-%' OR storage.filename(name) LIKE 'shop-%')
         AND public.lwb_party_shop_can_see(name));

REVOKE ALL ON FUNCTION public.lwb_party_shop_saved(), public.lwb_party_shop_can_see(text), public.lwb_party_loc_undo(uuid),
  public.lwb_party_loc_send_back(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_shop_saved(), public.lwb_party_shop_can_see(text), public.lwb_party_loc_undo(uuid),
  public.lwb_party_loc_send_back(uuid, text) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

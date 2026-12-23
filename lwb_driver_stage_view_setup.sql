-- LUXURY WRIST BRAND ERP — DRIVER SEES ONLY WHAT THE STAGE NEEDS (23 Dec 2026, Mohit, voice + sketch)
--
--   * Trip out for delivery: everything of its own stops (SKUs, payment, phone, location).
--   * Vehicle being loaded / waiting at the gate: only the SKUs to load (one total for the vehicle) + party and city.
--   * Next trip: only party and city. The details are held back here, not only hidden on the screen.
--   * Today total return = goods that came back from the party (expiry, damage, gasless, leakage ...), nothing else:
--     returns the office entered today on this driver's POs, and the driver's own return entries of today.
--   * Many parties on one trip: the office sets who gets the goods 1st, 2nd, 3rd (dispatch_assignments.drop_no, Transport
--     Allocation page); the driver's stops follow it. Not set = nearest party first, as before.
-- One new empty column and functions; no row or trip is changed by running this file. Needs lwb_driver_trip_v2_setup.sql, lwb_driver_today_setup.sql,
-- lwb_party_return_setup.sql. Safe to run again. (The Admin PO filter is put back by the apply workflow, as for every SQL file.)

BEGIN;

-- Delivery order inside the vehicle's trip: 1 = first delivery. Empty = not set by the office.
ALTER TABLE public.dispatch_assignments ADD COLUMN IF NOT EXISTS drop_no integer;

-- Stops of a trip: the office's order first, the rest nearest first from the last place (godown at the start).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_sort(p_ids uuid[])
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE g record; cur_lat double precision; cur_lng double precision; r record; out uuid[] := '{}'; left_ids uuid[];
BEGIN
  SELECT godown_lat, godown_lng INTO g FROM public.lwb_tracking_settings ORDER BY id LIMIT 1;
  cur_lat := g.godown_lat; cur_lng := g.godown_lng;
  FOR r IN SELECT x.id, p.lat, p.lng
           FROM unnest(p_ids) WITH ORDINALITY x(id, n)
           JOIN LATERAL (SELECT a.trip_id, a.drop_no FROM public.dispatch_assignments a WHERE a.order_id = x.id
                         ORDER BY a.created_at DESC NULLS LAST LIMIT 1) a ON a.drop_no IS NOT NULL
           JOIN public.orders o ON o.id = x.id
           LEFT JOIN LATERAL public.lwb_dtrip_party(o.customer_name) p ON true
           ORDER BY a.trip_id NULLS LAST, a.drop_no, x.n LOOP
    out := out || r.id;
    IF r.lat IS NOT NULL THEN cur_lat := r.lat; cur_lng := r.lng; END IF;
  END LOOP;
  LOOP
    SELECT x.id, p.lat, p.lng INTO r
    FROM unnest(p_ids) WITH ORDINALITY x(id, n) JOIN public.orders o ON o.id = x.id
    JOIN LATERAL public.lwb_dtrip_party(o.customer_name) p ON true
    WHERE p.lat IS NOT NULL AND NOT (x.id = ANY(out))
    ORDER BY CASE WHEN cur_lat IS NULL THEN x.n ELSE public.lwb_geo_m(cur_lat, cur_lng, p.lat, p.lng) END LIMIT 1;
    EXIT WHEN NOT FOUND;
    out := out || r.id; cur_lat := r.lat; cur_lng := r.lng;
  END LOOP;
  SELECT coalesce(array_agg(x.id ORDER BY x.n), '{}') INTO left_ids FROM unnest(p_ids) WITH ORDINALITY x(id, n) WHERE NOT (x.id = ANY(out));
  RETURN out || left_ids;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_sort(uuid[]) FROM PUBLIC, anon, authenticated;

-- Office: 1st, 2nd, 3rd delivery of one vehicle's trip, in the order of the list.
CREATE OR REPLACE FUNCTION public.lwb_trip_drops_set(p_orders uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE n int;
BEGIN
  IF NOT public.lwb_role_in(ARRAY['admin', 'manager', 'warehouse', 'transport']) THEN
    RAISE EXCEPTION 'Only Admin / Sales Head / Godown Manager / Transport set the delivery order';
  END IF;
  IF coalesce(cardinality(p_orders), 0) NOT BETWEEN 1 AND 60 OR array_position(p_orders, NULL) IS NOT NULL
     OR (SELECT count(DISTINCT x) FROM unnest(p_orders) x) <> cardinality(p_orders) THEN
    RAISE EXCEPTION 'Check the orders of this trip';
  END IF;
  IF (SELECT count(DISTINCT a.order_id) FROM public.dispatch_assignments a WHERE a.order_id = ANY (p_orders)) <> cardinality(p_orders) THEN
    RAISE EXCEPTION 'An order has no vehicle yet. Refresh and try again.';
  END IF;
  IF (SELECT count(DISTINCT coalesce(a.trip_id::text, upper(regexp_replace(coalesce(a.vehicle_no, ''), '[^A-Za-z0-9]', '', 'g'))))
      FROM public.dispatch_assignments a WHERE a.order_id = ANY (p_orders)) > 1 THEN
    RAISE EXCEPTION 'These orders are not on the same trip';
  END IF;
  UPDATE public.dispatch_assignments a SET drop_no = x.n::int
  FROM unnest(p_orders) WITH ORDINALITY x(id, n) WHERE a.order_id = x.id AND a.drop_no IS DISTINCT FROM x.n::int;
  GET DIAGNOSTICS n = ROW_COUNT;
  -- A vehicle waiting at the gate follows the new order at once. A trip already on the road keeps its list.
  UPDATE public.lwb_dtrip d SET stops = public.lwb_dtrip_sort(d.stops) WHERE d.status = 'READY' AND d.stops && p_orders;
  RETURN n;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_trip_drops_set(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_trip_drops_set(uuid[]) TO authenticated;

-- POs of this driver whose details he may not see yet: LOAD = being loaded / at the gate, NEXT = a later trip.
-- A PO that is not in this list (stop of the trip on the road, delivered, old) is open to him as before.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_held(p_driver uuid)
RETURNS TABLE(order_id uuid, stage text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_mob text; t public.lwb_dtrip%ROWTYPE;
BEGIN
  SELECT p.mobile INTO v_mob FROM public.user_profiles p WHERE p.id = p_driver AND p.active = true AND lower(btrim(p.role)) = 'driver';
  IF coalesce(v_mob, '') = '' THEN RETURN; END IF;
  SELECT * INTO t FROM public.lwb_dtrip d WHERE d.driver_id = p_driver AND d.status IN ('STARTED', 'RETURNING') LIMIT 1;
  RETURN QUERY
  WITH a AS (
    SELECT DISTINCT ON (o.id) o.id, lower(btrim(coalesce(o.status::text, ''))) AS st, x.loading_started_at,
      coalesce(x.assigned_at, x.created_at, now()) > now() - interval '10 days' AS recent
    FROM public.dispatch_assignments x JOIN public.orders o ON o.id = x.order_id
    WHERE public.lwb_driver_phone_matches(v_mob, x.driver_mobile)
      AND lower(btrim(coalesce(o.status::text, ''))) IN ('transport_allocated', 'loading')
    ORDER BY o.id, x.created_at DESC NULLS LAST
  ), q AS (
    SELECT a.id, a.recent AND (a.st = 'loading' OR a.loading_started_at IS NOT NULL) AS now_loading FROM a
    UNION SELECT p.order_id, true FROM public.lwb_dtrip_pending(v_mob) p)
  SELECT q.id, CASE WHEN t.id IS NULL AND bool_or(q.now_loading) THEN 'LOAD' ELSE 'NEXT' END
  FROM q WHERE t.id IS NULL OR NOT (q.id = ANY (t.stops)) GROUP BY q.id;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_held(uuid) FROM PUBLIC, anon, authenticated;

-- Driver's trip: before the gate OTP the stops carry no phone, address, map point or payment.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_my()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id bigint; v_last bigint; v jsonb;
BEGIN
  IF public.lwb_dtrip_role(auth.uid()) IS DISTINCT FROM 'driver' THEN RAISE EXCEPTION 'Driver login only'; END IF;
  v_id := public.lwb_dtrip_ensure(auth.uid());
  IF v_id IS NULL THEN
    SELECT d.id INTO v_last FROM public.lwb_dtrip d WHERE d.driver_id = auth.uid() AND d.status = 'CLOSED'
      AND d.closed_at > now() - interval '12 hours' ORDER BY d.closed_at DESC LIMIT 1;
  END IF;
  v := public.lwb_dtrip_json(v_id);
  IF v->>'status' = 'READY' THEN
    v := jsonb_set(v, '{stops}', (SELECT coalesce(jsonb_agg(s - ARRAY['address', 'lat', 'lng', 'mobile', 'value', 'landmark', 'shop_photo', 'shop_photo2', 'far_m'] ORDER BY n), '[]'::jsonb)
      FROM jsonb_array_elements(v->'stops') WITH ORDINALITY x(s, n)));
  END IF;
  RETURN jsonb_build_object('trip', v, 'last', public.lwb_dtrip_json(v_last), 'godown', public.lwb_dtrip_godown());
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_my() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_my() TO authenticated;

-- Today's POs (as in lwb_driver_today_setup.sql) + load = SKU total to load + returns = goods back from parties today.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_today()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_mob text; v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v jsonb; v_load jsonb; v_ret jsonb;
BEGIN
  SELECT p.mobile INTO v_mob FROM public.user_profiles p
  WHERE p.id = auth.uid() AND p.active = true AND lower(btrim(p.role)) = 'driver';
  IF NOT FOUND THEN RAISE EXCEPTION 'Driver login only'; END IF;
  IF coalesce(v_mob, '') = '' THEN RETURN jsonb_build_object('day', v_day, 'orders', '[]'::jsonb, 'load', '[]'::jsonb, 'returns', '[]'::jsonb); END IF;

  WITH mine AS (
    SELECT DISTINCT ON (o.id) o.id, o.order_no, o.customer_name, lower(btrim(coalesce(o.status::text, ''))) AS st,
           a.vehicle_no, a.loading_completed_at, a.loading_person, a.trip_id, a.drop_no
    FROM public.dispatch_assignments a JOIN public.orders o ON o.id = a.order_id
    WHERE public.lwb_driver_phone_matches(v_mob, a.driver_mobile)
      AND coalesce(a.assigned_at, a.created_at, now()) > now() - interval '10 days'
    ORDER BY o.id, a.created_at DESC NULLS LAST
  ), pend AS (SELECT x.order_id FROM public.lwb_dtrip_pending(v_mob) x),
  held AS (SELECT h.order_id, h.stage FROM public.lwb_dtrip_held(auth.uid()) h),
  x AS (
    SELECT m.*, d.delivery_status, d.reported_at, d.cash_reported, d.payment_mode, h.stage,
      (SELECT mk.marked_at FROM public.lwb_admin_order_marks mk WHERE mk.order_id = m.id AND mk.kind = 'DELIVERED'
         AND mk.mark_date = v_day LIMIT 1) AS office_at,
      CASE
        WHEN d.id IS NOT NULL AND (d.reported_at AT TIME ZONE 'Asia/Kolkata')::date = v_day THEN d.delivery_status
        WHEN d.id IS NULL AND EXISTS (SELECT 1 FROM public.lwb_admin_order_marks mk WHERE mk.order_id = m.id AND mk.kind = 'DELIVERED' AND mk.mark_date = v_day) THEN 'OFFICE'
        WHEN m.st IN ('transport_allocated', 'loading') THEN 'LOADING'
        WHEN m.id IN (SELECT order_id FROM pend) THEN 'PENDING'
      END AS state
    FROM mine m LEFT JOIN public.lwb_delivery_reports d ON d.order_id = m.id LEFT JOIN held h ON h.order_id = m.id
  )
  SELECT coalesce(jsonb_agg(CASE WHEN x.stage IS NOT NULL AND x.state IN ('LOADING', 'PENDING') THEN jsonb_build_object(
      'order_id', x.id, 'party', x.customer_name, 'state', x.state, 'stage', x.stage, 'trip', coalesce(x.trip_id::text, x.vehicle_no),
      'city', (SELECT p.city FROM public.lwb_dtrip_party(x.customer_name) p))
    ELSE jsonb_build_object(
      'order_id', x.id, 'order_no', x.order_no, 'party', x.customer_name, 'state', x.state,
      'vehicle_no', x.vehicle_no, 'loading_person', x.loading_person,
      'city', (SELECT p.city FROM public.lwb_dtrip_party(x.customer_name) p),
      'cases', coalesce((SELECT sum(coalesce(i.loaded_qty, 0)) FROM public.order_items i WHERE i.order_id = x.id), 0),
      'value', coalesce((SELECT round(sum(coalesce(i.loaded_qty, 0)::numeric * coalesce(i.rate, 0)::numeric)) FROM public.order_items i WHERE i.order_id = x.id), 0),
      'at', coalesce(x.reported_at, x.office_at, x.loading_completed_at),
      'cash', x.cash_reported, 'mode', x.payment_mode) END
    ORDER BY CASE x.state WHEN 'PENDING' THEN 0 WHEN 'LOADING' THEN 1 WHEN 'NOT_DELIVERED' THEN 2 ELSE 3 END,
             CASE WHEN x.stage IS NOT NULL THEN x.trip_id END NULLS LAST, CASE WHEN x.stage IS NOT NULL THEN x.drop_no END NULLS LAST,
             coalesce(x.reported_at, x.office_at, x.loading_completed_at) DESC NULLS LAST), '[]'::jsonb)
  INTO v FROM x WHERE x.state IS NOT NULL;

  SELECT coalesce(jsonb_agg(jsonb_build_object('sku', s.sku_name, 'cases', s.q) ORDER BY s.sku_name), '[]'::jsonb) INTO v_load
  FROM (SELECT i.sku_name, sum(CASE WHEN coalesce(i.loaded_qty, 0) > 0 THEN i.loaded_qty::numeric
                                    WHEN lower(btrim(coalesce(o.status::text, ''))) IN ('transport_allocated', 'loading') THEN coalesce(i.approved_qty, i.ordered_qty, 0)::numeric ELSE 0 END) AS q
        FROM public.lwb_dtrip_held(auth.uid()) h JOIN public.orders o ON o.id = h.order_id JOIN public.order_items i ON i.order_id = o.id
        WHERE h.stage = 'LOAD' GROUP BY i.sku_name) s WHERE s.q > 0;

  WITH mine AS (
    SELECT DISTINCT o.id, o.customer_name FROM public.dispatch_assignments a JOIN public.orders o ON o.id = a.order_id
    WHERE public.lwb_driver_phone_matches(v_mob, a.driver_mobile)
  ), r AS (
    SELECT p.order_id, m.customer_name, p.created_at AS at,
      (SELECT jsonb_agg(jsonb_build_object('sku', i.sku_name, 'cases', i.cases, 'pcs', i.pcs) ORDER BY i.sku_name) FROM public.lwb_party_return_items i WHERE i.return_id = p.id) AS items
    FROM public.lwb_party_returns p JOIN mine m ON m.id = p.order_id WHERE p.return_date = v_day AND p.cancelled_at IS NULL
    UNION ALL
    SELECT d.order_id, m.customer_name, d.created_at,
      (SELECT jsonb_agg(jsonb_build_object('sku', i.sku_name, 'cases', CASE WHEN i.uom = 'PCS' THEN 0 ELSE i.qty END, 'pcs', CASE WHEN i.uom = 'PCS' THEN i.qty ELSE 0 END,
                'reason', i.reason) ORDER BY i.sku_name) FROM public.lwb_driver_delivery_return_items i WHERE i.return_id = d.id)
    FROM public.lwb_driver_delivery_returns d JOIN mine m ON m.id = d.order_id
    WHERE d.driver_user_id = auth.uid() AND d.status <> 'REJECTED' AND (d.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_day
      -- the office made the credit note of the same PO today: count the goods once
      AND NOT EXISTS (SELECT 1 FROM public.lwb_party_returns p WHERE p.order_id = d.order_id AND p.return_date = v_day AND p.cancelled_at IS NULL))
  SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', r.order_id, 'party', r.customer_name, 'at', r.at, 'items', coalesce(r.items, '[]'::jsonb),
      'city', (SELECT p.city FROM public.lwb_dtrip_party(r.customer_name) p)) ORDER BY r.at DESC), '[]'::jsonb) INTO v_ret FROM r;
  RETURN jsonb_build_object('day', v_day, 'orders', v, 'load', v_load, 'returns', v_ret);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_today() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_today() TO authenticated;

-- One PO (tap): not before its trip is out.
CREATE OR REPLACE FUNCTION public.lwb_dtrip_order(p_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_mob text; v jsonb;
BEGIN
  SELECT p.mobile INTO v_mob FROM public.user_profiles p
  WHERE p.id = auth.uid() AND p.active = true AND lower(btrim(p.role)) = 'driver';
  IF NOT FOUND THEN RAISE EXCEPTION 'Driver login only'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.dispatch_assignments a WHERE a.order_id = p_order
                 AND public.lwb_driver_phone_matches(v_mob, a.driver_mobile)) THEN
    RAISE EXCEPTION 'This order is not assigned to you';
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_dtrip_held(auth.uid()) h WHERE h.order_id = p_order) THEN
    RAISE EXCEPTION 'The details open when this trip goes out for delivery';
  END IF;
  SELECT jsonb_build_object(
    'order_id', o.id, 'order_no', o.order_no, 'party', o.customer_name,
    'status', lower(btrim(coalesce(o.status::text, ''))),
    'address', pp.address, 'city', pp.city, 'mobile', pp.mobile, 'lat', pp.lat, 'lng', pp.lng,
    'vehicle_no', a.vehicle_no, 'loading_person', a.loading_person, 'loaded_from', a.loaded_from,
    'loaded_at', a.loading_completed_at,
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'sku', i.sku_name, 'ordered', i.ordered_qty, 'approved', i.approved_qty, 'loaded', i.loaded_qty,
        'value', round(coalesce(nullif(i.loaded_qty, 0), i.approved_qty, i.ordered_qty, 0)::numeric * coalesce(i.rate, 0)::numeric))
        ORDER BY i.sku_name) FROM public.order_items i WHERE i.order_id = o.id), '[]'::jsonb),
    'report', (SELECT jsonb_build_object('status', d.delivery_status, 'at', d.reported_at, 'cash', d.cash_reported,
                 'mode', d.payment_mode, 'received_by', d.received_by)
               FROM public.lwb_delivery_reports d WHERE d.order_id = o.id),
    'office_at', (SELECT max(mk.marked_at) FROM public.lwb_admin_order_marks mk WHERE mk.order_id = o.id AND mk.kind = 'DELIVERED'),
    'reached_at', (SELECT r.at FROM public.lwb_driver_reached r WHERE r.order_id = o.id))
  INTO v
  FROM public.orders o
  JOIN LATERAL (SELECT * FROM public.dispatch_assignments a WHERE a.order_id = o.id
                ORDER BY a.created_at DESC NULLS LAST LIMIT 1) a ON true
  LEFT JOIN LATERAL public.lwb_dtrip_party(o.customer_name) pp ON true
  WHERE o.id = p_order;
  RETURN v;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dtrip_order(uuid) TO authenticated;

-- Driver Delivery / POD page lists: same rule for the driver; the office sees what it saw before.
CREATE OR REPLACE FUNCTION public.lwb_driver_list_delivery_orders()
RETURNS SETOF jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text; v_mobile text; v_held uuid[] := '{}';
BEGIN
 SELECT lower(btrim(p.role)),p.mobile INTO v_role,v_mobile
 FROM public.user_profiles p
 WHERE p.id=auth.uid() AND p.active=true;
 IF v_role NOT IN ('driver','admin','manager','accounts') OR v_role IS NULL THEN
  RAISE EXCEPTION 'Active Driver / Manager / Accounts login required';
 END IF;
 IF v_role='driver' AND coalesce(v_mobile,'')='' THEN
  RAISE EXCEPTION 'Driver profile Mobile missing; Admin must map your Login Mobile';
 END IF;
 IF v_role='driver' THEN SELECT coalesce(array_agg(h.order_id),'{}') INTO v_held FROM public.lwb_dtrip_held(auth.uid()) h; END IF;
 RETURN QUERY
 SELECT jsonb_build_object(
   'order_id',o.id,'order_no',o.order_no,
   'order_date',o.order_date,'party_name',o.customer_name,
   'party_address',cm.billing_address,
   'party_city',cm.city,'party_state',cm.state,'party_pincode',cm.pincode,
   'order_status',o.status,
   'vehicle_no',a.vehicle_no,
   'driver_name',a.driver_name,'driver_mobile',a.driver_mobile,
   'loading_person',a.loading_person,
   'transport_name',a.transporter_name,
   'loaded_skus',COALESCE((
      SELECT jsonb_agg(
       jsonb_build_object('sku',i.sku_name,'cases',i.loaded_qty,'rate',i.rate)
       ORDER BY i.sku_name)
      FROM public.order_items i
      WHERE i.order_id=o.id AND coalesce(i.loaded_qty,0)>0
   ),'[]'::jsonb),
   'loaded_cases',coalesce((
      SELECT sum(i.loaded_qty) FROM public.order_items i
      WHERE i.order_id=o.id AND coalesce(i.loaded_qty,0)>0
   ),0),
   'loaded_goods_value',coalesce((
      SELECT sum(round(i.loaded_qty::numeric * coalesce(i.rate,0)::numeric,2))
      FROM public.order_items i WHERE i.order_id=o.id AND coalesce(i.loaded_qty,0)>0
   ),0),
   'report',CASE WHEN d.id IS NULL THEN NULL ELSE jsonb_build_object(
     'id',d.id,'delivery_status',d.delivery_status,
     'received_by',d.received_by,'pod_path',d.pod_path,
     'delivery_note',d.delivery_note,'cash_reported',d.cash_reported,
     'payment_mode',d.payment_mode,'payment_reference',d.payment_reference,
     'collection_review_status',d.collection_review_status,
     'reported_at',d.reported_at
   ) END
 ) || CASE WHEN d.id IS NULL AND o.id = ANY (v_held)
   THEN '{"party_address":null,"party_pincode":null,"loaded_skus":[],"loaded_cases":0,"loaded_goods_value":0,"held":true}'::jsonb ELSE '{}'::jsonb END
 FROM public.dispatch_assignments a
 JOIN public.orders o ON o.id=a.order_id
 LEFT JOIN public.lwb_delivery_reports d ON d.order_id=o.id
 LEFT JOIN LATERAL (
  SELECT c.billing_address,c.city,c.state,c.pincode
  FROM public.lwb_customer_master c
  WHERE lower(btrim(c.customer_name))=lower(btrim(o.customer_name))
  ORDER BY c.customer_code LIMIT 1
 ) cm ON true
 WHERE (o.status IN ('loaded','invoiced') OR d.id IS NOT NULL)
  AND (
   v_role IN ('admin','manager','accounts')
   OR public.lwb_driver_phone_matches(v_mobile,a.driver_mobile)
  )
 ORDER BY coalesce(d.reported_at,o.order_date) DESC
 LIMIT 300;
END $fn$;

CREATE OR REPLACE FUNCTION public.lwb_driver_list_assigned_orders()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
 WITH held AS MATERIALIZED (SELECT h.order_id FROM public.lwb_dtrip_held(auth.uid()) h WHERE h.stage = 'LOAD')
 SELECT COALESCE(
  jsonb_agg(
   jsonb_build_object(
    'order_id', o.id,
    'order_no', o.order_no,
    'party_name', o.customer_name,
    'order_status', o.status,
    'driver_name', a.driver_name,
    'driver_mobile', a.driver_mobile,
    'vehicle_no', a.vehicle_no,
    'loading_person', a.loading_person,
    'loading_pending', true,
    'planned_cases', (
      SELECT COALESCE(SUM(COALESCE(i.approved_qty, i.ordered_qty, 0)), 0)
      FROM public.order_items i
      WHERE i.order_id = o.id AND o.id IN (SELECT h.order_id FROM held h)
    ),
    'loaded_skus', (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object('sku', i.sku_name, 'cases', COALESCE(i.approved_qty, i.ordered_qty, 0))
          ORDER BY i.created_at
        ), '[]'::jsonb
      )
      FROM public.order_items i
      WHERE i.order_id = o.id AND o.id IN (SELECT h.order_id FROM held h)
    ),
    'report', NULL
   )
   ORDER BY a.assigned_at DESC
  ), '[]'::jsonb
 )
 FROM public.dispatch_assignments a
 JOIN public.orders o ON o.id = a.order_id
 JOIN public.user_profiles p ON p.id = auth.uid()
 WHERE p.active = true
 AND lower(btrim(p.role)) = 'driver'
 AND public.lwb_driver_phone_matches(p.mobile, a.driver_mobile)
 AND o.status IN ('transport_allocated', 'loading')
$fn$;

COMMIT;
NOTIFY pgrst, 'reload schema';

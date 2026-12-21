-- LUXURY WRIST BRAND ERP — LOAD THE VEHICLE NOW, PICK THE DRIVER LATER (21 Dec 2026, Mohit, voice)
--
-- More vehicles than drivers (about 5 drivers). The Godown Manager loads an empty vehicle with labour while its
-- driver is still out delivering; when a driver comes back he takes that loaded vehicle. Driver and vehicle are not a
-- fixed pair: any free driver can take any vehicle, every trip.
--   * Transport Allocation can save a vehicle with "Driver: assign later" (driver name + mobile blank). Loading goes on;
--     the busy rule (lwb_loading_close_rule_setup.sql) then checks the vehicle only, since there is no driver.
--   * lwb_load_set_driver: Loading / Gate Pass / Transport "Pick driver". Only a FREE driver can be picked: none of his
--     POs is in loading on another trip or out of the godown without delivery / payment entry (same rule and same
--     Admin "Allow once" as the loading rule). Admin may also change a driver already given; others only fill a blank one.
--   * lwb_load_driver_choices: every driver (Employee Master Work / Post = Driver, and Driver logins) with free / busy
--     and the reason, for the Pick driver list.
--   * Out for delivery (Gate Pass, Admin Out for delivery, Rajnigandha direct out) is refused while the PO's vehicle has no
--     driver ("Driver pending"). Self Pickup, Direct Vehicle and quick slip POs never need one.
--
-- Nothing is deleted. Runs by itself on merge; safe to run again.

BEGIN;

-- PO has a vehicle but no driver yet (and needs one).
CREATE OR REPLACE FUNCTION public.lwb_driver_pending(p_order uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.dispatch_assignments a JOIN public.orders o ON o.id = a.order_id
    WHERE a.order_id = p_order
      AND nullif(btrim(coalesce(a.vehicle_no,'')),'') IS NOT NULL
      AND nullif(btrim(coalesce(a.driver_name,'')),'') IS NULL
      AND nullif(btrim(coalesce(a.driver_mobile,'')),'') IS NULL
      AND upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) NOT LIKE 'SELF%'
      AND upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) NOT LIKE 'DIRECT%'
      AND NOT EXISTS (SELECT 1 FROM public.lwb_quick_slips q WHERE q.order_id = o.id))
$fn$;

-- Pages (Gate Pass): which of these POs still wait for a driver. (The gate board shows the transporter when there is no driver.)
CREATE OR REPLACE FUNCTION public.lwb_driver_pending_list(p_ids uuid[])
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','transport','warehouse') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF coalesce(cardinality(p_ids),0) > 500 THEN RAISE EXCEPTION 'Too many POs.'; END IF;
  RETURN coalesce((SELECT array_agg(u) FROM unnest(p_ids) u WHERE public.lwb_driver_pending(u)), '{}'::uuid[]);
END;
$fn$;

-- No Out for delivery while the driver is pending.
CREATE OR REPLACE FUNCTION public.lwb_driver_later_out_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_no text; v_veh text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;  -- system jobs
  IF NOT public.lwb_driver_pending(NEW.order_id) THEN RETURN NEW; END IF;
  SELECT o.order_no, a.vehicle_no INTO v_no, v_veh FROM public.orders o
  LEFT JOIN public.dispatch_assignments a ON a.order_id = o.id WHERE o.id = NEW.order_id LIMIT 1;
  RAISE EXCEPTION '%: Driver pending on %. Pick a free driver first (Gate Pass or Loading: Pick driver), then send it out.',
    coalesce(v_no,'This PO'), coalesce(v_veh,'the vehicle') USING ERRCODE = 'P0001', HINT = 'DRIVER_PENDING';
END;
$fn$;

DROP TRIGGER IF EXISTS trg_lwb_driver_later_out_guard ON public.lwb_po_out_delivery;
CREATE TRIGGER trg_lwb_driver_later_out_guard
BEFORE INSERT ON public.lwb_po_out_delivery
FOR EACH ROW EXECUTE FUNCTION public.lwb_driver_later_out_guard();

-- Drivers to pick from, free first. state: FREE, LOADING (on another vehicle in loading) or OUT (delivery / payment not entered).
CREATE OR REPLACE FUNCTION public.lwb_load_driver_choices()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text; r public.lwb_load_rule%ROWTYPE; v_on boolean;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','transport','warehouse') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO r FROM public.lwb_load_rule WHERE id = 1;
  v_on := FOUND AND r.is_on;
  RETURN coalesce((
    WITH d AS (
      SELECT DISTINCT ON (public.lwb_load_mkey(x.mobile)) btrim(x.name) AS name, public.lwb_load_mkey(x.mobile) AS mkey
      FROM (SELECT p.full_name AS name, p.mobile FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'driver'
            UNION ALL
            SELECT s.name, s.mobile FROM public.lwb_acc_staff s
            WHERE s.active
              AND lower(regexp_replace(btrim(coalesce(s.designation,'')), '\s+', ' ', 'g')) = 'driver') x
      WHERE length(public.lwb_load_mkey(x.mobile)) = 10 AND nullif(btrim(coalesce(x.name,'')),'') IS NOT NULL
      ORDER BY public.lwb_load_mkey(x.mobile), x.name),
    b AS (
      SELECT public.lwb_load_mkey(y.driver_mobile) AS mkey, bool_and(y.need = 'LOADING') AS loading,
             max(y.vehicle_no) AS vehicle_no,
             string_agg(coalesce(y.order_no,'PO') || ' ' || public.lwb_load_need_text(y.need), '; ' ORDER BY y.loaded_at) AS why
      FROM (SELECT * FROM public.lwb_load_open_all(r.count_from) UNION ALL SELECT * FROM public.lwb_load_busy_all(r.count_from)) y
      WHERE v_on AND length(public.lwb_load_mkey(y.driver_mobile)) = 10
      GROUP BY 1)
    SELECT jsonb_agg(jsonb_build_object('name', d.name, 'mobile', d.mkey,
             'state', CASE WHEN b.mkey IS NULL THEN 'FREE' WHEN b.loading THEN 'LOADING' ELSE 'OUT' END,
             'vehicle_no', b.vehicle_no, 'why', left(b.why, 300))
           ORDER BY (b.mkey IS NOT NULL), lower(d.name))
    FROM d LEFT JOIN b ON b.mkey = d.mkey), '[]'::jsonb);
END;
$fn$;

-- Pick the driver for POs of one vehicle that are not out yet. Only a free driver; Admin "Allow once" counts.
CREATE OR REPLACE FUNCTION public.lwb_load_set_driver(p_order_ids uuid[], p_name text, p_mobile text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text; v_name text := left(btrim(coalesce(p_name,'')), 150); v_mob text := public.lwb_load_mkey(p_mobile);
  r public.lwb_load_rule%ROWTYPE; v_bad text; v_vehs integer; v_trips bigint[]; v_trip bigint; v_veh text;
  v_open jsonb; v_n integer := 0; v_id uuid; v_allowed boolean;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','transport','warehouse') THEN
    RAISE EXCEPTION 'Only Admin, Sales Head, Transport or the Godown Manager can pick the driver.';
  END IF;
  IF length(v_name) < 1 THEN RAISE EXCEPTION 'Pick the driver.'; END IF;
  IF v_mob !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'The driver needs a valid 10-digit mobile (the driver app and the free check use it).'; END IF;
  IF coalesce(cardinality(p_order_ids),0) = 0 OR cardinality(p_order_ids) > 60 THEN RAISE EXCEPTION 'Pick 1 to 60 POs.'; END IF;

  SELECT string_agg(coalesce(o.order_no, u::text), ', ') INTO v_bad
  FROM unnest(p_order_ids) u LEFT JOIN public.orders o ON o.id = u
  WHERE o.id IS NULL
     OR lower(btrim(coalesce(o.status::text,''))) NOT IN ('transport_allocated','allocated','loading','loaded','invoiced','dispatched')
     OR NOT EXISTS (SELECT 1 FROM public.dispatch_assignments a WHERE a.order_id = o.id AND nullif(btrim(coalesce(a.vehicle_no,'')),'') IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.lwb_po_out_delivery x WHERE x.order_id = o.id)
     OR EXISTS (SELECT 1 FROM public.lwb_dtrip t WHERE o.id = ANY (t.stops) AND t.status IN ('STARTED','RETURNING','CLOSED'));
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Driver can be picked only before Out for delivery, on a PO with a vehicle: %', v_bad; END IF;

  SELECT count(DISTINCT public.lwb_load_vkey(a.vehicle_no)), array_agg(DISTINCT a.trip_id) FILTER (WHERE a.trip_id IS NOT NULL), max(a.vehicle_no)
    INTO v_vehs, v_trips, v_veh
  FROM public.dispatch_assignments a WHERE a.order_id = ANY (p_order_ids);
  IF v_vehs <> 1 THEN RAISE EXCEPTION 'Pick POs of one vehicle at a time.'; END IF;
  v_trip := CASE WHEN cardinality(v_trips) = 1 THEN v_trips[1] END;

  IF v_role <> 'admin' AND EXISTS (SELECT 1 FROM public.dispatch_assignments a WHERE a.order_id = ANY (p_order_ids)
       AND (nullif(btrim(coalesce(a.driver_name,'')),'') IS NOT NULL OR nullif(btrim(coalesce(a.driver_mobile,'')),'') IS NOT NULL)
       AND public.lwb_load_mkey(a.driver_mobile) IS DISTINCT FROM v_mob)
     AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = ANY (p_order_ids)
       AND lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched')) THEN
    RAISE EXCEPTION 'This vehicle already has a driver and loading is confirmed. Only Admin can change the driver now.';
  END IF;

  -- Free driver: nothing of his in loading on another trip, or out without delivery / payment entry.
  SELECT * INTO r FROM public.lwb_load_rule WHERE id = 1;
  IF FOUND AND r.is_on THEN
    SELECT bool_and(EXISTS (SELECT 1 FROM public.lwb_load_rule_allow w WHERE w.order_id = u AND w.allowed_at > now() - interval '2 days'))
      INTO v_allowed FROM unnest(p_order_ids) u;
    SELECT jsonb_agg(jsonb_build_object('order_no', x.order_no, 'party', x.party, 'vehicle_no', x.vehicle_no, 'need', x.need) ORDER BY x.loaded_at)
      INTO v_open
    FROM public.lwb_load_open(v_mob, NULL, p_order_ids, v_trip, r.count_from) x
    -- his other POs in loading on this same vehicle are this load, not another job
    WHERE NOT (x.need = 'LOADING' AND public.lwb_load_vkey(x.vehicle_no) = public.lwb_load_vkey(v_veh));
    IF v_open IS NOT NULL AND NOT coalesce(v_allowed, false) THEN
      RAISE EXCEPTION 'Driver busy. % has % not closed: %. Pick a free driver, or the driver enters the delivery first (Admin can Allow once).',
        v_name, jsonb_array_length(v_open) || CASE WHEN jsonb_array_length(v_open) = 1 THEN ' PO' ELSE ' POs' END,
        (SELECT string_agg((e->>'order_no') || ' ' || coalesce(e->>'party','') || ' (' || public.lwb_load_need_text(e->>'need') || ')', '; ')
           FROM jsonb_array_elements(v_open) e)
        USING ERRCODE = 'P0001', HINT = 'DRIVER_BUSY';
    END IF;
  END IF;

  FOREACH v_id IN ARRAY p_order_ids LOOP
    PERFORM set_config('lwb.driver_later', v_id::text, true);
    UPDATE public.dispatch_assignments SET driver_name = v_name, driver_mobile = v_mob WHERE order_id = v_id;
    v_n := v_n + 1;
  END LOOP;
  PERFORM set_config('lwb.driver_later', '', true);
  IF cardinality(v_trips) > 0 AND to_regclass('public.lwb_vehicle_trips') IS NOT NULL THEN
    UPDATE public.lwb_vehicle_trips t SET driver_name = v_name, driver_mobile = v_mob WHERE t.id = ANY (v_trips);
  END IF;
  RETURN jsonb_build_object('n', v_n, 'vehicle_no', v_veh, 'driver_name', v_name, 'driver_mobile', v_mob);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_driver_pending(uuid), public.lwb_driver_later_out_guard(), public.lwb_load_driver_choices(),
  public.lwb_load_set_driver(uuid[],text,text), public.lwb_driver_pending_list(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_load_driver_choices(), public.lwb_load_set_driver(uuid[],text,text),
  public.lwb_driver_pending_list(uuid[]) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'out guard trigger' AS item, EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_lwb_driver_later_out_guard') AS ok
UNION ALL SELECT 'set driver function', to_regprocedure('public.lwb_load_set_driver(uuid[],text,text)') IS NOT NULL;

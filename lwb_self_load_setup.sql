-- LUXURY WRIST BRAND ERP — GODOWN MANAGER PICKS THE PO AND MARKS IT LOADED (28 Dec 2026, Mohit)
--
-- Runs by itself when merged to main (after lwb_rajni_same_flow_setup.sql). Safe to run again. No PO is changed.
--
-- Mohit: for Rajnigandha the Godown Manager can pick the PO and mark it Loaded. The Sales Head gives transport with
-- their own name as Godown Manager, so 37 POs stood in Assigned and no Godown Manager saw them.
--   * lwb_companies.self_load: brands on this rule (ON for RAJNIGANDHA when the column is added).
--   * lwb_self_load_ok(order): transport given, loading not started (or started by nobody who is a Godown Manager).
--   * lwb_self_load_orders(): those POs, for Loading & Dispatch and the Dashboard of every Godown Manager.
--   * lwb_self_load_take(ids): puts the Godown Manager's own name on them (one PO opened, quantity can be changed).
--   * lwb_self_load(ids, from): takes them and marks them Loaded with the approved quantity. All of them or none.
--     The busy-vehicle rule stays: a vehicle with an earlier delivery open is refused, as in normal loading.
-- Every other brand: only the Godown Manager chosen in Transport, as before.

BEGIN;

DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                 AND table_name = 'lwb_companies' AND column_name = 'self_load') THEN
    ALTER TABLE public.lwb_companies ADD COLUMN self_load boolean NOT NULL DEFAULT false;
    UPDATE public.lwb_companies SET self_load = true WHERE upper(btrim(name)) = 'RAJNIGANDHA';
  END IF;
END $do$;

CREATE OR REPLACE FUNCTION public.lwb_self_load_ok(p_order uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.orders o JOIN public.dispatch_assignments a ON a.order_id = o.id
    WHERE o.id = p_order
      AND (lower(btrim(o.status::text)) = 'transport_allocated'
           OR (lower(btrim(o.status::text)) = 'loading' AND NOT EXISTS (
                 SELECT 1 FROM public.user_profiles p WHERE p.id = a.loading_manager_id AND p.active AND lower(btrim(p.role)) = 'warehouse')))
      AND EXISTS (SELECT 1 FROM public.lwb_companies c WHERE c.id = public.lwb_order_company(o.id) AND c.self_load));
$fn$;
REVOKE ALL ON FUNCTION public.lwb_self_load_ok(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_self_load_orders()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(array_agg(o.id), '{}'::uuid[]) FROM public.orders o
  WHERE public.lwb_active_role() = 'warehouse'
    AND o.status::text IN ('transport_allocated','loading') AND public.lwb_self_load_ok(o.id);
$fn$;
REVOKE ALL ON FUNCTION public.lwb_self_load_orders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_self_load_orders() TO authenticated;

-- Taking a PO is the Godown Manager's own choice: no "vehicle changed" bell to anyone for it.
CREATE OR REPLACE FUNCTION public.lwb_self_load_bell_skip()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF current_setting('lwb.self_load', true) = NEW.order_id::text THEN RETURN NULL; END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_self_load_bell_skip() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_self_load_bell_skip ON public.erp_notifications;
CREATE TRIGGER trg_lwb_self_load_bell_skip BEFORE INSERT ON public.erp_notifications
FOR EACH ROW WHEN (NEW.notification_type IN ('LOADING_ASSIGNMENT_DISPATCH','LOADING_ASSIGNMENT_DRIVER'))
EXECUTE FUNCTION public.lwb_self_load_bell_skip();

CREATE OR REPLACE FUNCTION public.lwb_self_load_take(p_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id uuid; v_no text; v_me text; v_n integer := 0;
BEGIN
  IF public.lwb_active_role() IS DISTINCT FROM 'warehouse' THEN RAISE EXCEPTION 'Only a Godown Manager can take a PO for loading'; END IF;
  SELECT btrim(p.full_name) INTO v_me FROM public.user_profiles p WHERE p.id = auth.uid();
  FOR v_id, v_no IN SELECT o.id, o.order_no FROM public.orders o WHERE o.id = ANY (p_ids) ORDER BY o.id FOR UPDATE LOOP
    v_n := v_n + 1;
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.dispatch_assignments a WHERE a.order_id = v_id AND a.loading_manager_id = auth.uid());
    IF NOT public.lwb_self_load_ok(v_id) THEN
      RAISE EXCEPTION 'PO % cannot be taken for loading. Refresh the list.', coalesce(v_no, '');
    END IF;
    PERFORM set_config('lwb.self_load', v_id::text, true);
    UPDATE public.dispatch_assignments SET loading_manager_id = auth.uid(), loading_person = v_me WHERE order_id = v_id;
    PERFORM set_config('lwb.self_load', '', true);
  END LOOP;
  IF v_n = 0 OR v_n <> (SELECT count(DISTINCT i) FROM unnest(p_ids) i) THEN RAISE EXCEPTION 'PO not found. Refresh the list.'; END IF;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_self_load_take(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_self_load_take(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_self_load(p_ids uuid[], p_from text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r record; v_from text := btrim(coalesce(p_from, '')); v_msg text; v_n integer := 0;
BEGIN
  IF length(v_from) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'Select the shutter / gate the goods were loaded from'; END IF;
  PERFORM public.lwb_self_load_take(p_ids);
  FOR r IN SELECT o.id, o.order_no, o.status::text AS st, a.id AS aid, a.vehicle_no, a.driver_mobile, a.trip_id
           FROM public.orders o JOIN public.dispatch_assignments a ON a.order_id = o.id
           WHERE o.id = ANY (p_ids) ORDER BY o.order_no LOOP
    IF NOT public.lwb_self_load_brand(r.id) OR r.st NOT IN ('transport_allocated','loading') THEN
      RAISE EXCEPTION 'PO % cannot be marked Loaded here. Refresh the list.', r.order_no;
    END IF;
    IF nullif(btrim(coalesce(r.vehicle_no, '')), '') IS NULL THEN
      RAISE EXCEPTION 'PO % has no vehicle. Open it and enter the vehicle first.', r.order_no;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.lwb_load_rule_allow w WHERE w.order_id = r.id AND w.allowed_at > now() - interval '2 days') THEN
      v_msg := public.lwb_load_block_text(r.driver_mobile, r.vehicle_no, p_ids, r.trip_id);
      IF v_msg IS NOT NULL THEN RAISE EXCEPTION '%', v_msg USING HINT = 'LOAD_BLOCK'; END IF;
    END IF;
    UPDATE public.order_items SET loaded_qty = coalesce(approved_qty, ordered_qty, 0) WHERE order_id = r.id;
    -- status first: the vehicle was checked above for all these POs together
    UPDATE public.orders SET status = 'loaded' WHERE id = r.id;
    UPDATE public.dispatch_assignments SET loading_started_at = coalesce(loading_started_at, now()), loading_completed_at = now(), loaded_from = v_from
     WHERE id = r.aid;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_self_load(uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_self_load(uuid[], text) TO authenticated;

-- Brand of the PO is on this rule (a PO already taken by this Godown Manager is no longer "open to take")
CREATE OR REPLACE FUNCTION public.lwb_self_load_brand(p_order uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT EXISTS (SELECT 1 FROM public.lwb_companies c WHERE c.id = public.lwb_order_company(p_order) AND c.self_load) $fn$;
REVOKE ALL ON FUNCTION public.lwb_self_load_brand(uuid) FROM PUBLIC, anon, authenticated;

-- Pending Work "Load vehicle & confirm": the Godown Manager also counts these POs (only this line changes)
DO $do$
DECLARE d text; n text; f regprocedure := to_regprocedure('public.lwb_my_verify_queue()');
BEGIN
  IF f IS NULL THEN RETURN; END IF;
  d := pg_get_functiondef(f);
  IF position('lwb_self_load_ok' IN d) > 0 THEN RETURN; END IF;
  n := replace(d, 'OR a.loading_manager_id = auth.uid())', 'OR a.loading_manager_id = auth.uid() OR public.lwb_self_load_ok(o.id))');
  IF n <> d THEN EXECUTE n; ELSE RAISE WARNING 'lwb_my_verify_queue: loading line not found, not changed'; END IF;
END $do$;

COMMIT;
NOTIFY pgrst, 'reload schema';

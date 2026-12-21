-- LUXURY WRIST BRAND ERP — RAJNIGANDHA: PO → ADMIN APPROVAL → TRANSPORT → OUT FOR DELIVERY (21 Dec 2026, Mohit)
--
-- Runs by itself when merged to main (after lwb_quick_slip_setup.sql, lwb_po_step_roles_setup.sql,
-- lwb_po_out_for_delivery_setup.sql, lwb_task_auto_links_setup.sql). Safe to run again. Nothing is dropped or deleted.
--
-- Why: a Rajnigandha PO was a "quick slip": driver + vehicle typed on the PO form and saved only on the slip,
-- so PO / Sales showed Transport "-" and staff had to give the same driver / vehicle again in 🚚 Transport.
-- Mohit (voice, 21 Dec 2026): Vinas bhai makes the PO (stock there or not), Admin approves, it goes to Transport
-- Assign, and once transport is given it goes straight to Out for delivery. No slip at save, no Loading / Loaded
-- step. 5-10 parties in one vehicle = "Transport together" (one trip). The driver marks each delivery in his app.
-- The bill may come later: every night (9 PM IST) the Rajnigandha POs with no Tally bill go to Accounts as a task.
--
--   * lwb_companies.direct_out: brands on this flow (ON for RAJNIGANDHA when the column is added; Admin can change).
--     The PO form makes no slip for such a brand (order-entry.html) and lwb_quick_slips refuses a new slip for it.
--   * lwb_direct_out_go (orders trigger): a direct_out PO (every SKU of that brand) that gets Transport (status
--     transport_allocated, vehicle on Transport) is loaded at once (loaded qty = approved qty, loading time = now,
--     stock goes out as for any loaded PO) and marked Out for delivery (lwb_po_out_delivery). Self Pickup too.
--   * Godown Manager gets no "Load this vehicle" bell for these POs (nothing to load in the app).
--   * lwb_task_rg_bill_sync(): 10-minute job; from 9 PM IST it opens / refreshes the Accounts task
--     "🧾 Rajnigandha bills to make: N" (one step per PO); a PO leaves when its bill is saved; done by itself at 0.
-- Earlier quick slips stay as they are.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Which brands go PO → Transport → Out for delivery
-- ---------------------------------------------------------------------------
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                 AND table_name = 'lwb_companies' AND column_name = 'direct_out') THEN
    ALTER TABLE public.lwb_companies ADD COLUMN direct_out boolean NOT NULL DEFAULT false;
    UPDATE public.lwb_companies SET direct_out = true WHERE upper(btrim(name)) = 'RAJNIGANDHA';
  END IF;
END
$do$;

-- The direct_out brand of a PO (every SKU of one such brand), else NULL.
CREATE OR REPLACE FUNCTION public.lwb_direct_out_company(p_order_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH l AS (
    SELECT (SELECT s.company_id FROM public.sku_master s
            WHERE upper(btrim(s.sku_name)) = upper(btrim(i.sku_name)) AND s.company_id IS NOT NULL LIMIT 1) AS cid
    FROM public.order_items i WHERE i.order_id = p_order_id
  )
  SELECT CASE WHEN count(*) > 0 AND count(l.cid) = count(*) AND count(DISTINCT l.cid) = 1
              AND bool_and(coalesce(c.direct_out, false)) THEN min(l.cid::text)::uuid END
  FROM l LEFT JOIN public.lwb_companies c ON c.id = l.cid;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_direct_out_company(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. No new quick slip for a direct_out brand (an old page / app would still try)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_direct_out_no_slip()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.lwb_companies c WHERE c.id = NEW.company_id AND c.direct_out) THEN
    RAISE EXCEPTION 'No slip now: this brand goes Admin approval → 🚚 Transport → Out for delivery. Give the driver and vehicle in Transport.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_direct_out_no_slip() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_direct_out_no_slip ON public.lwb_quick_slips;
CREATE TRIGGER trg_lwb_direct_out_no_slip BEFORE INSERT ON public.lwb_quick_slips
FOR EACH ROW EXECUTE FUNCTION public.lwb_direct_out_no_slip();

-- ---------------------------------------------------------------------------
-- 3. Step guard (lwb_po_step_roles_setup.sql) + one rule: a direct_out PO is loaded by its Transport save
--    (lwb_direct_out_go sets lwb.direct_out to that PO's id for the rest of the transaction).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_orders_step_role_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text;
  v_new text := lower(btrim(coalesce(NEW.status::text,'')));
  v_old text := lower(btrim(coalesce(OLD.status::text,'')));
  v_slip boolean := false;
BEGIN
  IF v_new = v_old OR auth.uid() IS NULL THEN RETURN NEW; END IF;
  v_role := public.lwb_active_role();
  IF v_role = 'admin' THEN RETURN NEW; END IF;

  -- Loading / Loaded (going forward): the Godown Manager doing the loading
  IF v_new IN ('loading','loaded')
     AND v_old NOT IN ('loading','loaded','invoiced','dispatched','delivered','closed','completed') OR (v_new = 'loaded' AND v_old = 'loading') THEN
    IF v_role = 'warehouse' THEN RETURN NEW; END IF;
    -- Rajnigandha quick slip: the slip itself makes the PO loaded (no loading step)
    IF to_regclass('public.lwb_quick_slips') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.lwb_quick_slips s WHERE s.order_id = $1)' INTO v_slip USING NEW.id;
    END IF;
    IF v_slip THEN RETURN NEW; END IF;
    -- Rajnigandha direct out (21 Dec 2026): Transport given = goods out, no loading step
    IF v_new = 'loaded' AND current_setting('lwb.direct_out', true) = NEW.id::text THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Only the Godown Manager doing the loading (or Admin) can mark % loaded. Sales Head can view and follow up.', coalesce(NEW.order_no::text,'this PO');
  END IF;

  -- Delivered: the driver
  IF v_new IN ('delivered','closed','completed') AND v_old NOT IN ('delivered','closed','completed') THEN
    IF v_role = 'driver' THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Only the driver (or Admin) can mark % delivered. Sales Head can view and follow up.', coalesce(NEW.order_no::text,'this PO');
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_orders_step_role_guard() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Transport given on a direct_out PO -> loaded + Out for delivery at once
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_direct_out_go()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_name text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status
     OR lower(btrim(coalesce(NEW.status::text,''))) NOT IN ('transport_allocated','allocated') THEN
    RETURN NEW;
  END IF;
  IF public.lwb_direct_out_company(NEW.id) IS NULL THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.dispatch_assignments a
                 WHERE a.order_id = NEW.id AND nullif(btrim(coalesce(a.vehicle_no,'')),'') IS NOT NULL) THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('lwb.direct_out', NEW.id::text, true);
  -- Goods leave as approved (same as a full loading / the old slip)
  UPDATE public.order_items SET approved_qty = coalesce(approved_qty, ordered_qty, 0) WHERE order_id = NEW.id AND approved_qty IS NULL;
  UPDATE public.order_items SET loaded_qty = approved_qty WHERE order_id = NEW.id;
  UPDATE public.orders SET status = 'loaded' WHERE id = NEW.id;
  -- Loading time = now (stock out, journey, bill wait); status is loaded first so the loading rule sees "not a new loading"
  UPDATE public.dispatch_assignments
     SET loading_started_at = coalesce(loading_started_at, now()), loading_completed_at = coalesce(loading_completed_at, now())
   WHERE order_id = NEW.id;

  SELECT coalesce(nullif(btrim(p.full_name),''), 'Staff') INTO v_name FROM public.user_profiles p WHERE p.id = auth.uid();
  INSERT INTO public.lwb_po_out_delivery(order_id, out_by, out_by_name)
  VALUES (NEW.id, auth.uid(), left(coalesce(v_name, 'System') || ' · with Transport (Rajnigandha)', 120))
  ON CONFLICT (order_id) DO NOTHING;
  PERFORM set_config('lwb.direct_out', '', true);
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_direct_out_go() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_direct_out_go ON public.orders;
CREATE TRIGGER trg_lwb_direct_out_go AFTER UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.lwb_direct_out_go();

-- ---------------------------------------------------------------------------
-- 5. No "Load this vehicle" bell to the Godown Manager for a direct_out PO
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_direct_out_bell_skip()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.notification_type = 'LOADING_ASSIGNMENT_DISPATCH' AND NEW.order_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = NEW.user_id AND lower(btrim(p.role)) = 'warehouse')
     AND public.lwb_direct_out_company(NEW.order_id) IS NOT NULL THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_direct_out_bell_skip() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_direct_out_bell_skip ON public.erp_notifications;
CREATE TRIGGER trg_lwb_direct_out_bell_skip BEFORE INSERT ON public.erp_notifications
FOR EACH ROW WHEN (NEW.notification_type = 'LOADING_ASSIGNMENT_DISPATCH')
EXECUTE FUNCTION public.lwb_direct_out_bell_skip();

-- ---------------------------------------------------------------------------
-- 6. Night task for Accounts: Rajnigandha POs gone out with no Tally bill
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_rg_bill_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_night boolean := (now() AT TIME ZONE 'Asia/Kolkata')::time >= time '21:00';
  v_owners uuid[]; u uuid; v_n int; v_amt numeric; v_steps jsonb; v_res text; v_out jsonb := '{}'::jsonb;
BEGIN
  SELECT array_agg(p.id ORDER BY p.full_name) INTO v_owners FROM public.user_profiles p
  WHERE p.active AND lower(btrim(p.role)) = 'accounts';
  IF v_owners IS NULL THEN
    SELECT array_agg(x.id) INTO v_owners FROM (SELECT p.id FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
      ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1) x;
  END IF;
  IF v_owners IS NULL THEN RETURN jsonb_build_object('skipped', true); END IF;

  WITH po AS (
    SELECT o.id, o.order_no, o.customer_name, o.created_at,
           (SELECT sum(round(coalesce(i.loaded_qty,0)::numeric * coalesce(i.rate,0)::numeric, 2)) FROM public.order_items i WHERE i.order_id = o.id) AS amt,
           (SELECT od.out_at FROM public.lwb_po_out_delivery od WHERE od.order_id = o.id) AS out_at
    FROM public.orders o
    WHERE lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched','out_for_delivery','delivered',
            'partially_delivered','partial','closed','completed')
      AND o.created_at > now() - interval '60 days'
      AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id)
      AND NOT EXISTS (SELECT 1 FROM public.lwb_quick_slips q WHERE q.order_id = o.id)
      AND public.lwb_direct_out_company(o.id) IS NOT NULL
  )
  SELECT count(*), coalesce(sum(amt), 0),
         coalesce(jsonb_agg(jsonb_build_object('t', left(coalesce('PO ' || nullif(btrim(order_no),''), 'PO')
                    || coalesce(' · ' || nullif(btrim(customer_name),''), '')
                    || ' · ₹' || to_char(coalesce(amt,0), 'FM99,99,99,990')
                    || coalesce(' · out ' || to_char(out_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM'), ''), 150), 'd', false)
                  ORDER BY coalesce(out_at, created_at)), '[]'::jsonb)
    INTO v_n, v_amt, v_steps
  FROM (SELECT * FROM po ORDER BY coalesce(out_at, created_at) LIMIT 60) x;

  FOREACH u IN ARRAY v_owners LOOP
    IF v_n > 0 AND (v_night OR EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.auto_key = 'RG_BILL_NIGHT'
                                         AND t.assigned_to = u AND t.status IN ('OPEN','IN_PROGRESS'))) THEN
      v_res := public.lwb_task_auto_put('RG_BILL_NIGHT', u,
        '🧾 Rajnigandha bills to make: ' || v_n || ' · ₹' || to_char(v_amt, 'FM99,99,99,990'),
        'These Rajnigandha POs went out with Transport and have no Tally bill yet. Make each bill in Tally and save it in Accounts › Bills to make. A PO leaves this list by itself when its bill is saved.',
        v_today, 'party-billing.html?tab=make&m=bills', jsonb_build_object('n', v_n), v_steps, true);
    ELSIF v_n = 0 THEN
      v_res := public.lwb_task_auto_put('RG_BILL_NIGHT', u, NULL, NULL, NULL, NULL, NULL, NULL, false);
    ELSE
      v_res := 'wait-9pm';
    END IF;
    v_out := jsonb_set(v_out, ARRAY[v_res], to_jsonb(coalesce((v_out->>v_res)::int, 0) + 1));
  END LOOP;
  -- an old owner (no longer Accounts) keeps no open task
  FOR u IN SELECT x.assigned_to FROM public.lwb_tasks x WHERE x.auto_key = 'RG_BILL_NIGHT' AND x.status IN ('OPEN','IN_PROGRESS')
    AND NOT (x.assigned_to = ANY (v_owners)) LOOP
    PERFORM public.lwb_task_auto_put('RG_BILL_NIGHT', u, NULL, NULL, NULL, NULL, NULL, NULL, false);
  END LOOP;
  RETURN v_out || jsonb_build_object('pos', v_n);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_task_rg_bill_sync() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'lwb_task_rg_bill_sync';
    PERFORM cron.schedule('lwb_task_rg_bill_sync', '5-59/10 * * * *', 'SELECT public.lwb_task_rg_bill_sync()');
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

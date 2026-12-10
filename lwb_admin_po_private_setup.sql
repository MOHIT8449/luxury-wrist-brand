-- LUXURY WRIST BRAND ERP — PO MADE BY ADMIN: HIDDEN FROM SALESMEN AND OTHER STAFF
--
-- Mohit (9 Dec 2026): "एडमिन ने जो PO बनाया ना सेल्स हेड और अकाउंट के अलावा किसी को भी नहीं दिखना चाहिए।"
-- A PO made by an Admin login must not reach a salesman (or anyone who is not allowed): not the PO,
-- not its SKU lines / rates, not that the party got goods, not the vehicle / driver, not a bell.
--
-- Who still sees these POs (table lwb_admin_po_settings, one row, Admin can change it here):
--   viewer_roles  admin, manager (Sales Head), accounts, cashier   = full view
--                 warehouse, transport, driver                    = the people who load / deliver it
--   maker_roles   admin  = a PO whose created_by login has this role is an "Admin PO".
-- Every other login (salesman, office salesman, any other role, an inactive login) = "blind":
--   * orders: restrictive read rule, Admin POs are not returned.
--   * every table with an order_id (uuid) column that has row security on (order_items,
--     dispatch_assignments, erp_notifications, delivery reports ...): rows of Admin POs are not returned.
--   * erp_notifications: a bell about an Admin PO is not even saved for a blind login.
--   * SECURITY DEFINER functions (they skip the read rules): every read-only (STABLE) function and the
--     functions a salesman's pages call that read public.orders get the same filter, patched in place
--     from the live text: "FROM public.orders o" -> "FROM (orders without hidden Admin POs) o".
--     The filter does nothing for viewer roles and for system jobs (no login), so their results
--     do not change. lwb_admin_po_repatch() runs again after every SQL apply (workflow), so a later
--     file that rewrites one of these functions gets the filter back.
--
-- Reads / changes no order, stock, bill or money data. Runs by itself when merged to main. Safe to run again.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Settings + who is blind
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lwb_admin_po_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  maker_roles text[] NOT NULL DEFAULT ARRAY['admin'],
  viewer_roles text[] NOT NULL DEFAULT ARRAY['admin','manager','accounts','cashier','warehouse','transport','driver'],
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.lwb_admin_po_settings(id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.lwb_admin_po_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_admin_po_settings FROM PUBLIC, anon, authenticated;

-- Log of the function patching (names + ok / skipped reason only).
CREATE TABLE IF NOT EXISTS public.lwb_admin_po_patch_log (
  fn text PRIMARY KEY,
  status text NOT NULL,
  note text,
  at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_admin_po_patch_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_admin_po_patch_log FROM PUBLIC, anon, authenticated;

-- true = this login must not see Admin POs. No login (cron, triggers of system jobs) = false.
CREATE OR REPLACE FUNCTION public.lwb_admin_po_blind()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT auth.uid() IS NOT NULL AND NOT coalesce((
    SELECT lower(btrim(p.role)) = ANY (s.viewer_roles)
    FROM public.user_profiles p, public.lwb_admin_po_settings s
    WHERE p.id = auth.uid() AND p.active IS TRUE), false);
$fn$;

-- Logins whose POs are "Admin POs".
CREATE OR REPLACE FUNCTION public.lwb_admin_po_makers()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(array_agg(p.id), '{}'::uuid[])
  FROM public.user_profiles p, public.lwb_admin_po_settings s
  WHERE lower(btrim(p.role)) = ANY (s.maker_roles);
$fn$;

-- true = this order is an Admin PO and the login is blind (used by the order_id read rules and the bell trigger).
CREATE OR REPLACE FUNCTION public.lwb_admin_po_hidden(p_order uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT p_order IS NOT NULL AND public.lwb_admin_po_blind() AND EXISTS (
    SELECT 1 FROM public.orders o WHERE o.id = p_order AND o.created_by = ANY (public.lwb_admin_po_makers()));
$fn$;

REVOKE ALL ON FUNCTION public.lwb_admin_po_blind(), public.lwb_admin_po_makers(), public.lwb_admin_po_hidden(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_admin_po_blind(), public.lwb_admin_po_makers(), public.lwb_admin_po_hidden(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Read rules (RLS): orders + every table with an order_id uuid column
-- ---------------------------------------------------------------------------
-- (SELECT ...) = worked out once per query; viewer roles pass at once.
DROP POLICY IF EXISTS lwb_admin_po_scope ON public.orders;
CREATE POLICY lwb_admin_po_scope ON public.orders AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT (SELECT public.lwb_admin_po_blind()) OR created_by IS NULL
         OR NOT (created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])));

DO $do$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace AND ns.nspname = 'public'
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'order_id' AND NOT a.attisdropped
    WHERE c.relkind IN ('r','p') AND c.relrowsecurity AND c.relname <> 'orders'
      AND a.atttypid = 'uuid'::regtype
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS lwb_admin_po_scope ON public.%I', r.relname);
    EXECUTE format('CREATE POLICY lwb_admin_po_scope ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
      USING (NOT (SELECT public.lwb_admin_po_blind()) OR order_id IS NULL OR NOT public.lwb_admin_po_hidden(order_id))', r.relname);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'LWB-REPORT admin PO read rule on orders + % tables with order_id', n;
END;
$do$;

-- ---------------------------------------------------------------------------
-- 3. Bells: an Admin PO bell is not saved for a blind login
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_admin_po_bell_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.order_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = NEW.order_id AND o.created_by = ANY (public.lwb_admin_po_makers()))
     AND NOT EXISTS (SELECT 1 FROM public.user_profiles p, public.lwb_admin_po_settings s
                     WHERE p.id = NEW.user_id AND p.active IS TRUE AND lower(btrim(p.role)) = ANY (s.viewer_roles)) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_admin_po_bell_guard() FROM PUBLIC, anon, authenticated;
DO $do$
BEGIN
  IF to_regclass('public.erp_notifications') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_lwb_admin_po_bell_guard ON public.erp_notifications';
    EXECUTE 'CREATE TRIGGER trg_lwb_admin_po_bell_guard BEFORE INSERT ON public.erp_notifications
             FOR EACH ROW EXECUTE FUNCTION public.lwb_admin_po_bell_guard()';
    -- old unread bells of Admin POs for blind logins: mark read (nothing deleted)
    UPDATE public.erp_notifications n SET is_read = true
    WHERE n.is_read = false AND n.order_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = n.order_id AND o.created_by = ANY (public.lwb_admin_po_makers()))
      AND NOT EXISTS (SELECT 1 FROM public.user_profiles p, public.lwb_admin_po_settings s
                      WHERE p.id = n.user_id AND p.active IS TRUE AND lower(btrim(p.role)) = ANY (s.viewer_roles));
  END IF;
END;
$do$;

-- ---------------------------------------------------------------------------
-- 4. SECURITY DEFINER functions: same filter, patched in place from the live text
-- ---------------------------------------------------------------------------
-- Volatile functions that only read (a salesman's pages call them). Every STABLE / IMMUTABLE
-- definer function is patched too. Functions that number or check orders for writing
-- (e.g. lwb_next_order_no) are never touched.
CREATE OR REPLACE FUNCTION public.lwb_admin_po_repatch()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  r record; d text; nd text; n int := 0;
  v_extra text[] := ARRAY['lwb_my_orders','lwb_my_verify_queue','lwb_office_list_driver_returns','lwb_party_bills',
    'lwb_party_last_pickup','lwb_party_last_rates','lwb_party_sku_rate_history','lwb_po_line_history','lwb_party_activity',
    'lwb_quick_slip_get','lwb_quick_slip_list','lwb_rate_waiting','lwb_party_call_list','lwb_party_call_list_b',
    'lwb_target_data','lwb_return_verify_list','lwb_bill_change_items','lwb_party_return_form','lwb_party_return_list',
    'lwb_company_month','lwb_po_summary_orders','lwb_vehicle_day','lwb_order_credit','lwb_sku_sales_rank','lwb_party_sku_last',
    'lwb_sku_party_count','lwb_order_push_get','lwb_rate_ask_list','lwb_sku_last_sale','lwb_ask_item_last','lwb_party_known',
    'lwb_party_usage','lwb_build_sales_plan','lwb_party_ledger','lwb_party_ledger_b','lwb_party_billing','lwb_live_map',
    'lwb_location_trail','lwb_order_salesmen','lwb_po_approval_summary','lwb_po_journey','lwb_po_journey_who','lwb_po_flow_flags',
    'lwb_party_roi_orders','lwb_party_roi_report','lwb_sales_outstanding','lwb_order_bill_types','lwb_bill_pay_mismatch',
    'lwb_payment_remark_list','lwb_kasar_list','lwb_tally_bill_rows','lwb_party_offer_rate_rows','lwb_rate_check_po',
    'lwb_bill_change_list','lwb_gate_board','lwb_daily_summary','lwb_daily_summary_b','lwb_daily_summary_list',
    'lwb_daily_summary_list_b','lwb_inventory_ledger','lwb_driver_bill_history','lwb_order_payments','lwb_trip_orders'];
  v_never text[] := ARRAY['lwb_next_order_no','lwb_admin_po_hidden','lwb_admin_po_blind','lwb_admin_po_makers',
    'lwb_admin_po_bell_guard','lwb_admin_po_repatch'];
  -- the filtered orders; @@T@@ is put back to "orders" at the end so the patterns below do not match it again
  -- created_by is written as lwb_apo.created_by: a PL/pgSQL function with an OUT / RETURNS TABLE column named
  -- created_by (e.g. lwb_acc_lines) failed with "column reference created_by is ambiguous" (fix 10 Dec 2026).
  v_f text := '(SELECT * FROM public.@@T@@ lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL'
           || ' OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/)';
  v_kw text := '(?:where|on|join|left|right|inner|outer|full|cross|natural|group|order|limit|offset|for|using|union|except'
            || '|intersect|window|having|returning|set|lateral|tablesample|and|or|then|else|end|loop|into|as|with|select|values)';
BEGIN
  FOR r IN
    SELECT p.oid, p.proname, p.oid::regprocedure::text AS sig
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace AND ns.nspname = 'public'
    WHERE p.prosecdef AND p.prokind = 'f' AND p.prorettype <> 'trigger'::regtype
      AND p.prosrc ~* 'public\.orders\M'
      AND (p.provolatile IN ('s','i') OR p.proname = ANY (v_extra))
      AND NOT (p.proname = ANY (v_never))
  LOOP
    BEGIN
      d := pg_get_functiondef(r.oid);
      IF position('lwb_admin_po_filter' IN d) > 0 THEN CONTINUE; END IF;  -- already patched
      IF d ~* 'public\.orders\.' THEN
        INSERT INTO public.lwb_admin_po_patch_log(fn, status, note) VALUES (r.sig, 'SKIPPED', 'uses public.orders.<column>')
        ON CONFLICT (fn) DO UPDATE SET status = excluded.status, note = excluded.note, at = now();
        CONTINUE;
      END IF;
      nd := regexp_replace(d, '(DELETE\s+FROM\s+)public\.orders\M', '\1public.@@D@@', 'gi');
      -- FROM / JOIN public.orders [AS] alias
      nd := regexp_replace(nd, '\m(FROM|JOIN)(\s+)public\.orders(\s+AS)?\s+(?!' || v_kw || '\M)([a-z_][a-z0-9_]*)',
                           '\1\2' || v_f || ' \4', 'gi');
      -- FROM / JOIN public.orders without alias
      nd := regexp_replace(nd, '\m(FROM|JOIN)(\s+)public\.orders\M', '\1\2' || v_f || ' orders', 'gi');
      nd := replace(replace(nd, '@@T@@', 'orders'), '@@D@@', 'orders');
      IF nd = d THEN CONTINUE; END IF;
      EXECUTE nd;
      n := n + 1;
      INSERT INTO public.lwb_admin_po_patch_log(fn, status, note) VALUES (r.sig, 'PATCHED', NULL)
      ON CONFLICT (fn) DO UPDATE SET status = excluded.status, note = NULL, at = now();
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO public.lwb_admin_po_patch_log(fn, status, note) VALUES (r.sig, 'FAILED', left(SQLERRM, 300))
      ON CONFLICT (fn) DO UPDATE SET status = excluded.status, note = excluded.note, at = now();
    END;
  END LOOP;
  RETURN n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_admin_po_repatch() FROM PUBLIC, anon, authenticated;

-- Fix (Mohit, 10 Dec 2026: Admin Dashboard Expenses / Net profit / Cash + Bank showed "—", Accounts could not load):
-- functions patched on 9 Dec with the first filter text (bare created_by) get the qualified text.
-- Only the filter text changes; the rest of each function is kept as it is live.
CREATE OR REPLACE FUNCTION public.lwb_admin_po_refilter()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  r record; d text; nd text; n int := 0;
  v_old text := '(SELECT * FROM public.orders WHERE NOT (SELECT public.lwb_admin_po_blind()) OR created_by IS NULL'
             || ' OR NOT (created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/)';
  v_new text := '(SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL'
             || ' OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/)';
BEGIN
  FOR r IN
    SELECT p.oid, p.oid::regprocedure::text AS sig
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace AND ns.nspname = 'public'
    WHERE p.prokind = 'f' AND position(v_old IN p.prosrc) > 0
  LOOP
    BEGIN
      d := pg_get_functiondef(r.oid);
      nd := replace(d, v_old, v_new);
      IF nd = d THEN CONTINUE; END IF;
      EXECUTE nd;
      n := n + 1;
      INSERT INTO public.lwb_admin_po_patch_log(fn, status, note) VALUES (r.sig, 'PATCHED', NULL)
      ON CONFLICT (fn) DO UPDATE SET status = excluded.status, note = NULL, at = now();
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO public.lwb_admin_po_patch_log(fn, status, note) VALUES (r.sig, 'FAILED', left('refilter: ' || SQLERRM, 300))
      ON CONFLICT (fn) DO UPDATE SET status = excluded.status, note = excluded.note, at = now();
    END;
  END LOOP;
  RETURN n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_admin_po_refilter() FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE n int; f int; s int; t int; bad text; v_left int;
BEGIN
  n := public.lwb_admin_po_refilter();
  SELECT count(*) INTO v_left FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
    AND p.prosrc LIKE '%(SELECT * FROM public.orders WHERE NOT (SELECT public.lwb_admin_po_blind()) OR created_by IS NULL%';
  RAISE NOTICE 'LWB-REPORT admin PO filter fix: % functions given the qualified filter, % still with the old text', n, v_left;
  n := public.lwb_admin_po_repatch();
  SELECT count(*) FILTER (WHERE status = 'FAILED'), count(*) FILTER (WHERE status = 'SKIPPED'),
         count(*) FILTER (WHERE status = 'PATCHED')
    INTO f, s, t FROM public.lwb_admin_po_patch_log;
  RAISE NOTICE 'LWB-REPORT admin PO filter: % functions patched now, % patched in all, % skipped, % failed', n, t, s, f;
  FOR bad IN SELECT fn || ' ' || status FROM public.lwb_admin_po_patch_log WHERE status <> 'PATCHED' ORDER BY fn LOOP
    RAISE NOTICE 'LWB-REPORT   %', bad;
  END LOOP;
  -- The salesman's own PO list must be covered, or nothing is applied.
  IF to_regprocedure('public.lwb_my_orders(integer)') IS NOT NULL
     AND position('lwb_admin_po_filter' IN pg_get_functiondef('public.lwb_my_orders(integer)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'lwb_my_orders could not be patched';
  END IF;
END;
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

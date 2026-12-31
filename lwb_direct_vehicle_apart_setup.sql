-- LUXURY WRIST BRAND ERP — DIRECT VEHICLE KEPT APART (Mohit, 31 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. Run after lwb_direct_dispatch_setup.sql,
-- lwb_rajni_direct_out_setup.sql and lwb_loading_qty_check_setup.sql. Section 4 adds a few words to functions made by
-- other files: if one of those files is run again, run this file again.
--
-- Direct Vehicle = the company's own truck goes from the company straight to the party (orders.transportation
-- 'DIRECT VEHICLE'). Mohit:
--   * it is not in any salesman's sale or target; it is in the company (Luxury) target
--   * it is not in Delivery pending; its count and amount show apart
--   * Admin gets its own report (the night image is in lwb_sales_day_whatsapp_setup.sql)
-- When the company truck is confirmed (ECRS confirm, or final qty on the Direct Vehicle page) the PO becomes Loaded with
-- the qty the company sent and Delivered, the same steps Admin did by hand; Accounts then makes the bill.
--
-- No old order, stock, bill or money row is changed by running this file.

BEGIN;
SET LOCAL lock_timeout = '15s';

-- ---------------------------------------------------------------------------
-- 1. Direct Vehicle POs that have not reached the party yet
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_direct_pending_rows()
RETURNS TABLE (id uuid, order_no text, party text, day date, cases numeric, amount numeric, waiting boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT o.id, o.order_no::text, upper(btrim(coalesce(o.customer_name, '-')))::text,
         timezone('Asia/Kolkata', o.order_date::timestamptz)::date,
         coalesce(o.total_qty, 0)::numeric, coalesce(o.total_amount, 0)::numeric, public.lwb_order_pending(o.status::text)
  FROM public.orders o
  WHERE public.lwb_is_direct(o.transportation)
    AND lower(btrim(coalesce(o.status::text, ''))) NOT IN ('cancelled','canceled','rejected','deleted','delivered','closed','completed')
    AND NOT EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = o.id AND d.delivery_status IN ('DELIVERED','PARTIAL'))
    AND NOT EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'DELIVERED');
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_direct_pending(p_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT jsonb_build_object('count', count(*), 'amount', round(coalesce(sum(r.amount), 0), 2), 'cases', round(coalesce(sum(r.cases), 0), 0),
    'waiting', count(*) FILTER (WHERE r.waiting), 'oldest', min(r.day))
  FROM public.lwb_direct_pending_rows() r WHERE p_company IS NULL OR public.lwb_order_has_company(r.id, p_company);
$fn$;

-- PO / Sales and the Admin dashboard
CREATE OR REPLACE FUNCTION public.lwb_direct_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) IN ('admin','manager')) THEN
    RAISE EXCEPTION 'Direct Vehicle summary is for Admin and Sales Head only';
  END IF;
  RETURN public.lwb_direct_pending();
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Direct Vehicle sale for the company target: 'direct' = [brand, day, amount, POs], 'direct_l' = [day, SKU, qty, amount]
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_direct_sales(p_from date, p_to date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH l AS (
    SELECT o.id, timezone('Asia/Kolkata', o.order_date::timestamptz)::date AS day, coalesce(o.total_amount, 0)::numeric AS total,
           upper(btrim(i.sku_name)) AS sku, coalesce(i.approved_qty, i.ordered_qty, 0)::numeric AS q,
           (coalesce(i.approved_qty, i.ordered_qty, 0) * coalesce(i.rate, 0))::numeric AS v,
           (SELECT s.company_id FROM public.sku_master s WHERE upper(btrim(s.sku_name)) = upper(btrim(i.sku_name)) AND s.company_id IS NOT NULL LIMIT 1) AS c
    FROM public.orders o JOIN public.order_items i ON i.order_id = o.id
    WHERE public.lwb_is_direct(o.transportation)
      AND timezone('Asia/Kolkata', o.order_date::timestamptz)::date BETWEEN p_from AND p_to
      AND lower(btrim(coalesce(o.status::text, ''))) NOT IN ('cancelled','canceled','rejected','deleted')),
  s AS (SELECT l.*, sum(l.v) OVER (PARTITION BY l.id) AS tot FROM l)
  SELECT jsonb_build_object(
    'direct', (SELECT coalesce(jsonb_agg(jsonb_build_array(z.c, z.day, z.amt, z.pos)), '[]'::jsonb) FROM (
      SELECT s.c, s.day, round(sum(CASE WHEN s.tot > 0 THEN s.total * s.v / s.tot ELSE 0 END), 2) AS amt, count(DISTINCT s.id) AS pos
      FROM s GROUP BY 1, 2) z),
    'direct_l', (SELECT coalesce(jsonb_agg(jsonb_build_array(z.day, z.sku, z.q, z.amt)), '[]'::jsonb) FROM (
      SELECT s.day, s.sku, sum(s.q) AS q, sum(s.v) AS amt FROM s WHERE s.sku <> '' GROUP BY 1, 2) z WHERE z.q <> 0));
$fn$;

-- ---------------------------------------------------------------------------
-- 3. Company truck confirmed -> the PO is Loaded (qty the company sent) and Delivered
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_direct_done(p_order uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE d public.lwb_direct_vehicle; o record; v_by uuid; v_day date; v_lines jsonb; v_appr numeric; v_load numeric; v_st text;
BEGIN
  SELECT * INTO d FROM public.lwb_direct_vehicle WHERE order_id = p_order;
  IF NOT FOUND OR d.final_at IS NULL OR coalesce(d.final_cases, 0) <= 0 THEN RETURN; END IF;
  SELECT x.id, x.status, x.transportation INTO o FROM public.orders x WHERE x.id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT public.lwb_is_direct(o.transportation) THEN RETURN; END IF;
  v_st := lower(btrim(coalesce(o.status::text, '')));
  v_by := coalesce(auth.uid(), d.updated_by);
  IF v_by IS NULL THEN RETURN; END IF;
  v_day := (d.final_at AT TIME ZONE 'Asia/Kolkata')::date;

  IF v_st IN ('approved','approved_next','manager_approved','warehouse_approved','transport_allocated','allocated','loading') THEN
    UPDATE public.order_items i SET loaded_qty = f.cs
    FROM (SELECT e->>'item_id' AS item_id, (e->>'cs')::numeric AS cs FROM jsonb_array_elements(d.final_lines) e) f
    WHERE i.order_id = p_order AND i.id::text = f.item_id AND i.loaded_qty IS DISTINCT FROM f.cs;
    -- The company decides the qty: no "loaded qty differs" OK from the Sales Head (same lines as lwb_loading_qty_check)
    SELECT jsonb_agg(jsonb_build_object('item_id', i.id, 'sku', i.sku_name, 'approved', coalesce(i.approved_qty, i.ordered_qty, 0),
             'loaded', coalesce(i.loaded_qty, i.approved_qty, i.ordered_qty, 0),
             'diff', coalesce(i.loaded_qty, i.approved_qty, i.ordered_qty, 0) - coalesce(i.approved_qty, i.ordered_qty, 0)) ORDER BY i.sku_name)
             FILTER (WHERE coalesce(i.loaded_qty, i.approved_qty, i.ordered_qty, 0) <> coalesce(i.approved_qty, i.ordered_qty, 0)),
           sum(coalesce(i.approved_qty, i.ordered_qty, 0)), sum(coalesce(i.loaded_qty, i.approved_qty, i.ordered_qty, 0))
      INTO v_lines, v_appr, v_load FROM public.order_items i WHERE i.order_id = p_order;
    IF v_lines IS NOT NULL THEN
      INSERT INTO public.lwb_loading_qty_checks AS c (order_id, status, lines, approved_cs, loaded_cs, loaded_by, loaded_by_name, loaded_at,
        decided_by, decided_by_name, decided_at, note)
      VALUES (p_order, 'APPROVED', v_lines, v_appr, v_load, v_by, d.updated_by_name, now(), v_by, 'Company truck', now(), 'Direct Vehicle: qty the company sent')
      ON CONFLICT (order_id) DO UPDATE SET status = 'APPROVED', lines = EXCLUDED.lines, approved_cs = EXCLUDED.approved_cs, loaded_cs = EXCLUDED.loaded_cs,
        loaded_at = now(), decided_by = EXCLUDED.decided_by, decided_by_name = EXCLUDED.decided_by_name, decided_at = now(), note = EXCLUDED.note;
    END IF;
    PERFORM set_config('lwb.direct_out', p_order::text, true);  -- lets lwb_orders_step_role_guard pass this one PO
    UPDATE public.orders SET status = 'loaded' WHERE id = p_order;
    PERFORM set_config('lwb.direct_out', '', true);
  ELSIF v_st NOT IN ('loaded','invoiced','dispatched') THEN
    RETURN;  -- not approved yet (done when it is approved), cancelled or already delivered
  END IF;

  INSERT INTO public.lwb_admin_order_marks (order_id, kind, mark_date, old_status, note, marked_by, marked_by_name, marked_by_role)
  VALUES (p_order, 'DELIVERED', v_day, v_st, left('Company truck' || coalesce(' ' || nullif(btrim(d.truck_label), ''), ''), 300), v_by, 'Company truck', 'AUTO')
  ON CONFLICT (order_id, kind) DO NOTHING;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_direct_done_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id uuid := CASE WHEN TG_TABLE_NAME = 'orders' THEN (to_jsonb(NEW)->>'id')::uuid ELSE (to_jsonb(NEW)->>'order_id')::uuid END;
BEGIN
  BEGIN
    PERFORM public.lwb_direct_done(v_id);
  EXCEPTION WHEN others THEN
    RAISE WARNING 'Direct Vehicle not marked delivered: %', SQLERRM;  -- never stops the truck confirm or the approval
  END;
  RETURN NULL;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_lwb_direct_done ON public.lwb_direct_vehicle;
CREATE TRIGGER trg_lwb_direct_done AFTER INSERT OR UPDATE OF final_at, final_lines ON public.lwb_direct_vehicle
FOR EACH ROW WHEN (NEW.final_at IS NOT NULL) EXECUTE FUNCTION public.lwb_direct_done_trg();
-- truck confirmed before Admin approved the PO
DROP TRIGGER IF EXISTS trg_lwb_zz_direct_done ON public.orders;
CREATE TRIGGER trg_lwb_zz_direct_done AFTER UPDATE OF status ON public.orders
FOR EACH ROW WHEN (lower(btrim(coalesce(NEW.status, ''))) IN ('approved','approved_next','manager_approved','warehouse_approved')
  AND OLD.status IS DISTINCT FROM NEW.status AND upper(coalesce(NEW.transportation, '')) LIKE 'DIRECT%')
EXECUTE FUNCTION public.lwb_direct_done_trg();

REVOKE ALL ON FUNCTION public.lwb_direct_pending_rows(), public.lwb_direct_pending(uuid), public.lwb_direct_summary(), public.lwb_direct_sales(date, date),
  public.lwb_direct_done(uuid), public.lwb_direct_done_trg() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_direct_summary() TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Reports made by other files: Direct Vehicle out of salesmen and out of Delivery pending
-- ---------------------------------------------------------------------------
DO $patch$
DECLARE
  p text[]; r record; d text; n integer;
  -- function, mark (skip when already there), text to find, text to put
  v text[] := ARRAY[
    ['lwb_daily_summary,lwb_daily_summary_b', '/*dv_pend*/', $a$mk.kind = 'DELIVERED')$a$,
      $b$mk.kind = 'DELIVERED') AND NOT public.lwb_is_direct(o.transportation) /*dv_pend*/$b$],
    ['lwb_daily_summary,lwb_daily_summary_b', '/*dv_sales*/', $a$FROM o GROUP BY 1) x)),$a$,
      $b$FROM o WHERE NOT public.lwb_is_direct(transportation) /*dv_sales*/ GROUP BY 1) x),
      'direct', (SELECT jsonb_build_object('count', count(*), 'amount', round(coalesce(sum(total_amount),0),2)) FROM o WHERE public.lwb_is_direct(transportation))),$b$],
    ['lwb_daily_summary', '''direct_pending''', $a$'pending_count', (SELECT n FROM pend),$a$,
      $b$'direct_pending', public.lwb_direct_pending(), 'pending_count', (SELECT n FROM pend),$b$],
    ['lwb_daily_summary_b', '''direct_pending''', $a$'pending_count', (SELECT n FROM pend),$a$,
      $b$'direct_pending', public.lwb_direct_pending(p_company_id), 'pending_count', (SELECT n FROM pend),$b$],
    ['lwb_wa_staff_report', '/*dv_pend*/', $a$AND NOT EXISTS (SELECT 1 FROM done WHERE done.order_id = x.id))$a$,
      $b$AND NOT EXISTS (SELECT 1 FROM done WHERE done.order_id = x.id) AND NOT public.lwb_is_direct(x.transportation) /*dv_pend*/)$b$],
    ['lwb_wa_staff_report', '/*dv_sales*/', $a$FROM o WHERE lower(status) <> 'cancelled' GROUP BY 1 ORDER BY 3 DESC$a$,
      $b$FROM o WHERE lower(status) <> 'cancelled' AND NOT public.lwb_is_direct(transportation) /*dv_sales*/ GROUP BY 1 ORDER BY 3 DESC$b$],
    ['lwb_order_delay_notify_internal', '/*dv_pend*/', $a$AND (k = 'DELIVERY' OR public.lwb_order_pending(o.status::text))$a$,
      $b$AND CASE k WHEN 'DELIVERY' THEN NOT public.lwb_is_direct(o.transportation) /*dv_pend*/ ELSE public.lwb_order_pending(o.status::text) END$b$],
    ['lwb_my_orders', '/*dv_mine*/', $a$'mine', true, 'office', false,$a$,
      $b$'mine', true, 'office', false, 'direct', public.lwb_is_direct(o.transportation) /*dv_mine*/,$b$],
    ['lwb_my_orders', '/*dv_office*/', $a$'mine', false, 'office', true,$a$,
      $b$'mine', false, 'office', true, 'direct', public.lwb_is_direct(o.transportation) /*dv_office*/,$b$],
    ['lwb_payment_head_sales', '/*dv_col*/', $a$'Not set')) AS person, q.created_at$a$,
      $b$'Not set')) AS person, q.created_at, public.lwb_is_direct(q.transportation) /*dv_col*/ AS direct$b$],
    ['lwb_payment_head_sales', '/*dv_sum*/', $a$'parties', count(DISTINCT upper(btrim(x.party)))) FROM x),$a$,
      $b$'parties', count(DISTINCT upper(btrim(x.party)))) FROM x WHERE NOT x.direct /*dv_sum*/),
    'direct', (SELECT jsonb_build_object('orders', count(*), 'amount', coalesce(sum(x.amt), 0)) FROM x WHERE x.direct),$b$],
    ['lwb_payment_head_sales', '/*dv_name*/', $a$UNION SELECT x.person FROM x)$a$, $b$UNION SELECT x.person FROM x WHERE NOT x.direct /*dv_name*/)$b$],
    ['lwb_payment_head_sales', '/*dv_people*/', $a$AS a FROM x GROUP BY x.person)$a$, $b$AS a FROM x WHERE NOT x.direct /*dv_people*/ GROUP BY x.person)$b$],
    ['lwb_payment_head_sales', '/*dv_list*/', $a$'[]'::jsonb) FROM x))$a$, $b$'[]'::jsonb) FROM x WHERE NOT x.direct /*dv_list*/))$b$],
    -- a company truck is not loaded in the godown; Accounts is told when the truck is confirmed (final qty)
    ['lwb_flow_po_approved', '/*dv_bell*/', $a$v_info := coalesce(NEW.order_no,'PO')$a$,
      $b$IF public.lwb_is_direct(NEW.transportation) /*dv_bell*/ THEN RETURN NULL; END IF;
  v_info := coalesce(NEW.order_no,'PO')$b$],
    ['lwb_flow_sales_order_steps', '/*dv_bell*/', $a$ELSIF v_new = 'loaded' AND TG_OP = 'UPDATE' THEN$a$,
      $b$ELSIF v_new = 'loaded' AND TG_OP = 'UPDATE' AND NOT public.lwb_is_direct(NEW.transportation) /*dv_bell*/ THEN$b$],
    ['lwb_target_data', '/*dv_target*/', $a$NOT IN ('cancelled','canceled','rejected','deleted');$a$,
      $b$NOT IN ('cancelled','canceled','rejected','deleted')
    AND NOT public.lwb_is_direct(o.transportation) /*dv_target*/;$b$],
    ['lwb_target_data', 'lwb_direct_sales', $a$IF v_sales THEN$a$,
      $b$IF v_role = 'admin' THEN res := res || public.lwb_direct_sales(v_from, v_to); END IF;  -- company target only
  IF v_sales THEN$b$],
    -- Close Day report: a salesman's own sale and month
    ['lwb_daily_wa_build', $m$o.kind <> 'DIRECT' AND o.person_id = p.user_id$m$, 'o.person_id = p.user_id', $b$o.kind <> 'DIRECT' AND o.person_id = p.user_id$b$],
    ['lwb_daily_wa_build', $m$o.kind <> 'DIRECT' AND o.person_id = s.user_id$m$, 'o.person_id = s.user_id', $b$o.kind <> 'DIRECT' AND o.person_id = s.user_id$b$],
    ['lwb_daily_wa_build', $m$s2.user_id = o.person_id AND o.kind <> 'DIRECT'$m$, 's2.user_id = o.person_id', $b$s2.user_id = o.person_id AND o.kind <> 'DIRECT'$b$]
  ];
BEGIN
  FOR n IN 1 .. array_length(v, 1) LOOP
    p := ARRAY[v[n][1], v[n][2], v[n][3], v[n][4]];
    FOR r IN SELECT f.oid, f.proname FROM pg_catalog.pg_proc f WHERE f.pronamespace = 'public'::regnamespace AND f.proname = ANY (string_to_array(p[1], ',')) LOOP
      d := pg_catalog.pg_get_functiondef(r.oid);
      CONTINUE WHEN position(p[2] IN d) > 0;
      IF position(p[3] IN d) = 0 THEN RAISE EXCEPTION '% changed: could not find "%"', r.proname, p[3]; END IF;
      EXECUTE replace(d, p[3], p[4]);
    END LOOP;
  END LOOP;
END
$patch$;

COMMIT;

NOTIFY pgrst, 'reload schema';

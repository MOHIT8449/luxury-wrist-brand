-- LUXURY WRIST BRAND ERP — SELF PICKUP / CASH SALE / DIRECT VEHICLE: LOADED = DELIVERED (2 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_admin_mark_load_deliver_setup.sql, lwb_po_out_for_delivery_setup.sql,
-- lwb_loading_qty_ok_setup.sql). Safe to run again. Nothing is dropped or deleted.
--
-- Mohit (2 Dec 2026): in a Self Pickup PO (Cash Sale is always Self Pickup) the party takes the goods itself, so once
-- the Godown Manager marks it Loaded the goods are with the party. "Out for delivery" (Gate Pass) and "Delivered"
-- (driver) never happen, so these POs sat in Loaded / Out for delivery for ever (92 live on 2 Dec 2026). A Direct
-- Vehicle PO (company truck straight to the party) is treated the same way.
--
--   * lwb_auto_deliver_pickup(order, at): Self Pickup / Direct Vehicle PO that is loaded and has no open loaded-qty
--     check (lwb_loading_qty_checks PENDING / REJECTED) gets
--       - an Out for delivery row  (lwb_po_out_delivery, out_by_name 'Auto (Self pickup)'), so it leaves the Gate Pass list,
--       - a Delivered mark         (lwb_admin_order_marks kind DELIVERED, role AUTO), so every screen counts it delivered
--         (PO list, summary cards, Party Billing, dashboards: they already read these marks).
--     A driver report Delivered / Partial or an existing mark is kept as it is.
--   * trigger on orders (status -> loaded) and on lwb_loading_qty_checks (Sales Head OKs the loaded qty) call it.
--   * the old Self Pickup / Direct Vehicle POs already loaded are done once here, dated on their loading day,
--     without the "Order Delivered" bell (no flood of old bells).
-- The Tally bill is not needed first: a loaded PO with no bill still shows in "Bill pending".
-- No stock, qty, bill, payment or ledger row is changed. Admin can still "Undo Delivered" one by hand.

BEGIN;

-- Auto marks have no person behind them during the one-time catch-up below.
ALTER TABLE public.lwb_admin_order_marks ALTER COLUMN marked_by DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.lwb_is_pickup_tp(p_tp text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT CASE WHEN upper(btrim(split_part(coalesce(p_tp,''), '|', 1))) LIKE 'SELF%' THEN 'Self pickup'
              WHEN upper(btrim(split_part(coalesce(p_tp,''), '|', 1))) LIKE 'DIRECT%' THEN 'Direct vehicle' END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_is_pickup_tp(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_is_pickup_tp(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_auto_deliver_pickup(p_order uuid, p_at timestamptz DEFAULT now())
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_o record; v_kind text; v_who text; v_at timestamptz := coalesce(p_at, now());
BEGIN
  SELECT o.id, lower(btrim(coalesce(o.status::text,''))) AS st, o.transportation INTO v_o FROM public.orders o WHERE o.id = p_order;
  IF NOT FOUND OR v_o.st NOT IN ('loaded','invoiced','dispatched') THEN RETURN false; END IF;
  v_kind := public.lwb_is_pickup_tp(v_o.transportation);
  IF v_kind IS NULL THEN RETURN false; END IF;
  -- loaded qty differs from the PO and the Sales Head has not OK'd it yet: wait (the qty-check trigger calls again)
  IF to_regclass('public.lwb_loading_qty_checks') IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.lwb_loading_qty_checks c WHERE c.order_id = p_order AND c.status IN ('PENDING','REJECTED')) THEN
    RETURN false;
  END IF;
  v_who := 'Auto (' || v_kind || ')';

  INSERT INTO public.lwb_po_out_delivery(order_id, out_at, out_by, out_by_name)
  VALUES (p_order, v_at, auth.uid(), v_who)
  ON CONFLICT (order_id) DO NOTHING;

  IF NOT EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = p_order AND d.delivery_status IN ('DELIVERED','PARTIAL')) THEN
    INSERT INTO public.lwb_admin_order_marks(order_id, kind, mark_date, old_status, note, marked_by, marked_by_name, marked_by_role, marked_at)
    VALUES (p_order, 'DELIVERED', (v_at AT TIME ZONE 'Asia/Kolkata')::date, v_o.st,
            CASE WHEN v_kind = 'Self pickup' THEN 'Party took the goods at loading' ELSE 'Company truck went to the party' END,
            auth.uid(), v_who, 'AUTO', v_at)
    ON CONFLICT (order_id, kind) DO NOTHING;
  END IF;
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_auto_deliver_pickup(uuid, timestamptz) FROM PUBLIC, anon, authenticated;

-- status -> loaded (Godown Manager / Admin / quick slip). Named zz so it runs after the loaded-qty check trigger.
CREATE OR REPLACE FUNCTION public.lwb_orders_auto_deliver_pickup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF lower(btrim(coalesce(NEW.status::text,''))) IN ('loaded','invoiced','dispatched')
     AND lower(btrim(coalesce(OLD.status::text,''))) NOT IN ('loaded','invoiced','dispatched')
     AND public.lwb_is_pickup_tp(NEW.transportation) IS NOT NULL THEN
    PERFORM public.lwb_auto_deliver_pickup(NEW.id, now());
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_orders_auto_deliver_pickup() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_zz_auto_deliver_pickup ON public.orders;
CREATE TRIGGER trg_lwb_zz_auto_deliver_pickup
AFTER UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.lwb_orders_auto_deliver_pickup();

-- Sales Head OKs the loaded qty (or it matches after a re-load)
CREATE OR REPLACE FUNCTION public.lwb_qty_ok_auto_deliver_pickup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.status IN ('APPROVED','MATCHED') THEN PERFORM public.lwb_auto_deliver_pickup(NEW.order_id, now()); END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_qty_ok_auto_deliver_pickup() FROM PUBLIC, anon, authenticated;
DO $q$
BEGIN
  IF to_regclass('public.lwb_loading_qty_checks') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_lwb_zz_qty_ok_auto_deliver ON public.lwb_loading_qty_checks';
    EXECUTE 'CREATE TRIGGER trg_lwb_zz_qty_ok_auto_deliver AFTER INSERT OR UPDATE OF status ON public.lwb_loading_qty_checks
             FOR EACH ROW EXECUTE FUNCTION public.lwb_qty_ok_auto_deliver_pickup()';
  END IF;
END
$q$;

-- One-time catch-up: Self Pickup / Direct Vehicle POs already loaded, dated on their loading day, no bells.
DO $c$
DECLARE r record; v_bell boolean;
BEGIN
  v_bell := EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_lwb_notify_order_mark_delivered'
                    AND tgrelid = 'public.lwb_admin_order_marks'::regclass);
  IF v_bell THEN EXECUTE 'ALTER TABLE public.lwb_admin_order_marks DISABLE TRIGGER trg_lwb_notify_order_mark_delivered'; END IF;
  FOR r IN
    SELECT o.id,
           coalesce(nullif(da.j->>'loading_completed_at','')::timestamptz,
                    (SELECT m.marked_at FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'LOADED'),
                    nullif(to_jsonb(o)->>'updated_at','')::timestamptz, now()) AS at
    FROM public.orders o
    LEFT JOIN LATERAL (SELECT to_jsonb(x) AS j FROM public.dispatch_assignments x WHERE x.order_id = o.id
                       ORDER BY (to_jsonb(x)->>'loading_completed_at') DESC NULLS LAST LIMIT 1) da ON true
    WHERE lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched')
      AND public.lwb_is_pickup_tp(o.transportation) IS NOT NULL
  LOOP
    PERFORM public.lwb_auto_deliver_pickup(r.id, least(r.at, now()));
  END LOOP;
  IF v_bell THEN EXECUTE 'ALTER TABLE public.lwb_admin_order_marks ENABLE TRIGGER trg_lwb_notify_order_mark_delivered'; END IF;
END
$c$;

COMMIT;

NOTIFY pgrst, 'reload schema';

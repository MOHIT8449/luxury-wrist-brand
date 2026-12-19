-- LUXURY WRIST BRAND ERP — RAJNIGANDHA: TRANSPORT FIRST, THEN SLIP; OUT FOR DELIVERY = HARSH; DELIVERED = DRIVER (2 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_quick_slip_setup.sql, lwb_quick_slip_edited_qty_fix.sql,
-- lwb_po_out_for_delivery_setup.sql, lwb_employee_roles_setup.sql). Safe to run again. Nothing is dropped or deleted.
--
-- Mohit (2 Dec 2026): a Rajnigandha PO needs no approval (the Sales Head takes the orders himself). After the PO,
-- transport must be assigned: driver from Employee Master (with his mobile) + vehicle. Without it no slip can be
-- printed (until now any typed name was enough, so transport was never really given). Then:
--   * Out for delivery : Harsh (the login(s) in lwb_companies.slip_out_users), or Admin  -> lwb_quick_slip_out
--   * Delivered        : only the assigned driver, in his Driver Delivery app (matched by the driver mobile)
--
--   * lwb_quick_slip_dispatch(order, p): p = {driver_id | driver_mobile, vehicle_no}. The driver must be an active
--     Driver of Employee Master with a 10-digit mobile. The transport row (dispatch_assignments) is saved with the
--     driver name / mobile / vehicle, so the PO shows in the driver's app. Rest as before: slip, loaded qty, loaded,
--     Accounts "make Tally bill". Called again on a slip PO: changes driver / vehicle (slip + transport row).
--   * lwb_quick_slip_out(order ids) / lwb_quick_slip_out_undo(order): Harsh or Admin.
--   * lwb_quick_slip_list: each slip also has driver mobile, out time / by, delivery status; 'can_out' for the caller.
-- No stock, Tally, ledger or payment row is changed by this file.

BEGIN;

ALTER TABLE public.lwb_companies ADD COLUMN IF NOT EXISTS slip_out_users uuid[] NOT NULL DEFAULT '{}';

-- Harsh = the active Godown Manager login named Harsh (Mohit, 2 Dec 2026). Set once; Admin can change it later.
UPDATE public.lwb_companies c
SET slip_out_users = (SELECT coalesce(array_agg(p.id), '{}') FROM public.user_profiles p
                      WHERE p.active AND lower(btrim(p.role)) = 'warehouse' AND p.full_name ILIKE 'harsh%')
WHERE c.quick_slip AND c.slip_out_users = '{}';

-- A Godown Manager does not open Rajnigandha Slips by default: tick the page for the Out for delivery login(s).
DO $pg$
BEGIN
  IF to_regclass('public.lwb_user_page_access') IS NULL THEN RETURN; END IF;
  INSERT INTO public.lwb_user_page_access(user_id, extra)
  SELECT DISTINCT u, ARRAY['quick-slip.html'] FROM public.lwb_companies c, unnest(c.slip_out_users) u
  WHERE c.quick_slip AND EXISTS (SELECT 1 FROM auth.users a WHERE a.id = u)
  ON CONFLICT (user_id) DO UPDATE SET extra = public.lwb_user_page_access.extra || ARRAY['quick-slip.html']
    WHERE NOT ('quick-slip.html' = ANY(public.lwb_user_page_access.extra));
END
$pg$;

CREATE OR REPLACE FUNCTION public.lwb_quick_slip_can_out(p_order_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT public.lwb_quick_slip_role() = 'admin'
      OR EXISTS (SELECT 1 FROM public.lwb_quick_slips s JOIN public.lwb_companies c ON c.id = s.company_id
                 WHERE s.order_id = p_order_id AND auth.uid() = ANY(c.slip_out_users));
$fn$;
REVOKE ALL ON FUNCTION public.lwb_quick_slip_can_out(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Transport (driver from Employee Master + vehicle) -> slip -> loaded
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_quick_slip_dispatch(p_order_id uuid, p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_o public.orders%ROWTYPE;
  v_st text;
  v_cid uuid;
  v_drv record;
  v_name text; v_mob text;
  v_veh text := upper(regexp_replace(coalesce(p->>'vehicle_no',''), '[^A-Za-z0-9]', '', 'g'));
  v_info text;
  v_role text := public.lwb_quick_slip_role();
  v_pending boolean;
BEGIN
  IF v_role NOT IN ('admin','manager','sales','salesman') THEN
    RAISE EXCEPTION 'Only Admin, Sales Head or the salesman of the order can assign transport and make a slip.';
  END IF;
  -- Driver: an active Driver of Employee Master (by id, else by mobile), with a valid mobile for the driver app.
  SELECT s.id, btrim(s.name) AS name, public.lwb_emp_phone(s.mobile) AS mob INTO v_drv
  FROM public.lwb_acc_staff s
  WHERE s.active AND public.lwb_emp_role(s.designation) = 'driver'
    AND (s.id::text = nullif(btrim(coalesce(p->>'driver_id','')),'')
         OR (nullif(btrim(coalesce(p->>'driver_id','')),'') IS NULL AND public.lwb_emp_phone(p->>'driver_mobile') <> ''
             AND public.lwb_emp_phone(s.mobile) = public.lwb_emp_phone(p->>'driver_mobile')))
  ORDER BY s.id LIMIT 1;
  IF v_drv.id IS NULL THEN
    RAISE EXCEPTION 'Assign transport first: pick the driver from Employee Master (Driver). A new driver is added in Fleet > Employee Master.';
  END IF;
  IF coalesce(v_drv.mob,'') = '' THEN
    RAISE EXCEPTION 'Driver % has no 10-digit mobile in Employee Master. Add it first: the driver app finds the PO by this mobile.', v_drv.name;
  END IF;
  v_name := left(v_drv.name, 80); v_mob := v_drv.mob;
  IF length(v_veh) < 4 THEN RAISE EXCEPTION 'Enter the vehicle number.'; END IF;
  IF length(v_veh) > 20 THEN RAISE EXCEPTION 'Vehicle number is too long.'; END IF;

  SELECT * INTO v_o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.'; END IF;
  v_st := lower(btrim(coalesce(v_o.status,'')));
  v_pending := v_st IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new');
  IF v_role IN ('sales','salesman') AND v_o.created_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only Admin, Sales Head or the salesman of the order can assign transport and make a slip.';
  END IF;

  -- Slip made already: change driver / vehicle (until delivered or cancelled), on the slip and the transport row.
  IF EXISTS (SELECT 1 FROM public.lwb_quick_slips WHERE order_id = v_o.id) THEN
    IF v_st IN ('cancelled','canceled','delivered','closed','completed')
       OR EXISTS (SELECT 1 FROM public.lwb_delivery_reports r WHERE r.order_id = v_o.id) THEN
      RAISE EXCEPTION 'PO % is already delivered / cancelled.', v_o.order_no;
    END IF;
    UPDATE public.lwb_quick_slips SET driver_name = v_name, driver_mobile = v_mob, vehicle_no = v_veh,
      updated_by = auth.uid(), updated_at = now() WHERE order_id = v_o.id;
    UPDATE public.dispatch_assignments SET driver_name = v_name, driver_mobile = v_mob, vehicle_no = v_veh WHERE order_id = v_o.id;
    IF NOT FOUND THEN
      INSERT INTO public.dispatch_assignments (order_id, vehicle_no, driver_name, driver_mobile, loading_person, assigned_at,
                                               loading_started_at, loading_completed_at, remarks)
      VALUES (v_o.id, v_veh, v_name, v_mob, 'Rajnigandha slip', now(), now(), now(), 'Rajnigandha slip transport');
    END IF;
    RETURN public.lwb_quick_slip_get(v_o.id);
  END IF;

  IF NOT v_pending AND v_st NOT IN ('approved','approved_next','manager_approved','warehouse_approved') THEN
    RAISE EXCEPTION 'PO % is % — transport and slip are given on a new PO.', v_o.order_no, coalesce(nullif(v_st,''),'-');
  END IF;
  IF v_role IN ('sales','salesman') AND NOT v_pending THEN
    RAISE EXCEPTION 'PO % is already %. Ask the Sales Head.', v_o.order_no, v_st;
  END IF;
  v_cid := public.lwb_quick_slip_company(v_o.id);
  IF v_cid IS NULL THEN
    RAISE EXCEPTION 'PO % is not a quick-slip brand PO (every SKU must be of one brand like Rajnigandha). Use the normal transport and loading.', v_o.order_no;
  END IF;
  IF NOT public.lwb_company_ok(v_cid) THEN RAISE EXCEPTION 'Order not found.'; END IF;

  INSERT INTO public.lwb_quick_slips (order_id, company_id, driver_name, driver_mobile, vehicle_no, created_by)
  VALUES (v_o.id, v_cid, v_name, v_mob, v_veh, auth.uid());

  -- Transport row: the driver app lists the PO by this driver mobile.
  UPDATE public.dispatch_assignments SET driver_name = v_name, driver_mobile = v_mob, vehicle_no = v_veh,
    loading_completed_at = coalesce(loading_completed_at, now()) WHERE order_id = v_o.id;
  IF NOT FOUND THEN
    INSERT INTO public.dispatch_assignments (order_id, vehicle_no, driver_name, driver_mobile, loading_person, assigned_at,
                                             loading_started_at, loading_completed_at, remarks)
    VALUES (v_o.id, v_veh, v_name, v_mob, 'Rajnigandha slip', now(), now(), now(), 'Rajnigandha slip transport');
  END IF;

  -- Goods leave with the slip: approved = ordered (when not approved yet), loaded = approved, like a full loading.
  UPDATE public.order_items SET approved_qty = coalesce(approved_qty, ordered_qty, 0) WHERE order_id = v_o.id;
  UPDATE public.order_items SET loaded_qty = approved_qty WHERE order_id = v_o.id;
  IF v_pending THEN
    UPDATE public.orders SET status = 'loaded', approved_by = auth.uid(), approved_at = now() WHERE id = v_o.id;
  ELSE
    UPDATE public.orders SET status = 'loaded' WHERE id = v_o.id;
  END IF;

  v_info := coalesce(v_o.order_no,'PO') || ' · ' || coalesce(btrim(v_o.customer_name),'') ||
    ' · Driver ' || v_name || ' · Vehicle ' || v_veh ||
    ' · Rs ' || to_char(coalesce((SELECT sum(round(coalesce(i.loaded_qty,0)::numeric * coalesce(i.rate,0)::numeric, 2))
                                  FROM public.order_items i WHERE i.order_id = v_o.id), 0), 'FM9999999990.00');
  BEGIN
    UPDATE public.erp_notifications SET is_read = true
    WHERE order_id = v_o.id AND is_read = false AND notification_type IN ('PO_APPROVED_LOADING','PO_APPROVED_BILL','ORDER_NEW');
    UPDATE public.erp_notifications SET title = 'Rajnigandha Slip — Make Tally Bill',
      message = v_info || '. Slip given to the driver. Make the bill in Tally, then enter the invoice number.'
    WHERE order_id = v_o.id AND is_read = false AND notification_type = 'TALLY_BILL_PENDING';
    UPDATE public.erp_notifications SET title = 'Rajnigandha Slip Printed', message = v_info || '. Sent to Accounts for the Tally bill.'
    WHERE order_id = v_o.id AND is_read = false AND notification_type = 'VEHICLE_LOADED';
  EXCEPTION WHEN others THEN NULL;  -- a popup never stops the slip
  END;

  RETURN public.lwb_quick_slip_get(v_o.id);
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Out for delivery (Harsh / Admin) and take it back
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_quick_slip_out(p_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id uuid; v_no text; v_st text; v_n integer := 0; v_me text;
BEGIN
  IF coalesce(cardinality(p_ids), 0) = 0 THEN RAISE EXCEPTION 'Pick a slip.'; END IF;
  IF cardinality(p_ids) > 200 THEN RAISE EXCEPTION 'Max 200 at a time.'; END IF;
  SELECT coalesce(nullif(btrim(p.full_name),''),'User') INTO v_me FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active;
  FOREACH v_id IN ARRAY p_ids LOOP
    SELECT o.order_no, lower(btrim(coalesce(o.status::text,''))) INTO v_no, v_st FROM public.orders o WHERE o.id = v_id;
    IF v_no IS NULL THEN RAISE EXCEPTION 'Order not found.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.lwb_quick_slips s WHERE s.order_id = v_id) THEN
      RAISE EXCEPTION '% has no slip: assign transport first.', v_no;
    END IF;
    IF NOT public.lwb_quick_slip_can_out(v_id) THEN
      RAISE EXCEPTION 'Only Harsh (Rajnigandha Out for delivery) or Admin can mark %.', v_no;
    END IF;
    IF v_st NOT IN ('loaded','invoiced','dispatched')
       OR EXISTS (SELECT 1 FROM public.lwb_delivery_reports r WHERE r.order_id = v_id AND r.delivery_status IN ('DELIVERED','PARTIAL')) THEN
      RAISE EXCEPTION '% is already delivered / cancelled.', v_no;
    END IF;
    INSERT INTO public.lwb_po_out_delivery(order_id, out_by, out_by_name) VALUES (v_id, auth.uid(), v_me)
    ON CONFLICT (order_id) DO NOTHING;
    IF FOUND THEN v_n := v_n + 1; END IF;
  END LOOP;
  RETURN v_n;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_quick_slip_out_undo(p_order_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_quick_slip_can_out(p_order_id) THEN
    RAISE EXCEPTION 'Only Harsh (Rajnigandha Out for delivery) or Admin can take it back.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_delivery_reports r WHERE r.order_id = p_order_id) THEN
    RAISE EXCEPTION 'The driver already sent the delivery report.';
  END IF;
  DELETE FROM public.lwb_po_out_delivery WHERE order_id = p_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'It is not out for delivery.'; END IF;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 3. Slip list: + driver mobile, out for delivery, delivery status, can_out
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_quick_slip_list(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_quick_slip_role();
        v_from date := coalesce(p_from, (now() AT TIME ZONE 'Asia/Kolkata')::date);
        v_to date := coalesce(p_to, (now() AT TIME ZONE 'Asia/Kolkata')::date);
BEGIN
  IF v_role NOT IN ('admin','manager','accounts','warehouse','sales','salesman') THEN
    RAISE EXCEPTION 'Only Admin, Sales Head, Accounts, Godown or Salesman can see slips.';
  END IF;
  IF v_to < v_from OR v_to - v_from > 400 THEN RAISE EXCEPTION 'Choose up to 400 days.'; END IF;
  RETURN jsonb_build_object(
    'can_out', v_role = 'admin' OR EXISTS (SELECT 1 FROM public.lwb_companies c WHERE c.quick_slip AND auth.uid() = ANY(c.slip_out_users)),
    'slips', coalesce((
      SELECT jsonb_agg(r ORDER BY r->>'slip_at' DESC) FROM (
        SELECT jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'order_date', o.order_date,
                 'party', btrim(o.customer_name), 'status', o.status, 'driver_name', s.driver_name,
                 'driver_mobile', s.driver_mobile, 'vehicle_no', s.vehicle_no, 'slip_at', s.created_at, 'print_count', s.print_count,
                 'out_at', od.out_at, 'out_by', od.out_by_name,
                 'delivery', (SELECT r.delivery_status FROM public.lwb_delivery_reports r WHERE r.order_id = o.id
                              ORDER BY r.reported_at DESC LIMIT 1),
                 'delivered_mark', EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'DELIVERED'),
                 'total_qty', (SELECT coalesce(sum(coalesce(i.loaded_qty,0)),0) FROM public.order_items i WHERE i.order_id = o.id),
                 'total_amount', (SELECT coalesce(sum(round(coalesce(i.loaded_qty,0)::numeric * coalesce(i.rate,0)::numeric, 2)),0)
                                  FROM public.order_items i WHERE i.order_id = o.id)) AS r
        FROM public.lwb_quick_slips s JOIN public.orders o ON o.id = s.order_id
        LEFT JOIN public.lwb_po_out_delivery od ON od.order_id = o.id
        WHERE (s.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN v_from AND v_to
          AND public.lwb_company_ok(s.company_id)
          AND (v_role NOT IN ('sales','salesman') OR o.created_by = auth.uid())
        ORDER BY s.created_at DESC LIMIT 1000) x), '[]'::jsonb),
    'waiting', coalesce((
      SELECT jsonb_agg(jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'order_date', o.order_date,
               'party', btrim(o.customer_name), 'total_qty', o.total_qty, 'total_amount', o.total_amount) ORDER BY o.order_date DESC)
      FROM (SELECT o.* FROM public.orders o
            WHERE v_role IN ('admin','manager')
              AND lower(btrim(coalesce(o.status,''))) IN ('approved','approved_next','manager_approved','warehouse_approved')
              AND o.order_date >= now() - interval '30 days'
              AND NOT EXISTS (SELECT 1 FROM public.lwb_quick_slips s WHERE s.order_id = o.id)
              AND public.lwb_quick_slip_company(o.id) IS NOT NULL
              AND public.lwb_company_ok(public.lwb_quick_slip_company(o.id))
            ORDER BY o.order_date DESC LIMIT 200) o), '[]'::jsonb));
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_quick_slip_dispatch(uuid, jsonb), public.lwb_quick_slip_out(uuid[]),
  public.lwb_quick_slip_out_undo(uuid), public.lwb_quick_slip_list(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_quick_slip_dispatch(uuid, jsonb), public.lwb_quick_slip_out(uuid[]),
  public.lwb_quick_slip_out_undo(uuid), public.lwb_quick_slip_list(date, date) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

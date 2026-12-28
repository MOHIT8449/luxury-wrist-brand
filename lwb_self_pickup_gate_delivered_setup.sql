-- Self Pickup: Out for delivery at the gate = Delivered (Mohit, 21 Dec 2026, voice).
-- Mohit: a Self Pickup PO must show on Gate Pass, and once the gate marks it Out for delivery it is Delivered,
-- because the party's own vehicle takes the goods: leaving the godown is the delivery.
--
--   * Self Pickup POs were already on Gate Pass > Out (lwb_gate_board lists every loaded PO). They can only go out
--     once their Tally bill is made, like every PO (LXY-01430 on 21 Dec was waiting for its bill).
--   * New: when a Self Pickup PO is marked Out for delivery (lwb_po_out_delivery row: Gate Pass holder or Admin), it is
--     marked Delivered at once, the same way as Admin's "Delivered" mark: a lwb_admin_order_marks DELIVERED row (marked_by_role = 'GATE',
--     note "Self Pickup: delivered when it left the gate"). PO / Sales, Billing and the busy-vehicle rule already read
--     that mark.
--   * Godown Delivery / Rajnigandha POs: unchanged.
-- Needs: lwb_po_out_for_delivery_setup.sql, lwb_admin_mark_load_deliver_setup.sql. Safe to run again.
SET lock_timeout = '20s';
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_is_self_pickup(p_order uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce((SELECT upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation', ''), '|', 1))) LIKE 'SELF%'
                   -- or chosen as the transporter when the vehicle was given (28 Dec 2026)
                   OR coalesce((SELECT upper(btrim(coalesce(to_jsonb(a) ->> 'transporter_name', ''))) LIKE 'SELF%' FROM public.dispatch_assignments a
                                WHERE a.order_id = o.id ORDER BY a.updated_at DESC NULLS LAST LIMIT 1), false)
                   FROM public.orders o WHERE o.id = p_order), false)
$fn$;
REVOKE ALL ON FUNCTION public.lwb_is_self_pickup(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_is_self_pickup(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_self_pickup_out_delivered()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_st text; v_by uuid := coalesce(NEW.out_by, auth.uid());
BEGIN
  IF v_by IS NULL OR NOT public.lwb_is_self_pickup(NEW.order_id)
     OR EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = NEW.order_id AND m.kind = 'DELIVERED') THEN
    RETURN NULL;
  END IF;
  SELECT lower(btrim(coalesce(o.status::text, ''))) INTO v_st FROM public.orders o WHERE o.id = NEW.order_id;
  IF v_st NOT IN ('loaded', 'invoiced', 'dispatched') THEN RETURN NULL; END IF;
  -- orders.status is not touched: the live status list has no 'delivered', and lwb_orders_step_role_guard would stop
  -- the gate person's Out for delivery. The mark counts (28 Dec 2026).
  INSERT INTO public.lwb_admin_order_marks(order_id, kind, mark_date, old_status, note, marked_by, marked_by_name, marked_by_role)
  VALUES (NEW.order_id, 'DELIVERED', (now() AT TIME ZONE 'Asia/Kolkata')::date, v_st,
          'Self Pickup: delivered when it left the gate', v_by, left(coalesce(NEW.out_by_name, 'Gate'), 80), 'GATE')
  ON CONFLICT (order_id, kind) DO NOTHING;
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_self_pickup_out_delivered() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS lwb_self_pickup_out_delivered ON public.lwb_po_out_delivery;
CREATE TRIGGER lwb_self_pickup_out_delivered AFTER INSERT ON public.lwb_po_out_delivery
  FOR EACH ROW EXECUTE FUNCTION public.lwb_self_pickup_out_delivered();

COMMIT;
NOTIFY pgrst, 'reload schema';

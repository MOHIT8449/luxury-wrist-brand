-- LUXURY WRIST BRAND ERP — ADMIN: UNDO DELIVERED AND CANCEL THE PO IN ONE STEP (30 Dec 2026)
--
-- Runs by itself when merged to main, after lwb_admin_undo_delivered_setup.sql and lwb_order_payment_audit_fixes.sql
-- (newest lwb_head_cancel_order). Safe to run again. No table, no data is changed by this file.
--
-- Mohit (30 Dec 2026): many POs are marked Delivered together, sometimes one by mistake. Do not delete it: take
-- Delivered back and cancel it.
--   * lwb_admin_undo_cancel(order, reason): Admin only. Runs lwb_admin_undo_delivered (to Loaded) and then
--     lwb_head_cancel_order in one transaction, so the PO is either cancelled or stays Delivered as it was.
--     Same logs as the two steps: lwb_po_undo_delivered and lwb_order_audit (CANCEL).
--     Refused (nothing changes) when:
--       - the driver reported money, a payment is set on the PO, or its Tally bill is not squared,
--       - goods were returned on the PO (cancel would put the same goods in stock twice).
--     Stock: a cancelled PO does not count as goods out, so its loaded qty is back in stock.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_admin_undo_cancel(p_order_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_no text;
  v_paid numeric;
  v_undo jsonb;
BEGIN
  IF public.lwb_order_actor_role() <> 'admin' THEN
    RAISE EXCEPTION 'Only Admin can take back Delivered and cancel';
  END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Write the reason'; END IF;
  SELECT o.order_no::text INTO v_no FROM public.orders o WHERE o.id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found (deleted?). Refresh the page.'; END IF;

  IF EXISTS (SELECT 1 FROM public.lwb_driver_delivery_returns r WHERE r.order_id = p_order_id
             AND upper(coalesce(r.status, '')) NOT IN ('REJECTED','CANCELLED'))
     OR EXISTS (SELECT 1 FROM public.lwb_gate_returns r WHERE r.order_id = p_order_id
                AND upper(coalesce(r.status, '')) NOT IN ('REJECTED','CANCELLED'))
     OR EXISTS (SELECT 1 FROM public.lwb_party_returns r WHERE r.order_id = p_order_id AND r.cancelled_at IS NULL)
     OR EXISTS (SELECT 1 FROM public.sales_returns r WHERE r.order_id = p_order_id
                AND lower(btrim(coalesce(r.approval_status, ''))) <> 'rejected') THEN
    RAISE EXCEPTION 'PO % has a goods return. Cancel that return first, or the goods come in stock twice', v_no;
  END IF;

  -- lwb_head_cancel_order looks at money only when a Tally bill is there
  v_paid := public.lwb_order_office_paid(p_order_id);
  IF v_paid > 0.5 THEN
    RAISE EXCEPTION 'Rs % is already received on PO %. Take that payment off the PO first (Billing & Outstanding)', round(v_paid, 2), v_no;
  END IF;

  v_undo := public.lwb_admin_undo_delivered(p_order_id, 'LOADED', p_reason);
  PERFORM public.lwb_head_cancel_order(p_order_id, p_reason, NULL);
  RETURN v_undo || jsonb_build_object('status', 'cancelled');
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_admin_undo_cancel(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_admin_undo_cancel(uuid, text) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

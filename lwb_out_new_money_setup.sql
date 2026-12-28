-- Did the party give money for this PO? Used by lwb_out_day (lwb_payment_delivered_setup.sql) and lwb_paid_deliver_sweep
-- (lwb_paid_delivered_auto_setup.sql). Its own file, so it runs before both (files of one merge run by name). Safe to run again.
-- money for this PO from a receipt entered after p_since (an old advance put on the bill is not the party paying for these goods)
CREATE OR REPLACE FUNCTION public.lwb_out_new_money(p_order uuid, p_since timestamptz)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.order_id = p_order AND p.cancelled_at IS NULL AND p.amount > 0 AND p.created_at > p_since)
      OR EXISTS (SELECT 1 FROM public.lwb_party_allocs a WHERE a.order_id = p_order AND a.cancelled_at IS NULL AND a.amount > 0
                 AND (SELECT min(r.created_at) FROM public.lwb_tally_payments r WHERE r.receipt_id = a.receipt_id) > p_since)
$fn$;
REVOKE ALL ON FUNCTION public.lwb_out_new_money(uuid, timestamptz) FROM PUBLIC, anon, authenticated;

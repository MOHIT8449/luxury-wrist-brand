-- Payment already collected = Delivered, for POs of an earlier day (Mohit, 28 Dec 2026): "the old POs whose payment is
-- collected, show them Delivered". They had left the godown and were paid, but nobody had pressed Delivered.
--   lwb_paid_deliver_sweep()   runs every 10 minutes (and once now). Marks Delivered when all of this is true:
--     * loaded before today (the day changes at 4 AM) and sent out at the gate or on a trip; Self Pickup: sent out is enough
--     * the party gave money for it after loading, any amount (Self Pickup: after the PO was made): goods delivered, the
--       rest stays in Outstanding. Or the bill is paid up to Rs 500 and 2%. An old advance alone never closes a PO
--     * no driver report, no Delivered mark, and nobody took a Delivered mark back
-- Today's vehicles are not touched: the Cashier enters the payment and that marks them.
-- marked_by = who entered the last payment, marked_by_name = 'Payment received', marked_by_role = 'AUTO'.
-- Needs: lwb_payment_delivered_setup.sql. Safe to run again.

-- Admin pressed Undo Delivered: never marked by itself again
CREATE TABLE IF NOT EXISTS public.lwb_paid_deliver_skip (order_id uuid PRIMARY KEY, at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.lwb_paid_deliver_skip ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_paid_deliver_skip FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_paid_deliver_skip_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  INSERT INTO public.lwb_paid_deliver_skip(order_id) VALUES (OLD.order_id) ON CONFLICT (order_id) DO NOTHING;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_paid_deliver_skip_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_paid_deliver_skip ON public.lwb_admin_order_marks;
CREATE TRIGGER lwb_paid_deliver_skip AFTER DELETE ON public.lwb_admin_order_marks
  FOR EACH ROW WHEN (OLD.kind = 'DELIVERED') EXECUTE FUNCTION public.lwb_paid_deliver_skip_trg();

CREATE OR REPLACE FUNCTION public.lwb_paid_deliver_sweep()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date;
  v_r record; v_n integer := 0;
BEGIN
  FOR v_r IN
    WITH o AS (
      SELECT o.id, lower(btrim(o.status::text)) AS st, t.amount AS bill, public.lwb_order_office_paid(o.id) AS paid,
        upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) LIKE 'SELF%'
          OR upper(btrim(coalesce(to_jsonb(a) ->> 'transporter_name',''))) LIKE 'SELF%' AS self,
        a.loading_completed_at AS loaded_at, coalesce((to_jsonb(o) ->> 'created_at')::timestamptz, o.order_date) AS made_at
      FROM public.orders o
      JOIN public.lwb_tally_invoices t ON t.order_id = o.id
      LEFT JOIN LATERAL (SELECT * FROM public.dispatch_assignments da WHERE da.order_id = o.id
                         ORDER BY da.updated_at DESC NULLS LAST LIMIT 1) a ON true
      WHERE lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched')
        AND upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1))) NOT LIKE 'DIRECT%'
        AND (EXISTS (SELECT 1 FROM public.lwb_po_out_delivery x WHERE x.order_id = o.id)
             OR EXISTS (SELECT 1 FROM public.lwb_dtrip d WHERE o.id = ANY (d.stops) AND d.status IN ('STARTED','RETURNING','CLOSED')))
        AND NOT EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = o.id)
        AND NOT EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'DELIVERED')
        AND NOT EXISTS (SELECT 1 FROM public.lwb_paid_deliver_skip s WHERE s.order_id = o.id)
        AND o.order_date >= now() - interval '60 days')
    SELECT o.*, p.created_by
    FROM o JOIN LATERAL (
      SELECT q.created_by, q.created_at FROM (
        SELECT y.created_by, y.created_at FROM public.lwb_tally_payments y WHERE y.order_id = o.id AND y.cancelled_at IS NULL
        UNION ALL
        SELECT z.created_by, z.created_at FROM public.lwb_party_allocs z WHERE z.order_id = o.id AND z.cancelled_at IS NULL) q
      WHERE q.created_by IS NOT NULL ORDER BY q.created_at DESC LIMIT 1) p ON true
    WHERE o.bill > 0 AND o.paid > 0
      AND (public.lwb_out_new_money(o.id, CASE WHEN o.self THEN o.made_at ELSE o.loaded_at END)
           OR (o.bill - o.paid <= greatest(0.5, least(500, o.bill * 0.02)) AND (o.self OR p.created_at > o.loaded_at)))
      AND (o.self OR ((o.loaded_at AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date < v_today))
  LOOP
    INSERT INTO public.lwb_admin_order_marks(order_id, kind, mark_date, old_status, note, marked_by, marked_by_name, marked_by_role)
    VALUES (v_r.id, 'DELIVERED', (now() AT TIME ZONE 'Asia/Kolkata')::date, v_r.st,
      'Payment collected · paid Rs ' || rtrim(to_char(v_r.paid,'FM999999990.##'),'.') || ' of Rs ' || rtrim(to_char(v_r.bill,'FM999999990.##'),'.'),
      v_r.created_by, 'Payment received', 'AUTO')
    ON CONFLICT (order_id, kind) DO NOTHING;
    CONTINUE WHEN NOT FOUND;
    -- the rest is not asked again at night
    IF v_r.bill - v_r.paid > 0.5 THEN
      INSERT INTO public.lwb_out_reports(order_id, day, answer, by_user, by_name)
      VALUES (v_r.id, v_today, 'CREDIT', v_r.created_by, 'Payment received');
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_paid_deliver_sweep() FROM PUBLIC, anon, authenticated;

DO $c$
DECLARE v_n integer := public.lwb_paid_deliver_sweep();
BEGIN
  RAISE NOTICE 'LWB-REPORT paid POs marked Delivered: %', v_n;
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lwb_paid_deliver_sweep') THEN
      PERFORM cron.schedule('lwb_paid_deliver_sweep', '6-59/10 * * * *', 'SELECT public.lwb_paid_deliver_sweep()');
    END IF;
  END IF;
END $c$;

-- Money left on delivered goods: a bell to the sales side at 9 PM (Mohit, 28 Dec 2026, voice).
-- "Bill 50,000, the party gave 20,000: the PO is Delivered. At night the sales side is told 20,000 came, 30,000 is
-- outstanding, talk to this party." One bell per person: a salesman gets the parties of his own POs, Sales Heads and
-- Admin get all. Each PO is told once, the night after it is delivered. A difference up to Rs 500 and 2% is not told.
-- Reads the day report (lwb_out_day), so run after lwb_payment_delivered_setup.sql. ERP bell + phone alert, no WhatsApp.
-- POs made by Admin (lwb_admin_po_private_setup.sql) go to Admin only. Safe to run again.
CREATE TABLE IF NOT EXISTS public.lwb_out_sales_told (order_id uuid PRIMARY KEY, day date NOT NULL, at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.lwb_out_sales_told ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_out_sales_told FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_out_sales_night()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_day date := (now() AT TIME ZONE 'Asia/Kolkata' - interval '4 hours')::date;
  v_admin uuid; v_was text := coalesce(current_setting('request.jwt.claim.sub', true), ''); v_was2 text := coalesce(current_setting('request.jwt.claims', true), '');
  v_rows jsonb; v_n integer := 0; u record; v_ids uuid[];
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('lwb_out_sales_night')) THEN RETURN 0; END IF;
  SELECT p.id INTO v_admin FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin' ORDER BY p.full_name LIMIT 1;
  IF v_admin IS NULL THEN RETURN 0; END IF;
  -- the day report is read as Admin (the timer has no login), then put back
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true), set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);
  v_rows := public.lwb_out_day(v_day) -> 'rows';
  PERFORM set_config('request.jwt.claim.sub', v_was, true), set_config('request.jwt.claims', v_was2, true);

  FOR u IN
    WITH d AS (
      SELECT (e ->> 'order_id')::uuid AS id, e ->> 'order_no' AS no, coalesce(e ->> 'pay_party', e ->> 'party') AS party,
        (e ->> 'bill_amount')::numeric AS bill, coalesce((e ->> 'paid')::numeric, 0) AS paid
      FROM jsonb_array_elements(v_rows) e
      WHERE NOT (e ->> 'open')::boolean AND NOT (e ->> 'not_delivered')::boolean AND e ->> 'bill_amount' IS NOT NULL),
    x AS (
      SELECT d.*, d.bill - d.paid AS due,
        EXISTS (SELECT 1 FROM public.orders o WHERE o.id = d.id AND o.created_by = ANY (public.lwb_admin_po_makers())) AS own
      FROM d
      WHERE d.bill - d.paid > greatest(0.5, least(500, d.bill * 0.02))
        AND NOT EXISTS (SELECT 1 FROM public.lwb_out_sales_told t WHERE t.order_id = d.id)),
    w AS (
      SELECT s.id AS uid, x.* FROM x CROSS JOIN LATERAL public.lwb_order_salesmen(x.id) AS s(id) WHERE NOT x.own
      UNION
      SELECT p.id, x.* FROM x JOIN public.user_profiles p
        ON p.active AND (lower(btrim(p.role)) = 'admin' OR (lower(btrim(p.role)) = 'manager' AND NOT x.own))),
    r AS (SELECT w.*, row_number() OVER (PARTITION BY w.uid ORDER BY w.due DESC, w.no) AS k FROM w)
    SELECT r.uid, count(*) AS n, sum(r.paid) AS paid, sum(r.due) AS due, array_agg(r.id) AS ids,
      string_agg(r.party || ' (' || r.no || '): Rs ' || to_char(round(r.paid),'FM99,99,99,990') || ' came, Rs ' || to_char(round(r.due),'FM99,99,99,990') || ' left', '. ' ORDER BY r.k)
        FILTER (WHERE r.k <= 8) AS list
    FROM r GROUP BY r.uid
  LOOP
    INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
    VALUES (u.uid, 'Delivered, Rs ' || to_char(round(u.due),'FM99,99,99,990') || ' left from ' || u.n || CASE WHEN u.n = 1 THEN ' PO' ELSE ' POs' END,
      u.list || CASE WHEN u.n > 8 THEN '. + ' || (u.n - 8) || ' more' ELSE '' END || '. Please talk to the party about the balance.', 'PAYMENT_LEFT_NIGHT');
    v_ids := v_ids || u.ids; v_n := v_n + 1;
  END LOOP;
  INSERT INTO public.lwb_out_sales_told(order_id, day) SELECT DISTINCT i, v_day FROM unnest(v_ids) i ON CONFLICT (order_id) DO NOTHING;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_out_sales_night() FROM PUBLIC, anon, authenticated;

DO $c$ BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lwb_out_sales_night') THEN
      PERFORM cron.schedule('lwb_out_sales_night', '30 15 * * *', 'SELECT public.lwb_out_sales_night()');   -- 9:00 PM IST
    END IF;
  END IF;
END $c$;

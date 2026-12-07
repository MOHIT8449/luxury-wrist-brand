-- LUXURY WRIST BRAND ERP — DRIVER DASHBOARD: MY TRIPS DATE-WISE (Mohit, 7 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. Read only: no order, bill, stock, payment or ledger
-- row is changed.
--
-- Mohit: every login gets its own Dashboard; the driver sees his trips. The delivery list keeps a delivered PO
-- only 12 hours, so this gives the driver his own day-wise totals for the last days:
--   lwb_driver_my_days(p_days) -> [{day, trips, pos, delivered, not_delivered, cases, amount, cash}] newest first.
-- Only the logged-in Driver's own vehicles (Login Mobile = driver mobile on the vehicle, same rule as the
-- delivery list, lwb_driver_phone_matches). Any other login gets an empty list.
-- Day = delivery report day, else loading done day, else the day the vehicle was given.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_driver_my_days(p_days int DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text; v_mobile text;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_from date := (now() AT TIME ZONE 'Asia/Kolkata')::date - least(greatest(coalesce(p_days, 30), 1), 92) + 1;
BEGIN
  SELECT lower(btrim(p.role)), p.mobile INTO v_role, v_mobile
    FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS DISTINCT FROM 'driver' OR coalesce(btrim(v_mobile), '') = '' THEN RETURN '[]'::jsonb; END IF;

  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'day', x.day, 'trips', x.trips, 'pos', x.pos, 'delivered', x.delivered, 'not_delivered', x.nd,
             'cases', x.cases, 'amount', x.amount, 'cash', x.cash) ORDER BY x.day DESC)
    FROM (
      SELECT e.day,
             count(DISTINCT coalesce(e.trip, e.vkey)) AS trips,
             count(*) AS pos,
             count(*) FILTER (WHERE e.ds IN ('DELIVERED','PARTIAL')) AS delivered,
             count(*) FILTER (WHERE e.ds = 'NOT_DELIVERED') AS nd,
             coalesce(sum(e.cases) FILTER (WHERE e.ds IN ('DELIVERED','PARTIAL')), 0) AS cases,
             coalesce(sum(e.amount) FILTER (WHERE e.ds IN ('DELIVERED','PARTIAL')), 0) AS amount,
             coalesce(sum(e.cash), 0) AS cash
      FROM (
        SELECT (coalesce(d.reported_at, a.loading_completed_at, a.assigned_at) AT TIME ZONE 'Asia/Kolkata')::date AS day,
               to_jsonb(a) ->> 'trip_id' AS trip,
               upper(regexp_replace(coalesce(a.vehicle_no, ''), '[^A-Za-z0-9]', '', 'g')) AS vkey,
               d.delivery_status AS ds, coalesce(o.total_qty, 0) AS cases, coalesce(o.total_amount, 0) AS amount,
               coalesce(d.cash_reported, 0) AS cash
        FROM (SELECT DISTINCT ON (x.order_id) x.* FROM public.dispatch_assignments x
               WHERE x.order_id IS NOT NULL AND public.lwb_driver_phone_matches(v_mobile, x.driver_mobile)
               ORDER BY x.order_id, x.assigned_at DESC NULLS LAST) a
        JOIN public.orders o ON o.id = a.order_id
        LEFT JOIN public.lwb_delivery_reports d ON d.order_id = o.id
        WHERE lower(coalesce(o.status, '')) NOT IN ('cancelled','canceled','rejected','deleted')
      ) e
      WHERE e.day BETWEEN v_from AND v_today
      GROUP BY e.day
    ) x), '[]'::jsonb);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_driver_my_days(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_driver_my_days(int) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Check: 1 row, ok = true
SELECT 'driver_my_days' AS item, to_regprocedure('public.lwb_driver_my_days(int)') IS NOT NULL AS ok;

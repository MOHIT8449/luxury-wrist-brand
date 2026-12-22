-- LUXURY WRIST BRAND ERP — USER ACTIVITY (who works when, and what came of it). Admin only, read-only.
--
-- Applied automatically on merge (Supabase apply workflow). Safe to run again.
--
-- Mohit (22 Dec 2026): a page for Admin with a heatmap (user x hour / day), outcome totals and a log.
-- Page: user-activity.html. No new recording: everything is read from lwb_change_log (since 5 Nov 2026).
--
-- One ACTION = everything one login saved for one PO in the same minute with the same outcome; anything that is
-- not about one PO = one save (saves without a record name, e.g. 40 purchase steps ticked together, count once a minute).
-- So a PO of 8 items is one action, not 9.
-- Outcome: REJECTED, APPROVED (also verified / confirmed), REMOVED (deleted or cancelled), ADDED, EDITED.
-- Left out: rows without a login (GPS, attendance import, timers), screens opened, prints, sync and task reminders.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_user_activity_base(p_from timestamptz, p_to timestamptz)
RETURNS TABLE (main_id bigint, at timestamptz, user_id uuid, order_id text, outcome text, new_status text, saves bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH l AS MATERIALIZED (
    SELECT c.id, c.changed_at, c.user_id, c.table_name AS t, c.action AS a, c.row_id, c.row_label, c.changes AS ch,
           CASE WHEN c.action = 'UPDATE' THEN lower(c.changes->'status'->>1) END AS st
    FROM public.lwb_change_log c
    WHERE c.changed_at >= p_from AND c.changed_at < p_to AND c.user_id IS NOT NULL
      AND c.table_name <> ALL (ARRAY['lwb_order_push_notes','lwb_task_auto_run','lwb_whats_new_seen','lwb_login_otp_days',
                                     'lwb_view_as_sessions','lwb_po_prints'])
      AND c.table_name !~ '^lwb_(gsync|gps|pg)_'
      -- Task reminders and sirens fire while somebody has a page open; they are not that person's work.
      AND NOT (c.table_name = 'lwb_tasks' AND c.action = 'UPDATE'
               AND NOT (c.changes ?| ARRAY['status','closed_by','update_count','title','due_date','assigned_to']))
  ), r AS (
    SELECT l.id, l.changed_at, l.user_id, l.t, l.a, l.st, coalesce(btrim(l.row_label), '') AS lab,
      -- A tick / mark on something that exists already is an edit, not a new entry.
      l.a = 'INSERT' AND l.t NOT IN ('lwb_admin_order_marks','lwb_order_landing','lwb_purchase_stage','lwb_po_out_delivery') AS is_new,
      coalesce(CASE WHEN l.t = 'orders' THEN l.row_id WHEN l.a <> 'UPDATE' THEN l.ch->>'order_id' END,
               oi.order_id::text, da.order_id::text) AS oid,
      -- Which row names the action: the PO first, then the main record, then its lines and side entries.
      CASE WHEN l.t = 'orders' THEN 1
           WHEN l.t IN ('lwb_bill_changes','lwb_tally_payments','lwb_goods_inward','lwb_party_returns','lwb_quick_slips') THEN 2
           WHEN l.t = 'lwb_customer_master' THEN 4
           WHEN l.t IN ('order_items','lwb_goods_inward_items','lwb_party_return_items') THEN 6
           WHEN l.t = 'lwb_tasks' THEN 7
           WHEN l.t IN ('lwb_party_allocs','lwb_task_updates','lwb_inventory_movements','lwb_admin_order_marks','lwb_order_landing') THEN 8
           ELSE 5 END AS rk,
      l.a = 'UPDATE' AND 'rejected' IN (coalesce(l.st, ''), coalesce(lower(l.ch->'ask_status'->>1), ''), coalesce(lower(l.ch->'geo_status'->>1), '')) AS rej,
      CASE WHEN l.a = 'UPDATE' THEN coalesce(l.st, '') = 'approved' OR coalesce(lower(l.ch->'ask_status'->>1), '') = 'approved'
                OR coalesce(lower(l.ch->'geo_status'->>1), '') = 'confirmed' OR l.ch->'approved_by'->>1 IS NOT NULL
                OR l.ch->'verified_by'->>1 IS NOT NULL OR l.ch->'decided_by'->>1 IS NOT NULL
           ELSE l.a = 'INSERT' AND l.t = 'lwb_acc_verify' END AS app,
      l.a = 'UPDATE' AND (coalesce(l.st, '') IN ('cancelled','canceled','deleted') OR l.ch->'cancelled_by'->>1 IS NOT NULL
                          OR l.ch->'removed_by'->>1 IS NOT NULL) AS can
    FROM l
    LEFT JOIN public.order_items oi ON l.t = 'order_items' AND l.a = 'UPDATE' AND oi.id::text = l.row_id
    LEFT JOIN public.dispatch_assignments da ON l.t = 'dispatch_assignments' AND l.a = 'UPDATE' AND da.id::text = l.row_id
  ), s AS (      -- one save (all rows of one save carry the same time)
    SELECT r.user_id, r.changed_at, (array_agg(r.id ORDER BY r.rk, r.id))[1] AS main_id, min(r.rk) AS rk,
      CASE WHEN min(r.oid) = max(r.oid) THEN min(r.oid) END AS oid,
      (array_agg(r.st ORDER BY r.rk, r.id))[1] AS st,
      (array_agg(CASE WHEN r.lab = '' THEN r.t END ORDER BY r.rk, r.id))[1] AS bulk,
      CASE WHEN bool_or(r.rej) THEN 'REJECTED' WHEN bool_or(r.app) THEN 'APPROVED'
           WHEN bool_or(r.can) OR bool_and(r.a = 'DELETE') THEN 'REMOVED'
           WHEN (array_agg(r.is_new ORDER BY r.rk, r.id))[1] THEN 'ADDED' ELSE 'EDITED' END AS outcome
    FROM r GROUP BY r.user_id, r.changed_at
  )
  SELECT (array_agg(s.main_id ORDER BY s.rk, s.main_id DESC))[1], max(s.changed_at), s.user_id, s.oid, s.outcome,
         (array_agg(s.st ORDER BY (s.st IS NULL), s.rk, s.main_id DESC))[1], count(*)
  FROM s
  GROUP BY s.user_id, s.outcome, s.oid, date_trunc('minute', s.changed_at), CASE WHEN s.oid IS NULL THEN s.bulk END,
           CASE WHEN s.oid IS NULL AND s.bulk IS NULL THEN s.main_id END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_user_activity_base(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;

-- Heatmap and totals. Dates are India dates (inclusive). prev = the same number of days just before p_from.
CREATE OR REPLACE FUNCTION public.lwb_user_activity_summary(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_days int := p_to - p_from + 1; v_start timestamptz; v_mid timestamptz; v_end timestamptz; v_first timestamptz; r jsonb;
BEGIN
  IF NOT public.lwb_change_log_admin() THEN RAISE EXCEPTION 'Admin only.'; END IF;
  IF v_days IS NULL OR v_days < 1 OR v_days > 400 THEN RAISE EXCEPTION 'Select a period of 1 to 400 days.'; END IF;
  v_mid := p_from::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_end := (p_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_start := (p_from - v_days)::timestamp AT TIME ZONE 'Asia/Kolkata';
  SELECT min(changed_at) INTO v_first FROM public.lwb_change_log;
  WITH b AS MATERIALIZED (
    SELECT x.user_id, x.outcome, x.at >= v_mid AS cur, (x.at AT TIME ZONE 'Asia/Kolkata') AS t
    FROM public.lwb_user_activity_base(v_start, v_end) x
  )
  SELECT jsonb_build_object(
    'since', (v_first AT TIME ZONE 'Asia/Kolkata')::date,
    -- Compare only when the whole earlier period was recorded.
    'prev_ok', v_first IS NOT NULL AND v_first < v_start + interval '1 day',
    'users', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(p.full_name, 'Unknown login'), 'role', lower(btrim(p.role)), 'active', p.active IS TRUE))
                       FROM public.user_profiles p WHERE p.active IS TRUE OR p.id IN (SELECT b.user_id FROM b WHERE b.cur)), '[]'::jsonb),
    'hours', coalesce((SELECT jsonb_agg(jsonb_build_array(q.user_id, q.h, q.outcome, q.n))
                       FROM (SELECT b.user_id, extract(hour FROM b.t)::int AS h, b.outcome, count(*) AS n FROM b WHERE b.cur GROUP BY 1, 2, 3) q), '[]'::jsonb),
    'days', coalesce((SELECT jsonb_agg(jsonb_build_array(q.user_id, q.d, q.n))
                      FROM (SELECT b.user_id, b.t::date AS d, count(*) AS n FROM b WHERE b.cur GROUP BY 1, 2) q), '[]'::jsonb),
    'prev', coalesce((SELECT jsonb_agg(jsonb_build_array(q.user_id, q.outcome, q.n))
                      FROM (SELECT b.user_id, b.outcome, count(*) AS n FROM b WHERE NOT b.cur GROUP BY 1, 2) q), '[]'::jsonb))
  INTO r;
  RETURN r;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_user_activity_summary(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_user_activity_summary(date, date) TO authenticated;

-- The log, newest first. p_hour = hour of the day (0-23), p_q = PO no., party or record name.
CREATE OR REPLACE FUNCTION public.lwb_user_activity_log(
  p_from date, p_to date, p_users uuid[] DEFAULT NULL, p_outcome text DEFAULT NULL, p_hour integer DEFAULT NULL,
  p_q text DEFAULT NULL, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_q text := nullif(btrim(coalesce(p_q, '')), ''); r jsonb;
BEGIN
  IF NOT public.lwb_change_log_admin() THEN RAISE EXCEPTION 'Admin only.'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from >= 400 THEN RAISE EXCEPTION 'Select a period of 1 to 400 days.'; END IF;
  WITH f AS MATERIALIZED (
    SELECT b.*, c.table_name, c.action, c.row_id, c.row_label, c.changes, o.order_no, o.customer_name, o.total_amount,
           o.status AS order_status, o.approved_by, o.cancelled_by
    FROM public.lwb_user_activity_base(p_from::timestamp AT TIME ZONE 'Asia/Kolkata', (p_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata') b
    JOIN public.lwb_change_log c ON c.id = b.main_id
    LEFT JOIN public.orders o ON o.id::text = b.order_id
    WHERE (p_users IS NULL OR b.user_id = ANY (p_users))
      AND (p_hour IS NULL OR extract(hour FROM b.at AT TIME ZONE 'Asia/Kolkata') = p_hour)
      AND (v_q IS NULL OR c.row_label ILIKE '%' || v_q || '%' OR o.order_no ILIKE '%' || v_q || '%' OR o.customer_name ILIKE '%' || v_q || '%')
  ), pg AS (
    SELECT * FROM f WHERE nullif(p_outcome, '') IS NULL OR f.outcome = p_outcome
    ORDER BY f.at DESC, f.main_id DESC
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 500) OFFSET greatest(coalesce(p_offset, 0), 0)
  )
  SELECT jsonb_build_object(
    'counts', coalesce((SELECT jsonb_object_agg(q.outcome, q.n) FROM (SELECT f.outcome, count(*) AS n FROM f GROUP BY 1) q), '{}'::jsonb),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', pg.main_id, 'at', pg.at, 'user_id', pg.user_id, 'tbl', pg.table_name, 'act', pg.action, 'outcome', pg.outcome, 'st', pg.new_status,
        'label', pg.row_label, 'saves', pg.saves, 'changes', pg.changes, 'po', pg.order_no, 'party', pg.customer_name, 'amount', pg.total_amount, 'po_status', pg.order_status,
        'po_by', coalesce(pc.full_name, pa.full_name),
        'dec', d.outcome, 'dec_by', dp.full_name) ORDER BY pg.at DESC, pg.main_id DESC)
      FROM pg
      LEFT JOIN public.user_profiles pa ON pa.id::text = pg.approved_by::text
      LEFT JOIN public.user_profiles pc ON pc.id::text = pg.cancelled_by::text AND lower(pg.order_status) IN ('cancelled','canceled')
      -- An entry that is not a PO: the first later approve / reject saved on the same record.
      LEFT JOIN LATERAL (
        SELECT n.user_id, CASE WHEN 'rejected' IN (coalesce(lower(n.changes->'status'->>1), ''), coalesce(lower(n.changes->'geo_status'->>1), '')) THEN 'REJECTED' ELSE 'APPROVED' END AS outcome
        FROM public.lwb_change_log n
        WHERE pg.table_name NOT IN ('orders','order_items','dispatch_assignments') AND pg.outcome IN ('ADDED','EDITED') AND n.table_name = pg.table_name AND n.row_id = pg.row_id
          AND n.action = 'UPDATE' AND n.user_id IS NOT NULL AND n.changed_at > pg.at
          AND (lower(n.changes->'status'->>1) IN ('approved','rejected') OR lower(n.changes->'geo_status'->>1) IN ('confirmed','rejected')
               OR n.changes->'approved_by'->>1 IS NOT NULL OR n.changes->'verified_by'->>1 IS NOT NULL OR n.changes->'decided_by'->>1 IS NOT NULL)
        ORDER BY n.changed_at LIMIT 1) d ON true
      LEFT JOIN public.user_profiles dp ON dp.id = d.user_id), '[]'::jsonb))
  INTO r;
  RETURN r;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_user_activity_log(date, date, uuid[], text, integer, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_user_activity_log(date, date, uuid[], text, integer, text, integer, integer) TO authenticated;

COMMIT;

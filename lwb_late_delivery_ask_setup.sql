-- LUXURY WRIST BRAND ERP — LATE DELIVERY: THE SALES HEAD GIVES AN UPDATE (27 Dec 2026, Mohit)
--
-- Mohit: goods that leave the godown are delivered the same day, almost always. When a PO is still open after a time
-- limit, the Sales Head gets a task and a popup asking what happened, and answers there.
--
-- Which POs: the open POs of the busy-vehicle rule (lwb_load_open_all with no delivery entry, lwb_load_busy_all).
--   Out for delivery        -> asked from 8 AM of the next day: the Cashier answers the same evening first (lwb_payment_delivered_setup.sql)
--   loaded, not marked Out  -> asked after 8 PM of the next day (the vehicle stays busy the same way)
--   A start after 8 PM counts as the next day. Change the limit in lwb_late_dlv_rule (limit_time, out_time, out_days, loaded_days, is_on).
--   Not asked: POs with no vehicle yet, Self Pickup, Direct Vehicle, quick slips.
-- Who: the Sales Head who made the PO, else the Sales Head of its salesman, else Admin.
-- Answers: DELIVERED (with date), ON_WAY, SHOP_CLOSED, COMING_BACK, NOT_SENT (loaded only). All except DELIVERED carry the
--   day to ask again.
-- DELIVERED does not close the PO: only the driver, the Cashier (Vehicle Return) or Admin does (rule of 30 Nov 2026,
--   lwb_po_step_roles_setup.sql). It goes to Admin, whose Confirm runs lwb_admin_mark_order. "Not delivered" asks the
--   Sales Head again.
--
-- Run after: lwb_loading_close_rule_setup.sql, lwb_task_auto_links_setup.sql, lwb_admin_mark_load_deliver_setup.sql,
--   lwb_rate_ask_head_only_setup.sql.
-- Data: adds two tables. No order, stock, bill, payment or ledger row changes until Admin confirms. Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_late_dlv_rule (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_on boolean NOT NULL DEFAULT true,
  limit_time time NOT NULL DEFAULT '20:00',
  out_time time NOT NULL DEFAULT '08:00',
  out_days integer NOT NULL DEFAULT 1 CHECK (out_days BETWEEN 0 AND 10),
  loaded_days integer NOT NULL DEFAULT 1 CHECK (loaded_days BETWEEN 0 AND 10)
);
INSERT INTO public.lwb_late_dlv_rule(id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.lwb_late_dlv_rule ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_late_dlv_rule FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_late_dlv_updates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  answer text NOT NULL CHECK (answer IN ('DELIVERED','ON_WAY','SHOP_CLOSED','COMING_BACK','NOT_SENT')),
  on_date date NOT NULL,            -- DELIVERED: the delivery day. Others: the day to ask again.
  note text CHECK (length(note) <= 200),
  by_user uuid NOT NULL,
  by_name text,
  at timestamptz NOT NULL DEFAULT now(),
  decision text CHECK (decision IN ('YES','NO')),   -- Admin, for DELIVERED only
  decided_by uuid,
  decided_at timestamptz,
  decided_note text CHECK (length(decided_note) <= 200)
);
CREATE INDEX IF NOT EXISTS lwb_late_dlv_updates_order_idx ON public.lwb_late_dlv_updates(order_id, id DESC);
ALTER TABLE public.lwb_late_dlv_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_late_dlv_updates FROM PUBLIC, anon, authenticated;

-- Every open PO past its limit with its owner and last answer. state: ASK (answer needed), CONFIRM (Admin), WAIT (asked again later).
CREATE OR REPLACE FUNCTION public.lwb_late_dlv_rows()
RETURNS TABLE(order_id uuid, order_no text, party text, vehicle_no text, driver_name text, driver_mobile text, order_day date,
              stage text, since timestamptz, due timestamptz, owner uuid, owner_name text, state text,
              upd_id bigint, answer text, on_date date, note text, by_name text, back_note text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH r AS (SELECT * FROM public.lwb_late_dlv_rule WHERE id = 1 AND is_on),
  c AS (SELECT count_from FROM public.lwb_load_rule WHERE id = 1),
  adm AS (SELECT p.id FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
          ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1),
  x AS (
    SELECT o.*, 'OUT' AS stage FROM c, public.lwb_load_open_all(c.count_from) o WHERE o.need = 'DELIVERY'
    UNION ALL
    SELECT b.*, 'LOADED' FROM c, public.lwb_load_busy_all(c.count_from) b),
  s AS (
    SELECT x.*, coalesce(CASE WHEN x.stage = 'OUT' THEN coalesce(
        (SELECT g.out_at FROM public.lwb_po_out_delivery g WHERE g.order_id = x.order_id),
        (SELECT min(t.started_at) FROM public.lwb_dtrip t WHERE x.order_id = ANY (t.stops))) END, x.loaded_at) AS since
    FROM x),
  d AS (
    SELECT s.*, r.limit_time,
      (((s.since AT TIME ZONE 'Asia/Kolkata') + (interval '24 hours' - r.limit_time::interval))::date
        + CASE WHEN s.stage = 'OUT' THEN r.out_days ELSE r.loaded_days END
        + CASE WHEN s.stage = 'OUT' THEN r.out_time ELSE r.limit_time END) AT TIME ZONE 'Asia/Kolkata' AS due
    FROM s CROSS JOIN r)
  SELECT d.order_id, d.order_no, d.party, d.vehicle_no, d.driver_name, d.driver_mobile,
    (o.order_date AT TIME ZONE 'Asia/Kolkata')::date, d.stage, d.since, d.due, w.id, w.full_name,
    CASE WHEN u.id IS NULL OR u.decision IS NOT NULL THEN 'ASK'
         WHEN u.answer = 'DELIVERED' THEN 'CONFIRM'
         WHEN now() >= (u.on_date + d.limit_time) AT TIME ZONE 'Asia/Kolkata' THEN 'ASK'
         ELSE 'WAIT' END,
    u.id, u.answer, u.on_date, u.note, u.by_name, CASE WHEN u.decision = 'NO' THEN coalesce(u.decided_note, 'Not delivered') END
  FROM d
  JOIN public.orders o ON o.id = d.order_id
  LEFT JOIN LATERAL (SELECT * FROM public.lwb_late_dlv_updates z WHERE z.order_id = d.order_id ORDER BY z.id DESC LIMIT 1) u ON true
  LEFT JOIN public.user_profiles w ON w.id = coalesce(
    (SELECT p.id FROM public.user_profiles p WHERE p.id = o.created_by AND p.active AND lower(btrim(p.role)) = 'manager'),
    public.lwb_rate_ask_head(o.created_by, o.customer_name), (SELECT adm.id FROM adm))
  WHERE now() >= d.due
$fn$;

-- The popup: what the logged-in Admin / Sales Head has to answer, what Admin has to confirm, and answers already given.
CREATE OR REPLACE FUNCTION public.lwb_late_dlv_board()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Only Admin or a Sales Head'; END IF;
  RETURN (SELECT jsonb_build_object(
      'limit', (SELECT to_char(limit_time, 'HH24:MI') FROM public.lwb_late_dlv_rule WHERE id = 1),
      'ask', coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.since) FILTER (WHERE l.state = 'ASK' AND l.owner = auth.uid()), '[]'::jsonb),
      'confirm', coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.since) FILTER (WHERE l.state = 'CONFIRM' AND v_role = 'admin'), '[]'::jsonb),
      'told', coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.since) FILTER (WHERE l.state = 'WAIT' OR (l.state = 'CONFIRM' AND v_role <> 'admin')), '[]'::jsonb))
    FROM public.lwb_late_dlv_rows() l WHERE v_role = 'admin' OR l.owner = auth.uid());
END;
$fn$;

-- Tasks: LATE_DELIVERY to each owner (one step per PO), LATE_DELIVERY_OK to Admin. They close by themselves.
CREATE OR REPLACE FUNCTION public.lwb_late_dlv_task_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  g record; t record; v_admin uuid; v_res text; v_out jsonb := '{}'::jsonb; v_keys text[] := '{}';
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('lwb_late_dlv'));
  SELECT p.id INTO v_admin FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  FOR g IN
    WITH l AS (
      SELECT CASE WHEN z.state = 'ASK' THEN 'LATE_DELIVERY' ELSE 'LATE_DELIVERY_OK' END AS k,
             CASE WHEN z.state = 'ASK' THEN z.owner ELSE v_admin END AS who,
             left(concat_ws(' · ', z.order_no, z.party, nullif(btrim(z.vehicle_no),''),
               CASE WHEN z.stage = 'OUT' THEN 'out ' ELSE 'loaded ' END || to_char(z.since AT TIME ZONE 'Asia/Kolkata', 'DD/MM')), 150) AS txt, z.since
      FROM public.lwb_late_dlv_rows() z WHERE z.state IN ('ASK','CONFIRM')),
    n AS (SELECT l.*, row_number() OVER (PARTITION BY k, who ORDER BY since, txt) AS rn, count(*) OVER (PARTITION BY k, who) AS n FROM l WHERE who IS NOT NULL)
    SELECT k, who, max(n) AS n, jsonb_agg(jsonb_build_object('t', txt, 'd', false) ORDER BY rn) FILTER (WHERE rn <= 30) AS steps
    FROM n GROUP BY k, who
  LOOP
    v_res := public.lwb_task_auto_put(g.k, g.who,
      CASE WHEN g.k = 'LATE_DELIVERY' THEN '🚚 Late delivery, give an update: ' ELSE '🚚 Confirm delivered: ' END || g.n,
      CASE WHEN g.k = 'LATE_DELIVERY'
        THEN 'These POs are past the delivery time limit and still open. Press Open and say what happened to each: delivered, on the way, shop closed or coming back. A PO leaves this list by itself.'
        ELSE 'The Sales Head says these POs are delivered. Press Open and confirm. The PO is then marked Delivered and the vehicle is free.' END,
      v_today, 'dashboard.html?late=1', jsonb_build_object('n', g.n), g.steps, true);
    v_keys := v_keys || (g.k || ':' || g.who::text);
    v_out := jsonb_set(v_out, ARRAY[v_res], to_jsonb(coalesce((v_out->>v_res)::int, 0) + 1));
  END LOOP;
  FOR t IN SELECT x.auto_key, x.assigned_to FROM public.lwb_tasks x
    WHERE x.auto_key IN ('LATE_DELIVERY','LATE_DELIVERY_OK') AND x.status IN ('OPEN','IN_PROGRESS')
      AND NOT ((x.auto_key || ':' || x.assigned_to::text) = ANY (v_keys))
  LOOP
    PERFORM public.lwb_task_auto_put(t.auto_key, t.assigned_to, NULL, NULL, NULL, NULL, NULL, NULL, false);
    v_out := jsonb_set(v_out, '{closed}', to_jsonb(coalesce((v_out->>'closed')::int, 0) + 1));
  END LOOP;
  RETURN v_out;
END;
$fn$;

-- Save answers: [{order_id, answer, date, note}]. All or nothing.
CREATE OR REPLACE FUNCTION public.lwb_late_dlv_answer(p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text; v_name text; e jsonb; l record; v_ans text; v_date date; v_note text; v_id bigint; v_n integer := 0;
  v_now timestamp := now() AT TIME ZONE 'Asia/Kolkata'; v_limit time;
BEGIN
  SELECT lower(btrim(p.role)), p.full_name INTO v_role, v_name FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Only Admin or a Sales Head can give this update'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Answer at least one PO'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_late_dlv'));
  SELECT limit_time INTO v_limit FROM public.lwb_late_dlv_rule WHERE id = 1;
  FOR e IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO l FROM public.lwb_late_dlv_rows() z WHERE z.order_id = (e->>'order_id')::uuid;
    -- delivered or answered in the meantime (driver, Admin, another tab): nothing to save
    CONTINUE WHEN NOT FOUND OR l.state <> 'ASK';
    IF v_role <> 'admin' AND l.owner IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'PO % belongs to another Sales Head', l.order_no; END IF;
    v_ans := e->>'answer'; v_date := (e->>'date')::date; v_note := nullif(btrim(coalesce(e->>'note','')), '');
    IF v_ans IS NULL OR v_ans NOT IN ('DELIVERED','ON_WAY','SHOP_CLOSED','COMING_BACK','NOT_SENT') THEN RAISE EXCEPTION 'PO %: choose an answer', l.order_no; END IF;
    IF v_ans = 'NOT_SENT' AND l.stage <> 'LOADED' THEN RAISE EXCEPTION 'PO % is already out for delivery', l.order_no; END IF;
    IF length(coalesce(v_note,'')) > 200 THEN RAISE EXCEPTION 'PO %: note is too long', l.order_no; END IF;
    IF v_ans = 'DELIVERED' THEN
      IF v_date IS NULL OR v_date > v_now::date OR v_date < l.order_day THEN RAISE EXCEPTION 'PO %: delivery date must be from the PO date to today', l.order_no; END IF;
    ELSIF v_date IS NULL OR v_date + v_limit <= v_now OR v_date > v_now::date + 7 THEN
      RAISE EXCEPTION 'PO %: choose a coming day, within 7 days', l.order_no;
    END IF;
    INSERT INTO public.lwb_late_dlv_updates(order_id, answer, on_date, note, by_user, by_name)
    VALUES (l.order_id, v_ans, v_date, v_note, auth.uid(), v_name) RETURNING id INTO v_id;
    IF v_ans = 'DELIVERED' AND v_role = 'admin' THEN
      PERFORM public.lwb_admin_mark_order(l.order_id, false, true, v_date, left('Late delivery update' || coalesce(' · ' || v_note, ''), 300));
      UPDATE public.lwb_late_dlv_updates SET decision = 'YES', decided_by = auth.uid(), decided_at = now() WHERE id = v_id;
    END IF;
    v_n := v_n + 1;
  END LOOP;
  PERFORM public.lwb_late_dlv_task_sync();
  RETURN jsonb_build_object('saved', v_n);
END;
$fn$;

-- Admin: Confirm (marks the PO Delivered with Admin's own mark) or Not delivered (the Sales Head is asked again).
CREATE OR REPLACE FUNCTION public.lwb_late_dlv_confirm(p_ids bigint[], p_ok boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE l record; v_note text := nullif(btrim(coalesce(p_note,'')), ''); v_n integer := 0; v_err jsonb := '[]'::jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active AND lower(btrim(p.role)) = 'admin') THEN
    RAISE EXCEPTION 'Only Admin can confirm a delivery';
  END IF;
  IF p_ok IS NULL OR coalesce(cardinality(p_ids), 0) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Choose at least one PO'; END IF;
  IF length(coalesce(v_note,'')) > 200 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_late_dlv'));
  FOR l IN SELECT * FROM public.lwb_late_dlv_rows() z WHERE z.state = 'CONFIRM' AND z.upd_id = ANY (p_ids) LOOP
    BEGIN
      IF p_ok THEN
        PERFORM public.lwb_admin_mark_order(l.order_id, false, true, l.on_date,
          left('Late delivery update · ' || coalesce(l.by_name, 'Sales Head') || ' said delivered' || coalesce(' · ' || l.note, ''), 300));
      END IF;
      UPDATE public.lwb_late_dlv_updates SET decision = CASE WHEN p_ok THEN 'YES' ELSE 'NO' END,
        decided_by = auth.uid(), decided_at = now(), decided_note = v_note WHERE id = l.upd_id;
      v_n := v_n + 1;
    EXCEPTION WHEN raise_exception THEN   -- one PO that cannot be marked does not stop the others
      v_err := v_err || to_jsonb(SQLERRM);
    END;
  END LOOP;
  PERFORM public.lwb_late_dlv_task_sync();
  RETURN jsonb_build_object('done', v_n, 'errors', v_err);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_late_dlv_rows(), public.lwb_late_dlv_task_sync(), public.lwb_late_dlv_board(),
  public.lwb_late_dlv_answer(jsonb), public.lwb_late_dlv_confirm(bigint[], boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_late_dlv_board(), public.lwb_late_dlv_answer(jsonb),
  public.lwb_late_dlv_confirm(bigint[], boolean, text) TO authenticated;

DO $do$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'lwb_late_delivery_tasks';
    PERFORM cron.schedule('lwb_late_delivery_tasks', '6-59/10 * * * *', 'SELECT public.lwb_late_dlv_task_sync()');
  END IF;
END $do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

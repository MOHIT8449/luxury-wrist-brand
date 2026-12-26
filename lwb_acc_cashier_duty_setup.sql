-- LUXURY WRIST BRAND ERP — TODAY'S CASHIER IS ASSIGNED IN THE MORNING, LIKE GATE PASS DUTY (Mohit, 26 Dec 2026)
--
-- Admin or a Sales Head picks one person as the cashier of the day (popup from 8 AM till somebody is picked,
-- gate-duty-nag.js). That person gets the Cashier pages and rights at once, before the cash box is received.
--
--   lwb_acc_cashier_duty           one ACTIVE row per IST day (a new pick closes the old one); never carries over
--   lwb_acc_cduty_now()            today's assigned cashier; NULL = nobody assigned, or the assigned person has
--                                  handed the cash box to somebody else (then the box decides, as before)
--   lwb_acc_cduty_board()          Admin / Sales Head: who is assigned, whom to pick from
--   lwb_acc_cduty_assign(user, note)
--
-- Who is the cashier (lwb_acc_duty_cashier):
--   nobody assigned   -> old rule: the Sales Head who last received the cash box. So a forgotten morning never
--                        leaves the office without a cashier.
--   somebody assigned -> that person, plus a Sales Head who still has the cash box in hand (until handed over,
--                        otherwise that person could not hand it over).
-- The permanent Cashier page tick of a Sales Head rests while somebody else is assigned.
-- Admin, Accounts and Cashier logins keep their own rights always. No cash entry is changed. Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_acc_cashier_duty (
  id bigserial PRIMARY KEY,
  day date NOT NULL,
  holder uuid NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DONE')),
  note text,
  assigned_by uuid,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_by uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_acc_cashier_duty_one_active ON public.lwb_acc_cashier_duty (day) WHERE status = 'ACTIVE';
ALTER TABLE public.lwb_acc_cashier_duty ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_acc_cashier_duty FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_acc_cashier_duty_id_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_acc_cduty_now()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT d.holder
  FROM public.lwb_acc_cashier_duty d JOIN public.user_profiles p ON p.id = d.holder AND p.active = true
  WHERE d.day = public.lwb_acc_today() AND d.status = 'ACTIVE'
    AND NOT EXISTS (   -- box passed on after the assignment (or Admin's Substitute), to somebody who is not Admin
      SELECT 1 FROM public.lwb_acc_shift_handovers h JOIN public.user_profiles t ON t.id = h.given_to
      WHERE h.status = 'RECEIVED' AND h.given_at > d.assigned_at AND h.given_to <> d.holder
        AND lower(btrim(t.role)) <> 'admin'
        AND (h.given_by = d.holder OR coalesce(h.note, '') LIKE 'SUBSTITUTE:%')
        AND NOT EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers m
                        WHERE m.batch_id = h.batch_id AND m.given_to = d.holder AND m.status = 'RECEIVED'))
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_acc_duty_cashier(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce((
    SELECT CASE
      WHEN a.uid = p.id THEN lower(btrim(p.role)) IN ('manager','accounts')
      WHEN lower(btrim(p.role)) <> 'manager' THEN false
      ELSE EXISTS (
        SELECT 1 FROM public.lwb_acc_shift_handovers h
        WHERE h.status = 'RECEIVED' AND h.given_to = p.id
          AND h.batch_id = CASE WHEN a.uid IS NULL THEN public.lwb_acc_cashier_batch()
                ELSE (SELECT x.batch_id FROM public.lwb_acc_shift_handovers x WHERE x.status = 'RECEIVED'
                      GROUP BY x.batch_id ORDER BY max(x.given_at) DESC, x.batch_id DESC LIMIT 1) END)
      END
    FROM public.user_profiles p CROSS JOIN (SELECT public.lwb_acc_cduty_now() AS uid) a
    WHERE p.id = p_user AND p.active = true), false);
$fn$;

-- rest = somebody else is assigned today, so a permanent Cashier page tick is not used today
CREATE OR REPLACE FUNCTION public.lwb_acc_on_duty()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT jsonb_build_object('on_duty', o.duty, 'assigned', o.now_id IS NOT DISTINCT FROM auth.uid(),
    'rest', NOT o.duty AND o.now_id IS NOT NULL,
    'since', CASE WHEN NOT o.duty THEN NULL WHEN o.now_id = auth.uid()
               THEN (SELECT d.assigned_at FROM public.lwb_acc_cashier_duty d WHERE d.day = public.lwb_acc_today() AND d.status = 'ACTIVE')
               ELSE b.received_at END,
    'amount', CASE WHEN o.duty THEN b.received_amount END)
  FROM (SELECT public.lwb_acc_duty_cashier(auth.uid()) AS duty, public.lwb_acc_cduty_now() AS now_id) o
  LEFT JOIN LATERAL (SELECT h.received_at, h.received_amount FROM public.lwb_acc_shift_handovers h
    WHERE h.status = 'RECEIVED' AND h.given_to = auth.uid() AND h.batch_id = public.lwb_acc_cashier_batch() LIMIT 1) b ON true;
$fn$;

-- a login whose Cashier page tick counts now
CREATE OR REPLACE FUNCTION public.lwb_acc_cash_tick(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.lwb_user_page_access a
                 WHERE a.user_id = p_user AND 'accounts-dashboard.html#cash' = ANY (a.extra))
     AND coalesce(public.lwb_acc_cduty_now() = p_user, true);
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_acc_ret_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN lower(btrim(p.role)) IN ('admin','accounts') THEN lower(btrim(p.role))
              WHEN public.lwb_acc_cashier() OR public.lwb_acc_cash_tick(p.id) THEN 'cashier' END
  FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_vret_staff()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN lower(btrim(p.role)) = 'admin' THEN 'admin' ELSE 'cashier' END
  FROM public.user_profiles p
  WHERE p.id = auth.uid() AND p.active = true
    AND (lower(btrim(p.role)) IN ('admin','cashier')
         OR EXISTS (SELECT 1 FROM public.lwb_user_page_access a WHERE a.user_id = p.id AND 'vehicle-return.html' = ANY (a.extra))
         OR public.lwb_acc_cash_tick(p.id)
         OR public.lwb_acc_duty_cashier(p.id))
$fn$;

-- top-bar chip: the assigned person is the cashier; "cash with X" stays the box holder
CREATE OR REPLACE FUNCTION public.lwb_acc_today_cashier()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_cb bigint := public.lwb_acc_cashier_batch(); v_hb bigint; v_a uuid := public.lwb_acc_cduty_now(); v_c jsonb;
BEGIN
  IF NOT public.lwb_acc_cash_role_ok(auth.uid()) THEN RAISE EXCEPTION 'Admin / Accounts / Sales Head only'; END IF;
  SELECT h.batch_id INTO v_hb FROM public.lwb_acc_shift_handovers h WHERE h.status = 'RECEIVED'
  GROUP BY h.batch_id ORDER BY max(h.given_at) DESC, h.batch_id DESC LIMIT 1;
  IF v_a IS NOT NULL THEN
    SELECT jsonb_agg(jsonb_build_object('id', d.holder, 'name', public.lwb_acc_shift_name(d.holder),
             'role', lower(btrim(public.lwb_acc_shift_role(d.holder))), 'since', d.assigned_at)) INTO v_c
    FROM public.lwb_acc_cashier_duty d WHERE d.day = public.lwb_acc_today() AND d.status = 'ACTIVE';
  ELSE
    SELECT jsonb_agg(jsonb_build_object('id', h.given_to, 'name', public.lwb_acc_shift_name(h.given_to),
             'role', lower(btrim(public.lwb_acc_shift_role(h.given_to))), 'since', h.received_at) ORDER BY h.id) INTO v_c
    FROM public.lwb_acc_shift_handovers h WHERE h.batch_id = v_cb AND h.status = 'RECEIVED';
  END IF;
  RETURN jsonb_build_object(
    'me', auth.uid(), 'assigned', v_a IS NOT NULL, 'cashiers', coalesce(v_c, '[]'::jsonb),
    'holders', coalesce((SELECT jsonb_agg(jsonb_build_object('id', h.given_to, 'name', public.lwb_acc_shift_name(h.given_to),
                  'role', lower(btrim(public.lwb_acc_shift_role(h.given_to))), 'since', h.received_at) ORDER BY h.id)
                FROM public.lwb_acc_shift_handovers h WHERE h.batch_id = v_hb AND h.status = 'RECEIVED'), '[]'::jsonb),
    'pending', (SELECT string_agg(public.lwb_acc_shift_name(h.given_to), ' + ' ORDER BY h.id)
                FROM public.lwb_acc_shift_handovers h WHERE h.status = 'PENDING'));
END
$fn$;

-- somebody who is not Admin pressed Received today = the day has a cashier (like a Godown Manager's "Start my duty")
CREATE OR REPLACE FUNCTION public.lwb_acc_cduty_taken()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers h JOIN public.user_profiles p ON p.id = h.given_to
    WHERE h.status = 'RECEIVED' AND lower(btrim(p.role)) <> 'admin'
      AND (h.received_at AT TIME ZONE 'Asia/Kolkata')::date = public.lwb_acc_today());
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_acc_cduty_board()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_a uuid := public.lwb_acc_cduty_now(); t jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) IN ('admin','manager')) THEN RETURN NULL; END IF;
  t := public.lwb_acc_today_cashier();
  RETURN jsonb_build_object('day', public.lwb_acc_today(), 'assigned', v_a,
    'done', public.lwb_acc_cduty_taken() OR EXISTS (SELECT 1 FROM public.lwb_acc_cashier_duty d
              WHERE d.day = public.lwb_acc_today() AND d.status = 'ACTIVE'),
    'by', (SELECT public.lwb_acc_shift_name(d.assigned_by) FROM public.lwb_acc_cashier_duty d
           WHERE v_a IS NOT NULL AND d.day = public.lwb_acc_today() AND d.status = 'ACTIVE'),
    'cashiers', t->'cashiers', 'holders', t->'holders', 'pending', t->'pending',
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', public.lwb_acc_shift_name(p.id),
                  'role', lower(btrim(p.role))) ORDER BY c.sort, p.full_name)
                FROM public.lwb_acc_cash_people c JOIN public.user_profiles p ON p.id = c.user_id
                WHERE public.lwb_acc_cash_role_ok(p.id) AND lower(btrim(p.role)) <> 'admin'), '[]'::jsonb));
END
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_acc_cduty_assign(p_user uuid, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_day date := public.lwb_acc_today(); v_old uuid; v_me text := public.lwb_acc_shift_name(auth.uid());
  v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_name text := public.lwb_acc_shift_name(p_user);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) IN ('admin','manager')) THEN
    RAISE EXCEPTION 'Only Admin / Sales Head can assign today''s cashier.'; END IF;
  IF length(v_note) > 300 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  IF p_user IS NULL OR NOT public.lwb_acc_shift_can_take(p_user) OR public.lwb_acc_is_admin_user(p_user) THEN
    RAISE EXCEPTION '% is not in the list of people who can take cash.', coalesce(v_name, 'This person'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_acc_cashier_duty'));
  v_old := public.lwb_acc_cduty_now();
  IF v_old = p_user THEN RAISE EXCEPTION '% is already today''s cashier.', v_name; END IF;
  UPDATE public.lwb_acc_cashier_duty SET status = 'DONE', ended_at = now(), ended_by = auth.uid() WHERE day = v_day AND status = 'ACTIVE';
  INSERT INTO public.lwb_acc_cashier_duty(day, holder, note, assigned_by) VALUES (v_day, p_user, v_note, auth.uid());
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  SELECT p.id,
    CASE WHEN p.id = p_user THEN 'You are today''s cashier' ELSE 'Today''s cashier: ' || v_name END,
    CASE WHEN p.id = p_user THEN v_me || ' assigned you as today''s cashier. The Cashier pages are open in your menu. Count the cash and press Received when the cash box is handed to you.'
         WHEN p.id = v_old THEN v_me || ' assigned ' || v_name || ' as today''s cashier. If the cash box is with you, hand it over.'
         ELSE v_me || ' assigned ' || v_name || ' as today''s cashier.' END || coalesce(' Note: ' || v_note, ''),
    'ACC_CASHIER_DUTY'
  FROM public.user_profiles p
  WHERE p.active = true AND p.id IS DISTINCT FROM auth.uid()
    AND (p.id IN (p_user, v_old) OR lower(btrim(p.role)) = 'admin');
  RETURN public.lwb_acc_cduty_board();
END
$fn$;

-- 10:00 AM bell to Admin: nobody assigned and nobody took the cash box today (once a day)
CREATE OR REPLACE FUNCTION public.lwb_cashier_reminder()
RETURNS int LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_day date := public.lwb_acc_today(); t jsonb := public.lwb_acc_tijori_now(); v_wait text; v_n int := 0;
BEGIN
  IF public.lwb_acc_cduty_taken() OR EXISTS (SELECT 1 FROM public.lwb_acc_cashier_duty d WHERE d.day = v_day AND d.status = 'ACTIVE') THEN RETURN 0; END IF;
  SELECT string_agg(public.lwb_acc_shift_name(h.given_to), ' + ') INTO v_wait FROM public.lwb_acc_shift_handovers h WHERE h.status = 'PENDING';
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  SELECT p.id, '⏰ No cashier yet today' || coalesce(' · safe Rs ' || to_char((t->>'amount')::numeric, 'FM99999999990'), ''),
         'It is 10 AM and nobody is assigned. Open the ERP and assign today''s cashier (round letter button on top)'
           || CASE WHEN v_wait IS NOT NULL THEN '. The cash box is waiting for ' || v_wait || ' to press Received ✓.'
                   ELSE ', or use 👤 Substitute if they are on leave / late.' END,
         'ACC_CASHIER_REMINDER'
  FROM public.user_profiles p
  WHERE p.active = true AND lower(btrim(p.role)) = 'admin'
    AND NOT EXISTS (SELECT 1 FROM public.erp_notifications n WHERE n.user_id = p.id AND n.notification_type = 'ACC_CASHIER_REMINDER'
                    AND (n.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_day);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;

-- Cashier days report: an assigned day counts for the assigned person too
CREATE OR REPLACE FUNCTION public.lwb_acc_cashier_days(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_from date := coalesce(p_from, date_trunc('month', public.lwb_acc_today())::date);
  v_to date := least(coalesce(p_to, public.lwb_acc_today()), public.lwb_acc_today()); r jsonb;
BEGIN
  IF NOT public.lwb_acc_shift_ok(auth.uid()) AND NOT public.lwb_acc_admin() THEN RAISE EXCEPTION 'Admin / Accounts / Cashier only'; END IF;
  IF v_to - v_from > 92 THEN v_from := v_to - 92; END IF;
  WITH nr AS (   -- non-Admin received parts
    SELECT h.batch_id, h.given_to AS uid, h.given_at, h.received_at, coalesce(h.note, '') LIKE 'SUBSTITUTE:%' AS sub,
           (h.received_at AT TIME ZONE 'Asia/Kolkata')::date AS rday
    FROM public.lwb_acc_shift_handovers h
    WHERE h.status = 'RECEIVED' AND NOT public.lwb_acc_is_admin_user(h.given_to)),
  days AS (SELECT d::date AS day FROM generate_series(v_from, v_to, interval '1 day') d),
  took AS (SELECT x.day, x.uid, bool_or(x.sub) AS sub FROM (
             SELECT d.day, nr.uid, nr.sub FROM days d JOIN nr ON nr.rday = d.day
             UNION ALL SELECT d.day, a.holder, false FROM days d JOIN public.lwb_acc_cashier_duty a ON a.day = d.day AND a.status = 'ACTIVE') x
           GROUP BY x.day, x.uid),
  carried AS (   -- nobody assigned and nobody took it that day: the cashier batch before the day
    SELECT d.day, nr.uid, false AS sub FROM days d
    JOIN LATERAL (SELECT x.batch_id FROM nr x WHERE x.rday < d.day ORDER BY x.given_at DESC, x.batch_id DESC LIMIT 1) b ON true
    JOIN nr ON nr.batch_id = b.batch_id
    WHERE NOT EXISTS (SELECT 1 FROM took t WHERE t.day = d.day)),
  allx AS (SELECT * FROM took UNION SELECT * FROM carried)
  SELECT jsonb_build_object('from', v_from, 'to', v_to,
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.uid, 'name', public.lwb_acc_shift_name(a.uid),
                 'role', lower(btrim(public.lwb_acc_shift_role(a.uid))), 'days', a.days, 'sub_days', a.sub_days, 'dates', a.dates, 'sub_dates', a.sub_dates)
                 ORDER BY a.days DESC, public.lwb_acc_shift_name(a.uid))
               FROM (SELECT uid, count(DISTINCT day) AS days, count(DISTINCT day) FILTER (WHERE sub) AS sub_days,
                            jsonb_agg(DISTINCT day) AS dates, coalesce(jsonb_agg(DISTINCT day) FILTER (WHERE sub), '[]'::jsonb) AS sub_dates
                     FROM allx GROUP BY uid) a), '[]'::jsonb),
    'no_cashier', coalesce((SELECT jsonb_agg(d.day ORDER BY d.day) FROM days d WHERE NOT EXISTS (SELECT 1 FROM allx x WHERE x.day = d.day)), '[]'::jsonb))
  INTO r;
  RETURN r;
END
$fn$;

REVOKE ALL ON FUNCTION public.lwb_acc_cduty_now(), public.lwb_acc_duty_cashier(uuid), public.lwb_acc_cash_tick(uuid),
  public.lwb_acc_cduty_taken(), public.lwb_cashier_reminder() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_acc_on_duty(), public.lwb_acc_ret_role(), public.lwb_vret_staff(), public.lwb_acc_today_cashier(),
  public.lwb_acc_cduty_board(), public.lwb_acc_cduty_assign(uuid, text), public.lwb_acc_cashier_days(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_acc_on_duty(), public.lwb_acc_ret_role(), public.lwb_vret_staff(), public.lwb_acc_today_cashier(),
  public.lwb_acc_cduty_board(), public.lwb_acc_cduty_assign(uuid, text), public.lwb_acc_cashier_days(date, date) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

DO $r$ BEGIN
  RAISE NOTICE 'LWB-REPORT cashier duty table %, assign %, board %', to_regclass('public.lwb_acc_cashier_duty') IS NOT NULL,
    to_regprocedure('public.lwb_acc_cduty_assign(uuid,text)') IS NOT NULL, to_regprocedure('public.lwb_acc_cduty_board()') IS NOT NULL;
END $r$;

-- LUXURY WRIST BRAND ERP — TIJORI MORNING WHATSAPP, 10 AM "NO CASHIER YET" REMINDER, CASHIER DAYS REPORT (Mohit, 9 Dec 2026)
--
-- Builds on lwb_acc_tijori_no_receive_setup.sql (night cash to Admin = 🔒 tijori, no Received step).
--   1. 9:00 AM (IST) every day: when last night's cash is still in the tijori, every Admin who keeps it gets one
--      WhatsApp image: "Cash in tijori ₹X", since when, given by, the notes. Edge Function lwb-daily-whatsapp,
--      body {tijori: date} -> lwb_tijori_wa_claim(date) (lwb_daily_wa_log kind TIJORI, once a day per Admin).
--      Same off switch as the handover WhatsApp (lwb_daily_wa_config.handover_on).
--   2. 10:00 AM (IST): the cash is still in the tijori and nobody has become today's cashier -> bell to every Admin
--      "No cashier yet today" (hand it over, or 👤 Substitute). Once a day.
--   3. lwb_acc_cashier_days(from, to): who was the cashier on how many days, how many of them as a substitute
--      (Cash handover tab, month of the top-bar date).
-- No cash book / ledger row changes. Safe to run again.

BEGIN;

-- the cash box now: last batch with a received part; the Admin (tijori) parts of it
CREATE OR REPLACE FUNCTION public.lwb_acc_tijori_now()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_hb bigint; r jsonb;
BEGIN
  SELECT h.batch_id INTO v_hb FROM public.lwb_acc_shift_handovers h WHERE h.status = 'RECEIVED'
  GROUP BY h.batch_id ORDER BY max(h.given_at) DESC, h.batch_id DESC LIMIT 1;
  IF v_hb IS NULL THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('batch', v_hb, 'amount', sum(h.received_amount), 'at', min(h.given_at),
           'by', (array_agg(h.given_by))[1], 'admins', jsonb_agg(h.given_to),
           'notes', CASE WHEN (SELECT count(*) FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = v_hb AND x.status <> 'CANCELLED') > 1
                         THEN (array_agg(h.part_notes))[1] ELSE (array_agg(coalesce(h.part_notes, h.counted_notes)))[1] END)
    INTO r
  FROM public.lwb_acc_shift_handovers h
  WHERE h.batch_id = v_hb AND h.status = 'RECEIVED' AND public.lwb_acc_is_admin_user(h.given_to)
  HAVING count(*) > 0;
  RETURN r;
END
$fn$;

-- 1. Morning WhatsApp to the Admin(s) keeping the cash
CREATE OR REPLACE FUNCTION public.lwb_tijori_wa_doc(p_date date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t jsonb := public.lwb_acc_tijori_now(); rows jsonb := '[]'::jsonb; k text; n numeric; v_sum numeric := 0; v_people jsonb; v_notes jsonb;
BEGIN
  IF t IS NULL OR ((t->>'at')::timestamptz AT TIME ZONE 'Asia/Kolkata')::date >= p_date THEN RETURN NULL; END IF;   -- only last night's cash
  rows := rows || jsonb_build_array(
    jsonb_build_array('kv', 'Date', to_char(p_date, 'DD/MM/YYYY') || ' · morning'),
    jsonb_build_array('kv', 'Cash in tijori', public.lwb_wa_inr((t->>'amount')::numeric), 'g'),
    jsonb_build_array('kv', 'Since', to_char((t->>'at')::timestamptz AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY · HH12:MI AM')),
    jsonb_build_array('kv', 'Given by', upper(public.lwb_acc_shift_name((t->>'by')::uuid))));
  v_notes := t->'notes';
  IF v_notes IS NOT NULL AND jsonb_typeof(v_notes) = 'object' THEN
    rows := rows || jsonb_build_array(jsonb_build_array('sec', 'Notes in the tijori'), jsonb_build_array('th', jsonb_build_array('NOTE', 'COUNT', '', 'AMOUNT')));
    FOREACH k IN ARRAY ARRAY['500','200','100','50','20','10'] LOOP
      n := floor(coalesce(nullif(v_notes->>k, '')::numeric, 0));
      CONTINUE WHEN n <= 0;
      v_sum := v_sum + n * k::numeric;
      rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('₹ ' || k, public.lwb_wa_num(n), '×', public.lwb_wa_num(n * k::numeric))));
    END LOOP;
    n := round(coalesce(nullif(v_notes->>'coins', '')::numeric, 0), 2);
    IF n > 0 THEN v_sum := v_sum + n; rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('Coins', '', '', public.lwb_wa_num(n)))); END IF;
    rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('TOTAL', '', '', public.lwb_wa_inr(v_sum)), true));
  END IF;
  rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Today', 'Give to cashier / Substitute'));
  SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', u.id, 'name', coalesce(nullif(btrim(u.full_name), ''), 'Admin'),
                                               'mobile', public.lwb_daily_wa_mobile(to_jsonb(u)->>'mobile'))), '[]'::jsonb)
    INTO v_people FROM public.user_profiles u
  WHERE u.active = true AND u.id IN (SELECT (e #>> '{}')::uuid FROM jsonb_array_elements(t->'admins') e)
    AND public.lwb_daily_wa_mobile(to_jsonb(u)->>'mobile') IS NOT NULL;
  RETURN jsonb_build_object('date', p_date, 'title', 'Cash in tijori', 'amount', (t->>'amount')::numeric,
    'doc', jsonb_build_object('who', 'TIJORI · MORNING', 'rows', rows), 'people', v_people);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_tijori_wa_claim(p_date date)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE d jsonb := public.lwb_tijori_wa_doc(p_date); s jsonb; v_id bigint; out jsonb := '[]'::jsonb;
BEGIN
  IF d IS NULL THEN RETURN jsonb_build_object('date', p_date, 'messages', '[]'::jsonb); END IF;
  FOR s IN SELECT x FROM jsonb_array_elements(d->'people') x LOOP
    v_id := NULL;
    INSERT INTO public.lwb_daily_wa_log(report_date, kind, report_key, user_id, name, mobile)
    VALUES (p_date, 'TIJORI', p_date::text, (s->>'user_id')::uuid, (s->>'name') || ' (tijori morning)', right(s->>'mobile', 4))
    ON CONFLICT (report_date, kind, report_key, user_id) WHERE NOT test DO NOTHING RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      UPDATE public.lwb_daily_wa_log l SET status = 'QUEUED', error = NULL, created_at = now()
      WHERE l.report_date = p_date AND l.kind = 'TIJORI' AND l.report_key = p_date::text AND l.user_id = (s->>'user_id')::uuid
        AND NOT l.test AND l.status = 'FAILED'
      RETURNING l.id INTO v_id;
    END IF;
    CONTINUE WHEN v_id IS NULL;
    out := out || jsonb_build_object('id', v_id, 'to', '91' || (s->>'mobile'), 'kind', 'TIJORI', 'title', d->>'title', 'doc', d->'doc', 'pdf', false);
  END LOOP;
  RETURN jsonb_build_object('date', p_date, 'test', false,
    'template', (SELECT template FROM public.lwb_daily_wa_config WHERE id = 1),
    'template_doc', (SELECT template_doc FROM public.lwb_daily_wa_config WHERE id = 1),
    'lang', (SELECT lang FROM public.lwb_daily_wa_config WHERE id = 1), 'messages', out);
END;
$fn$;

-- cron 9:00 IST: start the send (Edge Function asks lwb_tijori_wa_claim)
CREATE OR REPLACE FUNCTION public.lwb_tijori_morning()
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE c public.lwb_daily_wa_config; v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF public.lwb_tijori_wa_doc(v_day) IS NULL THEN RETURN false; END IF;
  SELECT * INTO c FROM public.lwb_daily_wa_config WHERE id = 1;
  IF c.id IS NULL OR NOT c.handover_on THEN RETURN false; END IF;
  IF to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL THEN RETURN false; END IF;
  EXECUTE 'SELECT net.http_post(url := $1, body := $3, params := ''{}''::jsonb, headers := $2, timeout_milliseconds := 120000)'
    USING c.project_url || '/functions/v1/lwb-daily-whatsapp',
          jsonb_build_object('Content-Type', 'application/json', 'x-lwb-wa-secret', c.webhook_secret),
          jsonb_build_object('tijori', v_day::text);
  RETURN true;
END;
$fn$;

-- 2. cron 10:00 IST: cash still in the tijori and nobody is today's cashier -> bell to every Admin (once a day)
CREATE OR REPLACE FUNCTION public.lwb_cashier_reminder()
RETURNS int LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date; t jsonb := public.lwb_acc_tijori_now(); v_wait text; v_n int := 0;
BEGIN
  IF t IS NULL OR ((t->>'at')::timestamptz AT TIME ZONE 'Asia/Kolkata')::date >= v_day THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers h WHERE h.status = 'RECEIVED' AND NOT public.lwb_acc_is_admin_user(h.given_to)
             AND (h.received_at AT TIME ZONE 'Asia/Kolkata')::date = v_day) THEN RETURN 0; END IF;
  SELECT string_agg(public.lwb_acc_shift_name(h.given_to), ' + ') INTO v_wait FROM public.lwb_acc_shift_handovers h WHERE h.status = 'PENDING';
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  SELECT p.id, '⏰ No cashier yet today · tijori Rs ' || to_char((t->>'amount')::numeric, 'FM99999999990'),
         CASE WHEN v_wait IS NOT NULL THEN 'Cash box handed to ' || v_wait || ', waiting for Received ✓.'
              ELSE 'It is 10 AM and the cash is still in the tijori. Hand it to the cashier, or use 👤 Substitute if he is on leave / late.' END,
         'ACC_CASHIER_REMINDER'
  FROM public.user_profiles p
  WHERE p.active = true AND lower(btrim(p.role)) = 'admin'
    AND NOT EXISTS (SELECT 1 FROM public.erp_notifications n WHERE n.user_id = p.id AND n.notification_type = 'ACC_CASHIER_REMINDER'
                    AND (n.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_day);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;

-- 3. Cashier days: per IST day, the cashier(s) = non-Admin people who took the cash box that day (Received),
--    else the cashier(s) carried from before. Substitute = took it through 👤 Substitute that day.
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
  took AS (SELECT DISTINCT d.day, nr.uid, bool_or(nr.sub) OVER (PARTITION BY d.day, nr.uid) AS sub FROM days d JOIN nr ON nr.rday = d.day),
  carried AS (   -- nobody took it that day: the cashier batch before the day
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

REVOKE ALL ON FUNCTION public.lwb_acc_tijori_now(), public.lwb_tijori_wa_doc(date), public.lwb_tijori_wa_claim(date),
  public.lwb_tijori_morning(), public.lwb_cashier_reminder() FROM PUBLIC, anon, authenticated;
DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.lwb_tijori_wa_claim(date) TO service_role;
  END IF;
END $g$;
REVOKE ALL ON FUNCTION public.lwb_acc_cashier_days(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_acc_cashier_days(date, date) TO authenticated;

-- 9:00 and 10:00 IST (cron runs in UTC)
DO $c$ BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lwb_tijori_morning') THEN
      PERFORM cron.schedule('lwb_tijori_morning', '30 3 * * *', 'SELECT public.lwb_tijori_morning()');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lwb_cashier_reminder') THEN
      PERFORM cron.schedule('lwb_cashier_reminder', '30 4 * * *', 'SELECT public.lwb_cashier_reminder()');
    END IF;
  END IF;
END $c$;

COMMIT;

NOTIFY pgrst, 'reload schema';

DO $r$ DECLARE n bigint := -1; BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM cron.job WHERE jobname IN (''lwb_tijori_morning'',''lwb_cashier_reminder'')' INTO n;
  END IF;
  RAISE NOTICE 'LWB-REPORT cashier days %, tijori claim %, cron jobs %',
    to_regprocedure('public.lwb_acc_cashier_days(date,date)') IS NOT NULL, to_regprocedure('public.lwb_tijori_wa_claim(date)') IS NOT NULL, n;
END $r$;

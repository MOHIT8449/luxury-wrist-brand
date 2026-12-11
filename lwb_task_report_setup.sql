-- LUXURY WRIST BRAND ERP — TEAM REPORTING (6 PM daily / weekly) (11 Dec 2026, Mohit)
--
-- Mohit asked: Admin takes the report of Accounts + 3 Sales Heads at 6 PM; one Sales Head takes the report of
-- all Drivers, another of all Salesmen, one is like HR (weekly). Each boss picks who reports and when.
--
--   lwb_task_report_plan  boss + who (his tree team / by role / by name) + DAILY or WEEKLY (day) + time + questions
--   lwb_task_report       one report per person per plan per day (answers + numbers filled by itself)
--   1 hour before the time a task "📝 Daily report for <boss>" goes to each person (auto_key REPORT_<plan>).
--   He fills it on Tasks (lwb_task_report_send): the task is done, the boss gets a 🔔.
--   At the time the boss gets one 🔔 summary: sent n / m, who did not send.
--   Numbers filled by itself: POs made today (count + ₹) and tasks done today / pending.
-- Cron every 15 minutes (lwb_task_report_tick). Tasks only. Safe to run again. Needs lwb_task_tree_setup.sql.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_task_report_plan (
  id bigserial PRIMARY KEY,
  boss_id uuid NOT NULL,
  who text NOT NULL DEFAULT 'TEAM' CHECK (who IN ('TEAM','ROLE','NAMES')),
  roles text[] NOT NULL DEFAULT '{}',
  people uuid[] NOT NULL DEFAULT '{}',
  every text NOT NULL DEFAULT 'DAILY' CHECK (every IN ('DAILY','WEEKLY')),
  weekday integer NOT NULL DEFAULT 6 CHECK (weekday BETWEEN 0 AND 6),   -- 0 Sunday .. 6 Saturday
  at_time time NOT NULL DEFAULT '18:00',
  questions jsonb NOT NULL DEFAULT '["What did you do today?","Problem / help needed?","Plan for tomorrow"]'::jsonb,
  active boolean NOT NULL DEFAULT true,
  made_on date,          -- report tasks made for this day
  told_on date,          -- summary sent to the boss for this day
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(questions) = 'array' AND jsonb_array_length(questions) BETWEEN 1 AND 6)
);
CREATE TABLE IF NOT EXISTS public.lwb_task_report (
  id bigserial PRIMARY KEY,
  plan_id bigint NOT NULL REFERENCES public.lwb_task_report_plan(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  day date NOT NULL,
  task_id bigint,
  answers jsonb NOT NULL DEFAULT '[]'::jsonb,
  auto jsonb,
  sent_at timestamptz,
  UNIQUE (plan_id, user_id, day)
);
ALTER TABLE public.lwb_task_report_plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_task_report ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_task_report_plan, public.lwb_task_report FROM PUBLIC, anon, authenticated;

-- People who report in a plan (active, task roles only, never the boss himself).
CREATE OR REPLACE FUNCTION public.lwb_report_members(p_plan bigint)
RETURNS TABLE(id uuid, name text, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT u.id, coalesce(nullif(btrim(u.full_name),''),'Staff'), lower(btrim(u.role))
  FROM public.lwb_task_report_plan p JOIN public.user_profiles u ON u.active AND public.lwb_task_rank(u.role) < 99 AND u.id <> p.boss_id
  WHERE p.id = p_plan AND (
       (p.who = 'ROLE' AND lower(btrim(u.role)) = ANY (p.roles))
    OR (p.who = 'NAMES' AND u.id = ANY (p.people))
    OR (p.who = 'TEAM' AND (public.lwb_task_under(u.id, p.boss_id)
          OR (to_regclass('public.lwb_salesmen') IS NOT NULL AND EXISTS (SELECT 1 FROM public.lwb_salesmen s WHERE s.user_id = u.id AND s.head_id = p.boss_id)
              AND NOT EXISTS (SELECT 1 FROM public.lwb_task_boss b WHERE b.user_id = u.id)))))
  ORDER BY public.lwb_task_rank(u.role), 2;
$fn$;

-- Save a plan. Admin: for any boss. Others: only for himself. p: {id?, boss_id, who, roles[], people[], every, weekday, at_time, questions[], active}
CREATE OR REPLACE FUNCTION public.lwb_report_plan_save(p jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_id bigint := nullif(p->>'id','')::bigint;
  v_boss uuid := coalesce(nullif(p->>'boss_id','')::uuid, auth.uid());
  v_who text := upper(coalesce(nullif(p->>'who',''),'TEAM'));
  v_every text := upper(coalesce(nullif(p->>'every',''),'DAILY'));
  v_q jsonb;
  v_old uuid;
BEGIN
  IF v_role = '' OR public.lwb_task_rank(v_role) = 99 THEN RAISE EXCEPTION 'Login is not active'; END IF;
  IF v_role <> 'admin' AND v_boss <> auth.uid() THEN RAISE EXCEPTION 'You can set reporting only for yourself'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles u WHERE u.id = v_boss AND u.active AND public.lwb_task_rank(u.role) < 99) THEN
    RAISE EXCEPTION 'Pick an active staff login as boss'; END IF;
  IF v_who NOT IN ('TEAM','ROLE','NAMES') OR v_every NOT IN ('DAILY','WEEKLY') THEN RAISE EXCEPTION 'Invalid reporting'; END IF;
  SELECT coalesce(jsonb_agg(left(btrim(e),150)), '[]'::jsonb) INTO v_q
  FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'questions') = 'array' THEN p->'questions' ELSE '[]'::jsonb END) e WHERE btrim(e) <> '';
  IF jsonb_array_length(v_q) = 0 THEN v_q := '["What did you do today?","Problem / help needed?","Plan for tomorrow"]'::jsonb; END IF;
  IF jsonb_array_length(v_q) > 6 THEN RAISE EXCEPTION 'Maximum 6 questions'; END IF;
  IF v_id IS NOT NULL THEN
    SELECT boss_id INTO v_old FROM public.lwb_task_report_plan WHERE id = v_id;
    IF v_old IS NULL THEN RAISE EXCEPTION 'Reporting not found'; END IF;
    IF v_role <> 'admin' AND v_old <> auth.uid() THEN RAISE EXCEPTION 'You can change only your own reporting'; END IF;
    UPDATE public.lwb_task_report_plan SET boss_id = v_boss, who = v_who,
      roles = coalesce(ARRAY(SELECT lower(btrim(x)) FROM jsonb_array_elements_text(coalesce(p->'roles','[]'::jsonb)) x), '{}'),
      people = coalesce(ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(coalesce(p->'people','[]'::jsonb)) x), '{}'),
      every = v_every, weekday = coalesce(nullif(p->>'weekday','')::int, 6), at_time = coalesce(nullif(p->>'at_time','')::time, '18:00'),
      questions = v_q, active = coalesce((p->>'active')::boolean, true)
    WHERE id = v_id;
  ELSE
    INSERT INTO public.lwb_task_report_plan(boss_id, who, roles, people, every, weekday, at_time, questions, active)
    VALUES (v_boss, v_who,
      coalesce(ARRAY(SELECT lower(btrim(x)) FROM jsonb_array_elements_text(coalesce(p->'roles','[]'::jsonb)) x), '{}'),
      coalesce(ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(coalesce(p->'people','[]'::jsonb)) x), '{}'),
      v_every, coalesce(nullif(p->>'weekday','')::int, 6), coalesce(nullif(p->>'at_time','')::time, '18:00'), v_q, coalesce((p->>'active')::boolean, true))
    RETURNING id INTO v_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lwb_report_members(v_id)) THEN RAISE EXCEPTION 'Nobody is in this reporting. Pick the team.'; END IF;
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_report_plan_delete(p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.lwb_task_report_plan p WHERE p.id = p_id
                 AND (public.lwb_task_my_role() = 'admin' OR p.boss_id = auth.uid())) THEN RAISE EXCEPTION 'Reporting not found'; END IF;
  UPDATE public.lwb_tasks SET status = 'CANCELLED', closed_by = auth.uid(), closed_by_name = 'Reporting removed', last_activity_at = now()
  WHERE auto_key = 'REPORT_' || p_id AND status IN ('OPEN','IN_PROGRESS');
  DELETE FROM public.lwb_task_report_plan WHERE id = p_id;
END;
$fn$;

-- Numbers filled by itself for a person on a day.
CREATE OR REPLACE FUNCTION public.lwb_report_auto(p_user uuid, p_day date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v jsonb := '{}'::jsonb; n integer; a numeric;
BEGIN
  IF to_regclass('public.orders') IS NOT NULL THEN
    EXECUTE 'SELECT count(*), coalesce(sum(total_amount),0) FROM public.orders WHERE created_by = $1 AND (order_date AT TIME ZONE ''Asia/Kolkata'')::date = $2'
      INTO n, a USING p_user, p_day;
    v := v || jsonb_build_object('orders', n, 'order_value', round(a));
  END IF;
  v := v || jsonb_build_object(
    'done', (SELECT count(*) FROM public.lwb_tasks t WHERE t.assigned_to = p_user AND t.status = 'DONE' AND (t.done_at AT TIME ZONE 'Asia/Kolkata')::date = p_day AND coalesce(t.auto_key,'') NOT LIKE 'REPORT\_%'),
    'pending', (SELECT count(*) FROM public.lwb_tasks t WHERE t.assigned_to = p_user AND t.status IN ('OPEN','IN_PROGRESS') AND coalesce(t.auto_key,'') NOT LIKE 'REPORT\_%'),
    'late', (SELECT count(*) FROM public.lwb_tasks t WHERE t.assigned_to = p_user AND t.status IN ('OPEN','IN_PROGRESS') AND t.due_date < p_day AND coalesce(t.auto_key,'') NOT LIKE 'REPORT\_%'));
  RETURN v;
END;
$fn$;

-- Runs every 15 minutes: make report tasks 1 hour before, send the boss summary at the time.
CREATE OR REPLACE FUNCTION public.lwb_task_report_tick(p_now timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_local timestamp := p_now AT TIME ZONE 'Asia/Kolkata';
  v_day date := v_local::date;
  v_time time := v_local::time;
  pl record; m record; b record;
  v_made integer := 0; v_told integer := 0; v_sent integer; v_all integer; v_miss text; v_id bigint; v_lbl text;
BEGIN
  FOR pl IN SELECT * FROM public.lwb_task_report_plan p WHERE p.active
    AND (p.every = 'DAILY' OR p.weekday = extract(dow FROM v_day)::int) FOR UPDATE
  LOOP
    SELECT u.id, coalesce(nullif(btrim(u.full_name),''),'Boss') AS name, lower(btrim(u.role)) AS role INTO b FROM public.user_profiles u WHERE u.id = pl.boss_id AND u.active;
    CONTINUE WHEN b.id IS NULL;
    v_lbl := CASE WHEN pl.every = 'DAILY' THEN 'Daily' ELSE 'Weekly' END;
    IF pl.made_on IS DISTINCT FROM v_day AND v_time >= pl.at_time - interval '60 minutes' AND v_time < pl.at_time + interval '3 hours' THEN
      FOR m IN SELECT * FROM public.lwb_report_members(pl.id) LOOP
        CONTINUE WHEN EXISTS (SELECT 1 FROM public.lwb_task_report r WHERE r.plan_id = pl.id AND r.user_id = m.id AND r.day = v_day);
        INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
          assigned_by, assigned_by_name, assigned_by_role, auto_key, allow_pass, link_type, link_id, link_label)
        VALUES (nextval('public.lwb_task_batch_seq'),
          left('📝 ' || v_lbl || ' report for ' || b.name || ' · by ' || to_char(pl.at_time, 'FMHH12:MI AM'), 150),
          'Open this task, answer the questions and tap Send report. Orders and tasks are filled by themselves.',
          v_day, 'NORMAL', m.id, m.name, m.role, b.id, b.name, b.role, 'REPORT_' || pl.id, false, 'REPORT', pl.id::text, 'Report')
        RETURNING id INTO v_id;
        INSERT INTO public.lwb_task_report(plan_id, user_id, day, task_id) VALUES (pl.id, m.id, v_day, v_id);
        PERFORM public.lwb_task_notify(m.id, left('📝 ' || v_lbl || ' report for ' || b.name || ' by ' || to_char(pl.at_time, 'FMHH12:MI AM'), 150),
          'TSK-' || v_id || ' · Open Tasks, answer and Send report.', 'TASK_NEW');
        v_made := v_made + 1;
      END LOOP;
      UPDATE public.lwb_task_report_plan SET made_on = v_day WHERE id = pl.id;
    END IF;
    IF pl.told_on IS DISTINCT FROM v_day AND v_time >= pl.at_time AND v_time < pl.at_time + interval '3 hours'
       AND EXISTS (SELECT 1 FROM public.lwb_task_report r WHERE r.plan_id = pl.id AND r.day = v_day) THEN
      SELECT count(*) FILTER (WHERE r.sent_at IS NOT NULL), count(*),
        string_agg(coalesce(nullif(btrim(u.full_name),''),'Staff'), ', ' ORDER BY u.full_name) FILTER (WHERE r.sent_at IS NULL)
        INTO v_sent, v_all, v_miss
      FROM public.lwb_task_report r JOIN public.user_profiles u ON u.id = r.user_id WHERE r.plan_id = pl.id AND r.day = v_day;
      PERFORM public.lwb_task_notify(b.id, left('📝 Team report ' || to_char(pl.at_time, 'FMHH12:MI AM') || ': ' || v_sent || ' / ' || v_all || ' sent', 150),
        left(CASE WHEN v_miss IS NULL THEN 'Everyone sent the report. Open Tasks › Reporting to read.' ELSE 'Not sent: ' || v_miss || '. Open Tasks › Reporting to read and remind.' END, 600),
        'TASK_REPORT');
      UPDATE public.lwb_task_report_plan SET told_on = v_day WHERE id = pl.id;
      v_told := v_told + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('made', v_made, 'told', v_told);
END;
$fn$;

-- The person sends his report. p_answers: ["...", "..."] in the order of the questions.
CREATE OR REPLACE FUNCTION public.lwb_task_report_send(p_task bigint, p_answers jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  r record; pl record; v_auto jsonb; v_ans jsonb; v_name text;
BEGIN
  SELECT * INTO r FROM public.lwb_task_report x WHERE x.task_id = p_task AND x.user_id = auth.uid() FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Report not found'; END IF;
  SELECT * INTO pl FROM public.lwb_task_report_plan WHERE id = r.plan_id;
  SELECT coalesce(jsonb_agg(left(btrim(coalesce(e,'')),1000) ORDER BY n), '[]'::jsonb) INTO v_ans
  FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_answers) = 'array' THEN p_answers ELSE '[]'::jsonb END) WITH ORDINALITY a(e, n) WHERE n <= 6;
  IF coalesce(btrim(v_ans->>0),'') = '' THEN RAISE EXCEPTION 'Please answer the first question'; END IF;
  v_auto := public.lwb_report_auto(auth.uid(), r.day);
  UPDATE public.lwb_task_report SET answers = v_ans, auto = v_auto, sent_at = now() WHERE id = r.id;
  SELECT coalesce(nullif(btrim(full_name),''),'Staff') INTO v_name FROM public.user_profiles WHERE id = auth.uid();
  UPDATE public.lwb_tasks SET status = 'DONE', done_at = now(), closed_by = auth.uid(), closed_by_name = v_name, last_activity_at = now(),
    update_count = update_count + 1 WHERE id = p_task AND status IN ('OPEN','IN_PROGRESS');
  INSERT INTO public.lwb_task_updates(task_id, body, by_user, by_name, status_after)
  VALUES (p_task, left('📝 Report sent: ' || (v_ans->>0), 2000), auth.uid(), v_name, 'DONE');
  IF pl.id IS NOT NULL THEN
    PERFORM public.lwb_task_notify(pl.boss_id, left('📝 Report from ' || v_name, 150), left(v_ans->>0, 600), 'TASK_REPORT');
  END IF;
  RETURN v_auto;
END;
$fn$;

-- Plans this login sees (Admin: all; others: his own as boss) + today's sent / total.
CREATE OR REPLACE FUNCTION public.lwb_task_report_plans()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'boss_id', p.boss_id, 'boss', coalesce(nullif(btrim(u.full_name),''),'Boss'), 'boss_role', public.lwb_task_role_label(u.role),
    'who', p.who, 'roles', to_jsonb(p.roles), 'people', to_jsonb(p.people), 'every', p.every, 'weekday', p.weekday,
    'at_time', to_char(p.at_time,'HH24:MI'), 'questions', p.questions, 'active', p.active,
    'members', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'role', public.lwb_task_role_label(m.role))), '[]'::jsonb) FROM public.lwb_report_members(p.id) m),
    'last_day', (SELECT max(r.day) FROM public.lwb_task_report r WHERE r.plan_id = p.id),
    'sent', (SELECT count(*) FROM public.lwb_task_report r WHERE r.plan_id = p.id AND r.day = (SELECT max(x.day) FROM public.lwb_task_report x WHERE x.plan_id = p.id) AND r.sent_at IS NOT NULL),
    'total', (SELECT count(*) FROM public.lwb_task_report r WHERE r.plan_id = p.id AND r.day = (SELECT max(x.day) FROM public.lwb_task_report x WHERE x.plan_id = p.id))
  ) ORDER BY public.lwb_task_rank(u.role), u.full_name, p.id), '[]'::jsonb)
  FROM public.lwb_task_report_plan p JOIN public.user_profiles u ON u.id = p.boss_id
  WHERE public.lwb_task_my_role() = 'admin' OR p.boss_id = auth.uid();
$fn$;

-- Reports of one plan on a day (boss / Admin), or the report form of one task (the person).
CREATE OR REPLACE FUNCTION public.lwb_task_report_day(p_plan bigint, p_day date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE pl record; v_day date;
BEGIN
  SELECT * INTO pl FROM public.lwb_task_report_plan WHERE id = p_plan;
  IF pl.id IS NULL OR NOT (public.lwb_task_my_role() = 'admin' OR pl.boss_id = auth.uid()) THEN RAISE EXCEPTION 'Reporting not found'; END IF;
  v_day := coalesce(p_day, (SELECT max(day) FROM public.lwb_task_report WHERE plan_id = p_plan), public.lwb_task_today());
  RETURN jsonb_build_object('day', v_day, 'questions', pl.questions, 'rows', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', r.user_id, 'name', coalesce(nullif(btrim(u.full_name),''),'Staff'),
      'role', public.lwb_task_role_label(u.role), 'task_id', r.task_id, 'sent_at', r.sent_at, 'answers', r.answers,
      'auto', coalesce(r.auto, public.lwb_report_auto(r.user_id, r.day))) ORDER BY r.sent_at IS NULL DESC, u.full_name), '[]'::jsonb)
    FROM public.lwb_task_report r JOIN public.user_profiles u ON u.id = r.user_id WHERE r.plan_id = p_plan AND r.day = v_day));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_task_report_form(p_task bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r record; pl record;
BEGIN
  SELECT * INTO r FROM public.lwb_task_report x WHERE x.task_id = p_task
    AND (x.user_id = auth.uid() OR public.lwb_task_my_role() = 'admin'
         OR EXISTS (SELECT 1 FROM public.lwb_task_report_plan q WHERE q.id = x.plan_id AND q.boss_id = auth.uid()));
  IF r.id IS NULL THEN RAISE EXCEPTION 'Report not found'; END IF;
  SELECT * INTO pl FROM public.lwb_task_report_plan WHERE id = r.plan_id;
  RETURN jsonb_build_object('questions', coalesce(pl.questions, '[]'::jsonb), 'answers', r.answers, 'sent_at', r.sent_at,
    'mine', r.user_id = auth.uid(), 'auto', coalesce(r.auto, public.lwb_report_auto(r.user_id, r.day)), 'day', r.day);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_report_members(bigint), public.lwb_report_plan_save(jsonb), public.lwb_report_plan_delete(bigint),
  public.lwb_report_auto(uuid,date), public.lwb_task_report_tick(timestamptz), public.lwb_task_report_send(bigint,jsonb),
  public.lwb_task_report_plans(), public.lwb_task_report_day(bigint,date), public.lwb_task_report_form(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_report_plan_save(jsonb), public.lwb_report_plan_delete(bigint), public.lwb_task_report_send(bigint,jsonb),
  public.lwb_task_report_plans(), public.lwb_task_report_day(bigint,date), public.lwb_task_report_form(bigint) TO authenticated;

DO $do$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'lwb_task_report_tick';
    PERFORM cron.schedule('lwb_task_report_tick', '*/15 * * * *', 'SELECT public.lwb_task_report_tick()');
  END IF;
END $do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'report plan table' AS item, to_regclass('public.lwb_task_report_plan') IS NOT NULL AS ok
UNION ALL SELECT 'report tick', to_regprocedure('public.lwb_task_report_tick(timestamptz)') IS NOT NULL;

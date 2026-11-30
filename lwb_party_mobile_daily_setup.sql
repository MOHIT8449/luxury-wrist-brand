-- PARTY MOBILE: DAILY URGENT TASK (Mohit, 30 Nov 2026)
--
-- Mohit asked: the "fill missing party mobile" task must keep going by itself, Urgent, due today,
-- with the party names in it, for every Sales Head and every salesman who still has parties
-- without a number. Also for parties added later without a number.
--   * lwb_party_mobile_tasks_daily(p_morning): for each Sales Head (all parties) and salesman
--     (his parties) with pending parties:
--       - an open PARTY_MOBILE task is made Urgent, due today, title = count, details = party names;
--       - no open task: a new one (Urgent, due today, names) + 🔔 TASK_NEW bell.
--     p_morning = true (8 AM IST): also a 🔔 reminder bell for tasks already open.
--   * pg_cron: 8:00 AM IST (morning bell) and every hour at :05 (new parties, counts, names; no bell).
--   * A task still closes by itself when the person's list is empty (lwb_party_mobile_task_setup.sql).
--   * No siren (auto tasks never ring the siren).
--   * Same for DUPLICATE numbers (Mohit, 30 Nov 2026): a party whose number is also on another party or a login
--     ("⚠ Same no." in the Dial Book) -> PARTY_DUP task, Urgent, due today, names + the other contact, to every
--     Sales Head and the party's salesman. Fix with ✏️ in the Dial Book (right number or remove). The task
--     closes by itself (DONE) on the next hourly run when that person has no duplicate left.
-- Only lwb_tasks and erp_notifications are written. Safe to run again.

CREATE OR REPLACE FUNCTION public.lwb_party_mobile_names(p_user uuid, p_all boolean)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  WITH b AS (SELECT b.customer_name, b.city, b.owner_name FROM public.lwb_party_mobile_base() b
             WHERE p_all OR b.owner_id = p_user ORDER BY b.owner_name NULLS FIRST, b.customer_name),
       n AS (SELECT count(*) AS c FROM b),
       l AS (SELECT string_agg('• ' || upper(btrim(b.customer_name)) || coalesce(' (' || nullif(btrim(coalesce(b.city,'')),'') || ')', '')
                     || CASE WHEN p_all THEN ' – ' || coalesce(b.owner_name, 'Office') ELSE '' END, E'\n') AS t
             FROM (SELECT * FROM b LIMIT 30) b)
  SELECT coalesce(l.t, '') || CASE WHEN n.c > 30 THEN E'\n+ ' || (n.c - 30) || ' more (open 📞 Party Mobile Pending)' ELSE '' END
  FROM l, n;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_mobile_names(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- Parties whose number is also on another active party or an active login (Dial Book "⚠ Same no.").
CREATE OR REPLACE FUNCTION public.lwb_party_dup_base()
RETURNS TABLE(customer_id uuid, customer_name text, city text, owner_id uuid, owner_name text, same_as text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  WITH n AS (SELECT m.id, m.customer_name::text AS name, m.city::text AS city,
                    right(regexp_replace(coalesce(m.mobile,''), '\D', '', 'g'), 10) AS mob
             FROM public.lwb_customer_master m
             WHERE coalesce(m.is_active, true) AND (to_jsonb(m)->>'merged_into') IS NULL AND public.lwb_mobile_ok(m.mobile)),
       o AS (SELECT n.id, n.name, n.mob FROM n
             UNION ALL
             SELECT NULL::uuid, btrim(p.full_name) || ' (LWB ' || initcap(btrim(p.role)) || ')', right(regexp_replace(coalesce(to_jsonb(p)->>'mobile',''), '\D', '', 'g'), 10)
             FROM public.user_profiles p WHERE p.active = true AND public.lwb_mobile_ok(to_jsonb(p)->>'mobile'))
  SELECT n.id, n.name, n.city,
    CASE WHEN sp.id IS NOT NULL THEN a.salesman_id END,
    CASE WHEN sp.id IS NOT NULL THEN coalesce(nullif(btrim(sp.full_name),''), 'Salesman') END,
    (SELECT string_agg(DISTINCT upper(btrim(o.name)), ', ') FROM o WHERE o.mob = n.mob AND o.id IS DISTINCT FROM n.id)
  FROM n
  LEFT JOIN public.lwb_party_salesman a ON a.customer_id = n.id
  LEFT JOIN public.user_profiles sp ON sp.id = a.salesman_id AND sp.active = true AND lower(btrim(sp.role)) IN ('sales','salesman')
  WHERE EXISTS (SELECT 1 FROM o WHERE o.mob = n.mob AND o.id IS DISTINCT FROM n.id);
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_dup_base() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_dup_names(p_user uuid, p_all boolean)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  WITH b AS (SELECT * FROM public.lwb_party_dup_base() b WHERE p_all OR b.owner_id = p_user ORDER BY b.same_as, b.customer_name),
       n AS (SELECT count(*) AS c FROM b),
       l AS (SELECT string_agg('• ' || upper(btrim(b.customer_name)) || coalesce(' (' || nullif(btrim(coalesce(b.city,'')),'') || ')', '')
                     || ' = same no. as ' || coalesce(b.same_as, '?')
                     || CASE WHEN p_all THEN ' – ' || coalesce(b.owner_name, 'Office') ELSE '' END, E'\n') AS t
             FROM (SELECT * FROM b LIMIT 30) b)
  SELECT coalesce(l.t, '') || CASE WHEN n.c > 30 THEN E'\n+ ' || (n.c - 30) || ' more (Dial Book › Parties › ⚠ Same no.)' ELSE '' END FROM l, n;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_dup_names(uuid, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_mobile_tasks_daily(p_morning boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  v_today date := public.lwb_task_today();
  v_by uuid; v_by_name text;
  v_batch bigint;
  v_new integer := 0; v_upd integer := 0; v_done integer := 0; v_key text;
  v_n integer; v_title text; v_det text; v_id bigint;
  u record; t record;
BEGIN
  SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'Admin') INTO v_by, v_by_name FROM public.user_profiles p
  WHERE p.active = true AND lower(btrim(p.role)) = 'admin' ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_by IS NULL THEN RETURN jsonb_build_object('new', 0, 'updated', 0); END IF;

  FOREACH v_key IN ARRAY ARRAY['PARTY_MOBILE','PARTY_DUP'] LOOP
  -- duplicate task: close the ones whose person has nothing left
  IF v_key = 'PARTY_DUP' THEN
    FOR t IN SELECT * FROM public.lwb_tasks WHERE auto_key = 'PARTY_DUP' AND status IN ('OPEN','IN_PROGRESS') FOR UPDATE LOOP
      IF NOT EXISTS (SELECT 1 FROM public.lwb_party_dup_base() b
                     WHERE lower(btrim(coalesce(t.assigned_to_role,''))) = 'manager' OR b.owner_id = t.assigned_to) THEN
        UPDATE public.lwb_tasks SET status = 'DONE', done_at = now(), closed_by = t.assigned_to, closed_by_name = t.assigned_to_name WHERE id = t.id;
        INSERT INTO public.lwb_task_updates(task_id, body, by_user, by_name, status_after)
        VALUES (t.id, 'Marked done · no duplicate party number left', t.assigned_to, t.assigned_to_name, 'DONE');
        v_done := v_done + 1;
      END IF;
    END LOOP;
  END IF;
  FOR u IN
    SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'Staff') AS name, lower(btrim(p.role)) AS role
    FROM public.user_profiles p
    WHERE p.active = true AND (lower(btrim(p.role)) = 'manager'
      OR (lower(btrim(p.role)) IN ('sales','salesman') AND
          CASE WHEN v_key = 'PARTY_MOBILE' THEN EXISTS (SELECT 1 FROM public.lwb_party_mobile_base() b WHERE b.owner_id = p.id)
               ELSE EXISTS (SELECT 1 FROM public.lwb_party_dup_base() b WHERE b.owner_id = p.id) END))
    ORDER BY public.lwb_task_rank(p.role), 2
  LOOP
    IF v_key = 'PARTY_MOBILE' THEN
      v_n := coalesce(public.lwb_party_mobile_pending_for(u.id), 0);
      CONTINUE WHEN v_n = 0;
      v_title := '📞 URGENT: fill mobile number of ' || v_n || ' parties · ✅ complete today';
      v_det := left(CASE WHEN u.role = 'manager'
          THEN v_n || ' parties have no mobile number (all salesmen + office). '
          ELSE v_n || ' of your parties have no mobile number. ' END
        || 'Open "📞 Party Mobile Pending", type the number, Save. Complete today. This task comes every day till the list is empty.'
        || E'\n\n' || public.lwb_party_mobile_names(u.id, u.role = 'manager'), 2000);
    ELSE
      SELECT count(*) INTO v_n FROM public.lwb_party_dup_base() b WHERE u.role = 'manager' OR b.owner_id = u.id;
      CONTINUE WHEN v_n = 0;
      v_title := '⚠ URGENT: fix duplicate number of ' || v_n || ' parties · ✅ complete today';
      v_det := left(CASE WHEN u.role = 'manager'
          THEN v_n || ' parties have the same number as another party / login (all salesmen + office). '
          ELSE v_n || ' of your parties have the same number as another party / login. ' END
        || 'Dial Book › Parties › "⚠ Same no." › ✏️: put the right number or remove the wrong one. Complete today. '
        || 'This task closes by itself when no duplicate is left.'
        || E'\n\n' || public.lwb_party_dup_names(u.id, u.role = 'manager'), 2000);
    END IF;
    SELECT * INTO t FROM public.lwb_tasks WHERE auto_key = v_key AND assigned_to = u.id
      AND status IN ('OPEN','IN_PROGRESS') ORDER BY id DESC LIMIT 1;
    IF FOUND THEN
      IF t.title IS DISTINCT FROM v_title OR t.details IS DISTINCT FROM v_det OR t.priority <> 'URGENT' OR t.due_date <> v_today THEN
        UPDATE public.lwb_tasks SET title = v_title, details = v_det, priority = 'URGENT', due_date = v_today,
          reminded_on = CASE WHEN t.due_date <> v_today THEN NULL ELSE reminded_on END, overdue_told = false
        WHERE id = t.id;
        v_upd := v_upd + 1;
      END IF;
      IF p_morning THEN
        INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
        VALUES (u.id, left('Today: ' || v_title, 150),
          left('TSK-' || t.id || ' · ' || v_title || ' · Due today.', 600), 'TASK_DUE');
      END IF;
    ELSE
      v_batch := coalesce(v_batch, nextval('public.lwb_task_batch_seq'));
      INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
        assigned_by, assigned_by_name, assigned_by_role, auto_key)
      VALUES (v_batch, v_title, v_det, v_today, 'URGENT', u.id, u.name, u.role, v_by, v_by_name, 'admin', v_key)
      RETURNING id INTO v_id;
      INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
      SELECT u.id, left('New task: ' || v_title, 150),
        left('TSK-' || v_id || ' · ' || v_title || ' · Due today · by ' || v_by_name || '.', 600), 'TASK_NEW'
      WHERE u.id IS DISTINCT FROM v_by;
      v_new := v_new + 1;
    END IF;
  END LOOP;
  END LOOP;
  RETURN jsonb_build_object('new', v_new, 'updated', v_upd, 'done', v_done, 'pending', (SELECT count(*) FROM public.lwb_party_mobile_base()),
    'duplicates', (SELECT count(*) FROM public.lwb_party_dup_base()));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_party_mobile_tasks_daily(boolean) FROM PUBLIC, anon, authenticated;

DO $do$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname IN ('lwb_party_mobile_morning', 'lwb_party_mobile_hourly');
    PERFORM cron.schedule('lwb_party_mobile_morning', '30 2 * * *', 'SELECT public.lwb_party_mobile_tasks_daily(true)');  -- 8:00 AM IST
    PERFORM cron.schedule('lwb_party_mobile_hourly', '5 * * * *', 'SELECT public.lwb_party_mobile_tasks_daily(false)');
  END IF;
END $do$;

-- Today: give / update now (with the bell for tasks already open).
SELECT public.lwb_party_mobile_tasks_daily(true);

-- LUXURY WRIST BRAND ERP — TASK CENTER, part 2: set the Team tree + Request to a senior (11 Dec 2026, Mohit)
--
-- Mohit asked: "I want to move people up / down in the tree myself, and see who can give a task to whom.
-- Staff should also be able to tell the Admin: this task is pending with you, please do it."
--
-- 1. lwb_task_boss: Admin sets "Reports to" for any person (Team tree > Edit tree). Empty = automatic
--    (salesman -> his Sales Head, others -> the senior who gives them most tasks, else Admin).
--    A boss set here can give tasks to his whole team below him and sees their tasks,
--    even when the person's role is senior (e.g. Accounts placed under the Godown Manager).
-- 2. Request up: anyone may give a task to a senior (even the Admin). It is saved as kind REQUEST,
--    always Normal (never rings the siren), cannot be passed down, and the bell says "Request from ...".
--    Down / own level stays kind TASK, same rules as before.
-- 3. lwb_task_targets: the "Give a task" list with kind TASK / REQUEST per person.
--
-- Tasks only. Orders, stock, bills, payments and Tally are NOT changed. Safe to run again.
-- Run after lwb_task_center_setup.sql.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_task_boss (
  user_id uuid PRIMARY KEY,
  boss_id uuid NOT NULL,
  set_by uuid DEFAULT auth.uid(),
  set_by_name text,
  set_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id <> boss_id)
);
ALTER TABLE public.lwb_task_boss ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lwb_task_boss_read ON public.lwb_task_boss;
CREATE POLICY lwb_task_boss_read ON public.lwb_task_boss FOR SELECT TO authenticated USING (public.lwb_task_my_role() <> '');
REVOKE ALL ON TABLE public.lwb_task_boss FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.lwb_task_boss TO authenticated;

ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'TASK';
ALTER TABLE public.lwb_tasks DROP CONSTRAINT IF EXISTS lwb_tasks_kind_chk;
ALTER TABLE public.lwb_tasks ADD CONSTRAINT lwb_tasks_kind_chk CHECK (kind IN ('TASK','REQUEST'));

-- Is p_user somewhere below p_boss in the tree set by Admin? (walks up, max 12 levels)
CREATE OR REPLACE FUNCTION public.lwb_task_under(p_user uuid, p_boss uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH RECURSIVE up(id, lv) AS (
    SELECT b.boss_id, 1 FROM public.lwb_task_boss b WHERE b.user_id = p_user
    UNION ALL
    SELECT b.boss_id, up.lv + 1 FROM up JOIN public.lwb_task_boss b ON b.user_id = up.id WHERE up.lv < 12
  )
  SELECT p_user IS NOT NULL AND p_boss IS NOT NULL AND EXISTS (SELECT 1 FROM up WHERE up.id = p_boss);
$fn$;

-- What the logged-in user may give to p_to: 'TASK' (own level / below / own team), 'REQUEST' (senior), NULL (no).
CREATE OR REPLACE FUNCTION public.lwb_task_kind_for(p_to uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH me AS (SELECT public.lwb_task_my_role() AS r),
  u AS (SELECT x.id, lower(btrim(x.role)) AS role FROM public.user_profiles x WHERE x.id = p_to AND x.active = true)
  SELECT CASE
    WHEN me.r = '' OR u.id IS NULL THEN NULL
    WHEN me.r = 'admin' OR u.id = auth.uid() THEN 'TASK'
    WHEN public.lwb_task_rank(u.role) = 99 THEN NULL
    WHEN public.lwb_task_under(u.id, auth.uid()) THEN 'TASK'
    WHEN public.lwb_task_rank(u.role) >= public.lwb_task_rank(me.r) THEN 'TASK'
    ELSE 'REQUEST' END
  FROM me LEFT JOIN u ON true;
$fn$;

-- Who can see a task: person, giver, Admin, Sales Head (as before) + the person's boss chain in the tree.
CREATE OR REPLACE FUNCTION public.lwb_task_visible(p_to uuid, p_by uuid, p_to_role text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH me AS (SELECT public.lwb_task_my_role() AS r)
  SELECT me.r <> '' AND (p_to = auth.uid() OR p_by = auth.uid() OR me.r IN ('admin','manager')
    OR public.lwb_task_under(p_to, auth.uid()))
  FROM me;
$fn$;

-- Give-a-task list: everyone this login may give to, with kind. Self first in its group.
CREATE OR REPLACE FUNCTION public.lwb_task_targets()
RETURNS TABLE(id uuid, name text, role text, role_label text, rank integer, is_me boolean, kind text, in_team boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT * FROM (
    SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'Staff') AS name, lower(btrim(p.role)) AS role,
      public.lwb_task_role_label(p.role) AS role_label, public.lwb_task_rank(p.role) AS rank, p.id = auth.uid() AS is_me,
      public.lwb_task_kind_for(p.id) AS kind, public.lwb_task_under(p.id, auth.uid()) AS in_team
    FROM public.user_profiles p
    WHERE public.lwb_task_my_role() <> '' AND p.active = true
  ) x
  WHERE x.kind IS NOT NULL
  ORDER BY x.rank, x.name;
$fn$;

-- Admin: set who a person reports to (p_boss NULL = back to automatic).
CREATE OR REPLACE FUNCTION public.lwb_task_set_boss(p_user uuid, p_boss uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_u text; v_b text; v_me text;
BEGIN
  IF public.lwb_task_my_role() <> 'admin' THEN RAISE EXCEPTION 'Only Admin can change the Team tree'; END IF;
  SELECT lower(btrim(x.role)) INTO v_u FROM public.user_profiles x WHERE x.id = p_user AND x.active;
  IF v_u IS NULL OR public.lwb_task_rank(v_u) = 99 THEN RAISE EXCEPTION 'This login is not in the task tree'; END IF;
  IF v_u = 'admin' THEN RAISE EXCEPTION 'Admin is at the top of the tree'; END IF;
  IF p_boss IS NULL THEN DELETE FROM public.lwb_task_boss WHERE user_id = p_user; RETURN; END IF;
  IF p_boss = p_user THEN RAISE EXCEPTION 'A person cannot report to himself'; END IF;
  SELECT lower(btrim(x.role)) INTO v_b FROM public.user_profiles x WHERE x.id = p_boss AND x.active;
  IF v_b IS NULL OR public.lwb_task_rank(v_b) = 99 THEN RAISE EXCEPTION 'Pick an active staff login as boss'; END IF;
  IF public.lwb_task_under(p_boss, p_user) THEN RAISE EXCEPTION 'Not possible: that person is already in his team (below him)'; END IF;
  SELECT coalesce(nullif(btrim(x.full_name),''), 'Admin') INTO v_me FROM public.user_profiles x WHERE x.id = auth.uid();
  INSERT INTO public.lwb_task_boss(user_id, boss_id, set_by, set_by_name, set_at)
  VALUES (p_user, p_boss, auth.uid(), v_me, now())
  ON CONFLICT (user_id) DO UPDATE SET boss_id = EXCLUDED.boss_id, set_by = EXCLUDED.set_by, set_by_name = EXCLUDED.set_by_name, set_at = now();
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Give a task (same as part 1) + kind: senior -> REQUEST (Normal, no pass down), tree team -> allowed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_add(p jsonb)
RETURNS bigint[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_title text := nullif(btrim(coalesce(p->>'title','')),'');
  v_details text := nullif(btrim(coalesce(p->>'details','')),'');
  v_pri text := upper(coalesce(nullif(btrim(p->>'priority'),''),'NORMAL'));
  v_rep text := upper(coalesce(nullif(btrim(p->>'repeat'),''),'ONCE'));
  v_proof text := upper(coalesce(nullif(btrim(p->>'proof'),''),'NONE'));
  v_steps jsonb := public.lwb_task_steps(p->'checklist');
  v_pass boolean := coalesce((p->>'allow_pass')::boolean, true);
  v_ltype text := left(nullif(btrim(coalesce(p#>>'{link,type}','')),''), 30);
  v_lid text := left(nullif(btrim(coalesce(p#>>'{link,id}','')),''), 100);
  v_llabel text := left(nullif(btrim(coalesce(p#>>'{link,label}','')),''), 150);
  v_due date;
  v_name text;
  v_batch bigint;
  v_ids bigint[] := '{}';
  v_to uuid;
  v_kind text;
  u record;
  v_id bigint;
BEGIN
  IF v_role = '' THEN RAISE EXCEPTION 'Login is not active'; END IF;
  IF v_title IS NULL THEN RAISE EXCEPTION 'Please enter the task'; END IF;
  IF v_pri NOT IN ('NORMAL','URGENT') THEN RAISE EXCEPTION 'Invalid priority'; END IF;
  IF v_rep NOT IN ('ONCE','DAILY','WEEKLY') THEN RAISE EXCEPTION 'Invalid repeat'; END IF;
  IF v_proof NOT IN ('NONE','NOTE','PHOTO') THEN RAISE EXCEPTION 'Invalid proof'; END IF;
  BEGIN
    v_due := coalesce(nullif(p->>'due_date','')::date, public.lwb_task_today());
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Please select a valid due date';
  END;
  IF v_due < public.lwb_task_today() THEN RAISE EXCEPTION 'Due date cannot be before today'; END IF;
  IF jsonb_typeof(p->'assignees') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'assignees') = 0 THEN
    RAISE EXCEPTION 'Please select who gets the task';
  END IF;
  IF jsonb_array_length(p->'assignees') > 200 THEN RAISE EXCEPTION 'Maximum 200 people in one task'; END IF;
  IF v_lid IS NULL THEN v_ltype := NULL; END IF;

  SELECT coalesce(nullif(btrim(x.full_name),''), 'Staff') INTO v_name FROM public.user_profiles x WHERE x.id = auth.uid();
  v_batch := nextval('public.lwb_task_batch_seq');

  FOR v_to IN SELECT DISTINCT (e)::uuid FROM jsonb_array_elements_text(p->'assignees') e LOOP
    SELECT x.id, coalesce(nullif(btrim(x.full_name),''), 'Staff') AS name, lower(btrim(x.role)) AS role
      INTO u FROM public.user_profiles x WHERE x.id = v_to AND x.active = true;
    IF u.id IS NULL THEN RAISE EXCEPTION 'Selected login is not active'; END IF;
    v_kind := public.lwb_task_kind_for(u.id);
    IF v_kind IS NULL THEN
      RAISE EXCEPTION 'You cannot give a task to % (%)', u.name, public.lwb_task_role_label(u.role);
    END IF;
    INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
      assigned_by, assigned_by_name, assigned_by_role, checklist, repeat_every, proof, allow_pass, link_type, link_id, link_label, kind)
    VALUES (v_batch, left(v_title,150), left(v_details,2000), v_due,
      CASE WHEN v_kind = 'REQUEST' THEN 'NORMAL' ELSE v_pri END, u.id, u.name, u.role,
      auth.uid(), v_name, v_role, v_steps, v_rep, v_proof, CASE WHEN v_kind = 'REQUEST' THEN false ELSE v_pass END,
      v_ltype, v_lid, v_llabel, v_kind)
    RETURNING id INTO v_id;
    v_ids := v_ids || v_id;
    PERFORM public.lwb_task_notify(u.id,
      CASE WHEN v_kind = 'REQUEST' THEN '⬆ Request from ' || v_name || ': ' || left(v_title,90)
           ELSE CASE WHEN v_pri = 'URGENT' THEN 'URGENT · ' ELSE '' END || 'New task: ' || left(v_title,100) END,
      'TSK-' || v_id || ' · ' || v_title || ' · Due ' || to_char(v_due,'DD Mon YYYY')
        || ' · by ' || v_name || ' (' || public.lwb_task_role_label(v_role) || ').',
      'TASK_NEW');
  END LOOP;
  RETURN v_ids;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Task Center (same as part 1) + tree set by Admin:
--   up_id: Admin's pick first, then salesman -> Sales Head, then top senior giver, else Admin.
--   up_manual = true when Admin picked it. Scope: Admin / Sales Head all; others himself + his tree team
--   (+ Godown Manager: people he gave tasks to). can_edit = Admin.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_center(p_days integer DEFAULT 7)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_today date := public.lwb_task_today();
  v_days integer := least(greatest(coalesce(p_days,7),1),366);
  v_admin uuid;
  v_heads boolean := to_regclass('public.lwb_salesmen') IS NOT NULL;
  v_out jsonb;
BEGIN
  IF v_role = '' THEN RAISE EXCEPTION 'Login is not active'; END IF;
  SELECT x.id INTO v_admin FROM public.user_profiles x WHERE x.active AND lower(btrim(x.role)) = 'admin' ORDER BY x.id LIMIT 1;

  WITH ppl AS (
    SELECT x.id, coalesce(nullif(btrim(x.full_name),''), 'Staff') AS name, lower(btrim(x.role)) AS role
    FROM public.user_profiles x
    WHERE x.active AND public.lwb_task_rank(x.role) < 99
      AND (v_role IN ('admin','manager') OR x.id = auth.uid() OR public.lwb_task_under(x.id, auth.uid())
        OR (v_role = 'warehouse' AND EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.assigned_by = auth.uid() AND t.assigned_to = x.id
              AND t.created_at > now() - interval '60 days')))
  ), man AS (
    SELECT b.user_id AS id, b.boss_id AS up
    FROM public.lwb_task_boss b JOIN public.user_profiles h ON h.id = b.boss_id AND h.active
  ), head AS (
    SELECT s.user_id AS id, s.head_id AS up
    FROM public.lwb_salesmen s JOIN public.user_profiles h ON h.id = s.head_id AND h.active
    WHERE v_heads AND s.head_id IS NOT NULL
  ), giver AS (
    SELECT DISTINCT ON (t.assigned_to) t.assigned_to AS id, t.assigned_by AS up
    FROM public.lwb_tasks t JOIN public.user_profiles g ON g.id = t.assigned_by AND g.active
    WHERE t.created_at > now() - interval '60 days' AND t.assigned_by <> t.assigned_to
      AND lower(btrim(g.role)) <> 'admin' AND t.kind = 'TASK'
      AND public.lwb_task_rank(g.role) < public.lwb_task_rank(t.assigned_to_role)
    GROUP BY t.assigned_to, t.assigned_by
    ORDER BY t.assigned_to, count(*) DESC, max(t.created_at) DESC
  ), cnt AS (
    SELECT t.assigned_to AS id,
      count(*) FILTER (WHERE t.status IN ('OPEN','IN_PROGRESS')) AS pending,
      count(*) FILTER (WHERE t.status IN ('OPEN','IN_PROGRESS') AND t.due_date < v_today) AS overdue,
      count(*) FILTER (WHERE t.status IN ('OPEN','IN_PROGRESS') AND t.due_date = v_today) AS due_today,
      count(*) FILTER (WHERE t.status IN ('OPEN','IN_PROGRESS') AND (t.auto_key IS NOT NULL OR t.ref_type IS NOT NULL)) AS auto_open,
      count(*) FILTER (WHERE t.status IN ('OPEN','IN_PROGRESS') AND t.priority = 'URGENT') AS urgent,
      count(*) FILTER (WHERE t.status IN ('OPEN','IN_PROGRESS') AND t.kind = 'REQUEST') AS requests,
      count(*) FILTER (WHERE t.status = 'DONE' AND (t.done_at AT TIME ZONE 'Asia/Kolkata')::date = v_today) AS done_today,
      count(*) FILTER (WHERE t.status = 'DONE' AND (t.done_at AT TIME ZONE 'Asia/Kolkata')::date > v_today - v_days) AS done_period,
      max(v_today - (t.created_at AT TIME ZONE 'Asia/Kolkata')::date) FILTER (WHERE t.status IN ('OPEN','IN_PROGRESS')) AS oldest,
      max(t.last_activity_at) AS last_at
    FROM public.lwb_tasks t
    WHERE t.status IN ('OPEN','IN_PROGRESS') OR (t.status = 'DONE' AND t.done_at > now() - make_interval(days => v_days + 1))
    GROUP BY t.assigned_to
  ), gave AS (
    SELECT t.assigned_by AS id, count(*) FILTER (WHERE t.status IN ('OPEN','IN_PROGRESS')) AS given_open
    FROM public.lwb_tasks t WHERE t.assigned_by <> t.assigned_to AND t.status IN ('OPEN','IN_PROGRESS')
    GROUP BY t.assigned_by
  )
  SELECT jsonb_build_object(
    'today', v_today, 'days', v_days, 'me', auth.uid(), 'role', v_role, 'can_edit', v_role = 'admin',
    'people', coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'role', p.role, 'role_label', public.lwb_task_role_label(p.role),
      'up_id', CASE WHEN p.role = 'admin' THEN NULL
                    ELSE coalesce((SELECT m.up FROM man m WHERE m.id = p.id),
                                  (SELECT h.up FROM head h WHERE h.id = p.id AND h.up <> p.id),
                                  (SELECT g.up FROM giver g WHERE g.id = p.id AND g.up <> p.id), v_admin) END,
      'up_manual', EXISTS (SELECT 1 FROM man m WHERE m.id = p.id) AND p.role <> 'admin',
      'pending', coalesce(c.pending,0), 'overdue', coalesce(c.overdue,0), 'due_today', coalesce(c.due_today,0),
      'auto_open', coalesce(c.auto_open,0), 'urgent', coalesce(c.urgent,0), 'requests', coalesce(c.requests,0),
      'done_today', coalesce(c.done_today,0), 'done_period', coalesce(c.done_period,0),
      'oldest', c.oldest, 'given_open', coalesce(g.given_open,0), 'last_at', c.last_at,
      'done_pct', CASE WHEN coalesce(c.done_period,0) + coalesce(c.pending,0) = 0 THEN NULL
                       ELSE round(100.0 * coalesce(c.done_period,0) / (coalesce(c.done_period,0) + coalesce(c.pending,0))) END
    ) ORDER BY public.lwb_task_rank(p.role), coalesce(c.overdue,0) DESC, coalesce(c.pending,0) DESC, p.name), '[]'::jsonb))
  INTO v_out
  FROM ppl p LEFT JOIN cnt c ON c.id = p.id LEFT JOIN gave g ON g.id = p.id;
  RETURN v_out;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_task_under(uuid,uuid), public.lwb_task_kind_for(uuid), public.lwb_task_visible(uuid,uuid,text),
  public.lwb_task_targets(), public.lwb_task_set_boss(uuid,uuid), public.lwb_task_add(jsonb), public.lwb_task_center(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_task_under(uuid,uuid), public.lwb_task_kind_for(uuid), public.lwb_task_visible(uuid,uuid,text),
  public.lwb_task_targets(), public.lwb_task_set_boss(uuid,uuid), public.lwb_task_add(jsonb), public.lwb_task_center(integer) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Check: all true.
SELECT 'tree table' AS item, to_regclass('public.lwb_task_boss') IS NOT NULL AS ok
UNION ALL SELECT 'kind column', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lwb_tasks' AND column_name = 'kind')
UNION ALL SELECT 'set boss function', to_regprocedure('public.lwb_task_set_boss(uuid,uuid)') IS NOT NULL
UNION ALL SELECT 'give list function', to_regprocedure('public.lwb_task_targets()') IS NOT NULL;

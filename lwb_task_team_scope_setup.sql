-- LUXURY WRIST BRAND ERP — EVERY PERSON SEES ONLY HIS OWN TASKS + HIS TEAM'S (Mohit, voice, 28 Dec 2026)
--
-- Mohit: a Sales Head saw everybody's tasks (other Sales Heads, Godown Manager, Admin). Each person must see his own
-- tasks and those of the team below him, nobody else's. Admin still sees everything.
--
-- Team = Team tree: "Reports to" set by Admin (lwb_task_boss), else the Sales Head of the salesman (lwb_salesmen.head_id).
-- A task a person gave to somebody stays visible to him ("Given by me").
--
--   1. lwb_task_under: also follows the salesman -> Sales Head link (before: only what Admin set by hand).
--   2. lwb_task_visible (row access of lwb_tasks / lwb_task_updates): no more "Sales Head sees all".
--   3. lwb_task_center: people = himself + his team; Godown Manager also the people he gave tasks to, counting only
--      the tasks he may see.
--   4. lwb_task_work: a Sales Head gets the parties of his team, his own, and parties with no salesman.
--
-- Run after lwb_task_tree_setup.sql, lwb_task_work_setup.sql. If one of those runs again, run this again.
-- Changes no data. Safe to run again.
SET lock_timeout = '20s';
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_task_under(p_user uuid, p_boss uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH RECURSIVE link(id, up) AS (   -- one boss per person: Admin's pick first, then his Sales Head
    SELECT p.id, coalesce(
      (SELECT b.boss_id FROM public.lwb_task_boss b JOIN public.user_profiles h ON h.id = b.boss_id AND h.active WHERE b.user_id = p.id),
      (SELECT s.head_id FROM public.lwb_salesmen s JOIN public.user_profiles h ON h.id = s.head_id AND h.active WHERE s.user_id = p.id AND s.head_id <> p.id))
    FROM public.user_profiles p WHERE lower(btrim(p.role)) <> 'admin'
  ), up(id, lv) AS (
    SELECT l.up, 1 FROM link l WHERE l.id = p_user AND l.up IS NOT NULL
    UNION ALL
    SELECT l.up, up.lv + 1 FROM up JOIN link l ON l.id = up.id WHERE up.lv < 12 AND l.up IS NOT NULL
  )
  SELECT p_user IS NOT NULL AND p_boss IS NOT NULL AND p_user <> p_boss AND EXISTS (SELECT 1 FROM up WHERE up.id = p_boss);
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_task_visible(p_to uuid, p_by uuid, p_to_role text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN me.r = '' THEN false
    WHEN me.r = 'admin' OR p_to = auth.uid() OR p_by = auth.uid() THEN true
    ELSE public.lwb_task_under(p_to, auth.uid()) END
  FROM (SELECT public.lwb_task_my_role() AS r) me;
$fn$;

-- 3 + 4: only the lines named here change; stops if a line is not found.
DO $do$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('public.lwb_task_center(integer)'::regprocedure);
  IF position('lwb_task_visible' IN d) = 0 THEN
    n := replace(d, 'v_role IN (''admin'',''manager'') OR x.id = auth.uid()', 'v_role = ''admin'' OR x.id = auth.uid()');
    IF n = d THEN RAISE EXCEPTION 'lwb_task_center: people line not found'; END IF;
    d := n;
    n := replace(d, 'WHERE t.status IN (''OPEN'',''IN_PROGRESS'') OR (t.status = ''DONE'' AND t.done_at > now() - make_interval(days => v_days + 1))',
      'WHERE (t.status IN (''OPEN'',''IN_PROGRESS'') OR (t.status = ''DONE'' AND t.done_at > now() - make_interval(days => v_days + 1)))
      AND (v_role = ''admin'' OR public.lwb_task_visible(t.assigned_to, t.assigned_by, t.assigned_to_role))');
    IF n = d THEN RAISE EXCEPTION 'lwb_task_center: count line not found'; END IF;
    EXECUTE n;
  END IF;

  d := pg_get_functiondef('public.lwb_task_work(text)'::regprocedure);
  IF position('v_team' IN d) = 0 THEN
    n := replace(d, 'v_all boolean := v_role IN (''admin'', ''manager'');',
      'v_all boolean := v_role = ''admin'';
  v_team uuid[] := ARRAY(SELECT p.id FROM public.user_profiles p WHERE p.id = auth.uid() OR public.lwb_task_under(p.id, auth.uid()));');
    IF n = d THEN RAISE EXCEPTION 'lwb_task_work: role line not found'; END IF;
    d := n;
    n := replace(d, 'WHERE v_all OR w.owner_id = auth.uid()', 'WHERE v_all OR w.owner_id = ANY (v_team) OR (v_role = ''manager'' AND w.owner_id IS NULL)');
    IF n = d THEN RAISE EXCEPTION 'lwb_task_work: party line not found'; END IF;
    EXECUTE n;
  END IF;
END $do$;

REVOKE ALL ON FUNCTION public.lwb_task_under(uuid,uuid), public.lwb_task_visible(uuid,uuid,text), public.lwb_task_center(integer), public.lwb_task_work(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_task_under(uuid,uuid), public.lwb_task_visible(uuid,uuid,text), public.lwb_task_center(integer), public.lwb_task_work(text) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

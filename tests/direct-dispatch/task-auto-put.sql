-- Live lwb_task_auto_put (read from the database 18 Dec 2026), for the test only.
CREATE OR REPLACE FUNCTION public.lwb_task_auto_put(p_key text, p_to uuid, p_title text, p_details text, p_due date, p_link text, p_data jsonb, p_steps jsonb DEFAULT NULL::jsonb, p_open boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  t record; u record; v_by uuid; v_by_name text; v_id bigint;
BEGIN
  SELECT * INTO t FROM public.lwb_tasks WHERE auto_key = p_key AND assigned_to = p_to AND status IN ('OPEN','IN_PROGRESS') ORDER BY id DESC LIMIT 1 FOR UPDATE;
  IF NOT p_open THEN
    IF t.id IS NULL THEN RETURN 'none'; END IF;
    UPDATE public.lwb_tasks SET status = 'DONE', done_at = now(), closed_by = NULL, closed_by_name = 'System', auto_data = coalesce(p_data, auto_data),
      checklist = coalesce(p_steps, checklist), last_activity_at = now() WHERE id = t.id;
    INSERT INTO public.lwb_task_updates(task_id, body, by_user, by_name, status_after)
    VALUES (t.id, 'Done by itself · nothing is waiting now', t.assigned_by, 'System', 'DONE');
    RETURN 'closed';
  END IF;
  IF t.id IS NOT NULL THEN
    IF t.title IS DISTINCT FROM left(p_title,150) OR t.details IS DISTINCT FROM left(p_details,2000) OR t.due_date IS DISTINCT FROM p_due
       OR t.auto_data IS DISTINCT FROM p_data OR (p_steps IS NOT NULL AND t.checklist IS DISTINCT FROM p_steps) THEN
      UPDATE public.lwb_tasks SET title = left(p_title,150), details = left(p_details,2000), due_date = p_due, auto_data = p_data,
        checklist = coalesce(p_steps, checklist),
        reminded_on = CASE WHEN t.due_date IS DISTINCT FROM p_due THEN NULL ELSE reminded_on END
      WHERE id = t.id;
      RETURN 'updated';
    END IF;
    RETURN 'same';
  END IF;
  SELECT x.id, coalesce(nullif(btrim(x.full_name),''),'Staff') AS name, lower(btrim(x.role)) AS role INTO u
  FROM public.user_profiles x WHERE x.id = p_to AND x.active;
  IF u.id IS NULL THEN RETURN 'no-user'; END IF;
  SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'Admin') INTO v_by, v_by_name FROM public.user_profiles p
  WHERE p.active AND lower(btrim(p.role)) = 'admin' ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
    assigned_by, assigned_by_name, assigned_by_role, auto_key, auto_data, checklist, allow_pass, link_type, link_id, link_label)
  VALUES (nextval('public.lwb_task_batch_seq'), left(p_title,150), left(p_details,2000), p_due, 'NORMAL', u.id, u.name, u.role,
    coalesce(v_by, u.id), 'System', 'admin', p_key, p_data, coalesce(p_steps,'[]'::jsonb), true, 'PAGE', p_link, 'Open')
  RETURNING id INTO v_id;
  PERFORM public.lwb_task_notify(u.id, 'New task: ' || left(p_title,100), 'TSK-' || v_id || ' · ' || left(p_title,150) || ' · made by the system.', 'TASK_NEW');
  RETURN 'new';
END;
$function$;

-- LUXURY WRIST BRAND ERP — TASK CENTER, part 1 (11 Dec 2026, Mohit)
--
-- Mohit asked: one page that shows who has which task, how much is done (%), today's progress,
-- what is late and since how many days, as a tree (Admin > Sales Head > Salesman / Driver,
-- Godown Manager > godown staff, Accounts). A task given down can be passed further down.
-- Every dashboard gets a side column with the pending tasks.
--
-- New on a task (lwb_tasks):
--   parent_id     the task this one was passed down from (chain: Admin > Sales Head > Salesman)
--   checklist     small steps inside the task [{t, d, by, at}]; % done moves as steps are ticked
--   repeat_every  ONCE | DAILY | WEEKLY — when done, the next one is made by itself
--   proof         NONE | NOTE | PHOTO — what the person must give to mark it done
--   proof_path    photo of the work (bucket lwb-task-photos)
--   link_type / link_id / link_label   the party / PO / vehicle the task is about
--   allow_pass    the person may pass the task down to his team
--
-- New functions: lwb_task_check (tick a step), lwb_task_proof (photo), lwb_task_pass (pass down),
--   lwb_task_center (people + counts for the Task Center page).
-- Rules (trigger): all passed-down tasks done -> the main task is done by itself;
--   main task closed -> the passed-down ones close too; a repeat task done -> next one is given.
--
-- Tasks only. Orders, stock, bills, payments and Tally are NOT changed. Safe to run again.
-- Run after lwb_task_management_setup.sql and lwb_godown_manager_scope_setup.sql.

BEGIN;

ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS parent_id bigint REFERENCES public.lwb_tasks(id) ON DELETE SET NULL;
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS checklist jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS repeat_every text NOT NULL DEFAULT 'ONCE';
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS proof text NOT NULL DEFAULT 'NONE';
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS proof_path text;
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS link_type text;
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS link_id text;
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS link_label text;
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS allow_pass boolean NOT NULL DEFAULT true;
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS auto_key text;
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS ref_type text;
ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS ref_id text;

ALTER TABLE public.lwb_tasks DROP CONSTRAINT IF EXISTS lwb_tasks_repeat_chk;
ALTER TABLE public.lwb_tasks ADD CONSTRAINT lwb_tasks_repeat_chk CHECK (repeat_every IN ('ONCE','DAILY','WEEKLY'));
ALTER TABLE public.lwb_tasks DROP CONSTRAINT IF EXISTS lwb_tasks_proof_chk;
ALTER TABLE public.lwb_tasks ADD CONSTRAINT lwb_tasks_proof_chk CHECK (proof IN ('NONE','NOTE','PHOTO'));
ALTER TABLE public.lwb_tasks DROP CONSTRAINT IF EXISTS lwb_tasks_checklist_chk;
ALTER TABLE public.lwb_tasks ADD CONSTRAINT lwb_tasks_checklist_chk CHECK (jsonb_typeof(checklist) = 'array' AND jsonb_array_length(checklist) <= 30);
CREATE INDEX IF NOT EXISTS lwb_tasks_parent_idx ON public.lwb_tasks(parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS lwb_tasks_status_idx ON public.lwb_tasks(status, assigned_to);

-- Private photo bucket for task proof: upload into your own folder; everyone who sees tasks can view.
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('lwb-task-photos', 'lwb-task-photos', false, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS lwb_task_photo_upload ON storage.objects;
CREATE POLICY lwb_task_photo_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'lwb-task-photos' AND (storage.foldername(name))[1] = auth.uid()::text AND public.lwb_task_my_role() <> '');
DROP POLICY IF EXISTS lwb_task_photo_read ON storage.objects;
CREATE POLICY lwb_task_photo_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'lwb-task-photos' AND public.lwb_task_my_role() <> '');

-- Steps typed on the form -> [{t, d:false}] (blank lines dropped, max 30, 150 letters each).
CREATE OR REPLACE FUNCTION public.lwb_task_steps(p jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('t', s, 'd', false) ORDER BY n), '[]'::jsonb)
  FROM (
    SELECT left(btrim(CASE WHEN jsonb_typeof(e) = 'object' THEN e->>'t' ELSE e #>> '{}' END), 150) AS s, n
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p) = 'array' THEN p ELSE '[]'::jsonb END) WITH ORDINALITY AS a(e, n)
  ) x
  WHERE coalesce(s,'') <> '' AND n <= 30;
$fn$;

-- ---------------------------------------------------------------------------
-- Give a task. p: {title, details, due_date, priority, assignees [uuid],
--   checklist [text], repeat ONCE|DAILY|WEEKLY, proof NONE|NOTE|PHOTO, allow_pass bool,
--   link {type, id, label}}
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
    IF v_role <> 'admin' AND u.id <> auth.uid()
       AND (public.lwb_task_rank(u.role) = 99 OR public.lwb_task_rank(u.role) < public.lwb_task_rank(v_role)) THEN
      RAISE EXCEPTION 'You can give a task only to staff at your level or below: % (%)', u.name, public.lwb_task_role_label(u.role);
    END IF;
    INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
      assigned_by, assigned_by_name, assigned_by_role, checklist, repeat_every, proof, allow_pass, link_type, link_id, link_label)
    VALUES (v_batch, left(v_title,150), left(v_details,2000), v_due, v_pri, u.id, u.name, u.role,
      auth.uid(), v_name, v_role, v_steps, v_rep, v_proof, v_pass, v_ltype, v_lid, v_llabel)
    RETURNING id INTO v_id;
    v_ids := v_ids || v_id;
    PERFORM public.lwb_task_notify(u.id,
      CASE WHEN v_pri = 'URGENT' THEN 'URGENT · ' ELSE '' END || 'New task: ' || left(v_title,100),
      'TSK-' || v_id || ' · ' || v_title || ' · Due ' || to_char(v_due,'DD Mon YYYY')
        || ' · by ' || v_name || ' (' || public.lwb_task_role_label(v_role) || ').',
      'TASK_NEW');
  END LOOP;
  RETURN v_ids;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Change a task and / or write a note (same as before) + proof rule:
-- the person marking his own task done must write a note (proof NOTE) or add a photo first (proof PHOTO).
-- The giver / Admin can still close it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_update(p_id bigint, p_status text DEFAULT NULL, p_note text DEFAULT NULL, p_due date DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_note text := left(nullif(btrim(coalesce(p_note,'')),''), 2000);
  v_status text := upper(nullif(btrim(coalesce(p_status,'')),''));
  v_name text;
  v_mine boolean;
  v_giver boolean;
  v_body text;
  v_tag text;
  v_due_changed boolean;
  t public.lwb_tasks%ROWTYPE;
BEGIN
  IF v_role = '' THEN RAISE EXCEPTION 'Login is not active'; END IF;
  SELECT * INTO t FROM public.lwb_tasks WHERE id = p_id FOR UPDATE;
  IF t.id IS NULL OR NOT public.lwb_task_visible(t.assigned_to, t.assigned_by, t.assigned_to_role) THEN
    RAISE EXCEPTION 'Task not found';
  END IF;
  v_mine := t.assigned_to = auth.uid();
  v_giver := t.assigned_by = auth.uid() OR v_role = 'admin';
  v_due_changed := p_due IS NOT NULL AND p_due IS DISTINCT FROM t.due_date;

  IF v_status IS NOT NULL THEN
    IF v_status NOT IN ('OPEN','IN_PROGRESS','DONE','CANCELLED') THEN RAISE EXCEPTION 'Invalid status'; END IF;
    IF v_status = t.status THEN RAISE EXCEPTION 'Task is already %', lower(replace(v_status,'_',' ')); END IF;
    IF v_status IN ('IN_PROGRESS','DONE') THEN
      IF NOT (v_mine OR v_giver) THEN RAISE EXCEPTION 'Only the person or the giver can change this task'; END IF;
      IF t.status NOT IN ('OPEN','IN_PROGRESS') THEN RAISE EXCEPTION 'Open the task again first'; END IF;
    ELSIF v_status = 'OPEN' THEN
      IF NOT v_giver THEN RAISE EXCEPTION 'Only the giver can open the task again'; END IF;
      IF t.status NOT IN ('DONE','CANCELLED') THEN RAISE EXCEPTION 'Task is already open'; END IF;
    ELSIF v_status = 'CANCELLED' THEN
      IF NOT v_giver THEN RAISE EXCEPTION 'Only the giver can cancel the task'; END IF;
      IF t.status NOT IN ('OPEN','IN_PROGRESS') THEN RAISE EXCEPTION 'Task is already closed'; END IF;
    END IF;
    IF v_status = 'DONE' AND NOT v_giver THEN
      IF t.proof = 'NOTE' AND v_note IS NULL THEN RAISE EXCEPTION 'Please write what you did (note needed to close this task)'; END IF;
      IF t.proof = 'PHOTO' AND t.proof_path IS NULL THEN RAISE EXCEPTION 'Please add the photo first (photo needed to close this task)'; END IF;
    END IF;
  END IF;
  IF v_due_changed THEN
    IF NOT v_giver THEN RAISE EXCEPTION 'Only the giver can change the due date'; END IF;
    IF p_due < public.lwb_task_today() THEN RAISE EXCEPTION 'Due date cannot be before today'; END IF;
  END IF;
  IF v_status IS NULL AND NOT v_due_changed AND v_note IS NULL THEN RAISE EXCEPTION 'Please write a note'; END IF;

  SELECT coalesce(nullif(btrim(x.full_name),''), 'Staff') INTO v_name FROM public.user_profiles x WHERE x.id = auth.uid();
  v_body := concat_ws(' · ',
    CASE v_status WHEN 'IN_PROGRESS' THEN 'Started' WHEN 'DONE' THEN 'Marked done' WHEN 'OPEN' THEN 'Opened again'
      WHEN 'CANCELLED' THEN 'Cancelled' END,
    CASE WHEN v_due_changed THEN 'Due date changed to ' || to_char(p_due,'DD Mon YYYY') END,
    v_note);
  INSERT INTO public.lwb_task_updates(task_id, body, by_user, by_name, status_after)
  VALUES (t.id, v_body, auth.uid(), v_name, v_status);

  UPDATE public.lwb_tasks SET
    status = coalesce(v_status, status),
    due_date = CASE WHEN v_due_changed THEN p_due ELSE due_date END,
    reminded_on = CASE WHEN v_due_changed OR v_status = 'OPEN' THEN NULL ELSE reminded_on END,
    overdue_told = CASE WHEN v_due_changed OR v_status = 'OPEN' THEN false ELSE overdue_told END,
    last_activity_at = now(), update_count = update_count + 1,
    done_at = CASE WHEN v_status = 'DONE' THEN now() WHEN v_status IN ('OPEN','IN_PROGRESS') THEN NULL ELSE done_at END,
    closed_by = CASE WHEN v_status IN ('DONE','CANCELLED') THEN auth.uid() WHEN v_status IS NOT NULL THEN NULL ELSE closed_by END,
    closed_by_name = CASE WHEN v_status IN ('DONE','CANCELLED') THEN v_name WHEN v_status IS NOT NULL THEN NULL ELSE closed_by_name END
  WHERE id = t.id;

  IF v_status IN ('DONE','CANCELLED') THEN
    UPDATE public.erp_notifications SET is_read = true
    WHERE is_read = false AND notification_type LIKE 'TASK\_%' AND message LIKE 'TSK-' || t.id || ' %';
  END IF;

  v_tag := 'TSK-' || t.id || ' · ' || t.title;
  IF NOT (t.assigned_by = auth.uid()) AND (v_status = 'DONE' OR v_note IS NOT NULL) THEN
    PERFORM public.lwb_task_notify(t.assigned_by,
      CASE WHEN v_status = 'DONE' THEN 'Task done: ' ELSE 'Note on task: ' END || left(t.title,100),
      v_tag || ' · ' || v_name || coalesce(': ' || v_note, ' marked it done') || '.',
      CASE WHEN v_status = 'DONE' THEN 'TASK_DONE' ELSE 'TASK_NOTE' END);
  END IF;
  IF NOT v_mine AND (v_status IN ('OPEN','CANCELLED','DONE') OR v_due_changed OR v_note IS NOT NULL) THEN
    PERFORM public.lwb_task_notify(t.assigned_to,
      CASE WHEN v_status = 'OPEN' THEN 'Task opened again: ' WHEN v_status = 'CANCELLED' THEN 'Task cancelled: '
        WHEN v_status = 'DONE' THEN 'Task closed as done: ' WHEN v_due_changed THEN 'Due date changed: ' ELSE 'Note on your task: ' END
        || left(t.title,100),
      v_tag || CASE WHEN v_due_changed THEN ' · Due ' || to_char(p_due,'DD Mon YYYY') ELSE '' END
        || ' · ' || v_name || coalesce(': ' || v_note, '') || '.',
      CASE WHEN v_status = 'OPEN' THEN 'TASK_REOPENED' WHEN v_status = 'CANCELLED' THEN 'TASK_CANCELLED'
        WHEN v_status = 'DONE' THEN 'TASK_DONE' WHEN v_due_changed THEN 'TASK_DUE_CHANGED' ELSE 'TASK_NOTE' END);
  END IF;
  RETURN (SELECT status FROM public.lwb_tasks WHERE id = t.id);
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Tick / untick one step (index from 0). The person, the giver or Admin. Returns the checklist.
-- First tick on an open task = Started.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_check(p_id bigint, p_idx integer, p_done boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_name text;
  t public.lwb_tasks%ROWTYPE;
  v_list jsonb;
BEGIN
  IF v_role = '' THEN RAISE EXCEPTION 'Login is not active'; END IF;
  SELECT * INTO t FROM public.lwb_tasks WHERE id = p_id FOR UPDATE;
  IF t.id IS NULL OR NOT public.lwb_task_visible(t.assigned_to, t.assigned_by, t.assigned_to_role) THEN RAISE EXCEPTION 'Task not found'; END IF;
  IF NOT (t.assigned_to = auth.uid() OR t.assigned_by = auth.uid() OR v_role = 'admin') THEN
    RAISE EXCEPTION 'Only the person or the giver can tick a step';
  END IF;
  IF t.status NOT IN ('OPEN','IN_PROGRESS') THEN RAISE EXCEPTION 'Task is closed'; END IF;
  IF p_idx IS NULL OR p_idx < 0 OR p_idx >= jsonb_array_length(t.checklist) THEN RAISE EXCEPTION 'Step not found'; END IF;
  SELECT coalesce(nullif(btrim(x.full_name),''), 'Staff') INTO v_name FROM public.user_profiles x WHERE x.id = auth.uid();
  v_list := jsonb_set(t.checklist, ARRAY[p_idx::text],
    CASE WHEN coalesce(p_done,false)
      THEN (t.checklist->p_idx) || jsonb_build_object('d', true, 'by', v_name, 'at', now())
      ELSE ((t.checklist->p_idx) - 'by' - 'at') || jsonb_build_object('d', false) END);
  UPDATE public.lwb_tasks SET checklist = v_list, last_activity_at = now(),
    status = CASE WHEN status = 'OPEN' AND coalesce(p_done,false) THEN 'IN_PROGRESS' ELSE status END
  WHERE id = t.id;
  RETURN v_list;
END;
$fn$;

-- Photo proof: the person (or giver / Admin) saves the photo path (uploaded to lwb-task-photos/<uid>/...).
CREATE OR REPLACE FUNCTION public.lwb_task_proof(p_id bigint, p_path text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_name text;
  t public.lwb_tasks%ROWTYPE;
  v_path text := nullif(btrim(coalesce(p_path,'')),'');
BEGIN
  IF v_role = '' THEN RAISE EXCEPTION 'Login is not active'; END IF;
  SELECT * INTO t FROM public.lwb_tasks WHERE id = p_id FOR UPDATE;
  IF t.id IS NULL OR NOT public.lwb_task_visible(t.assigned_to, t.assigned_by, t.assigned_to_role) THEN RAISE EXCEPTION 'Task not found'; END IF;
  IF NOT (t.assigned_to = auth.uid() OR t.assigned_by = auth.uid() OR v_role = 'admin') THEN RAISE EXCEPTION 'Only the person or the giver can add the photo'; END IF;
  IF v_path IS NULL OR v_path NOT LIKE auth.uid()::text || '/%' OR length(v_path) > 300 THEN RAISE EXCEPTION 'Photo not found'; END IF;
  SELECT coalesce(nullif(btrim(x.full_name),''), 'Staff') INTO v_name FROM public.user_profiles x WHERE x.id = auth.uid();
  UPDATE public.lwb_tasks SET proof_path = v_path, last_activity_at = now(), update_count = update_count + 1,
    status = CASE WHEN status = 'OPEN' THEN 'IN_PROGRESS' ELSE status END
  WHERE id = t.id;
  INSERT INTO public.lwb_task_updates(task_id, body, by_user, by_name, status_after) VALUES (t.id, '📷 Photo added', auth.uid(), v_name, NULL);
  RETURN v_path;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Pass a task down: the person who has it gives it to people at his level or below
-- (Sales Head -> salesman / driver). Each gets his own copy (parent_id = this task).
-- This task becomes Started and closes by itself when all copies are done.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_pass(p_id bigint, p_to jsonb, p_note text DEFAULT NULL)
RETURNS bigint[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_note text := left(nullif(btrim(coalesce(p_note,'')),''), 500);
  v_name text;
  v_ids bigint[] := '{}';
  v_names text[] := '{}';
  v_to uuid;
  u record;
  v_id bigint;
  t public.lwb_tasks%ROWTYPE;
BEGIN
  IF v_role = '' THEN RAISE EXCEPTION 'Login is not active'; END IF;
  SELECT * INTO t FROM public.lwb_tasks WHERE id = p_id FOR UPDATE;
  IF t.id IS NULL OR NOT public.lwb_task_visible(t.assigned_to, t.assigned_by, t.assigned_to_role) THEN RAISE EXCEPTION 'Task not found'; END IF;
  IF NOT (t.assigned_to = auth.uid() OR v_role = 'admin') THEN RAISE EXCEPTION 'Only the person who has this task can pass it down'; END IF;
  IF t.status NOT IN ('OPEN','IN_PROGRESS') THEN RAISE EXCEPTION 'Task is closed'; END IF;
  IF NOT t.allow_pass THEN RAISE EXCEPTION 'The giver did not allow passing this task down'; END IF;
  IF jsonb_typeof(p_to) IS DISTINCT FROM 'array' OR jsonb_array_length(p_to) = 0 THEN RAISE EXCEPTION 'Please select who gets the task'; END IF;
  IF jsonb_array_length(p_to) > 50 THEN RAISE EXCEPTION 'Maximum 50 people'; END IF;
  SELECT coalesce(nullif(btrim(x.full_name),''), 'Staff') INTO v_name FROM public.user_profiles x WHERE x.id = auth.uid();

  FOR v_to IN SELECT DISTINCT (e)::uuid FROM jsonb_array_elements_text(p_to) e LOOP
    SELECT x.id, coalesce(nullif(btrim(x.full_name),''), 'Staff') AS name, lower(btrim(x.role)) AS role
      INTO u FROM public.user_profiles x WHERE x.id = v_to AND x.active = true;
    IF u.id IS NULL THEN RAISE EXCEPTION 'Selected login is not active'; END IF;
    IF u.id = t.assigned_to THEN RAISE EXCEPTION '% already has this task', u.name; END IF;
    IF v_role <> 'admin' AND (public.lwb_task_rank(u.role) = 99 OR public.lwb_task_rank(u.role) < public.lwb_task_rank(v_role)) THEN
      RAISE EXCEPTION 'You can pass a task only to staff at your level or below: % (%)', u.name, public.lwb_task_role_label(u.role);
    END IF;
    IF EXISTS (SELECT 1 FROM public.lwb_tasks c WHERE c.parent_id = t.id AND c.assigned_to = u.id AND c.status IN ('OPEN','IN_PROGRESS')) THEN
      RAISE EXCEPTION '% already has this task', u.name;
    END IF;
    INSERT INTO public.lwb_tasks(batch_id, parent_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
      assigned_by, assigned_by_name, assigned_by_role, checklist, repeat_every, proof, allow_pass, link_type, link_id, link_label)
    VALUES (t.batch_id, t.id, t.title,
      left(concat_ws(E'\n', t.details, CASE WHEN v_note IS NOT NULL THEN v_name || ': ' || v_note END), 2000),
      greatest(t.due_date, public.lwb_task_today()), t.priority, u.id, u.name, u.role,
      auth.uid(), v_name, v_role,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('t', e->>'t', 'd', false) ORDER BY n), '[]'::jsonb)
         FROM jsonb_array_elements(t.checklist) WITH ORDINALITY a(e, n)),
      'ONCE', t.proof, true, t.link_type, t.link_id, t.link_label)
    RETURNING id INTO v_id;
    v_ids := v_ids || v_id;
    v_names := v_names || u.name;
    PERFORM public.lwb_task_notify(u.id,
      CASE WHEN t.priority = 'URGENT' THEN 'URGENT · ' ELSE '' END || 'New task: ' || left(t.title,100),
      'TSK-' || v_id || ' · ' || t.title || ' · Due ' || to_char(greatest(t.due_date, public.lwb_task_today()),'DD Mon YYYY')
        || ' · by ' || v_name || ' (' || public.lwb_task_role_label(v_role) || ').',
      'TASK_NEW');
  END LOOP;

  INSERT INTO public.lwb_task_updates(task_id, body, by_user, by_name, status_after)
  VALUES (t.id, left('⤵ Passed down to ' || array_to_string(v_names, ', ') || coalesce(' · ' || v_note, ''), 2000), auth.uid(), v_name,
    CASE WHEN t.status = 'OPEN' THEN 'IN_PROGRESS' END);
  UPDATE public.lwb_tasks SET status = 'IN_PROGRESS', last_activity_at = now(), update_count = update_count + 1 WHERE id = t.id;
  RETURN v_ids;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Trigger: chain + repeat.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_center_after()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_today date := public.lwb_task_today();
  v_by uuid := coalesce(auth.uid(), NEW.assigned_to);
  p public.lwb_tasks%ROWTYPE;
  v_id bigint;
  v_due date;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;

  -- 1. A passed-down copy closed: when none of the copies is pending and one is done, the main task is done.
  IF NEW.parent_id IS NOT NULL AND NEW.status IN ('DONE','CANCELLED') THEN
    SELECT * INTO p FROM public.lwb_tasks WHERE id = NEW.parent_id;
    IF p.id IS NOT NULL AND p.status IN ('OPEN','IN_PROGRESS')
       AND NOT EXISTS (SELECT 1 FROM public.lwb_tasks c WHERE c.parent_id = p.id AND c.status IN ('OPEN','IN_PROGRESS'))
       AND EXISTS (SELECT 1 FROM public.lwb_tasks c WHERE c.parent_id = p.id AND c.status = 'DONE')
       AND (p.proof = 'NONE' OR p.proof = 'NOTE' OR p.proof_path IS NOT NULL OR NEW.proof_path IS NOT NULL) THEN
      UPDATE public.lwb_tasks SET status = 'DONE', done_at = now(), closed_by = NULL, closed_by_name = 'Team',
        proof_path = coalesce(proof_path, NEW.proof_path), last_activity_at = now(), update_count = update_count + 1
      WHERE id = p.id;
      INSERT INTO public.lwb_task_updates(task_id, body, by_user, by_name, status_after)
      VALUES (p.id, '✅ Done by the team (all passed-down tasks done)', v_by, 'System', 'DONE');
      PERFORM public.lwb_task_notify(p.assigned_by, 'Task done: ' || left(p.title,100),
        'TSK-' || p.id || ' · ' || p.title || ' · done by the team of ' || coalesce(p.assigned_to_name,'Staff') || '.', 'TASK_DONE');
    END IF;
  END IF;

  -- 2. Main task closed: its pending copies close too (same way).
  IF NEW.status IN ('DONE','CANCELLED') THEN
    FOR v_id IN SELECT c.id FROM public.lwb_tasks c WHERE c.parent_id = NEW.id AND c.status IN ('OPEN','IN_PROGRESS') LOOP
      UPDATE public.lwb_tasks SET status = NEW.status, done_at = CASE WHEN NEW.status = 'DONE' THEN now() END,
        closed_by = NULL, closed_by_name = 'Main task', last_activity_at = now(), update_count = update_count + 1
      WHERE id = v_id;
      INSERT INTO public.lwb_task_updates(task_id, body, by_user, by_name, status_after)
      VALUES (v_id, CASE WHEN NEW.status = 'DONE' THEN '✅ Closed: the main task TSK-' || NEW.id || ' is done' ELSE '✖ Cancelled with the main task TSK-' || NEW.id END,
        v_by, 'System', NEW.status);
      UPDATE public.erp_notifications SET is_read = true
      WHERE is_read = false AND notification_type LIKE 'TASK\_%' AND message LIKE 'TSK-' || v_id || ' %';
    END LOOP;
  END IF;

  -- 3. Repeat task done: give the next one (same person, steps reset).
  IF NEW.status = 'DONE' AND NEW.repeat_every IN ('DAILY','WEEKLY') AND NEW.parent_id IS NULL THEN
    v_due := greatest(NEW.due_date, v_today) + CASE WHEN NEW.repeat_every = 'DAILY' THEN 1 ELSE 7 END;
    IF NOT EXISTS (SELECT 1 FROM public.lwb_tasks x WHERE x.batch_id IS NOT DISTINCT FROM NEW.batch_id AND x.assigned_to = NEW.assigned_to
                   AND x.status IN ('OPEN','IN_PROGRESS') AND x.id <> NEW.id) THEN
      INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
        assigned_by, assigned_by_name, assigned_by_role, checklist, repeat_every, proof, allow_pass, link_type, link_id, link_label)
      VALUES (NEW.batch_id, NEW.title, NEW.details, v_due, NEW.priority, NEW.assigned_to, NEW.assigned_to_name, NEW.assigned_to_role,
        NEW.assigned_by, NEW.assigned_by_name, NEW.assigned_by_role,
        (SELECT coalesce(jsonb_agg(jsonb_build_object('t', e->>'t', 'd', false) ORDER BY n), '[]'::jsonb)
           FROM jsonb_array_elements(NEW.checklist) WITH ORDINALITY a(e, n)),
        NEW.repeat_every, NEW.proof, NEW.allow_pass, NEW.link_type, NEW.link_id, NEW.link_label)
      RETURNING id INTO v_id;
      INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
      VALUES (NEW.assigned_to, left('Next ' || lower(NEW.repeat_every) || ' task: ' || NEW.title, 150),
        left('TSK-' || v_id || ' · ' || NEW.title || ' · Due ' || to_char(v_due,'DD Mon YYYY') || ' · repeats ' || lower(NEW.repeat_every) || '.', 600), 'TASK_NEW');
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_task_center_after() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_task_center_after ON public.lwb_tasks;
CREATE TRIGGER trg_lwb_task_center_after AFTER UPDATE OF status ON public.lwb_tasks
  FOR EACH ROW EXECUTE FUNCTION public.lwb_task_center_after();

-- ---------------------------------------------------------------------------
-- Task Center: one row per person this login may see, with counts and who is above him (tree).
--   Admin / Sales Head: everyone. Godown Manager: himself + people he gave tasks to. Others: himself.
--   up_id: salesman -> his Sales Head (lwb_salesmen.head_id); others -> the senior who gave him the
--   most tasks in 60 days; else the Admin. done_pct = done in p_days / (done in p_days + pending now).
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
      AND (v_role IN ('admin','manager') OR x.id = auth.uid()
        OR (v_role = 'warehouse' AND EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.assigned_by = auth.uid() AND t.assigned_to = x.id
              AND t.created_at > now() - interval '60 days')))
  ), head AS (
    SELECT s.user_id AS id, s.head_id AS up
    FROM public.lwb_salesmen s JOIN public.user_profiles h ON h.id = s.head_id AND h.active
    WHERE v_heads AND s.head_id IS NOT NULL
  ), giver AS (
    SELECT DISTINCT ON (t.assigned_to) t.assigned_to AS id, t.assigned_by AS up
    FROM public.lwb_tasks t JOIN public.user_profiles g ON g.id = t.assigned_by AND g.active
    WHERE t.created_at > now() - interval '60 days' AND t.assigned_by <> t.assigned_to
      AND lower(btrim(g.role)) <> 'admin'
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
    'today', v_today, 'days', v_days, 'me', auth.uid(), 'role', v_role,
    'people', coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'role', p.role, 'role_label', public.lwb_task_role_label(p.role),
      'up_id', CASE WHEN p.role = 'admin' THEN NULL
                    ELSE coalesce((SELECT h.up FROM head h WHERE h.id = p.id AND h.up <> p.id),
                                  (SELECT g.up FROM giver g WHERE g.id = p.id AND g.up <> p.id), v_admin) END,
      'pending', coalesce(c.pending,0), 'overdue', coalesce(c.overdue,0), 'due_today', coalesce(c.due_today,0),
      'auto_open', coalesce(c.auto_open,0), 'urgent', coalesce(c.urgent,0),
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

REVOKE ALL ON FUNCTION public.lwb_task_add(jsonb), public.lwb_task_update(bigint,text,text,date),
  public.lwb_task_check(bigint,integer,boolean), public.lwb_task_proof(bigint,text),
  public.lwb_task_pass(bigint,jsonb,text), public.lwb_task_center(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_task_add(jsonb), public.lwb_task_update(bigint,text,text,date),
  public.lwb_task_check(bigint,integer,boolean), public.lwb_task_proof(bigint,text),
  public.lwb_task_pass(bigint,jsonb,text), public.lwb_task_center(integer) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Check: all true.
SELECT 'checklist column' AS item, EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lwb_tasks' AND column_name = 'checklist') AS ok
UNION ALL SELECT 'pass down function', to_regprocedure('public.lwb_task_pass(bigint,jsonb,text)') IS NOT NULL
UNION ALL SELECT 'task center function', to_regprocedure('public.lwb_task_center(integer)') IS NOT NULL
UNION ALL SELECT 'chain trigger', EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_lwb_task_center_after')
UNION ALL SELECT 'photo bucket', EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'lwb-task-photos');

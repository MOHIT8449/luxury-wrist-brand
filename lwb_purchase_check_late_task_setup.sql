-- LUXURY WRIST BRAND ERP — PURCHASE VEHICLE NOT CHECKED IN 72 HOURS -> TASK TO THE SALES HEAD (18 Dec 2026, Mohit)
--
-- Mohit: a purchase vehicle leaves the godown within 24-72 hours. If the Godown Manager has not pressed
-- All OK / Report damage by then, the Godown Manager's popup stops asking (purchase-damage.js) and the check
-- becomes a task of the Sales Head instead.
--
-- One open task per Sales Head (auto_key PCHECK_LATE): "🚛 Purchase vehicle not checked: N", every vehicle a step
-- (oldest first). A vehicle is ticked by itself when its check is saved (All OK or damage, by anyone); the task
-- is done when nothing is left. Who gets it: the Sales Head who made the purchase entry (created_by); else Admin.
-- Counted: bills sent to a Godown Manager (PURCHASE_ARRIVED bell) more than 72 hours ago, in the last 30 days,
-- with no check saved.
-- Runs inside the 10-minute task job (lwb_task_auto_sync, redefined below to call it too).
-- NOTE: lwb_task_auto_links_setup.sql also defines lwb_task_auto_sync(); if it is run again, run this file after it.
-- Nothing is checked, approved or changed here: tasks only. Safe to run again.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_task_pcheck_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_admin uuid;
  v_today date := public.lwb_task_today();
  v_out jsonb := '{}'::jsonb;
  g record; t record; v_steps jsonb; v_prev jsonb; v_res text;
BEGIN
  SELECT p.id INTO v_admin FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_admin IS NULL THEN RETURN jsonb_build_object('skipped', true); END IF;

  CREATE TEMP TABLE IF NOT EXISTS lwb_pck_late (id uuid, owner uuid, txt text, arr timestamptz);
  DELETE FROM pg_temp.lwb_pck_late;
  INSERT INTO pg_temp.lwb_pck_late(id, owner, txt, arr)
  SELECT b.id,
         CASE WHEN m.id IS NOT NULL THEN m.id ELSE v_admin END,
         left(coalesce(nullif(btrim(b.vehicle_no),''), 'Inv ' || coalesce(b.invoice_no,'?'))
              || coalesce(' · Inv ' || nullif(btrim(b.invoice_no),''), '')
              || coalesce(' · recd ' || to_char(b.received_date, 'DD/MM'), '')
              || coalesce(' · GM ' || nullif(btrim(gm.full_name),''), '')
              || ' · ' || greatest(1, (v_today - (a.arr AT TIME ZONE 'Asia/Kolkata')::date)) || ' d', 150),
         a.arr
  FROM (SELECT n.ref_id, min(n.created_at) AS arr FROM public.erp_notifications n
        WHERE n.notification_type = 'PURCHASE_ARRIVED' AND n.ref_type = 'PURCHASE_BILL' AND n.created_at > now() - interval '30 days'
        GROUP BY n.ref_id) a
  JOIN public.lwb_goods_inward b ON b.id::text = a.ref_id
  LEFT JOIN public.user_profiles m ON m.id = b.created_by AND m.active AND lower(btrim(m.role)) = 'manager'
  LEFT JOIN public.user_profiles gm ON gm.id = b.godown_user_id
  WHERE a.arr < now() - interval '72 hours'
    AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id = b.id);

  FOR g IN SELECT owner, count(*) AS n FROM pg_temp.lwb_pck_late GROUP BY owner LOOP
    SELECT * INTO t FROM public.lwb_tasks WHERE auto_key = 'PCHECK_LATE' AND assigned_to = g.owner AND status IN ('OPEN','IN_PROGRESS')
    ORDER BY id DESC LIMIT 1;
    v_prev := coalesce(t.checklist, '[]'::jsonb);
    -- vehicles still waiting (oldest first) + vehicles of this task that are now checked (ticked)
    SELECT coalesce(jsonb_agg(s ORDER BY o1, o2), '[]'::jsonb) INTO v_steps FROM (
      SELECT jsonb_build_object('t', l.txt, 'd', false) AS s, 0 AS o1, l.arr AS o2
      FROM pg_temp.lwb_pck_late l WHERE l.owner = g.owner
      UNION ALL
      SELECT jsonb_build_object('t', left(split_part(e->>'t',' · ',1) || ' · ' || split_part(e->>'t',' · ',2) || ' · checked ✓', 150), 'd', true, 'by', 'System'), 1, NULL::timestamptz
      FROM jsonb_array_elements(v_prev) e
      WHERE coalesce((e->>'d')::boolean, false) = false
        AND NOT EXISTS (SELECT 1 FROM pg_temp.lwb_pck_late l WHERE l.owner = g.owner AND split_part(l.txt,' · ',1) || split_part(l.txt,' · ',2) = split_part(e->>'t',' · ',1) || split_part(e->>'t',' · ',2))
      UNION ALL
      SELECT e, 2, NULL::timestamptz FROM jsonb_array_elements(v_prev) e WHERE coalesce((e->>'d')::boolean, false)) z;
    v_steps := (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM (SELECT e FROM jsonb_array_elements(v_steps) e LIMIT 40) x);
    v_res := public.lwb_task_auto_put('PCHECK_LATE', g.owner,
      '🚛 Purchase vehicle not checked: ' || g.n,
      'The Godown Manager did not press All OK / Report damage within 72 hours of these purchase vehicles. '
        || 'Ask him, or open Purchase › the bill › Check and save All OK or the damage. A vehicle is ticked by itself when its check is saved.',
      v_today, 'purchase-register.html', jsonb_build_object('vehicles', g.n), v_steps, true);
    v_out := jsonb_set(v_out, ARRAY[v_res], to_jsonb(coalesce((v_out->>v_res)::int,0) + 1));
  END LOOP;
  -- Nothing left for a Sales Head: his task is done by itself.
  FOR t IN SELECT x.assigned_to FROM public.lwb_tasks x WHERE x.auto_key = 'PCHECK_LATE' AND x.status IN ('OPEN','IN_PROGRESS')
    AND NOT EXISTS (SELECT 1 FROM pg_temp.lwb_pck_late l WHERE l.owner = x.assigned_to)
  LOOP
    PERFORM public.lwb_task_auto_put('PCHECK_LATE', t.assigned_to, NULL, NULL, NULL, NULL, NULL, NULL, false);
  END LOOP;
  RETURN v_out || jsonb_build_object('vehicles', (SELECT count(*) FROM pg_temp.lwb_pck_late));
END;
$fn$;

-- The 10-minute task job: approvals + outstanding (lwb_task_auto_links_setup.sql) + late purchase checks.
CREATE OR REPLACE FUNCTION public.lwb_task_auto_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE a jsonb; b jsonb; c jsonb;
BEGIN
  BEGIN a := public.lwb_task_appr_sync(); EXCEPTION WHEN others THEN a := jsonb_build_object('error', SQLERRM); END;
  BEGIN b := public.lwb_task_os_sync(); EXCEPTION WHEN others THEN b := jsonb_build_object('error', SQLERRM); END;
  BEGIN c := public.lwb_task_pcheck_sync(); EXCEPTION WHEN others THEN c := jsonb_build_object('error', SQLERRM); END;
  INSERT INTO public.lwb_task_auto_run(id, last_at, last_result) VALUES (1, now(), jsonb_build_object('approvals', a, 'outstanding', b, 'purchase_check', c))
  ON CONFLICT (id) DO UPDATE SET last_at = now(), last_result = EXCLUDED.last_result;
  RETURN jsonb_build_object('approvals', a, 'outstanding', b, 'purchase_check', c);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_task_pcheck_sync(), public.lwb_task_auto_sync() FROM PUBLIC, anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

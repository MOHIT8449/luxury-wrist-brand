-- Diagnostic only, never merge to main.
-- Read-only check (1 Dec 2026): why did tonight's cash handover WhatsApp not arrive? Ends with an error on
-- purpose so the summary shows in the run log and nothing is saved. No names or mobile numbers are printed.
DO $d$
DECLARE s text := ''; r record;
BEGIN
  s := s || 'trigger=' || EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_lwb_handover_wa')
         || ' on=' || coalesce((SELECT handover_on::text FROM public.lwb_daily_wa_config WHERE id = 1), '?')
         || ' daily_on=' || coalesce((SELECT enabled::text FROM public.lwb_daily_wa_config WHERE id = 1), '?')
         || ' tpl=' || coalesce((SELECT template || '/' || lang FROM public.lwb_daily_wa_config WHERE id = 1), '?')
         || ' url_ok=' || coalesce((SELECT (project_url LIKE '%qstgwhbgbznxemajtave%')::text FROM public.lwb_daily_wa_config WHERE id = 1), '?')
         || ' pgnet=' || (to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NOT NULL) || ' ;; ';
  FOR r IN SELECT x.batch_id, to_char(min(x.given_at) AT TIME ZONE 'Asia/Kolkata', 'DD HH24:MI') AS at,
                  string_agg(lower(btrim(p.role)) || ':' || x.status || ':' || (public.lwb_daily_wa_mobile(to_jsonb(p)->>'mobile') IS NOT NULL)
                             || ':' || coalesce(to_char(x.received_at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI'), '-'), ' | ' ORDER BY x.id) AS parts,
                  (SELECT public.lwb_daily_wa_mobile(to_jsonb(g)->>'mobile') IS NOT NULL FROM public.user_profiles g WHERE g.id = min(x.given_by::text)::uuid) AS giver_mob
           FROM public.lwb_acc_shift_handovers x JOIN public.user_profiles p ON p.id = x.given_to
           WHERE x.given_at > now() - interval '30 hours' GROUP BY x.batch_id ORDER BY x.batch_id LOOP
    s := s || 'batch ' || r.batch_id || ' at ' || r.at || ' giver_mob=' || r.giver_mob || ' parts: ' || r.parts || ' ;; ';
  END LOOP;
  FOR r IN SELECT l.kind, l.report_key, l.status, l.test, left(coalesce(l.error, ''), 140) AS err, to_char(l.created_at AT TIME ZONE 'Asia/Kolkata', 'DD HH24:MI') AS at
           FROM public.lwb_daily_wa_log l WHERE l.created_at > now() - interval '3 days' ORDER BY l.id DESC LIMIT 25 LOOP
    s := s || 'log ' || r.at || ' ' || r.kind || ' ' || r.report_key || ' ' || r.status || CASE WHEN r.test THEN ' test' ELSE '' END || ' ' || r.err || ' ;; ';
  END LOOP;
  IF to_regclass('net._http_response') IS NOT NULL THEN
    FOR r IN EXECUTE $q$SELECT id, status_code, left(coalesce(content::text, error_msg, ''), 160) AS c, to_char(created AT TIME ZONE 'Asia/Kolkata', 'DD HH24:MI') AS at
                       FROM net._http_response WHERE created > now() - interval '30 hours' ORDER BY id DESC LIMIT 12$q$ LOOP
      s := s || 'net ' || r.at || ' ' || coalesce(r.status_code::text, 'null') || ' ' || r.c || ' ;; ';
    END LOOP;
  END IF;
  RAISE EXCEPTION 'DIAG %', s;
END $d$;

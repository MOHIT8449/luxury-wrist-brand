-- One-time read-only check (no change).
DO $do$
DECLARE m text;
BEGIN
  SELECT 'TASKS ' || coalesce(string_agg(t.auto_key || ':' || coalesce(t.assigned_to_name,'?') || ':' || t.status || ':' || t.priority || ':' || t.due_date || ':' || regexp_replace(t.title, '[\r\n]', ' ', 'g'), ' ; ' ORDER BY t.auto_key, t.assigned_to_name), '-')
    || ' | PENDING=' || (SELECT count(*) FROM public.lwb_party_mobile_base()) || ' DUPS=' || (SELECT count(*) FROM public.lwb_party_dup_base())
    || ' | JOBS=' || coalesce((SELECT string_agg(jobname || ' ' || schedule, ', ') FROM cron.job WHERE jobname LIKE 'lwb_party_mobile%'), '-')
  INTO m FROM public.lwb_tasks t WHERE t.auto_key IN ('PARTY_MOBILE','PARTY_DUP') AND t.status IN ('OPEN','IN_PROGRESS');
  RAISE EXCEPTION 'DIAG %', left(m, 3000);
END $do$;

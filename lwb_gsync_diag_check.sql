-- One-time read-only check (no change): which Gmail accounts are connected and what the cleaner did.
-- Emails are shown masked. Stops with the report as an error so the workflow log shows it.
DO $do$
DECLARE m text := '';
  mk text := 'regexp_replace(%s, ''^(.{4})[^@]*'', ''\1***'')';
  x record;
BEGIN
  SELECT 'MAIN=' || coalesce(regexp_replace(google_email, '^(.{4})[^@]*', '\1***'), '-') || ' connected=' || (refresh_token IS NOT NULL)
         || ' last_sync=' || coalesce(last_sync_at::text, '-') || ' last=' || coalesce(last_result::text, '-')
    INTO m FROM public.lwb_gsync_config WHERE id = 1;
  FOR x IN SELECT regexp_replace(email, '^(.{4})[^@]*', '\1***') e, connected_at FROM public.lwb_gsync_accounts ORDER BY connected_at LOOP
    m := m || E'\n EXTRA=' || x.e || ' at ' || x.connected_at;
  END LOOP;
  FOR x IN SELECT id, created_at, applied_at, coalesce(plan->>'kind', 'dedupe') k,
                  (SELECT string_agg(regexp_replace(a, '^(.{4})[^@]*', '\1***'), ',') FROM jsonb_array_elements_text(coalesce(plan->'accounts', '[]')) a) accs,
                  result FROM public.lwb_gdedupe_runs WHERE applied_at IS NOT NULL ORDER BY id LOOP
    m := m || E'\n RUN ' || x.id || ' ' || x.k || ' applied ' || x.applied_at || ' accs=' || coalesce(x.accs, '-') || ' result=' || coalesce(left(x.result::text, 200), '-');
  END LOOP;
  RAISE EXCEPTION 'DIAG %', m;
END $do$;

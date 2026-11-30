-- One-time read-only check (no change). Emails masked.
DO $do$
DECLARE m text;
BEGIN
  SELECT 'LAST=' || coalesce(c.last_sync_at::text,'-') || ' ' || coalesce(regexp_replace((c.last_result - 'team')::text, '[\r\n]', ' ', 'g'),'-')
    || ' TEAMRES=' || coalesce(regexp_replace(regexp_replace((c.last_result->'team')::text, '"email": "(.{4})[^@"]*', '"email": "\1***', 'g'), '[\r\n]', ' ', 'g'), '-')
    || ' | ' || coalesce((SELECT string_agg(regexp_replace(a.email, '^(.{4})[^@]*', '\1***') || ' mirror=' || a.mirror || ' map2=' ||
         (SELECT count(*) FROM public.lwb_gsync_map2 x WHERE x.email = a.email) || ' restored=' || coalesce(a.restore_done_at::text,'no')
         || ' res=' || coalesce(regexp_replace(regexp_replace(a.team_result::text, '"email": "(.{4})[^@"]*', '"email": "\1***', 'g'), '[\r\n]', ' ', 'g'),'-'), ' ; ')
       FROM public.lwb_gsync_accounts a WHERE a.mirror), 'NO TEAM')
    || ' DIRTY=' || coalesce(c.dirty_at::text,'-')
  INTO m FROM public.lwb_gsync_config c WHERE c.id = 1;
  RAISE EXCEPTION 'DIAG %', left(m, 3000);
END $do$;

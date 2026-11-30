-- Team Gmail (Mohit, 30 Nov 2026): the company Gmail that the team's phones use gets every Dial Book contact
-- (Parties, Team, Drivers, Company, Services) in the label "LWB ERP", like the main Gmail. Nothing else is
-- uploaded to it (no personal contacts). The numbers the duplicate cleaner took out of that Gmail on
-- 28 Nov 2026 are put back once (not ERP numbers, they come with the ERP contacts; not numbers it already has).
--   lwb_gsync_accounts.mirror   true = Team Gmail (synced; left out of the duplicate cleaner and "move")
--   lwb_gsync_map2              Dial Book contact -> Google contact, per Team Gmail
--   lwb_gsync_set_team()        Admin: make an added Gmail a Team Gmail or not
-- Safe to run again.

ALTER TABLE public.lwb_gsync_accounts ADD COLUMN IF NOT EXISTS mirror boolean NOT NULL DEFAULT false;
ALTER TABLE public.lwb_gsync_accounts ADD COLUMN IF NOT EXISTS group_rn text;
ALTER TABLE public.lwb_gsync_accounts ADD COLUMN IF NOT EXISTS restore_done_at timestamptz;
ALTER TABLE public.lwb_gsync_accounts ADD COLUMN IF NOT EXISTS team_result jsonb;

CREATE TABLE IF NOT EXISTS public.lwb_gsync_map2 (
  email text NOT NULL,
  key text NOT NULL,
  resource_name text NOT NULL,
  hash text NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (email, key)
);
ALTER TABLE public.lwb_gsync_map2 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gsync_map2 FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lwb_gsync_map2 TO service_role;

-- The team's company Gmail (address kept out of this public file: md5 only).
UPDATE public.lwb_gsync_accounts SET mirror = true WHERE md5(lower(email)) = 'de3593ecdaeb89ab78d28d0b77ca468a' AND NOT mirror;

CREATE OR REPLACE FUNCTION public.lwb_gsync_set_team(p_email text, p_on boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF NOT public.lwb_gsync_is_admin() THEN RAISE EXCEPTION 'Only Admin can change Gmail sync'; END IF;
  UPDATE public.lwb_gsync_accounts SET mirror = coalesce(p_on, false) WHERE email = p_email;
  IF NOT FOUND THEN RAISE EXCEPTION 'This Gmail is not added'; END IF;
  UPDATE public.lwb_gsync_config SET dirty_at = now() WHERE id = 1 AND refresh_token IS NOT NULL;
  RETURN jsonb_build_object('ok', true, 'team', coalesce(p_on, false));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gsync_set_team(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gsync_set_team(text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_gsync_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE c public.lwb_gsync_config;
BEGIN
  IF NOT public.lwb_gsync_is_admin() THEN RAISE EXCEPTION 'Only Admin can see Gmail sync'; END IF;
  SELECT * INTO c FROM public.lwb_gsync_config WHERE id = 1;
  RETURN jsonb_build_object('client_set', c.client_id IS NOT NULL AND c.client_secret IS NOT NULL,
    'client_id', c.client_id, 'connected', c.refresh_token IS NOT NULL, 'email', c.google_email,
    'connected_at', c.connected_at, 'last_sync_at', c.last_sync_at, 'last_result', c.last_result,
    'running', c.running_until > now(), 'synced', (SELECT count(*) FROM public.lwb_gsync_map),
    'extra', coalesce((SELECT jsonb_agg(a.email ORDER BY a.connected_at) FROM public.lwb_gsync_accounts a), '[]'::jsonb),
    'team', coalesce((SELECT jsonb_agg(jsonb_build_object('email', a.email,
               'synced', (SELECT count(*) FROM public.lwb_gsync_map2 m WHERE m.email = a.email),
               'restored', a.restore_done_at IS NOT NULL, 'result', a.team_result) ORDER BY a.connected_at)
             FROM public.lwb_gsync_accounts a WHERE a.mirror), '[]'::jsonb),
    'last_dedupe', (SELECT jsonb_build_object('at', r.applied_at, 'result', r.result) FROM public.lwb_gdedupe_runs r
                     WHERE r.applied_at IS NOT NULL ORDER BY r.applied_at DESC LIMIT 1),
    'redirect_uri', 'https://luxurywristbrand.com/dial-book.html');
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gsync_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gsync_status() TO authenticated;

-- Push to the Team Gmail in the next 10-minute check.
UPDATE public.lwb_gsync_config SET dirty_at = now() WHERE id = 1 AND refresh_token IS NOT NULL;

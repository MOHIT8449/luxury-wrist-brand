-- Security checklist fixes, part 2 (Mohit, 19 Dec 2026): limits per internet address (IP) and the
-- CAPTCHA key store.
--
-- 1. lwb_ip_hits + lwb_ip_hit_ok(bucket, ip, max, seconds): used by the public Edge Functions
--    (website order code, forgot password code, MPIN login). They pass the caller's IP; more than
--    <max> calls from one IP in <seconds> are refused. Without an IP the call is allowed (fail open).
-- 2. lwb_login_email (login with mobile + password): besides 8 wrong tries per mobile, now also
--    30 wrong tries per IP in 15 minutes. That stops one person from trying passwords on many
--    staff numbers, or locking everyone out. The IP comes from the request headers Supabase passes
--    (cf-connecting-ip / x-forwarded-for); without it only the per-mobile limit applies, as before.
-- 3. lwb_security_config (one row): turnstile_secret for the CAPTCHA (Cloudflare Turnstile) on the
--    website order page and forgot password. Read only by the Edge Functions (server key). While
--    it is empty the CAPTCHA is not checked. The secret is put in by Claude/Admin, never in GitHub.
--
-- Nobody but the server key can read or change these tables (RLS on, no policies, no grants).

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_ip_hits (
  id bigserial PRIMARY KEY,
  bucket text NOT NULL,
  ip text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_ip_hits_bucket_ip_at ON public.lwb_ip_hits (bucket, ip, at);
ALTER TABLE public.lwb_ip_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_ip_hits FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_ip_hits_id_seq FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_login_ip_attempts (
  ip text PRIMARY KEY,
  fails integer NOT NULL DEFAULT 0,
  last_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_login_ip_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_login_ip_attempts FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_security_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  turnstile_secret text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_security_config
  ADD COLUMN IF NOT EXISTS cron_secret text NOT NULL DEFAULT encode(extensions.gen_random_bytes(24), 'hex');
INSERT INTO public.lwb_security_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.lwb_security_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_security_config FROM PUBLIC, anon, authenticated;

-- true = allowed (and counted); false = too many calls from this IP.
CREATE OR REPLACE FUNCTION public.lwb_ip_hit_ok(p_bucket text, p_ip text, p_max integer, p_seconds integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_ip text := left(btrim(coalesce(p_ip, '')), 64); v_n integer;
BEGIN
  IF v_ip = '' OR coalesce(p_bucket, '') = '' OR coalesce(p_max, 0) < 1 OR coalesce(p_seconds, 0) < 1 THEN
    RETURN true;
  END IF;
  -- One caller at a time per bucket + IP, so a burst can not slip past the count.
  PERFORM pg_advisory_xact_lock(hashtextextended('lwb_ip_hit:' || p_bucket || ':' || v_ip, 0));
  SELECT count(*) INTO v_n FROM public.lwb_ip_hits h
   WHERE h.bucket = p_bucket AND h.ip = v_ip AND h.at > now() - make_interval(secs => p_seconds);
  IF v_n >= p_max THEN RETURN false; END IF;
  INSERT INTO public.lwb_ip_hits (bucket, ip) VALUES (p_bucket, v_ip);
  -- Keep the table small: rows older than 2 days are of no use.
  IF random() < 0.02 THEN DELETE FROM public.lwb_ip_hits WHERE at < now() - interval '2 days'; END IF;
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ip_hit_ok(text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_ip_hit_ok(text, text, integer, integer) TO service_role;

-- The caller's IP as Supabase passes it to the database ('' when not known).
CREATE OR REPLACE FUNCTION public.lwb_request_ip()
RETURNS text LANGUAGE plpgsql STABLE SET search_path = ''
AS $fn$
DECLARE h json;
BEGIN
  BEGIN
    h := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN others THEN RETURN '';
  END;
  IF h IS NULL THEN RETURN ''; END IF;
  RETURN left(btrim(coalesce(nullif(h->>'cf-connecting-ip', ''), nullif(h->>'x-real-ip', ''),
                             split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1))), 64);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_request_ip() FROM PUBLIC, anon, authenticated;

-- Same as lwb_user_login_setup.sql, plus the per-IP limit (30 wrong tries in 15 minutes).
CREATE OR REPLACE FUNCTION public.lwb_login_email(p_login text, p_password text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_mobile text := public.lwb_mobile10(p_login); v_email text; v_hash text; v_fails integer; v_last timestamptz;
        v_ip text := public.lwb_request_ip(); v_ip_fails integer; v_ip_last timestamptz;
BEGIN
  IF v_mobile IS NULL OR coalesce(p_password, '') = '' THEN RETURN NULL; END IF;
  IF v_ip <> '' THEN
    SELECT a.fails, a.last_at INTO v_ip_fails, v_ip_last FROM public.lwb_login_ip_attempts a WHERE a.ip = v_ip;
    IF v_ip_fails >= 30 AND v_ip_last > now() - interval '15 minutes' THEN
      RAISE EXCEPTION 'Too many wrong tries from this network. Wait 15 minutes and try again.';
    END IF;
  END IF;
  SELECT a.fails, a.last_at INTO v_fails, v_last FROM public.lwb_login_attempts a WHERE a.login = v_mobile;
  IF v_fails >= 8 AND v_last > now() - interval '15 minutes' THEN
    RAISE EXCEPTION 'Too many wrong tries. Wait 15 minutes and try again.';
  END IF;
  SELECT u.email::text, u.encrypted_password::text INTO v_email, v_hash
  FROM public.user_profiles p JOIN auth.users u ON u.id = p.id
  WHERE p.active = true AND public.lwb_mobile10(p.mobile) = v_mobile
  LIMIT 1;
  IF v_hash IS NOT NULL AND v_hash = extensions.crypt(p_password, v_hash) THEN
    DELETE FROM public.lwb_login_attempts WHERE login = v_mobile;
    RETURN v_email;
  END IF;
  INSERT INTO public.lwb_login_attempts (login, fails, last_at) VALUES (v_mobile, 1, now())
  ON CONFLICT (login) DO UPDATE SET
    fails = CASE WHEN public.lwb_login_attempts.last_at < now() - interval '15 minutes' THEN 1 ELSE public.lwb_login_attempts.fails + 1 END,
    last_at = now();
  IF v_ip <> '' THEN
    INSERT INTO public.lwb_login_ip_attempts (ip, fails, last_at) VALUES (v_ip, 1, now())
    ON CONFLICT (ip) DO UPDATE SET
      fails = CASE WHEN public.lwb_login_ip_attempts.last_at < now() - interval '15 minutes' THEN 1 ELSE public.lwb_login_ip_attempts.fails + 1 END,
      last_at = now();
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_login_email(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_login_email(text, text) TO anon, authenticated;

-- 4. Attendance sync (Edge Function lwb-pagarguru-sync): the database timer jobs now also send
--    x-lwb-cron = lwb_security_config.cron_secret, read at run time (the secret is never in GitHub).
--    Without it, only an active Admin / Accounts login may start a sync.
DO $do$
DECLARE j record;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN RETURN; END IF;
  FOR j IN SELECT jobid, command FROM cron.job
           WHERE command LIKE '%functions/v1/lwb-pagarguru-sync%' AND command NOT LIKE '%x-lwb-cron%'
             AND command LIKE '%jsonb_build_object(''Content-Type'',''application/json'',%'
  LOOP
    PERFORM cron.alter_job(j.jobid, command := replace(j.command,
      'jsonb_build_object(''Content-Type'',''application/json'',',
      'jsonb_build_object(''Content-Type'',''application/json'',''x-lwb-cron'',(SELECT c.cron_secret FROM public.lwb_security_config c WHERE c.id = 1),'));
  END LOOP;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Check: every line should say true.
SELECT 'ip limit tables' AS item, count(*) = 3 AS ok FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname IN ('lwb_ip_hits', 'lwb_login_ip_attempts', 'lwb_security_config') AND c.relrowsecurity
UNION ALL
SELECT 'ip limit not open to the browser', NOT has_function_privilege('anon', 'public.lwb_ip_hit_ok(text,text,integer,integer)', 'EXECUTE')
UNION ALL
SELECT 'captcha secret not readable', NOT has_table_privilege('anon', 'public.lwb_security_config', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.lwb_security_config', 'SELECT')
UNION ALL
SELECT 'attendance timer jobs send the key', NOT EXISTS (SELECT 1 FROM cron.job
  WHERE command LIKE '%functions/v1/lwb-pagarguru-sync%' AND command NOT LIKE '%x-lwb-cron%');

-- LUXURY WRIST BRAND ERP — SYSTEM TEST REPORT (Mohit, 12 Dec 2026)
--
-- Runs by itself on merge (Supabase apply workflow). Safe to run again.
--
-- Mohit: "ईच एंड एवरी फंक्शन को हमको टेस्ट करना है" + "Cyber security भी test होना चाहिए".
-- The "System test" GitHub workflow (.github/workflows/test-db-schema.yml) every night copies the live database
-- STRUCTURE (no data) into the separate Supabase project lwb-erp-test, adds test logins, and the robot
-- (tests/system/run.mjs) does real work there (Cash In, Goods Inward, Damage ...), checks role rules and
-- security, and only READS live for the cash / stock match. After each run it writes one row here.
-- Admin sees it on system-test.html (Settings > System Test Report) through lwb_system_test_runs().

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_system_test_log (
  id bigserial PRIMARY KEY,
  run_at timestamptz NOT NULL DEFAULT now(),
  seconds int,
  total int NOT NULL DEFAULT 0,
  pass int NOT NULL DEFAULT 0,
  fail int NOT NULL DEFAULT 0,
  warn int NOT NULL DEFAULT 0,
  trigger text,                 -- schedule / workflow_dispatch / pull_request
  results jsonb NOT NULL DEFAULT '[]'::jsonb,
  run_url text
);
ALTER TABLE public.lwb_system_test_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_system_test_log FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS lwb_system_test_log_run_idx ON public.lwb_system_test_log (run_at DESC);

-- Last p_limit runs, newest first; full results only for the newest (or p_id). Admin only.
CREATE OR REPLACE FUNCTION public.lwb_system_test_runs(p_limit int DEFAULT 30, p_id bigint DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id bigint;
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Only Admin can see the system test report'; END IF;
  v_id := coalesce(p_id, (SELECT l.id FROM public.lwb_system_test_log l ORDER BY l.run_at DESC LIMIT 1));
  RETURN jsonb_build_object(
    'runs', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'run_at', x.run_at, 'seconds', x.seconds, 'total', x.total,
              'pass', x.pass, 'fail', x.fail, 'warn', x.warn, 'trigger', x.trigger, 'run_url', x.run_url) ORDER BY x.run_at DESC)
            FROM (SELECT * FROM public.lwb_system_test_log ORDER BY run_at DESC LIMIT least(greatest(coalesce(p_limit, 30), 1), 200)) x), '[]'::jsonb),
    'current', (SELECT to_jsonb(l) FROM public.lwb_system_test_log l WHERE l.id = v_id),
    'previous', (SELECT jsonb_build_object('id', l.id, 'fail', l.fail, 'warn', l.warn) FROM public.lwb_system_test_log l
                 WHERE l.run_at < (SELECT c.run_at FROM public.lwb_system_test_log c WHERE c.id = v_id) ORDER BY l.run_at DESC LIMIT 1));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_system_test_runs(int, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_system_test_runs(int, bigint) TO authenticated;

-- First robot run (12 Dec 2026) found: the old view dashboard_summary (total sales / purchase / collection, from the
-- first version of the ERP, no page uses it) ran with the owner's rights and could be read WITHOUT login.
-- Make it follow the reader's own rules and close it to anon.
DO $v$
BEGIN
  IF to_regclass('public.dashboard_summary') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.dashboard_summary SET (security_invoker = true)';
    EXECUTE 'REVOKE ALL ON public.dashboard_summary FROM PUBLIC, anon';
  END IF;
END
$v$;

COMMIT;

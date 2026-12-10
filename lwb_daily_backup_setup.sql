-- LUXURY WRIST BRAND ERP — DAILY BACKUP LOG (Mohit, 10 Dec 2026)
--
-- Runs by itself on merge (Supabase apply workflow). Safe to run again.
--
-- Mohit: "सिस्टम क्रैश हो जाए या सर्वर कुछ भी हो जाए तो हिस्टोरिकल बैकअप चाहिए, हर दिन बैकअप लेते रहें।"
-- The "Daily backup" GitHub workflow (.github/workflows/daily-backup.yml) copies the whole database and all
-- Storage files (photos, PDFs) every night at 3 AM IST, locks them (AES-256), keeps them off Supabase and
-- test-restores the database copy into an empty Postgres. After each run it writes one row here.
-- Admin sees the rows on backups.html (Settings > Daily Backup) through lwb_backup_status().
-- Restore steps: docs/BACKUP_RESTORE.md.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_backup_log (
  id bigserial PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK (status IN ('ok', 'failed')),
  trigger text,                 -- schedule / manual
  db_bytes bigint,              -- size of the locked database copy
  db_tables int,                -- tables in the copy
  db_rows bigint,               -- rows in the copy
  restore_ok boolean,           -- test restore into an empty Postgres matched
  restore_note text,
  files_mode text,              -- full / new
  files_count int,              -- files copied this run
  files_bytes bigint,
  files_total int,              -- files in Storage now
  monthly_copy boolean NOT NULL DEFAULT false,
  supabase_backups text,        -- what Supabase itself keeps (plan backups / PITR)
  note text,
  run_url text
);
ALTER TABLE public.lwb_backup_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_backup_log FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS lwb_backup_log_started_idx ON public.lwb_backup_log (started_at DESC);

-- Last p_limit runs, newest first. Admin only.
CREATE OR REPLACE FUNCTION public.lwb_backup_status(p_limit int DEFAULT 40)
RETURNS SETOF public.lwb_backup_log
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Only Admin can see backups'; END IF;
  RETURN QUERY SELECT * FROM public.lwb_backup_log b
    ORDER BY b.started_at DESC LIMIT least(greatest(coalesce(p_limit, 40), 1), 400);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_backup_status(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_backup_status(int) TO authenticated;

COMMIT;

-- LUXURY WRIST BRAND ERP — every saved NAME in CAPITAL letters (8 Dec 2026, Mohit)
--
-- Mohit (screenshot of the Company dispatch Transport list: "buraq logistics", "mehta excel" next to
-- "DEVANSHI SHIPPING"): everything written on the website must be in CAPITAL letters. Change the old
-- small-letter names and make new ones turn capital by themselves.
--
-- 1. lwb_caps_columns(): the name-type text columns of the public tables: name, full_name, *_name,
--    transport, city, area, address, firm, shop, vehicle_no, designation ... Left out on purpose:
--    keys / ids, e-mail, links, file names, Tally / Gmail / bank / company statement copies (they
--    must match the outside data letter by letter), logs / history / backups, chat, WhatsApp,
--    push, login, settings tables, and any column that is a primary key or part of a foreign key.
-- 2. Every small letter in those columns becomes capital (upper()). The old value of every
--    changed cell is kept in lwb_caps_backup (table, column, row key, old text), so it can be
--    put back. Page triggers are switched off while doing it (no bells, no history rows, no
--    "locked" errors); a row that still cannot change (e.g. two names that become the same) is
--    left as it was and counted as skipped.
-- 3. lwb_caps_report: one row per column (rows changed / skipped). The same lines are printed as
--    "LWB-REPORT ..." notices (table, column and counts only, never the data).
-- 4. Masters (Transport, Party / Customer, Supplier, SKU, Vehicles, Drivers, Companies, Staff,
--    Salesmen, Banks, Accounts heads ...): trigger zz_lwb_caps_upper turns a new or edited name
--    capital on save, also from Excel import and other pages. Typing on the pages already turns
--    capital (erp-caps.js).
--
-- Safe to run again (a second run finds nothing to change). Nothing is dropped or deleted.

BEGIN;

SET LOCAL lock_timeout = '15s';

CREATE TABLE IF NOT EXISTS public.lwb_caps_backup (
  id bigserial PRIMARY KEY,
  run_at timestamptz NOT NULL,
  tbl text NOT NULL,
  col text NOT NULL,
  pk_col text NOT NULL,
  pk text NOT NULL,
  old_value text
);
CREATE INDEX IF NOT EXISTS lwb_caps_backup_run_idx ON public.lwb_caps_backup (run_at, tbl, col);
ALTER TABLE public.lwb_caps_backup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_caps_backup FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_caps_report (
  id bigserial PRIMARY KEY,
  run_at timestamptz NOT NULL,
  tbl text NOT NULL,
  col text NOT NULL,
  changed integer NOT NULL DEFAULT 0,
  skipped integer NOT NULL DEFAULT 0,
  note text
);
ALTER TABLE public.lwb_caps_report ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_caps_report FROM anon, authenticated;
DROP POLICY IF EXISTS lwb_caps_report_admin_read ON public.lwb_caps_report;
CREATE POLICY lwb_caps_report_admin_read ON public.lwb_caps_report FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active AND lower(btrim(p.role)) = 'admin'));
GRANT SELECT ON public.lwb_caps_report TO authenticated;

-- Which columns hold a typed name. Word by word on the column name (split at "_").
CREATE OR REPLACE FUNCTION public.lwb_caps_columns()
RETURNS TABLE (tbl text, col text)
LANGUAGE sql STABLE SET search_path = '' AS $fn$
  SELECT c.table_name::text, c.column_name::text
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
   WHERE c.table_schema = 'public'
     AND c.data_type IN ('text', 'character varying')
     AND coalesce(c.is_generated, 'NEVER') = 'NEVER'
     -- a name-type column
     AND (c.column_name ~ '^(name|full_name|transport|transporter|transportation|city|area|address|firm|shop|village|district|town|taluka|designation|vehicle_no|vehicle_number|short_name|route)$'
          OR c.column_name ~ '_(name|address|city|area|vehicle_no|transport|transporter|firm|shop)$')
     -- not a key / link / file / login word
     AND NOT (string_to_array(c.column_name, '_') && ARRAY[
          'tally','file','files','table','column','resource','bucket','page','key','fn','func','function',
          'event','role','user','username','sheet','tab','type','host','device','browser','app','job',
          'template','object','original','mime','ip','email','mail','url','link','website','web','storage',
          'path','setting','schema','policy','trigger','slug','photo','image','pdf','gmail','bank','upi','icon']::text[])
     -- tables that copy outside data, or keep logs / history / logins / settings
     AND c.table_name !~ '(tally|gsync|gmail|stts|sp_stmt|bank_stmt|sku_alias|audit|backup|history|_hist$|_fix|notif|push|chat|_wa_|^lwb_wa|whatsapp|otp|login|session|mpin|pw_reset|config|settings|caps_|change|reset|_seen$|_reads$|location|gps|maintenance|view_as|landing|_log$|_logs$|_log_|^lwb_sql_)'
     -- not part of a primary / unique / foreign key
     AND NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_constraint k
         JOIN pg_catalog.pg_class r ON r.oid = k.conrelid
         JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace AND n.nspname = 'public'
         JOIN pg_catalog.pg_attribute a ON a.attrelid = r.oid AND a.attnum = ANY (k.conkey)
        WHERE r.relname = c.table_name AND a.attname = c.column_name AND k.contype IN ('p','f'))
     AND NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_constraint k
         JOIN pg_catalog.pg_class r ON r.oid = k.confrelid
         JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace AND n.nspname = 'public'
         JOIN pg_catalog.pg_attribute a ON a.attrelid = r.oid AND a.attnum = ANY (k.confkey)
        WHERE r.relname = c.table_name AND a.attname = c.column_name AND k.contype = 'f')
   ORDER BY 1, 2
$fn$;
REVOKE ALL ON FUNCTION public.lwb_caps_columns() FROM PUBLIC, anon, authenticated;

-- Turn the listed columns capital on save (masters). Columns come as trigger arguments.
CREATE OR REPLACE FUNCTION public.lwb_caps_upper()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $fn$
DECLARE j jsonb := to_jsonb(NEW); fix jsonb := '{}'::jsonb; c text;
BEGIN
  FOREACH c IN ARRAY TG_ARGV LOOP
    IF jsonb_typeof(j -> c) = 'string' AND (j ->> c) IS DISTINCT FROM upper(j ->> c) THEN
      fix := fix || jsonb_build_object(c, upper(j ->> c));
    END IF;
  END LOOP;
  IF fix <> '{}'::jsonb THEN NEW := jsonb_populate_record(NEW, fix); END IF;
  RETURN NEW;
END $fn$;

DO $do$
DECLARE
  v_run timestamptz := clock_timestamp();
  v_quiet boolean := false;
  r record; k record; row_key text;
  v_pk text; v_pk_type text; v_dis boolean;
  n integer; n_changed integer; n_skip integer; v_note text;
  t_total integer := 0; t_cols integer := 0;
BEGIN
  -- Page triggers off for this run (needs the replication-role right; else per table below).
  BEGIN
    SET LOCAL session_replication_role = replica;
    v_quiet := true;
  EXCEPTION WHEN OTHERS THEN v_quiet := false;
  END;

  FOR r IN SELECT * FROM public.lwb_caps_columns() LOOP
    n_changed := 0; n_skip := 0; v_note := NULL; v_dis := false;

    -- single-column primary key of the table (for the backup)
    SELECT a.attname::text, pg_catalog.format_type(a.atttypid, a.atttypmod) INTO v_pk, v_pk_type
      FROM pg_catalog.pg_constraint pk
      JOIN pg_catalog.pg_class c ON c.oid = pk.conrelid
      JOIN pg_catalog.pg_namespace s ON s.oid = c.relnamespace AND s.nspname = 'public'
      JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = pk.conkey[1]
     WHERE c.relname = r.tbl AND pk.contype = 'p' AND array_length(pk.conkey, 1) = 1;
    IF v_pk IS NULL THEN
      INSERT INTO public.lwb_caps_report(run_at, tbl, col, note) VALUES (v_run, r.tbl, r.col, 'skipped: table has no single id column');
      RAISE NOTICE 'LWB-REPORT %.% skipped (no id column)', r.tbl, r.col;
      CONTINUE;
    END IF;

    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I <> upper(%I)', r.tbl, r.col, r.col) INTO n;
    IF n = 0 THEN v_pk := NULL; CONTINUE; END IF;

    IF NOT v_quiet THEN
      BEGIN
        EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER', r.tbl);
        v_dis := true;
      EXCEPTION WHEN OTHERS THEN
        v_note := 'triggers could not be paused: ' || left(SQLERRM, 120);
      END;
      IF NOT v_dis THEN
        INSERT INTO public.lwb_caps_report(run_at, tbl, col, skipped, note) VALUES (v_run, r.tbl, r.col, n, v_note);
        RAISE NOTICE 'LWB-REPORT %.% skipped % (triggers could not be paused)', r.tbl, r.col, n;
        v_pk := NULL; CONTINUE;
      END IF;
    END IF;

    -- all rows in one go ...
    BEGIN
      EXECUTE format('INSERT INTO public.lwb_caps_backup(run_at, tbl, col, pk_col, pk, old_value)
                      SELECT $1, $2, $3, $4, %I::text, %I FROM public.%I WHERE %I <> upper(%I)',
                     v_pk, r.col, r.tbl, r.col, r.col)
        USING v_run, r.tbl, r.col, v_pk;
      EXECUTE format('UPDATE public.%I SET %I = upper(%I) WHERE %I <> upper(%I)', r.tbl, r.col, r.col, r.col, r.col);
      GET DIAGNOSTICS n_changed = ROW_COUNT;
    EXCEPTION WHEN OTHERS THEN
      -- ... else row by row; a row that cannot change stays as it was
      n_changed := 0;
      FOR k IN EXECUTE format('SELECT %I::text AS id FROM public.%I WHERE %I <> upper(%I)', v_pk, r.tbl, r.col, r.col) LOOP
        row_key := k.id;
        BEGIN
          EXECUTE format('INSERT INTO public.lwb_caps_backup(run_at, tbl, col, pk_col, pk, old_value)
                          SELECT $1, $2, $3, $4, %I::text, %I FROM public.%I WHERE %I = $5::%s',
                         v_pk, r.col, r.tbl, v_pk, v_pk_type)
            USING v_run, r.tbl, r.col, v_pk, row_key;
          EXECUTE format('UPDATE public.%I SET %I = upper(%I) WHERE %I = $1::%s', r.tbl, r.col, r.col, v_pk, v_pk_type)
            USING row_key;
          n_changed := n_changed + 1;
        EXCEPTION WHEN OTHERS THEN
          n_skip := n_skip + 1;
          v_note := left(SQLERRM, 160);
        END;
      END LOOP;
    END;

    IF v_dis THEN EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER USER', r.tbl); END IF;

    INSERT INTO public.lwb_caps_report(run_at, tbl, col, changed, skipped, note)
    VALUES (v_run, r.tbl, r.col, n_changed, n_skip, v_note);
    RAISE NOTICE 'LWB-REPORT %.% changed % skipped %', r.tbl, r.col, n_changed, n_skip;
    t_total := t_total + n_changed; t_cols := t_cols + 1;
    v_pk := NULL;
  END LOOP;

  IF v_quiet THEN SET LOCAL session_replication_role = origin; END IF;
  RAISE NOTICE 'LWB-REPORT total % cells in % columns (triggers paused by %)', t_total, t_cols,
    CASE WHEN v_quiet THEN 'replication role' ELSE 'table' END;

  -- Masters: new / edited names capital on save.
  FOR r IN
    SELECT c.tbl, array_agg(c.col ORDER BY c.col) AS cols
      FROM public.lwb_caps_columns() c
     WHERE c.tbl IN ('lwb_transport_master','lwb_customer_master','lwb_supplier_master','sku_master',
                     'lwb_vehicles','lwb_drivers','lwb_hired_vehicles','lwb_companies','lwb_acc_staff',
                     'lwb_salesmen','lwb_acc_banks','lwb_acc_categories','lwb_acc_cash_people',
                     'lwb_contact_numbers','lwb_dial_services','lwb_fixed_assets','lwb_hired_routes')
     GROUP BY c.tbl
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS zz_lwb_caps_upper ON public.%I', r.tbl);
    EXECUTE format('CREATE TRIGGER zz_lwb_caps_upper BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.lwb_caps_upper(%s)',
                   r.tbl, (SELECT string_agg(quote_literal(x), ', ') FROM unnest(r.cols) x));
    RAISE NOTICE 'LWB-REPORT capital-on-save % (%)', r.tbl, array_to_string(r.cols, ', ');
  END LOOP;
END $do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

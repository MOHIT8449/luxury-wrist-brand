-- LUXURY WRIST BRAND ERP — DAILY BANK STATEMENT: PAYER MEMORY, ONE-TAP CONFIRM, DAILY TASKS
--
-- Runs by itself when merged to main (after lwb_bank_statement_setup.sql and lwb_task_auto_links_setup.sql).
-- Safe to run again. Nothing is dropped.
--
-- Mohit (11 Dec 2026): Accounts uploads every bank's statement every day. Money that is already in the
-- ERP matches by itself; for the rest the ERP should tell which party / bill it is, so Accounts only
-- presses Confirm and the party ledger gets the payment. Lines nobody can place stay as a task until
-- they are booked. A daily task tells Accounts to upload yesterday's statement of each bank.
--
-- 1. Payer memory: every money-in line that is booked / matched to a party remembers who sent it
--    (UPI handle + payer bank, NEFT / RTGS account no., IMPS name + bank). Next time the same sender
--    pays, the page suggests that party. Undo forgets it again.
-- 2. lwb_bank_stmt_hints(bank): payer key, name in the narration and remembered parties per open line.
-- 3. lwb_bank_automatch2(bank): when several ERP entries have the same amount near the date, the one
--    of the remembered party is matched (only when exactly one fits).
--    lwb_bank_rematch(bank): both passes, for the page after an upload.
-- 4. Tasks (every 10 minutes, cron lwb_bank_daily_sync): BANK_UPLOAD "Upload bank statement" for
--    Accounts each day (one step per bank, ticked when that bank is uploaded today or is up to
--    yesterday), BANK_SUSPENSE "Book bank lines" (Accounts + Admin) while any line waits in Suspense. Both close by
--    themselves. Old open lines are also matched again, so payments entered after the upload still
--    leave the bank check.

-- ---------------------------------------------------------------------------
-- 1. Who sent the money (from the narration)
-- ---------------------------------------------------------------------------
-- {key, name}: key = same sender every time; name = sender name when the bank writes it.
--   UPI/<rrn>/<note>/<handle>/<payer bank>/<id>                 -> UPI:<handle>|<bank>
--   NEFT-<utr>-<NAME>-<..>-<account>-<ifsc>, RTGS-...           -> AC:<account>   (name = NAME)
--   MMT/IMPS/<rrn>/<note>/<NAME>/<bank>                          -> IMPS:<NAME>|<bank>
--   any other narration with a UPI handle (other banks)          -> VPA:<handle>
CREATE OR REPLACE FUNCTION public.lwb_bank_payer(p text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $$
DECLARE n text := upper(btrim(regexp_replace(coalesce(p,''), '\s+', ' ', 'g'))); a text[]; k text; nm text; t text; i integer;
BEGIN
  IF n ~ '^UPI/' THEN
    a := string_to_array(n, '/');
    IF coalesce(array_length(a,1),0) >= 5 AND a[4] LIKE '%@%' THEN
      k := 'UPI:' || btrim(a[4]) || '|' || regexp_replace(a[5], '[^A-Z]', '', 'g');
    END IF;
  ELSIF n ~ '^(NEFT|RTGS)[-/ ]' THEN
    a := regexp_split_to_array(n, '[-/]');
    nm := btrim(a[3]);
    IF coalesce(array_length(a,1),0) >= 4 THEN
      FOR i IN 4 .. array_length(a,1) LOOP
        t := btrim(a[i]);
        IF t ~ '^\d{9,18}$' THEN k := 'AC:' || t; EXIT; END IF;
      END LOOP;
    END IF;
    IF k IS NULL AND length(regexp_replace(coalesce(nm,''), '[^A-Z]', '', 'g')) >= 4 THEN
      k := 'NM:' || regexp_replace(nm, '[^A-Z0-9]', '', 'g');
    END IF;
  ELSIF n ~ '^MMT/IMPS/' THEN
    a := string_to_array(n, '/');
    nm := btrim(a[5]);
    IF length(regexp_replace(coalesce(nm,''), '[^A-Z]', '', 'g')) >= 3 THEN
      k := 'IMPS:' || regexp_replace(nm, '[^A-Z0-9]', '', 'g') || '|' || regexp_replace(coalesce(a[6],''), '[^A-Z]', '', 'g');
    END IF;
  ELSE
    t := substring(n from '([A-Z0-9._-]{3,}@[A-Z]{2,})');
    IF t IS NOT NULL THEN k := 'VPA:' || t; END IF;
  END IF;
  IF nm IS NOT NULL AND length(regexp_replace(nm, '[^A-Z]', '', 'g')) < 3 THEN nm := NULL; END IF;
  RETURN jsonb_build_object('key', k, 'name', nullif(nm,''));
END;
$$;

CREATE TABLE IF NOT EXISTS public.lwb_bank_payer_map (
  pkey text NOT NULL,
  party text NOT NULL,                 -- main party (upper case, as on the ledger)
  company_id uuid,                     -- brand of the last payment
  n integer NOT NULL DEFAULT 1,        -- times this sender paid this party
  last_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pkey, party)
);
ALTER TABLE public.lwb_bank_payer_map ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_bank_payer_map FROM anon, authenticated;

-- Party (and brand) a booked / matched statement line went to. Internal.
CREATE OR REPLACE FUNCTION public.lwb_bank_line_party(p_src text, p_id uuid, p_party text, OUT party text, OUT company_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF p_src = 'PAYMENT' AND p_id IS NOT NULL THEN
    SELECT upper(btrim(coalesce(nullif(btrim(o.customer_name::text),''), public.lwb_party_parent(t.party)))), t.company_id
      INTO party, company_id
    FROM public.lwb_tally_payments t LEFT JOIN public.orders o ON o.id = t.order_id
    WHERE t.id = p_id;
  END IF;
  IF nullif(btrim(coalesce(party,'')),'') IS NULL AND nullif(btrim(coalesce(p_party,'')),'') IS NOT NULL THEN
    party := upper(btrim(public.lwb_party_parent(p_party)));
  END IF;
  party := nullif(btrim(regexp_replace(coalesce(party,''), '\s+', ' ', 'g')),'');
END;
$$;

CREATE OR REPLACE FUNCTION public.lwb_bank_payer_learn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE k text; r record;
BEGIN
  IF coalesce(NEW.credit,0) <= 0 OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  k := public.lwb_bank_payer(NEW.narration)->>'key';
  IF k IS NULL THEN RETURN NEW; END IF;
  IF OLD.status = 'OPEN' AND NEW.status IN ('MATCHED','ASSIGNED') THEN
    SELECT * INTO r FROM public.lwb_bank_line_party(NEW.link_src, NEW.link_id, CASE WHEN NEW.how = 'PARTY' THEN NEW.party END);
    IF r.party IS NOT NULL AND (NEW.link_src = 'PAYMENT' OR NEW.how = 'PARTY') THEN
      INSERT INTO public.lwb_bank_payer_map AS m (pkey, party, company_id, n, last_at)
      VALUES (k, r.party, r.company_id, 1, now())
      ON CONFLICT (pkey, party) DO UPDATE SET n = m.n + 1, company_id = coalesce(EXCLUDED.company_id, m.company_id), last_at = now();
    END IF;
  ELSIF OLD.status IN ('MATCHED','ASSIGNED') AND NEW.status = 'OPEN' THEN
    SELECT * INTO r FROM public.lwb_bank_line_party(OLD.link_src, OLD.link_id, CASE WHEN OLD.how = 'PARTY' THEN OLD.party END);
    IF r.party IS NOT NULL THEN
      UPDATE public.lwb_bank_payer_map SET n = n - 1 WHERE pkey = k AND party = r.party;
      DELETE FROM public.lwb_bank_payer_map WHERE pkey = k AND party = r.party AND n <= 0;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS lwb_bank_payer_learn ON public.lwb_bank_stmt_lines;
CREATE TRIGGER lwb_bank_payer_learn AFTER UPDATE OF status ON public.lwb_bank_stmt_lines
FOR EACH ROW EXECUTE FUNCTION public.lwb_bank_payer_learn();

-- Learn from what is already booked / matched (only once: when the memory is empty).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.lwb_bank_payer_map) THEN
    INSERT INTO public.lwb_bank_payer_map (pkey, party, company_id, n, last_at)
    SELECT x.k, x.party, (array_agg(x.company_id ORDER BY x.at DESC) FILTER (WHERE x.company_id IS NOT NULL))[1], count(*), max(x.at)
    FROM (SELECT public.lwb_bank_payer(s.narration)->>'key' AS k, r.party, r.company_id, coalesce(s.done_at, s.created_at) AS at
          FROM public.lwb_bank_stmt_lines s
          CROSS JOIN LATERAL public.lwb_bank_line_party(s.link_src, s.link_id, CASE WHEN s.how = 'PARTY' THEN s.party END) r
          WHERE s.credit > 0 AND s.status IN ('MATCHED','ASSIGNED') AND (s.link_src = 'PAYMENT' OR s.how = 'PARTY')) x
    WHERE x.k IS NOT NULL AND x.party IS NOT NULL
    GROUP BY x.k, x.party
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- The party a sender is sure to be: one party only for this sender, and paid 2+ times
-- (an account no. / IMPS name is enough once). NULL when not sure.
CREATE OR REPLACE FUNCTION public.lwb_bank_payer_sure(p_key text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT CASE WHEN count(*) = 1 AND (max(m.n) >= 2 OR p_key ~ '^(AC|IMPS):') THEN max(m.party) END
  FROM public.lwb_bank_payer_map m WHERE m.pkey = p_key;
$$;

REVOKE ALL ON FUNCTION public.lwb_bank_payer(text), public.lwb_bank_line_party(text, uuid, text),
  public.lwb_bank_payer_learn(), public.lwb_bank_payer_sure(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Hints for the open money-in lines of one bank (page: party suggestion + Confirm)
--    [{id, key, name, sure, map:[{party, company_id, n}]}]
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_bank_stmt_hints(p_bank_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NOT public.lwb_acc_tally_user() THEN RAISE EXCEPTION 'Accounts or Admin only'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', s.id, 'key', y.k, 'name', y.nm, 'sure', public.lwb_bank_payer_sure(y.k),
             'map', (SELECT jsonb_agg(jsonb_build_object('party', m.party, 'company_id', m.company_id, 'n', m.n) ORDER BY m.n DESC, m.last_at DESC)
                     FROM public.lwb_bank_payer_map m WHERE m.pkey = y.k)))
    FROM public.lwb_bank_stmt_lines s
    CROSS JOIN LATERAL (SELECT public.lwb_bank_payer(s.narration)->>'key' AS k, public.lwb_bank_payer(s.narration)->>'name' AS nm) y
    WHERE s.bank_id = p_bank_id AND s.status = 'OPEN' AND s.credit > 0 AND (y.k IS NOT NULL OR y.nm IS NOT NULL)), '[]'::jsonb);
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Second match pass: same amount, several ERP entries near the date, exactly one of them is of
--    the party this sender always pays for -> matched (how AUTO).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_bank_automatch2(p_bank bigint)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE r record; v_n integer := 0; v_used_s uuid[] := '{}'; v_used_c text[] := '{}'; v_since date;
BEGIN
  SELECT min(s.txn_date) - 45 INTO v_since FROM public.lwb_bank_stmt_lines s
  WHERE s.bank_id = p_bank AND s.status = 'OPEN' AND NOT s.no_auto AND s.credit > 0;
  IF v_since IS NULL THEN RETURN 0; END IF;
  FOR r IN
    WITH c AS (SELECT * FROM public.lwb_bank_candidates(p_bank, v_since) WHERE dir = 'C'),
    s AS (SELECT x.id, x.txn_date, x.credit AS amt, public.lwb_bank_payer_sure(public.lwb_bank_payer(x.narration)->>'key') AS who
          FROM public.lwb_bank_stmt_lines x WHERE x.bank_id = p_bank AND x.status = 'OPEN' AND NOT x.no_auto AND x.credit > 0),
    p AS (SELECT s.id AS sid, c.src, c.id AS cid, c.need, abs(c.book_date - s.txn_date) AS dd
          FROM s JOIN c ON c.amount = s.amt
           AND c.book_date BETWEEN s.txn_date - CASE WHEN c.mode = 'CHEQUE' THEN 30 ELSE 5 END AND s.txn_date + 4
          WHERE s.who IS NOT NULL AND upper(btrim(coalesce(c.party,''))) = s.who)
    SELECT p.*, count(*) OVER (PARTITION BY p.sid) AS nc, count(*) OVER (PARTITION BY p.src, p.cid) AS ns
    FROM p ORDER BY p.dd, p.sid
  LOOP
    CONTINUE WHEN r.nc > 1 OR r.ns > 1 OR r.sid = ANY(v_used_s) OR (r.src || ':' || r.cid) = ANY(v_used_c);
    PERFORM public.lwb_bank_link(r.sid, r.src, r.cid, 'AUTO', r.need);
    v_used_s := v_used_s || r.sid; v_used_c := v_used_c || (r.src || ':' || r.cid);
    v_n := v_n + 1;
  END LOOP;
  IF v_n > 0 THEN PERFORM public.lwb_acc_ping_admins(); END IF;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.lwb_bank_automatch2(bigint) FROM PUBLIC, anon, authenticated;

-- Page: run both match passes again for one bank (after an upload, or ERP payments entered later).
CREATE OR REPLACE FUNCTION public.lwb_bank_rematch(p_bank_id bigint)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NOT public.lwb_acc_tally_user() THEN RAISE EXCEPTION 'Only Admin / Accounts match the bank statement'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_bank_stmt|' || p_bank_id));
  RETURN public.lwb_bank_automatch(p_bank_id) + public.lwb_bank_automatch2(p_bank_id);
END;
$$;

REVOKE ALL ON FUNCTION public.lwb_bank_stmt_hints(bigint), public.lwb_bank_rematch(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_bank_stmt_hints(bigint), public.lwb_bank_rematch(bigint) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Daily tasks for Accounts (Admin when there is no Accounts login)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_bank_sync()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_today date := public.lwb_task_today(); v_y date := public.lwb_task_today() - 1;
  v_admin uuid; v_to uuid[]; v_to2 uuid[]; u uuid; v_steps jsonb; v_left integer; v_banks integer; v_due date; v_out jsonb := '{}'::jsonb;
  v_cnt integer; v_in numeric; v_out_amt numeric; v_in_n integer; v_since date; v_res text;
BEGIN
  IF to_regprocedure('public.lwb_task_auto_put(text,uuid,text,text,date,text,jsonb,jsonb,boolean)') IS NULL THEN
    RETURN jsonb_build_object('skipped', 'no task system');
  END IF;
  SELECT p.id INTO v_admin FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  SELECT array_agg(p.id ORDER BY p.full_name) INTO v_to FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'accounts';
  IF v_to IS NULL THEN v_to := ARRAY[v_admin]; END IF;
  IF v_to IS NULL OR v_to = ARRAY[NULL::uuid] THEN RETURN jsonb_build_object('skipped', 'nobody'); END IF;
  -- Suspense (money nobody has placed yet) goes to Accounts AND Admin (Mohit, 11 Dec 2026).
  v_to2 := v_to || CASE WHEN v_admin IS NULL OR v_admin = ANY(v_to) THEN '{}'::uuid[] ELSE ARRAY[v_admin] END;

  -- Upload: one step per active bank, ticked when uploaded today or the statement already reaches yesterday.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           't', left(b.name || ' · ' || CASE WHEN z.up_today THEN 'uploaded today ✓'
                                             WHEN z.last_d IS NULL THEN 'never uploaded'
                                             ELSE 'statement up to ' || to_char(z.last_d, 'DD/MM') END, 150),
           'd', z.up_today OR coalesce(z.last_d >= v_y, false)) || CASE WHEN z.up_today OR coalesce(z.last_d >= v_y, false) THEN '{"by":"System"}'::jsonb ELSE '{}'::jsonb END
         ORDER BY b.name), '[]'::jsonb),
         count(*) FILTER (WHERE NOT (z.up_today OR coalesce(z.last_d >= v_y, false))), count(*)
    INTO v_steps, v_left, v_banks
  FROM public.lwb_acc_banks b
  CROSS JOIN LATERAL (SELECT (SELECT max(s.txn_date) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = b.id) AS last_d,
                             EXISTS (SELECT 1 FROM public.lwb_bank_stmt_imports i WHERE i.bank_id = b.id
                                     AND (i.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_today) AS up_today) z
  WHERE b.active;

  FOREACH u IN ARRAY v_to LOOP
    SELECT t.due_date INTO v_due FROM public.lwb_tasks t
    WHERE t.auto_key = 'BANK_UPLOAD' AND t.assigned_to = u AND t.status IN ('OPEN','IN_PROGRESS') ORDER BY t.id DESC LIMIT 1;
    IF v_banks = 0 OR v_left = 0 THEN
      v_res := public.lwb_task_auto_put('BANK_UPLOAD', u, NULL, NULL, NULL, NULL, jsonb_build_object('left', 0, 'banks', v_banks), v_steps, false);
    ELSE
      v_res := public.lwb_task_auto_put('BANK_UPLOAD', u,
        '🏦 Upload bank statement · ' || v_left || ' of ' || v_banks || ' bank' || CASE WHEN v_banks = 1 THEN '' ELSE 's' END || ' left',
        'Every morning: download yesterday''s statement (Excel / CSV) of each bank from its net banking, open Bank Statement, choose the bank and press ⬆ Upload statement. '
          || 'Money already in the ERP matches by itself; then press ✓ Confirm on the green suggestions and ✍ Book the rest. '
          || 'A bank is ticked by itself when its file is uploaded; the task closes when all are done.',
        coalesce(v_due, v_today), 'bank-statement.html', jsonb_build_object('left', v_left, 'banks', v_banks), v_steps, true);
    END IF;
    v_out := jsonb_set(v_out, ARRAY['upload_' || v_res], to_jsonb(coalesce((v_out->>('upload_' || v_res))::int,0) + 1));
  END LOOP;

  -- Suspense: lines nobody has booked yet (oldest first).
  SELECT count(*), coalesce(sum(s.credit),0), coalesce(sum(s.debit),0), count(*) FILTER (WHERE s.credit > 0),
         min((i.created_at AT TIME ZONE 'Asia/Kolkata')::date)
    INTO v_cnt, v_in, v_out_amt, v_in_n, v_since
  FROM public.lwb_bank_stmt_lines s JOIN public.lwb_acc_banks b ON b.id = s.bank_id AND b.active
  LEFT JOIN public.lwb_bank_stmt_imports i ON i.id = s.import_id
  WHERE s.status = 'OPEN';
  SELECT coalesce(jsonb_agg(x.s ORDER BY x.o), '[]'::jsonb) INTO v_steps FROM (
    SELECT jsonb_build_object('t', left(to_char(s.txn_date,'DD/MM') || ' · ' || CASE WHEN s.credit > 0 THEN '+' || public.lwb_appr_inr(s.credit) ELSE '−' || public.lwb_appr_inr(s.debit) END
             || ' · ' || split_part(b.name, ' ', 1) || ' ' || right(b.name, 4) || ' · ' || left(coalesce(s.narration,''), 45), 150), 'd', false) AS s,
           row_number() OVER (ORDER BY s.txn_date, s.seq) AS o
    FROM public.lwb_bank_stmt_lines s JOIN public.lwb_acc_banks b ON b.id = s.bank_id AND b.active
    WHERE s.status = 'OPEN' ORDER BY s.txn_date, s.seq LIMIT 25) x;
  FOREACH u IN ARRAY v_to2 LOOP
    IF v_cnt = 0 THEN
      v_res := public.lwb_task_auto_put('BANK_SUSPENSE', u, NULL, NULL, NULL, NULL, jsonb_build_object('lines', 0), '[]'::jsonb, false);
    ELSE
      v_res := public.lwb_task_auto_put('BANK_SUSPENSE', u,
        '🏦 Book bank lines: ' || v_cnt || ' in Suspense' || CASE WHEN v_in > 0 THEN ' · ' || public.lwb_appr_inr(v_in) || ' in' ELSE '' END,
        'Bank statement lines that are not booked yet (' || v_in_n || ' money in, ' || (v_cnt - v_in_n) || ' money out). '
          || 'Open Bank Statement > Suspense: press ✓ Confirm where the party is suggested, else ✍ Book (party payment, deposit, expense, contra or ignore). '
          || 'Oldest 25 below. The task closes by itself when Suspense is empty.'
          || E'\n\nMoney in: ' || public.lwb_appr_inr(v_in) || ' · money out: ' || public.lwb_appr_inr(v_out_amt),
        coalesce(v_since, v_today) + 2, 'bank-statement.html',
        jsonb_build_object('lines', v_cnt, 'in', round(v_in), 'out', round(v_out_amt)), v_steps, true);
    END IF;
    v_out := jsonb_set(v_out, ARRAY['suspense_' || v_res], to_jsonb(coalesce((v_out->>('suspense_' || v_res))::int,0) + 1));
  END LOOP;
  -- people who are no longer Accounts: close their bank tasks
  UPDATE public.lwb_tasks t SET status = 'DONE', done_at = now(), closed_by_name = 'System', last_activity_at = now()
  WHERE t.status IN ('OPEN','IN_PROGRESS')
    AND ((t.auto_key = 'BANK_UPLOAD' AND NOT (t.assigned_to = ANY(v_to))) OR (t.auto_key = 'BANK_SUSPENSE' AND NOT (t.assigned_to = ANY(v_to2))));
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.lwb_task_bank_sync() FROM PUBLIC, anon, authenticated;

-- Cron: match old open lines again (ERP payments entered after the upload) as the Admin, then the tasks.
CREATE OR REPLACE FUNCTION public.lwb_bank_daily_sync()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE v_admin uuid; v_old text := current_setting('request.jwt.claim.sub', true); b record; v_m integer := 0; v_t jsonb;
BEGIN
  SELECT p.id INTO v_admin FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_admin IS NOT NULL THEN
    PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
    FOR b IN SELECT x.id FROM public.lwb_acc_banks x WHERE x.active
             AND EXISTS (SELECT 1 FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = x.id AND s.status = 'OPEN') LOOP
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtext('lwb_bank_stmt|' || b.id));
        v_m := v_m + public.lwb_bank_automatch(b.id) + public.lwb_bank_automatch2(b.id);
      EXCEPTION WHEN others THEN RAISE WARNING 'bank % rematch: %', b.id, SQLERRM;
      END;
    END LOOP;
    PERFORM set_config('request.jwt.claim.sub', coalesce(v_old,''), true);
  END IF;
  BEGIN v_t := public.lwb_task_bank_sync(); EXCEPTION WHEN others THEN v_t := jsonb_build_object('error', SQLERRM); END;
  RETURN jsonb_build_object('matched', v_m, 'tasks', v_t);
END;
$$;
REVOKE ALL ON FUNCTION public.lwb_bank_daily_sync() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'lwb_bank_daily_sync';
    PERFORM cron.schedule('lwb_bank_daily_sync', '3-59/10 * * * *', 'SELECT public.lwb_bank_daily_sync()');
  END IF;
END $$;

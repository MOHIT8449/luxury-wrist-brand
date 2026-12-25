-- LUXURY WRIST BRAND ERP — BANK STATEMENT CHECK FROM APPROVALS (match preview, split cash deposits,
-- "not found in bank" task)
--
-- Runs by itself when merged to main (after lwb_bank_statement_setup.sql, lwb_bank_daily_match_setup.sql
-- and lwb_money_lock_setup.sql). Safe to run again.
--
-- Mohit (19 Dec 2026): on Approvals > Bank payment check, upload the bank statement; the ERP checks
-- every UPI / cheque / RTGS / IMPS / cash deposit entry against it. What is in the bank leaves the list,
-- only what did not come stays pending, and every query goes to the task list.
--
-- 1. Cash deposit machine lines: one ERP deposit (₹7,30,500) is many statement lines (₹95,500 + ...).
--    The first line is linked as SPLIT, the others as PART of the same ERP deposit. Undo of any of
--    them puts all of them back (and the deposit back in the bank check).
-- 2. lwb_bank_reco_preview(bank | NULL): what the statement can still confirm (Admin ticks and confirms,
--    nothing is applied by the preview) and the entries the statement covers but does not have.
--      CASH  ERP cash deposit = all cash lines of one day (or one machine) within 2 days.
--      SAME  same amount, date near (5 days; cheque 30), one line for one entry, nearest date first;
--            a line whose sender is surely another party is never offered for this party.
--    lwb_bank_reco_apply(items): confirms the ticked ones (bank check VERIFIED, this bank).
--    Cash machine took less (₹1,95,000 of ₹2,00,000): the deposit becomes what is in the bank and the rest
--    a new pending deposit "Remainder ... with <person>" (ref CDM-SHORT). It matches the next machine lines
--    (alone, or together with the next deposit: then the two become one), or lwb_bank_short_back(id) =
--    the cash came back (cancelled, so it is in cash in hand again).
--    SAME / SPLIT / PART lines do not teach the sender memory (the pairing of equal amounts is a guess).
-- 2b. Auto (Mohit, 19 Dec 2026): what the statement has is done by itself (lwb_bank_reco_auto_do): same amount
--    and the mode fits (UPI line for a UPI entry, NEFT / RTGS / IMPS for bank, clearing for cheque; UPI lines
--    are tried first for UPI entries), cash machine lines that add up exactly. The rest waits in 🔗 Match.
-- 2c. Never guess (Mohit, 25 Dec 2026: the statement only checks what staff entered; found = done on that same
--    entry and party, nothing else). Auto needs the pair to be "clear": no other entry of that amount fits the
--    line as near and no other line fits the entry as near (two ₹10,000 UPI of two parties on one day = 🔎 check
--    by hand). A bank deposit entry also fits money from our own account (RTGS from LUXURY WRIST BRAND / Self).
--    Cash machine: exact deposits first, a short one only after (never for a friend swap).
--    Sales Head bank payments waiting for Accounts (lwb_bank_claim_auto_do): the same rule; found = confirmed by
--    itself and matched, before the staff entries (after every upload and in the cron).
--    lwb_bank_line_twins(line): ERP entries of the same amount near the line, so ✍ Book warns before the same
--    money is entered twice.
-- 3. Tasks (cron every 10 min): BANK_NOT_FOUND (Accounts + Admin) = entries whose date the uploaded
--    statement covers but that are not in it; BANK_MATCH_OK (Admin) = matches waiting for a tick.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Split cash deposits
-- ---------------------------------------------------------------------------
-- Only when the index is not like this yet: DROP INDEX needs the table to itself, and a database copy (System test,
-- Daily backup) reading it made the apply stop with a statement timeout (25 Dec 2026).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes i WHERE i.schemaname = 'public' AND i.indexname = 'lwb_bank_stmt_lines_link_uidx'
                 AND i.indexdef LIKE '%PART%') THEN
    DROP INDEX IF EXISTS public.lwb_bank_stmt_lines_link_uidx;
    CREATE UNIQUE INDEX lwb_bank_stmt_lines_link_uidx ON public.lwb_bank_stmt_lines(link_src, link_id)
      WHERE link_src IS NOT NULL AND status IN ('MATCHED','ASSIGNED') AND how IS DISTINCT FROM 'PART';
  END IF;
END $$;

-- Undo of one line of a split deposit puts back the other lines too.
CREATE OR REPLACE FUNCTION public.lwb_bank_part_follow()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF pg_trigger_depth() > 1 OR OLD.status IS DISTINCT FROM 'MATCHED' OR NEW.status IS DISTINCT FROM 'OPEN'
     OR OLD.link_src IS NULL OR coalesce(OLD.how,'') NOT IN ('SPLIT','PART') THEN
    RETURN NEW;
  END IF;
  IF OLD.how = 'PART' AND EXISTS (SELECT 1 FROM public.lwb_bank_stmt_lines m
                                  WHERE m.link_src = OLD.link_src AND m.link_id = OLD.link_id AND m.id <> OLD.id
                                    AND m.status = 'MATCHED' AND m.how = 'SPLIT' AND m.verified_here) THEN
    DELETE FROM public.lwb_acc_verify WHERE src = OLD.link_src AND src_id = OLD.link_id;
  END IF;
  UPDATE public.lwb_bank_stmt_lines
     SET status = 'OPEN', how = NULL, link_src = NULL, link_id = NULL, verified_here = false,
         done_by = NULL, done_at = NULL, no_auto = true
   WHERE link_src = OLD.link_src AND link_id = OLD.link_id AND id <> OLD.id
     AND status = 'MATCHED' AND how IN ('SPLIT','PART');
  RETURN NEW;
END;
$fn$;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.lwb_bank_stmt_lines'::regclass AND t.tgname = 'lwb_bank_part_follow') THEN
    CREATE TRIGGER lwb_bank_part_follow AFTER UPDATE OF status ON public.lwb_bank_stmt_lines
    FOR EACH ROW EXECUTE FUNCTION public.lwb_bank_part_follow();
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.lwb_bank_part_follow() FROM PUBLIC, anon, authenticated;

-- Sender memory: do not learn from SAME / SPLIT / PART (patched in place, like lwb_money_lock_setup.sql).
-- NOTE: re-running lwb_bank_daily_match_setup.sql drops this patch; run this file again after it.
DO $$
DECLARE d text;
BEGIN
  IF to_regprocedure('public.lwb_bank_payer_learn()') IS NOT NULL THEN
    d := pg_get_functiondef('public.lwb_bank_payer_learn()'::regprocedure);
    IF position('lwb_bank_reco' in d) = 0 THEN
      d := replace(d, $x$IF coalesce(NEW.credit,0) <= 0 OR$x$,
        $x$IF coalesce(NEW.how, OLD.how, '') IN ('SAME','SPLIT','PART') THEN RETURN NEW; END IF; -- lwb_bank_reco
  IF coalesce(NEW.credit,0) <= 0 OR$x$);
      IF position('lwb_bank_reco' in d) > 0 THEN EXECUTE d; ELSE RAISE WARNING 'lwb_bank_payer_learn not patched (text changed)'; END IF;
    END IF;
  END IF;
END $$;

-- What kind of money a statement line is, from its narration: UPI / BANK (NEFT, RTGS, IMPS) / CHEQUE / NULL.
CREATE OR REPLACE FUNCTION public.lwb_bank_line_kind(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT CASE WHEN upper(coalesce(p,'')) ~ '^\s*UPI' OR p ~ '@' THEN 'UPI'
              WHEN upper(coalesce(p,'')) ~ '^\s*(NEFT|RTGS|IMPS|MMT|BIL/|INFT|TRF|TRANSFER|FT[-/ ])' THEN 'BANK'
              WHEN upper(coalesce(p,'')) ~ '(CLG|CHQ|CHEQUE|CTS|INWARD)' THEN 'CHEQUE' END
$fn$;
-- Does the ERP payment mode fit the line? (unknown line kind = fits)
CREATE OR REPLACE FUNCTION public.lwb_bank_mode_fits(p_mode text, p_narration text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT CASE public.lwb_bank_line_kind(p_narration)
           WHEN 'UPI' THEN upper(coalesce(p_mode,'')) = 'UPI'
           WHEN 'BANK' THEN upper(coalesce(p_mode,'')) IN ('BANK','RTGS','NEFT','IMPS')
           WHEN 'CHEQUE' THEN upper(coalesce(p_mode,'')) = 'CHEQUE'
           ELSE true END
$fn$;
REVOKE ALL ON FUNCTION public.lwb_bank_line_kind(text), public.lwb_bank_mode_fits(text, text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. What the statement of one bank can still confirm (internal, read only)
--    [{kind, bank_id, src, id, amount, date, party, mode, category, by, lines:[{id,date,amount,narration}], dd, many}]
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_bank_reco_scan(p_bank bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_since date; v_pass int; r record; g record; v_p_ids uuid[]; v_p_dt date; v_p_amt numeric; v_also jsonb; v_short numeric; v_us uuid[] := '{}'; v_uc text[] := '{}'; v_out jsonb := '[]'::jsonb;
BEGIN
  SELECT min(s.txn_date) - 45 INTO v_since FROM public.lwb_bank_stmt_lines s
  WHERE s.bank_id = p_bank AND s.status = 'OPEN' AND s.credit > 0;
  IF v_since IS NULL THEN RETURN v_out; END IF;

  -- A. cash deposits: all open cash lines of one day (or of one machine that day) = the deposit.
  --    Else (Mohit, 19 Dec 2026: the machine takes ₹1,95,000 of ₹2,00,000, ₹5,000 stays with the person):
  --    deposit + one open "machine took less" remainder of this bank = the lines (remainder went in now), or
  --    the lines are a little less than the deposit (short: up to 20 %, at most ₹1,00,000).
  --    Mohit (25 Dec 2026): exact first for every deposit, a short machine deposit only after that (so
  --    ₹1,10,000 never takes the ₹95,500 line that is exactly another ₹95,500 deposit), and never for a
  --    friend swap (that money is the friend's, the bank line must be exact).
  FOR v_pass IN 1..2 LOOP
  FOR r IN SELECT c.* FROM public.lwb_bank_candidates(p_bank, v_since) c
           WHERE c.dir = 'C' AND c.kind = 'DEPOSIT' AND c.need ORDER BY (c.ref = 'CDM-SHORT'), c.book_date, c.amount DESC LOOP
    CONTINUE WHEN (r.src || ':' || r.id) = ANY(v_uc);
    CONTINUE WHEN v_pass = 2 AND r.category IS NOT DISTINCT FROM 'Friend swap';
    v_p_ids := NULL; v_also := NULL; v_short := 0;
    FOR g IN SELECT x.ids, x.dt, x.amt FROM (
      SELECT s.txn_date AS dt, array_agg(s.id ORDER BY s.seq) AS ids, sum(s.credit) AS amt, 0 AS o
      FROM public.lwb_bank_stmt_lines s
      WHERE s.bank_id = p_bank AND s.status = 'OPEN' AND s.credit > 0 AND upper(coalesce(s.narration,'')) ~ '(CASH|CDM|CSH)'
        AND s.txn_date BETWEEN r.book_date AND r.book_date + 2 AND NOT (s.id = ANY(v_us))
      GROUP BY s.txn_date
      UNION ALL
      SELECT s.txn_date, array_agg(s.id ORDER BY s.seq), sum(s.credit), 1
      FROM public.lwb_bank_stmt_lines s
      WHERE s.bank_id = p_bank AND s.status = 'OPEN' AND s.credit > 0 AND upper(coalesce(s.narration,'')) ~ '^CAM/[^/]+/'
        AND s.txn_date BETWEEN r.book_date AND r.book_date + 2 AND NOT (s.id = ANY(v_us))
      GROUP BY s.txn_date, substring(upper(s.narration) from '^CAM/([^/]+)/')) x
      ORDER BY x.dt - r.book_date, x.o, cardinality(x.ids) LOOP
      IF v_pass = 2 THEN
        IF g.amt < r.amount AND r.amount - g.amt <= least(100000, r.amount * 0.2) AND (v_p_ids IS NULL OR g.amt > v_p_amt) THEN
          v_p_ids := g.ids; v_p_dt := g.dt; v_p_amt := g.amt; v_short := r.amount - g.amt;
        END IF;
        CONTINUE;
      END IF;
      IF g.amt = r.amount THEN v_p_ids := g.ids; v_p_dt := g.dt; v_p_amt := g.amt; v_also := NULL; v_short := 0; EXIT; END IF;
      IF v_also IS NULL AND g.amt > r.amount THEN
        SELECT jsonb_build_object('src', c2.src, 'id', c2.id, 'amount', c2.amount, 'date', c2.book_date) INTO v_also
        FROM public.lwb_bank_candidates(p_bank, r.book_date - 30) c2
        WHERE c2.kind = 'DEPOSIT' AND c2.need AND c2.ref = 'CDM-SHORT' AND c2.id <> r.id AND c2.book_date <= r.book_date
          AND c2.amount = g.amt - r.amount AND NOT ((c2.src || ':' || c2.id) = ANY(v_uc))
        ORDER BY c2.book_date LIMIT 1;
        IF v_also IS NOT NULL THEN v_p_ids := g.ids; v_p_dt := g.dt; v_p_amt := g.amt; v_short := 0; END IF;
      END IF;
    END LOOP;
    CONTINUE WHEN v_p_ids IS NULL;
    v_us := v_us || v_p_ids; v_uc := v_uc || (r.src || ':' || r.id);
    IF v_also IS NOT NULL THEN v_uc := v_uc || ((v_also->>'src') || ':' || (v_also->>'id')); END IF;
    v_out := v_out || jsonb_build_array(jsonb_build_object('kind', 'CASH', 'bank_id', p_bank, 'src', r.src, 'id', r.id,
      'amount', r.amount, 'bank_amount', v_p_amt, 'short', v_short, 'also', v_also, 'remainder', r.ref = 'CDM-SHORT',
      'date', r.book_date, 'party', r.party, 'mode', r.mode, 'category', r.category,
      'dd', v_p_dt - r.book_date, 'many', v_short > 0, 'mode_ok', true, 'same_day', true,
      'lines', (SELECT jsonb_agg(jsonb_build_object('id', s.id, 'date', s.txn_date, 'amount', s.credit, 'narration', left(s.narration, 90)) ORDER BY s.seq)
                FROM public.lwb_bank_stmt_lines s WHERE s.id = ANY(v_p_ids))));
  END LOOP;
  END LOOP;

  -- B. same amount, one line for one entry, nearest date first
  FOR r IN
    -- pd = the day the money was paid (party payment: "paid on" date the staff entered; else the entry date)
    WITH c AS (SELECT k.*, coalesce((SELECT t.pay_date FROM public.lwb_tally_payments t WHERE k.src = 'PAYMENT' AND t.id = k.id), k.book_date) AS pd
               FROM public.lwb_bank_candidates(p_bank, v_since) k WHERE k.dir = 'C' AND k.need),
    s AS (SELECT x.id, x.txn_date, x.credit AS amt, x.narration, x.seq,
                 public.lwb_bank_payer_sure(public.lwb_bank_payer(x.narration)->>'key') AS who
          FROM public.lwb_bank_stmt_lines x
          WHERE x.bank_id = p_bank AND x.status = 'OPEN' AND x.credit > 0 AND NOT (x.id = ANY(v_us))),
    p AS (SELECT s.id AS sid, s.txn_date, s.narration, s.seq, c.src, c.id AS cid, c.book_date, c.amount, c.party, c.mode, c.category,
                 abs(c.pd - s.txn_date) AS dd, (s.who IS NOT NULL) AS same, c.pd,
                 -- Mohit (19 Dec 2026): same day as paid (NEFT / IMPS may land the next day, a cheque up to 10 days)
                 s.txn_date BETWEEN c.pd AND c.pd + CASE WHEN c.mode = 'CHEQUE' THEN 10 WHEN c.mode = 'UPI' THEN 0 ELSE 1 END AS sameday,
                 -- a bank deposit entry (mode "cash") also fits money sent from our own account (RTGS from
                 -- LUXURY WRIST BRAND / Self); a friend swap fits any line (the friend pays by UPI / IMPS)
                 CASE WHEN c.kind = 'DEPOSIT' THEN c.category IS NOT DISTINCT FROM 'Friend swap'
                        OR upper(coalesce(s.narration,'')) ~ '(CASH|^CAM/|CDM|LUXURY ?WR|SELF)'
                      ELSE public.lwb_bank_mode_fits(c.mode, s.narration) END AS fits
          FROM s JOIN c ON c.amount = s.amt
           AND least(c.book_date, c.pd) BETWEEN s.txn_date - CASE WHEN c.mode = 'CHEQUE' THEN 30 ELSE 5 END AND s.txn_date + 4
          WHERE NOT ((c.src || ':' || c.id) = ANY(v_uc))
            AND (s.who IS NULL OR upper(btrim(coalesce(c.party,''))) = s.who)),
    -- Mohit (25 Dec 2026): never guess. Same day + mode fits is "clear" only when no other entry of that
    -- amount fits this line as near, and no other line fits this entry as near (two ₹10,000 UPI of two
    -- parties on one day = check by hand). A remembered sender of that party is clear too.
    ok AS (SELECT p.sid, p.src, p.cid, p.dd FROM p WHERE p.sameday AND p.fits),
    q AS (SELECT p.*, p.sameday AND p.fits AND (p.same
            OR ((SELECT count(*) FROM ok WHERE ok.sid = p.sid AND ok.dd <= p.dd) = 1
            AND (SELECT count(*) FROM ok WHERE ok.src = p.src AND ok.cid = p.cid AND ok.dd <= p.dd) = 1)) AS clear
          FROM p)
    SELECT q.*, count(*) OVER (PARTITION BY q.sid) AS nc, count(*) OVER (PARTITION BY q.src, q.cid) AS ns
    FROM q ORDER BY q.same DESC, q.clear DESC, q.sameday DESC, q.fits DESC, q.dd, q.txn_date, q.book_date, q.seq
  LOOP
    CONTINUE WHEN r.sid = ANY(v_us) OR (r.src || ':' || r.cid) = ANY(v_uc);
    v_us := v_us || r.sid; v_uc := v_uc || (r.src || ':' || r.cid);
    v_out := v_out || jsonb_build_array(jsonb_build_object('kind', 'SAME', 'bank_id', p_bank, 'src', r.src, 'id', r.cid,
      'amount', r.amount, 'date', r.book_date, 'party', r.party, 'mode', r.mode, 'category', r.category,
      'dd', r.dd, 'many', r.nc > 1 OR r.ns > 1, 'sure_party', r.same, 'mode_ok', r.fits, 'same_day', r.sameday, 'paid', r.pd, 'clear', r.clear,
      'lines', jsonb_build_array(jsonb_build_object('id', r.sid, 'date', r.txn_date, 'amount', r.amount, 'narration', left(r.narration, 90)))));
  END LOOP;
  RETURN v_out;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_bank_reco_scan(bigint) FROM PUBLIC, anon, authenticated;

-- All banks (or one): statement range per bank, proposals, and entries the statement covers but does not have.
-- An entry with a bank chosen is covered when that bank's statement runs from its date to 3 days after
-- (cheque 10); an entry with no bank yet only when every active bank's statement covers it.
CREATE OR REPLACE FUNCTION public.lwb_bank_reco_data(p_bank_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE b record; v_props jsonb := '[]'::jsonb; v_seen text[] := '{}'; x jsonb; v_banks jsonb; v_all_from date; v_all_to date; v_miss jsonb;
BEGIN
  FOR b IN SELECT k.id FROM public.lwb_acc_banks k WHERE k.active AND (p_bank_id IS NULL OR k.id = p_bank_id)
             AND EXISTS (SELECT 1 FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id AND s.status = 'OPEN' AND s.credit > 0)
           ORDER BY k.id LOOP
    FOR x IN SELECT * FROM jsonb_array_elements(public.lwb_bank_reco_scan(b.id)) LOOP
      CONTINUE WHEN (x->>'src') || ':' || (x->>'id') = ANY(v_seen);
      v_seen := v_seen || ((x->>'src') || ':' || (x->>'id'));
      v_props := v_props || jsonb_build_array(x);
    END LOOP;
  END LOOP;

  WITH r AS (SELECT k.id, k.name, k.account_no,
                    (SELECT min(s.txn_date) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id) AS f,
                    (SELECT max(s.txn_date) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id) AS t,
                    (SELECT count(*) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id AND s.status = 'OPEN') AS o,
                    (SELECT max(i.created_at) FROM public.lwb_bank_stmt_imports i WHERE i.bank_id = k.id) AS up
             FROM public.lwb_acc_banks k WHERE k.active)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'account_no', r.account_no, 'from', r.f, 'to', r.t,
                                               'open', r.o, 'uploaded_at', r.up) ORDER BY r.name), '[]'::jsonb),
         CASE WHEN bool_and(r.f IS NOT NULL) THEN max(r.f) END, CASE WHEN bool_and(r.t IS NOT NULL) THEN min(r.t) END
    INTO v_banks, v_all_from, v_all_to FROM r;

  WITH r AS (SELECT k.id, (SELECT min(s.txn_date) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id) AS f,
                          (SELECT max(s.txn_date) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id) AS t
             FROM public.lwb_acc_banks k WHERE k.active),
  w AS (SELECT l.* FROM public.lwb_acc_lines() l
        LEFT JOIN public.lwb_acc_verify v ON v.src = l.src AND v.src_id = l.id
        WHERE l.needs_verify AND v.src_id IS NULL
          AND (p_bank_id IS NULL OR coalesce(l.bank_id, p_bank_id) = p_bank_id)
          AND NOT ((l.src || ':' || l.id) = ANY(v_seen))
          AND NOT EXISTS (SELECT 1 FROM public.lwb_bank_stmt_lines s WHERE s.link_src = l.src AND s.link_id = l.id AND s.status IN ('MATCHED','ASSIGNED')))
  SELECT jsonb_build_object('count', count(*), 'amount', coalesce(sum(w.amount),0),
           'items', coalesce(jsonb_agg(jsonb_build_object('src', w.src, 'id', w.id, 'date', w.book_date, 'amount', w.amount, 'party', w.party,
                     'mode', w.mode, 'kind', w.kind, 'bank_id', w.bank_id, 'ref', w.ref, 'by', p.full_name) ORDER BY w.book_date, w.amount DESC), '[]'::jsonb))
    INTO v_miss
  FROM w LEFT JOIN r ON r.id = w.bank_id
  LEFT JOIN public.user_profiles p ON p.id = w.created_by
  WHERE CASE WHEN w.bank_id IS NOT NULL THEN r.f <= w.book_date AND r.t >= w.book_date + CASE WHEN w.mode = 'CHEQUE' THEN 10 ELSE 3 END
             ELSE v_all_from <= w.book_date AND v_all_to >= w.book_date + CASE WHEN w.mode = 'CHEQUE' THEN 10 ELSE 3 END END;

  RETURN jsonb_build_object('today', public.lwb_acc_today(), 'banks', v_banks, 'proposals', v_props,
    'proposal_amount', coalesce((SELECT sum((e->>'amount')::numeric) FROM jsonb_array_elements(v_props) e), 0),
    'missing', v_miss);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_bank_reco_data(bigint) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_bank_reco_preview(p_bank_id bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_acc_tally_user() THEN RAISE EXCEPTION 'Accounts or Admin only'; END IF;
  RETURN public.lwb_bank_reco_data(p_bank_id) || jsonb_build_object('is_admin', public.lwb_acc_admin());
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 3. Confirm the ticked matches. p_items = [{"src":"PAYMENT","id":"<erp line>","lines":["<stmt line>", ...]}]
--    Each on its own: one that changed meanwhile does not stop the others. Returns {done, amount, errors[]}.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_bank_reco_apply(p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_acc_admin() THEN RAISE EXCEPTION 'Only Admin confirms bank matches'; END IF;
  RETURN public.lwb_bank_reco_apply_do(p_items);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_bank_reco_apply_do(p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE it jsonb; v_ids uuid[]; v_n integer; v_b1 bigint; v_b2 bigint; v_sum numeric; v_min date; v_first uuid;
        c record; a record; v_e public.lwb_acc_entries%ROWTYPE; v_here boolean; v_done integer := 0; v_amt numeric := 0; v_err jsonb := '[]'::jsonb;
BEGIN
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'Tick the matches first'; END IF;
  IF jsonb_array_length(p_items) > 1000 THEN RAISE EXCEPTION 'Confirm 1000 or less at a time'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    BEGIN
      IF jsonb_typeof(it->'lines') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'No bank line'; END IF;
      v_ids := ARRAY(SELECT DISTINCT e::uuid FROM jsonb_array_elements_text(it->'lines') e);
      IF cardinality(v_ids) = 0 OR cardinality(v_ids) > 60 THEN RAISE EXCEPTION 'No bank line'; END IF;
      PERFORM 1 FROM public.lwb_bank_stmt_lines s WHERE s.id = ANY(v_ids) FOR UPDATE;
      SELECT count(*), min(s.bank_id), max(s.bank_id), sum(s.credit), min(s.txn_date)
        INTO v_n, v_b1, v_b2, v_sum, v_min
      FROM public.lwb_bank_stmt_lines s WHERE s.id = ANY(v_ids) AND s.status = 'OPEN' AND s.credit > 0;
      IF v_n <> cardinality(v_ids) THEN RAISE EXCEPTION 'A bank line is already matched or booked'; END IF;
      IF v_b1 <> v_b2 THEN RAISE EXCEPTION 'Lines of two banks'; END IF;
      PERFORM pg_advisory_xact_lock(hashtext('lwb_bank_stmt|' || v_b1));
      SELECT * INTO c FROM public.lwb_bank_candidates(v_b1, v_min - 45) k
      WHERE k.src = it->>'src' AND k.id = (it->>'id')::uuid AND k.dir = 'C' LIMIT 1;
      IF c.id IS NULL THEN RAISE EXCEPTION 'The ERP entry is already checked, matched or cancelled'; END IF;
      IF v_n > 1 AND c.kind <> 'DEPOSIT' THEN RAISE EXCEPTION 'Many bank lines only for a cash deposit'; END IF;
      IF c.amount <> v_sum THEN
        IF c.src <> 'ENTRY' OR c.kind <> 'DEPOSIT' THEN
          RAISE EXCEPTION 'Amount is not the same (ERP % · bank %)', c.amount, v_sum;
        END IF;
        SELECT e.* INTO v_e FROM public.lwb_acc_entries e WHERE e.id = c.id FOR UPDATE;
        IF jsonb_typeof(it->'also') = 'object' THEN
          -- the remainder of an earlier short deposit went into the machine with this one: one deposit now
          SELECT * INTO a FROM public.lwb_bank_candidates(v_b1, v_min - 45) k
          WHERE k.src = 'ENTRY' AND k.id = (it->'also'->>'id')::uuid AND k.kind = 'DEPOSIT' AND k.need AND k.ref = 'CDM-SHORT' AND k.id <> c.id LIMIT 1;
          IF a.id IS NULL THEN RAISE EXCEPTION 'The pending remainder is already checked or cancelled'; END IF;
          IF c.amount + a.amount <> v_sum THEN RAISE EXCEPTION 'Amount is not the same (ERP % + % · bank %)', c.amount, a.amount, v_sum; END IF;
          UPDATE public.lwb_acc_entries SET cancelled_at = now(), cancelled_by = auth.uid(),
                 cancel_reason = left('Deposited with the deposit of ' || to_char(v_e.entry_date,'DD/MM/YYYY'), 300)
           WHERE id = a.id;
          UPDATE public.lwb_acc_entries SET amount = v_sum,
                 remark = left(concat_ws(' · ', remark, '+ ' || public.lwb_appr_inr(a.amount) || ' remainder of ' || to_char(a.book_date,'DD/MM')), 300)
           WHERE id = c.id;
        ELSIF coalesce((it->>'short')::boolean, false) AND v_sum < c.amount AND c.amount - v_sum <= least(100000, c.amount * 0.2) THEN
          -- the machine took less: this deposit = what is in the bank; the rest is a new pending deposit (with the person)
          UPDATE public.lwb_acc_entries SET amount = v_sum,
                 remark = left(concat_ws(' · ', remark, 'machine took ' || public.lwb_appr_inr(v_sum) || ' of ' || public.lwb_appr_inr(c.amount)), 300)
           WHERE id = c.id;
          INSERT INTO public.lwb_acc_entries (entry_date, kind, category_id, mode, bank_id, amount, party, ref_no, remark, created_by)
          VALUES (v_e.entry_date, 'DEPOSIT', v_e.category_id, v_e.mode, v_e.bank_id, c.amount - v_sum, NULL, 'CDM-SHORT',
                  left('Remainder of deposit ' || to_char(v_e.entry_date,'DD/MM') || ' (machine took less) · with '
                       || coalesce((SELECT nullif(btrim(p.full_name),'') FROM public.user_profiles p WHERE p.id = v_e.created_by), 'staff'), 300),
                  coalesce(auth.uid(), v_e.created_by));
        ELSE
          RAISE EXCEPTION 'Amount is not the same (ERP % · bank %)', c.amount, v_sum;
        END IF;
        c.amount := v_sum;
      END IF;
      v_here := false;
      IF c.need AND NOT EXISTS (SELECT 1 FROM public.lwb_acc_verify v WHERE v.src = c.src AND v.src_id = c.id) THEN
        INSERT INTO public.lwb_acc_verify (src, src_id, status, bank_id, note, verified_by, verified_at)
        VALUES (c.src, c.id, 'VERIFIED', v_b1, 'Bank statement ' || to_char(v_min,'DD/MM/YYYY'), auth.uid(), now());
        v_here := true;
      END IF;
      SELECT s.id INTO v_first FROM public.lwb_bank_stmt_lines s WHERE s.id = ANY(v_ids) ORDER BY s.txn_date, s.seq LIMIT 1;
      UPDATE public.lwb_bank_stmt_lines s
         SET status = 'MATCHED', how = CASE WHEN s.id <> v_first THEN 'PART' WHEN v_n > 1 THEN 'SPLIT' ELSE 'SAME' END,
             link_src = c.src, link_id = c.id, verified_here = (s.id = v_first AND v_here),
             done_by = auth.uid(), done_at = now()
       WHERE s.id = ANY(v_ids);
      v_done := v_done + 1; v_amt := v_amt + c.amount;
    EXCEPTION WHEN others THEN
      v_err := v_err || jsonb_build_array(jsonb_build_object('src', it->>'src', 'id', it->>'id', 'error', SQLERRM));
    END;
  END LOOP;
  IF v_done > 0 THEN PERFORM public.lwb_acc_ping_admins(); END IF;
  RETURN jsonb_build_object('done', v_done, 'amount', v_amt, 'errors', v_err);
END;
$fn$;


-- Mohit (19 Dec 2026): a payment staff entered that is in the uploaded statement is done by itself; no
-- one has to verify it. Auto = same amount, the bank line is of the day it was paid (UPI the same day,
-- NEFT / RTGS / IMPS that day or the next, cheque within 10 days; among equal amounts the line of that
-- day wins), and the mode fits the line
-- (UPI with UPI, NEFT / RTGS / IMPS with bank, cheque with clearing), and cash deposits whose machine
-- lines add up exactly. Short machine deposits, a deposit + remainder, and a mode that does not fit
-- stay in "🔗 Match" for Admin to tick. Called after every upload and by the cron every 10 minutes.
CREATE OR REPLACE FUNCTION public.lwb_bank_reco_auto_do(p_bank_id bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE d jsonb; v_items jsonb;
BEGIN
  d := public.lwb_bank_reco_data(p_bank_id);
  SELECT coalesce(jsonb_agg(jsonb_build_object('src', e->>'src', 'id', e->>'id', 'lines',
           (SELECT jsonb_agg(l->>'id') FROM jsonb_array_elements(e->'lines') l))), '[]'::jsonb)
    INTO v_items
  FROM jsonb_array_elements(d->'proposals') e
  WHERE coalesce((e->>'mode_ok')::boolean, false) AND coalesce((e->>'same_day')::boolean, false)
    AND (e->>'kind' = 'CASH' OR coalesce((e->>'clear')::boolean, false))
    AND coalesce((e->>'short')::numeric, 0) = 0
    AND jsonb_typeof(e->'also') IS DISTINCT FROM 'object';
  IF jsonb_array_length(v_items) = 0 THEN RETURN jsonb_build_object('done', 0, 'amount', 0, 'errors', '[]'::jsonb); END IF;
  RETURN public.lwb_bank_reco_apply_do(v_items);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_bank_reco_auto(p_bank_id bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_c jsonb; v_r jsonb;
BEGIN
  IF NOT public.lwb_acc_tally_user() THEN RAISE EXCEPTION 'Accounts or Admin only'; END IF;
  BEGIN v_c := public.lwb_bank_claim_auto_do(p_bank_id); EXCEPTION WHEN others THEN v_c := jsonb_build_object('done', 0, 'error', SQLERRM); END;
  v_r := public.lwb_bank_reco_auto_do(p_bank_id);
  RETURN v_r || jsonb_build_object('done', coalesce((v_r->>'done')::int, 0) + coalesce((v_c->>'done')::int, 0), 'claims', v_c);
END;
$fn$;

-- Sales Head bank payments waiting for Accounts (lwb_payment_claims, bank-payments.html). Mohit (25 Dec 2026):
-- "when a Sales Head enters a party payment only the bank check is left": found in the statement = confirmed by
-- itself (party receipt, the line matched to it, the Sales Head gets the bell), same rule as staff entries:
-- same amount, same paid day (UPI that day, NEFT / IMPS / RTGS that day or the next, cheque up to 10 days), the
-- mode fits, exactly one such open line, the line fits no other waiting payment and no other ERP entry, and the
-- party has no bank payment of that amount that day. Anything else waits for Accounts as before. Confirmed by the
-- user who runs it (cron: Admin); never one's own entry. p_bank NULL = every bank.
CREATE OR REPLACE FUNCTION public.lwb_bank_claim_auto_do(p_bank bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE c record; v_line record; v_n int; r jsonb; v_pay uuid; v_m jsonb; v_done int := 0; v_amt numeric := 0; v_err jsonb := '[]'::jsonb;
BEGIN
  IF to_regclass('public.lwb_payment_claims') IS NULL
     OR to_regprocedure('public.lwb_payment_claim_decide(uuid,boolean,bigint,text,boolean)') IS NULL THEN
    RETURN jsonb_build_object('done', 0, 'skipped', 'no bank payment entries');
  END IF;
  FOR c IN EXECUTE $q$
      SELECT k.id, k.party, k.mode, k.amount, k.pay_date, k.bank_id, k.created_by,
             k.pay_date + CASE WHEN k.mode = 'CHEQUE' THEN 10 WHEN k.mode = 'UPI' THEN 0 ELSE 1 END AS last_day
      FROM public.lwb_payment_claims k
      WHERE k.status = 'PENDING' AND k.pay_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - 60
        AND k.created_by IS DISTINCT FROM auth.uid()
      ORDER BY k.pay_date, k.created_at $q$ LOOP
    SELECT count(*) INTO v_n FROM public.lwb_bank_stmt_lines s
    WHERE s.status = 'OPEN' AND s.credit = c.amount AND s.txn_date BETWEEN c.pay_date AND c.last_day
      AND s.bank_id = coalesce(c.bank_id, p_bank, s.bank_id) AND public.lwb_bank_mode_fits(c.mode, s.narration);
    CONTINUE WHEN v_n <> 1;
    SELECT s.id, s.bank_id, s.txn_date, s.narration INTO v_line FROM public.lwb_bank_stmt_lines s
    WHERE s.status = 'OPEN' AND s.credit = c.amount AND s.txn_date BETWEEN c.pay_date AND c.last_day
      AND s.bank_id = coalesce(c.bank_id, p_bank, s.bank_id) AND public.lwb_bank_mode_fits(c.mode, s.narration);
    -- the line could be another waiting payment, or an entry Accounts already made: then a person decides
    EXECUTE $q$ SELECT count(*) FROM public.lwb_payment_claims k
      WHERE k.status = 'PENDING' AND k.id <> $1 AND k.amount = $2
        AND $3 BETWEEN k.pay_date AND k.pay_date + CASE WHEN k.mode = 'CHEQUE' THEN 10 WHEN k.mode = 'UPI' THEN 0 ELSE 1 END
        AND public.lwb_bank_mode_fits(k.mode, $4) $q$ INTO v_n USING c.id, c.amount, v_line.txn_date, v_line.narration;
    CONTINUE WHEN v_n > 0;
    SELECT count(*) INTO v_n FROM public.lwb_bank_candidates(v_line.bank_id, v_line.txn_date - 40) k
    WHERE k.dir = 'C' AND k.need AND k.amount = c.amount
      AND v_line.txn_date BETWEEN coalesce((SELECT t.pay_date FROM public.lwb_tally_payments t WHERE k.src = 'PAYMENT' AND t.id = k.id), k.book_date)
                              AND coalesce((SELECT t.pay_date FROM public.lwb_tally_payments t WHERE k.src = 'PAYMENT' AND t.id = k.id), k.book_date)
                                  + CASE WHEN k.mode = 'CHEQUE' THEN 10 WHEN k.mode = 'UPI' THEN 0 ELSE 1 END;
    CONTINUE WHEN v_n > 0;
    BEGIN
      EXECUTE 'SELECT public.lwb_payment_claim_decide($1, true, $2, $3, false)' INTO r
        USING c.id, v_line.bank_id, 'Found in bank statement ' || to_char(v_line.txn_date, 'DD/MM');
      SELECT t.id INTO v_pay FROM public.lwb_tally_payments t
      WHERE t.receipt_id = (r->'receipt'->>'receipt_id')::uuid AND t.cancelled_at IS NULL AND t.amount = c.amount LIMIT 1;
      IF v_pay IS NOT NULL THEN
        v_m := public.lwb_bank_reco_apply_do(jsonb_build_array(jsonb_build_object('src', 'PAYMENT', 'id', v_pay, 'lines', jsonb_build_array(v_line.id))));
      END IF;
      v_done := v_done + 1; v_amt := v_amt + c.amount;
    EXCEPTION WHEN others THEN
      v_err := v_err || jsonb_build_array(jsonb_build_object('party', c.party, 'amount', c.amount, 'error', SQLERRM));
    END;
  END LOOP;
  RETURN jsonb_build_object('done', v_done, 'amount', v_amt, 'errors', v_err);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_bank_claim_auto_do(bigint) FROM PUBLIC, anon, authenticated;

-- Before booking a bank line by hand (Mohit, 25 Dec 2026: the statement only checks what staff entered, it
-- must never make the same payment twice): ERP entries of the same amount from 7 days before to 3 days
-- after the line, any bank, with where they stand. Accounts / Admin.
CREATE OR REPLACE FUNCTION public.lwb_bank_line_twins(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE s public.lwb_bank_stmt_lines;
BEGIN
  IF NOT public.lwb_acc_tally_user() THEN RAISE EXCEPTION 'Accounts or Admin only'; END IF;
  SELECT * INTO s FROM public.lwb_bank_stmt_lines WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bank line not found'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('src', x.src, 'id', x.id, 'date', x.pd, 'party', x.party, 'category', x.category,
             'mode', x.mode, 'bank', (SELECT b.name FROM public.lwb_acc_banks b WHERE b.id = coalesce(x.bank_id, x.vb)),
             'in_bank', x.ln IS NOT NULL, 'line_date', x.ln, 'verified', x.vs = 'VERIFIED') ORDER BY abs(x.pd - s.txn_date), x.pd)
    FROM (SELECT l.src, l.id, l.party, l.category, l.mode, l.bank_id, v.bank_id AS vb, v.status AS vs,
                 coalesce((SELECT t.pay_date FROM public.lwb_tally_payments t WHERE l.src = 'PAYMENT' AND t.id = l.id), l.book_date) AS pd,
                 (SELECT min(k.txn_date) FROM public.lwb_bank_stmt_lines k
                  WHERE k.link_src = l.src AND k.link_id = l.id AND k.status IN ('MATCHED','ASSIGNED')) AS ln
          FROM public.lwb_acc_lines() l
          LEFT JOIN public.lwb_acc_verify v ON v.src = l.src AND v.src_id = l.id
          WHERE l.amount = s.credit + s.debit
            AND l.kind = ANY(CASE WHEN s.credit > 0 THEN ARRAY['IN','DEPOSIT'] ELSE ARRAY['OUT','WITHDRAW'] END)
            AND l.book_date BETWEEN s.txn_date - 40 AND s.txn_date + 10) x
    WHERE x.pd BETWEEN s.txn_date - 7 AND s.txn_date + 3), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_bank_line_twins(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_bank_line_twins(uuid) TO authenticated;

-- The remainder of a short machine deposit came back as cash (it was not deposited): cancel it, so it is
-- in cash in hand again. Admin only.
CREATE OR REPLACE FUNCTION public.lwb_bank_short_back(p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE e public.lwb_acc_entries%ROWTYPE;
BEGIN
  IF NOT public.lwb_acc_admin() THEN RAISE EXCEPTION 'Only Admin'; END IF;
  SELECT * INTO e FROM public.lwb_acc_entries WHERE id = p_id FOR UPDATE;
  IF e.id IS NULL OR e.cancelled_at IS NOT NULL OR e.kind <> 'DEPOSIT' OR e.ref_no IS DISTINCT FROM 'CDM-SHORT' THEN
    RAISE EXCEPTION 'Not an open remainder of a machine deposit';
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_acc_verify v WHERE v.src = 'ENTRY' AND v.src_id = p_id AND v.status = 'VERIFIED') THEN
    RAISE EXCEPTION 'Already confirmed in the bank';
  END IF;
  UPDATE public.lwb_acc_entries SET cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = 'Cash came back (not deposited)'
  WHERE id = p_id;
  DELETE FROM public.lwb_acc_verify WHERE src = 'ENTRY' AND src_id = p_id;
  PERFORM public.lwb_acc_ping_admins();
  RETURN 'BACK';
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_bank_reco_apply_do(jsonb), public.lwb_bank_reco_auto_do(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_bank_reco_preview(bigint), public.lwb_bank_reco_apply(jsonb), public.lwb_bank_short_back(uuid), public.lwb_bank_reco_auto(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_bank_reco_preview(bigint), public.lwb_bank_reco_apply(jsonb), public.lwb_bank_short_back(uuid), public.lwb_bank_reco_auto(bigint) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Tasks: not found in the bank (Accounts + Admin), matches to confirm (Admin)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_bank_reco_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_admin uuid; v_to uuid[]; u uuid; d jsonb; v_old text := current_setting('request.jwt.claim.sub', true);
        v_auto jsonb; v_claims jsonb; v_n integer; v_amt numeric; v_pn integer; v_pamt numeric; v_steps jsonb; v_res text; v_out jsonb := '{}'::jsonb; v_role text;
BEGIN
  IF to_regprocedure('public.lwb_task_auto_put(text,uuid,text,text,date,text,jsonb,jsonb,boolean)') IS NULL THEN
    RETURN jsonb_build_object('skipped', 'no task system');
  END IF;
  SELECT p.id INTO v_admin FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_admin IS NULL THEN RETURN jsonb_build_object('skipped', 'no admin'); END IF;
  SELECT array_agg(p.id ORDER BY p.full_name) INTO v_to FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'accounts';
  v_to := coalesce(v_to, '{}'::uuid[]) || CASE WHEN v_admin = ANY(coalesce(v_to, '{}'::uuid[])) THEN '{}'::uuid[] ELSE ARRAY[v_admin] END;

  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  BEGIN v_claims := public.lwb_bank_claim_auto_do(NULL); EXCEPTION WHEN others THEN v_claims := jsonb_build_object('error', SQLERRM); END;
  BEGIN v_auto := public.lwb_bank_reco_auto_do(NULL); EXCEPTION WHEN others THEN v_auto := jsonb_build_object('error', SQLERRM); END;
  d := public.lwb_bank_reco_data(NULL);
  PERFORM set_config('request.jwt.claim.sub', coalesce(v_old,''), true);

  v_n := (d->'missing'->>'count')::int; v_amt := (d->'missing'->>'amount')::numeric;
  SELECT coalesce(jsonb_agg(jsonb_build_object('t', left(to_char((e->>'date')::date,'DD/MM') || ' · ' || public.lwb_appr_inr((e->>'amount')::numeric)
             || ' · ' || coalesce(nullif(e->>'party',''), CASE WHEN e->>'kind' = 'DEPOSIT' THEN 'Cash deposit' ELSE 'Entry' END)
             || ' · ' || coalesce(e->>'mode','') || coalesce(' · by ' || (e->>'by'), ''), 150), 'd', false) ORDER BY o), '[]'::jsonb)
    INTO v_steps FROM jsonb_array_elements(d->'missing'->'items') WITH ORDINALITY AS t(e, o) WHERE o <= 25;
  FOREACH u IN ARRAY v_to LOOP
    SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = u;
    IF coalesce(v_n,0) = 0 THEN
      v_res := public.lwb_task_auto_put('BANK_NOT_FOUND', u, NULL, NULL, NULL, NULL, jsonb_build_object('count', 0), '[]'::jsonb, false);
    ELSE
      v_res := public.lwb_task_auto_put('BANK_NOT_FOUND', u,
        '❓ Not in bank statement: ' || v_n || ' entr' || CASE WHEN v_n = 1 THEN 'y' ELSE 'ies' END || ' · ' || public.lwb_appr_inr(v_amt),
        'These UPI / bank / cheque payments and cash deposits are in the ERP, and the uploaded bank statement covers their date, '
          || 'but the money is not in it. Check each one: ask the salesman / party for the UTR or screenshot, check the other bank, '
          || 'or mark it "Not in bank" with the reason. Oldest 25 below. The task closes by itself when the list is empty '
          || '(a later upload that has the money clears it).',
        public.lwb_acc_today(), CASE WHEN v_role = 'admin' THEN 'approvals.html#bank' ELSE 'accounts-dashboard.html#verify' END,
        jsonb_build_object('count', v_n, 'amount', round(v_amt)), v_steps, true);
    END IF;
    v_out := jsonb_set(v_out, ARRAY['missing_' || v_res], to_jsonb(coalesce((v_out->>('missing_' || v_res))::int,0) + 1));
  END LOOP;

  v_pn := jsonb_array_length(d->'proposals'); v_pamt := (d->>'proposal_amount')::numeric;
  IF v_pn = 0 THEN
    v_res := public.lwb_task_auto_put('BANK_MATCH_OK', v_admin, NULL, NULL, NULL, NULL, jsonb_build_object('count', 0), '[]'::jsonb, false);
  ELSE
    v_res := public.lwb_task_auto_put('BANK_MATCH_OK', v_admin,
      '🔗 Confirm bank matches: ' || v_pn || ' · ' || public.lwb_appr_inr(v_pamt),
      'Entries the statement has are done by themselves. These are left for you: the cash machine took less than the deposit, '
        || 'a deposit went in with an earlier remainder, or the mode does not fit (e.g. entered as UPI, came as NEFT). '
        || 'Open Approvals > Bank payment check > 🔗 Match with statement, look at the list and press Confirm. Closes by itself.',
      public.lwb_acc_today(), 'approvals.html#bank', jsonb_build_object('count', v_pn, 'amount', round(v_pamt)), NULL, true);
  END IF;
  v_out := v_out || jsonb_build_object('match', v_res, 'auto', v_auto, 'claims', v_claims);
  UPDATE public.lwb_tasks t SET status = 'DONE', done_at = now(), closed_by_name = 'System', last_activity_at = now()
  WHERE t.status IN ('OPEN','IN_PROGRESS') AND t.auto_key = 'BANK_NOT_FOUND' AND NOT (t.assigned_to = ANY(v_to));
  RETURN v_out;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_task_bank_reco_sync() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'lwb_bank_reco_sync';
    PERFORM cron.schedule('lwb_bank_reco_sync', '7-59/10 * * * *', 'SELECT public.lwb_task_bank_reco_sync()');
  END IF;
END $$;

COMMIT;

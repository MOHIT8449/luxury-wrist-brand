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
    ok AS (SELECT p.sid, p.src, p.cid, p.dd, p.party FROM p WHERE p.sameday AND p.fits),
    -- Mohit (28 Dec 2026): three parties pay ₹25,000 the same day and three such lines came = all three are done;
    -- three entries and two lines = all wait. A group: entries of different parties that fit exactly the same
    -- lines, as many entries as lines, and no other entry fits those lines.
    og AS (SELECT ok.src, ok.cid, max(upper(btrim(coalesce(ok.party,'')))) AS party, array_agg(ok.sid ORDER BY ok.sid) AS sids FROM ok GROUP BY ok.src, ok.cid),
    fg AS (SELECT og.sids FROM og GROUP BY og.sids
           HAVING count(*) = cardinality(og.sids) AND count(DISTINCT og.party) = count(*)),
    fg2 AS (SELECT fg.sids FROM fg WHERE NOT EXISTS (SELECT 1 FROM og x WHERE x.sids && fg.sids AND x.sids <> fg.sids)),
    -- a Sales Head bank payment still waiting may be the money of this line: a person decides
    cw AS (SELECT * FROM public.lwb_bank_claim_windows()),
    q AS (SELECT p.*, p.sameday AND p.fits
            AND NOT EXISTS (SELECT 1 FROM cw WHERE cw.amount = p.amount AND p.txn_date BETWEEN cw.d1 AND cw.d2 AND public.lwb_bank_mode_fits(cw.mode, p.narration))
            AND (p.same
            OR ((SELECT count(*) FROM ok WHERE ok.sid = p.sid AND ok.dd <= p.dd) = 1
            AND (SELECT count(*) FROM ok WHERE ok.src = p.src AND ok.cid = p.cid AND ok.dd <= p.dd) = 1)
            OR EXISTS (SELECT 1 FROM og JOIN fg2 ON fg2.sids = og.sids WHERE og.src = p.src AND og.cid = p.cid)) AS clear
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
-- mode fits, the line fits no other waiting payment and no other ERP entry, and the party has no bank payment of
-- that amount that day. Anything else waits for Accounts as before. Confirmed by the user who runs it (cron:
-- Admin); never one's own entry. p_bank NULL = every bank.
-- Mohit (28 Dec 2026):
--   * three parties pay ₹25,000 the same day and three such lines came: all three are confirmed. Three entries and
--     only two lines: all three wait. (Entries that fit exactly the same lines, as many entries as lines.)
--   * the same payment entered twice (Vishal and Vinas, or a Sales Head and Accounts) counts once: such entries
--     are never confirmed by themselves, Accounts sees "double entry" on them.
--   * the money came but by another mode (entered UPI, came NEFT): the one who entered it gets a popup once, to
--     change the mode; after the change it is confirmed by itself.
CREATE TABLE IF NOT EXISTS public.lwb_payment_claim_mode_told (
  claim_id uuid PRIMARY KEY,
  line_id  uuid NOT NULL,
  told_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_payment_claim_mode_told ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_payment_claim_mode_told FROM PUBLIC, anon, authenticated;

-- Waiting bank payments as day windows: a statement line in a window may be that payment (internal; empty
-- when bank-payments.html is not set up).
CREATE OR REPLACE FUNCTION public.lwb_bank_claim_windows()
RETURNS TABLE(id uuid, amount numeric, d1 date, d2 date, mode text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF to_regclass('public.lwb_payment_claims') IS NULL THEN RETURN; END IF;
  RETURN QUERY EXECUTE $q$
    SELECT c.id, c.amount, c.pay_date, c.pay_date + CASE WHEN c.mode = 'CHEQUE' THEN 10 WHEN c.mode = 'UPI' THEN 0 ELSE 1 END, c.mode
    FROM public.lwb_payment_claims c
    WHERE c.status = 'PENDING' AND c.pay_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - 60 $q$;
END;
$fn$;

-- An ERP entry (not a waiting bank payment) of this amount still waits for this statement line.
CREATE OR REPLACE FUNCTION public.lwb_bank_line_entry_waits(p_line uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.lwb_bank_stmt_lines s, LATERAL public.lwb_bank_candidates(s.bank_id, s.txn_date - 40) k
    WHERE s.id = p_line AND k.dir = 'C' AND k.need AND k.amount = s.credit
      AND s.txn_date BETWEEN coalesce((SELECT t.pay_date FROM public.lwb_tally_payments t WHERE k.src = 'PAYMENT' AND t.id = k.id), k.book_date)
                         AND coalesce((SELECT t.pay_date FROM public.lwb_tally_payments t WHERE k.src = 'PAYMENT' AND t.id = k.id), k.book_date)
                             + CASE WHEN k.mode = 'CHEQUE' THEN 10 WHEN k.mode = 'UPI' THEN 0 ELSE 1 END);
$fn$;

-- Possible double entry of a waiting bank payment: the party already has this payment in the ERP, or another
-- person entered the same party + amount (paid within a day) as a waiting bank payment too.
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_twice(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v jsonb;
BEGIN
  IF to_regclass('public.lwb_payment_claims') IS NULL THEN RETURN '[]'::jsonb; END IF;
  EXECUTE $q$
    SELECT public.lwb_payment_claim_same($1) || coalesce((
      SELECT jsonb_agg(jsonb_build_object('date', o.pay_date, 'mode', o.mode, 'by', u.full_name, 'at', o.created_at, 'waiting', true) ORDER BY o.created_at)
      FROM public.lwb_payment_claims c
      JOIN public.lwb_payment_claims o ON o.id <> c.id AND o.status = 'PENDING' AND o.amount = c.amount
           AND o.pay_date BETWEEN c.pay_date - 1 AND c.pay_date + 1 AND o.created_by IS DISTINCT FROM c.created_by
           AND public.lwb_party_key(o.party) = public.lwb_party_key(c.party)
      LEFT JOIN public.user_profiles u ON u.id = o.created_by
      WHERE c.id = $1), '[]'::jsonb) $q$ INTO v USING p_id;
  RETURN v;
END;
$fn$;

-- Money came by another mode: one waiting payment, no line of its own mode, exactly one open line of the same
-- amount of the other kind (UPI <-> NEFT / RTGS / IMPS) in that kind's window, and nothing else wants that line.
CREATE OR REPLACE FUNCTION public.lwb_bank_claim_mode_hints(p_bank bigint)
RETURNS TABLE(claim_id uuid, line_id uuid, kind text, bank_id bigint, txn_date date, narration text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF to_regclass('public.lwb_payment_claims') IS NULL THEN RETURN; END IF;
  RETURN QUERY EXECUTE $q$
    WITH w AS (SELECT * FROM public.lwb_bank_claim_windows()),
    k AS (SELECT c.id, c.mode, c.amount, c.pay_date, c.bank_id FROM public.lwb_payment_claims c JOIN w ON w.id = c.id
          WHERE NOT EXISTS (SELECT 1 FROM public.lwb_bank_stmt_lines s WHERE s.status = 'OPEN' AND s.credit = c.amount
                              AND s.txn_date BETWEEN w.d1 AND w.d2 AND s.bank_id = coalesce(c.bank_id, $1, s.bank_id)
                              AND public.lwb_bank_mode_fits(c.mode, s.narration))),
    m AS (SELECT k.id AS kid, s.id AS sid, public.lwb_bank_line_kind(s.narration) AS kind, s.bank_id, s.txn_date, s.narration, s.credit
          FROM k JOIN public.lwb_bank_stmt_lines s ON s.status = 'OPEN' AND s.credit = k.amount
           AND s.bank_id = coalesce(k.bank_id, $1, s.bank_id)
           AND public.lwb_bank_line_kind(s.narration) IN ('UPI','BANK') AND public.lwb_bank_line_kind(s.narration) <> k.mode
           AND s.txn_date BETWEEN k.pay_date AND k.pay_date + CASE WHEN public.lwb_bank_line_kind(s.narration) = 'UPI' THEN 0 ELSE 1 END)
    SELECT m.kid, m.sid, m.kind, m.bank_id, m.txn_date, m.narration FROM m
    WHERE (SELECT count(*) FROM m x WHERE x.kid = m.kid) = 1 AND (SELECT count(*) FROM m x WHERE x.sid = m.sid) = 1
      AND NOT EXISTS (SELECT 1 FROM w WHERE w.id <> m.kid AND w.amount = m.credit AND m.txn_date BETWEEN w.d1 AND w.d2
                        AND public.lwb_bank_mode_fits(w.mode, m.narration))
      AND public.lwb_payment_claim_twice(m.kid) = '[]'::jsonb
      AND NOT public.lwb_bank_line_entry_waits(m.sid) $q$ USING p_bank;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_bank_claim_auto_do(p_bank bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE g record; h record; i int; r jsonb; v_pay uuid; v_line record; v_c record; v_sids uuid[]; v_n int;
        v_done int := 0; v_amt numeric := 0; v_gd int; v_ga numeric; v_err jsonb := '[]'::jsonb; v_told int := 0;
BEGIN
  IF to_regclass('public.lwb_payment_claims') IS NULL
     OR to_regprocedure('public.lwb_payment_claim_decide(uuid,boolean,bigint,text,boolean)') IS NULL THEN
    RETURN jsonb_build_object('done', 0, 'skipped', 'no bank payment entries');
  END IF;
  -- groups: waiting payments that fit exactly the same open lines, as many payments as lines, and no other
  -- waiting payment fits any of those lines
  FOR g IN EXECUTE $q$
      WITH w AS (SELECT * FROM public.lwb_bank_claim_windows()),
      kl AS (SELECT w.id AS kid, s.id AS sid FROM w JOIN public.lwb_payment_claims c ON c.id = w.id
             JOIN public.lwb_bank_stmt_lines s ON s.status = 'OPEN' AND s.credit = w.amount AND s.txn_date BETWEEN w.d1 AND w.d2
              AND s.bank_id = coalesce(c.bank_id, $1, s.bank_id) AND public.lwb_bank_mode_fits(w.mode, s.narration)),
      ks AS (SELECT kl.kid, array_agg(kl.sid ORDER BY kl.sid) AS sids FROM kl GROUP BY kl.kid),
      grp AS (SELECT ks.sids, array_agg(ks.kid ORDER BY c.created_at, c.id) AS kids
              FROM ks JOIN public.lwb_payment_claims c ON c.id = ks.kid GROUP BY ks.sids)
      SELECT grp.sids, grp.kids FROM grp
      WHERE cardinality(grp.kids) = cardinality(grp.sids)
        AND NOT EXISTS (SELECT 1 FROM kl WHERE kl.sid = ANY(grp.sids) AND NOT (kl.kid = ANY(grp.kids))) $q$ USING p_bank LOOP
    -- my own entry: another person checks it
    EXECUTE 'SELECT count(*) FROM public.lwb_payment_claims c WHERE c.id = ANY($1) AND c.created_by = auth.uid()' INTO v_n USING g.kids;
    CONTINUE WHEN v_n > 0;
    -- count once: a possible double entry is never confirmed by itself
    CONTINUE WHEN EXISTS (SELECT 1 FROM unnest(g.kids) x(id) WHERE public.lwb_payment_claim_twice(x.id) <> '[]'::jsonb);
    -- an entry Accounts already made may be the money of one of these lines: then a person decides
    CONTINUE WHEN EXISTS (SELECT 1 FROM unnest(g.sids) x(id) WHERE public.lwb_bank_line_entry_waits(x.id));
    SELECT array_agg(s.id ORDER BY s.txn_date, s.seq, s.id) INTO v_sids FROM public.lwb_bank_stmt_lines s WHERE s.id = ANY(g.sids);
    v_gd := 0; v_ga := 0;
    BEGIN   -- all of the group or none
      FOR i IN 1 .. cardinality(g.kids) LOOP
        SELECT s.id, s.bank_id, s.txn_date INTO v_line FROM public.lwb_bank_stmt_lines s WHERE s.id = v_sids[i];
        -- the ones before in this group are now payments of the same amount: not a double entry (checked above)
        EXECUTE 'SELECT public.lwb_payment_claim_decide($1, true, $2, $3, $4)' INTO r
          USING g.kids[i], v_line.bank_id, 'Found in bank statement ' || to_char(v_line.txn_date, 'DD/MM')
                || CASE WHEN cardinality(g.kids) > 1 THEN ' (' || cardinality(g.kids) || ' of this amount, all found)' ELSE '' END, i > 1;
        SELECT t.id INTO v_pay FROM public.lwb_tally_payments t
        WHERE t.receipt_id = (r->'receipt'->>'receipt_id')::uuid AND t.cancelled_at IS NULL AND t.amount = (r->>'amount')::numeric LIMIT 1;
        IF v_pay IS NOT NULL THEN
          PERFORM public.lwb_bank_reco_apply_do(jsonb_build_array(jsonb_build_object('src', 'PAYMENT', 'id', v_pay, 'lines', jsonb_build_array(v_line.id))));
        END IF;
        v_gd := v_gd + 1; v_ga := v_ga + (r->>'amount')::numeric;
      END LOOP;
      v_done := v_done + v_gd; v_amt := v_amt + v_ga;
    EXCEPTION WHEN others THEN
      v_err := v_err || jsonb_build_array(jsonb_build_object('claims', to_jsonb(g.kids), 'error', SQLERRM));
    END;
  END LOOP;
  -- another mode: tell the one who entered it, once
  FOR h IN SELECT * FROM public.lwb_bank_claim_mode_hints(p_bank) LOOP
    INSERT INTO public.lwb_payment_claim_mode_told(claim_id, line_id) VALUES (h.claim_id, h.line_id) ON CONFLICT (claim_id) DO NOTHING;
    CONTINUE WHEN NOT FOUND;
    EXECUTE 'SELECT c.party, c.amount, c.mode, c.created_by FROM public.lwb_payment_claims c WHERE c.id = $1' INTO v_c USING h.claim_id;
    PERFORM public.lwb_task_notify(v_c.created_by, 'Change the payment mode: ' || v_c.party,
      '₹' || to_char(v_c.amount, 'FM99,99,99,990') || ' is in the bank statement of ' || to_char(h.txn_date, 'DD/MM') || ' as '
        || CASE h.kind WHEN 'UPI' THEN 'UPI' ELSE 'NEFT / RTGS' END || ', but you entered '
        || CASE v_c.mode WHEN 'UPI' THEN 'UPI' ELSE 'NEFT / RTGS' END || '. Open Bank payments and press "Change to '
        || CASE h.kind WHEN 'UPI' THEN 'UPI' ELSE 'NEFT / RTGS' END || '". It is then confirmed by itself.', 'PAYMENT_CLAIM_MODE');
    v_told := v_told + 1;
  END LOOP;
  RETURN jsonb_build_object('done', v_done, 'amount', v_amt, 'errors', v_err, 'mode_told', v_told);
END;
$fn$;

-- Bank payments page: the waiting payments whose money came by another mode (own ones for a Sales Head, all for
-- those who check), with the line.
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_hints()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_check boolean; v jsonb;
BEGIN
  IF to_regclass('public.lwb_payment_claims') IS NULL THEN RETURN '[]'::jsonb; END IF;
  v_check := public.lwb_payment_claim_can('check');
  IF NOT v_check AND NOT public.lwb_payment_claim_can('enter') THEN RAISE EXCEPTION 'Sales Head, Accounts, Cashier or Admin only'; END IF;
  EXECUTE $q$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', h.claim_id, 'mode', h.kind, 'date', h.txn_date, 'bank', b.name, 'text', left(h.narration, 90))), '[]'::jsonb)
    FROM public.lwb_bank_claim_mode_hints(NULL) h
    JOIN public.lwb_payment_claims c ON c.id = h.claim_id
    LEFT JOIN public.lwb_acc_banks b ON b.id = h.bank_id
    WHERE $1 OR c.created_by = auth.uid() $q$ INTO v USING v_check;
  RETURN v;
END;
$fn$;

-- Change the mode of a waiting bank payment (the one who entered it, or those who check). The statement is then
-- checked again at once, so a payment that now fits is confirmed by itself (as the 10-minute check would, by Admin).
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_set_mode(p_id uuid, p_mode text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_mode text := upper(btrim(coalesce(p_mode,''))); c record; v_by text; v_admin uuid; v_old text := current_setting('request.jwt.claim.sub', true);
        v_st text; v_auto jsonb;
BEGIN
  IF to_regclass('public.lwb_payment_claims') IS NULL THEN RAISE EXCEPTION 'Bank payments are not set up'; END IF;
  IF v_mode NOT IN ('UPI','BANK') THEN RAISE EXCEPTION 'Only UPI or NEFT / RTGS'; END IF;
  EXECUTE 'SELECT c.id, c.mode, c.status, c.created_by FROM public.lwb_payment_claims c WHERE c.id = $1 FOR UPDATE' INTO c USING p_id;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Entry not found'; END IF;
  IF c.status <> 'PENDING' THEN RAISE EXCEPTION 'Already checked: this entry is not waiting any more'; END IF;
  IF NOT ((c.created_by = auth.uid() AND public.lwb_payment_claim_can('enter')) OR public.lwb_payment_claim_can('check')) THEN
    RAISE EXCEPTION 'Only the one who entered it, Accounts or the cashier can change the mode';
  END IF;
  IF c.mode = v_mode THEN RETURN jsonb_build_object('mode', v_mode, 'status', 'PENDING'); END IF;
  SELECT coalesce(nullif(btrim(u.full_name),''), 'staff') INTO v_by FROM public.user_profiles u WHERE u.id = auth.uid();
  EXECUTE $q$ UPDATE public.lwb_payment_claims SET mode = $2,
      note = left(concat_ws(' · ', note, 'Mode ' || CASE $3 WHEN 'UPI' THEN 'UPI' ELSE 'NEFT / RTGS' END || ' changed to '
             || CASE $2 WHEN 'UPI' THEN 'UPI' ELSE 'NEFT / RTGS' END || ' by ' || $4), 200)
    WHERE id = $1 $q$ USING p_id, v_mode, c.mode, coalesce(v_by, 'staff');
  SELECT p.id INTO v_admin FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_admin IS NOT NULL THEN
    PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
    BEGIN v_auto := public.lwb_bank_claim_auto_do(NULL); EXCEPTION WHEN others THEN v_auto := jsonb_build_object('error', SQLERRM); END;
    PERFORM set_config('request.jwt.claim.sub', coalesce(v_old, ''), true);
  END IF;
  EXECUTE 'SELECT status FROM public.lwb_payment_claims WHERE id = $1' INTO v_st USING p_id;
  RETURN jsonb_build_object('mode', v_mode, 'status', v_st);
END;
$fn$;

-- Same payment entered twice (Mohit, 28 Dec 2026): before a payment is saved, the same party + amount already in
-- the ERP for that paid day (any mode, by anyone; a payment split over modes counts as its total), or waiting as a
-- bank payment. The page asks "is this a second payment?" first.
CREATE OR REPLACE FUNCTION public.lwb_pay_same_day(p_party text, p_amount numeric, p_date date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_key text; v jsonb;
BEGIN
  IF NOT coalesce(public.lwb_tally_staff() OR public.lwb_acc_cashier(), false)
     AND NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active AND lower(btrim(p.role)) IN ('manager','admin','accounts','cashier')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_date IS NULL OR btrim(coalesce(p_party,'')) = '' THEN RETURN '[]'::jsonb; END IF;
  v_key := public.lwb_party_key(public.lwb_party_parent(p_party));
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.at), '[]'::jsonb) INTO v FROM (
    SELECT jsonb_build_object('what', 'payment', 'mode', string_agg(DISTINCT p.mode, ' + '), 'amount', sum(p.amount),
             'by', max(u.full_name), 'at', min(p.created_at)) AS j, min(p.created_at) AS at
    FROM public.lwb_tally_payments p
    LEFT JOIN public.orders o ON o.id = p.order_id
    LEFT JOIN public.user_profiles u ON u.id = p.created_by
    WHERE p.cancelled_at IS NULL AND p.pay_date = p_date
      AND public.lwb_party_key(public.lwb_party_parent(coalesce(p.party, o.customer_name::text))) = v_key
    GROUP BY coalesce(p.receipt_id, p.id)
    HAVING sum(p.amount) = round(p_amount, 2) OR bool_or(p.amount = round(p_amount, 2))) x;
  IF to_regclass('public.lwb_payment_claims') IS NOT NULL THEN
    EXECUTE $q$
      SELECT $1 || coalesce(jsonb_agg(jsonb_build_object('what', 'waiting', 'mode', c.mode, 'amount', c.amount, 'by', u.full_name, 'at', c.created_at) ORDER BY c.created_at), '[]'::jsonb)
      FROM public.lwb_payment_claims c LEFT JOIN public.user_profiles u ON u.id = c.created_by
      WHERE c.status = 'PENDING' AND c.amount = round($2, 2) AND c.pay_date = $3 AND public.lwb_party_key(c.party) = $4 $q$
      INTO v USING v, p_amount, p_date, v_key;
  END IF;
  RETURN v;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_bank_claim_windows(), public.lwb_bank_line_entry_waits(uuid), public.lwb_payment_claim_twice(uuid),
  public.lwb_bank_claim_mode_hints(bigint), public.lwb_bank_claim_auto_do(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_payment_claim_hints(), public.lwb_payment_claim_set_mode(uuid, text), public.lwb_pay_same_day(text, numeric, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_payment_claim_hints(), public.lwb_payment_claim_set_mode(uuid, text), public.lwb_pay_same_day(text, numeric, date) TO authenticated;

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

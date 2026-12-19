-- LUXURY WRIST BRAND ERP — ACCOUNTS: MISMATCH POPUP + DAILY LEDGER TIE-OUT (19 Dec 2026, Mohit)
--
-- Mohit: on a mismatch Admin and the Sales Head get a popup. Every change must reach the ledger: a return means a
-- credit note in Tally or money back, never "return + full payment".
--
-- 1. Bill amount mismatch popup: when Accounts saves a Tally bill that is not the PO value and presses "save anyway"
--    (row in lwb_bill_mismatches), Admin + Sales Heads get a bell row BILL_AMOUNT_MISMATCH (= popup + sound,
--    erp-notify-popup.js). Same people as the Bill vs payment popup (BILL_TYPE_MISMATCH).
-- 2. New return with no Tally credit note: a return not against a bill only lowers the party balance in the ERP;
--    Tally still shows the full amount until a credit note is made there (or the money is paid back).
--    lwb_party_returns.tally_cn (new column) = the Tally credit note no., or REFUND.
--    lwb_party_return_tally_cn(id, no)  Accounts / Admin write it (Accounts › Returns › "Tally CN?").
--    lwb_party_return_cn_marks()        what is written, for that page.
-- 3. Daily ledger tie-out (task job, LEDGER_TIEOUT, one task per active Accounts user, Admin when none):
--    a. a new return older than 2 days with no Tally credit note / refund written;
--    (A party in advance after a return is not checked here: the party ledger is read per login, not by the job.)
--    Each is a step; the task closes by itself when nothing is left.
-- lwb_task_auto_sync is redefined with all its parts (+ tie-out). Run after lwb_acc_late_task_setup.sql.
-- Nothing is deleted; no amount changes. Safe to run again.

BEGIN;

-- 1. popup on a bill amount mismatch ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_bill_mismatch_popup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE o record; v_by text;
BEGIN
  IF abs(coalesce(NEW.diff, 0)) < 1 THEN RETURN NEW; END IF;
  SELECT x.order_no, x.customer_name INTO o FROM public.orders x WHERE x.id = NEW.order_id;
  SELECT coalesce(nullif(btrim(u.full_name),''), 'Accounts') INTO v_by FROM public.user_profiles u WHERE u.id = NEW.noted_by;
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
  SELECT p.id,
         left('⚠ Bill ₹' || to_char(abs(NEW.diff), 'FM99,99,99,990') || CASE WHEN NEW.diff < 0 THEN ' short' ELSE ' extra' END
              || ' vs PO: ' || coalesce(o.order_no, ''), 200),
         left(concat_ws(' · ', o.customer_name, 'Tally bill ₹' || to_char(NEW.bill_amount, 'FM99,99,99,990'),
              CASE NEW.basis WHEN 'PO' THEN 'PO value' WHEN 'CHANGE' THEN 'after PO change' ELSE 'loaded value' END || ' ₹' || to_char(NEW.expected, 'FM99,99,99,990'),
              'saved anyway by ' || coalesce(v_by, 'Accounts')), 600),
         'BILL_AMOUNT_MISMATCH', NEW.order_id
  FROM public.user_profiles p
  WHERE p.active = true AND lower(btrim(p.role)) IN ('admin','manager') AND p.id IS DISTINCT FROM NEW.noted_by;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_bill_mismatch_popup ON public.lwb_bill_mismatches;
CREATE TRIGGER lwb_bill_mismatch_popup AFTER INSERT ON public.lwb_bill_mismatches
  FOR EACH ROW EXECUTE FUNCTION public.lwb_bill_mismatch_popup();

-- 2. Tally credit note no. / REFUND on a new return ------------------------------------------------------
ALTER TABLE public.lwb_party_returns ADD COLUMN IF NOT EXISTS tally_cn text;
ALTER TABLE public.lwb_party_returns ADD COLUMN IF NOT EXISTS tally_cn_by uuid;
ALTER TABLE public.lwb_party_returns ADD COLUMN IF NOT EXISTS tally_cn_at timestamptz;

CREATE OR REPLACE FUNCTION public.lwb_party_return_tally_cn(p_id uuid, p_no text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_no text := nullif(left(btrim(coalesce(p_no,'')), 40), '');
BEGIN
  IF NOT public.lwb_tally_staff() THEN RAISE EXCEPTION 'Active Admin / Accounts role required.'; END IF;
  IF v_no IS NOT NULL AND upper(v_no) = 'REFUND' THEN v_no := 'REFUND'; END IF;
  UPDATE public.lwb_party_returns SET tally_cn = v_no, tally_cn_by = CASE WHEN v_no IS NULL THEN NULL ELSE auth.uid() END,
    tally_cn_at = CASE WHEN v_no IS NULL THEN NULL ELSE now() END
  WHERE id = p_id AND cancelled_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found (or cancelled).'; END IF;
  RETURN jsonb_build_object('id', p_id, 'tally_cn', v_no);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_party_return_cn_marks()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_tally_staff() THEN RAISE EXCEPTION 'Active Admin / Accounts role required.'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'tally_cn', r.tally_cn, 'at', r.tally_cn_at,
      'by', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = r.tally_cn_by)))
    FROM public.lwb_party_returns r WHERE r.tally_cn IS NOT NULL), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_return_tally_cn(uuid, text), public.lwb_party_return_cn_marks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_return_tally_cn(uuid, text), public.lwb_party_return_cn_marks() TO authenticated;

-- 3. daily ledger tie-out task -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_acc_tieout_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_today date := public.lwb_task_today();
  v_owners uuid[]; u uuid; v_n int; v_steps jsonb; v_res text; v_out jsonb := '{}'::jsonb;
BEGIN
  SELECT array_agg(p.id ORDER BY p.full_name) INTO v_owners FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'accounts';
  IF v_owners IS NULL THEN
    SELECT array_agg(x.id) INTO v_owners FROM (SELECT p.id FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
      ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1) x;
  END IF;
  IF v_owners IS NULL THEN RETURN jsonb_build_object('skipped', true); END IF;

  CREATE TEMP TABLE IF NOT EXISTS lwb_acc_tie (txt text, ord date);
  DELETE FROM pg_temp.lwb_acc_tie;
  -- a. new return (not against a bill) older than 2 days, no Tally credit note / refund written
  INSERT INTO pg_temp.lwb_acc_tie(txt, ord)
  SELECT left('↩ ' || r.return_no || ' · ' || r.party || ' · ₹' || to_char(r.amount, 'FM99,99,99,990')
              || ' · ' || to_char(r.return_date, 'DD/MM') || ' · make the credit note in Tally (or refund)', 150), r.return_date
  FROM public.lwb_party_returns r
  WHERE r.cancelled_at IS NULL AND r.order_id IS NULL AND r.note_id IS NULL AND r.tally_cn IS NULL
    AND r.return_date <= v_today - 2;
  SELECT count(*) INTO v_n FROM pg_temp.lwb_acc_tie;
  SELECT coalesce(jsonb_agg(jsonb_build_object('t', s.txt, 'd', false) ORDER BY s.ord), '[]'::jsonb) INTO v_steps
  FROM (SELECT * FROM pg_temp.lwb_acc_tie ORDER BY ord LIMIT 40) s;
  FOREACH u IN ARRAY v_owners LOOP
    IF v_n > 0 THEN
      v_res := public.lwb_task_auto_put('LEDGER_TIEOUT', u, '📒 Ledger check: ' || v_n || ' return' || CASE WHEN v_n = 1 THEN '' ELSE 's' END || ' not settled',
        'A return must end in a credit note in Tally or money back, never return + full payment. Make the credit note in Tally and write its number in '
          || 'Accounts › Returns › "Tally CN?" (or REFUND). A row leaves this list by itself.',
        v_today, 'party-billing.html?tab=ret&m=bills', jsonb_build_object('n', v_n), v_steps, true);
    ELSE
      v_res := public.lwb_task_auto_put('LEDGER_TIEOUT', u, NULL, NULL, NULL, NULL, NULL, NULL, false);
    END IF;
    v_out := jsonb_set(v_out, ARRAY[v_res], to_jsonb(coalesce((v_out->>v_res)::int, 0) + 1));
  END LOOP;
  FOR u IN SELECT x.assigned_to FROM public.lwb_tasks x WHERE x.auto_key = 'LEDGER_TIEOUT' AND x.status IN ('OPEN','IN_PROGRESS')
    AND NOT (x.assigned_to = ANY (v_owners)) LOOP
    PERFORM public.lwb_task_auto_put('LEDGER_TIEOUT', u, NULL, NULL, NULL, NULL, NULL, NULL, false);
  END LOOP;
  RETURN v_out || jsonb_build_object('rows', v_n);
END;
$fn$;

-- The 10-minute task job: approvals + outstanding + purchase check + ECRS confirm + Accounts late + ledger tie-out.
CREATE OR REPLACE FUNCTION public.lwb_task_auto_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE a jsonb; b jsonb; c jsonb; d jsonb; e jsonb; f jsonb; r jsonb;
BEGIN
  BEGIN a := public.lwb_task_appr_sync(); EXCEPTION WHEN others THEN a := jsonb_build_object('error', SQLERRM); END;
  BEGIN b := public.lwb_task_os_sync(); EXCEPTION WHEN others THEN b := jsonb_build_object('error', SQLERRM); END;
  BEGIN c := public.lwb_task_pcheck_sync(); EXCEPTION WHEN others THEN c := jsonb_build_object('error', SQLERRM); END;
  BEGIN d := public.lwb_task_ecrs_confirm_sync(); EXCEPTION WHEN others THEN d := jsonb_build_object('error', SQLERRM); END;
  BEGIN e := public.lwb_task_acc_late_sync(); EXCEPTION WHEN others THEN e := jsonb_build_object('error', SQLERRM); END;
  BEGIN f := public.lwb_task_acc_tieout_sync(); EXCEPTION WHEN others THEN f := jsonb_build_object('error', SQLERRM); END;
  r := jsonb_build_object('approvals', a, 'outstanding', b, 'purchase_check', c, 'ecrs_confirm', d, 'accounts_late', e, 'ledger_tieout', f);
  INSERT INTO public.lwb_task_auto_run(id, last_at, last_result) VALUES (1, now(), r)
  ON CONFLICT (id) DO UPDATE SET last_at = now(), last_result = EXCLUDED.last_result;
  RETURN r;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_task_acc_tieout_sync(), public.lwb_task_auto_sync(), public.lwb_bill_mismatch_popup() FROM PUBLIC, anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

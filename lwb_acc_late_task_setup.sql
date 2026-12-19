-- LUXURY WRIST BRAND ERP — ACCOUNTS: LATE STEP -> TASK (19 Dec 2026, Mohit)
--
-- Mohit: every Accounts module works in steps like a PO; a step that waits too long becomes a Task.
-- The bank side already has its tasks (BANK_UPLOAD, BANK_SUSPENSE, BANK_NOT_FOUND, BANK_MATCH_OK, APPR_bank).
-- This file adds the two that were missing, to every active Accounts user (no Accounts user = Admin):
--   BILL_LATE : PO loaded more than 24 hours ago and still no Tally bill    -> "🧾 Bills to make, late: N"
--   CHQ_LATE  : cheque in hand 2+ days after its date, or deposited 3+ days ago and not cleared -> "📝 Cheques late: N"
-- Every PO / cheque is a step (oldest first, 40 at most). A PO leaves the list when its bill is saved, a cheque
-- when it is deposited / cleared / bounced; the task is done by itself when nothing is left.
-- Runs inside the 10-minute task job (lwb_task_auto_sync, redefined below with all its earlier parts).
-- NOTE: lwb_purchase_check_late_task_setup.sql / lwb_ecrs_* also define lwb_task_auto_sync(); run this file after them.
-- Tasks only: nothing is billed, deposited or changed. Safe to run again.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_task_acc_late_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_today date := public.lwb_task_today();
  v_out jsonb := '{}'::jsonb;
  v_owners uuid[];
  u uuid; m record; v_res text; v_n int; v_amt numeric; v_steps jsonb;
BEGIN
  SELECT array_agg(p.id ORDER BY p.full_name) INTO v_owners FROM public.user_profiles p
  WHERE p.active AND lower(btrim(p.role)) = 'accounts';
  IF v_owners IS NULL THEN
    SELECT array_agg(x.id) INTO v_owners FROM (SELECT p.id FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
      ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1) x;
  END IF;
  IF v_owners IS NULL THEN RETURN jsonb_build_object('skipped', true); END IF;

  CREATE TEMP TABLE IF NOT EXISTS lwb_acc_late (k text, txt text, amt numeric, ord timestamptz);
  DELETE FROM pg_temp.lwb_acc_late;

  -- BILL_LATE: loaded > 24 h ago (last 60 days), no Tally bill
  INSERT INTO pg_temp.lwb_acc_late(k, txt, amt, ord)
  SELECT 'BILL_LATE',
         left(coalesce('PO ' || nullif(btrim(o.order_no),''), 'PO') || coalesce(' · ' || nullif(btrim(o.customer_name),''), '')
              || ' · loaded ' || to_char(d.lc AT TIME ZONE 'Asia/Kolkata', 'DD/MM')
              || ' · ' || greatest(1, v_today - (d.lc AT TIME ZONE 'Asia/Kolkata')::date) || ' d', 150),
         0, d.lc
  FROM public.orders o
  JOIN LATERAL (SELECT max(a.loading_completed_at) AS lc FROM public.dispatch_assignments a WHERE a.order_id = o.id) d ON true
  WHERE lower(btrim(o.status)) = 'loaded'
    AND d.lc IS NOT NULL AND d.lc < now() - interval '24 hours' AND d.lc > now() - interval '60 days'
    AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id);

  -- CHQ_LATE: in hand after the cheque date / deposited 3+ days ago, not cleared
  INSERT INTO pg_temp.lwb_acc_late(k, txt, amt, ord)
  SELECT 'CHQ_LATE',
         left(coalesce(nullif(btrim(r.party),''), 'Cheque') || coalesce(' · No ' || nullif(btrim(r.cheque_no),''), '')
              || ' · ₹' || to_char(r.amount, 'FM99,99,99,990')
              || CASE WHEN r.status = 'IN_HAND' THEN ' · dated ' || to_char(r.cheque_date, 'DD/MM') || ' · deposit it'
                      ELSE ' · deposited ' || to_char(r.deposited_on, 'DD/MM') || ' · not cleared' END, 150),
         r.amount, coalesce(r.cheque_date, r.deposited_on)::timestamptz
  FROM public.lwb_acc_cheque_rows() r
  WHERE (r.status = 'IN_HAND' AND r.cheque_date <= v_today - 2)
     OR (r.status = 'DEPOSITED' AND r.deposited_on <= v_today - 3);

  FOR m IN SELECT * FROM (VALUES
      ('BILL_LATE', '🧾 Bills to make, late: ', 'These POs were loaded more than 24 hours ago and have no Tally bill. Make the bill in Tally and save it in Accounts › Bills to make. A PO leaves this list by itself when its bill is saved.', 'party-billing.html?tab=make&m=bills'),
      ('CHQ_LATE', '📝 Cheques late: ', 'Deposit a cheque once its date comes; a deposited cheque should clear in 2-3 days. Open Accounts › Cheques and mark it Deposited / Cleared / Bounced. A cheque leaves this list by itself.', 'accounts-dashboard.html?tab=cheques&m=cheques'))
    AS x(key, title, det, link)
  LOOP
    SELECT count(*), coalesce(sum(amt), 0) INTO v_n, v_amt FROM pg_temp.lwb_acc_late WHERE lwb_acc_late.k = m.key;
    SELECT coalesce(jsonb_agg(jsonb_build_object('t', s.txt, 'd', false) ORDER BY s.ord), '[]'::jsonb) INTO v_steps
    FROM (SELECT l.txt, l.ord FROM pg_temp.lwb_acc_late l WHERE l.k = m.key ORDER BY l.ord LIMIT 40) s;
    FOREACH u IN ARRAY v_owners LOOP
      IF v_n > 0 THEN
        v_res := public.lwb_task_auto_put(m.key, u, m.title || v_n || CASE WHEN v_amt > 0 THEN ' · ₹' || to_char(v_amt, 'FM99,99,99,990') ELSE '' END,
          m.det, v_today, m.link, jsonb_build_object('n', v_n), v_steps, true);
      ELSE
        v_res := public.lwb_task_auto_put(m.key, u, NULL, NULL, NULL, NULL, NULL, NULL, false);
      END IF;
      v_out := jsonb_set(v_out, ARRAY[m.key || ':' || v_res], to_jsonb(coalesce((v_out->>(m.key || ':' || v_res))::int, 0) + 1));
    END LOOP;
  END LOOP;
  -- an old owner (no longer Accounts) keeps no open task
  FOR u IN SELECT x.assigned_to FROM public.lwb_tasks x WHERE x.auto_key IN ('BILL_LATE','CHQ_LATE') AND x.status IN ('OPEN','IN_PROGRESS')
    AND NOT (x.assigned_to = ANY (v_owners)) LOOP
    PERFORM public.lwb_task_auto_put('BILL_LATE', u, NULL, NULL, NULL, NULL, NULL, NULL, false);
    PERFORM public.lwb_task_auto_put('CHQ_LATE', u, NULL, NULL, NULL, NULL, NULL, NULL, false);
  END LOOP;
  RETURN v_out || jsonb_build_object('bills', (SELECT count(*) FROM pg_temp.lwb_acc_late WHERE k = 'BILL_LATE'),
                                     'cheques', (SELECT count(*) FROM pg_temp.lwb_acc_late WHERE k = 'CHQ_LATE'));
END;
$fn$;

-- The 10-minute task job: approvals + outstanding + late purchase checks + ECRS confirm + Accounts late steps.
CREATE OR REPLACE FUNCTION public.lwb_task_auto_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE a jsonb; b jsonb; c jsonb; d jsonb; e jsonb; r jsonb;
BEGIN
  BEGIN a := public.lwb_task_appr_sync(); EXCEPTION WHEN others THEN a := jsonb_build_object('error', SQLERRM); END;
  BEGIN b := public.lwb_task_os_sync(); EXCEPTION WHEN others THEN b := jsonb_build_object('error', SQLERRM); END;
  BEGIN c := public.lwb_task_pcheck_sync(); EXCEPTION WHEN others THEN c := jsonb_build_object('error', SQLERRM); END;
  BEGIN d := public.lwb_task_ecrs_confirm_sync(); EXCEPTION WHEN others THEN d := jsonb_build_object('error', SQLERRM); END;
  BEGIN e := public.lwb_task_acc_late_sync(); EXCEPTION WHEN others THEN e := jsonb_build_object('error', SQLERRM); END;
  r := jsonb_build_object('approvals', a, 'outstanding', b, 'purchase_check', c, 'ecrs_confirm', d, 'accounts_late', e);
  INSERT INTO public.lwb_task_auto_run(id, last_at, last_result) VALUES (1, now(), r)
  ON CONFLICT (id) DO UPDATE SET last_at = now(), last_result = EXCLUDED.last_result;
  RETURN r;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_task_acc_late_sync(), public.lwb_task_auto_sync() FROM PUBLIC, anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- LUXURY WRIST BRAND ERP — Money lock fixes from the bug check (16 Dec 2026).
--
-- 1. Payment edit "Send to Admin" for locked payments that have no cash change.
--    Before: lwb_receipt_edit_check said needs_admin only when the CASH part changed. A UPI / bank
--    payment entered on an earlier day, or confirmed in the bank, showed 🔒 and "Send to Admin", but
--    pressing it tried a direct save, which the lock (lwb_money_lock_payment) refused, and nothing
--    reached Admin. Same for a non-cash line of a mixed payment entered on an earlier day.
--    After: needs_admin is also true when the payment is locked, its amounts / modes / date really
--    change, and it was entered on an earlier day or is confirmed in the bank. Then Accounts gets
--    "Send to Admin" (lwb_receipt_edit_ask) and Admin's direct change still works as before.
--    A remark / reference-only change stays free, as the lock allows it.
-- 2. Cash book entry made today with an earlier date (back-dated) could not be corrected even the
--    same day: lwb_money_lock_entry also locked on entry_date < today. Rule C of
--    lwb_money_lock_setup.sql is "entered on an earlier day", so only created_at decides now.
--    Closed days stay locked as before (separate day-close check).
--
-- NOTE: lwb_receipt_past_edit_setup.sql defines lwb_receipt_edit_check and lwb_money_lock_setup.sql
--       defines lwb_money_lock_entry. If either is run again, run this file again after it.
-- No data is changed.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_receipt_edit_check(p_receipt_id uuid, p_date date, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  L jsonb := public.lwb_receipt_lock(p_receipt_id);
  v_new numeric := 0; v_total numeric := 0; v_line jsonb; v_amt numeric; v_delta numeric; v_cash_hit boolean;
  v_adj jsonb; v_left numeric := 0; d jsonb; v_to numeric;
  v_old_set text; v_new_set text; v_changed boolean; v_whole boolean;
BEGIN
  IF NOT (public.lwb_ledger_admin() OR public.lwb_acc_admin()) THEN RAISE EXCEPTION 'Admin / Accounts only'; END IF;
  IF NOT coalesce((L->>'found')::boolean, false) THEN RAISE EXCEPTION 'Payment not found or cancelled'; END IF;
  IF p_lines IS NOT NULL AND jsonb_typeof(p_lines) = 'array' THEN
    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
      BEGIN v_amt := round((v_line->>'amount')::numeric, 2); EXCEPTION WHEN others THEN v_amt := 0; END;
      v_total := v_total + coalesce(v_amt, 0);
      IF upper(btrim(coalesce(v_line->>'mode',''))) = 'CASH' THEN v_new := v_new + coalesce(v_amt, 0); END IF;
    END LOOP;
  END IF;                                           -- p_lines NULL = delete: cash goes to 0
  v_delta := round(v_new - (L->>'cash')::numeric, 2);
  v_cash_hit := v_delta <> 0 OR ((L->>'cash')::numeric > 0 AND p_date IS NOT NULL AND p_date <> (L->>'pay_date')::date);
  -- 16 Dec 2026: a locked payment entered on an earlier day / confirmed in the bank needs Admin for ANY
  -- change of amount, mode or date (lwb_money_lock_payment refuses it otherwise), not only a cash change.
  SELECT string_agg(upper(btrim(p.mode)) || ':' || round(p.amount, 2)::text, ',' ORDER BY upper(btrim(p.mode)), round(p.amount, 2))
    INTO v_old_set FROM public.lwb_tally_payments p WHERE p.receipt_id = p_receipt_id AND p.cancelled_at IS NULL;
  IF p_lines IS NOT NULL AND jsonb_typeof(p_lines) = 'array' THEN
    SELECT string_agg(upper(btrim(coalesce(x->>'mode',''))) || ':' || round(CASE WHEN btrim(coalesce(x->>'amount','')) ~ '^-?[0-9]+(\.[0-9]+)?$' THEN btrim(x->>'amount')::numeric ELSE 0 END, 2)::text, ','
                      ORDER BY upper(btrim(coalesce(x->>'mode',''))), round(CASE WHEN btrim(coalesce(x->>'amount','')) ~ '^-?[0-9]+(\.[0-9]+)?$' THEN btrim(x->>'amount')::numeric ELSE 0 END, 2))
      INTO v_new_set FROM jsonb_array_elements(p_lines) x;
  END IF;
  v_changed := p_lines IS NULL OR v_new_set IS DISTINCT FROM v_old_set
               OR (p_date IS NOT NULL AND p_date <> (L->>'pay_date')::date);
  v_whole := coalesce(L->>'why', '') LIKE 'Confirmed in the bank%'
             OR ((L->>'entered_at')::timestamptz AT TIME ZONE 'Asia/Kolkata')::date < public.lwb_acc_today();
  d := L->'diff';
  IF (L->>'locked')::boolean AND v_delta <> 0 AND L->>'handover_at' IS NOT NULL THEN
    -- the handover after the entry counted the real cash: its difference took the wrong amount in
    IF d IS NOT NULL AND ((v_delta < 0 AND d->>'kind' = 'SHORT') OR (v_delta > 0 AND d->>'kind' = 'EXTRA')) THEN
      v_to := greatest(round((d->>'amount')::numeric - abs(v_delta), 2), 0);
      v_left := round(abs(v_delta) - ((d->>'amount')::numeric - v_to), 2);
      v_adj := jsonb_build_object('diff_id', (d->>'id')::bigint, 'kind', d->>'kind', 'from', (d->>'amount')::numeric, 'to', v_to);
    ELSE
      v_left := abs(v_delta);
    END IF;
  END IF;
  RETURN L || jsonb_build_object('cash_new', v_new, 'total_new', v_total, 'delta', v_delta,
    'needs_admin', (L->>'locked')::boolean AND (v_cash_hit OR (v_whole AND v_changed)), 'adjust', v_adj, 'left', v_left,
    'warn', CASE WHEN v_left > 0 THEN 'Cash book will move by Rs ' || to_char(v_left, 'FM99999999990') ||
      ' that no handover difference explains; the next handover will show it.' END);
END;
$function$;

CREATE OR REPLACE FUNCTION public.lwb_money_lock_entry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF OLD.cancelled_at IS NOT NULL THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF TG_OP = 'UPDATE' AND NEW.amount IS NOT DISTINCT FROM OLD.amount AND NEW.kind IS NOT DISTINCT FROM OLD.kind
     AND NEW.mode IS NOT DISTINCT FROM OLD.mode AND NEW.bank_id IS NOT DISTINCT FROM OLD.bank_id
     AND NEW.entry_date IS NOT DISTINCT FROM OLD.entry_date AND NEW.cancelled_at IS NULL THEN
    RETURN NEW;  -- head / remark / photo only
  END IF;
  IF public.lwb_money_unlocked() THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF public.lwb_money_bank_confirmed('ENTRY', OLD.id) THEN
    RAISE EXCEPTION 'Locked: this entry (₹%, %) is confirmed in the bank. It can not be changed or cancelled. Ask Admin.',
      OLD.amount, to_char(OLD.entry_date, 'DD/MM/YYYY') USING ERRCODE = 'P0001';
  END IF;
  -- Entered on an earlier day (16 Dec 2026: the entry's own date no longer counts, so a back-dated
  -- entry made today can still be corrected today).
  IF (OLD.created_at AT TIME ZONE 'Asia/Kolkata')::date < public.lwb_acc_today() THEN
    RAISE EXCEPTION 'Locked: cash book entry of % can not be changed or cancelled the next day. Ask Admin.',
      to_char(OLD.entry_date, 'DD/MM/YYYY') USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION public.lwb_receipt_edit_check(uuid,date,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_receipt_edit_check(uuid,date,jsonb) TO authenticated;

COMMIT;

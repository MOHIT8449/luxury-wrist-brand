-- LUXURY WRIST BRAND ERP — LOCK BANK-CONFIRMED PAYMENTS AND OLD CASH BOOK ENTRIES
--
-- Runs by itself when merged to main (after lwb_receipt_past_edit_setup.sql, lwb_bank_statement_setup.sql,
-- lwb_accounts_dashboard_setup.sql). Safe to run again. Nothing is dropped.
--
-- Mohit (11 Dec 2026): once a payment is confirmed in the bank it must not change; and a cash book
-- entry made today must not change tomorrow, or the accounts stop matching.
--
-- Rules (checked by the database itself, so no page can go around them):
--   A. Party payment (lwb_tally_payments) confirmed in the bank (bank check VERIFIED or matched /
--      booked from a bank statement line): amount, mode, date, party, brand, PO, cancel and delete
--      are refused for everyone except Admin.
--   B. Party payment entered on an earlier day (any mode): the same, except Admin. Accounts asks
--      Admin with the existing "Send to Admin" (lwb_receipt_edit_ask); lwb_receipt_lock now says
--      locked for these too, so the pages show 🔒 and the ask button.
--   C. Cash book entry (lwb_acc_entries) confirmed in the bank, or entered on an earlier day:
--      amount, kind, mode, bank, date and cancel are refused except Admin. (Closed days stay locked
--      for Admin too until Admin reopens the day, as before.)
--   D. Bank confirmation itself: removing / changing a VERIFIED bank check, or undoing a matched /
--      booked bank statement line = Admin only.
-- System jobs (no login, e.g. cron) are not stopped. Every change stays in the change history.

-- Admin may change a locked entry (Mohit's choice; false = nobody, a mistake is fixed with a new entry).
CREATE OR REPLACE FUNCTION public.lwb_money_lock_admin_ok()
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$ SELECT true $$;

-- Who may change locked money: system (no login) or Admin when allowed.
CREATE OR REPLACE FUNCTION public.lwb_money_unlocked()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT auth.uid() IS NULL OR (public.lwb_money_lock_admin_ok() AND public.lwb_acc_admin());
$$;

CREATE OR REPLACE FUNCTION public.lwb_money_bank_confirmed(p_src text, p_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.lwb_acc_verify v WHERE v.src = p_src AND v.src_id = p_id AND v.status = 'VERIFIED')
      OR EXISTS (SELECT 1 FROM public.lwb_bank_stmt_lines s WHERE s.link_src = p_src AND s.link_id = p_id
                 AND s.status IN ('MATCHED','ASSIGNED'));
$$;

-- A + B
CREATE OR REPLACE FUNCTION public.lwb_money_lock_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE v_old boolean;
BEGIN
  IF OLD.cancelled_at IS NOT NULL THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF TG_OP = 'UPDATE' AND NEW.amount IS NOT DISTINCT FROM OLD.amount AND NEW.mode IS NOT DISTINCT FROM OLD.mode
     AND NEW.pay_date IS NOT DISTINCT FROM OLD.pay_date AND NEW.party IS NOT DISTINCT FROM OLD.party
     AND (NEW.company_id IS NOT DISTINCT FROM OLD.company_id OR OLD.company_id IS NULL) AND NEW.order_id IS NOT DISTINCT FROM OLD.order_id
     AND NEW.receipt_id IS NOT DISTINCT FROM OLD.receipt_id AND NEW.cancelled_at IS NULL THEN
    RETURN NEW;  -- remark / reference only, or a brand given to no-brand money
  END IF;
  IF public.lwb_money_unlocked() THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF OLD.mode <> 'CASH' AND public.lwb_money_bank_confirmed('PAYMENT', OLD.id) THEN
    RAISE EXCEPTION 'Locked: this payment (₹%, %) is confirmed in the bank. It can not be changed or cancelled. Ask Admin.',
      OLD.amount, to_char(OLD.pay_date, 'DD/MM/YYYY') USING ERRCODE = 'P0001';
  END IF;
  v_old := (OLD.created_at AT TIME ZONE 'Asia/Kolkata')::date < public.lwb_acc_today();
  IF v_old THEN
    RAISE EXCEPTION 'Locked: this payment was entered on % and can not be changed now. Use "Send to Admin" to ask Admin.',
      to_char(OLD.created_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY') USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
DROP TRIGGER IF EXISTS lwb_money_lock_payment ON public.lwb_tally_payments;
CREATE TRIGGER lwb_money_lock_payment BEFORE UPDATE OR DELETE ON public.lwb_tally_payments
FOR EACH ROW EXECUTE FUNCTION public.lwb_money_lock_payment();

-- C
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
  IF (OLD.created_at AT TIME ZONE 'Asia/Kolkata')::date < public.lwb_acc_today() OR OLD.entry_date < public.lwb_acc_today() THEN
    RAISE EXCEPTION 'Locked: cash book entry of % can not be changed or cancelled the next day. Ask Admin.',
      to_char(OLD.entry_date, 'DD/MM/YYYY') USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
DROP TRIGGER IF EXISTS lwb_money_lock_entry ON public.lwb_acc_entries;
CREATE TRIGGER lwb_money_lock_entry BEFORE UPDATE OR DELETE ON public.lwb_acc_entries
FOR EACH ROW EXECUTE FUNCTION public.lwb_money_lock_entry();

-- D: a VERIFIED bank check is removed / changed only by Admin.
CREATE OR REPLACE FUNCTION public.lwb_money_lock_verify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF OLD.status = 'VERIFIED' AND NOT public.lwb_money_unlocked()
     AND (TG_OP = 'DELETE' OR NEW.status IS DISTINCT FROM OLD.status OR NEW.bank_id IS DISTINCT FROM OLD.bank_id) THEN
    RAISE EXCEPTION 'Locked: this is already confirmed in the bank. Only Admin can remove the bank check.' USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
DROP TRIGGER IF EXISTS lwb_money_lock_verify ON public.lwb_acc_verify;
CREATE TRIGGER lwb_money_lock_verify BEFORE UPDATE OR DELETE ON public.lwb_acc_verify
FOR EACH ROW EXECUTE FUNCTION public.lwb_money_lock_verify();

REVOKE ALL ON FUNCTION public.lwb_money_lock_admin_ok(), public.lwb_money_unlocked(), public.lwb_money_bank_confirmed(text, uuid),
  public.lwb_money_lock_payment(), public.lwb_money_lock_entry(), public.lwb_money_lock_verify() FROM PUBLIC, anon, authenticated;

-- D: undo of a matched / booked bank statement line = Admin only (patched in place).
DO $$
DECLARE d text;
BEGIN
  IF to_regprocedure('public.lwb_bank_stmt_undo(uuid)') IS NOT NULL THEN
    d := pg_get_functiondef('public.lwb_bank_stmt_undo(uuid)'::regprocedure);
    IF position('lwb_money_unlocked' in d) = 0 THEN
      d := replace(d, $x$IF s.status = 'OPEN' THEN RETURN 'OPEN'; END IF;$x$,
        $x$IF s.status = 'OPEN' THEN RETURN 'OPEN'; END IF;
  IF NOT public.lwb_money_unlocked() THEN RAISE EXCEPTION 'Locked: this bank line is confirmed. Only Admin can undo it.'; END IF;$x$);
      IF position('lwb_money_unlocked' in d) > 0 THEN EXECUTE d; ELSE RAISE WARNING 'lwb_bank_stmt_undo not patched (text changed)'; END IF;
    END IF;
  END IF;
END $$;

-- B: pages read lwb_receipt_lock to show 🔒 and "Send to Admin": a payment entered on an earlier day
-- (any mode) or confirmed in the bank is locked too (cash rules unchanged).
DO $$
DECLARE d text;
BEGIN
  IF to_regprocedure('public.lwb_receipt_lock(uuid)') IS NOT NULL THEN
    d := pg_get_functiondef('public.lwb_receipt_lock(uuid)'::regprocedure);
    IF position('lwb_money_bank_confirmed' in d) = 0 THEN
      d := replace(d, $x$v_why := CASE WHEN v_cash <= 0 THEN NULL$x$,
        $x$v_why := CASE WHEN EXISTS (SELECT 1 FROM public.lwb_tally_payments q WHERE q.receipt_id = p_receipt_id AND q.cancelled_at IS NULL
                                AND q.mode <> 'CASH' AND public.lwb_money_bank_confirmed('PAYMENT', q.id))
                     THEN 'Confirmed in the bank'
                WHEN v_cash <= 0 AND (v_at AT TIME ZONE 'Asia/Kolkata')::date < public.lwb_acc_today()
                     THEN 'Entered on an old day (' || to_char(v_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM') || ')'
                WHEN v_cash <= 0 THEN NULL$x$);
      IF position('lwb_money_bank_confirmed' in d) > 0 THEN EXECUTE d; ELSE RAISE WARNING 'lwb_receipt_lock not patched (text changed)'; END IF;
    END IF;
  END IF;
END $$;

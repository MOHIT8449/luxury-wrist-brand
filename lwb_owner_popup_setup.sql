-- LUXURY WRIST BRAND ERP — Admin chooses which notifications may pop up; cash and expense alerts (Mohit, 29 Dec 2026)
--
--   * Admin got about 266 bells a day, each with a popup, a sound and a phone alert. Now only the kinds he chose pop
--     up: purchase vehicle at the godown, new order, cash in / out, expense, things that need his OK, and money or
--     bill mismatches. Every other bell is still saved and stays in the bell list, without a popup.
--   * He changes it himself: Owner Control > My notifications (lwb_owner_popup_get / lwb_owner_popup_set).
--   * New alerts for Admin: every cash entry (in, out, to bank, from bank, cancelled) and every expense, also cash
--     received from a party. The Admin who made the entry gets none. An alert can never stop the entry.
--   * Other roles: nothing changes.
--
-- Run after lwb_speed_push_skip_setup.sql (it defines lwb_push_enqueue; if that file or lwb_pay_hide_setup.sql is
-- applied again, apply this file after it). No money, order or bill is changed. Safe to run again.

BEGIN;
SET LOCAL lock_timeout = '15s';

-- 1. The kinds. The first row that fits a bell's type is its kind (same patterns in the browser, so keep them simple).
CREATE OR REPLACE FUNCTION public.lwb_owner_popup_groups()
RETURNS TABLE (sort integer, key text, title text, note text, rx text, def boolean)
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  VALUES
  (1, 'purchase', 'Purchase vehicle at the godown', 'A new purchase vehicle came, bill to enter',
      '^(GATE_PURCHASE|GATE_PURCHASE_IN|PURCHASE_ARRIVED)$', true),
  (2, 'order', 'New order', 'New PO and website order', '^(ORDER_NEW|WEB_ORDER)$', true),
  (3, 'cash', 'Cash in and cash out', 'Every cash entry, plus or minus, also to and from the bank',
      '^(ACC_MONEY_IN|ACC_MONEY_OUT|ACC_MONEY_BANK|ACC_MONEY_CANCEL|DELIVERY_COLLECTION)$', true),
  (4, 'expense', 'Expense', 'Diesel, labour, salary, food and every other expense', '^ACC_EXPENSE$', true),
  (5, 'ok', 'Needs your OK', 'Rate, PO change, bank entry, stock, labour',
      '^(RATE_APPROVAL|PO_RATE_APPROVAL|RATE_ASK|BILL_CHANGE_APPROVAL|STOCK_MOVE_PENDING|LABOUR_EXTRA|RECEIPT_EDIT_ASK|HIRED_RATE_VERIFY|ACC_BANK_VERIFY|ACC_CASH_HANDOVER|PAYMENT_CLAIM_NEW|GATE_TABLET|GATE_CASH|LOAD_QTY_CHECK|SKU_NEW)$', true),
  (6, 'mismatch', 'Money or bill does not match', 'Bill against PO or payment, cash difference, purchase damage',
      '^(BILL_TYPE_MISMATCH|BILL_AMOUNT_MISMATCH|ACC_CASH_DIFF|GATE_MISMATCH|GATE_BILL|PURCHASE_DAMAGE|PURCHASE_MISSING)$', true),
  (7, 'bills', 'Bills to make, bills made', 'Tally bills, credit and debit notes', '^(TALLY_|PO_APPROVED_BILL$|BILL_)', false),
  (8, 'delivery', 'Loaded, out, delivered', 'Vehicle loading and delivery',
      '^(VEHICLE_LOADED|ORDER_LOADED|ORDER_DISPATCHED|ORDER_DELIVERED|ORDER_PARTIAL|LOADING_|PO_APPROVED_LOADING)', false),
  (9, 'gps', 'Vehicle GPS and trips', 'Started, reached, back at godown', '^(GPS_|TRIP_)', false),
  (10, 'late', 'Late orders and tasks', 'Delivery or approval late, tasks', '^(ORDER_DELAY_|TASK_)', false),
  (11, 'rest', 'Everything else', 'Returns, parties, documents, gate and other updates', '.', false)
$fn$;
REVOKE ALL ON FUNCTION public.lwb_owner_popup_groups() FROM PUBLIC, anon, authenticated;

-- 2. What the Admin changed (no row = the default above).
CREATE TABLE IF NOT EXISTS public.lwb_owner_popup (
  user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  key text NOT NULL,
  popup boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
ALTER TABLE public.lwb_owner_popup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_owner_popup FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_owner_popup_on(p_user uuid, p_type text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce((
    SELECT coalesce(s.popup, g.def)
    FROM public.lwb_owner_popup_groups() g
    LEFT JOIN public.lwb_owner_popup s ON s.user_id = p_user AND s.key = g.key
    WHERE upper(coalesce(p_type, '')) ~ g.rx ORDER BY g.sort LIMIT 1), true)
$fn$;
REVOKE ALL ON FUNCTION public.lwb_owner_popup_on(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_owner_popup_get()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v jsonb;
BEGIN
  IF public.lwb_active_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Only Admin can see this' USING ERRCODE = '42501'; END IF;
  WITH t AS (
    SELECT upper(n.notification_type) ty, count(*) c FROM public.erp_notifications n
    WHERE n.user_id = auth.uid() AND n.created_at > now() - interval '7 days'
      AND n.notification_type NOT LIKE 'CC\_%' AND n.notification_type <> 'CHAT_MSG'
    GROUP BY 1),
  k AS (
    SELECT (SELECT g.key FROM public.lwb_owner_popup_groups() g WHERE t.ty ~ g.rx ORDER BY g.sort LIMIT 1) AS key, sum(t.c) c
    FROM t GROUP BY 1)
  SELECT jsonb_agg(jsonb_build_object('key', g.key, 'title', g.title, 'note', g.note, 'rx', g.rx,
           'on', coalesce(s.popup, g.def), 'week', coalesce(k.c, 0)) ORDER BY g.sort) INTO v
  FROM public.lwb_owner_popup_groups() g
  LEFT JOIN public.lwb_owner_popup s ON s.user_id = auth.uid() AND s.key = g.key
  LEFT JOIN k ON k.key = g.key;
  RETURN v;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_owner_popup_set(p_key text, p_on boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF public.lwb_active_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Only Admin can change this' USING ERRCODE = '42501'; END IF;
  IF p_on IS NULL OR NOT EXISTS (SELECT 1 FROM public.lwb_owner_popup_groups() g WHERE g.key = p_key) THEN
    RAISE EXCEPTION 'Unknown notification type';
  END IF;
  INSERT INTO public.lwb_owner_popup (user_id, key, popup) VALUES (auth.uid(), p_key, p_on)
  ON CONFLICT (user_id, key) DO UPDATE SET popup = excluded.popup, updated_at = now();
  RETURN p_on;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_owner_popup_get(), public.lwb_owner_popup_set(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_owner_popup_get(), public.lwb_owner_popup_set(text, boolean) TO authenticated;

-- 3. One cash / expense bell for every active Admin except the one who made the entry.
CREATE OR REPLACE FUNCTION public.lwb_owner_money_bell(p_type text, p_title text, p_amount numeric, p_parts text[], p_by uuid, p_ref text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_by text; v_msg text;
BEGIN
  SELECT nullif(btrim(p.full_name), '') INTO v_by FROM public.user_profiles p WHERE p.id = p_by;
  v_msg := '₹' || to_char(coalesce(p_amount, 0), 'FM99,99,99,99,990')
    || coalesce((SELECT string_agg(' · ' || left(btrim(x), 80), '' ORDER BY n) FROM unnest(p_parts) WITH ORDINALITY AS u(x, n)
                 WHERE nullif(btrim(x), '') IS NOT NULL), '')
    || '. By ' || coalesce(v_by, 'ERP');
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, ref_type, ref_id)
  SELECT p.id, p_title, v_msg, p_type, 'lwb_money', p_ref
  FROM public.user_profiles p
  WHERE p.active IS TRUE AND lower(btrim(p.role)) = 'admin' AND p.id IS DISTINCT FROM p_by
    -- one bell per entry, also when it has several lines or is saved again
    AND NOT EXISTS (SELECT 1 FROM public.erp_notifications n
                    WHERE n.ref_type = 'lwb_money' AND n.ref_id = p_ref AND n.user_id = p.id AND n.notification_type = p_type);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_owner_money_bell(text, text, numeric, text[], uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_owner_entry_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_head text; v_mode text := initcap(NEW.mode); v_by uuid := coalesce(auth.uid(), NEW.created_by);
  v_type text; v_title text; v_exp boolean;
BEGIN
  SELECT c.name INTO v_head FROM public.lwb_acc_categories c WHERE c.id = NEW.category_id;
  -- same rule as the Expense Report and Finance Home
  v_exp := NEW.kind = 'OUT' AND coalesce(v_head, '') !~* '^\s*(supplier payment|contra\y.*|asset purchase|gst / tax paid|friend swap|cash difference|damaged cash|party refund)\s*$';
  IF NEW.mode <> 'CASH' THEN
    -- Not cash: only money paid out, and not the many lines of one bank statement upload.
    IF NEW.kind <> 'OUT' THEN RETURN NULL; END IF;
    IF (SELECT count(*) FROM (SELECT 1 FROM public.lwb_acc_entries e WHERE e.created_by = NEW.created_by AND e.mode <> 'CASH'
          AND e.created_at > now() - interval '2 minutes' LIMIT 4) q) > 3 THEN RETURN NULL; END IF;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    v_type := 'ACC_MONEY_CANCEL'; v_title := CASE WHEN v_exp THEN 'Expense cancelled' WHEN NEW.kind = 'IN' THEN 'Cash in cancelled' ELSE 'Cash out cancelled' END;
    v_by := coalesce(auth.uid(), NEW.cancelled_by, NEW.created_by);
  ELSIF v_exp THEN v_type := 'ACC_EXPENSE'; v_title := 'Expense';
  ELSIF NEW.kind = 'IN' THEN v_type := 'ACC_MONEY_IN'; v_title := 'Cash in';
  ELSIF NEW.kind = 'DEPOSIT' THEN v_type := 'ACC_MONEY_BANK'; v_title := 'Cash out: sent to bank';
  ELSIF NEW.kind = 'WITHDRAW' THEN v_type := 'ACC_MONEY_BANK'; v_title := 'Cash in: taken from bank';
  ELSE v_type := 'ACC_MONEY_OUT'; v_title := CASE WHEN NEW.mode = 'CASH' THEN 'Cash out' ELSE 'Paid from bank' END;
  END IF;
  PERFORM public.lwb_owner_money_bell(v_type, v_title, NEW.amount,
    ARRAY[coalesce(initcap(v_head), CASE NEW.kind WHEN 'DEPOSIT' THEN 'Deposit' WHEN 'WITHDRAW' THEN 'Withdrawal' ELSE 'Entry' END),
          NEW.party, v_mode, CASE WHEN TG_OP = 'UPDATE' THEN 'Reason: ' || NEW.cancel_reason ELSE NEW.remark END], v_by, NEW.id::text);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;   -- the entry is always saved
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_owner_entry_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_owner_entry_new ON public.lwb_acc_entries;
CREATE TRIGGER lwb_owner_entry_new AFTER INSERT ON public.lwb_acc_entries
  FOR EACH ROW WHEN (NEW.cancelled_at IS NULL) EXECUTE FUNCTION public.lwb_owner_entry_trg();
DROP TRIGGER IF EXISTS lwb_owner_entry_cancel ON public.lwb_acc_entries;
CREATE TRIGGER lwb_owner_entry_cancel AFTER UPDATE OF cancelled_at ON public.lwb_acc_entries
  FOR EACH ROW WHEN (OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL) EXECUTE FUNCTION public.lwb_owner_entry_trg();

-- Cash received from a party. Runs when the whole receipt is saved, so one receipt = one bell with its full cash.
CREATE OR REPLACE FUNCTION public.lwb_owner_receipt_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_amt numeric; v_ids text[]; v_cancel boolean := TG_OP = 'UPDATE'; v_type text := CASE WHEN TG_OP = 'UPDATE' THEN 'ACC_MONEY_CANCEL' ELSE 'ACC_MONEY_IN' END;
BEGIN
  SELECT sum(p.amount), array_agg(p.id::text ORDER BY p.id) INTO v_amt, v_ids FROM public.lwb_tally_payments p
  WHERE p.receipt_id = NEW.receipt_id AND p.mode = 'CASH' AND (p.cancelled_at IS NOT NULL) = v_cancel;
  IF coalesce(v_amt, 0) <= 0 THEN RETURN NULL; END IF;
  -- the bell carries the id of one cash line (what the cash book shows); the other lines of the receipt add no bell
  IF EXISTS (SELECT 1 FROM public.erp_notifications n WHERE n.ref_type = 'lwb_money' AND n.ref_id = ANY (v_ids) AND n.notification_type = v_type) THEN RETURN NULL; END IF;
  PERFORM public.lwb_owner_money_bell(v_type,
    CASE WHEN v_cancel THEN 'Cash in cancelled' ELSE 'Cash in' END, v_amt,
    ARRAY[coalesce(nullif(btrim(NEW.party), ''), (SELECT o.customer_name FROM public.orders o WHERE o.id = NEW.order_id), 'Party'), 'Party payment', NEW.remark],
    CASE WHEN v_cancel THEN coalesce(auth.uid(), NEW.cancelled_by) ELSE coalesce(auth.uid(), NEW.created_by) END, v_ids[1]);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;   -- the payment is always saved
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_owner_receipt_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_owner_receipt_new ON public.lwb_tally_payments;
CREATE CONSTRAINT TRIGGER lwb_owner_receipt_new AFTER INSERT ON public.lwb_tally_payments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.mode = 'CASH' AND NEW.cancelled_at IS NULL) EXECUTE FUNCTION public.lwb_owner_receipt_trg();
DROP TRIGGER IF EXISTS lwb_owner_receipt_cancel ON public.lwb_tally_payments;
CREATE CONSTRAINT TRIGGER lwb_owner_receipt_cancel AFTER UPDATE ON public.lwb_tally_payments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.mode = 'CASH' AND OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL) EXECUTE FUNCTION public.lwb_owner_receipt_trg();

-- 4. Phone alert: an Admin gets one only for the kinds that may pop up. The rest is as in lwb_speed_push_skip_setup.sql.
CREATE OR REPLACE FUNCTION public.lwb_push_enqueue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.lwb_push_config WHERE id=1 AND enabled AND vapid_public IS NOT NULL) THEN RETURN NEW; END IF;
  IF coalesce(NEW.is_read,false) OR upper(coalesce(NEW.notification_type,'')) LIKE 'CC\_%' ESCAPE '\' THEN RETURN NEW; END IF;
  -- Nobody to send to: no phone with alerts on for this person (the function would only skip it).
  IF NOT EXISTS(SELECT 1 FROM public.lwb_push_subscriptions s
                WHERE s.user_id=NEW.user_id AND s.origin='https://luxurywristbrand.com') THEN RETURN NEW; END IF;
  IF public.lwb_pay_hidden() AND public.lwb_pay_note(NEW.notification_type, NEW.title) THEN RETURN NEW; END IF;
  -- Team chat messages keep their own switch.
  IF NEW.notification_type <> 'CHAT_MSG' AND NOT public.lwb_owner_popup_on(NEW.user_id, NEW.notification_type)
     AND EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.id=NEW.user_id AND lower(btrim(p.role))='admin') THEN RETURN NEW; END IF;
  INSERT INTO public.lwb_push_jobs(notification_id) VALUES(NEW.id::text) ON CONFLICT DO NOTHING;
  PERFORM public.lwb_push_notify(NEW.id::text);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_push_enqueue() FROM PUBLIC, anon, authenticated;

COMMIT;
SELECT 'owner_popup_ready' AS status;

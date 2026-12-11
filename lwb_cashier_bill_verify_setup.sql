-- LUXURY WRIST BRAND ERP — CASHIER MAKES TALLY BILLS, ACCOUNTS VERIFIES (11 Dec 2026)
--
-- Mohit (11 Dec 2026): "Bills to make jo Accounts ko diya tha woh Cashier ko bhi dena hai, kyunki Cashier bhi
-- bill banata hai. Cashier bill banaye tab Accounts ko Verify karne ka option dena hai. Accounts banaye tab
-- koi zarurat nahi."
--
--   1. lwb_tally_invoices: made_by_role, verify_needed, verified_by, verified_at.
--   2. lwb_bill_cashier()  = Cashier login, or today's cashier (Sales Head holding the cash box,
--      lwb_acc_cashier()), who is not Accounts / Admin.
--   3. lwb_save_tally_bills: Cashier may save a Tally bill. A bill saved by Cashier = "to verify" + bell to
--      Accounts / Admin; Cashier can change it only until Accounts verifies it. Accounts changing it = verified.
--      A bill saved by Accounts / Admin needs no verify. lwb_save_tally_invoice lets Cashier in only through
--      lwb_save_tally_bills. The read lists Bills to make needs (bills before loading, invoice no. check,
--      bills to fix, amount mismatch, GST / Cash "made as", Loaded / Delivered marks) let Cashier in too.
--   5. lwb_tally_bill_verify(order ids)  Accounts / Admin mark Cashier bills verified.
--   6. lwb_tally_verify_list(days)       Cashier bills with who made / verified them.
-- Old bills stay as they are (no verify needed). Safe to run again.

BEGIN;

ALTER TABLE public.lwb_tally_invoices
  ADD COLUMN IF NOT EXISTS made_by_role  text,
  ADD COLUMN IF NOT EXISTS verify_needed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verified_by   uuid,
  ADD COLUMN IF NOT EXISTS verified_at   timestamptz;
CREATE INDEX IF NOT EXISTS lwb_tally_invoices_to_verify ON public.lwb_tally_invoices(order_id)
  WHERE verify_needed AND verified_at IS NULL;

CREATE OR REPLACE FUNCTION public.lwb_bill_cashier()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT NOT public.lwb_tally_staff() AND public.lwb_acc_cashier();
$fn$;
REVOKE ALL ON FUNCTION public.lwb_bill_cashier() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_bill_cashier() TO authenticated;

-- ---------- save: Accounts / Admin / Cashier ----------
CREATE OR REPLACE FUNCTION public.lwb_save_tally_invoice(p_order_id uuid, p_invoice_no text, p_invoice_date date, p_note text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_no text := regexp_replace(btrim(coalesce(p_invoice_no,'')), '\s*,\s*', ', ', 'g');
  v_note text := nullif(btrim(coalesce(p_note,'')),'');
  v_order public.orders%ROWTYPE;
  v_old public.lwb_tally_invoices%ROWTYPE;
  v_who text := CASE WHEN public.lwb_bill_cashier() THEN 'Cashier' ELSE 'Accounts' END;
BEGIN
  IF NOT (EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                  AND lower(btrim(p.role)) IN ('accounts','admin'))
          OR (public.lwb_bill_cashier() AND coalesce(current_setting('lwb.cashier_bill', true), '') = '1')) THEN
    RAISE EXCEPTION 'Only active Accounts, Cashier or Admin can enter the Tally invoice number';
  END IF;
  IF v_no = '' THEN RAISE EXCEPTION 'Enter the Tally invoice number'; END IF;
  IF length(v_no) > 200 THEN RAISE EXCEPTION 'Invoice number is too long'; END IF;
  IF p_invoice_date IS NULL OR p_invoice_date > (now() AT TIME ZONE 'Asia/Kolkata')::date + 1 THEN
    RAISE EXCEPTION 'Enter a valid invoice date';
  END IF;
  IF length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  -- From PO approval on: the quantity is fixed, so Accounts may bill before the vehicle is loaded.
  IF NOT public.lwb_po_billable(v_order.status) THEN
    RAISE EXCEPTION 'PO % is not approved yet (status %), so it cannot be billed', v_order.order_no, coalesce(v_order.status,'-');
  END IF;

  SELECT * INTO v_old FROM public.lwb_tally_invoices WHERE order_id = p_order_id FOR UPDATE;
  IF FOUND THEN
    UPDATE public.lwb_tally_invoices
    SET invoice_no = v_no, invoice_date = p_invoice_date, note = v_note, updated_by = auth.uid(), updated_at = now()
    WHERE order_id = p_order_id;
    RETURN 'UPDATED';
  END IF;

  INSERT INTO public.lwb_tally_invoices (order_id, invoice_no, invoice_date, note, entered_by)
  VALUES (p_order_id, v_no, p_invoice_date, v_note, auth.uid());

  UPDATE public.erp_notifications SET is_read = true
  WHERE order_id = p_order_id AND notification_type = 'TALLY_BILL_PENDING' AND is_read = false;

  -- Sales Head / Admin: bill made (the number stays with Accounts)
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
  SELECT p.id, 'Tally Bill Made',
    coalesce(v_order.order_no,'Order') || ' · ' || coalesce(v_order.customer_name,'') || ': ' || v_who || ' made the Tally bill.',
    'TALLY_BILL_DONE', p_order_id
  FROM public.user_profiles p
  WHERE p.active = true AND lower(btrim(p.role)) IN ('manager','admin') AND p.id IS DISTINCT FROM auth.uid();
  RETURN 'SAVED';
END;
$function$;

CREATE OR REPLACE FUNCTION public.lwb_save_tally_bills(p_order_id uuid, p_invoice_date date, p_bills jsonb, p_note text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_party text;
  v_lines jsonb := '[]'::jsonb;
  v_nos text[] := '{}';
  v_seen text[] := '{}';
  v_total numeric := 0;
  v_line jsonb;
  v_firm text;
  v_no text;
  v_amt numeric;
  v_key text;
  v_linked text;
  v_res text;
  v_cash boolean;
  v_old public.lwb_tally_invoices%ROWTYPE;
  v_has_old boolean;
  v_order_no text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Login expired: please log in again';
  END IF;
  v_cash := public.lwb_bill_cashier();
  IF NOT (public.lwb_tally_staff() OR v_cash) THEN
    RAISE EXCEPTION 'Only active Accounts, Cashier or Admin can enter the Tally bill';
  END IF;
  IF p_bills IS NULL OR jsonb_typeof(p_bills) <> 'array' OR jsonb_array_length(p_bills) = 0 THEN
    RAISE EXCEPTION 'Enter at least one Tally bill';
  END IF;
  IF jsonb_array_length(p_bills) > 20 THEN RAISE EXCEPTION 'At most 20 Tally bills for one PO'; END IF;
  SELECT btrim(o.customer_name::text), o.order_no::text INTO v_party, v_order_no FROM public.orders o WHERE o.id = p_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  SELECT * INTO v_old FROM public.lwb_tally_invoices WHERE order_id = p_order_id;
  v_has_old := FOUND;
  -- Cashier changes only his own bill, and only until Accounts verifies it
  IF v_cash AND v_has_old AND NOT (v_old.verify_needed AND v_old.verified_at IS NULL) THEN
    RAISE EXCEPTION 'Bill of % is made or verified by Accounts. Ask Accounts to change it.', coalesce(v_order_no, 'this PO');
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_bills) LOOP
    v_firm := coalesce(nullif(btrim(coalesce(v_line->>'firm','')), ''), v_party);
    v_no := btrim(coalesce(v_line->>'no',''));
    BEGIN
      v_amt := round((v_line->>'amount')::numeric, 2);
    EXCEPTION WHEN others THEN v_amt := NULL;
    END;
    IF v_no = '' THEN RAISE EXCEPTION 'Enter the invoice no. for %', v_firm; END IF;
    IF length(v_no) > 100 OR length(v_firm) > 200 THEN RAISE EXCEPTION 'Invoice no. or firm name is too long'; END IF;
    IF v_amt IS NULL OR v_amt <= 0 OR v_amt > 100000000 THEN RAISE EXCEPTION 'Enter the amount of bill %', v_no; END IF;
    -- each firm has its own bill numbers in Tally, so a number repeats only within the same firm
    IF public.lwb_tally_no_merged(v_no) THEN
      RAISE EXCEPTION 'Bill no. "%" has more than one invoice no. Enter one invoice no. per bill with its own amount (use + Another bill).', v_no;
    END IF;
    v_key := btrim(regexp_replace(upper(v_firm), '[^A-Z0-9]+', ' ', 'g'));
    IF public.lwb_tally_no_key(v_no) = ANY (v_seen) THEN
      RAISE EXCEPTION 'Invoice no. % is entered twice in this PO.', v_no;
    END IF;
    v_seen := v_seen || public.lwb_tally_no_key(v_no);
    -- the same number on another PO (any bill name, same brand, same financial year) is refused by the
    -- trigger lwb_tally_invoice_no_guard on lwb_tally_invoices (was: same bill name, last 400 days)
    -- a name that is linked by hand to ANOTHER main party is refused (one ledger per main party)
    IF v_key <> btrim(regexp_replace(upper(v_party), '[^A-Z0-9]+', ' ', 'g')) THEN
      SELECT m.customer_name INTO v_linked FROM public.lwb_tally_party_map m WHERE m.tally_key = v_key;
      IF FOUND AND v_linked IS NOT NULL
         AND public.lwb_party_key(public.lwb_party_parent(v_linked)) <> public.lwb_party_key(public.lwb_party_parent(v_party)) THEN
        RAISE EXCEPTION 'Bill name % is under party %, not %. Change it in Billing & Outstanding > Party groups first.',
          v_firm, public.lwb_party_parent(v_linked), public.lwb_party_parent(v_party);
      END IF;
    END IF;
    v_nos := v_nos || v_no;
    v_total := v_total + v_amt;
    v_lines := v_lines || jsonb_build_object('firm', v_firm, 'no', v_no, 'amount', v_amt);
  END LOOP;

  IF length(array_to_string(v_nos, ', ')) > 200 THEN RAISE EXCEPTION 'Invoice numbers are too long'; END IF;
  PERFORM set_config('lwb.cashier_bill', CASE WHEN v_cash THEN '1' ELSE '' END, true);
  v_res := public.lwb_save_tally_invoice(p_order_id, array_to_string(v_nos, ', '), p_invoice_date, p_note);
  PERFORM set_config('lwb.cashier_bill', '', true);
  UPDATE public.lwb_tally_invoices SET amount = v_total, bills = v_lines WHERE order_id = p_order_id;
  -- No lwb_tally_party_map row: the bill name lives only on this bill line, under the PO's main party.

  -- Who made it (11 Dec 2026): Cashier bill = to verify by Accounts; Accounts / Admin bill = no verify.
  IF v_cash THEN
    UPDATE public.lwb_tally_invoices
    SET made_by_role = 'cashier', verify_needed = true, verified_at = NULL, verified_by = NULL
    WHERE order_id = p_order_id;
    IF NOT v_has_old THEN
      INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
      SELECT p.id, left('Bill to verify: ' || coalesce(v_order_no, 'PO'), 200),
        left(coalesce(v_party, '') || ': Cashier made the Tally bill ' || array_to_string(v_nos, ', ') ||
             ' (₹' || v_total::text || '). Check it in Accounts > Bills made and tap Verify.', 600),
        'TALLY_BILL_VERIFY', p_order_id
      FROM public.user_profiles p
      WHERE p.active = true AND lower(btrim(p.role)) IN ('accounts','admin') AND p.id IS DISTINCT FROM auth.uid();
    END IF;
  ELSIF NOT v_has_old THEN
    UPDATE public.lwb_tally_invoices
    SET made_by_role = coalesce(public.lwb_bt_role(), 'accounts'), verify_needed = false
    WHERE order_id = p_order_id;
  ELSIF v_old.verify_needed AND v_old.verified_at IS NULL THEN
    -- Accounts / Admin changed a Cashier bill = checked by them
    UPDATE public.lwb_tally_invoices SET verified_at = now(), verified_by = auth.uid() WHERE order_id = p_order_id;
    UPDATE public.erp_notifications SET is_read = true
    WHERE order_id = p_order_id AND notification_type = 'TALLY_BILL_VERIFY' AND is_read = false;
  END IF;
  RETURN v_res;
END;
$function$;

-- The read lists of Bills to make: "Accounts / Admin" check becomes
-- "Accounts / Admin or Cashier". Patched in place so nothing else in them changes.
DO $do$
DECLARE
  f text;
  d text;
BEGIN
  FOREACH f IN ARRAY ARRAY['lwb_bills_before_loading','lwb_tally_no_check',
                           'lwb_tally_no_problems','lwb_bill_mismatch_note','lwb_bill_mismatch_list'] LOOP
    SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname = f LIMIT 1;
    IF d IS NULL THEN RAISE EXCEPTION '% is missing on live', f; END IF;
    IF position('lwb_bill_cashier' IN d) = 0 THEN
      d := replace(d, 'public.lwb_tally_staff()', '(public.lwb_tally_staff() OR public.lwb_bill_cashier())');
      d := replace(d, 'Only active Accounts or Admin', 'Only active Accounts, Cashier or Admin');
      EXECUTE d;
    END IF;
  END LOOP;

  -- GST / Cash "bill made as" on the bill
  SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'lwb_bill_made_as' LIMIT 1;
  IF d IS NOT NULL AND position('lwb_bill_cashier' IN d) = 0 THEN
    EXECUTE replace(d, 'NOT IN (''accounts'',''admin'') THEN', 'NOT IN (''accounts'',''admin'') AND NOT public.lwb_bill_cashier() THEN');
  END IF;

  -- Loaded / Delivered by Admin marks (read only)
  SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'lwb_admin_order_marks' LIMIT 1;
  IF d IS NOT NULL AND position('''cashier''' IN d) = 0 THEN
    EXECUTE replace(d, '''transport'',''accounts'')', '''transport'',''accounts'',''cashier'')');
  END IF;
END
$do$;

-- ---------- verify ----------
CREATE OR REPLACE FUNCTION public.lwb_tally_bill_verify(p_order_ids uuid[])
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Login expired: please log in again'; END IF;
  IF NOT public.lwb_tally_staff() THEN RAISE EXCEPTION 'Only active Accounts or Admin can verify a bill'; END IF;
  IF p_order_ids IS NULL OR cardinality(p_order_ids) = 0 THEN RETURN 0; END IF;
  IF cardinality(p_order_ids) > 500 THEN RAISE EXCEPTION 'At most 500 bills at once'; END IF;
  UPDATE public.lwb_tally_invoices t SET verified_at = now(), verified_by = auth.uid()
  WHERE t.order_id = ANY (p_order_ids) AND t.verify_needed AND t.verified_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  UPDATE public.erp_notifications SET is_read = true
  WHERE order_id = ANY (p_order_ids) AND notification_type = 'TALLY_BILL_VERIFY' AND is_read = false;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_tally_bill_verify(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_tally_bill_verify(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_tally_verify_list(p_days integer DEFAULT 400)
RETURNS TABLE (order_id uuid, made_by text, made_at timestamptz, verified_at timestamptz, verified_by text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT t.order_id,
         (SELECT u.full_name FROM public.user_profiles u WHERE u.id = t.entered_by),
         coalesce(t.updated_at, t.entered_at),
         t.verified_at,
         (SELECT u.full_name FROM public.user_profiles u WHERE u.id = t.verified_by)
  FROM public.lwb_tally_invoices t
  WHERE (public.lwb_tally_staff() OR public.lwb_bill_cashier())
    AND t.verify_needed
    AND (t.verified_at IS NULL
         OR coalesce(t.updated_at, t.entered_at) >= now() - make_interval(days => least(greatest(coalesce(p_days,400),1),800)));
$fn$;
REVOKE ALL ON FUNCTION public.lwb_tally_verify_list(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_tally_verify_list(integer) TO authenticated;


COMMIT;

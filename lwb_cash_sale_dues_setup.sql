-- Cash Sale: every buyer is a separate Retail party in Outstanding (Mohit, 24 Dec 2026)
-- All walk-in POs sit on ONE party (CASH SALE), so one buyer's payment closed another buyer's bill and nobody
-- could see who still owes. Now the money side reads the buyer of the PO: party = "BUYER NAME (mobile)".
--   * orders.customer_name stays CASH SALE (rates, transport, bill, Tally are not touched).
--   * lwb_order_party(customer_name, buyer name, mobile) gives the money party; the live money functions are
--     patched in place to use it, so ledger, outstanding, dues and payments follow the buyer everywhere.
--   * A payment on plain CASH SALE is refused: the buyer must be picked.
--   * Buyer name + 10-digit mobile are checked by the database; a Cash Sale PO can not be loaded without them.
--   * Old CASH SALE receipts go to the buyer of the PO they were paid for (list at the end; Mohit's OK needed).
-- When a proper party is made later, Party groups can put "BUYER NAME (mobile)" under it (nothing new needed).
-- Safe to run again.

BEGIN;

UPDATE public.lwb_customer_master SET party_type = 'RT' WHERE is_cash_sale AND party_type IS DISTINCT FROM 'RT';

CREATE OR REPLACE FUNCTION public.lwb_order_party(p_customer text, p_buyer text, p_mobile text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN p_mobile ~ '^[6-9][0-9]{9}$' AND nullif(btrim(p_buyer), '') IS NOT NULL
                   AND public.lwb_is_cash_sale_party(p_customer)
              THEN btrim(p_buyer) || ' (' || p_mobile || ')' ELSE p_customer END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_order_party(text, text, text) FROM PUBLIC, anon, authenticated;

-- Sales Head who took the buyer's last PO: the "Collect payment" task goes to him.
CREATE OR REPLACE FUNCTION public.lwb_cash_buyer_head(p_party text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT u.id FROM public.orders o JOIN public.user_profiles u ON u.id = o.created_by
  WHERE p_party ~ '\([6-9][0-9]{9}\)$' AND o.cash_buyer_mobile = left(right(p_party, 11), 10)
    AND public.lwb_party_key(public.lwb_party_parent(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile)))
        = public.lwb_party_key(p_party)
    AND u.active AND lower(btrim(u.role)) = 'manager'
  ORDER BY o.order_date DESC LIMIT 1;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_cash_buyer_head(text) FROM PUBLIC, anon, authenticated;

-- Buyer name + mobile: cleaned, checked, compulsory before loading, fixed once money has come on that name.
CREATE OR REPLACE FUNCTION public.lwb_orders_cash_buyer_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_has boolean;
BEGIN
  IF NOT public.lwb_is_cash_sale_party(NEW.customer_name) THEN RETURN NEW; END IF;
  NEW.cash_buyer_name := nullif(btrim(regexp_replace(upper(coalesce(NEW.cash_buyer_name, '')), '[[:space:]()]+', ' ', 'g')), '');
  NEW.cash_buyer_mobile := nullif(regexp_replace(coalesce(NEW.cash_buyer_mobile, ''), '\D', '', 'g'), '');
  v_has := NEW.cash_buyer_name IS NOT NULL OR NEW.cash_buyer_mobile IS NOT NULL;
  IF v_has AND (length(coalesce(NEW.cash_buyer_name, '')) < 2 OR coalesce(NEW.cash_buyer_mobile, '') !~ '^[6-9][0-9]{9}$') THEN
    RAISE EXCEPTION 'Cash Sale: enter the buyer name and 10-digit mobile.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NOT v_has AND auth.uid() IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status
       AND lower(btrim(coalesce(NEW.status, ''))) IN ('loading', 'loaded', 'dispatched', 'delivered', 'invoiced') THEN
      RAISE EXCEPTION 'Cash Sale %: enter the buyer name and mobile before loading.', NEW.order_no;
    END IF;
    IF OLD.cash_buyer_mobile IS NOT NULL
       AND (NEW.cash_buyer_name, NEW.cash_buyer_mobile) IS DISTINCT FROM (OLD.cash_buyer_name, OLD.cash_buyer_mobile)
       AND (EXISTS (SELECT 1 FROM public.lwb_party_allocs a WHERE a.order_id = OLD.id AND a.cancelled_at IS NULL)
            OR EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
                       AND public.lwb_party_key(p.party) = public.lwb_party_key(OLD.cash_buyer_name || ' ' || OLD.cash_buyer_mobile))) THEN
      RAISE EXCEPTION 'Money is already received from % (%). The buyer can not be changed now.', OLD.cash_buyer_name, OLD.cash_buyer_mobile;
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_orders_cash_buyer_guard() FROM PUBLIC, anon, authenticated;
-- names saved before this check: brackets would mix up with the mobile's brackets
UPDATE public.orders SET cash_buyer_name = btrim(regexp_replace(upper(cash_buyer_name), '[[:space:]()]+', ' ', 'g'))
WHERE cash_buyer_name IS DISTINCT FROM btrim(regexp_replace(upper(cash_buyer_name), '[[:space:]()]+', ' ', 'g'));
DROP TRIGGER IF EXISTS trg_lwb_orders_cash_buyer ON public.orders;
CREATE TRIGGER trg_lwb_orders_cash_buyer BEFORE INSERT OR UPDATE OF customer_name, status, cash_buyer_name, cash_buyer_mobile ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.lwb_orders_cash_buyer_guard();

-- Live money functions, patched in place. A function that does not look as expected stops the whole file.
DO $patch$
DECLARE
  v_new text := 'public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile)';
  v_fn text; d text; x record; n int;
BEGIN
  -- 1. party of the PO = the buyer
  FOREACH v_fn IN ARRAY ARRAY['lwb_tally_bill_rows','lwb_party_ledger','lwb_party_bills','lwb_party_ledger_b','lwb_party_apply_b',
    'lwb_party_refit','lwb_party_only_company','lwb_party_known','lwb_party_receive_kasar','lwb_kasar_list','lwb_party_return_form',
    'lwb_party_return_save','lwb_payment_claim_same','lwb_bank_line_party'] LOOP
    n := 0;
    FOR x IN SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = v_fn LOOP
      n := n + 1;
      d := pg_get_functiondef(x.oid);
      CONTINUE WHEN position('lwb_order_party(' IN d) > 0;
      IF d !~ '\mo\.customer_name\M' THEN RAISE EXCEPTION 'lwb_cash_dues: o.customer_name not found in %', v_fn; END IF;
      -- a plain output column keeps its name
      d := regexp_replace(d, '(AS order_no, )o\.customer_name,', '\1' || v_new || ' AS customer_name,', 'g');
      d := regexp_replace(d, '(?<!lwb_order_party\()\mo\.customer_name\M', v_new, 'g');
      EXECUTE d;
    END LOOP;
    IF n <> 1 THEN RAISE EXCEPTION 'lwb_cash_dues: % found % times', v_fn, n; END IF;
  END LOOP;

  -- 2. other single changes: function, text now, text after
  FOR x IN SELECT * FROM (VALUES
    ('lwb_party_receive', $a$IF v_parent = '' THEN RAISE EXCEPTION 'Choose the party'; END IF;$a$,
     $b$IF v_parent = '' THEN RAISE EXCEPTION 'Choose the party'; END IF;
  IF public.lwb_is_cash_sale_party(v_parent) THEN RAISE EXCEPTION 'Cash Sale: pick the buyer (name and mobile), not CASH SALE.'; END IF;$b$),
    ('lwb_payment_claim_save', $a$IF v_party = '' THEN RAISE EXCEPTION 'Choose the party'; END IF;$a$,
     $b$IF v_party = '' THEN RAISE EXCEPTION 'Choose the party'; END IF;
  IF public.lwb_is_cash_sale_party(v_party) THEN RAISE EXCEPTION 'Cash Sale: pick the buyer (name and mobile), not CASH SALE.'; END IF;$b$),
    ('lwb_acc_party_refund', $a$IF coalesce(v_parent,'') = '' THEN RAISE EXCEPTION 'Pick the party'; END IF;$a$,
     $b$IF coalesce(v_parent,'') = '' THEN RAISE EXCEPTION 'Pick the party'; END IF;
  IF public.lwb_is_cash_sale_party(v_parent) THEN RAISE EXCEPTION 'Cash Sale: pick the buyer (name and mobile), not CASH SALE.'; END IF;$b$),
    -- Cash Sale goods taken but not billed yet: shown beside the buyer (never added to the ledger balance)
    ('lwb_sales_outstanding', $a$WHERE r.invoice_no IS NOT NULL;$a$,
     $b$WHERE r.invoice_no IS NOT NULL
     OR public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile) IS DISTINCT FROM o.customer_name;$b$),
    -- party list of the payment popup: the buyers of the last 90 days, not CASH SALE itself
    ('lwb_party_billing', $a$  WITH br AS MATERIALIZED (SELECT * FROM public.lwb_tally_bill_rows(v_days)),$a$,
     $b$  SELECT coalesce(jsonb_agg(z.n), '[]'::jsonb) INTO v_parties FROM (
    SELECT v.n FROM jsonb_array_elements_text(v_parties) v(n) WHERE NOT public.lwb_is_cash_sale_party(v.n)
    UNION
    SELECT public.lwb_party_parent(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile))
    FROM public.orders o
    WHERE o.cash_buyer_mobile IS NOT NULL AND public.lwb_is_cash_sale_party(o.customer_name)
      AND o.order_date > now() - interval '90 days'
      AND lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled', 'rejected')
      AND NOT coalesce(public.lwb_admin_po_blind() AND o.created_by = ANY (public.lwb_admin_po_makers()), false)) z(n);

  WITH br AS MATERIALIZED (SELECT * FROM public.lwb_tally_bill_rows(v_days)),$b$),
    ('lwb_task_os_sync', $a$SET owner = public.lwb_appr_head(p.sm, p.party)$a$,
     $b$SET owner = coalesce(public.lwb_cash_buyer_head(p.party), public.lwb_appr_head(p.sm, p.party))$b$)
  ) t(fn, a, b) LOOP
    SELECT count(*), min(pg_get_functiondef(p.oid)) INTO n, d FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname = x.fn;
    IF n <> 1 THEN RAISE EXCEPTION 'lwb_cash_dues: % found % times', x.fn, n; END IF;
    CONTINUE WHEN position(x.b IN d) > 0;
    IF position(x.a IN d) = 0 THEN RAISE EXCEPTION 'lwb_cash_dues: expected line not found in %', x.fn; END IF;
    EXECUTE replace(d, x.a, x.b);
  END LOOP;
END
$patch$;

-- Old CASH SALE receipts -> buyer of the PO each one was paid for. Same amounts, dates and modes; only the name on the
-- receipt and the bill it closes. Matched by hand: receipt amount = PO amount (one receipt paid two POs of one buyer,
-- one is short by Rs 80). The old split is cancelled, not deleted, and every change is in the change log.
DO $old$
DECLARE r record; v_party text; v_other text; v_due numeric; v_free numeric; v_by uuid;
BEGIN
  CREATE TEMP TABLE lwb_cash_old (rc text, nos text[]) ON COMMIT DROP;
  INSERT INTO lwb_cash_old VALUES
    ('92c12277','{LXY-00652,LXY-00710}'),('90a2c7c8','{LXY-00709}'),('3fbf9ff5','{LXY-00773}'),('3be40683','{LXY-00871}'),
    ('ff4df14d','{LXY-00886}'),('da22820a','{LXY-00902}'),('5aa8535f','{LXY-00959}'),('389b5c3a','{LXY-00982}'),
    ('7d47f90f','{LXY-00985}'),('4a875179','{LXY-01034}'),('518d3457','{LXY-01040}'),('7e061f2e','{LXY-01143}'),
    ('11c02f70','{LXY-01164}'),('78484d9e','{LXY-01156}'),('0af1a359','{LXY-01166}'),('29b15976','{LXY-01199}'),
    ('6221652c','{LXY-01213}'),('341049d7','{LXY-01265}'),('5d89e348','{LXY-01292}'),('25b9e528','{LXY-01276}'),
    ('508d35e4','{LXY-01327}'),('3849d064','{LXY-01341}'),('1e6fffca','{LXY-01371}'),('2b746d86','{LXY-01486}'),
    ('0bfc3f34','{LXY-01518}');

  CREATE TEMP TABLE lwb_cash_go ON COMMIT DROP AS
  SELECT DISTINCT p.receipt_id, m.nos, min(p.created_at) OVER (PARTITION BY p.receipt_id) AS at
  FROM lwb_cash_old m JOIN public.lwb_tally_payments p ON left(p.receipt_id::text, 8) = m.rc
  WHERE p.order_id IS NULL AND p.cancelled_at IS NULL AND public.lwb_is_cash_sale_party(p.party);

  -- name on the receipt; two numbers of one buyer (one receipt for both POs) become one party
  FOR r IN SELECT * FROM lwb_cash_go ORDER BY at LOOP
    SELECT public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile) INTO v_party
    FROM public.orders o WHERE o.order_no = r.nos[1] AND public.lwb_is_cash_sale_party(o.customer_name);
    IF v_party IS NULL OR public.lwb_is_cash_sale_party(v_party) THEN
      RAISE EXCEPTION 'lwb_cash_dues: no buyer on %', r.nos[1];
    END IF;
    IF r.nos[2] IS NOT NULL THEN
      SELECT public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile) INTO v_other
      FROM public.orders o WHERE o.order_no = r.nos[2] AND public.lwb_is_cash_sale_party(o.customer_name);
      IF v_other IS NOT NULL AND public.lwb_party_key(v_other) <> public.lwb_party_key(v_party)
         AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_party_map m WHERE m.tally_key = public.lwb_party_key(v_other)) THEN
        INSERT INTO public.lwb_tally_party_map (tally_key, tally_name, customer_name)
        VALUES (public.lwb_party_key(v_other), v_other, v_party);
      END IF;
    END IF;
    UPDATE public.lwb_tally_payments SET party = public.lwb_party_parent(v_party)
    WHERE receipt_id = r.receipt_id AND cancelled_at IS NULL;
    UPDATE public.lwb_party_allocs a SET cancelled_at = now(), cancelled_by = a.created_by
    WHERE a.receipt_id = r.receipt_id AND a.cancelled_at IS NULL AND a.order_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = a.order_id AND o.order_no = ANY (r.nos));
  END LOOP;

  -- goods return against a PO: same buyer
  UPDATE public.lwb_party_returns pr SET party = public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile)
  FROM public.orders o WHERE o.id = pr.order_id AND public.lwb_is_cash_sale_party(pr.party) AND public.lwb_is_cash_sale_party(o.customer_name);

  -- cash given back on 24/12 for the goods return of LXY-01371 (same amount, entered with it): out of that buyer's receipt only
  FOR r IN SELECT f.id, f.amount, f.created_by, g.receipt_id, public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile) AS buyer
           FROM public.lwb_party_refunds f JOIN lwb_cash_go g ON left(g.receipt_id::text, 8) = '1e6fffca'
           JOIN public.orders o ON o.order_no = 'LXY-01371'
           WHERE left(f.id::text, 8) = '0904d7cf' AND f.cancelled_at IS NULL AND public.lwb_is_cash_sale_party(f.party) LOOP
    UPDATE public.lwb_party_refunds SET party = r.buyer WHERE id = r.id;
    UPDATE public.lwb_party_allocs SET cancelled_at = now(), cancelled_by = r.created_by WHERE refund_id = r.id AND cancelled_at IS NULL;
    INSERT INTO public.lwb_party_allocs (receipt_id, refund_id, amount, created_by) VALUES (r.receipt_id, r.id, r.amount, r.created_by);
  END LOOP;

  -- the bill it closes
  FOR r IN SELECT g.receipt_id, o.id AS order_id FROM lwb_cash_go g CROSS JOIN LATERAL unnest(g.nos) WITH ORDINALITY u(no, i)
           JOIN public.orders o ON o.order_no = u.no AND public.lwb_is_cash_sale_party(o.customer_name)
           JOIN public.lwb_tally_invoices t ON t.order_id = o.id   -- no bill yet = stays the buyer's advance; the bill takes it when made
           ORDER BY g.at, u.i LOOP
    v_due := public.lwb_order_tally_due(r.order_id);
    SELECT sum(p.amount) - coalesce((SELECT sum(a.amount) FROM public.lwb_party_allocs a
                                     WHERE a.receipt_id = r.receipt_id AND a.cancelled_at IS NULL), 0), min(p.created_by::text)::uuid
      INTO v_free, v_by FROM public.lwb_tally_payments p WHERE p.receipt_id = r.receipt_id AND p.cancelled_at IS NULL;
    IF least(v_due, v_free) >= 0.01 THEN
      INSERT INTO public.lwb_party_allocs (receipt_id, order_id, amount, created_by)
      VALUES (r.receipt_id, r.order_id, round(least(v_due, v_free), 2), v_by);
    END IF;
  END LOOP;
END
$old$;

COMMIT;

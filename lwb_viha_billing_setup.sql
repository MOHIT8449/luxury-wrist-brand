-- Viha billing (Mohit, 24 Dec 2026): some parties buy from Luxury but are billed by a second firm, Viha Enterprise.
--   * PO stays one, in the real party's name (rates, grade, salesman, address, stock follow it). orders.billed_by = 'VIHA'
--     moves only the MONEY: in Luxury's books the PO belongs to Viha, at party rate minus the gap per case.
--   * Viha's bill to the party is made by itself when loading is complete (loaded qty, next number). Before that no number
--     is used. PO changed before the goods leave = bill cancelled (number kept) + new bill; after that = credit / debit note.
--   * Viha's books (bills, notes, payments, ledger) are read only by the Viha login: lwb_viha_* functions refuse everyone
--     else, Admin included. The Viha login gets nothing else: lwb_viha_gate runs before every API call.
--   * Money a Viha party pays to Luxury is one entry: Luxury's cash / bank, the party's due to Viha, Viha's due to Luxury.
--   * Outstanding of Viha in Luxury is what the parties owe (party rate) = Luxury bills still due + Viha's margin on them.
--     The margin (gap per case) becomes a claim of Viha in its own ledger (lwb_viha_margin) when the party's money comes,
--     goes down when goods come back, and is paid only when someone chooses to.
-- Nothing changes until the Viha login saves the firm's details and turns billing on (lwb_viha_settings.live).
-- Safe to run again. Later files that make these live functions again must keep the lwb_viha / lwb_bill_gap calls.

BEGIN;

-- ---------- tables (no policies: only the functions below read them) ----------
CREATE TABLE IF NOT EXISTS public.lwb_viha_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  live boolean NOT NULL DEFAULT false,
  live_at timestamptz,
  luxury_party text,                         -- Viha's name in Luxury's Party Master
  gap numeric NOT NULL DEFAULT 5 CHECK (gap >= 0),
  prefix text NOT NULL DEFAULT '',
  next_no bigint CHECK (next_no > 0),        -- last bill number in Tally + 1
  next_note bigint NOT NULL DEFAULT 1,
  seller jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid, updated_at timestamptz);
INSERT INTO public.lwb_viha_settings (id, luxury_party)
SELECT 1, (SELECT min(c.customer_name) FROM public.lwb_customer_master c WHERE c.customer_name ILIKE 'VIHA ENTERPRISE%' HAVING count(*) = 1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.lwb_viha_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_no text NOT NULL UNIQUE, seq bigint NOT NULL,
  bill_date date NOT NULL, order_id uuid NOT NULL, order_no text, party text NOT NULL,
  buyer jsonb NOT NULL DEFAULT '{}'::jsonb, seller jsonb NOT NULL, lines jsonb NOT NULL,
  amount numeric NOT NULL, made_at timestamptz NOT NULL DEFAULT now(),
  printed_at timestamptz, prints integer NOT NULL DEFAULT 0,
  cancelled_at timestamptz, cancel_reason text, cancelled_by uuid);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_viha_bills_one_live ON public.lwb_viha_bills (order_id) WHERE cancelled_at IS NULL;

CREATE TABLE IF NOT EXISTS public.lwb_viha_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  note_no text NOT NULL UNIQUE, kind text NOT NULL CHECK (kind IN ('CREDIT','DEBIT')), note_date date NOT NULL,
  bill_id uuid REFERENCES public.lwb_viha_bills(id), party text NOT NULL, lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  amount numeric NOT NULL CHECK (amount > 0), reason text, auto boolean NOT NULL DEFAULT false,
  made_by uuid, made_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz);

-- money that came straight into Viha's own bank / cash (money received by Luxury is read from Luxury's receipts)
CREATE TABLE IF NOT EXISTS public.lwb_viha_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party text NOT NULL, pay_date date NOT NULL, mode text NOT NULL CHECK (mode IN ('CASH','UPI','BANK','CHEQUE')),
  amount numeric NOT NULL CHECK (amount > 0), ref_no text, remark text,
  made_by uuid, made_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz, cancel_reason text);

-- Viha Margin Ledger: + claim when the party's money is with Luxury, - goods returned, - paid to Viha.
-- receipt_id = the receipt that holds the money (kept out of every bill); NULL = collected by the driver on the PO itself.
CREATE TABLE IF NOT EXISTS public.lwb_viha_margin (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('CLAIM','RETURN','PAID')),
  receipt_id uuid, order_id uuid, refund_id uuid, company_id uuid,
  amount numeric NOT NULL CHECK (amount <> 0), made_at timestamptz NOT NULL DEFAULT now(), made_by uuid DEFAULT auth.uid());
CREATE INDEX IF NOT EXISTS lwb_viha_margin_receipt ON public.lwb_viha_margin (receipt_id);
CREATE INDEX IF NOT EXISTS lwb_viha_margin_order ON public.lwb_viha_margin (order_id);
CREATE INDEX IF NOT EXISTS lwb_viha_margin_refund ON public.lwb_viha_margin (refund_id);

DO $t$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['settings','bills','notes','payments','margin'] LOOP
    EXECUTE format('ALTER TABLE public.lwb_viha_%s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.lwb_viha_%s FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $t$;

ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS billed_by text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS billed_by text;       -- NULL / LUXURY = as always
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS billed_gap numeric;   -- gap per case fixed on the PO
ALTER TABLE public.lwb_tally_payments ADD COLUMN IF NOT EXISTS for_party text;  -- received by Luxury on behalf of Viha, from this party
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lwb_customer_billed_by_ck') THEN
    ALTER TABLE public.lwb_customer_master ADD CONSTRAINT lwb_customer_billed_by_ck CHECK (billed_by IS NULL OR billed_by = 'VIHA');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_billed_by_ck') THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_billed_by_ck CHECK (billed_by IS NULL OR billed_by IN ('VIHA','LUXURY'));
  END IF;
END $c$;

-- ---------- small helpers ----------
CREATE OR REPLACE FUNCTION public.lwb_viha_ok() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT coalesce(public.lwb_active_role() = 'viha', false);
$fn$;
CREATE OR REPLACE FUNCTION public.lwb_viha_live() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT coalesce((SELECT s.live FROM public.lwb_viha_settings s WHERE s.id = 1), false);
$fn$;
-- the party that owes Luxury for a PO: Viha for a Viha PO, else as before (Cash Sale buyer / party)
CREATE OR REPLACE FUNCTION public.lwb_order_party(p_customer text, p_buyer text, p_mobile text, p_billed text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT CASE WHEN p_billed = 'VIHA' THEN coalesce((SELECT s.luxury_party FROM public.lwb_viha_settings s WHERE s.id = 1), p_customer)
              ELSE public.lwb_order_party(p_customer, p_buyer, p_mobile) END;
$fn$;
CREATE OR REPLACE FUNCTION public.lwb_viha_is(p_party text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.lwb_viha_settings s WHERE s.id = 1 AND nullif(btrim(s.luxury_party),'') IS NOT NULL
                 AND public.lwb_party_key(public.lwb_party_parent(p_party)) = public.lwb_party_key(public.lwb_party_parent(s.luxury_party)));
$fn$;
-- Rs per case that Luxury bills below the PO rate (0 for every other PO)
CREATE OR REPLACE FUNCTION public.lwb_bill_gap(p_order uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT coalesce((SELECT o.billed_gap FROM public.orders o WHERE o.id = p_order AND o.billed_by = 'VIHA'), 0);
$fn$;
CREATE OR REPLACE FUNCTION public.lwb_viha_return_gap(p_return uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT coalesce((SELECT round(sum(i.qty_cases) * public.lwb_bill_gap(r.order_id), 2) FROM public.lwb_driver_delivery_returns r
                   JOIN public.lwb_driver_delivery_return_items i ON i.return_id = r.id WHERE r.id = p_return GROUP BY r.order_id), 0);
$fn$;
CREATE OR REPLACE FUNCTION public.lwb_viha_bill_of(p_order uuid) RETURNS public.lwb_viha_bills LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT b.* FROM public.lwb_viha_bills b WHERE b.order_id = p_order AND b.cancelled_at IS NULL;
$fn$;
-- may the vehicle go: Tally bill made, or for a Viha PO the Viha bill printed
CREATE OR REPLACE FUNCTION public.lwb_po_bill_ready(p_order uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.orders o WHERE o.id = p_order AND o.billed_by = 'VIHA')
    THEN EXISTS (SELECT 1 FROM public.lwb_viha_bills b WHERE b.order_id = p_order AND b.cancelled_at IS NULL AND b.printed_at IS NOT NULL)
    ELSE EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = p_order) END;
$fn$;
CREATE OR REPLACE FUNCTION public.lwb_viha_gate_no(p_order uuid, p_no text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.orders o WHERE o.id = p_order AND o.billed_by = 'VIHA')
    THEN CASE WHEN public.lwb_po_bill_ready(p_order) THEN 'Viha bill' END ELSE p_no END;
$fn$;
CREATE OR REPLACE FUNCTION public.lwb_viha_label(p_order uuid, p_party text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.orders o WHERE o.id = p_order AND o.billed_by = 'VIHA')
    THEN 'VIHA ENTERPRISE, for ' || p_party ELSE p_party END;
$fn$;

-- ---------- PO: which firm bills it ----------
CREATE OR REPLACE FUNCTION public.lwb_orders_viha_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_party boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.billed_by IS NOT DISTINCT FROM OLD.billed_by AND NEW.customer_name IS NOT DISTINCT FROM OLD.customer_name
     AND NEW.billed_gap IS NOT DISTINCT FROM OLD.billed_gap THEN RETURN NEW; END IF;
  v_party := EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE c.billed_by = 'VIHA'
                     AND upper(btrim(c.customer_name)) = upper(btrim(coalesce(NEW.customer_name,''))));
  IF TG_OP = 'INSERT' THEN
    IF NOT public.lwb_viha_live() THEN NEW.billed_by := NULL; NEW.billed_gap := NULL; RETURN NEW; END IF;
    -- web / WhatsApp orders have no popup: the party's own setting decides
    NEW.billed_by := coalesce(NEW.billed_by, CASE WHEN v_party THEN 'VIHA' END);
  ELSE
    IF NEW.customer_name IS DISTINCT FROM OLD.customer_name AND NEW.billed_by IS NOT DISTINCT FROM OLD.billed_by THEN
      NEW.billed_by := CASE WHEN v_party AND public.lwb_viha_live() THEN 'VIHA' END;
    END IF;
    IF NEW.billed_by IS DISTINCT FROM OLD.billed_by AND 'VIHA' IN (coalesce(NEW.billed_by,''), coalesce(OLD.billed_by,'')) THEN
      IF NEW.billed_by = 'VIHA' AND NOT public.lwb_viha_live() THEN RAISE EXCEPTION 'Viha billing is not started yet.'; END IF;
      IF EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = NEW.id)
         OR EXISTS (SELECT 1 FROM public.lwb_viha_bills b WHERE b.order_id = NEW.id AND b.cancelled_at IS NULL) THEN
        RAISE EXCEPTION 'The bill of % is already made, so the billing firm cannot be changed.', NEW.order_no;
      END IF;
    END IF;
  END IF;
  IF NEW.billed_by = 'VIHA' THEN
    IF NOT v_party THEN RAISE EXCEPTION '% is not a Viha party. Set "Billed by: Viha" in Party Master first.', NEW.customer_name; END IF;
    NEW.billed_gap := CASE WHEN TG_OP = 'UPDATE' AND OLD.billed_by = 'VIHA' THEN OLD.billed_gap
                           ELSE (SELECT s.gap FROM public.lwb_viha_settings s WHERE s.id = 1) END;
    NEW.bill_type := 'GST';
  ELSE NEW.billed_gap := NULL; END IF;
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS trg_lwb_orders_viha_guard ON public.orders;
CREATE TRIGGER trg_lwb_orders_viha_guard BEFORE INSERT OR UPDATE OF billed_by, billed_gap, customer_name ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.lwb_orders_viha_guard();

-- a rate below the gap would give Viha a bill of zero or less
CREATE OR REPLACE FUNCTION public.lwb_viha_lines(p_order uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('sku', x.sku, 'qty', x.qty, 'rate', x.rate, 'amount', x.amount,
           'hsn', coalesce(m.hsn_code::text, ''), 'gst', coalesce(m.gst_rate::numeric, 0)) ORDER BY x.sku), '[]'::jsonb)
  FROM (SELECT upper(btrim(i.sku_name)) AS sku, sum(i.loaded_qty) AS qty, max(i.rate) AS rate, round(sum(i.loaded_qty * i.rate), 2) AS amount
        FROM public.order_items i WHERE i.order_id = p_order AND coalesce(i.loaded_qty, 0) > 0 GROUP BY 1) x
  LEFT JOIN LATERAL (SELECT s.hsn_code, s.gst_rate FROM public.sku_master s WHERE upper(btrim(s.sku_name)) = x.sku
                     ORDER BY s.is_active DESC NULLS LAST LIMIT 1) m ON true;
$fn$;

-- goods that came back: the driver's approved return or the return entered by Accounts, whichever is more per SKU (never both)
CREATE OR REPLACE FUNCTION public.lwb_viha_returned(p_order uuid) RETURNS TABLE(sku text, qty numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT z.sku, greatest(sum(z.d), sum(z.a)) FROM (
    SELECT upper(btrim(i.sku_name)) AS sku, i.qty_cases AS d, 0::numeric AS a FROM public.lwb_driver_delivery_returns r
      JOIN public.lwb_driver_delivery_return_items i ON i.return_id = r.id WHERE r.order_id = p_order AND r.status = 'APPROVED'
    UNION ALL
    SELECT upper(btrim(i.sku_name)), 0, i.qty_cases FROM public.lwb_party_returns r
      JOIN public.lwb_party_return_items i ON i.return_id = r.id WHERE r.order_id = p_order AND r.cancelled_at IS NULL) z
  GROUP BY z.sku;
$fn$;

-- ---------- Viha bill follows the PO ----------
CREATE OR REPLACE FUNCTION public.lwb_viha_sync(p_order uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  o public.orders%ROWTYPE; s public.lwb_viha_settings%ROWTYPE; b public.lwb_viha_bills%ROWTYPE; c public.lwb_customer_master%ROWTYPE;
  v_st text; v_lines jsonb; v_amt numeric; v_out boolean; v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_kind text; v_note jsonb; v_sum numeric; v_why text;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order;
  IF NOT FOUND OR o.billed_by IS DISTINCT FROM 'VIHA' THEN RETURN 'NOT_VIHA'; END IF;
  -- one bill at a time: numbers never skip or repeat
  SELECT * INTO s FROM public.lwb_viha_settings WHERE id = 1 FOR UPDATE;
  SELECT * INTO b FROM public.lwb_viha_bills x WHERE x.order_id = p_order AND x.cancelled_at IS NULL;
  v_st := lower(btrim(coalesce(o.status::text, '')));
  IF v_st IN ('closed','completed') AND b.id IS NOT NULL THEN v_st := 'delivered'; END IF;
  IF public.lwb_bill_qty_col(v_st) <> 'loaded_qty' THEN
    IF b.id IS NOT NULL THEN
      UPDATE public.lwb_viha_notes SET cancelled_at = now() WHERE bill_id = b.id AND auto AND cancelled_at IS NULL;
      UPDATE public.lwb_viha_bills SET cancelled_at = now(), cancelled_by = auth.uid(),
        cancel_reason = CASE WHEN v_st LIKE 'cancel%' THEN 'PO cancelled' ELSE 'Loading opened again' END WHERE id = b.id;
      RETURN 'CANCELLED';
    END IF;
    RETURN 'NOT_LOADED';
  END IF;
  IF public.lwb_loading_qty_open(p_order) THEN RETURN 'WAIT_QTY_OK'; END IF;
  v_lines := public.lwb_viha_lines(p_order);
  SELECT coalesce(sum((l->>'amount')::numeric), 0) INTO v_amt FROM jsonb_array_elements(v_lines) l;
  v_out := EXISTS (SELECT 1 FROM public.lwb_po_out_delivery d WHERE d.order_id = p_order) OR v_st = 'delivered';

  IF b.id IS NOT NULL AND NOT v_out
     AND (SELECT jsonb_agg(jsonb_build_array(l->>'sku', (l->>'qty')::numeric, (l->>'amount')::numeric) ORDER BY l->>'sku') FROM jsonb_array_elements(b.lines) l)
         IS DISTINCT FROM (SELECT jsonb_agg(jsonb_build_array(l->>'sku', (l->>'qty')::numeric, (l->>'amount')::numeric) ORDER BY l->>'sku') FROM jsonb_array_elements(v_lines) l) THEN
    UPDATE public.lwb_viha_notes SET cancelled_at = now() WHERE bill_id = b.id AND auto AND cancelled_at IS NULL;
    UPDATE public.lwb_viha_bills SET cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = 'PO changed before the goods left' WHERE id = b.id;
    b := NULL;
  END IF;

  IF b.id IS NULL THEN
    IF NOT s.live OR s.next_no IS NULL THEN RETURN 'NOT_LIVE'; END IF;
    IF v_amt <= 0 THEN RETURN 'NO_VALUE'; END IF;
    SELECT * INTO c FROM public.lwb_customer_master m WHERE upper(btrim(m.customer_name)) = upper(btrim(o.customer_name))
    ORDER BY m.is_active DESC NULLS LAST LIMIT 1;
    INSERT INTO public.lwb_viha_bills (bill_no, seq, bill_date, order_id, order_no, party, buyer, seller, lines, amount)
    VALUES (s.prefix || s.next_no, s.next_no, v_today, p_order, o.order_no, btrim(o.customer_name),
            jsonb_build_object('name', btrim(o.customer_name), 'gstin', c.gstin, 'address', c.billing_address, 'city', c.city, 'state', c.state,
                               'pincode', c.pincode, 'mobile', c.mobile),
            s.seller, v_lines, round(v_amt)) RETURNING * INTO b;
    UPDATE public.lwb_viha_settings SET next_no = next_no + 1 WHERE id = 1;
    v_why := 'MADE';
  END IF;

  -- after the goods left: what the bill and its automatic notes say now, against what it should be
  FOR v_kind IN SELECT unnest(ARRAY['CREDIT','DEBIT']) LOOP
    WITH want AS (
      SELECT l->>'sku' AS sku, (l->>'qty')::numeric - coalesce(r.qty, 0) AS qty,
             (l->>'amount')::numeric - round(coalesce(r.qty, 0) * (l->>'rate')::numeric, 2) AS amt, l
      FROM jsonb_array_elements(v_lines) l LEFT JOIN public.lwb_viha_returned(p_order) r ON r.sku = l->>'sku'),
    have AS (
      SELECT y.sku, sum(y.qty) AS qty, sum(y.amt) AS amt, (array_agg(y.l))[1] AS l FROM (
        SELECT l->>'sku' AS sku, (l->>'qty')::numeric AS qty, (l->>'amount')::numeric AS amt, l FROM jsonb_array_elements(b.lines) l
        UNION ALL
        SELECT l->>'sku', (l->>'qty')::numeric * g.s, (l->>'amount')::numeric * g.s, l
        FROM public.lwb_viha_notes n CROSS JOIN LATERAL (SELECT CASE WHEN n.kind = 'CREDIT' THEN -1 ELSE 1 END AS s) g
        CROSS JOIN LATERAL jsonb_array_elements(n.lines) l WHERE n.bill_id = b.id AND n.auto AND n.cancelled_at IS NULL) y GROUP BY y.sku),
    d AS (SELECT coalesce(w.sku, h.sku) AS sku, coalesce(w.qty, 0) - coalesce(h.qty, 0) AS qty, coalesce(w.amt, 0) - coalesce(h.amt, 0) AS amt,
                 coalesce(w.l, h.l) AS l FROM want w FULL JOIN have h ON h.sku = w.sku)
    SELECT jsonb_agg(d.l || jsonb_build_object('qty', abs(d.qty), 'amount', abs(d.amt),
             'rate', CASE WHEN d.qty <> 0 THEN round(abs(d.amt / d.qty), 2) ELSE 0 END) ORDER BY d.sku), sum(abs(d.amt)) INTO v_note, v_sum
    FROM d WHERE CASE WHEN v_kind = 'CREDIT' THEN d.amt <= -0.01 ELSE d.amt >= 0.01 END;
    CONTINUE WHEN v_note IS NULL;
    INSERT INTO public.lwb_viha_notes (note_no, kind, note_date, bill_id, party, lines, amount, reason, auto, made_by)
    SELECT CASE WHEN v_kind = 'CREDIT' THEN 'CN-' ELSE 'DN-' END || x.next_note, v_kind, v_today, b.id, b.party, v_note, round(v_sum, 2),
           CASE WHEN EXISTS (SELECT 1 FROM public.lwb_viha_returned(p_order)) AND v_kind = 'CREDIT' THEN 'Goods returned' ELSE 'Quantity / rate corrected' END, true, auth.uid()
    FROM public.lwb_viha_settings x WHERE x.id = 1;
    UPDATE public.lwb_viha_settings SET next_note = next_note + 1 WHERE id = 1;
    v_why := coalesce(v_why, 'NOTE');
  END LOOP;
  RETURN coalesce(v_why, 'SAME');
END $fn$;

-- at the end of the transaction, when status, loaded qty and the qty check are all saved.
-- Never stops loading or a return: a bill that could not be made shows in the Viha login with "Make bill".
CREATE OR REPLACE FUNCTION public.lwb_viha_sync_trg() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE j jsonb := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END); v_id uuid;
BEGIN
  v_id := CASE WHEN TG_TABLE_NAME = 'orders' THEN j->>'id' ELSE j->>'order_id' END::uuid;
  IF v_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = v_id AND o.billed_by = 'VIHA') THEN RETURN NULL; END IF;
  BEGIN
    PERFORM public.lwb_viha_sync(v_id);
    IF public.lwb_viha_margin_fit(v_id) THEN
      PERFORM public.lwb_viha_apply(public.lwb_party_parent((SELECT s.luxury_party FROM public.lwb_viha_settings s WHERE s.id = 1)), public.lwb_order_company(v_id));
    END IF;
  EXCEPTION WHEN others THEN RAISE WARNING 'lwb_viha_sync %: %', v_id, SQLERRM; END;
  RETURN NULL;
END $fn$;
DO $g$ DECLARE x record; BEGIN
  FOR x IN SELECT * FROM (VALUES ('orders','UPDATE OF status'), ('order_items','INSERT OR DELETE OR UPDATE OF loaded_qty, rate, sku_name'),
    ('lwb_loading_qty_checks','INSERT OR UPDATE OF status'), ('lwb_party_returns','INSERT OR DELETE OR UPDATE OF cancelled_at'),
    ('lwb_driver_delivery_returns','INSERT OR UPDATE OF status, total_return_amount'), ('lwb_tally_invoices','INSERT OR UPDATE OF amount'),
    ('lwb_tally_notes','INSERT OR UPDATE OF amount, cancelled_at'), ('lwb_delivery_reports','INSERT OR UPDATE OF cash_reported, payment_status'),
    ('lwb_tally_payments','INSERT OR UPDATE OF cancelled_at')) v(t, ev) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS zz_lwb_viha_sync ON public.%I', x.t);
    EXECUTE format('CREATE CONSTRAINT TRIGGER zz_lwb_viha_sync AFTER %s ON public.%I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.lwb_viha_sync_trg()', x.ev, x.t);
  END LOOP;
END $g$;

-- PO change asked by Accounts / Sales Head: Luxury's bill moves by the Viha rate, not the party rate
CREATE OR REPLACE FUNCTION public.lwb_bill_change_viha() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_gap numeric := public.lwb_bill_gap(NEW.order_id); v_q numeric; v_d numeric;
BEGIN
  IF v_gap = 0 THEN RETURN NEW; END IF;
  SELECT coalesce(sum(CASE WHEN NEW.qty_col = 'loaded_qty' THEN coalesce(i.loaded_qty, 0) ELSE coalesce(i.approved_qty, i.ordered_qty, 0) END), 0)
    INTO v_q FROM public.order_items i WHERE i.order_id = NEW.order_id;
  SELECT coalesce(sum((l->>'qty')::numeric - (l->>'qty_old')::numeric), 0) INTO v_d FROM jsonb_array_elements(NEW.lines) l;
  NEW.old_value := round(NEW.old_value - v_gap * v_q, 2);
  NEW.new_value := round(NEW.new_value - v_gap * (v_q + v_d), 2);
  NEW.diff := NEW.new_value - NEW.old_value;
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS trg_lwb_bill_change_viha ON public.lwb_bill_changes;
CREATE TRIGGER trg_lwb_bill_change_viha BEFORE INSERT ON public.lwb_bill_changes FOR EACH ROW EXECUTE FUNCTION public.lwb_bill_change_viha();

-- ---------- money: a Viha party pays Luxury ----------
CREATE OR REPLACE FUNCTION public.lwb_viha_payment_for() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF NEW.order_id IS NULL AND NEW.for_party IS NULL AND public.lwb_viha_is(NEW.party) THEN
    -- a line added to an old receipt keeps its party
    NEW.for_party := coalesce(nullif(current_setting('lwb.viha_for', true), ''),
      (SELECT p.for_party FROM public.lwb_tally_payments p WHERE p.receipt_id = NEW.receipt_id AND p.for_party IS NOT NULL LIMIT 1));
  END IF;
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS trg_lwb_viha_payment_for ON public.lwb_tally_payments;
CREATE TRIGGER trg_lwb_viha_payment_for BEFORE INSERT ON public.lwb_tally_payments FOR EACH ROW EXECUTE FUNCTION public.lwb_viha_payment_for();

-- rows that count: a cancelled receipt takes its claim with it, money already paid to Viha always counts
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_rows() RETURNS SETOF public.lwb_viha_margin LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT m.* FROM public.lwb_viha_margin m WHERE m.kind = 'PAID' OR m.receipt_id IS NULL
    OR EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.receipt_id = m.receipt_id AND p.cancelled_at IS NULL);
$fn$;
-- whole margin of a PO (loaded less returned)
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_full(p_order uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT round(public.lwb_bill_gap(p_order) * greatest(0,
           coalesce((SELECT sum(i.loaded_qty) FROM public.order_items i WHERE i.order_id = p_order), 0)
         - coalesce((SELECT sum(r.qty) FROM public.lwb_viha_returned(p_order) r), 0)), 2);
$fn$;
-- margin the party has not paid yet
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_left(p_order uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT greatest(0, public.lwb_viha_margin_full(p_order)
    - coalesce((SELECT sum(m.amount) FROM public.lwb_viha_margin m WHERE m.order_id = p_order AND m.kind <> 'PAID'
                AND (m.receipt_id IS NULL OR EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.receipt_id = m.receipt_id AND p.cancelled_at IS NULL))), 0));
$fn$;
-- margin inside the Outstanding: none once Viha itself has paid Luxury's bill (the party paid Viha, which kept its margin)
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_due(p_order uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT CASE WHEN coalesce(public.lwb_order_tally_due(p_order), 0) <= 0.5 AND EXISTS (SELECT 1 FROM public.lwb_party_allocs a
      WHERE a.order_id = p_order AND a.cancelled_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.receipt_id = a.receipt_id AND p.for_party IS NOT NULL))
    THEN 0 ELSE public.lwb_viha_margin_left(p_order) END;
$fn$;

-- one PO: claim out of money the driver / counter took on the PO itself, and less claim when goods came back.
-- Returns true when money of a receipt became free again.
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_fit(p_order uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_full numeric; v_direct numeric; v_have numeric; v_over numeric; v_take numeric; v_co uuid; r record; v_freed boolean := false;
BEGIN
  IF public.lwb_order_tally_due(p_order) IS NULL THEN RETURN false; END IF;
  v_freed := public.lwb_party_trim_over(p_order) > 0;
  v_full := public.lwb_viha_margin_full(p_order);
  v_direct := least(v_full, greatest(0, -public.lwb_order_tally_due(p_order)));
  v_co := public.lwb_order_company(p_order);
  SELECT coalesce(sum(m.amount), 0) INTO v_have FROM public.lwb_viha_margin m WHERE m.order_id = p_order AND m.receipt_id IS NULL AND m.kind <> 'PAID';
  IF abs(v_direct - v_have) >= 0.01 THEN
    INSERT INTO public.lwb_viha_margin (kind, order_id, company_id, amount)
    VALUES (CASE WHEN v_direct > v_have THEN 'CLAIM' ELSE 'RETURN' END, p_order, v_co, round(v_direct - v_have, 2));
  END IF;
  SELECT coalesce(sum(m.amount), 0) + v_direct - v_full INTO v_over FROM public.lwb_viha_margin m
  WHERE m.order_id = p_order AND m.receipt_id IS NOT NULL AND m.kind <> 'PAID'
    AND EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.receipt_id = m.receipt_id AND p.cancelled_at IS NULL);
  FOR r IN SELECT m.receipt_id, sum(m.amount) AS amt FROM public.lwb_viha_margin m WHERE m.order_id = p_order AND m.receipt_id IS NOT NULL AND m.kind <> 'PAID'
             AND EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.receipt_id = m.receipt_id AND p.cancelled_at IS NULL)
           GROUP BY m.receipt_id HAVING sum(m.amount) > 0 ORDER BY max(m.id) DESC LOOP
    EXIT WHEN v_over < 0.01;
    v_take := least(r.amt, v_over);
    INSERT INTO public.lwb_viha_margin (kind, receipt_id, order_id, company_id, amount) VALUES ('RETURN', r.receipt_id, p_order, v_co, -round(v_take, 2));
    v_over := v_over - v_take; v_freed := true;
  END LOOP;
  RETURN v_freed;
END $fn$;

-- free money of Viha's receipts -> bills. Money of one party closes only that party's POs: Luxury's bill first, its margin last.
CREATE OR REPLACE FUNCTION public.lwb_viha_apply(p_parent text, p_company uuid) RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE r record; b record; v_left numeric; v_take numeric; v_sum numeric := 0;
  v_first text := coalesce(current_setting('lwb.viha_first', true), '');   -- POs picked in the payment popup
BEGIN
  IF p_company IS NULL THEN RETURN 0; END IF;
  FOR r IN SELECT f.receipt_id, f.free, (SELECT max(p.for_party) FROM public.lwb_tally_payments p WHERE p.receipt_id = f.receipt_id AND p.cancelled_at IS NULL) AS fp,
                  (SELECT (array_agg(p.created_by))[1] FROM public.lwb_tally_payments p WHERE p.receipt_id = f.receipt_id) AS by_id
           FROM public.lwb_party_receipt_free_b(p_parent, p_company) f WHERE f.free > 0.004 LOOP
    v_left := r.free;
    FOR b IN SELECT t.order_id FROM public.lwb_tally_invoices t JOIN public.orders o ON o.id = t.order_id
             WHERE t.amount IS NOT NULL AND public.lwb_order_company(t.order_id) = p_company
               AND (o.billed_by = 'VIHA' OR public.lwb_viha_is(o.customer_name))
               AND (r.fp IS NULL OR (o.billed_by = 'VIHA' AND public.lwb_party_key(o.customer_name) = public.lwb_party_key(r.fp)))
             ORDER BY position(t.order_id::text IN v_first) = 0, t.invoice_date, t.entered_at, o.order_no LOOP
      EXIT WHEN v_left < 0.01;
      v_take := least(v_left, greatest(coalesce(public.lwb_order_tally_due(b.order_id), 0), 0));
      IF v_take >= 0.01 THEN
        INSERT INTO public.lwb_party_allocs (receipt_id, order_id, amount, created_by) VALUES (r.receipt_id, b.order_id, round(v_take, 2), coalesce(auth.uid(), r.by_id));
        v_left := v_left - v_take; v_sum := v_sum + v_take;
      END IF;
      IF r.fp IS NOT NULL AND v_left >= 0.01 THEN
        v_take := least(v_left, public.lwb_viha_margin_due(b.order_id));
        IF v_take >= 0.01 THEN
          INSERT INTO public.lwb_viha_margin (kind, receipt_id, order_id, company_id, amount) VALUES ('CLAIM', r.receipt_id, b.order_id, p_company, round(v_take, 2));
          v_left := v_left - v_take;
        END IF;
      END IF;
    END LOOP;
  END LOOP;
  RETURN round(v_sum, 2);
END $fn$;

-- Party payment in Luxury with a Viha party picked: "received by Luxury on behalf of Viha Enterprise"
CREATE OR REPLACE FUNCTION public.lwb_viha_receive(p_for text, p_pay_date date, p_lines jsonb, p_remark text DEFAULT NULL,
  p_company_id uuid DEFAULT NULL, p_first uuid[] DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_for text; v_res jsonb;
BEGIN
  IF NOT public.lwb_viha_live() THEN RAISE EXCEPTION 'Viha billing is not started yet.'; END IF;
  SELECT btrim(c.customer_name) INTO v_for FROM public.lwb_customer_master c
  WHERE c.billed_by = 'VIHA' AND upper(btrim(c.customer_name)) = upper(btrim(coalesce(p_for, ''))) LIMIT 1;
  IF v_for IS NULL THEN RAISE EXCEPTION '% is not a Viha party.', p_for; END IF;
  PERFORM set_config('lwb.viha_for', v_for, true);
  PERFORM set_config('lwb.viha_first', coalesce(array_to_string(p_first, ','), ''), true);
  v_res := public.lwb_party_receive((SELECT s.luxury_party FROM public.lwb_viha_settings s WHERE s.id = 1), p_pay_date, p_lines, NULL, p_remark, p_company_id);
  PERFORM set_config('lwb.viha_for', '', true), set_config('lwb.viha_first', '', true);
  RETURN v_res || jsonb_build_object('for_party', v_for, 'margin',
    (SELECT coalesce(sum(m.amount), 0) FROM public.lwb_viha_margin m WHERE m.receipt_id = (v_res->>'receipt_id')::uuid));
END $fn$;

CREATE OR REPLACE FUNCTION public.lwb_viha_money_can(p_write boolean) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF p_write AND NOT public.lwb_tally_staff() THEN RAISE EXCEPTION 'Only active Accounts or Admin can change this'; END IF;
  IF NOT (public.lwb_outstanding_viewer() OR public.lwb_tally_staff()) THEN RAISE EXCEPTION 'Admin / Accounts / Sales Head only.'; END IF;
  IF public.lwb_pay_hidden() THEN RAISE EXCEPTION 'Not found'; END IF;
END $fn$;

-- a Viha receipt entered another way (bank statement, bank payment): say which party's money it was (NULL = Viha's own)
CREATE OR REPLACE FUNCTION public.lwb_viha_receipt_for(p_receipt uuid, p_for text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_for text; v_party text; v_co uuid;
BEGIN
  PERFORM public.lwb_viha_money_can(true);
  SELECT min(p.party), (array_agg(p.company_id))[1] INTO v_party, v_co FROM public.lwb_tally_payments p
  WHERE p.receipt_id = p_receipt AND p.order_id IS NULL AND p.cancelled_at IS NULL;
  IF v_party IS NULL OR NOT public.lwb_viha_is(v_party) THEN RAISE EXCEPTION 'This is not a live receipt of Viha.'; END IF;
  IF nullif(btrim(coalesce(p_for, '')), '') IS NOT NULL THEN
    SELECT btrim(c.customer_name) INTO v_for FROM public.lwb_customer_master c WHERE c.billed_by = 'VIHA' AND upper(btrim(c.customer_name)) = upper(btrim(p_for)) LIMIT 1;
    IF v_for IS NULL THEN RAISE EXCEPTION '% is not a Viha party.', p_for; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_viha_margin m WHERE m.receipt_id = p_receipt AND m.kind = 'PAID') THEN
    RAISE EXCEPTION 'The margin of this receipt is already paid to Viha.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_party|' || public.lwb_party_key(public.lwb_party_parent(v_party))));
  UPDATE public.lwb_tally_payments SET for_party = v_for WHERE receipt_id = p_receipt AND cancelled_at IS NULL;
  UPDATE public.lwb_party_allocs SET cancelled_at = now(), cancelled_by = auth.uid() WHERE receipt_id = p_receipt AND order_id IS NOT NULL AND cancelled_at IS NULL;
  DELETE FROM public.lwb_viha_margin WHERE receipt_id = p_receipt;
  PERFORM public.lwb_viha_apply(public.lwb_party_parent(v_party), v_co);
END $fn$;

-- "Pay to Viha" in the Margin Ledger: one Cash Out entry (head Party refund), out of the claim only.
-- p = the entry as on Cash Out: amount, mode, bank_id, date, ref, remark + company_id (brand)
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_pay(p jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_party text; v_co uuid := nullif(p->>'company_id', '')::uuid; v_amt numeric := round(coalesce(nullif(p->>'amount', '')::numeric, 0), 2);
  v_claim numeric; v_id uuid; v_ref uuid; e public.lwb_acc_entries%ROWTYPE; r record; v_take numeric; v_head bigint;
BEGIN
  PERFORM public.lwb_viha_money_can(true);
  SELECT public.lwb_party_parent(s.luxury_party) INTO v_party FROM public.lwb_viha_settings s WHERE s.id = 1;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_party|' || public.lwb_party_key(v_party)));
  SELECT coalesce(sum(m.amount), 0) INTO v_claim FROM public.lwb_viha_margin_rows() m WHERE m.company_id = v_co;
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Enter the amount'; END IF;
  IF v_amt > v_claim + 0.004 THEN RAISE EXCEPTION 'Only Rs % of margin can be paid to Viha now.', v_claim; END IF;
  SELECT c.id INTO v_head FROM public.lwb_acc_categories c WHERE c.kind = 'OUT' AND lower(btrim(c.name)) = 'party refund' LIMIT 1;
  v_id := public.lwb_acc_add_entry5((p - 'company_id') || jsonb_build_object('kind', 'OUT', 'category_id', v_head, 'party', v_party,
            'remark', btrim('Viha margin. ' || coalesce(p->>'remark', ''))));
  SELECT * INTO e FROM public.lwb_acc_entries x WHERE x.id = v_id;
  INSERT INTO public.lwb_party_refunds (acc_entry_id, party, company_id, refund_date, amount, mode, ref_no, remark, created_by)
  VALUES (v_id, v_party, v_co, e.entry_date, e.amount, e.mode, e.ref_no, e.remark, auth.uid()) RETURNING id INTO v_ref;
  FOR r IN SELECT m.receipt_id, sum(m.amount) AS amt FROM public.lwb_viha_margin_rows() m WHERE m.company_id = v_co GROUP BY m.receipt_id HAVING sum(m.amount) > 0 ORDER BY min(m.id) LOOP
    EXIT WHEN v_amt < 0.01;
    v_take := least(v_amt, r.amt);
    INSERT INTO public.lwb_viha_margin (kind, receipt_id, refund_id, company_id, amount) VALUES ('PAID', r.receipt_id, v_ref, v_co, -v_take);
    IF r.receipt_id IS NOT NULL THEN
      INSERT INTO public.lwb_party_allocs (receipt_id, order_id, refund_id, amount, created_by) VALUES (r.receipt_id, NULL, v_ref, v_take, auth.uid());
    END IF;
    v_amt := v_amt - v_take;
  END LOOP;
  RETURN v_id;
END $fn$;
-- the Cash Out entry is cancelled -> the claim is open again; its amount cannot be changed in place
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_refund() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.lwb_viha_margin m WHERE m.refund_id = NEW.id) THEN RETURN NEW; END IF;
  IF NEW.cancelled_at IS NOT NULL THEN DELETE FROM public.lwb_viha_margin WHERE refund_id = NEW.id;
  ELSIF NEW.amount IS DISTINCT FROM OLD.amount THEN RAISE EXCEPTION 'This is margin paid to Viha. Cancel the entry and pay again.'; END IF;
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS trg_lwb_viha_margin_refund ON public.lwb_party_refunds;
CREATE TRIGGER trg_lwb_viha_margin_refund AFTER UPDATE ON public.lwb_party_refunds FOR EACH ROW EXECUTE FUNCTION public.lwb_viha_margin_refund();

-- Luxury > Outstanding > Viha: party-wise, what each party owes = Luxury bill due + Viha margin, and the Margin Ledger. No Viha bill, no due of the party to Viha.
CREATE OR REPLACE FUNCTION public.lwb_viha_split() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_party text; v_since timestamptz; v jsonb;
BEGIN
  PERFORM public.lwb_viha_money_can(false);
  SELECT public.lwb_party_parent(s.luxury_party), s.live_at INTO v_party, v_since FROM public.lwb_viha_settings s WHERE s.id = 1;
  WITH o AS MATERIALIZED (
    SELECT x.id, x.order_no, btrim(x.customer_name) AS party, x.billed_by, x.order_date::date AS d, lower(btrim(coalesce(x.status::text,''))) AS st
    FROM public.orders x WHERE x.billed_by = 'VIHA' OR public.lwb_party_key(x.customer_name) = public.lwb_party_key(v_party)
  ), b AS MATERIALIZED (
    SELECT o.*, t.invoice_no, t.invoice_date, t.amount, public.lwb_order_tally_due(o.id) AS due,
           CASE WHEN o.billed_by = 'VIHA' THEN public.lwb_viha_margin_due(o.id) ELSE 0 END AS mdue, CASE WHEN o.billed_by = 'VIHA' THEN public.lwb_viha_margin_full(o.id) ELSE 0 END AS mfull,
           CASE WHEN o.billed_by = 'VIHA' THEN o.party ELSE v_party END AS grp
    FROM o JOIN public.lwb_tally_invoices t ON t.order_id = o.id WHERE t.amount IS NOT NULL AND o.st NOT IN ('cancelled','canceled','rejected')
  ), p AS (
    SELECT p.receipt_id, max(p.for_party) AS fp, min(p.pay_date) AS d, string_agg(DISTINCT p.mode, ' + ') AS mode, sum(p.amount) AS amt, min(p.created_at) AS at
    FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL AND public.lwb_viha_is(p.party) GROUP BY p.receipt_id
  ), g AS MATERIALIZED (SELECT * FROM public.lwb_viha_margin_rows()
  ), h AS (
    SELECT g.receipt_id, sum(g.amount) AS amt FROM g WHERE g.receipt_id IS NOT NULL GROUP BY 1
  ), f AS (
    SELECT p.*, coalesce(h.amt, 0) AS held, round(p.amt - coalesce(h.amt, 0)
             - coalesce((SELECT sum(a.amount) FROM public.lwb_party_allocs a WHERE a.receipt_id = p.receipt_id AND a.cancelled_at IS NULL), 0), 2) AS free
    FROM p LEFT JOIN h ON h.receipt_id = p.receipt_id)
  SELECT jsonb_build_object('party', v_party, 'live', public.lwb_viha_live(),
    'parties', (SELECT coalesce(jsonb_agg(z ORDER BY (z->>'due')::numeric DESC), '[]'::jsonb) FROM (
      SELECT jsonb_build_object('party', b.grp, 'own', b.grp = v_party AND bool_and(b.billed_by IS DISTINCT FROM 'VIHA'), 'due', sum(greatest(b.due, 0) + b.mdue), 'bill_due', sum(greatest(b.due, 0)), 'margin_due', sum(b.mdue),
        'open', count(*) FILTER (WHERE greatest(b.due, 0) + b.mdue > 0.5),
        'rows', (jsonb_agg(jsonb_build_object('order_id', b.id, 'order_no', b.order_no, 'invoice_no', b.invoice_no, 'date', b.invoice_date, 'bill', b.amount, 'margin', b.mfull, 'amount', b.amount + b.mfull, 'bill_due', greatest(b.due, 0), 'margin_due', b.mdue, 'due', greatest(b.due, 0) + b.mdue,
          'paid', (SELECT coalesce(jsonb_agg(jsonb_build_object('date', y.d, 'mode', y.m, 'amount', y.a) ORDER BY y.d), '[]'::jsonb) FROM (
              SELECT f.d, f.mode AS m, sum(a.amount) AS a FROM (SELECT x.receipt_id, x.amount FROM public.lwb_party_allocs x WHERE x.order_id = b.id AND x.cancelled_at IS NULL
                UNION ALL SELECT g.receipt_id, g.amount FROM g WHERE g.order_id = b.id AND g.receipt_id IS NOT NULL AND g.kind <> 'PAID') a JOIN f ON f.receipt_id = a.receipt_id GROUP BY f.receipt_id, f.d, f.mode
              UNION ALL SELECT q.pay_date, q.mode, q.amount FROM public.lwb_tally_payments q WHERE q.order_id = b.id AND q.cancelled_at IS NULL
              UNION ALL SELECT (r.reported_at AT TIME ZONE 'Asia/Kolkata')::date, 'DRIVER', r.cash_reported FROM public.lwb_delivery_reports r
                WHERE r.order_id = b.id AND r.cash_reported > 0 AND coalesce(r.payment_status,'') <> 'REJECTED'
              UNION ALL SELECT n.note_date, n.kind || ' NOTE', CASE WHEN n.kind = 'CREDIT' THEN n.amount ELSE -n.amount END FROM public.lwb_tally_notes n
                WHERE n.order_id = b.id AND n.cancelled_at IS NULL) y)) ORDER BY b.invoice_date DESC, b.order_no DESC))) AS z
      FROM b GROUP BY b.grp) g),
    'due', (SELECT coalesce(sum(greatest(b.due, 0) + b.mdue), 0) FROM b), 'bill_due', (SELECT coalesce(sum(greatest(b.due, 0)), 0) FROM b),
    'margin_due', (SELECT coalesce(sum(b.mdue), 0) FROM b), 'claim', (SELECT coalesce(sum(g.amount), 0) FROM g),
    'brands', (SELECT coalesce(jsonb_agg(jsonb_build_object('company_id', y.co, 'name', (SELECT c.name FROM public.lwb_companies c WHERE c.id = y.co), 'claim', y.claim, 'held', y.held, 'margin_due', y.md)), '[]'::jsonb)
               FROM (SELECT z.co, sum(z.claim) AS claim, sum(z.held) AS held, sum(z.md) AS md FROM (
                       SELECT g.company_id AS co, g.amount AS claim, CASE WHEN g.receipt_id IS NOT NULL THEN g.amount ELSE 0 END AS held, 0 AS md FROM g
                       UNION ALL SELECT public.lwb_order_company(b.id), 0, 0, b.mdue FROM b WHERE b.mdue > 0) z GROUP BY z.co) y),
    'ledger', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', g.kind, 'at', g.made_at, 'amount', g.amount, 'order_no', o.order_no, 'party', o.party) ORDER BY g.id), '[]'::jsonb) FROM g LEFT JOIN o ON o.id = g.order_id),
    'advance', (SELECT coalesce(jsonb_agg(jsonb_build_object('for', a.fp, 'amount', a.s)), '[]'::jsonb) FROM (SELECT f.fp, sum(f.free) s FROM f GROUP BY f.fp HAVING sum(f.free) > 0.5) a),
    'opening', (SELECT coalesce(sum(ob.amount), 0) FROM public.lwb_party_opening_balances ob WHERE public.lwb_viha_is(ob.customer_name)),
    'to_bill', (SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'party', o.party, 'date', o.d, 'amount', n.net) ORDER BY o.d), '[]'::jsonb)
                FROM o CROSS JOIN LATERAL public.lwb_order_bill_numbers(o.id) n(gross, approved_return, pending_return, net)
                WHERE o.billed_by = 'VIHA' AND public.lwb_bill_qty_col(o.st) = 'loaded_qty' AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id)),
    'unnamed', (SELECT coalesce(jsonb_agg(jsonb_build_object('receipt_id', f.receipt_id, 'date', f.d, 'mode', f.mode, 'amount', f.amt) ORDER BY f.d DESC), '[]'::jsonb)
                FROM f WHERE f.fp IS NULL AND v_since IS NOT NULL AND f.at >= v_since),
    'banks', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) ORDER BY k.name), '[]'::jsonb) FROM public.lwb_acc_banks k WHERE k.active),
    'names', (SELECT coalesce(jsonb_agg(btrim(c.customer_name) ORDER BY c.customer_name), '[]'::jsonb) FROM public.lwb_customer_master c WHERE c.billed_by = 'VIHA' AND c.is_active))
  INTO v;
  RETURN v;
END $fn$;

-- PO form / payment popup / Party Master: who is a Viha party (names only)
CREATE OR REPLACE FUNCTION public.lwb_viha_parties() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF coalesce(public.lwb_active_role(), 'viha') IN ('viha','driver') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN jsonb_build_object('live', public.lwb_viha_live(), 'party', (SELECT s.luxury_party FROM public.lwb_viha_settings s WHERE s.id = 1),
    'gap', (SELECT s.gap FROM public.lwb_viha_settings s WHERE s.id = 1),
    'parties', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', btrim(c.customer_name), 'city', c.city) ORDER BY c.customer_name), '[]'::jsonb)
                FROM public.lwb_customer_master c WHERE c.billed_by = 'VIHA' AND c.is_active AND public.lwb_party_visible(c.id)));
END $fn$;
-- PO form, "No, Luxury bill" / "through Viha": the choice for one PO, until its bill is made
CREATE OR REPLACE FUNCTION public.lwb_viha_order_set(p_order uuid, p_viha boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF NOT (coalesce(public.lwb_active_role(), '') IN ('admin','manager','accounts')
          OR (coalesce(public.lwb_active_role(), '') = 'sales' AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = p_order AND o.created_by = auth.uid()))) THEN
    RAISE EXCEPTION 'Not allowed'; END IF;
  UPDATE public.orders SET billed_by = CASE WHEN p_viha THEN 'VIHA' ELSE 'LUXURY' END WHERE id = p_order;
  IF NOT FOUND THEN RAISE EXCEPTION 'PO not found'; END IF;
END $fn$;
CREATE OR REPLACE FUNCTION public.lwb_viha_party_set(p_party uuid, p_on boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE c public.lwb_customer_master%ROWTYPE;
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Only Admin can choose the billing firm of a party'; END IF;
  SELECT * INTO c FROM public.lwb_customer_master WHERE id = p_party FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Party not found'; END IF;
  IF p_on AND (c.is_cash_sale OR public.lwb_viha_is(c.customer_name)) THEN RAISE EXCEPTION '% cannot be billed by Viha.', c.customer_name; END IF;
  UPDATE public.lwb_customer_master SET billed_by = CASE WHEN p_on THEN 'VIHA' END WHERE id = p_party;
  PERFORM public.lwb_viha_start_tasks();
END $fn$;
-- the whole list in one save (popup of the task "Choose the parties billed by Viha Enterprise")
CREATE OR REPLACE FUNCTION public.lwb_viha_parties_save(p_ids uuid[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE r record;
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Only Admin can choose the billing firm of a party'; END IF;
  FOR r IN SELECT c.id, c.id = ANY (coalesce(p_ids, '{}')) AS on_ FROM public.lwb_customer_master c
           WHERE (c.id = ANY (coalesce(p_ids, '{}'))) IS DISTINCT FROM (c.billed_by IS NOT DISTINCT FROM 'VIHA') ORDER BY c.id LOOP
    PERFORM public.lwb_viha_party_set(r.id, r.on_);
  END LOOP;
  RETURN (SELECT count(*) FROM public.lwb_customer_master c WHERE c.billed_by = 'VIHA');
END $fn$;
-- Two tasks for Admin (Mohit, 24 Dec 2026): choose the Viha parties, make the Viha login. Each closes by itself.
CREATE OR REPLACE FUNCTION public.lwb_viha_start_tasks() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_to uuid; v_due date := (now() AT TIME ZONE 'Asia/Kolkata')::date + 2;
BEGIN
  SELECT p.id INTO v_to FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_to IS NULL THEN RETURN; END IF;
  -- an open task keeps its own due date
  PERFORM public.lwb_task_auto_put('VIHA_PARTIES', v_to, 'Choose the parties billed by Viha Enterprise',
    'Open the list, tick every party whose bill comes from Viha Enterprise and press Save. Only new POs of these parties go through Viha.',
    coalesce((SELECT max(t.due_date) FROM public.lwb_tasks t WHERE t.auto_key = 'VIHA_PARTIES' AND t.status IN ('OPEN','IN_PROGRESS')), v_due),
    'customer-master.html?viha=parties', '{}'::jsonb, NULL,
    NOT EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE c.billed_by = 'VIHA'));
  PERFORM public.lwb_task_auto_put('VIHA_LOGIN', v_to, 'Create the Viha Enterprise login',
    'Type the mobile number, press Auto for a password and Create Login. Then log in with it, open Profile and fill the firm name, GST number, address, bank and last bill number.',
    coalesce((SELECT max(t.due_date) FROM public.lwb_tasks t WHERE t.auto_key = 'VIHA_LOGIN' AND t.status IN ('OPEN','IN_PROGRESS')), v_due),
    'users.html?new=viha', '{}'::jsonb, NULL,
    NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'viha'));
EXCEPTION WHEN others THEN RAISE WARNING 'Viha tasks: %', SQLERRM;   -- a task must never stop a login or a party from being saved
END $fn$;
CREATE OR REPLACE FUNCTION public.lwb_viha_login_task() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN PERFORM public.lwb_viha_start_tasks(); RETURN NULL; END $fn$;
DROP TRIGGER IF EXISTS trg_lwb_viha_login_task ON public.user_profiles;
CREATE TRIGGER trg_lwb_viha_login_task AFTER INSERT OR UPDATE OF role, active ON public.user_profiles
  FOR EACH ROW WHEN (lower(btrim(NEW.role)) = 'viha') EXECUTE FUNCTION public.lwb_viha_login_task();

-- ---------- Viha login ----------
CREATE OR REPLACE FUNCTION public.lwb_viha_need() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN IF NOT public.lwb_viha_ok() THEN RAISE EXCEPTION 'Only the Viha login can open this.' USING ERRCODE = '42501'; END IF; END $fn$;

CREATE OR REPLACE FUNCTION public.lwb_viha_book() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  PERFORM public.lwb_viha_need();
  RETURN jsonb_build_object('today', (now() AT TIME ZONE 'Asia/Kolkata')::date,
    'settings', (SELECT to_jsonb(s) - 'updated_by' - 'gap' - 'luxury_party' FROM public.lwb_viha_settings s WHERE s.id = 1),
    'parties', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', btrim(c.customer_name), 'gstin', c.gstin, 'address', c.billing_address, 'city', c.city, 'state', c.state, 'mobile', c.mobile)
                  ORDER BY c.customer_name), '[]'::jsonb) FROM public.lwb_customer_master c WHERE c.billed_by = 'VIHA'),
    'bills', (SELECT coalesce(jsonb_agg(to_jsonb(b) - 'cancelled_by' || jsonb_build_object('out', EXISTS (SELECT 1 FROM public.lwb_po_out_delivery d WHERE d.order_id = b.order_id))
                ORDER BY b.seq DESC), '[]'::jsonb) FROM public.lwb_viha_bills b),
    'missing', (SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'party', btrim(o.customer_name),
                  'wait', public.lwb_loading_qty_open(o.id)) ORDER BY o.order_date), '[]'::jsonb)
                FROM public.orders o WHERE o.billed_by = 'VIHA' AND public.lwb_bill_qty_col(o.status::text) = 'loaded_qty'
                  AND NOT EXISTS (SELECT 1 FROM public.lwb_viha_bills b WHERE b.order_id = o.id AND b.cancelled_at IS NULL)),
    'notes', (SELECT coalesce(jsonb_agg(to_jsonb(n) - 'made_by' || jsonb_build_object('bill_no', (SELECT b.bill_no FROM public.lwb_viha_bills b WHERE b.id = n.bill_id)) ORDER BY n.made_at DESC), '[]'::jsonb) FROM public.lwb_viha_notes n),
    'payments', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'date', x.d, 'party', x.party, 'mode', x.mode, 'amount', x.amt, 'ref', x.ref, 'in', x.at_firm, 'remark', x.remark, 'at', x.at) ORDER BY x.d DESC, x.at DESC), '[]'::jsonb) FROM (
        SELECT p.id::text AS id, p.pay_date AS d, p.party, p.mode, p.amount AS amt, p.ref_no AS ref, 'VIHA' AS at_firm, p.remark, p.made_at AS at FROM public.lwb_viha_payments p WHERE p.cancelled_at IS NULL
        UNION ALL
        SELECT p.id::text, p.pay_date, coalesce(p.for_party, btrim(o.customer_name)), p.mode, p.amount, p.ref_no, 'LUXURY', NULL, p.created_at
        FROM public.lwb_tally_payments p LEFT JOIN public.orders o ON o.id = p.order_id
        WHERE p.cancelled_at IS NULL AND (p.for_party IS NOT NULL OR o.billed_by = 'VIHA')
        UNION ALL
        SELECT r.id::text, (r.reported_at AT TIME ZONE 'Asia/Kolkata')::date, btrim(o.customer_name), coalesce(nullif(r.payment_mode,''), 'CASH'), r.cash_reported,
               coalesce(r.bank_ref, r.online_reference), 'LUXURY', 'Received by the driver', r.reported_at
        FROM public.lwb_delivery_reports r JOIN public.orders o ON o.id = r.order_id
        WHERE o.billed_by = 'VIHA' AND r.cash_reported > 0 AND r.payment_status = 'VERIFIED') x),
    'purchases', (SELECT coalesce(jsonb_agg(jsonb_build_object('order_no', o.order_no, 'party', btrim(o.customer_name), 'bill_no', t.invoice_no, 'date', t.invoice_date,
                    'amount', t.amount, 'due', public.lwb_order_tally_due(o.id), 'value', n.net,
                    'credit', (SELECT coalesce(sum(CASE WHEN k.kind = 'CREDIT' THEN k.amount ELSE -k.amount END), 0) FROM public.lwb_tally_notes k WHERE k.order_id = o.id AND k.cancelled_at IS NULL),
                    'lines', (SELECT coalesce(jsonb_agg(l || jsonb_build_object('rate', (l->>'rate')::numeric - o.billed_gap,
                                'amount', (l->>'amount')::numeric - (l->>'qty')::numeric * o.billed_gap)), '[]'::jsonb) FROM jsonb_array_elements(public.lwb_viha_lines(o.id)) l))
                    ORDER BY coalesce(t.invoice_date, o.order_date::date) DESC, o.order_no DESC), '[]'::jsonb)
                  FROM public.orders o CROSS JOIN LATERAL public.lwb_order_bill_numbers(o.id) n(gross, approved_return, pending_return, net)
                  LEFT JOIN public.lwb_tally_invoices t ON t.order_id = o.id
                  WHERE o.billed_by = 'VIHA' AND public.lwb_bill_qty_col(o.status::text) = 'loaded_qty'),
    'to_luxury', (SELECT coalesce(jsonb_agg(jsonb_build_object('date', p.pay_date, 'mode', p.mode, 'amount', p.amount, 'ref', p.ref_no) ORDER BY p.pay_date DESC), '[]'::jsonb)
                  FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.for_party IS NULL AND p.cancelled_at IS NULL AND public.lwb_viha_is(p.party)),
    'claim', (SELECT coalesce(sum(m.amount), 0) FROM public.lwb_viha_margin_rows() m));
END $fn$;

CREATE OR REPLACE FUNCTION public.lwb_viha_print(p_bill uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  PERFORM public.lwb_viha_need();
  UPDATE public.lwb_viha_bills SET printed_at = coalesce(printed_at, now()), prints = prints + 1 WHERE id = p_bill AND cancelled_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'This bill is cancelled. Open the new bill.'; END IF;
END $fn$;

CREATE OR REPLACE FUNCTION public.lwb_viha_make(p_order uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v text;
BEGIN
  PERFORM public.lwb_viha_need();
  v := public.lwb_viha_sync(p_order);
  IF v = 'WAIT_QTY_OK' THEN RAISE EXCEPTION 'Loaded quantity is waiting for the Sales Head in Luxury.'; END IF;
  IF v NOT IN ('MADE','SAME','NOTE') THEN RAISE EXCEPTION 'The bill cannot be made now (%).', v; END IF;
  RETURN v;
END $fn$;

-- wrong bill, goods still here: cancel with a reason, the next number goes to the new bill
CREATE OR REPLACE FUNCTION public.lwb_viha_cancel(p_bill uuid, p_reason text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE b public.lwb_viha_bills%ROWTYPE;
BEGIN
  PERFORM public.lwb_viha_need();
  IF length(btrim(coalesce(p_reason, ''))) < 3 OR length(p_reason) > 200 THEN RAISE EXCEPTION 'Write the reason.'; END IF;
  PERFORM 1 FROM public.lwb_viha_settings WHERE id = 1 FOR UPDATE;
  SELECT * INTO b FROM public.lwb_viha_bills WHERE id = p_bill AND cancelled_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'This bill is already cancelled.'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_po_out_delivery d WHERE d.order_id = b.order_id)
     OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = b.order_id AND lower(btrim(o.status::text)) IN ('delivered','closed','completed')) THEN
    RAISE EXCEPTION 'The goods have left with this bill. Make a credit or debit note.';
  END IF;
  UPDATE public.lwb_viha_notes SET cancelled_at = now() WHERE bill_id = b.id AND cancelled_at IS NULL;
  UPDATE public.lwb_viha_bills SET cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = btrim(p_reason) WHERE id = b.id;
  RETURN public.lwb_viha_sync(b.order_id);
END $fn$;

CREATE OR REPLACE FUNCTION public.lwb_viha_note_save(p_bill uuid, p_kind text, p_amount numeric, p_reason text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE b public.lwb_viha_bills%ROWTYPE; v_no text; v_n bigint;
BEGIN
  PERFORM public.lwb_viha_need();
  IF p_kind NOT IN ('CREDIT','DEBIT') THEN RAISE EXCEPTION 'Choose credit or debit note.'; END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 OR length(p_reason) > 200 THEN RAISE EXCEPTION 'Write the reason.'; END IF;
  SELECT * INTO b FROM public.lwb_viha_bills WHERE id = p_bill AND cancelled_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pick a live bill.'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > b.amount THEN RAISE EXCEPTION 'Enter an amount up to the bill amount.'; END IF;
  UPDATE public.lwb_viha_settings SET next_note = next_note + 1 WHERE id = 1 RETURNING next_note - 1 INTO v_n;
  v_no := CASE WHEN p_kind = 'CREDIT' THEN 'CN-' ELSE 'DN-' END || v_n;
  INSERT INTO public.lwb_viha_notes (note_no, kind, note_date, bill_id, party, amount, reason, made_by)
  VALUES (v_no, p_kind, (now() AT TIME ZONE 'Asia/Kolkata')::date, b.id, b.party, round(p_amount, 2), btrim(p_reason), auth.uid());
  RETURN v_no;
END $fn$;

CREATE OR REPLACE FUNCTION public.lwb_viha_pay_save(p_party text, p_date date, p_mode text, p_amount numeric, p_ref text, p_remark text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_party text; v_id uuid; v_ref text := nullif(btrim(coalesce(p_ref, '')), '');
BEGIN
  PERFORM public.lwb_viha_need();
  SELECT btrim(c.customer_name) INTO v_party FROM public.lwb_customer_master c WHERE c.billed_by = 'VIHA' AND upper(btrim(c.customer_name)) = upper(btrim(coalesce(p_party, ''))) LIMIT 1;
  IF v_party IS NULL THEN RAISE EXCEPTION 'Choose the party.'; END IF;
  IF p_date IS NULL OR p_date > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'Enter a valid date.'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 100000000 THEN RAISE EXCEPTION 'Enter the amount.'; END IF;
  IF coalesce(p_mode, '') NOT IN ('CASH','UPI','BANK','CHEQUE') THEN RAISE EXCEPTION 'Choose the mode.'; END IF;
  IF length(coalesce(v_ref, '')) > 100 OR length(coalesce(p_remark, '')) > 300 THEN RAISE EXCEPTION 'Text is too long.'; END IF;
  IF p_mode <> 'CASH' AND v_ref IS NOT NULL AND (
       EXISTS (SELECT 1 FROM public.lwb_viha_payments p WHERE p.mode = p_mode AND upper(p.ref_no) = upper(v_ref) AND p.cancelled_at IS NULL)
       OR EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.for_party IS NOT NULL AND p.mode = p_mode AND upper(btrim(p.ref_no)) = upper(v_ref) AND p.cancelled_at IS NULL)) THEN
    RAISE EXCEPTION 'Reference % is already entered.', v_ref;
  END IF;
  INSERT INTO public.lwb_viha_payments (party, pay_date, mode, amount, ref_no, remark, made_by)
  VALUES (v_party, p_date, p_mode, round(p_amount, 2), v_ref, nullif(btrim(coalesce(p_remark, '')), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END $fn$;
CREATE OR REPLACE FUNCTION public.lwb_viha_pay_cancel(p_id uuid, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  PERFORM public.lwb_viha_need();
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Write the reason.'; END IF;
  UPDATE public.lwb_viha_payments SET cancelled_at = now(), cancel_reason = left(btrim(p_reason), 200) WHERE id = p_id AND cancelled_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found or already cancelled.'; END IF;
END $fn$;

-- firm details, last Tally bill number and the start switch
CREATE OR REPLACE FUNCTION public.lwb_viha_setup(p_seller jsonb, p_prefix text, p_last_no bigint, p_start boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE s public.lwb_viha_settings%ROWTYPE; k text; v_seller jsonb := '{}'::jsonb;
BEGIN
  PERFORM public.lwb_viha_need();
  SELECT * INTO s FROM public.lwb_viha_settings WHERE id = 1 FOR UPDATE;
  FOREACH k IN ARRAY ARRAY['name','address','contact','gstin','pan','state','state_code','email','fssai','udyam','bank_name','ac_name','ac_no','ifsc','upi','declaration','jurisdiction'] LOOP
    IF length(coalesce(p_seller->>k, '')) > 400 THEN RAISE EXCEPTION '% is too long.', k; END IF;
    v_seller := v_seller || jsonb_build_object(k, btrim(coalesce(p_seller->>k, '')));
  END LOOP;
  IF length(coalesce(p_prefix, '')) > 10 THEN RAISE EXCEPTION 'The letters before the number are too long.'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_viha_bills) THEN
    IF coalesce(p_prefix, '') <> s.prefix OR p_last_no + 1 IS DISTINCT FROM s.next_no THEN RAISE EXCEPTION 'Bills are already made here, so the numbering cannot be changed.'; END IF;
  ELSE
    IF p_last_no IS NULL OR p_last_no < 0 THEN RAISE EXCEPTION 'Enter the last Viha bill number of Tally.'; END IF;
    s.next_no := p_last_no + 1;
  END IF;
  IF p_start THEN
    FOREACH k IN ARRAY ARRAY['name','address','gstin','state','bank_name','ac_no','ifsc'] LOOP
      IF v_seller->>k = '' THEN RAISE EXCEPTION 'Fill % first.', replace(k, '_', ' '); END IF;
    END LOOP;
    IF v_seller->>'gstin' !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$' THEN RAISE EXCEPTION 'Check the GSTIN.'; END IF;
    IF nullif(btrim(coalesce(s.luxury_party, '')), '') IS NULL THEN RAISE EXCEPTION 'Viha is not in the Party Master of Luxury.'; END IF;
  END IF;
  UPDATE public.lwb_viha_settings SET seller = v_seller, prefix = coalesce(p_prefix, ''), next_no = s.next_no, live = live OR coalesce(p_start, false),
    live_at = CASE WHEN live OR NOT coalesce(p_start, false) THEN live_at ELSE now() END, updated_by = auth.uid(), updated_at = now() WHERE id = 1;
END $fn$;

-- ---------- the Viha login sees nothing else ----------
-- Runs before every API call (from lwb_maintenance_gate). A login with the role viha, active or not, gets only this list.
CREATE OR REPLACE FUNCTION public.lwb_viha_gate(p_path text) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_rpc text; v_get boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND lower(btrim(p.role)) = 'viha') THEN RETURN; END IF;
  v_rpc := substring(coalesce(p_path, '') FROM '/rpc/([A-Za-z0-9_]+)/?$');
  v_get := coalesce(current_setting('request.method', true), '') IN ('GET','HEAD');
  IF coalesce(v_rpc, '') IN ('lwb_viha_book','lwb_viha_print','lwb_viha_make','lwb_viha_cancel','lwb_viha_note_save','lwb_viha_pay_save','lwb_viha_pay_cancel','lwb_viha_setup',
       'lwb_login_otp_ok','lwb_login_otp_today','lwb_login_otp_remember','lwb_mpin_status','lwb_mpin_remove','lwb_reset_own_password','lwb_maintenance_status','lwb_punch_status','lwb_view_as_end') THEN RETURN; END IF;
  IF v_get AND coalesce(p_path, '') ~ '/(user_profiles|lwb_user_page_access)$' THEN RETURN; END IF;
  RAISE SQLSTATE 'PT403' USING MESSAGE = 'This login opens only Viha Enterprise.', HINT = 'lwb_viha';
END $fn$;

-- second lock, for what does not pass that gate (files, live updates) and in case an old setup file drops the call
DO $p$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['public.orders','public.order_items','public.dispatch_assignments','public.tax_invoices','public.sku_master','public.lwb_rate_slab_roi',
      'public.lwb_sales_settings','public.lwb_sku_alias','public.order_audit_log','public.lwb_customer_master','public.erp_notifications','public.lwb_chat_messages','storage.objects'] LOOP
    CONTINUE WHEN to_regclass(t) IS NULL;
    EXECUTE format('DROP POLICY IF EXISTS lwb_viha_blocked ON %s', t);
    EXECUTE format('CREATE POLICY lwb_viha_blocked ON %s AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT public.lwb_viha_ok())) WITH CHECK (NOT (SELECT public.lwb_viha_ok()))', t);
  END LOOP;
END $p$;

-- ---------- live functions, patched in place ----------
-- A function that does not look as expected stops the whole file.
DO $patch$
DECLARE
  v_old text := 'public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile)';
  v_new text := 'public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)';
  x record; d text; n int;
BEGIN
  -- 1. every money function: party of the PO = Viha for a Viha PO
  FOR x IN SELECT p.oid, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND position(v_old IN p.prosrc) > 0 LOOP
    EXECUTE replace(pg_get_functiondef(x.oid), v_old, v_new);
  END LOOP;
  FOR x IN SELECT unnest(ARRAY['lwb_tally_bill_rows','lwb_party_ledger','lwb_party_ledger_b','lwb_party_bills','lwb_party_billing','lwb_party_apply_b','lwb_party_refit',
      'lwb_party_only_company','lwb_party_known','lwb_party_receive_kasar','lwb_kasar_list','lwb_party_return_form','lwb_party_return_save','lwb_payment_claim_same',
      'lwb_bank_line_party','lwb_sales_outstanding']) AS f LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = x.f AND position(v_new IN p.prosrc) > 0) THEN
      RAISE EXCEPTION 'lwb_viha: party of the PO not found in %', x.f; END IF;
  END LOOP;

  -- 2. single changes: function, text now, text after
  FOR x IN SELECT * FROM (VALUES
    ('lwb_order_bill_numbers', 'COALESCE(i.loaded_qty,0)::numeric * COALESCE(i.rate,0)::numeric', 'COALESCE(i.loaded_qty,0)::numeric * (COALESCE(i.rate,0)::numeric - public.lwb_bill_gap(p_order_id))'),
    ('lwb_order_bill_numbers', 'SUM(x.total_return_amount)', 'SUM(x.total_return_amount - public.lwb_viha_return_gap(x.id))'),
    ('lwb_bills_before_loading', '''party'', btrim(o.customer_name::text)', '''party'', btrim(public.lwb_order_party(o.customer_name, NULL, NULL, o.billed_by))'),
    ('lwb_bills_before_loading', '* coalesce(i.rate,0)::numeric', '* (coalesce(i.rate,0)::numeric - public.lwb_bill_gap(o.id))'),
    ('lwb_acc_recon_rows', 'i.loaded_qty::numeric * i.rate::numeric', 'i.loaded_qty::numeric * (i.rate::numeric - public.lwb_bill_gap(x.id))'),
    ('lwb_acc_recon_rows', 'sum(p.total_return_amount)', 'sum(p.total_return_amount - public.lwb_viha_return_gap(p.id))'),
    ('lwb_acc_recon_rows', 'q.order_no::text AS order_no, btrim(q.customer_name::text) AS party', 'q.order_no::text AS order_no, btrim(public.lwb_order_party(q.customer_name, NULL, NULL, q.billed_by)) AS party'),
    ('lwb_gst_summary', 'coalesce(nullif(ij->>''rate'','''')::numeric, 0) AS amt', '(coalesce(nullif(ij->>''rate'','''')::numeric, 0) - public.lwb_bill_gap(b.order_id)) AS amt'),
    ('lwb_party_return_form', '''rate'', coalesce(i.rate,0), ''ppc''', '''rate'', coalesce(i.rate,0) - public.lwb_bill_gap(p_order_id), ''ppc'''),
    ('lwb_party_return_save', 'btrim(i.sku_name::text) AS sku, coalesce(i.rate,0) AS rate,', 'btrim(i.sku_name::text) AS sku, coalesce(i.rate,0) - public.lwb_bill_gap(p_order_id) AS rate,'),
    ('lwb_notify_vehicle_loaded', '* coalesce(i.rate,0)::numeric', '* (coalesce(i.rate,0)::numeric - public.lwb_bill_gap(NEW.id))'),
    ('lwb_save_tally_bills', 'SELECT btrim(o.customer_name::text), o.order_no::text INTO v_party', 'SELECT btrim(public.lwb_order_party(o.customer_name, NULL, NULL, o.billed_by)), o.order_no::text INTO v_party'),
    ('lwb_party_apply_b', '  IF p_allocs IS NULL THEN', '  IF p_allocs IS NULL AND public.lwb_viha_live() AND public.lwb_viha_is(p_parent) THEN RETURN public.lwb_viha_apply(p_parent, p_company); END IF;' || chr(10) || '  IF p_allocs IS NULL THEN'),
    ('lwb_party_receipt_free_b', 'WHERE a.receipt_id = r.receipt_id AND a.cancelled_at IS NULL),0), 2)',
      'WHERE a.receipt_id = r.receipt_id AND a.cancelled_at IS NULL),0)' || chr(10) || '           - COALESCE((SELECT sum(m.amount) FROM public.lwb_viha_margin m WHERE m.receipt_id = r.receipt_id),0), 2)'),
    ('lwb_gate_bill_lines', '  FROM public.lwb_tally_invoices t WHERE t.order_id = p_order', '  FROM public.lwb_tally_invoices t WHERE t.order_id = p_order AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = p_order AND o.billed_by = ''VIHA'')' || chr(10)
      || '  UNION ALL SELECT jsonb_build_array(jsonb_build_object(''no'', v.bill_no, ''amount'', v.amount)) FROM public.lwb_viha_bills v WHERE v.order_id = p_order AND v.cancelled_at IS NULL AND v.printed_at IS NOT NULL'),
    ('lwb_gate_bill_info', 'jsonb_object_agg(t.order_id::text, jsonb_array_length(public.lwb_gate_bill_lines(t.order_id)))', 'jsonb_object_agg(t.id::text, jsonb_array_length(public.lwb_gate_bill_lines(t.id)))'),
    ('lwb_gate_bill_info', 'FROM public.lwb_tally_invoices t WHERE t.order_id = ANY(p_ids)', 'FROM public.orders t WHERE t.id = ANY(p_ids) AND public.lwb_po_bill_ready(t.id)'),
    ('lwb_gate_out', 'NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id)', 'NOT public.lwb_po_bill_ready(o.id)'),
    ('lwb_mark_out_for_delivery', 'NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id)', 'NOT public.lwb_po_bill_ready(o.id)'),
    ('lwb_gate_board', '''bill_no'', a.invoice_no', '''bill_no'', public.lwb_viha_gate_no(a.id, a.invoice_no)'),
    ('lwb_gate_board', '''party'', a.customer_name, ''status'', a.st', '''party'', public.lwb_viha_label(a.id, a.customer_name), ''status'', a.st'),
    ('lwb_admin_create_user', '''driver'',''cashier''', '''driver'',''cashier'',''viha'''),
    ('lwb_admin_set_user_role', '''driver'',''cashier''', '''driver'',''cashier'',''viha'''),
    ('lwb_punch_role_checked', '''admin'',''sales'',''''', '''admin'',''sales'',''viha'','''''),
    ('lwb_maintenance_gate', '  -- View as user (7 Dec 2026).', '  PERFORM public.lwb_viha_gate(v_path);  -- the Viha login: only its own calls (lwb_viha_billing_setup.sql)' || chr(10) || '  -- View as user (7 Dec 2026).')
  ) t(fn, a, b) LOOP
    SELECT count(*), min(pg_get_functiondef(p.oid)) INTO n, d FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = x.fn;
    IF n <> 1 THEN RAISE EXCEPTION 'lwb_viha: % found % times', x.fn, n; END IF;
    CONTINUE WHEN position(x.b IN d) > 0;
    IF position(x.a IN d) = 0 THEN RAISE EXCEPTION 'lwb_viha: expected line not found in %: %', x.fn, x.a; END IF;
    EXECUTE replace(d, x.a, x.b);
  END LOOP;
END $patch$;

ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS user_profiles_role_check;
ALTER TABLE public.user_profiles ADD CONSTRAINT user_profiles_role_check CHECK (role = ANY (ARRAY['admin','manager','accounts','sales','warehouse'])
  OR lower(btrim(role)) IN ('driver','cashier','viha'));

-- ---------- who may call what ----------
DO $r$ DECLARE x record; BEGIN
  FOR x IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
           AND (p.proname LIKE 'lwb\_viha\_%' OR p.proname IN ('lwb_orders_viha_guard','lwb_bill_change_viha','lwb_bill_gap','lwb_po_bill_ready') OR (p.proname = 'lwb_order_party' AND p.pronargs = 4)) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', x.f);
    IF x.proname IN ('lwb_viha_book','lwb_viha_print','lwb_viha_make','lwb_viha_cancel','lwb_viha_note_save','lwb_viha_pay_save','lwb_viha_pay_cancel','lwb_viha_setup',
                     'lwb_viha_receive','lwb_viha_split','lwb_viha_receipt_for','lwb_viha_margin_pay','lwb_viha_parties','lwb_viha_party_set','lwb_viha_parties_save','lwb_viha_order_set',
                     'lwb_viha_ok','lwb_viha_gate') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', x.f);
    END IF;
  END LOOP;
END $r$;

SELECT public.lwb_viha_start_tasks();

COMMIT;

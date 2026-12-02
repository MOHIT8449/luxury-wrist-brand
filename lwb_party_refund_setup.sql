-- LUXURY WRIST BRAND ERP — PARTY REFUND: GIVE BACK EXTRA MONEY TO A PARTY (Cash Out > Party refund)
--
-- Runs by itself when merged to main (after lwb_brand_money_setup.sql, lwb_party_ledger_brand_fix.sql and
-- lwb_accounts_company_pay_setup.sql). Safe to run again. Nothing is deleted.
--
-- Mohit (2 Dec 2026): we took more money from a party than its bills and must give the extra back.
-- How it works now:
--   Cashier / Accounts: Add entry > − Cash Out > Category "Party refund" > pick the party (Party Master)
--   > brand > amount > Cash / Bank. ONE entry does everything:
--     1. Cash Out line in the Day book (cash in hand or that bank goes down), not an expense.
--     2. Party ledger: a DEBIT row "Refund to party" (entry_kind PARTY_REFUND) under that brand,
--        so the party's Cr (advance with us) goes down. Ledger closing = Outstanding (lwb_party_ledger_bal).
--     3. The party's free advance of that brand goes down too (a refund part in lwb_party_allocs with
--        refund_id, no PO), so the same money can never be set against a new bill later.
--   Accounts / Cashier can give back at most the free advance of that brand; Admin may give more.
--   Cancelling the Cash Out entry cancels the refund (ledger row gone, advance back).
--   An Admin change of the entry amount / date / mode changes the refund the same way.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Head "Party refund" (Cash Out)
-- ---------------------------------------------------------------------------
INSERT INTO public.lwb_acc_categories (kind, name, sort)
SELECT 'OUT', 'Party refund', 165
WHERE NOT EXISTS (SELECT 1 FROM public.lwb_acc_categories c WHERE c.kind = 'OUT' AND lower(btrim(c.name)) = 'party refund');
UPDATE public.lwb_acc_categories SET active = true WHERE kind = 'OUT' AND lower(btrim(name)) = 'party refund';

-- ---------------------------------------------------------------------------
-- 2. Refunds (one row per Cash Out entry)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lwb_party_refunds (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acc_entry_id  uuid NOT NULL UNIQUE REFERENCES public.lwb_acc_entries(id),
  party         text NOT NULL CHECK (length(btrim(party)) BETWEEN 1 AND 120),
  company_id    uuid,
  refund_date   date NOT NULL,
  amount        numeric(14,2) NOT NULL CHECK (amount > 0),
  mode          text NOT NULL,
  ref_no        text,
  remark        text,
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  cancelled_by  uuid,
  cancelled_at  timestamptz
);
CREATE INDEX IF NOT EXISTS lwb_party_refunds_party_idx ON public.lwb_party_refunds (upper(btrim(party))) WHERE cancelled_at IS NULL;
ALTER TABLE public.lwb_party_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_party_refunds FROM anon, authenticated;
DROP POLICY IF EXISTS lwb_party_refunds_read ON public.lwb_party_refunds;
CREATE POLICY lwb_party_refunds_read ON public.lwb_party_refunds FOR SELECT TO authenticated USING (public.lwb_acc_user());
GRANT SELECT ON public.lwb_party_refunds TO authenticated;

-- A refund takes money out of the party's payments the same way a bill split does: a row in
-- lwb_party_allocs with refund_id and no PO. Every "free advance" sum (payment − splits) then
-- already counts it (Advance, Adjust advance, new bill auto-adjust).
ALTER TABLE public.lwb_party_allocs ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE public.lwb_party_allocs ADD COLUMN IF NOT EXISTS refund_id uuid REFERENCES public.lwb_party_refunds(id);
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lwb_party_allocs_po_or_refund') THEN
    ALTER TABLE public.lwb_party_allocs ADD CONSTRAINT lwb_party_allocs_po_or_refund
      CHECK ((order_id IS NULL) <> (refund_id IS NULL));
  END IF;
END
$do$;
CREATE INDEX IF NOT EXISTS lwb_party_allocs_refund_idx ON public.lwb_party_allocs(refund_id) WHERE refund_id IS NOT NULL;

-- Take p_amount of free money of this party + brand (oldest payment first). Returns what was taken.
CREATE OR REPLACE FUNCTION public.lwb_party_refund_take(p_refund uuid, p_parent text, p_company uuid, p_amount numeric)
RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_left numeric := round(coalesce(p_amount,0),2); v_take numeric; r record;
BEGIN
  FOR r IN SELECT f.receipt_id, f.free FROM public.lwb_party_receipt_free_b(p_parent, p_company) f WHERE f.free > 0.004 LOOP
    EXIT WHEN v_left < 0.005;
    v_take := round(least(r.free, v_left), 2);
    INSERT INTO public.lwb_party_allocs (receipt_id, order_id, refund_id, amount, created_by)
    VALUES (r.receipt_id, NULL, p_refund, v_take, coalesce(auth.uid(), (SELECT x.created_by FROM public.lwb_party_refunds x WHERE x.id = p_refund)));
    v_left := round(v_left - v_take, 2);
  END LOOP;
  RETURN round(coalesce(p_amount,0) - v_left, 2);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_refund_take(uuid, text, uuid, numeric) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Save: Cash Out entry + refund + advance taken, in one go
--    p = the same json as lwb_acc_add_entry5 + refund_company_id (brand, '' = no brand)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_acc_party_refund(p jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id uuid; v_ref uuid; v_parent text; v_co uuid; v_head text; v_free numeric; v_amt numeric; v_bname text; e record;
BEGIN
  IF NOT public.lwb_acc_user() THEN RAISE EXCEPTION 'Only active Accounts, Cashier or Admin can enter money'; END IF;
  IF coalesce(p->>'kind','') <> 'OUT' THEN RAISE EXCEPTION 'A party refund goes only on Cash Out'; END IF;
  BEGIN
    SELECT c.name INTO v_head FROM public.lwb_acc_categories c WHERE c.id = nullif(p->>'category_id','')::bigint;
    v_co := nullif(p->>'refund_company_id','')::uuid;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Choose the head and brand again';
  END;
  IF lower(btrim(coalesce(v_head,''))) <> 'party refund' THEN RAISE EXCEPTION 'A party refund needs the head Party refund'; END IF;
  IF nullif(p->>'staff_id','') IS NOT NULL OR nullif(p->>'vehicle_id','') IS NOT NULL THEN RAISE EXCEPTION 'Pick the party, not staff or a vehicle'; END IF;
  v_parent := public.lwb_party_parent(btrim(coalesce(p->>'party','')));
  IF coalesce(v_parent,'') = '' THEN RAISE EXCEPTION 'Pick the party'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lwb_customer_master m WHERE public.lwb_party_key(m.customer_name) = public.lwb_party_key(v_parent))
     AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_payments t WHERE t.order_id IS NULL
                     AND public.lwb_party_key(public.lwb_party_parent(t.party)) = public.lwb_party_key(v_parent)) THEN
    RAISE EXCEPTION 'Party % not found. Pick it from the list (Party Master).', v_parent;
  END IF;
  IF v_co IS NOT NULL THEN
    SELECT c.name INTO v_bname FROM public.lwb_companies c WHERE c.id = v_co;
    IF v_bname IS NULL THEN RAISE EXCEPTION 'Brand not found'; END IF;
  END IF;
  v_amt := round(coalesce(nullif(p->>'amount','')::numeric, 0), 2);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Enter the amount'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('lwb_party|' || public.lwb_party_key(v_parent)));
  SELECT coalesce(sum(f.free),0) INTO v_free FROM public.lwb_party_receipt_free_b(v_parent, v_co) f WHERE f.free > 0.004;
  IF v_amt > v_free + 0.5 AND NOT public.lwb_acc_admin() THEN
    RAISE EXCEPTION 'Only Rs % of % money of % is with us as advance. Admin can give back more.',
      round(v_free, 2), coalesce(v_bname, 'no-brand'), v_parent;
  END IF;

  v_id := public.lwb_acc_add_entry5((p - 'company_id' - 'refund_company_id') || jsonb_build_object('party', v_parent));
  SELECT * INTO e FROM public.lwb_acc_entries x WHERE x.id = v_id;
  INSERT INTO public.lwb_party_refunds (acc_entry_id, party, company_id, refund_date, amount, mode, ref_no, remark, created_by)
  VALUES (v_id, v_parent, v_co, e.entry_date, e.amount, e.mode, e.ref_no, e.remark, auth.uid())
  RETURNING id INTO v_ref;
  PERFORM public.lwb_party_refund_take(v_ref, v_parent, v_co, e.amount);
  RETURN v_id;
END;
$fn$;

-- Cash Out entry cancelled / changed -> the refund follows (advance comes back, ledger row goes).
CREATE OR REPLACE FUNCTION public.lwb_party_refund_sync()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.lwb_party_refunds x WHERE x.acc_entry_id = NEW.id AND x.cancelled_at IS NULL;
  IF NOT FOUND THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_party|' || public.lwb_party_key(r.party)));
  IF NEW.cancelled_at IS NOT NULL THEN
    UPDATE public.lwb_party_refunds SET cancelled_at = now(), cancelled_by = coalesce(NEW.cancelled_by, auth.uid()) WHERE id = r.id;
    UPDATE public.lwb_party_allocs SET cancelled_at = now(), cancelled_by = coalesce(NEW.cancelled_by, auth.uid(), r.created_by)
    WHERE refund_id = r.id AND cancelled_at IS NULL;
    -- money back as advance: if that brand has a bill due, it goes there (same as a new payment)
    IF r.company_id IS NOT NULL THEN
      BEGIN PERFORM public.lwb_party_apply_b(r.party, r.company_id, NULL); EXCEPTION WHEN others THEN NULL; END;
    END IF;
    RETURN NEW;
  END IF;
  UPDATE public.lwb_party_refunds SET refund_date = NEW.entry_date, amount = NEW.amount, mode = NEW.mode,
         ref_no = NEW.ref_no, remark = NEW.remark WHERE id = r.id;
  IF NEW.amount IS DISTINCT FROM OLD.amount THEN
    UPDATE public.lwb_party_allocs SET cancelled_at = now(), cancelled_by = coalesce(auth.uid(), r.created_by)
    WHERE refund_id = r.id AND cancelled_at IS NULL;
    PERFORM public.lwb_party_refund_take(r.id, r.party, r.company_id, NEW.amount);
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_refund_sync() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_party_refund_sync_trg ON public.lwb_acc_entries;
CREATE TRIGGER lwb_party_refund_sync_trg AFTER UPDATE OF cancelled_at, amount, entry_date, mode, ref_no, remark ON public.lwb_acc_entries
  FOR EACH ROW EXECUTE FUNCTION public.lwb_party_refund_sync();

-- ---------------------------------------------------------------------------
-- 4. Party ledger: refund = Debit row (patched in place: the live text of lwb_party_ledger() is kept)
-- ---------------------------------------------------------------------------
DO $do$
DECLARE d text; m text := '  ) e(entry_date, entry_kind, customer_name, ref_no, order_no, debit, credit, note, created_at)';
BEGIN
  d := pg_get_functiondef('public.lwb_party_ledger()'::regprocedure);
  IF d LIKE '%PARTY_REFUND%' THEN RETURN; END IF;
  IF position(m IN d) = 0 THEN RAISE EXCEPTION 'lwb_party_ledger(): end of the row list not found, refund row not added'; END IF;
  d := replace(d, m,
'    UNION ALL
    -- money given back to the party (Cash Out > Party refund): Debit, the advance with us goes down
    SELECT rf.refund_date, ''PARTY_REFUND'', btrim(rf.party),
           rf.mode || COALESCE('' '' || NULLIF(btrim(rf.ref_no),''''),''''), NULL::text,
           rf.amount::numeric, 0::numeric,
           ''Refund to party'' || COALESCE('' · '' || NULLIF(btrim(rf.remark),''''),''''), rf.created_at
    FROM public.lwb_party_refunds rf
    WHERE rf.cancelled_at IS NULL
' || m);
  EXECUTE d;
END
$do$;
REVOKE ALL ON FUNCTION public.lwb_party_ledger() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_ledger() TO authenticated;

-- Same as lwb_party_ledger_brand_fix.sql + the brand of a refund row.
CREATE OR REPLACE FUNCTION public.lwb_party_ledger_b()
RETURNS TABLE(entry_date date, entry_kind text, customer_name text, ref_no text, order_no text,
              debit numeric, credit numeric, note text, created_at timestamptz, company_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH op AS (
    SELECT public.lwb_party_parent(ob.customer_name) AS parent, ob.as_of_date, ob.amount, ob.updated_at, ob.company_id
    FROM public.lwb_party_opening_balances ob
  ), pp AS (
    SELECT public.lwb_party_parent(p.party) AS parent, p.pay_date, p.amount, p.created_at, p.company_id
    FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
  )
  SELECT l.entry_date, l.entry_kind, l.customer_name, l.ref_no, l.order_no, l.debit, l.credit, l.note, l.created_at,
         CASE l.entry_kind WHEN 'OPENING' THEN o1.company_id WHEN 'PARTY_PAYMENT' THEN p1.company_id
                           WHEN 'PARTY_REFUND' THEN r1.company_id ELSE b.c END
  FROM public.lwb_party_ledger() l
  -- the PO of this party with this number (the one with the Tally bill first), then its brand
  LEFT JOIN LATERAL (
    SELECT public.lwb_order_company(o.id) AS c
    FROM public.orders o
    WHERE nullif(btrim(l.order_no),'') IS NOT NULL AND o.order_no::text = l.order_no
    ORDER BY (public.lwb_party_key(public.lwb_party_parent(o.customer_name)) = public.lwb_party_key(l.customer_name)) DESC,
             EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id) DESC,
             o.order_date DESC NULLS LAST, o.id
    LIMIT 1) b ON true
  LEFT JOIN LATERAL (SELECT op.company_id FROM op WHERE l.entry_kind = 'OPENING' AND op.parent = l.customer_name
                       AND op.as_of_date = l.entry_date AND op.updated_at IS NOT DISTINCT FROM l.created_at
                       AND GREATEST(op.amount,0) = l.debit AND GREATEST(-op.amount,0) = l.credit LIMIT 1) o1 ON true
  LEFT JOIN LATERAL (SELECT pp.company_id FROM pp WHERE l.entry_kind = 'PARTY_PAYMENT' AND pp.parent = l.customer_name
                       AND pp.pay_date = l.entry_date AND pp.created_at IS NOT DISTINCT FROM l.created_at
                       AND pp.amount = l.credit LIMIT 1) p1 ON true
  LEFT JOIN LATERAL (SELECT rf.company_id FROM public.lwb_party_refunds rf WHERE l.entry_kind = 'PARTY_REFUND'
                       AND rf.cancelled_at IS NULL AND rf.created_at = l.created_at AND rf.amount = l.debit LIMIT 1) r1 ON true;
$function$;
REVOKE ALL ON FUNCTION public.lwb_party_ledger_b() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_ledger_b() TO authenticated;

REVOKE ALL ON FUNCTION public.lwb_acc_party_refund(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_acc_party_refund(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

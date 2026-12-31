-- LUXURY WRIST BRAND ERP — OPENING CREDIT IS SET AGAINST BILLS FIRST, THEN KASAR
--
-- Runs by itself when merged to main. Safe to run again. Nothing is dropped.
-- Run it again after: lwb_brand_money_setup.sql, lwb_party_refund_setup.sql, lwb_viha_billing_setup.sql,
-- lwb_kasar_setup.sql, lwb_speed_money_calls_2_setup.sql, lwb_paid_delivered_auto_setup.sql.
--
-- Mohit (31 Dec 2026): bill due Rs 101.15 but ledger only Rs 1.15, because the party had Rs 100 opening Cr.
-- The ledger counted the opening Cr, the bills did not, so kasar was taken for the whole Rs 101.15 and the
-- party then showed Rs 100 advance.
--
-- Now an opening Cr works like a payment already with us: it is one more "receipt" (receipt_id = id of the
-- opening balance row) in lwb_party_receipt_free_b. So every place that sets advance against bills
-- (new bill, new payment, refund) uses it, oldest money first. The ledger itself does not change.
--   * lwb_opening_left(id)        opening not used yet (Dr: the amount; Cr: minus what is still free)
--   * trigger on the opening      changed / removed opening = its splits are taken back and set again
--   * billing, outstanding, credit limit show the opening that is left (bills due are already less by the rest)
--   * bill popup lists the part paid by the opening; "paid = delivered" does not count it as new money
--   * kasar undo: the bill takes free advance / opening again

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Opening still to use. A refund that no payment covered was given back from the opening Cr.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_opening_left(p_id uuid)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN b.amount >= 0 THEN b.amount ELSE -greatest(0, round(-b.amount
      - coalesce((SELECT sum(a.amount) FROM public.lwb_party_allocs a WHERE a.receipt_id = b.id AND a.cancelled_at IS NULL), 0)
      - coalesce((SELECT sum(r.amount - coalesce((SELECT sum(x.amount) FROM public.lwb_party_allocs x
                                                  WHERE x.refund_id = r.id AND x.cancelled_at IS NULL), 0))
                  FROM public.lwb_party_refunds r
                  WHERE r.cancelled_at IS NULL AND r.company_id IS NOT DISTINCT FROM b.company_id
                    AND public.lwb_party_key(public.lwb_party_parent(r.party)) = public.lwb_party_key(public.lwb_party_parent(b.customer_name))), 0), 2)) END
  FROM public.lwb_party_opening_balances b WHERE b.id = p_id;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_opening_left(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Free money of a party and brand: payments + opening Cr
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_party_receipt_free_b(p_parent text, p_company uuid)
RETURNS TABLE(receipt_id uuid, pay_date date, created_at timestamptz, total numeric, free numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT z.receipt_id, z.pay_date, z.created_at, z.total, z.free FROM (
    SELECT r.receipt_id, r.pay_date, r.created_at, r.total,
           round(r.total - COALESCE((SELECT sum(a.amount) FROM public.lwb_party_allocs a
                                     WHERE a.receipt_id = r.receipt_id AND a.cancelled_at IS NULL),0)
             - COALESCE((SELECT sum(m.amount) FROM public.lwb_viha_margin m WHERE m.receipt_id = r.receipt_id),0), 2) AS free
    FROM (SELECT p.receipt_id, min(p.pay_date) AS pay_date, min(p.created_at) AS created_at, sum(p.amount) AS total
          FROM public.lwb_tally_payments p
          WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
            AND p.company_id IS NOT DISTINCT FROM p_company
            AND public.lwb_party_key(public.lwb_party_parent(p.party)) = public.lwb_party_key(p_parent)
          GROUP BY p.receipt_id) r
    UNION ALL
    SELECT b.id, b.as_of_date, b.updated_at, -b.amount, -public.lwb_opening_left(b.id)
    FROM public.lwb_party_opening_balances b
    WHERE b.amount < 0 AND b.company_id IS NOT DISTINCT FROM p_company
      AND public.lwb_party_key(public.lwb_party_parent(b.customer_name)) = public.lwb_party_key(p_parent)) z
  ORDER BY z.pay_date, z.created_at;
$fn$;

-- ---------------------------------------------------------------------------
-- 3. Opening added / changed / removed
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_opening_sync()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.amount = OLD.amount AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id
     AND NEW.customer_name = OLD.customer_name THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_party|' || public.lwb_party_key(public.lwb_party_parent(
    CASE WHEN TG_OP = 'DELETE' THEN OLD.customer_name ELSE NEW.customer_name END))));
  IF TG_OP <> 'INSERT' THEN
    UPDATE public.lwb_party_allocs SET cancelled_at = now(), cancelled_by = coalesce(auth.uid(), OLD.updated_by)
    WHERE receipt_id = OLD.id AND cancelled_at IS NULL;
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.amount < 0 AND NEW.company_id IS NOT NULL AND auth.uid() IS NOT NULL THEN
    BEGIN PERFORM public.lwb_party_apply_b(public.lwb_party_parent(NEW.customer_name), NEW.company_id, NULL);
    EXCEPTION WHEN others THEN NULL; END;
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_opening_sync() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_opening_sync ON public.lwb_party_opening_balances;
CREATE TRIGGER trg_lwb_opening_sync AFTER INSERT OR UPDATE OR DELETE ON public.lwb_party_opening_balances
  FOR EACH ROW EXECUTE FUNCTION public.lwb_opening_sync();

-- ---------------------------------------------------------------------------
-- 4. Kasar undo: the bill first takes money that is free again
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_kasar_cancel(p_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_order uuid;
BEGIN
  IF NOT public.lwb_tally_staff() THEN
    RAISE EXCEPTION 'Only active Accounts or Admin can cancel kasar';
  END IF;
  UPDATE public.lwb_tally_notes SET cancelled_at = now(), cancelled_by = auth.uid()
  WHERE id = p_id AND is_kasar AND cancelled_at IS NULL RETURNING order_id INTO v_order;
  IF NOT FOUND THEN RAISE EXCEPTION 'Kasar entry not found'; END IF;
  BEGIN PERFORM public.lwb_party_refit(v_order); EXCEPTION WHEN others THEN NULL; END;
  RETURN 'CANCELLED';
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 5. Small changes in the live functions (the rest of each function stays as it is)
-- ---------------------------------------------------------------------------
DO $patch$
DECLARE x record; d text;
BEGIN
  FOR x IN SELECT * FROM (VALUES
    ('lwb_party_billing(integer)', 'sum(b.amount) AS amt', 'sum(public.lwb_opening_left(b.id)) AS amt'),
    ('lwb_sales_outstanding(integer)', 'sum(b.amount) AS amt', 'sum(public.lwb_opening_left(b.id)) AS amt'),
    ('lwb_party_credit(text,uuid)', 'SELECT coalesce(sum(b.amount), 0), min(b.as_of_date)', 'SELECT coalesce(sum(public.lwb_opening_left(b.id)), 0), min(b.as_of_date)'),
    ('lwb_party_credit(text,uuid)', 'f WHERE f.free > 0;',
       'f WHERE f.free > 0 AND NOT EXISTS (SELECT 1 FROM public.lwb_party_opening_balances ob WHERE ob.id = f.receipt_id);'),
    ('lwb_paid_deliver_sweep()', 'WHERE z.order_id = o.id AND z.cancelled_at IS NULL)',
       'WHERE z.order_id = o.id AND z.cancelled_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_party_opening_balances ob WHERE ob.id = z.receipt_id))'),
    ('lwb_order_payments(uuid[])', E'  WHERE a.cancelled_at IS NULL\n  ORDER BY 1, 3;',
       E'  WHERE a.cancelled_at IS NULL\n  UNION ALL\n'
       '  SELECT a.order_id, ob.as_of_date, a.created_at, ''OPENING''::text, ''OPENING''::text, a.amount, ''Opening balance''::text, NULL::text, ''RECEIVED''::text\n'
       '  FROM public.lwb_party_allocs a\n  JOIN ids ON ids.id = a.order_id\n'
       '  JOIN public.lwb_party_opening_balances ob ON ob.id = a.receipt_id\n  WHERE a.cancelled_at IS NULL\n  ORDER BY 1, 3;')
    ) v(fn, old, new) LOOP
    d := pg_get_functiondef(('public.' || x.fn)::regprocedure);
    CONTINUE WHEN position(x.new IN d) > 0;
    IF position(x.old IN d) = 0 THEN RAISE EXCEPTION 'lwb_opening_credit: text to change in % not found', x.fn; END IF;
    EXECUTE replace(d, x.old, x.new);
  END LOOP;
END
$patch$;

-- ---------------------------------------------------------------------------
-- 6. Once: four kasar entries that also covered the opening Cr (Mohit's OK, 31 Dec 2026).
--    Old entry is cancelled (kept), the real difference is entered on the same date.
-- ---------------------------------------------------------------------------
DO $once$
DECLARE x record; n public.lwb_tally_notes%ROWTYPE; v_admin uuid;
BEGIN
  FOR x IN SELECT * FROM (VALUES
    ('ffeca462-3f16-4918-a286-ad77fbba12ca'::uuid, 101.15, 1.15),
    ('536607f4-ce85-4c28-ae1d-7fb22b368c6c'::uuid, 210.00, 0.00),
    ('1b0b5ab6-cecf-4fbc-98a5-f6dcb050be9a'::uuid,  31.00, 1.00),
    ('b9ec7326-21e0-42c7-afad-df13510a9109'::uuid,   1.00, 0.00)) v(id, was, now_amt) LOOP
    SELECT * INTO n FROM public.lwb_tally_notes t WHERE t.id = x.id AND t.is_kasar AND t.cancelled_at IS NULL AND t.amount = x.was FOR UPDATE;
    CONTINUE WHEN NOT FOUND;
    SELECT p.id INTO v_admin FROM public.user_profiles p JOIN public.lwb_party_opening_balances b ON b.updated_by = p.id
    WHERE lower(btrim(p.role)) = 'admin' AND p.active LIMIT 1;
    UPDATE public.lwb_tally_notes SET cancelled_at = now(), cancelled_by = v_admin WHERE id = n.id;
    IF x.now_amt > 0 THEN
      INSERT INTO public.lwb_tally_notes (order_id, kind, note_no, note_date, amount, reason, created_by, is_kasar)
      VALUES (n.order_id, 'CREDIT', 'KASAR-2', n.note_date, x.now_amt,
              'Kasar (party paid less) · corrected, was Rs ' || x.was || ' with the opening credit', n.created_by, true);
    END IF;
  END LOOP;
END
$once$;

-- ---------------------------------------------------------------------------
-- 7. Opening Cr of today: set against the bills still due (as the person who entered the opening)
-- ---------------------------------------------------------------------------
DO $fill$
DECLARE b record; v_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
BEGIN
  FOR b IN SELECT DISTINCT public.lwb_party_parent(o.customer_name) AS parent, o.company_id, o.updated_by
           FROM public.lwb_party_opening_balances o
           WHERE o.amount < 0 AND o.company_id IS NOT NULL AND o.updated_by IS NOT NULL LOOP
    PERFORM set_config('request.jwt.claim.sub', b.updated_by::text, true);
    PERFORM pg_advisory_xact_lock(hashtext('lwb_party|' || public.lwb_party_key(b.parent)));
    PERFORM public.lwb_party_apply_b(b.parent, b.company_id, NULL);
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub', v_sub, true);
END
$fill$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Result: how many bills now have opening Cr set against them
SELECT 'opening credit set against bills' AS item,
       (SELECT count(*) FROM public.lwb_party_allocs a JOIN public.lwb_party_opening_balances b ON b.id = a.receipt_id
        WHERE a.cancelled_at IS NULL)::text AS value;

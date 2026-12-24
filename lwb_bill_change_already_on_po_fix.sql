-- LUXURY WRIST BRAND ERP — PO CHANGE: APPROVE WORKS WHEN THE SAME CHANGE IS ALREADY ON THE PO
--
-- Applied automatically on merge (Supabase apply workflow), after lwb_bill_change_loaded_later_fix.sql and
-- lwb_bill_change_po_note_setup.sql. Safe to run again.
--
-- Mohit (24 Dec 2026): LXY-00836 and LXY-00704 stayed in Order change approval for a month. Accounts asked the
-- change, then the Sales Head made the same change with Edit PO, and the goods were loaded, billed and paid.
-- Approve stopped with "STALE: PO lines changed after this request", so the request could not be approved.
--
-- 1. lwb_bill_change_on_po(change): true when every asked line is already on the PO (item, qty and rate).
-- 2. lwb_bill_change_apply: such a change only closes. PO lines and godown stock are not moved a second time.
--    The Tally bill moves only when it still has the old value.
-- 3. Tally round off: a bill of 1,48,501 for a new value of 1,48,500 counts as already at the new value
--    (before, a difference of Rs 1 took the change off the bill twice).
-- A PO that differs from both the old and the asked lines still stops with STALE, as before.
-- This file changes no order, bill, stock or request by itself.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_bill_change_on_po(p_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(bool_and(CASE
           WHEN (l->>'qty')::numeric = 0 THEN NOT EXISTS (
             SELECT 1 FROM public.order_items i WHERE i.order_id = c.order_id AND i.id::text = l->>'item_id'
                AND CASE WHEN q.col = 'loaded_qty' THEN coalesce(i.loaded_qty,0) ELSE coalesce(i.approved_qty, i.ordered_qty, 0) END <> 0)
           ELSE EXISTS (
             SELECT 1 FROM public.order_items i WHERE i.order_id = c.order_id
                AND (coalesce(l->>'item_id','') = '' OR i.id::text = l->>'item_id')
                AND upper(btrim(i.sku_name::text)) = upper(btrim(l->>'sku'))
                AND coalesce(i.rate,0) = (l->>'rate')::numeric
                AND CASE WHEN q.col = 'loaded_qty' THEN coalesce(i.loaded_qty,0) ELSE coalesce(i.approved_qty, i.ordered_qty, 0) END = (l->>'qty')::numeric)
         END), false)
  FROM public.lwb_bill_changes c
  JOIN public.orders o ON o.id = c.order_id
  CROSS JOIN LATERAL (SELECT public.lwb_bill_qty_col(o.status::text) AS col) q
  CROSS JOIN LATERAL jsonb_array_elements(c.lines) l
  WHERE c.id = p_id;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_bill_change_on_po(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_bill_change_apply(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  c public.lwb_bill_changes%ROWTYPE;
  l jsonb;
  v_cur record;
  v_qty numeric;
  v_t record;
  v_idx int := 0;
  v_i int := 0;
  v_b jsonb;
  v_new jsonb := '[]'::jsonb;
  v_applied jsonb;
  v_snap jsonb;
  v_o record;
  v_on_po boolean;
BEGIN
  SELECT * INTO c FROM public.lwb_bill_changes WHERE id = p_id FOR UPDATE;
  -- Asked before loading, PO loaded since (19 Nov 2026, LXY-00441): the change now counts the loaded qty,
  -- so the loaded qty, approved qty, godown stock and PO total all follow it (as the approval popup shows).
  SELECT o.status::text AS st INTO v_o FROM public.orders o WHERE o.id = c.order_id;
  -- The same change is already on the PO (Sales Head changed the PO directly): lines and stock are left alone.
  v_on_po := public.lwb_bill_change_on_po(p_id);
  IF v_on_po THEN
    UPDATE public.lwb_bill_changes SET qty_col = public.lwb_bill_qty_col(v_o.st), ok_synced = true WHERE id = p_id;
    c.qty_col := public.lwb_bill_qty_col(v_o.st);
    IF c.qty_col = 'loaded_qty' THEN      -- approved = the asked qty too, so the bill shows no false "Short"
      UPDATE public.order_items i SET approved_qty = i.loaded_qty
        FROM jsonb_array_elements(c.lines) x
       WHERE i.order_id = c.order_id AND i.id::text = x->>'item_id' AND i.approved_qty IS DISTINCT FROM i.loaded_qty;
    END IF;
  ELSE
  IF c.qty_col = 'approved_qty' AND public.lwb_bill_qty_col(v_o.st) = 'loaded_qty' THEN
    FOR l IN SELECT * FROM jsonb_array_elements(c.lines) LOOP
      CONTINUE WHEN coalesce(l->>'item_id','') = '';
      SELECT btrim(i.sku_name::text) AS sku, coalesce(i.loaded_qty,0) AS qty INTO v_cur
        FROM public.order_items i WHERE i.order_id = c.order_id AND i.id::text = l->>'item_id';
      IF FOUND AND v_cur.qty <> (l->>'qty_old')::numeric THEN
        RAISE EXCEPTION 'STALE: this change was asked before loading, and % was loaded % (not %). Send it back; Accounts should send the change again on the loaded qty.',
          l->>'sku_old', v_cur.qty, l->>'qty_old';
      END IF;
    END LOOP;
    UPDATE public.lwb_bill_changes SET qty_col = 'loaded_qty' WHERE id = p_id;
    c.qty_col := 'loaded_qty';
  END IF;
  -- the PO must still be as it was when the change was asked
  FOR l IN SELECT * FROM jsonb_array_elements(c.lines) LOOP
    CONTINUE WHEN coalesce(l->>'item_id','') = '';
    SELECT btrim(i.sku_name::text) AS sku, coalesce(i.rate,0) AS rate,
           CASE WHEN c.qty_col = 'loaded_qty' THEN coalesce(i.loaded_qty,0) ELSE coalesce(i.approved_qty, i.ordered_qty, 0) END AS qty
      INTO v_cur FROM public.order_items i WHERE i.order_id = c.order_id AND i.id::text = l->>'item_id';
    IF NOT FOUND OR upper(v_cur.sku) <> upper(l->>'sku_old') OR v_cur.qty <> (l->>'qty_old')::numeric
       OR v_cur.rate <> (l->>'rate_old')::numeric THEN
      RAISE EXCEPTION 'STALE: PO lines changed after this request (%). Accounts should send the change again.', l->>'sku_old';
    END IF;
  END LOOP;

  -- after loading: godown stock follows the change (lwb_bill_change_stock_setup.sql)
  IF to_regprocedure('public.lwb_bill_change_stock_before(uuid)') IS NOT NULL THEN
    EXECUTE 'SELECT public.lwb_bill_change_stock_before($1)' INTO v_snap USING p_id;
  END IF;

  FOR l IN SELECT * FROM jsonb_array_elements(c.lines) LOOP
    v_qty := (l->>'qty')::numeric;
    IF coalesce(l->>'item_id','') = '' THEN
      INSERT INTO public.order_items (order_id, sku_name, ordered_qty, approved_qty, loaded_qty, rate, unit_weight, amount, total_weight, entry_uom)
      VALUES (c.order_id, l->>'sku', 0, v_qty, CASE WHEN c.qty_col = 'loaded_qty' THEN v_qty ELSE 0 END,
              (l->>'rate')::numeric, 0, v_qty * (l->>'rate')::numeric, 0, 'CS');
    ELSIF c.qty_col = 'loaded_qty' THEN
      UPDATE public.order_items SET sku_name = l->>'sku', rate = (l->>'rate')::numeric, loaded_qty = v_qty
      WHERE order_id = c.order_id AND id::text = l->>'item_id';
    ELSE
      UPDATE public.order_items SET sku_name = l->>'sku', rate = (l->>'rate')::numeric, approved_qty = v_qty,
             amount = v_qty * (l->>'rate')::numeric
      WHERE order_id = c.order_id AND id::text = l->>'item_id';
    END IF;
  END LOOP;
  IF v_snap IS NOT NULL THEN
    EXECUTE 'SELECT public.lwb_bill_change_stock_after($1, $2)' USING p_id, v_snap;
  END IF;

  END IF;

  -- Tally bill already entered: its amount follows the approved value (the chosen bill line takes the difference)
  SELECT t.amount, t.bills INTO v_t FROM public.lwb_tally_invoices t WHERE t.order_id = c.order_id FOR UPDATE;
  -- Tally bill already at the new value (Tally round off: within Rs 5 and nearer to the new value than the old):
  -- leave it as it is. Change already on the PO: the bill moves only when it still has the old value.
  IF FOUND AND v_t.amount IS NOT NULL AND c.diff <> 0
     AND ((abs(v_t.amount - c.new_value) <= 5 AND abs(v_t.amount - c.new_value) < abs(v_t.amount - c.old_value))
          OR (v_on_po AND abs(v_t.amount - c.old_value) > 5)) THEN
    v_applied := jsonb_build_object('no', c.bill_no, 'from', v_t.amount, 'to', v_t.amount, 'already', true);
  ELSIF FOUND AND v_t.amount IS NOT NULL AND c.diff <> 0 THEN
    IF round(v_t.amount + c.diff, 2) <= 0 THEN
      RAISE EXCEPTION 'The Tally bill % would go to zero or below. Use a credit note instead.', v_t.amount;
    END IF;
    IF jsonb_array_length(coalesce(v_t.bills,'[]'::jsonb)) > 0 THEN
      FOR v_b IN SELECT * FROM jsonb_array_elements(v_t.bills) LOOP
        IF c.bill_no IS NOT NULL AND upper(btrim(v_b->>'no')) = upper(btrim(c.bill_no)) THEN v_idx := v_i; END IF;
        v_i := v_i + 1;
      END LOOP;
      v_i := 0;
      FOR v_b IN SELECT * FROM jsonb_array_elements(v_t.bills) LOOP
        IF v_i = v_idx THEN
          IF round((v_b->>'amount')::numeric + c.diff, 2) <= 0 THEN
            RAISE EXCEPTION 'Bill % would go to zero or below. Choose another bill or use a credit note.', v_b->>'no';
          END IF;
          v_applied := jsonb_build_object('no', v_b->>'no', 'firm', v_b->>'firm', 'from', (v_b->>'amount')::numeric,
                                          'to', round((v_b->>'amount')::numeric + c.diff, 2));
          v_b := jsonb_set(v_b, '{amount}', to_jsonb(round((v_b->>'amount')::numeric + c.diff, 2)));
        END IF;
        v_new := v_new || v_b;
        v_i := v_i + 1;
      END LOOP;
    ELSE
      v_applied := jsonb_build_object('no', NULL, 'from', v_t.amount, 'to', round(v_t.amount + c.diff, 2));
    END IF;
    UPDATE public.lwb_tally_invoices
       SET amount = round(amount + c.diff, 2),
           bills = CASE WHEN jsonb_array_length(coalesce(bills,'[]'::jsonb)) > 0 THEN v_new ELSE bills END
     WHERE order_id = c.order_id;
  END IF;
  UPDATE public.lwb_bill_changes SET bill_applied = v_applied WHERE id = p_id;
  RETURN v_applied;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_bill_change_apply(uuid) FROM PUBLIC, anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Result: true
SELECT 'PO change apply: same change already on the PO' AS item,
  (pg_get_functiondef('public.lwb_bill_change_apply(uuid)'::regprocedure) LIKE '%lwb_bill_change_on_po%')::text AS ok;

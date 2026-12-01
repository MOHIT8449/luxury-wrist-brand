-- LUXURY WRIST BRAND ERP — PO CHANGED AFTER LOADING: NO FALSE "SHORT" ON THE BILL
--
-- Applied automatically on merge (Supabase apply workflow), after lwb_order_delete_cancel_setup.sql. Safe to run again.
--
-- Mohit (1 Dec 2026): LXY-00855 RAVI SALES (GOPI PURA). Accounts > Make bill showed "Short 144 CS" and the
-- bill popup "17G RS 70/- · PO 0 · OK 144 · Loaded 0 · Short at loading 144 CS", though the full goods were
-- delivered. Reason: the Sales Head added 17G RS 70/- (144 CS) with Edit PO after the vehicle was already
-- loaded. lwb_head_modify_order saved a new line with loaded qty 0, and after loading nobody loads again, so
-- the bill (which counts loaded qty after loading) took 0 cases: loaded value Rs 1,99,680 instead of
-- Rs 2,99,616, and "Short 144 CS".
--
-- 1. lwb_head_modify_order: when the PO is loaded / billed (status loaded or invoiced), a new line gets
--    loaded qty = its cases, and a changed line's loaded qty follows the new cases (up as well as down).
--    While loading is still going on (status loading) nothing changes: the Godown Manager enters the loaded qty.
-- 2. LXY-00855: 17G RS 70/- loaded qty 0 -> 144 (the approved cases). Nothing else on the PO changes.
-- No bill, payment, ledger or Tally data is changed by this file.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Modify while loading / loaded / billed (before delivery): Admin / Sales Head.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_head_modify_order(p_order_id uuid, p_items jsonb, p_note text, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_o public.orders%ROWTYPE;
  v_st text;
  v_old public.order_items%ROWTYPE;
  e jsonb;
  v_id uuid;
  v_sku text;
  v_qty numeric;
  v_rate numeric;
  v_wt numeric;
  v_keep uuid[] := '{}';
  v_seen text[] := '{}';
  v_changes text[] := '{}';
  v_any boolean := false;
  v_by text;
  v_msg text;
BEGIN
  IF public.lwb_order_actor_role() NOT IN ('admin','manager') THEN
    RAISE EXCEPTION 'Only Admin or Sales Head can modify an order after loading starts.';
  END IF;
  IF length(btrim(coalesce(p_reason,''))) < 3 THEN RAISE EXCEPTION 'Write why the order is changed (e.g. market cancelled 5 CS).'; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found (deleted?). Refresh the page.'; END IF;
  v_st := lower(btrim(coalesce(v_o.status,'')));
  IF v_st NOT IN ('loading','loaded','invoiced') THEN
    RAISE EXCEPTION 'Order % is %. This change is only for loading / loaded orders; refresh the page.', v_o.order_no, coalesce(v_o.status,'pending');
  END IF;
  IF public.lwb_order_is_delivered(p_order_id, v_o.status) THEN
    RAISE EXCEPTION 'Order % is already delivered. Use Sales Return instead.', v_o.order_no;
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'An order needs at least one SKU. To drop the whole order, use Cancel Order.';
  END IF;

  -- Check every line first.
  FOR e IN SELECT v FROM jsonb_array_elements(p_items) AS t(v) LOOP
    v_sku := btrim(coalesce(e->>'sku_name',''));
    IF v_sku = '' THEN RAISE EXCEPTION 'Every line needs an SKU.'; END IF;
    IF upper(v_sku) = ANY(v_seen) THEN RAISE EXCEPTION '% is on two lines. Put all its cases on one line.', v_sku; END IF;
    v_seen := v_seen || upper(v_sku);
    IF coalesce(e->>'approved_qty','') !~ '^\d{1,6}$' THEN RAISE EXCEPTION 'Enter whole cases for %.', v_sku; END IF;
    IF coalesce(e->>'rate','') !~ '^\d{1,7}(\.\d+)?$' THEN RAISE EXCEPTION 'Enter a valid rate for %.', v_sku; END IF;
    IF coalesce(e->>'unit_weight','0') !~ '^\d{1,6}(\.\d+)?$' THEN RAISE EXCEPTION 'Enter a valid weight for %.', v_sku; END IF;
    IF (e->>'approved_qty')::int > 0 THEN v_any := true; END IF;
    v_id := CASE WHEN coalesce(e->>'id','') ~* '^[0-9a-f-]{36}$' THEN (e->>'id')::uuid END;
    IF v_id IS NOT NULL THEN
      SELECT * INTO v_old FROM public.order_items WHERE id = v_id AND order_id = p_order_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'A SKU line of this order was changed by someone else. Refresh the page.'; END IF;
      v_keep := v_keep || v_id;
    END IF;
    IF (v_id IS NULL OR upper(btrim(v_old.sku_name)) <> upper(v_sku))
       AND NOT EXISTS (SELECT 1 FROM public.sku_master s WHERE upper(btrim(s.sku_name)) = upper(v_sku)) THEN
      RAISE EXCEPTION 'Select % from SKU Master.', v_sku;
    END IF;
  END LOOP;
  IF NOT v_any THEN RAISE EXCEPTION 'At least one SKU needs cases above 0. To drop the whole order, use Cancel Order.'; END IF;

  -- Lines taken off the order.
  FOR v_old IN SELECT * FROM public.order_items WHERE order_id = p_order_id AND NOT (id = ANY(v_keep)) ORDER BY id LOOP
    DELETE FROM public.order_items WHERE id = v_old.id;
    v_changes := v_changes || (v_old.sku_name || ' removed (' || coalesce(v_old.approved_qty, v_old.ordered_qty, 0) || ' CS)');
  END LOOP;

  FOR e IN SELECT v FROM jsonb_array_elements(p_items) AS t(v) LOOP
    v_sku := btrim(e->>'sku_name');
    v_qty := (e->>'approved_qty')::int;
    v_rate := (e->>'rate')::numeric;
    v_wt := coalesce(nullif(e->>'unit_weight',''),'0')::numeric;
    v_id := CASE WHEN coalesce(e->>'id','') ~* '^[0-9a-f-]{36}$' THEN (e->>'id')::uuid END;
    IF v_id IS NOT NULL THEN
      SELECT * INTO v_old FROM public.order_items WHERE id = v_id;
      IF coalesce(v_old.approved_qty, 0) <> v_qty OR coalesce(v_old.rate, 0) <> v_rate
         OR upper(btrim(v_old.sku_name)) <> upper(v_sku) THEN
        v_changes := v_changes || (v_sku || ' ' || coalesce(v_old.approved_qty, 0) || '→' || v_qty || ' CS' ||
          CASE WHEN coalesce(v_old.rate, 0) <> v_rate THEN ' @ ₹' || v_rate ELSE '' END ||
          CASE WHEN coalesce(v_old.loaded_qty, 0) > v_qty OR (v_st IN ('loaded','invoiced') AND coalesce(v_old.loaded_qty, 0) <> v_qty)
               THEN ' (loaded ' || coalesce(v_old.loaded_qty, 0) || '→' || v_qty || ')' ELSE '' END);
      END IF;
      UPDATE public.order_items SET sku_name = v_sku, approved_qty = v_qty, rate = v_rate, unit_weight = v_wt,
        amount = v_qty * v_rate, total_weight = v_qty * v_wt,
        -- loaded / billed: the vehicle is already loaded, so the loaded qty follows the new cases (up or down)
        loaded_qty = CASE WHEN v_st IN ('loaded','invoiced') THEN v_qty
                          WHEN coalesce(loaded_qty, 0) > v_qty THEN v_qty ELSE loaded_qty END
      WHERE id = v_id;
    ELSE
      INSERT INTO public.order_items (order_id, sku_name, ordered_qty, approved_qty, loaded_qty, rate, unit_weight, amount, total_weight)
      -- loaded / billed: nobody loads again, so a new line is loaded with its cases (was 0 = "Short" on the bill)
      VALUES (p_order_id, v_sku, 0, v_qty, CASE WHEN v_st IN ('loaded','invoiced') THEN v_qty ELSE 0 END,
              v_rate, v_wt, v_qty * v_rate, v_qty * v_wt);
      v_changes := v_changes || (v_sku || ' added ' || v_qty || ' CS');
    END IF;
  END LOOP;

  UPDATE public.orders o SET total_qty = t.q, total_amount = t.a, total_weight = t.w,
    manager_note = CASE WHEN p_note IS NULL THEN o.manager_note ELSE nullif(btrim(p_note),'') END
  FROM (SELECT sum(coalesce(approved_qty,0)) q, sum(coalesce(amount,0)) a, sum(coalesce(total_weight,0)) w
        FROM public.order_items WHERE order_id = p_order_id) t
  WHERE o.id = p_order_id;

  IF cardinality(v_changes) > 0 THEN
    SELECT full_name INTO v_by FROM public.user_profiles WHERE id = auth.uid();
    INSERT INTO public.lwb_order_audit (order_id, order_no, action, reason, details, done_by, done_by_name)
    VALUES (p_order_id, v_o.order_no, 'MODIFY', btrim(p_reason),
      jsonb_build_object('status', v_o.status, 'changes', to_jsonb(v_changes)), auth.uid(), v_by);
    v_msg := concat_ws(' · ', v_o.order_no, v_o.customer_name,
      'changed at ' || public.lwb_order_stage_name(v_o.status), 'by ' || coalesce(v_by, 'Sales Head'))
      || ': ' || array_to_string(v_changes, ', ') || '. Reason: ' || btrim(p_reason) || '.'
      || ' Load / deliver only the new cases.';
    PERFORM public.lwb_order_crew_notify(p_order_id, 'Order Changed During Loading', v_msg, 'ORDER_EDITED',
      v_st IN ('loaded','invoiced'));
  END IF;
  RETURN jsonb_build_object('order_no', v_o.order_no, 'changed', cardinality(v_changes), 'changes', to_jsonb(v_changes));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_head_modify_order(uuid, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_head_modify_order(uuid, jsonb, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. LXY-00855: the line added after loading gets its loaded qty
-- ---------------------------------------------------------------------------
DO $do$
DECLARE v_order uuid; v_item uuid; v_appr numeric; v_load numeric; v_n int;
BEGIN
  SELECT id INTO v_order FROM public.orders WHERE order_no = 'LXY-00855';
  IF v_order IS NULL THEN RAISE EXCEPTION 'LXY-00855 not found'; END IF;
  SELECT count(*) INTO v_n FROM public.order_items
   WHERE order_id = v_order AND upper(btrim(sku_name)) LIKE '17G RS 70%';
  IF v_n <> 1 THEN RAISE EXCEPTION 'LXY-00855: expected 1 line 17G RS 70, found %', v_n; END IF;
  SELECT id, coalesce(approved_qty, 0), coalesce(loaded_qty, 0) INTO v_item, v_appr, v_load
    FROM public.order_items WHERE order_id = v_order AND upper(btrim(sku_name)) LIKE '17G RS 70%';
  IF v_load = v_appr THEN RETURN; END IF;                      -- already fixed (file run again)
  IF v_appr <> 144 OR v_load <> 0 THEN
    RAISE EXCEPTION 'LXY-00855 17G RS 70: approved % loaded % (expected 144 / 0), left as it is', v_appr, v_load;
  END IF;
  UPDATE public.order_items SET loaded_qty = v_appr WHERE id = v_item;
  IF to_regclass('public.lwb_order_audit') IS NOT NULL THEN
    INSERT INTO public.lwb_order_audit (order_id, order_no, action, reason, details, done_by, done_by_name)
    VALUES (v_order, 'LXY-00855', 'MODIFY', 'Line added after loading had loaded qty 0 (full goods delivered)',
      jsonb_build_object('changes', jsonb_build_array('17G RS 70/- loaded 0→144 CS')), NULL, 'System fix (1 Dec 2026)');
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Find other POs with the same problem (line added after loading, loaded qty 0):
-- SELECT o.order_no, o.customer_name, o.status, i.sku_name, i.ordered_qty, i.approved_qty, i.loaded_qty
--   FROM public.order_items i JOIN public.orders o ON o.id = i.order_id
--  WHERE coalesce(i.loaded_qty, 0) = 0 AND coalesce(i.approved_qty, 0) > 0
--    AND lower(o.status) NOT IN ('pending','approved','draft','cancelled','rejected','loading')
--    AND EXISTS (SELECT 1 FROM public.order_items x WHERE x.order_id = o.id AND coalesce(x.loaded_qty, 0) > 0)
--  ORDER BY o.order_no;

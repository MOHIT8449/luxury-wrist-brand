-- LUXURY WRIST BRAND ERP — WHO MOVES A PO STEP (LOADED / OUT FOR DELIVERY / DELIVERED) AND WHO FIXES QTY AFTER DELIVERY
--
-- Runs by itself when merged to main (after lwb_admin_mark_load_deliver_setup.sql, lwb_po_out_for_delivery_setup.sql,
-- lwb_gate_pass_setup.sql, lwb_bill_change_setup.sql, lwb_bill_change_sales_head_setup.sql). Safe to run again.
-- Nothing is dropped or deleted.
--
-- Mohit (30 Nov 2026, from 1 Dec 2026):
--   * Mark Loaded      : only the Godown Manager doing the loading (Loading & Dispatch), or Admin.
--   * Out for delivery : only today's Gate Pass holder (gate-pass.html), or Admin   (lwb_gate_out / lwb_mark_out_for_delivery).
--   * Mark Delivered   : only the driver (Driver Delivery), or Admin.
--   * Sales Head only views the steps and follows up; he cannot press them any more.
--   * Market return goods are checked by the Godown Manager / Gate Pass holder (or Admin), not by the Sales Head.
--   * Accounts can no longer change PO items before / at loading. After delivery a qty / SKU / rate mismatch is fixed by:
--       - Sales Head: saved at once, and every Accounts login gets the task "Tally this mismatch" (update the Tally bill);
--       - Accounts: sent to the Sales Head (or Admin) for OK, nothing changes until then;
--       - Admin: saved at once, any time (as before).
--
-- This file:
--   1. trigger lwb_orders_step_role_guard on orders: status -> loading / loaded only by a Godown Manager or Admin
--      (a Rajnigandha quick slip PO is made loaded by its slip, still allowed); status -> delivered / closed /
--      completed only by a driver or Admin. (The loading guard of lwb_loading_workflow_setup.sql still checks that
--      the Godown Manager is the one the vehicle was given to.)
--   2. trigger lwb_return_goods_role_guard on lwb_driver_delivery_returns: goods received (checked) only by a
--      Godown Manager or Admin (every receive function, old and new).
--   3. lwb_po_delivered(order): driver report Delivered / Partial, Admin "Delivered" mark, status delivered; a Self
--      Pickup / Direct Vehicle / quick slip PO counts as delivered once loaded (the goods left with the party).
--   4. lwb_bill_change_request: Accounts / Sales Head only after delivery (rules above). lwb_bill_change_items tells
--      the popup if the PO is delivered and who is asking (role).

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. orders: who may move a PO to Loading / Loaded and to Delivered
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_orders_step_role_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text;
  v_new text := lower(btrim(coalesce(NEW.status::text,'')));
  v_old text := lower(btrim(coalesce(OLD.status::text,'')));
  v_slip boolean := false;
BEGIN
  IF v_new = v_old OR auth.uid() IS NULL THEN RETURN NEW; END IF;
  v_role := public.lwb_active_role();
  IF v_role = 'admin' THEN RETURN NEW; END IF;

  -- Loading / Loaded (going forward): the Godown Manager doing the loading
  IF v_new IN ('loading','loaded')
     AND v_old NOT IN ('loading','loaded','invoiced','dispatched','delivered','closed','completed') OR (v_new = 'loaded' AND v_old = 'loading') THEN
    IF v_role = 'warehouse' THEN RETURN NEW; END IF;
    -- Rajnigandha quick slip: the slip itself makes the PO loaded (no loading step)
    IF to_regclass('public.lwb_quick_slips') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.lwb_quick_slips s WHERE s.order_id = $1)' INTO v_slip USING NEW.id;
    END IF;
    IF v_slip THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Only the Godown Manager doing the loading (or Admin) can mark % loaded. Sales Head can view and follow up.', coalesce(NEW.order_no::text,'this PO');
  END IF;

  -- Delivered: the driver
  IF v_new IN ('delivered','closed','completed') AND v_old NOT IN ('delivered','closed','completed') THEN
    IF v_role = 'driver' THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Only the driver (or Admin) can mark % delivered. Sales Head can view and follow up.', coalesce(NEW.order_no::text,'this PO');
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_orders_step_role_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_orders_step_role_guard ON public.orders;
CREATE TRIGGER trg_lwb_orders_step_role_guard
BEFORE UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.lwb_orders_step_role_guard();

-- ---------------------------------------------------------------------------
-- 2. Market return goods: checked by the Godown Manager / Gate Pass holder (or Admin)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_return_goods_role_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF OLD.goods_received_at IS NULL AND NEW.goods_received_at IS NOT NULL AND auth.uid() IS NOT NULL
     AND coalesce(public.lwb_active_role(),'') NOT IN ('warehouse','admin') THEN
    RAISE EXCEPTION 'Return goods are checked by the Godown Manager or the Gate Pass holder (or Admin). Sales Head can view and follow up.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_return_goods_role_guard() FROM PUBLIC, anon, authenticated;
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
             AND table_name = 'lwb_driver_delivery_returns' AND column_name = 'goods_received_at') THEN
    DROP TRIGGER IF EXISTS trg_lwb_return_goods_role_guard ON public.lwb_driver_delivery_returns;
    CREATE TRIGGER trg_lwb_return_goods_role_guard
    BEFORE UPDATE OF goods_received_at ON public.lwb_driver_delivery_returns
    FOR EACH ROW EXECUTE FUNCTION public.lwb_return_goods_role_guard();
  END IF;
END
$do$;

-- ---------------------------------------------------------------------------
-- 3. Is the PO delivered (goods with the party)?
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_po_delivered(p_order uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_st text; v_tr text; v_ok boolean := false;
BEGIN
  SELECT lower(btrim(coalesce(o.status::text,''))),
         upper(btrim(split_part(coalesce(to_jsonb(o) ->> 'transportation',''), '|', 1)))
    INTO v_st, v_tr FROM public.orders o WHERE o.id = p_order;
  IF NOT FOUND THEN RETURN false; END IF;
  IF v_st IN ('delivered','closed','completed') THEN RETURN true; END IF;
  IF to_regclass('public.lwb_delivery_reports') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = $1 AND d.delivery_status IN (''DELIVERED'',''PARTIAL''))'
      INTO v_ok USING p_order;
    IF v_ok THEN RETURN true; END IF;
  END IF;
  IF to_regclass('public.lwb_admin_order_marks') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = $1 AND m.kind = ''DELIVERED'')'
      INTO v_ok USING p_order;
    IF v_ok THEN RETURN true; END IF;
  END IF;
  -- Self Pickup / Direct Vehicle / quick slip: no driver report; the goods left with the party at loading
  IF v_st IN ('loaded','invoiced','dispatched') THEN
    IF v_tr LIKE 'SELF%' OR v_tr LIKE 'DIRECT%' THEN RETURN true; END IF;
    IF to_regclass('public.lwb_quick_slips') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.lwb_quick_slips s WHERE s.order_id = $1)' INTO v_ok USING p_order;
      IF v_ok THEN RETURN true; END IF;
    END IF;
  END IF;
  RETURN false;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_po_delivered(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_po_delivered(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Sales Head fixed a delivered PO -> task "Tally this mismatch" for every Accounts login
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_po_mismatch_task(p_change uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  c public.lwb_bill_changes%ROWTYPE;
  v_o record; v_by text; v_title text; v_det text; v_lines text; v_bill text;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_n integer := 0; v_id bigint; u record;
BEGIN
  SELECT * INTO c FROM public.lwb_bill_changes WHERE id = p_change;
  IF NOT FOUND THEN RETURN 0; END IF;
  SELECT o.order_no::text AS order_no, btrim(o.customer_name::text) AS party INTO v_o FROM public.orders o WHERE o.id = c.order_id;
  SELECT coalesce(nullif(btrim(p.full_name),''),'Sales Head') INTO v_by FROM public.user_profiles p WHERE p.id = c.requested_by;
  SELECT string_agg(
           CASE WHEN l->>'item_id' IS NULL THEN (l->>'sku') || ' added ' || (l->>'qty') || ' CS'
                WHEN (l->>'qty')::numeric = 0 THEN (l->>'sku_old') || ' removed (' || (l->>'qty_old') || ' CS)'
                ELSE (l->>'sku') || CASE WHEN upper(l->>'sku') <> upper(coalesce(l->>'sku_old','')) THEN ' (was ' || (l->>'sku_old') || ')' ELSE '' END
                     || CASE WHEN (l->>'qty')::numeric <> (l->>'qty_old')::numeric THEN ' ' || (l->>'qty_old') || ' → ' || (l->>'qty') || ' CS' ELSE '' END
                     || CASE WHEN coalesce(l->>'rate_old','') <> '' AND (l->>'rate')::numeric <> (l->>'rate_old')::numeric
                             THEN ' · rate ' || (l->>'rate_old') || ' → ' || (l->>'rate') ELSE '' END END, '; ')
    INTO v_lines FROM jsonb_array_elements(c.lines) l;
  v_bill := (SELECT t.invoice_no FROM public.lwb_tally_invoices t WHERE t.order_id = c.order_id);
  v_title := left('🧾 Tally this mismatch: ' || coalesce(v_o.order_no,'PO') || ' · ' || coalesce(v_o.party,''), 150);
  v_det := left(coalesce(v_o.order_no,'PO') || ' · ' || coalesce(v_o.party,'') || ' was delivered and Sales Head ' || v_by ||
    ' fixed the qty: Rs ' || to_char(c.old_value,'FM9999999990.00') || ' → Rs ' || to_char(c.new_value,'FM9999999990.00') ||
    ' (' || CASE WHEN c.diff >= 0 THEN '+' ELSE '−' END || 'Rs ' || to_char(abs(c.diff),'FM9999999990.00') || ').' ||
    coalesce(' Reason: ' || c.reason || '.', '') || coalesce(' Note: ' || c.note || '.', '') ||
    ' Lines: ' || coalesce(v_lines,'-') || '. ' ||
    CASE WHEN v_bill IS NOT NULL THEN 'Change Tally bill ' || v_bill || ' (or make a credit / debit note) to the same value, then mark this task Done.'
         ELSE 'Make the Tally bill with these qty, then mark this task Done.' END, 2000);

  FOR u IN SELECT p.id, coalesce(nullif(btrim(p.full_name),''),'Accounts') AS name FROM public.user_profiles p
           WHERE p.active = true AND lower(btrim(p.role)) = 'accounts' LOOP
    v_id := NULL;
    IF to_regclass('public.lwb_tasks') IS NOT NULL THEN
      BEGIN
        INSERT INTO public.lwb_tasks(title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
                                     assigned_by, assigned_by_name, assigned_by_role)
        VALUES (v_title, v_det, v_today, 'URGENT', u.id, u.name, 'accounts', coalesce(c.requested_by, auth.uid()), v_by, 'manager')
        RETURNING id INTO v_id;
      EXCEPTION WHEN others THEN v_id := NULL;  -- task table differs: the bell below still goes
      END;
    END IF;
    INSERT INTO public.erp_notifications(user_id, title, message, notification_type, order_id)
    VALUES (u.id, left(CASE WHEN v_id IS NULL THEN '' ELSE 'New task: ' END || v_title, 150),
            left(CASE WHEN v_id IS NULL THEN '' ELSE 'TSK-' || v_id || ' · ' END || v_det, 600),
            CASE WHEN v_id IS NULL THEN 'BILL_CHANGE_TALLY' ELSE 'TASK_NEW' END, c.order_id);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_po_mismatch_task(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. PO change popup + request (Accounts / Sales Head after delivery)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_bill_change_items(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_o record;
  v_col text;
  v_skus jsonb := '[]'::jsonb;
BEGIN
  IF NOT (public.lwb_tally_staff() OR public.lwb_bill_change_approver()) THEN RAISE EXCEPTION 'Active Admin / Accounts / Sales Head role required.'; END IF;
  SELECT o.id, o.order_no::text AS order_no, btrim(o.customer_name::text) AS party, lower(btrim(coalesce(o.status::text,''))) AS status
    INTO v_o FROM public.orders o WHERE o.id = p_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  v_col := public.lwb_bill_qty_col(v_o.status);
  IF to_regclass('public.sku_master') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(jsonb_agg(DISTINCT btrim(s.sku_name::text)), ''[]''::jsonb) FROM public.sku_master s
             WHERE s.is_active IS TRUE AND nullif(btrim(s.sku_name::text),'''') IS NOT NULL' INTO v_skus;
  END IF;
  RETURN jsonb_build_object(
    'order_id', v_o.id, 'order_no', v_o.order_no, 'party', v_o.party, 'status', v_o.status, 'qty_col', v_col,
    'delivered', public.lwb_po_delivered(p_order_id), 'role', public.lwb_active_role(),
    'items', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'item_id', i.id::text, 'sku_name', btrim(i.sku_name::text),
                'ordered', coalesce(i.ordered_qty,0), 'approved', coalesce(i.approved_qty, i.ordered_qty, 0),
                'loaded', i.loaded_qty, 'rate', coalesce(i.rate,0),
                'qty', CASE WHEN v_col = 'loaded_qty' THEN coalesce(i.loaded_qty,0) ELSE coalesce(i.approved_qty, i.ordered_qty, 0) END)
              ORDER BY i.sku_name), '[]'::jsonb)
              FROM public.order_items i WHERE i.order_id = p_order_id),
    'bill', (SELECT jsonb_build_object('invoice_no', t.invoice_no, 'amount', t.amount, 'bills', t.bills)
             FROM public.lwb_tally_invoices t WHERE t.order_id = p_order_id),
    'changes', (SELECT coalesce(jsonb_agg(to_jsonb(c) - 'requested_by' - 'decided_by' ||
                  jsonb_build_object('by', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = c.requested_by),
                                     'decided', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = c.decided_by))
                  ORDER BY c.requested_at DESC), '[]'::jsonb)
                FROM public.lwb_bill_changes c WHERE c.order_id = p_order_id AND c.status <> 'REPLACED'),
    'skus', v_skus);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_bill_change_request(p_order_id uuid, p_items jsonb, p_reason text DEFAULT NULL,
                                                         p_note text DEFAULT NULL, p_bill_no text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_o record;
  v_col text;
  v_admin boolean := public.lwb_price_admin_safe();
  v_role text := public.lwb_active_role();
  v_head boolean;
  e jsonb;
  r record;
  v_lines jsonb := '[]'::jsonb;
  v_ids text[] := '{}';
  v_seen text[] := '{}';
  v_sku text; v_qty numeric; v_rate numeric;
  v_old numeric := 0; v_newv numeric := 0;
  v_id uuid;
  v_kind text[];
  v_msg text;
  v_res jsonb;
BEGIN
  IF coalesce(v_role,'') NOT IN ('admin','accounts','manager') THEN
    RAISE EXCEPTION 'Only Admin, Sales Head or Accounts can change PO items.';
  END IF;
  v_head := v_role = 'manager';
  SELECT o.id, o.order_no::text AS order_no, btrim(o.customer_name::text) AS party, lower(btrim(coalesce(o.status::text,''))) AS status
    INTO v_o FROM public.orders o WHERE o.id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_o.status IN ('pending','cancelled','canceled','rejected','draft') OR v_o.status = '' THEN
    RAISE EXCEPTION 'PO % is %. Only an approved PO can be changed here.', v_o.order_no, coalesce(nullif(v_o.status,''),'not approved');
  END IF;
  -- 30 Nov 2026: Accounts / Sales Head fix the PO here only after delivery (Admin any time).
  IF NOT v_admin AND NOT public.lwb_po_delivered(p_order_id) THEN
    RAISE EXCEPTION 'PO % is not delivered yet. Before delivery only the Sales Head changes the PO (PO / Sales List > Edit PO). After delivery fix the mismatch here.', v_o.order_no;
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'A PO needs at least one SKU line.';
  END IF;
  IF jsonb_array_length(p_items) > 100 THEN RAISE EXCEPTION 'At most 100 lines.'; END IF;
  v_col := public.lwb_bill_qty_col(v_o.status);

  FOR e IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_sku := btrim(coalesce(e->>'sku_name',''));
    IF v_sku = '' THEN RAISE EXCEPTION 'Every line needs an SKU.'; END IF;
    IF coalesce(e->>'qty','') !~ '^\d{1,6}$' THEN RAISE EXCEPTION 'Enter whole cases for %.', v_sku; END IF;
    IF coalesce(e->>'rate','') !~ '^\d{1,7}(\.\d{1,2})?$' THEN RAISE EXCEPTION 'Enter the rate for %.', v_sku; END IF;
    v_qty := (e->>'qty')::numeric; v_rate := (e->>'rate')::numeric;
    IF (v_qty > 0) AND upper(v_sku) = ANY (v_seen) THEN RAISE EXCEPTION '% is on two lines. Put all its cases on one line.', v_sku; END IF;
    IF v_qty > 0 THEN v_seen := v_seen || upper(v_sku); END IF;

    IF coalesce(e->>'item_id','') <> '' THEN
      SELECT btrim(i.sku_name::text) AS sku, coalesce(i.rate,0) AS rate,
             CASE WHEN v_col = 'loaded_qty' THEN coalesce(i.loaded_qty,0) ELSE coalesce(i.approved_qty, i.ordered_qty, 0) END AS qty
        INTO r FROM public.order_items i WHERE i.order_id = p_order_id AND i.id::text = e->>'item_id';
      IF NOT FOUND THEN RAISE EXCEPTION 'A line of % is not on this PO any more. Open the PO again.', v_sku; END IF;
      IF e->>'item_id' = ANY (v_ids) THEN RAISE EXCEPTION 'A PO line is sent twice.'; END IF;
      v_ids := v_ids || (e->>'item_id');
      IF upper(r.sku) <> upper(v_sku) AND to_regclass('public.sku_master') IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.sku_master s WHERE upper(btrim(s.sku_name)) = upper(v_sku) AND s.is_active IS TRUE) THEN
        RAISE EXCEPTION 'SKU % is not in the SKU Master.', v_sku;
      END IF;
      v_old := v_old + r.qty * r.rate;
      v_newv := v_newv + v_qty * v_rate;
      v_kind := '{}';
      IF upper(r.sku) <> upper(v_sku) THEN v_kind := v_kind || 'SKU'::text; END IF;
      IF r.qty <> v_qty THEN v_kind := v_kind || CASE WHEN v_qty = 0 THEN 'REMOVE' ELSE 'QTY' END; END IF;
      IF r.rate <> v_rate THEN v_kind := v_kind || 'RATE'::text; END IF;
      IF cardinality(v_kind) > 0 THEN
        v_lines := v_lines || jsonb_build_object('item_id', e->>'item_id', 'sku_old', r.sku, 'sku', v_sku,
          'qty_old', r.qty, 'qty', v_qty, 'rate_old', r.rate, 'rate', v_rate, 'kind', to_jsonb(v_kind),
          'diff', round(v_qty * v_rate - r.qty * r.rate, 2));
      END IF;
    ELSE
      CONTINUE WHEN v_qty = 0;
      IF to_regclass('public.sku_master') IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.sku_master s WHERE upper(btrim(s.sku_name)) = upper(v_sku) AND s.is_active IS TRUE) THEN
        RAISE EXCEPTION 'SKU % is not in the SKU Master.', v_sku;
      END IF;
      v_newv := v_newv + v_qty * v_rate;
      v_lines := v_lines || jsonb_build_object('item_id', NULL, 'sku_old', NULL, 'sku', v_sku, 'qty_old', 0, 'qty', v_qty,
        'rate_old', NULL, 'rate', v_rate, 'kind', '["ADD"]'::jsonb, 'diff', round(v_qty * v_rate, 2));
    END IF;
  END LOOP;

  -- lines not sent = removed
  FOR r IN SELECT i.id::text AS id, btrim(i.sku_name::text) AS sku, coalesce(i.rate,0) AS rate,
                  CASE WHEN v_col = 'loaded_qty' THEN coalesce(i.loaded_qty,0) ELSE coalesce(i.approved_qty, i.ordered_qty, 0) END AS qty
           FROM public.order_items i WHERE i.order_id = p_order_id AND NOT (i.id::text = ANY (v_ids)) LOOP
    v_old := v_old + r.qty * r.rate;
    CONTINUE WHEN r.qty = 0;
    v_lines := v_lines || jsonb_build_object('item_id', r.id, 'sku_old', r.sku, 'sku', r.sku, 'qty_old', r.qty, 'qty', 0,
      'rate_old', r.rate, 'rate', r.rate, 'kind', '["REMOVE"]'::jsonb, 'diff', round(-r.qty * r.rate, 2));
  END LOOP;

  IF jsonb_array_length(v_lines) = 0 THEN RAISE EXCEPTION 'Nothing changed.'; END IF;
  IF v_newv <= 0 THEN RAISE EXCEPTION 'The PO would have no value left. Cancel the PO instead.'; END IF;
  IF NOT v_admin AND nullif(btrim(coalesce(p_reason,'')),'') IS NULL THEN RAISE EXCEPTION 'Choose the reason for the change.'; END IF;

  -- a newer request replaces the one still waiting
  UPDATE public.lwb_bill_changes SET status = 'REPLACED', decided_at = now(), decided_by = auth.uid()
   WHERE order_id = p_order_id AND status = 'WAITING';
  INSERT INTO public.lwb_bill_changes (order_id, status, qty_col, lines, old_value, new_value, diff, reason, note, bill_no, requested_by)
  VALUES (p_order_id, 'WAITING', v_col, v_lines, round(v_old,2), round(v_newv,2), round(v_newv - v_old,2),
          left(nullif(btrim(coalesce(p_reason,'')),''),120), left(nullif(btrim(coalesce(p_note,'')),''),500),
          nullif(btrim(coalesce(p_bill_no,'')),''), auth.uid())
  RETURNING id INTO v_id;

  v_msg := v_o.order_no || ' · ' || v_o.party || ' · Rs ' || to_char(round(v_old,2),'FM9999999990.00') || ' -> Rs ' ||
           to_char(round(v_newv,2),'FM9999999990.00') || ' (' || CASE WHEN v_newv >= v_old THEN '+' ELSE '-' END ||
           'Rs ' || to_char(abs(round(v_newv - v_old,2)),'FM9999999990.00') || ')' ||
           coalesce(' · ' || nullif(btrim(coalesce(p_reason,'')),''), '');

  IF v_admin OR v_head THEN
    v_res := public.lwb_bill_change_apply(v_id);
    UPDATE public.lwb_bill_changes SET status = 'APPROVED', decided_by = auth.uid(), decided_at = now() WHERE id = v_id;
    -- Sales Head fixed a delivered PO: Accounts must change the Tally bill too
    IF v_head THEN PERFORM public.lwb_po_mismatch_task(v_id); END IF;
    RETURN jsonb_build_object('id', v_id, 'status', 'APPROVED', 'diff', round(v_newv - v_old,2), 'bill', v_res,
                              'tally_task', v_head);
  END IF;

  BEGIN
    UPDATE public.erp_notifications SET is_read = true
     WHERE order_id = p_order_id AND is_read = false AND notification_type = 'BILL_CHANGE_APPROVAL';
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
    SELECT p.id, 'PO mismatch — Sales Head OK needed', v_msg, 'BILL_CHANGE_APPROVAL', p_order_id
    FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'admin';
  EXCEPTION WHEN others THEN NULL;  -- a bell never stops the request
  END;
  RETURN jsonb_build_object('id', v_id, 'status', 'WAITING', 'diff', round(v_newv - v_old,2));
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_bill_change_items(uuid), public.lwb_bill_change_request(uuid,jsonb,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_bill_change_items(uuid), public.lwb_bill_change_request(uuid,jsonb,text,text,text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Result: every row should say true.
SELECT 'step guard on orders' AS item, EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_lwb_orders_step_role_guard')::text AS ok
UNION ALL SELECT 'return goods guard', (to_regclass('public.lwb_driver_delivery_returns') IS NULL
       OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_lwb_return_goods_role_guard'))::text
UNION ALL SELECT 'delivered check', (to_regprocedure('public.lwb_po_delivered(uuid)') IS NOT NULL)::text
UNION ALL SELECT 'mark by hand = Admin only', (to_regprocedure('public.lwb_can_mark_po()') IS NULL
       OR position('manager' IN pg_get_functiondef(to_regprocedure('public.lwb_can_mark_po()'))) = 0)::text;

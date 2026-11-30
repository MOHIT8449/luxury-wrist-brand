-- LUXURY WRIST BRAND ERP — LOADED QTY DIFFERS FROM THE PO: SALES HEAD OK BEFORE THE BILL AND OUT FOR DELIVERY
--
-- Runs by itself when merged to main (after lwb_po_step_roles_setup.sql). Safe to run again. Nothing is dropped
-- or deleted.
--
-- Mohit (30 Nov 2026): when the Godown Manager loads less than the approved qty, the Sales Head decides, not Accounts.
--   * The Godown Manager enters the qty really loaded and confirms loading (loading never stops). He cannot load
--     more than the approved qty or add a SKU: for that he asks the Sales Head, who uses Edit PO.
--   * If any line differs from the approved qty, the PO gets "Qty differs, Sales Head OK pending" and every Sales
--     Head (and Admin) gets a bell.
--   * Until the Sales Head (or Admin) OKs it: Accounts cannot save / change the Tally bill and nobody can press
--     Out for delivery (Gate Pass or PO list).
--   * Sales Head OK  -> Accounts get "Qty OK, make the bill"; the Godown Manager is told.
--     Sales Head Reject (reason needed) -> the PO goes back to Loading; the Godown Manager fixes the qty and
--     confirms loading again (checked again).
--
-- This file:
--   1. table lwb_loading_qty_checks (one row per PO, latest state: PENDING / APPROVED / REJECTED / MATCHED).
--   2. trigger on orders (status -> loaded): compares loaded qty with approved qty, makes the check + bells.
--   3. trigger on order_items: a Godown Manager cannot put loaded qty above the approved qty.
--   4. triggers on lwb_tally_invoices / lwb_po_out_delivery: no bill / no out while the check is open.
--   5. lwb_loading_qty_decide(order, ok, note): Sales Head / Admin OK or Reject.
--      lwb_loading_qty_list(): open checks for the Approvals page and PO list.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. The check
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lwb_loading_qty_checks (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','MATCHED')),
  lines jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{item_id, sku, approved, loaded, diff}] only the lines that differ
  approved_cs numeric,
  loaded_cs numeric,
  loaded_by uuid,
  loaded_by_name text,
  loaded_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_by_name text,
  decided_at timestamptz,
  note text CHECK (note IS NULL OR length(note) <= 300),
  times int NOT NULL DEFAULT 1                -- how many times loading was confirmed with a difference
);
ALTER TABLE public.lwb_loading_qty_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_loading_qty_checks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.lwb_loading_qty_checks TO authenticated;
DROP POLICY IF EXISTS lwb_loading_qty_checks_read ON public.lwb_loading_qty_checks;
CREATE POLICY lwb_loading_qty_checks_read ON public.lwb_loading_qty_checks
  FOR SELECT TO authenticated USING (public.lwb_active_role() IS NOT NULL);

-- open = the bill and Out for delivery wait
CREATE OR REPLACE FUNCTION public.lwb_loading_qty_open(p_order uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.lwb_loading_qty_checks c WHERE c.order_id = p_order AND c.status IN ('PENDING','REJECTED'));
$fn$;
REVOKE ALL ON FUNCTION public.lwb_loading_qty_open(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_loading_qty_open(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Loading confirmed: compare loaded qty with the approved qty
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_loading_qty_check()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_lines jsonb; v_appr numeric; v_load numeric; v_old public.lwb_loading_qty_checks%ROWTYPE;
  v_by text; v_info text; v_vehicle text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status OR lower(btrim(coalesce(NEW.status::text,''))) <> 'loaded' THEN RETURN NEW; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'item_id', i.id, 'sku', i.sku_name,
           'approved', coalesce(i.approved_qty, i.ordered_qty, 0),
           'loaded', coalesce(i.loaded_qty, i.approved_qty, i.ordered_qty, 0),
           'diff', coalesce(i.loaded_qty, i.approved_qty, i.ordered_qty, 0) - coalesce(i.approved_qty, i.ordered_qty, 0))
           ORDER BY i.sku_name) FILTER (WHERE coalesce(i.loaded_qty, i.approved_qty, i.ordered_qty, 0) <> coalesce(i.approved_qty, i.ordered_qty, 0)), '[]'::jsonb),
         coalesce(sum(coalesce(i.approved_qty, i.ordered_qty, 0)), 0),
         coalesce(sum(coalesce(i.loaded_qty, i.approved_qty, i.ordered_qty, 0)), 0)
    INTO v_lines, v_appr, v_load
  FROM public.order_items i WHERE i.order_id = NEW.id;

  SELECT * INTO v_old FROM public.lwb_loading_qty_checks WHERE order_id = NEW.id FOR UPDATE;

  IF jsonb_array_length(v_lines) = 0 THEN
    -- loaded as approved: nothing to OK (a sent-back check is now fixed)
    IF FOUND AND v_old.status IN ('PENDING','REJECTED') THEN
      UPDATE public.lwb_loading_qty_checks SET status = 'MATCHED', lines = '[]'::jsonb, approved_cs = v_appr, loaded_cs = v_load,
        loaded_by = auth.uid(), loaded_at = now() WHERE order_id = NEW.id;
      UPDATE public.erp_notifications SET is_read = true
       WHERE order_id = NEW.id AND notification_type IN ('LOAD_QTY_CHECK','LOAD_QTY_REJECTED') AND is_read = false;
    END IF;
    RETURN NEW;
  END IF;

  -- same difference the Sales Head already OK'd (loaded again after an undo): stays OK
  IF FOUND AND v_old.status = 'APPROVED' AND v_old.lines = v_lines THEN RETURN NEW; END IF;

  SELECT full_name INTO v_by FROM public.user_profiles WHERE id = auth.uid();
  INSERT INTO public.lwb_loading_qty_checks AS c (order_id, status, lines, approved_cs, loaded_cs, loaded_by, loaded_by_name, loaded_at)
  VALUES (NEW.id, 'PENDING', v_lines, v_appr, v_load, auth.uid(), v_by, now())
  ON CONFLICT (order_id) DO UPDATE SET status = 'PENDING', lines = EXCLUDED.lines, approved_cs = EXCLUDED.approved_cs,
    loaded_cs = EXCLUDED.loaded_cs, loaded_by = EXCLUDED.loaded_by, loaded_by_name = EXCLUDED.loaded_by_name,
    loaded_at = now(), decided_by = NULL, decided_by_name = NULL, decided_at = NULL, note = NULL, times = c.times + 1;

  UPDATE public.erp_notifications SET is_read = true
   WHERE order_id = NEW.id AND notification_type = 'LOAD_QTY_REJECTED' AND is_read = false;

  SELECT a.vehicle_no INTO v_vehicle FROM public.dispatch_assignments a WHERE a.order_id = NEW.id LIMIT 1;
  v_info := coalesce(NEW.order_no::text,'PO') || ' · ' || coalesce(NEW.customer_name::text,'') ||
    ' · Approved ' || to_char(v_appr,'FM9999990') || ' CS, loaded ' || to_char(v_load,'FM9999990') || ' CS' ||
    coalesce(' · Vehicle ' || nullif(btrim(v_vehicle),''), '') || coalesce(' · by ' || v_by, '') || ' · ' ||
    (SELECT string_agg((l->>'sku') || ' ' || (l->>'approved') || '→' || (l->>'loaded'), ', ') FROM jsonb_array_elements(v_lines) l);

  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
  SELECT p.id, '⚠ Loaded qty differs — Sales Head OK needed',
    left(v_info || '. Bill and Out for delivery wait for your OK.', 900), 'LOAD_QTY_CHECK', NEW.id
  FROM public.user_profiles p
  WHERE p.active = true AND lower(btrim(p.role)) IN ('manager','admin') AND p.id IS DISTINCT FROM auth.uid();
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_loading_qty_check() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_loading_qty_check ON public.orders;
CREATE TRIGGER trg_lwb_loading_qty_check
AFTER UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.lwb_loading_qty_check();

-- ---------------------------------------------------------------------------
-- 3. Godown Manager: loaded qty 0 .. approved qty (more / a new SKU = ask the Sales Head, Edit PO)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_loaded_qty_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.loaded_qty IS NOT DISTINCT FROM OLD.loaded_qty OR NEW.loaded_qty IS NULL OR auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF public.lwb_active_role() IS DISTINCT FROM 'warehouse' THEN RETURN NEW; END IF;
  IF NEW.loaded_qty < 0 OR NEW.loaded_qty > coalesce(NEW.approved_qty, NEW.ordered_qty, 0) THEN
    RAISE EXCEPTION '%: loaded qty can be 0 to % (approved). More qty or another SKU: ask the Sales Head to change the PO.',
      coalesce(NEW.sku_name::text,'Item'), coalesce(NEW.approved_qty, NEW.ordered_qty, 0);
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_loaded_qty_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_loaded_qty_guard ON public.order_items;
CREATE TRIGGER trg_lwb_loaded_qty_guard
BEFORE UPDATE OF loaded_qty ON public.order_items
FOR EACH ROW EXECUTE FUNCTION public.lwb_loaded_qty_guard();

-- ---------------------------------------------------------------------------
-- 4. No Tally bill and no Out for delivery while the Sales Head OK is pending
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_loading_qty_bill_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_no text;
BEGIN
  IF NOT public.lwb_loading_qty_open(NEW.order_id) THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.invoice_no IS NOT DISTINCT FROM OLD.invoice_no
     AND (to_jsonb(NEW)->'amount') IS NOT DISTINCT FROM (to_jsonb(OLD)->'amount')
     AND (to_jsonb(NEW)->'bills') IS NOT DISTINCT FROM (to_jsonb(OLD)->'bills') THEN
    RETURN NEW;
  END IF;
  SELECT order_no INTO v_no FROM public.orders WHERE id = NEW.order_id;
  RAISE EXCEPTION '%: loaded qty differs from the PO. Make the bill after the Sales Head OKs the loaded qty.', coalesce(v_no,'This PO');
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_loading_qty_bill_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_loading_qty_bill_guard ON public.lwb_tally_invoices;
CREATE TRIGGER trg_lwb_loading_qty_bill_guard
BEFORE INSERT OR UPDATE ON public.lwb_tally_invoices
FOR EACH ROW EXECUTE FUNCTION public.lwb_loading_qty_bill_guard();

CREATE OR REPLACE FUNCTION public.lwb_loading_qty_out_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_no text;
BEGIN
  IF NOT public.lwb_loading_qty_open(NEW.order_id) THEN RETURN NEW; END IF;
  SELECT order_no INTO v_no FROM public.orders WHERE id = NEW.order_id;
  RAISE EXCEPTION '%: loaded qty differs from the PO. It can go out after the Sales Head OKs the loaded qty.', coalesce(v_no,'This PO');
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_loading_qty_out_guard() FROM PUBLIC, anon, authenticated;
DO $out$
BEGIN
  IF to_regclass('public.lwb_po_out_delivery') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_lwb_loading_qty_out_guard ON public.lwb_po_out_delivery';
    EXECUTE 'CREATE TRIGGER trg_lwb_loading_qty_out_guard BEFORE INSERT ON public.lwb_po_out_delivery
             FOR EACH ROW EXECUTE FUNCTION public.lwb_loading_qty_out_guard()';
  END IF;
END
$out$;

-- ---------------------------------------------------------------------------
-- 5. Sales Head / Admin: OK or Reject
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_loading_qty_decide(p_order_id uuid, p_ok boolean, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_active_role();
  v_c public.lwb_loading_qty_checks%ROWTYPE;
  v_o public.orders%ROWTYPE;
  v_by text; v_note text := nullif(btrim(coalesce(p_note,'')),''); v_billed boolean; v_info text;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('manager','admin') THEN
    RAISE EXCEPTION 'Only the Sales Head (or Admin) can OK or reject the loaded qty';
  END IF;
  IF p_ok IS NULL THEN RAISE EXCEPTION 'Choose OK or Reject'; END IF;
  IF NOT p_ok AND length(coalesce(v_note,'')) < 3 THEN RAISE EXCEPTION 'Write why it is rejected (the Godown Manager will see it)'; END IF;
  IF length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long'; END IF;

  SELECT * INTO v_c FROM public.lwb_loading_qty_checks WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No loaded qty check for this PO'; END IF;
  IF v_c.status <> 'PENDING' THEN RAISE EXCEPTION 'Already decided (%)', v_c.status; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  SELECT full_name INTO v_by FROM public.user_profiles WHERE id = auth.uid();
  v_info := coalesce(v_o.order_no::text,'PO') || ' · ' || coalesce(v_o.customer_name::text,'') || ' · loaded ' ||
    to_char(coalesce(v_c.loaded_cs,0),'FM9999990') || ' of ' || to_char(coalesce(v_c.approved_cs,0),'FM9999990') || ' CS';

  UPDATE public.lwb_loading_qty_checks SET status = CASE WHEN p_ok THEN 'APPROVED' ELSE 'REJECTED' END,
    decided_by = auth.uid(), decided_by_name = v_by, decided_at = now(), note = v_note
  WHERE order_id = p_order_id;
  UPDATE public.erp_notifications SET is_read = true
   WHERE order_id = p_order_id AND notification_type IN ('LOAD_QTY_CHECK','CC_LOAD_QTY_CHECK') AND is_read = false;

  IF p_ok THEN
    v_billed := EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = p_order_id);
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
    SELECT p.id, CASE WHEN v_billed THEN 'Loaded qty OK — check the bill' ELSE 'Loaded qty OK — make the Tally bill' END,
      left(v_info || ' · OK by ' || coalesce(v_by,'Sales Head') || coalesce(' · ' || v_note, '') ||
        CASE WHEN v_billed THEN '. The bill was made before loading: check it, make a credit note if needed.' ELSE '. Make the bill on the loaded qty.' END, 900),
      'LOAD_QTY_OK', p_order_id
    FROM public.user_profiles p
    WHERE p.active = true AND lower(btrim(p.role)) = 'accounts';
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
    SELECT v_c.loaded_by, 'Loaded qty OK by Sales Head', left(v_info || coalesce(' · ' || v_note, ''), 900), 'LOAD_QTY_OK', p_order_id
    WHERE v_c.loaded_by IS NOT NULL AND v_c.loaded_by IS DISTINCT FROM auth.uid();
    RETURN jsonb_build_object('status','APPROVED');
  END IF;

  -- Reject: back to Loading, the Godown Manager fixes the qty and confirms again
  UPDATE public.orders SET status = 'loading' WHERE id = p_order_id AND status = 'loaded';
  UPDATE public.dispatch_assignments SET loading_completed_at = NULL WHERE order_id = p_order_id;
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
  SELECT DISTINCT u, '↩ Loaded qty rejected — fix and confirm again',
    left(v_info || ' · ' || coalesce(v_by,'Sales Head') || ': ' || v_note, 900), 'LOAD_QTY_REJECTED', p_order_id
  FROM (SELECT v_c.loaded_by AS u UNION SELECT a.loading_manager_id FROM public.dispatch_assignments a WHERE a.order_id = p_order_id) x
  WHERE u IS NOT NULL AND u IS DISTINCT FROM auth.uid();
  RETURN jsonb_build_object('status','REJECTED');
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_loading_qty_decide(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_loading_qty_decide(uuid, boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_loading_qty_list()
RETURNS TABLE (order_id uuid, order_no text, party text, sales_person text, vehicle_no text, status text, lines jsonb,
  approved_cs numeric, loaded_cs numeric, value_diff numeric, loaded_by_name text, loaded_at timestamptz,
  decided_by_name text, decided_at timestamptz, note text, times int, can_decide boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT c.order_id, o.order_no::text, o.customer_name::text, o.sales_person::text,
    (SELECT a.vehicle_no::text FROM public.dispatch_assignments a WHERE a.order_id = c.order_id LIMIT 1),
    c.status, c.lines, c.approved_cs, c.loaded_cs,
    (SELECT coalesce(sum(round(((l->>'diff')::numeric) * coalesce(i.rate,0)::numeric, 2)),0)
       FROM jsonb_array_elements(c.lines) l LEFT JOIN public.order_items i ON i.id = (l->>'item_id')::uuid),
    c.loaded_by_name, c.loaded_at, c.decided_by_name, c.decided_at, c.note, c.times,
    c.status = 'PENDING' AND public.lwb_active_role() IN ('manager','admin')
  FROM public.lwb_loading_qty_checks c JOIN public.orders o ON o.id = c.order_id
  WHERE public.lwb_active_role() IS NOT NULL AND c.status IN ('PENDING','REJECTED')
  ORDER BY c.loaded_at;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_loading_qty_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_loading_qty_list() TO authenticated;

COMMIT;

SELECT to_regclass('public.lwb_loading_qty_checks') IS NOT NULL
   AND to_regprocedure('public.lwb_loading_qty_decide(uuid,boolean,text)') IS NOT NULL AS loading_qty_ok_ready;

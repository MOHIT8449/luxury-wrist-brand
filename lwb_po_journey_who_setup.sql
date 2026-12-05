-- LUXURY WRIST BRAND ERP — PO JOURNEY: WHO DID EACH STEP
--
-- Runs by itself when merged to main. Safe to run again. Read only: no order data is changed.
--
-- Mohit asked (5 Dec 2026): in the PO Track popup the "Approved" step shows only the time
-- (e.g. "05/12/2026, 11:39 AM · 26 min"); the name of who approved the PO must show too, and
-- the same for every other step that has no "who".
--   * lwb_po_journey_who(order ids): per order the name of who
--       made_by       entered the PO (login that created it; may differ from the salesman)
--       approved_by   approved it (orders.approved_by, else the change log)
--       assigned_by   assigned / last changed the transport
--       loading_by    started loading
--       loaded_by     confirmed loaded (else Admin "Mark Loaded")
--       bill_by       entered the Tally bill no.
--       delivered_by  marked delivered (Admin / Sales Head mark, else the driver's report)
--     Names come from user_profiles; steps done through an RPC are in the change log with the
--     login that called it. Steps before the change log started (5 Nov 2026) may have no name.
--     Same roles as lwb_po_journey (Admin, Sales Head, Godown Manager, Accounts), max 50 orders.
-- Adds an index on lwb_change_log (table_name, row_id) so the per-PO look-up is fast
-- (also helps lwb_po_history).

BEGIN;

CREATE INDEX IF NOT EXISTS lwb_change_log_table_row ON public.lwb_change_log (table_name, row_id);

CREATE OR REPLACE FUNCTION public.lwb_po_journey_who(p_ids uuid[])
RETURNS TABLE(order_id uuid, made_by text, approved_by text, assigned_by text, loading_by text,
  loaded_by text, bill_by text, delivered_by text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) IN ('admin','manager','warehouse','accounts')) THEN
    RAISE EXCEPTION 'Admin / Sales Head / Godown Manager / Accounts only.';
  END IF;
  IF coalesce(cardinality(p_ids), 0) > 50 THEN
    RAISE EXCEPTION 'Max 50 orders at a time.';
  END IF;
  RETURN QUERY
    WITH o AS (
      SELECT x.id, x.created_by, x.approved_by AS appr
      FROM public.orders x WHERE x.id IN (SELECT DISTINCT y FROM unnest(p_ids) AS y)
    ), da AS (
      SELECT DISTINCT ON (a.order_id) a.order_id, a.id::text AS rid
      FROM public.dispatch_assignments a JOIN o ON o.id = a.order_id
      ORDER BY a.order_id, a.assigned_at DESC NULLS LAST
    ), cl AS (
      -- change log rows of this PO, its transport row and its Tally bill
      SELECT o.id AS oid, l.table_name AS t, l.action, l.changes AS c, l.changed_at, l.user_id
      FROM o JOIN public.lwb_change_log l
        ON (l.table_name = 'orders' AND l.row_id = o.id::text)
        OR (l.table_name = 'lwb_tally_invoices' AND l.row_id IN (
              SELECT coalesce(to_jsonb(t)->>'id', o.id::text) FROM public.lwb_tally_invoices t WHERE t.order_id = o.id
              UNION SELECT o.id::text))
        OR (l.table_name = 'dispatch_assignments' AND l.row_id IN (SELECT da.rid FROM da WHERE da.order_id = o.id))
      WHERE l.user_id IS NOT NULL
    ), nm AS (
      SELECT p.id, nullif(btrim(p.full_name), '') AS n FROM public.user_profiles p
    )
    SELECT o.id,
      (SELECT nm.n FROM nm WHERE nm.id = o.created_by),
      coalesce((SELECT nm.n FROM nm WHERE nm.id = o.appr),
        (SELECT nm.n FROM cl JOIN nm ON nm.id = cl.user_id WHERE cl.oid = o.id AND cl.t = 'orders'
           AND cl.action = 'UPDATE' AND lower(cl.c->'status'->>1) = 'approved' ORDER BY cl.changed_at DESC LIMIT 1)),
      (SELECT nm.n FROM cl JOIN nm ON nm.id = cl.user_id WHERE cl.oid = o.id AND cl.t = 'dispatch_assignments'
         AND (cl.action = 'INSERT' OR cl.c ? 'vehicle_no' OR cl.c ? 'driver_name') ORDER BY cl.changed_at DESC LIMIT 1),
      coalesce(
        (SELECT nm.n FROM cl JOIN nm ON nm.id = cl.user_id WHERE cl.oid = o.id AND cl.t = 'dispatch_assignments'
           AND cl.action = 'UPDATE' AND cl.c->'loading_started_at'->>1 IS NOT NULL ORDER BY cl.changed_at DESC LIMIT 1),
        (SELECT nm.n FROM cl JOIN nm ON nm.id = cl.user_id WHERE cl.oid = o.id AND cl.t = 'orders'
           AND cl.action = 'UPDATE' AND lower(cl.c->'status'->>1) = 'loading' ORDER BY cl.changed_at DESC LIMIT 1)),
      coalesce(
        (SELECT nm.n FROM cl JOIN nm ON nm.id = cl.user_id WHERE cl.oid = o.id AND cl.t = 'dispatch_assignments'
           AND cl.action = 'UPDATE' AND cl.c->'loading_completed_at'->>1 IS NOT NULL ORDER BY cl.changed_at DESC LIMIT 1),
        (SELECT nm.n FROM cl JOIN nm ON nm.id = cl.user_id WHERE cl.oid = o.id AND cl.t = 'orders'
           AND cl.action = 'UPDATE' AND lower(cl.c->'status'->>1) = 'loaded' ORDER BY cl.changed_at DESC LIMIT 1),
        (SELECT coalesce(nullif(btrim(m.marked_by_name), ''), (SELECT nm.n FROM nm WHERE nm.id = m.marked_by))
           FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'LOADED' ORDER BY m.marked_at DESC LIMIT 1)),
      coalesce(
        (SELECT nm.n FROM public.lwb_tally_invoices t JOIN nm ON nm.id = t.entered_by WHERE t.order_id = o.id),
        (SELECT nm.n FROM cl JOIN nm ON nm.id = cl.user_id WHERE cl.oid = o.id AND cl.t = 'lwb_tally_invoices'
           AND (cl.action = 'INSERT' OR cl.c ? 'invoice_no') ORDER BY cl.changed_at DESC LIMIT 1)),
      coalesce(
        (SELECT coalesce(nullif(btrim(m.marked_by_name), ''), (SELECT nm.n FROM nm WHERE nm.id = m.marked_by))
           FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'DELIVERED' ORDER BY m.marked_at DESC LIMIT 1),
        (SELECT nm.n FROM public.lwb_delivery_reports r JOIN nm ON nm.id = r.driver_user_id
           WHERE r.order_id = o.id AND r.delivery_status IN ('DELIVERED','PARTIAL') ORDER BY r.reported_at DESC LIMIT 1),
        (SELECT nm.n FROM cl JOIN nm ON nm.id = cl.user_id WHERE cl.oid = o.id AND cl.t = 'orders'
           AND cl.action = 'UPDATE' AND lower(cl.c->'status'->>1) = 'delivered' ORDER BY cl.changed_at DESC LIMIT 1))
    FROM o;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_po_journey_who(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_po_journey_who(uuid[]) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

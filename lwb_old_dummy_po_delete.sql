-- LUXURY WRIST BRAND ERP: delete the 20 old dummy POs of the system setup (5 to 13 Nov 2026).
--
-- Applied automatically on merge. Safe to run again (nothing left to delete = nothing done).
-- Runs after lwb_order_delete_cancel_setup.sql (same linked-row delete as Admin > Delete PO).
--
-- Mohit (29 Dec 2026): these POs were test entries, remove them from the whole system, for every role.
-- (The current POs of the same party, and LXY-01147 which really went out and came back, are NOT here.)
--
-- Stock must not change: the approved PO changes of 3 of these POs are part of today's stock (stock was counted
-- after them), so those stock rows stay and only lose their link to the PO.
-- All or nothing. It stops and changes nothing when a PO is not Loaded any more, has a bill, a payment, a return
-- or a pallet entry made by hand, or when the stock of any SKU would differ after the delete.
-- The automatic "3 pallets given" line of one of these POs goes with it (order delete trigger).
-- A full copy (PO, SKU lines and every linked row except bells) is kept in lwb_order_audit, which no login can read.

BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '15s';

DO $do$
DECLARE
  c_nos constant text[] := ARRAY['LXY-00109','LXY-00113','LXY-00114','LXY-00127','LXY-00136','LXY-00151','LXY-00156',
    'LXY-00161','LXY-00178','LXY-00183','LXY-00189','LXY-00190','LXY-00191','LXY-00197','LXY-00210','LXY-00245',
    'LXY-00247','LXY-00248','LXY-00262','LXY-00270'];
  v_ids uuid[]; v_bad text; v_before jsonb; v_after jsonb; v_counts jsonb; v_rows jsonb; v_one jsonb; r record;
BEGIN
  SELECT array_agg(o.id) INTO v_ids
  FROM (SELECT id FROM public.orders WHERE order_no = ANY (c_nos) AND created_at < '2026-11-20' FOR UPDATE) o;
  IF v_ids IS NULL THEN RETURN; END IF;
  IF cardinality(v_ids) <> cardinality(c_nos) THEN
    RAISE EXCEPTION 'Expected % old POs, found %. Nothing deleted.', cardinality(c_nos), cardinality(v_ids);
  END IF;

  SELECT string_agg(o.order_no, ', ') INTO v_bad FROM public.orders o
  WHERE o.id = ANY (v_ids) AND (lower(btrim(coalesce(o.status, ''))) <> 'loaded'
    OR EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id)
    OR EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.order_id = o.id)
    OR EXISTS (SELECT 1 FROM public.lwb_party_allocs a WHERE a.order_id = o.id AND a.cancelled_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.lwb_party_returns x WHERE x.order_id = o.id)
    OR EXISTS (SELECT 1 FROM public.lwb_sp_entries e WHERE e.order_id = o.id AND e.source IS DISTINCT FROM 'ORDER'));
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Not a dummy PO any more: %. Nothing deleted.', v_bad; END IF;

  SELECT jsonb_object_agg(s.sku_id, jsonb_build_array(s.saleable_pcs, s.damaged_pcs)) INTO v_before FROM public.lwb_live_stock s;

  -- Full copy of the linked rows, table by table (every table that has an order_id).
  v_rows := '{}'::jsonb;
  FOR r IN SELECT t.relname FROM pg_catalog.pg_attribute a
           JOIN pg_catalog.pg_class t ON t.oid = a.attrelid AND t.relkind IN ('r', 'p')
           WHERE t.relnamespace = 'public'::regnamespace AND a.attname = 'order_id' AND a.atttypid = 'uuid'::regtype
             AND NOT a.attisdropped AND t.relname NOT IN ('lwb_order_audit', 'erp_notifications', 'order_items')
           ORDER BY 1
  LOOP
    EXECUTE format('SELECT jsonb_agg(to_jsonb(x)) FROM public.%I x WHERE x.order_id = ANY ($1)', r.relname) INTO v_one USING v_ids;
    IF v_one IS NOT NULL THEN v_rows := v_rows || jsonb_build_object(r.relname, v_one); END IF;
  END LOOP;
  INSERT INTO public.lwb_order_audit (order_id, order_no, action, reason, details, done_by_name)
  SELECT o.id, o.order_no, 'DELETE', 'Dummy PO of the system setup, asked by Mohit on 29 Dec 2026',
    jsonb_build_object('order', to_jsonb(o),
      'items', coalesce((SELECT jsonb_agg(to_jsonb(i)) FROM public.order_items i WHERE i.order_id = o.id), '[]'::jsonb),
      'linked_rows', coalesce((SELECT jsonb_object_agg(e.key, f.rows) FROM jsonb_each(v_rows) e
        CROSS JOIN LATERAL (SELECT jsonb_agg(z) AS rows FROM jsonb_array_elements(e.value) z WHERE z->>'order_id' = o.id::text) f
        WHERE f.rows IS NOT NULL), '{}'::jsonb)),
    'Mohit Vaghela'
  FROM public.orders o WHERE o.id = ANY (v_ids);

  UPDATE public.lwb_stock_moves SET order_id = NULL WHERE order_id = ANY (v_ids);
  v_counts := public.lwb_order_purge('public.orders'::regclass, public.lwb_order_ids_where(v_ids), 0, false, '{}'::jsonb);
  IF coalesce((v_counts->>'orders')::int, 0) <> cardinality(v_ids) THEN RAISE EXCEPTION 'Delete did not finish. Nothing deleted.'; END IF;

  SELECT jsonb_object_agg(s.sku_id, jsonb_build_array(s.saleable_pcs, s.damaged_pcs)) INTO v_after FROM public.lwb_live_stock s;
  IF v_after IS DISTINCT FROM v_before THEN RAISE EXCEPTION 'Stock would change. Nothing deleted.'; END IF;
END;
$do$;

COMMIT;

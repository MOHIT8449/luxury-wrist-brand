-- LUXURY WRIST BRAND ERP — BILLS TO MAKE: TAKE AN OLD PO OFF THE LIST (28 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. Run after lwb_cashier_bill_verify_setup.sql,
-- lwb_admin_po_private_setup.sql, lwb_acc_late_task_setup.sql and the newest lwb_my_verify_queue(); if one
-- of the last two is created again, run this file again (it adds one line to each).
--
-- Mohit (28 Dec 2026): 16 old POs of SHREE JAGDISH TRADER (BARDOLI), 5 to 13 Nov, must leave Bills to make
-- without any change in stock or outstanding. (Deleting them would take their PO change stock rows away.)
--
-- lwb_bill_skips: one row per PO taken off the list. active = false: put back (the row stays, so running this
-- file again never takes a put back PO off again).
-- Orders, stock, bills, payments and ledger are NOT touched.

BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE TABLE IF NOT EXISTS public.lwb_bill_skips (
  order_id   uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  active     boolean NOT NULL DEFAULT true,
  reason     text NOT NULL,
  changed_by uuid,
  changed_by_name text,
  changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_bill_skips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_bill_skips FROM PUBLIC, anon, authenticated;

-- POs taken off the list (Admin / Accounts / cashier: the people who see Bills to make)
CREATE OR REPLACE FUNCTION public.lwb_bill_skip_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF (public.lwb_tally_staff() OR public.lwb_bill_cashier() OR public.lwb_acc_cashier()) IS NOT TRUE THEN
    RAISE EXCEPTION 'Active Admin / Accounts role required.';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('order_id', s.order_id, 'reason', s.reason,
             'by', s.changed_by_name, 'at', s.changed_at) ORDER BY o.order_no)
    FROM public.lwb_bill_skips s JOIN public.orders o ON o.id = s.order_id
    WHERE s.active
      AND NOT coalesce(public.lwb_admin_po_blind() AND o.created_by = ANY (public.lwb_admin_po_makers()), false)), '[]'::jsonb);
END;
$fn$;

-- Admin only: take POs off Bills to make (p_off = true, reason needed) or put them back (false)
CREATE OR REPLACE FUNCTION public.lwb_bill_skip_set(p_ids uuid[], p_off boolean, p_reason text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_name text; v_n integer; v_bad text;
BEGIN
  SELECT p.full_name INTO v_name FROM public.user_profiles p
  WHERE p.id = auth.uid() AND p.active IS TRUE AND lower(btrim(p.role)) = 'admin';
  IF NOT FOUND THEN RAISE EXCEPTION 'Admin only.'; END IF;
  IF p_off IS NULL OR coalesce(cardinality(p_ids), 0) = 0 THEN RAISE EXCEPTION 'Select a PO.'; END IF;
  IF NOT p_off THEN
    UPDATE public.lwb_bill_skips SET active = false, changed_by = auth.uid(), changed_by_name = v_name, changed_at = now()
    WHERE order_id = ANY (p_ids) AND active;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
  END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Write the reason.'; END IF;
  SELECT string_agg(o.order_no, ', ') INTO v_bad FROM public.orders o
  WHERE o.id = ANY (p_ids) AND EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Bill is already made: %', v_bad; END IF;
  -- only a loaded PO: one still to load must keep its place in the list
  SELECT string_agg(o.order_no, ', ') INTO v_bad FROM public.orders o
  WHERE o.id = ANY (p_ids) AND lower(btrim(coalesce(o.status, ''))) NOT IN ('loaded', 'invoiced', 'delivered');
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Not loaded yet, cancel the PO instead: %', v_bad; END IF;
  INSERT INTO public.lwb_bill_skips (order_id, active, reason, changed_by, changed_by_name)
  SELECT o.id, true, left(btrim(p_reason), 200), auth.uid(), v_name FROM public.orders o WHERE o.id = ANY (p_ids)
  ON CONFLICT (order_id) DO UPDATE SET active = true, reason = excluded.reason, changed_by = excluded.changed_by,
    changed_by_name = excluded.changed_by_name, changed_at = now();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_bill_skip_list(), public.lwb_bill_skip_set(uuid[], boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_bill_skip_list(), public.lwb_bill_skip_set(uuid[], boolean, text) TO authenticated;

-- The late bill task of Accounts and the "Make Tally bill" count leave these POs out too.
DO $patch$
DECLARE
  c_old constant text := 'NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id)';
  c_new constant text := ' AND NOT EXISTS (SELECT 1 FROM public.lwb_bill_skips k WHERE k.order_id = o.id AND k.active)';
  r record; d text;
BEGIN
  FOR r IN SELECT p.oid, p.proname FROM pg_catalog.pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('lwb_task_acc_late_sync', 'lwb_my_verify_queue')
  LOOP
    d := pg_catalog.pg_get_functiondef(r.oid);
    CONTINUE WHEN position('lwb_bill_skips' IN d) > 0;
    IF position(c_old IN d) = 0 THEN RAISE EXCEPTION '%: bill line not found, nothing changed', r.proname; END IF;
    EXECUTE replace(d, c_old, c_old || c_new);
  END LOOP;
END;
$patch$;

-- The 16 POs Mohit chose. Number and party must both match, and the PO must have no bill.
INSERT INTO public.lwb_bill_skips (order_id, reason, changed_by_name)
SELECT o.id, 'Old PO from system setup, balance is in the opening', 'Mohit Vaghela'
FROM public.orders o
WHERE o.order_no IN ('LXY-00109','LXY-00113','LXY-00127','LXY-00151','LXY-00156','LXY-00161','LXY-00178','LXY-00183',
                     'LXY-00190','LXY-00191','LXY-00197','LXY-00210','LXY-00245','LXY-00247','LXY-00248','LXY-00262')
  AND upper(btrim(o.customer_name)) = 'SHREE JAGDISH TRADER (BARDOLI)'
  AND o.created_at < timestamptz '2026-11-14 00:00+05:30'
  AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id)
ON CONFLICT (order_id) DO NOTHING;

COMMIT;

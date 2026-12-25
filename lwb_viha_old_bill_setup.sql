-- Viha billing: an old Luxury bill shown under Viha (Mohit, 25 Dec 2026).
-- A bill made in the party's own name before Viha billing started, still unpaid, can be moved to Viha: Luxury > Outstanding > Viha
-- and the Viha login then show the party's due. The goods are already billed, so NO Viha bill is made for it and there is no margin.
--   lwb_viha_old_bills = the POs moved this way (no policies: only the functions below read it).
--   To move one: insert the PO here, then set orders.billed_by = 'VIHA' (the guard sets the gap to 0).
-- Changes the live functions in place. Run again after lwb_viha_billing_setup.sql. Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_viha_old_bills (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(), added_by uuid);
ALTER TABLE public.lwb_viha_old_bills ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_viha_old_bills FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_viha_old(p_order uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.lwb_viha_old_bills x WHERE x.order_id = p_order);
$fn$;
REVOKE ALL ON FUNCTION public.lwb_viha_old(uuid) FROM PUBLIC, anon, authenticated;

DO $p$ DECLARE r record; v text; w text; BEGIN
  FOR r IN SELECT * FROM (VALUES
    -- the billing firm of a billed PO stays locked, except for these; no margin on them
    ('lwb_orders_viha_guard()', 'IF EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = NEW.id)',
       'IF NOT public.lwb_viha_old(NEW.id) AND EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = NEW.id)'),
    ('lwb_orders_viha_guard()', 'THEN OLD.billed_gap', 'THEN OLD.billed_gap WHEN public.lwb_viha_old(NEW.id) THEN 0'),
    -- never a second bill for goods already billed
    ('lwb_viha_sync(uuid)', 'IF NOT FOUND OR o.billed_by IS DISTINCT FROM ''VIHA'' THEN', 'IF NOT FOUND OR o.billed_by IS DISTINCT FROM ''VIHA'' OR public.lwb_viha_old(o.id) THEN'),
    -- gate: the Tally bill counts, as it went with the goods
    ('lwb_po_bill_ready(uuid)', 'o.billed_by = ''VIHA''', 'o.billed_by = ''VIHA'' AND NOT public.lwb_viha_old(o.id)'),
    ('lwb_viha_gate_no(uuid,text)', 'o.billed_by = ''VIHA''', 'o.billed_by = ''VIHA'' AND NOT public.lwb_viha_old(o.id)'),
    ('lwb_gate_bill_lines(uuid)', 'o.billed_by = ''VIHA''', 'o.billed_by = ''VIHA'' AND NOT public.lwb_viha_old(o.id)'),
    -- Viha login: not under "Bill not made yet"; its own list for the party's ledger
    ('lwb_viha_book()', 'AND NOT EXISTS (SELECT 1 FROM public.lwb_viha_bills b WHERE b.order_id = o.id AND b.cancelled_at IS NULL)',
       'AND NOT public.lwb_viha_old(o.id) AND NOT EXISTS (SELECT 1 FROM public.lwb_viha_bills b WHERE b.order_id = o.id AND b.cancelled_at IS NULL)'),
    ('lwb_viha_book()', '''to_luxury'', (',
       '''old'', (SELECT coalesce(jsonb_agg(jsonb_build_object(''party'', btrim(o.customer_name), ''bill_no'', t.invoice_no, ''date'', t.invoice_date, ''at'', t.entered_at,
         ''amount'', t.amount - (SELECT coalesce(sum(CASE WHEN k.kind = ''CREDIT'' THEN k.amount ELSE -k.amount END), 0) FROM public.lwb_tally_notes k WHERE k.order_id = o.id AND k.cancelled_at IS NULL)) ORDER BY t.invoice_date), ''[]''::jsonb)
       FROM public.lwb_viha_old_bills x JOIN public.orders o ON o.id = x.order_id AND o.billed_by = ''VIHA'' JOIN public.lwb_tally_invoices t ON t.order_id = o.id WHERE t.amount IS NOT NULL),
    ''to_luxury'', (')
  ) q(fn, a, b) LOOP
    v := pg_get_functiondef(('public.' || r.fn)::regprocedure);
    CONTINUE WHEN position(r.b IN v) > 0;
    w := replace(v, r.a, r.b);
    IF w = v THEN RAISE EXCEPTION 'Viha old bill: % is not as expected', r.fn; END IF;
    EXECUTE w;
  END LOOP;
END $p$;

COMMIT;

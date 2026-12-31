-- LUXURY WRIST BRAND ERP: GATE PASS OF A VIHA PO GOES BY THE LUXURY TALLY BILL (Mohit, 31 Dec 2026)
--
-- Mohit: whether the Viha bill is printed or not has nothing to do with the gate. Once the bill number is entered,
-- Out for delivery must be allowed. Before, a Viha PO waited until its Viha bill was printed from the Viha login.
-- Now every PO, Viha or not, follows one rule: Tally bill entered by Accounts / Cashier = the vehicle can go.
-- The Viha bill itself, its number, its print and the Viha books are not touched.
--
-- Order when run again: lwb_viha_billing_setup.sql, lwb_viha_old_bill_setup.sql, then this file (the first two hold
-- the old rule; the second stops with "not as expected" when only it is run after this file).
-- Nothing is dropped or deleted. Safe to run again.

BEGIN;

-- may the vehicle go: used by lwb_gate_out, lwb_mark_out_for_delivery, lwb_gate_bill_info
CREATE OR REPLACE FUNCTION public.lwb_po_bill_ready(p_order uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = p_order);
$fn$;

-- the bill number shown at the gate: the Tally bill number, for every PO
CREATE OR REPLACE FUNCTION public.lwb_viha_gate_no(p_order uuid, p_no text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT p_no;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_bill_lines(p_order uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT CASE WHEN jsonb_typeof(t.bills) = 'array' AND jsonb_array_length(t.bills) > 0
              THEN (SELECT jsonb_agg(jsonb_build_object('no', b->>'no', 'amount', b->>'amount')) FROM jsonb_array_elements(t.bills) b)
              ELSE jsonb_build_array(jsonb_build_object('no', t.invoice_no, 'amount', t.amount)) END
  FROM public.lwb_tally_invoices t WHERE t.order_id = p_order
$fn$;

COMMIT;

-- LUXURY WRIST BRAND ERP — FIX: ADMIN DASHBOARD EXPENSES / NET PROFIT / CASH + BANK SHOWED "—" (Mohit, 10 Dec 2026)
--
-- Mohit: "यहाँ पे एक्सपेंस क्यों शो नहीं हो रहा है" (Admin Dashboard, Business Overview).
-- Cause: lwb_admin_po_private_setup.sql (9 Dec) put a filter with a bare created_by into every definer
-- function that reads public.orders. In a PL/pgSQL function that has an output column named created_by
-- (lwb_acc_lines(), used by lwb_acc_dashboard and the other Accounts reads) Postgres then says
-- "column reference created_by is ambiguous", so the Accounts data could not load at all.
-- Fix: the filter now names the table (public.orders lwb_apo ... lwb_apo.created_by).
--   lwb_admin_po_repatch()   same as before, new filter text for functions patched from now on
--   lwb_admin_po_refilter()  swaps the old filter text for the new one in functions already patched
--                            (also run by the Supabase apply workflow after every SQL apply)
-- Only functions change: no table, row or setting is touched. Safe to run again.
-- NOTE: if lwb_admin_po_private_setup.sql is run again, run this file after it.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_admin_po_repatch()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  r record; d text; nd text; n int := 0;
  v_extra text[] := ARRAY['lwb_my_orders','lwb_my_verify_queue','lwb_office_list_driver_returns','lwb_party_bills',
    'lwb_party_last_pickup','lwb_party_last_rates','lwb_party_sku_rate_history','lwb_po_line_history','lwb_party_activity',
    'lwb_quick_slip_get','lwb_quick_slip_list','lwb_rate_waiting','lwb_party_call_list','lwb_party_call_list_b',
    'lwb_target_data','lwb_return_verify_list','lwb_bill_change_items','lwb_party_return_form','lwb_party_return_list',
    'lwb_company_month','lwb_po_summary_orders','lwb_vehicle_day','lwb_order_credit','lwb_sku_sales_rank','lwb_party_sku_last',
    'lwb_sku_party_count','lwb_order_push_get','lwb_rate_ask_list','lwb_sku_last_sale','lwb_ask_item_last','lwb_party_known',
    'lwb_party_usage','lwb_build_sales_plan','lwb_party_ledger','lwb_party_ledger_b','lwb_party_billing','lwb_live_map',
    'lwb_location_trail','lwb_order_salesmen','lwb_po_approval_summary','lwb_po_journey','lwb_po_journey_who','lwb_po_flow_flags',
    'lwb_party_roi_orders','lwb_party_roi_report','lwb_sales_outstanding','lwb_order_bill_types','lwb_bill_pay_mismatch',
    'lwb_payment_remark_list','lwb_kasar_list','lwb_tally_bill_rows','lwb_party_offer_rate_rows','lwb_rate_check_po',
    'lwb_bill_change_list','lwb_gate_board','lwb_daily_summary','lwb_daily_summary_b','lwb_daily_summary_list',
    'lwb_daily_summary_list_b','lwb_inventory_ledger','lwb_driver_bill_history','lwb_order_payments','lwb_trip_orders'];
  v_never text[] := ARRAY['lwb_next_order_no','lwb_admin_po_hidden','lwb_admin_po_blind','lwb_admin_po_makers',
    'lwb_admin_po_bell_guard','lwb_admin_po_repatch','lwb_admin_po_refilter'];
  -- the filtered orders; @@T@@ is put back to "orders" at the end so the patterns below do not match it again
  -- created_by is written as lwb_apo.created_by: a PL/pgSQL function with an OUT / RETURNS TABLE column named
  -- created_by (e.g. lwb_acc_lines) failed with "column reference created_by is ambiguous" (fix 10 Dec 2026).
  v_f text := '(SELECT * FROM public.@@T@@ lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL'
           || ' OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/)';
  v_kw text := '(?:where|on|join|left|right|inner|outer|full|cross|natural|group|order|limit|offset|for|using|union|except'
            || '|intersect|window|having|returning|set|lateral|tablesample|and|or|then|else|end|loop|into|as|with|select|values)';
BEGIN
  FOR r IN
    SELECT p.oid, p.proname, p.oid::regprocedure::text AS sig
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace AND ns.nspname = 'public'
    WHERE p.prosecdef AND p.prokind = 'f' AND p.prorettype <> 'trigger'::regtype
      AND p.prosrc ~* 'public\.orders\M'
      AND (p.provolatile IN ('s','i') OR p.proname = ANY (v_extra))
      AND NOT (p.proname = ANY (v_never))
  LOOP
    BEGIN
      d := pg_get_functiondef(r.oid);
      IF position('lwb_admin_po_filter' IN d) > 0 THEN CONTINUE; END IF;  -- already patched
      IF d ~* 'public\.orders\.' THEN
        INSERT INTO public.lwb_admin_po_patch_log(fn, status, note) VALUES (r.sig, 'SKIPPED', 'uses public.orders.<column>')
        ON CONFLICT (fn) DO UPDATE SET status = excluded.status, note = excluded.note, at = now();
        CONTINUE;
      END IF;
      nd := regexp_replace(d, '(DELETE\s+FROM\s+)public\.orders\M', '\1public.@@D@@', 'gi');
      -- FROM / JOIN public.orders [AS] alias
      nd := regexp_replace(nd, '\m(FROM|JOIN)(\s+)public\.orders(\s+AS)?\s+(?!' || v_kw || '\M)([a-z_][a-z0-9_]*)',
                           '\1\2' || v_f || ' \4', 'gi');
      -- FROM / JOIN public.orders without alias
      nd := regexp_replace(nd, '\m(FROM|JOIN)(\s+)public\.orders\M', '\1\2' || v_f || ' orders', 'gi');
      nd := replace(replace(nd, '@@T@@', 'orders'), '@@D@@', 'orders');
      IF nd = d THEN CONTINUE; END IF;
      EXECUTE nd;
      n := n + 1;
      INSERT INTO public.lwb_admin_po_patch_log(fn, status, note) VALUES (r.sig, 'PATCHED', NULL)
      ON CONFLICT (fn) DO UPDATE SET status = excluded.status, note = NULL, at = now();
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO public.lwb_admin_po_patch_log(fn, status, note) VALUES (r.sig, 'FAILED', left(SQLERRM, 300))
      ON CONFLICT (fn) DO UPDATE SET status = excluded.status, note = excluded.note, at = now();
    END;
  END LOOP;
  RETURN n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_admin_po_repatch() FROM PUBLIC, anon, authenticated;

-- Fix (Mohit, 10 Dec 2026: Admin Dashboard Expenses / Net profit / Cash + Bank showed "—", Accounts could not load):
-- functions patched on 9 Dec with the first filter text (bare created_by) get the qualified text.
-- Only the filter text changes; the rest of each function is kept as it is live.
CREATE OR REPLACE FUNCTION public.lwb_admin_po_refilter()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  r record; d text; nd text; n int := 0;
  v_old text := '(SELECT * FROM public.orders WHERE NOT (SELECT public.lwb_admin_po_blind()) OR created_by IS NULL'
             || ' OR NOT (created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/)';
  v_new text := '(SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL'
             || ' OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/)';
BEGIN
  FOR r IN
    SELECT p.oid, p.oid::regprocedure::text AS sig
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace AND ns.nspname = 'public'
    WHERE p.prokind = 'f' AND p.proname <> 'lwb_admin_po_refilter' AND position(v_old IN p.prosrc) > 0
  LOOP
    BEGIN
      d := pg_get_functiondef(r.oid);
      nd := replace(d, v_old, v_new);
      IF nd = d THEN CONTINUE; END IF;
      EXECUTE nd;
      n := n + 1;
      INSERT INTO public.lwb_admin_po_patch_log(fn, status, note) VALUES (r.sig, 'PATCHED', NULL)
      ON CONFLICT (fn) DO UPDATE SET status = excluded.status, note = NULL, at = now();
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO public.lwb_admin_po_patch_log(fn, status, note) VALUES (r.sig, 'FAILED', left('refilter: ' || SQLERRM, 300))
      ON CONFLICT (fn) DO UPDATE SET status = excluded.status, note = excluded.note, at = now();
    END;
  END LOOP;
  RETURN n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_admin_po_refilter() FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE n int; m int; v_left int;
BEGIN
  n := public.lwb_admin_po_refilter();
  m := public.lwb_admin_po_repatch();
  SELECT count(*) INTO v_left FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname <> 'lwb_admin_po_refilter' AND p.prosrc LIKE '%(SELECT * FROM public.orders WHERE NOT (SELECT public.lwb_admin_po_blind()) OR created_by IS NULL%';
  RAISE NOTICE 'LWB-REPORT admin PO filter fix: % functions given the qualified filter, % newly patched, % still with the old text', n, m, v_left;
  IF v_left > 0 THEN RAISE EXCEPTION 'Old Admin PO filter text still in % functions', v_left; END IF;
END;
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

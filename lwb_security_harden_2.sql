-- LUXURY WRIST BRAND ERP — SECURITY HARDENING, PART 2 (Mohit, 12 Dec 2026)
--
-- Runs by itself on merge (Supabase apply workflow). Safe to run again. Tried first on the test project
-- (lwb-erp-test) by the System test workflow, with the robot, before it reaches live.
--
-- Mohit: "आपके हिसाब से उसको जितना प्रोटेक्शन देना आप दे सकते हैं ... प्रोटेक्शन दे के उसको सही कर दें".
-- Supabase security advisor (12 Dec 2026): 0 ERROR, 859 WARN. This file closes what can be closed without
-- breaking a page:
--
-- 1. 98 owner-rights (SECURITY DEFINER) helper functions that NO page, app, edge function, cron job, security
--    rule, view or normal function calls: only other owner-rights functions use them (which run as the owner
--    and need no grant). Closed to everyone except the server (service_role). Found by comparing every
--    function name with all html / js / ts / kt files, pg_policies, views, column defaults, checks, cron jobs
--    and the bodies of the normal (SECURITY INVOKER) functions on live.
-- 2. 15 trigger functions: a trigger runs without EXECUTE rights, so nobody needs to call them directly.
-- 3. 5 functions that need a login (opening stock, driver's orders, goods inward x3) closed to "no login" (anon).
--    They already refuse without an admin / driver login inside; now the door is shut before that too.
-- 4. 2 old sales-return trigger functions get a fixed search_path (advisor: role mutable search_path).
--
-- Left open on purpose (the website needs them): login, maintenance check, web catalog / web order, GPS device
-- (secret key), and the small helpers used inside security rules. The ~710 other owner-rights functions are
-- the buttons of the ERP pages; each checks the user's role inside, and the System test robot checks them.
-- Leaked-password protection (Supabase Auth setting) is switched on by .github/workflows/auth-hardening.yml.

BEGIN;

DO $h$
DECLARE
  s text; p regprocedure; n_closed int := 0; n_trg int := 0; n_anon int := 0;
BEGIN
  FOREACH s IN ARRAY ARRAY[
    'public.lwb_acc_add_entry(jsonb)',
    'public.lwb_acc_add_entry2(jsonb)',
    'public.lwb_acc_add_entry3(jsonb)',
    'public.lwb_acc_admin()',
    'public.lwb_acc_cashier()',
    'public.lwb_acc_shift_give_split(jsonb,jsonb,text)',
    'public.lwb_acc_shift_give(uuid,jsonb,text)',
    'public.lwb_acc_shift_give3(jsonb,jsonb,text,jsonb)',
    'public.lwb_acc_shift_ok(uuid)',
    'public.lwb_acc_shift_people()',
    'public.lwb_acc_start_date()',
    'public.lwb_acc_tally_user()',
    'public.lwb_admin_driver_mobiles()',
    'public.lwb_admin_list_users()',
    'public.lwb_admin_set_driver_mobile(uuid,text)',
    'public.lwb_bill_cashier()',
    'public.lwb_bill_change_approver()',
    'public.lwb_brand_month(uuid,date)',
    'public.lwb_bt_name()',
    'public.lwb_bt_role()',
    'public.lwb_cashbook_erp_admin()',
    'public.lwb_cashbook_user()',
    'public.lwb_cdoc_can()',
    'public.lwb_cdoc_role()',
    'public.lwb_change_log_admin()',
    'public.lwb_chat_my_role()',
    'public.lwb_company_admin()',
    'public.lwb_daily_wa_admin()',
    'public.lwb_dial_role()',
    'public.lwb_driver_submit_delivery_return(uuid,jsonb,text)',
    'public.lwb_driver_submit_delivery_with_payment(uuid,text,text,text,text,jsonb,numeric,text,text,text[])',
    'public.lwb_driver_trip_status()',
    'public.lwb_emp_editor()',
    'public.lwb_emp_list()',
    'public.lwb_emp_save(jsonb)',
    'public.lwb_gate_can(uuid)',
    'public.lwb_gate_holder()',
    'public.lwb_gate_is_holder(uuid)',
    'public.lwb_gate_name(uuid)',
    'public.lwb_gate_role(uuid)',
    'public.lwb_godown_reviewer()',
    'public.lwb_gst_user()',
    'public.lwb_has_page(text)',
    'public.lwb_hired_reader()',
    'public.lwb_is_cash_sale_party(text)',
    'public.lwb_lab_all()',
    'public.lwb_lab_can_pay()',
    'public.lwb_lab_head()',
    'public.lwb_lab_is_gm(uuid)',
    'public.lwb_lab_name(uuid)',
    'public.lwb_lab_role()',
    'public.lwb_ledger_viewer()',
    'public.lwb_loading_qty_open(uuid)',
    'public.lwb_login_otp_daily_role()',
    'public.lwb_mpin_is_admin()',
    'public.lwb_my_party_names()',
    'public.lwb_office_payment_viewer()',
    'public.lwb_order_company(uuid)',
    'public.lwb_order_has_company(uuid,uuid)',
    'public.lwb_order_visibility_role()',
    'public.lwb_outstanding_viewer()',
    'public.lwb_party_area_guess(uuid)',
    'public.lwb_party_parent(text)',
    'public.lwb_party_slab_editor()',
    'public.lwb_pg_code_of(bigint)',
    'public.lwb_po_delivered(uuid)',
    'public.lwb_price_admin_safe()',
    'public.lwb_price_history(text)',
    'public.lwb_pst_role()',
    'public.lwb_purchase_bill_log_list(integer)',
    'public.lwb_rate_ask_head(uuid,text)',
    'public.lwb_rate_ask_mine(uuid,text)',
    'public.lwb_rate_card_can_edit()',
    'public.lwb_receipt_edit_cancel(bigint)',
    'public.lwb_record_group_invoice_payment(uuid,uuid,date,numeric,text,text,text)',
    'public.lwb_register_group_tally_invoice(uuid,uuid,text,date,date,numeric,text,jsonb)',
    'public.lwb_return_gm(uuid)',
    'public.lwb_sales_edit_order(uuid,jsonb)',
    'public.lwb_save_tally_invoice(uuid,text,date,text)',
    'public.lwb_sku_company(text)',
    'public.lwb_sku_id_of(text)',
    'public.lwb_sku_now(text)',
    'public.lwb_sku_pcs_per_case(text)',
    'public.lwb_staff_pick_reader()',
    'public.lwb_stts_role()',
    'public.lwb_stx_approver()',
    'public.lwb_stx_role()',
    'public.lwb_stx_user()',
    'public.lwb_stx_viewer()',
    'public.lwb_tally_check_user()',
    'public.lwb_task_kind_for(uuid)',
    'public.lwb_task_under(uuid,uuid)',
    'public.lwb_tax_bill_can()',
    'public.lwb_tax_bill_role()',
    'public.lwb_trip_editor()',
    'public.lwb_trip_mark(uuid,text,double precision,double precision)',
    'public.lwb_vehicle_day_reader()',
    'public.lwb_view_as_me()'
  ]
  LOOP
    p := to_regprocedure(s);
    IF p IS NULL THEN CONTINUE; END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', p);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', p);
    n_closed := n_closed + 1;
  END LOOP;

  FOREACH s IN ARRAY ARRAY[
    'public.lwb_bill_change_bell_sales_head()',
    'public.lwb_gps_point_event()',
    'public.lwb_notify_driver_assignment()',
    'public.lwb_notify_return_to_operations()',
    'public.lwb_orders_bill_type_guard()',
    'public.lwb_orders_cash_sale_transport()',
    'public.lwb_orders_party_details_guard()',
    'public.lwb_party_mobile_after_change()',
    'public.lwb_party_owner_after_change()',
    'public.lwb_po_draft_stamp()',
    'public.lwb_pst_auto_link()',
    'public.lwb_pst_bill_log()',
    'public.lwb_sku_alias_on_rename()',
    'public.lwb_task_siren_admin_off()',
    'public.lwb_trip_wa_on_out()'
  ]
  LOOP
    p := to_regprocedure(s);
    IF p IS NULL THEN CONTINUE; END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', p);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', p);
    n_trg := n_trg + 1;
  END LOOP;

  FOREACH s IN ARRAY ARRAY[
    'public.lwb_add_opening_stock(uuid,integer,integer,text)',
    'public.lwb_driver_list_assigned_orders()',
    'public.lwb_post_goods_inward(text,text,date,date,text,text,text,text,jsonb,text,text,uuid)',
    'public.lwb_post_goods_inward(text,text,date,date,text,text,text,text,jsonb,text,text)',
    'public.lwb_post_goods_inward(text,text,date,date,text,text,text,text,jsonb)'
  ]
  LOOP
    p := to_regprocedure(s);
    IF p IS NULL THEN CONTINUE; END IF;
    IF has_function_privilege('authenticated', p, 'EXECUTE') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', p);
    END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', p);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', p);
    n_anon := n_anon + 1;
  END LOOP;

  IF to_regprocedure('public.set_sales_return_approval_requirement()') IS NOT NULL THEN
    ALTER FUNCTION public.set_sales_return_approval_requirement() SET search_path = public, pg_temp;
  END IF;
  IF to_regprocedure('public.validate_sales_return_qty()') IS NOT NULL THEN
    ALTER FUNCTION public.validate_sales_return_qty() SET search_path = public, pg_temp;
  END IF;

  RAISE NOTICE 'security harden 2: % helpers closed, % trigger functions closed, % closed to anon', n_closed, n_trg, n_anon;
END
$h$;

COMMIT;

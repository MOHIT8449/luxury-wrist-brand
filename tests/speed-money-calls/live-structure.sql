-- Structure only: the live tables and functions as they were on 23 Dec 2026, before lwb_speed_money_calls_setup.sql.
-- No business data. Used by speed-money-calls.test.mjs to compare old and new results.
SET check_function_bodies = off;
CREATE TABLE public.lwb_salesmen(user_id uuid, kind text);

CREATE TABLE public.dispatch_assignments(id uuid, order_id uuid, loading_person text, driver_name text, driver_mobile text, vehicle_no text, transporter_name text, assigned_by uuid, assigned_at timestamp with time zone, loading_started_at timestamp with time zone, loading_completed_at timestamp with time zone, remarks text, loading_manager_id uuid, created_at timestamp with time zone, updated_at timestamp with time zone, trip_id bigint, loaded_from text);
CREATE TABLE public.lwb_acc_banks(id bigint, name text, account_no text, opening_balance numeric(14,2), opening_date date, active boolean, created_by uuid, created_at timestamp with time zone);
CREATE TABLE public.lwb_acc_categories(id bigint, kind text, name text, active boolean, sort integer, created_by uuid, created_at timestamp with time zone, staff_link boolean);
CREATE TABLE public.lwb_acc_day_close(id bigint, close_date date, is_start boolean, opening numeric(14,2), cash_in numeric(14,2), cash_out numeric(14,2), deposit numeric(14,2), withdraw numeric(14,2), expected numeric(14,2), counted numeric(14,2), counted_notes jsonb, handed_to uuid, handed_to_name text, note text, closed_by uuid, closed_at timestamp with time zone, returned_amount numeric(14,2), returned_by uuid, returned_at timestamp with time zone, return_note text, cancelled_by uuid, cancelled_at timestamp with time zone, cancel_reason text);
CREATE TABLE public.lwb_acc_entries(id uuid, entry_date date, kind text, category_id bigint, mode text, bank_id bigint, amount numeric(14,2), party text, ref_no text, remark text, created_by uuid, created_at timestamp with time zone, cancelled_by uuid, cancelled_at timestamp with time zone, cancel_reason text, staff_id bigint, photo_paths text[], gst_bill boolean, gst_amount numeric(14,2), gstin text, entry_time time without time zone, cash_notes jsonb, vehicle_id uuid, over_salary boolean);
CREATE TABLE public.lwb_acc_resets(id bigint, start_date date, opening_cash numeric(14,2), banks jsonb, counts jsonb, done_by uuid, done_by_name text, done_at timestamp with time zone);
CREATE TABLE public.lwb_acc_shift_handovers(id bigint, given_by uuid, given_to uuid, given_at timestamp with time zone, book_cash numeric(14,2), counted numeric(14,2), counted_notes jsonb, note text, status text, received_amount numeric(14,2), received_by uuid, received_at timestamp with time zone, receive_note text, cancelled_by uuid, cancelled_at timestamp with time zone, batch_id bigint, bag_no text, give_sign text, give_signed_at timestamp with time zone, recv_sign text, recv_signed_at timestamp with time zone, recv_notes jsonb, part_notes jsonb, auto_tijori boolean);
CREATE TABLE public.lwb_acc_swaps(entry_id uuid, person text, created_by uuid, created_at timestamp with time zone);
CREATE TABLE public.lwb_acc_verify(src text, src_id uuid, status text, bank_id bigint, note text, verified_by uuid, verified_at timestamp with time zone);
CREATE TABLE public.lwb_admin_po_settings(id boolean, maker_roles text[], viewer_roles text[], updated_at timestamp with time zone);
CREATE TABLE public.lwb_bank_payer_map(pkey text, party text, company_id uuid, n integer, last_at timestamp with time zone);
CREATE TABLE public.lwb_bank_stmt_imports(id bigint, bank_id bigint, file_name text, from_date date, to_date date, rows_in_file integer, rows_new integer, rows_skipped integer, auto_matched integer, created_by uuid, created_at timestamp with time zone);
CREATE TABLE public.lwb_bank_stmt_lines(id uuid, bank_id bigint, import_id bigint, seq integer, fp text, txn_date date, narration text, ref_no text, debit numeric(14,2), credit numeric(14,2), balance numeric(16,2), status text, how text, link_src text, link_id uuid, receipt_id uuid, verified_here boolean, party text, category_id bigint, note text, no_auto boolean, done_by uuid, done_at timestamp with time zone, created_at timestamp with time zone, pair_entry uuid);
CREATE TABLE public.lwb_companies(id uuid, name text, color text, supplier_credit_days integer, market_credit_days integer, active boolean, sort_no integer, created_at timestamp with time zone, updated_at timestamp with time zone, updated_by uuid, pack_unit text, purchase_billing text, quick_slip boolean, direct_out boolean);
CREATE TABLE public.lwb_customer_master(id uuid, customer_no bigint, customer_code text, customer_name text, gstin text, billing_address text, city text, state text, pincode text, contact_person text, mobile text, credit_days integer, is_active boolean, created_at timestamp with time zone, updated_at timestamp with time zone, pan text, gst_registration_status text, kyc_free_orders integer, kyc_orders_used integer, min_order_kg numeric(10,2), order_every_days integer, merged_into uuid, merged_at timestamp with time zone, geo_lat double precision, geo_lng double precision, geo_set_at timestamp with time zone, credit_limit numeric(14,2), area text, brand_ids uuid[], is_cash_sale boolean, party_type text, bill_type text, rate_slab_code text, rate_slab_by uuid, rate_slab_at timestamp with time zone, tax_reg text, shop_photo text, landmark text, shop_photo2 text, geo_status text, geo_by uuid, geo_acc numeric, geo_order_id uuid, geo_ok_by uuid, geo_ok_at timestamp with time zone, pickup_only boolean);
CREATE TABLE public.lwb_delivery_reports(id uuid, order_id uuid, assignment_id uuid, driver_user_id uuid, delivery_status text, received_by text, pod_path text, delivery_note text, cash_reported numeric(14,2), payment_mode text, payment_reference text, collection_review_status text, reported_at timestamp with time zone, cash_amount numeric(14,2), cash_notes jsonb, online_amount numeric(14,2), online_mode text, online_reference text, online_photo_paths text[], payment_saved_at timestamp with time zone, payment_status text, payment_reviewed_by uuid, payment_reviewed_at timestamp with time zone, payment_review_note text, bank_ref text, office_received boolean, created_at timestamp with time zone, updated_at timestamp with time zone);
CREATE TABLE public.lwb_driver_delivery_returns(id uuid, order_id uuid, driver_user_id uuid, note text, status text, total_return_amount numeric(16,2), created_at timestamp with time zone, reviewed_by uuid, reviewed_at timestamp with time zone, review_note text, photo_paths text[], goods_received_at timestamp with time zone, goods_received_by uuid, goods_received_note text, updated_at timestamp with time zone, count_status text, count_lines jsonb, count_by uuid, count_at timestamp with time zone, count_note text, verify_by uuid, verify_at timestamp with time zone, verify_note text);
CREATE TABLE public.lwb_internal_bills(id uuid, order_id uuid, internal_bill_no text, bill_date date, order_no text, customer_name text, loaded_qty numeric(16,3), goods_amount numeric(16,2), items jsonb, created_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone);
CREATE TABLE public.lwb_party_allocs(id uuid, receipt_id uuid, order_id uuid, amount numeric(14,2), created_by uuid, created_at timestamp with time zone, cancelled_by uuid, cancelled_at timestamp with time zone, refund_id uuid);
CREATE TABLE public.lwb_party_opening_balances(id uuid, customer_name text, as_of_date date, amount numeric(14,2), remarks text, updated_by uuid, updated_at timestamp with time zone, company_id uuid);
CREATE TABLE public.lwb_party_refunds(id uuid, acc_entry_id uuid, party text, company_id uuid, refund_date date, amount numeric(14,2), mode text, ref_no text, remark text, created_by uuid, created_at timestamp with time zone, cancelled_by uuid, cancelled_at timestamp with time zone);
CREATE TABLE public.lwb_payment_collections(id uuid, invoice_id uuid, collection_date date, amount numeric(14,2), payment_mode text, reference_no text, remarks text, status text, submitted_by uuid, submitted_at timestamp with time zone, reviewed_by uuid, reviewed_at timestamp with time zone, review_note text, internal_bill_id uuid, created_at timestamp with time zone, updated_at timestamp with time zone);
CREATE TABLE public.lwb_sku_alias(alias_key text, sku_id uuid, source text, created_at timestamp with time zone);
CREATE TABLE public.lwb_tally_invoices(order_id uuid, invoice_no text, invoice_date date, note text, entered_by uuid, entered_at timestamp with time zone, updated_by uuid, updated_at timestamp with time zone, amount numeric(14,2), bills jsonb, created_at timestamp with time zone, made_by_role text, verify_needed boolean, verified_by uuid, verified_at timestamp with time zone);
CREATE TABLE public.lwb_tally_notes(id uuid, order_id uuid, kind text, note_no text, note_date date, amount numeric(14,2), reason text, created_by uuid, created_at timestamp with time zone, cancelled_by uuid, cancelled_at timestamp with time zone, is_kasar boolean);
CREATE TABLE public.lwb_tally_party_map(tally_key text, tally_name text, customer_name text, updated_at timestamp with time zone, updated_by uuid, pan text, pan_set_by uuid, pan_set_at timestamp with time zone, pan_reason text, pan_reason_by uuid, pan_reason_by_name text, pan_reason_at timestamp with time zone);
CREATE TABLE public.lwb_tally_payments(id uuid, receipt_id uuid, order_id uuid, pay_date date, mode text, amount numeric(14,2), ref_no text, cash_notes jsonb, remark text, created_by uuid, created_at timestamp with time zone, cancelled_by uuid, cancelled_at timestamp with time zone, party text, company_id uuid);
CREATE TABLE public.order_items(id uuid, order_id uuid, sku_name text, ordered_qty numeric, approved_qty numeric, loaded_qty numeric, rate numeric, unit_weight numeric, amount numeric, total_weight numeric, created_at timestamp with time zone, entry_uom text, ordered_pallet_qty integer, cases_per_pallet_snapshot integer, updated_at timestamp with time zone, asked_rate numeric(12,2), ask_note text, ask_status text, ask_by uuid, ask_at timestamp with time zone, ask_decided_by uuid, ask_decided_at timestamp with time zone, ask_fixed_rate numeric(12,2), roi_used numeric(12,2));
CREATE TABLE public.orders(id uuid, order_no text, order_date timestamp with time zone, customer_name text, transportation text, sales_person text, status text, total_qty numeric, total_amount numeric, total_weight numeric, created_by uuid, created_at timestamp with time zone, approved_by uuid, approved_at timestamp with time zone, cancelled_by uuid, cancelled_at timestamp with time zone, cancellation_reason text, notes text, cancel_reason text, manager_note text, priority text, priority_set_by uuid, priority_set_at timestamp with time zone, updated_at timestamp with time zone, sp_pallets integer, sp_sheets integer, bill_changes jsonb, sp_ret_pallets integer, sp_ret_sheets integer, cash_buyer_name text, cash_buyer_mobile text, reapprove_from text, reapprove_by uuid, reapprove_at timestamp with time zone, reapprove_note text, bill_type text, bill_type_set_by uuid, bill_type_set_at timestamp with time zone, bill_note text, bill_made_as text);
CREATE TABLE public.sales_returns(id uuid, return_no text, return_date date, customer_id uuid, original_invoice_no text, reason text, total_amount numeric(14,2), credit_note_no text, status text, notes text, created_at timestamp with time zone, order_id uuid, challan_no text, challan_date date, approval_status text, approved_by uuid, approved_at timestamp with time zone, rejection_reason text, original_order_id uuid, requires_admin_approval boolean, admin_approved_by uuid, admin_approved_at timestamp with time zone, updated_at timestamp with time zone);
CREATE TABLE public.sku_master(id uuid, sku_name text, pcs_per_case integer, is_active boolean, created_at timestamp with time zone, hsn_code text, pack_size integer, gst_rate numeric(5,2), cess_rate numeric(5,2), unit_weight_kg numeric(12,3), cases_per_pallet integer, category text, company_id uuid, pack_unit text, mrp_per_case numeric(14,2), updated_at timestamp with time zone, image_url text, image_raw_url text, seq_no integer);
CREATE TABLE public.tax_invoices(id uuid, order_id uuid, invoice_no text, invoice_date date, taxable_amount numeric, cgst_amount numeric, sgst_amount numeric, igst_amount numeric, cess_amount numeric, discount_amount numeric, round_off numeric, grand_total numeric, eway_bill_no text, eway_bill_date date, payment_terms text, created_by uuid, created_at timestamp with time zone, notes text, updated_at timestamp with time zone);
CREATE TABLE public.user_profiles(id uuid, full_name text, role text, mobile text, active boolean, created_at timestamp with time zone, updated_at timestamp with time zone);
CREATE OR REPLACE FUNCTION public.lwb_acc_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) = 'admin');
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_book_day(p_at timestamp with time zone)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.lwb_acc_day_close c
                           WHERE c.cancelled_at IS NULL AND c.close_date = (p_at AT TIME ZONE 'Asia/Kolkata')::date
                             AND c.closed_at <= p_at)
              THEN (p_at AT TIME ZONE 'Asia/Kolkata')::date + 1
              ELSE (p_at AT TIME ZONE 'Asia/Kolkata')::date END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_cashier()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) = 'cashier')
      OR public.lwb_acc_duty_cashier(auth.uid());
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_cashier_batch()
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT h.batch_id FROM public.lwb_acc_shift_handovers h JOIN public.user_profiles p ON p.id = h.given_to
  WHERE h.status = 'RECEIVED' AND lower(btrim(p.role)) <> 'admin'
  GROUP BY h.batch_id ORDER BY max(h.given_at) DESC, h.batch_id DESC LIMIT 1;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_duty_cashier(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT p_user IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_user AND p.active = true AND lower(btrim(p.role)) = 'manager')
    AND EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers h
                WHERE h.status = 'RECEIVED' AND h.given_to = p_user AND h.batch_id = public.lwb_acc_cashier_batch());
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_lines()
 RETURNS TABLE(src text, id uuid, book_date date, at timestamp with time zone, kind text, mode text, amount numeric, category text, party text, ref text, remark text, order_no text, bank_id bigint, cash_effect numeric, needs_verify boolean, created_by uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT l.* FROM public.lwb_acc_lines_all() l
  WHERE l.book_date >= public.lwb_acc_start_date()
     OR (l.src = 'PAYMENT' AND (l.at AT TIME ZONE 'Asia/Kolkata')::date >= public.lwb_acc_start_date());
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_pay_day(p_pay date, p_at timestamp with time zone)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT least(coalesce(p_pay, (p_at AT TIME ZONE 'Asia/Kolkata')::date), (p_at AT TIME ZONE 'Asia/Kolkata')::date);
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_start_date()
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ SELECT coalesce((SELECT max(r.start_date) FROM public.lwb_acc_resets r), DATE '2000-01-01') $function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_tally_user()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) IN ('accounts','admin'));
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_today()
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_user()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) IN ('accounts','admin','cashier'))
      OR public.lwb_acc_duty_cashier(auth.uid());
$function$;
CREATE OR REPLACE FUNCTION public.lwb_admin_po_blind()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT auth.uid() IS NOT NULL AND NOT coalesce((
    SELECT lower(btrim(p.role)) = ANY (s.viewer_roles)
    FROM public.user_profiles p, public.lwb_admin_po_settings s
    WHERE p.id = auth.uid() AND p.active IS TRUE), false);
$function$;
CREATE OR REPLACE FUNCTION public.lwb_admin_po_makers()
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce(array_agg(p.id), '{}'::uuid[])
  FROM public.user_profiles p, public.lwb_admin_po_settings s
  WHERE lower(btrim(p.role)) = ANY (s.maker_roles);
$function$;
CREATE OR REPLACE FUNCTION public.lwb_bank_candidates(p_bank bigint, p_since date)
 RETURNS TABLE(src text, id uuid, book_date date, amount numeric, mode text, dir text, refn text, party text, category text, ref text, kind text, need boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT l.src, l.id, l.book_date, l.amount, l.mode,
         CASE WHEN l.kind IN ('IN','DEPOSIT') THEN 'C' ELSE 'D' END,
         public.lwb_bank_norm(l.ref), l.party, l.category, l.ref, l.kind, l.needs_verify
  FROM public.lwb_acc_lines() l
  LEFT JOIN public.lwb_acc_verify v ON v.src = l.src AND v.src_id = l.id
  WHERE l.book_date >= p_since
    AND ( (l.needs_verify AND coalesce(l.bank_id, p_bank) = p_bank
           AND (v.src_id IS NULL OR (v.status = 'VERIFIED' AND v.bank_id = p_bank)))
       OR (NOT l.needs_verify AND l.bank_id = p_bank AND (l.kind = 'WITHDRAW' OR (l.kind = 'OUT' AND l.mode <> 'CASH'))) )
    AND NOT EXISTS (SELECT 1 FROM public.lwb_bank_stmt_lines x
                    WHERE x.link_src = l.src AND x.link_id = l.id AND x.status IN ('MATCHED','ASSIGNED'));
$function$;
CREATE OR REPLACE FUNCTION public.lwb_bank_mode_fits(p_mode text, p_narration text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE public.lwb_bank_line_kind(p_narration)
           WHEN 'UPI' THEN upper(coalesce(p_mode,'')) = 'UPI'
           WHEN 'BANK' THEN upper(coalesce(p_mode,'')) IN ('BANK','RTGS','NEFT','IMPS')
           WHEN 'CHEQUE' THEN upper(coalesce(p_mode,'')) = 'CHEQUE'
           ELSE true END
$function$;
CREATE OR REPLACE FUNCTION public.lwb_bank_norm(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ SELECT upper(regexp_replace(coalesce(p,''), '[^A-Za-z0-9]', '', 'g')) $function$;
CREATE OR REPLACE FUNCTION public.lwb_bank_payer_sure(p_key text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN count(*) = 1 AND (max(m.n) >= 2 OR p_key ~ '^(AC|IMPS):') THEN max(m.party) END
  FROM public.lwb_bank_payer_map m WHERE m.pkey = p_key;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_is_field_salesman()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p
    JOIN public.lwb_salesmen s ON s.user_id = p.id
    WHERE p.id = auth.uid() AND lower(btrim(p.role)) IN ('sales','salesman') AND s.kind = 'FIELD');
$function$;
CREATE OR REPLACE FUNCTION public.lwb_ledger_viewer()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles p
    WHERE p.id = auth.uid() AND p.active = true
      AND lower(btrim(p.role)) IN
        ('admin','accounts','manager','sales','salesman','collector')
  ) AND NOT public.lwb_is_field_salesman();
$function$;
CREATE OR REPLACE FUNCTION public.lwb_order_bill_numbers(p_order_id uuid)
 RETURNS TABLE(gross numeric, approved_return numeric, pending_return numeric, net numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH g AS (
    SELECT COALESCE(SUM(ROUND(COALESCE(i.loaded_qty,0)::numeric * COALESCE(i.rate,0)::numeric,2)),0) AS gross
    FROM public.order_items i WHERE i.order_id = p_order_id AND COALESCE(i.loaded_qty,0) > 0),
  r AS (
    SELECT COALESCE(SUM(x.total_return_amount) FILTER (WHERE x.status = 'APPROVED'),0) AS ok,
           COALESCE(SUM(x.total_return_amount) FILTER (WHERE x.status = 'PENDING_OFFICE'),0) AS wait
    FROM public.lwb_driver_delivery_returns x WHERE x.order_id = p_order_id)
  SELECT g.gross, r.ok, r.wait, GREATEST(0, g.gross - r.ok) FROM g, r;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_order_company(p_order_id uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH l AS (
    SELECT coalesce(
             (SELECT s.company_id FROM public.sku_master s
              WHERE upper(btrim(s.sku_name)) = upper(btrim(i.sku_name)) AND s.company_id IS NOT NULL LIMIT 1),
             (SELECT s.company_id FROM public.lwb_sku_alias a JOIN public.sku_master s ON s.id = a.sku_id
              WHERE a.alias_key = upper(btrim(i.sku_name)) AND s.company_id IS NOT NULL LIMIT 1),
             (SELECT s.company_id FROM public.sku_master s
              WHERE public.lwb_sku_words(s.sku_name) = public.lwb_sku_words(i.sku_name) AND s.company_id IS NOT NULL LIMIT 1)) AS c
    FROM public.order_items i
    WHERE i.order_id = p_order_id AND nullif(btrim(coalesce(i.sku_name,'')),'') IS NOT NULL
  )
  SELECT CASE WHEN count(DISTINCT c) = 1 THEN (array_agg(DISTINCT c) FILTER (WHERE c IS NOT NULL))[1] END FROM l;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_order_office_paid(p_order_id uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT round(COALESCE((SELECT sum(p.amount) FROM public.lwb_tally_payments p
                         WHERE p.order_id = p_order_id AND p.cancelled_at IS NULL),0)
             + COALESCE((SELECT sum(a.amount) FROM public.lwb_party_allocs a
                         WHERE a.order_id = p_order_id AND a.cancelled_at IS NULL),0), 2);
$function$;
CREATE OR REPLACE FUNCTION public.lwb_party_key(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ SELECT btrim(regexp_replace(upper(coalesce(p,'')), '[^A-Z0-9]+', ' ', 'g')) $function$;
CREATE OR REPLACE FUNCTION public.lwb_party_ledger()
 RETURNS TABLE(entry_date date, entry_kind text, customer_name text, ref_no text, order_no text, debit numeric, credit numeric, note text, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH tb AS (
    SELECT t.order_id, t.invoice_no, t.invoice_date, t.amount, t.entered_at, t.bills
    FROM public.lwb_tally_invoices t WHERE t.amount IS NOT NULL
  )
  -- every row on the main party (group); a row of a name under it says that name
  SELECT e.entry_date, e.entry_kind, public.lwb_party_parent(e.customer_name), e.ref_no, e.order_no,
         e.debit, e.credit,
         CASE WHEN public.lwb_party_key(public.lwb_party_parent(e.customer_name)) <> public.lwb_party_key(e.customer_name)
              THEN concat_ws(' · ', e.note, 'PO party ' || e.customer_name) ELSE e.note END,
         e.created_at
  FROM (
    SELECT ob.as_of_date, 'OPENING'::text, btrim(ob.customer_name),
           'Opening Balance'::text, NULL::text,
           GREATEST(ob.amount,0)::numeric, GREATEST(-ob.amount,0)::numeric,
           ob.remarks, ob.updated_at
    FROM public.lwb_party_opening_balances ob

    UNION ALL
    SELECT b.bill_date, 'ERP_BILL', btrim(b.customer_name),
           b.internal_bill_no, b.order_no,
           b.goods_amount::numeric, 0::numeric,
           'ERP Internal Bill', b.created_at
    FROM public.lwb_internal_bills b
    WHERE NOT EXISTS (SELECT 1 FROM tb WHERE tb.order_id = b.order_id)

    UNION ALL
    SELECT i.invoice_date::date, 'OLD_INVOICE', btrim(o.customer_name),
           i.invoice_no, o.order_no,
           COALESCE(i.grand_total,0)::numeric, 0::numeric,
           'Old ERP invoice record', NULL::timestamptz
    FROM public.tax_invoices i
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = i.order_id
    WHERE NOT EXISTS (SELECT 1 FROM tb WHERE tb.order_id = i.order_id)

    UNION ALL
    -- one row per Tally bill line, with the name the bill was made in
    SELECT tb.invoice_date, 'TALLY_BILL', btrim(o.customer_name),
           coalesce(nullif(btrim(f.b->>'no'),''), tb.invoice_no), o.order_no,
           CASE WHEN f.b IS NULL OR jsonb_typeof(f.b) <> 'object' THEN tb.amount ELSE (f.b->>'amount')::numeric END,
           0::numeric,
           'Tally bill' || coalesce(' · bill in ' || nullif(btrim(f.b->>'firm'),''), ''), tb.entered_at
    FROM tb
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = tb.order_id
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tb.bills) = 'array' AND jsonb_array_length(tb.bills) > 0
                                                 THEN tb.bills ELSE '[null]'::jsonb END) f(b)

    UNION ALL
    -- party payment on the main party (split over its bills, rest advance)
    SELECT p.pay_date, 'PARTY_PAYMENT', btrim(p.party),
           p.mode || COALESCE(' ' || NULLIF(btrim(p.ref_no),''),''), NULL::text,
           0::numeric, p.amount::numeric,
           'Party payment' || COALESCE(' · ' || p.remark,''), p.created_at
    FROM public.lwb_tally_payments p
    WHERE p.order_id IS NULL AND p.cancelled_at IS NULL

    UNION ALL
    SELECT n.note_date, CASE WHEN n.kind = 'CREDIT' THEN 'CREDIT_NOTE' ELSE 'DEBIT_NOTE' END,
           btrim(o.customer_name), n.note_no, o.order_no,
           CASE WHEN n.kind = 'DEBIT' THEN n.amount ELSE 0 END::numeric,
           CASE WHEN n.kind = 'CREDIT' THEN n.amount ELSE 0 END::numeric,
           COALESCE(n.reason, CASE WHEN n.kind = 'CREDIT' THEN 'Credit note' ELSE 'Debit note' END)
             || ' · Tally bill ' || tb.invoice_no,
           n.created_at
    FROM public.lwb_tally_notes n
    JOIN tb ON tb.order_id = n.order_id
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = n.order_id
    WHERE n.cancelled_at IS NULL

    UNION ALL
    SELECT c.collection_date, 'PAYMENT',
           btrim(COALESCE(b.customer_name, o.customer_name)),
           c.payment_mode || COALESCE(' ' || NULLIF(btrim(c.reference_no),''),''),
           COALESCE(b.order_no, o.order_no),
           0::numeric, c.amount::numeric,
           'Against ' || COALESCE(b.internal_bill_no, i.invoice_no),
           c.reviewed_at
    FROM public.lwb_payment_collections c
    LEFT JOIN public.lwb_internal_bills b ON b.id = c.internal_bill_id
    LEFT JOIN public.tax_invoices i ON i.id = c.invoice_id
    LEFT JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = i.order_id
    WHERE c.status = 'POSTED'

    UNION ALL
    SELECT p.pay_date, 'OFFICE_PAYMENT', btrim(o.customer_name),
           p.mode || COALESCE(' ' || NULLIF(btrim(p.ref_no),''),''), o.order_no,
           0::numeric, p.amount::numeric,
           'Payment Collection · Tally bill ' || COALESCE(t.invoice_no,'') || COALESCE(' · ' || p.remark,''),
           p.created_at
    FROM public.lwb_tally_payments p
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = p.order_id
    LEFT JOIN public.lwb_tally_invoices t ON t.order_id = p.order_id
    WHERE p.cancelled_at IS NULL

    UNION ALL
    SELECT timezone('Asia/Kolkata', COALESCE(d.payment_reviewed_at, d.reported_at))::date, 'DRIVER_PAYMENT',
           btrim(COALESCE(b.customer_name, o.customer_name)),
           COALESCE(NULLIF(d.payment_mode,''), 'CASH')
             || COALESCE(' ' || NULLIF(btrim(COALESCE(d.bank_ref, d.online_reference, d.payment_reference)),''),''),
           o.order_no,
           0::numeric, d.cash_reported::numeric,
           'Driver ' || COALESCE(NULLIF(btrim(dp.full_name),''), 'payment')
             || ', received by ' || COALESCE(NULLIF(btrim(rp.full_name),''), 'office'),
           d.payment_reviewed_at
    FROM public.lwb_delivery_reports d
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = d.order_id
    LEFT JOIN public.lwb_internal_bills b ON b.order_id = d.order_id
    LEFT JOIN public.user_profiles dp ON dp.id = d.driver_user_id
    LEFT JOIN public.user_profiles rp ON rp.id = d.payment_reviewed_by
    WHERE d.payment_status = 'VERIFIED' AND d.cash_reported > 0
      AND (b.id IS NOT NULL OR EXISTS (SELECT 1 FROM public.tax_invoices t WHERE t.order_id = d.order_id)
           OR EXISTS (SELECT 1 FROM tb WHERE tb.order_id = d.order_id))

    UNION ALL
    SELECT COALESCE(r.reviewed_at, r.created_at)::date, 'DRIVER_RETURN',
           btrim(o.customer_name), 'Driver return', o.order_no,
           0::numeric, r.total_return_amount::numeric,
           'Office approved driver return', r.reviewed_at
    FROM public.lwb_driver_delivery_returns r
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = r.order_id
    WHERE r.status = 'APPROVED' AND r.total_return_amount > 0
      AND NOT EXISTS (SELECT 1 FROM tb WHERE tb.order_id = r.order_id)

    UNION ALL
    SELECT s.return_date::date, 'SALES_RETURN', btrim(o.customer_name),
           s.return_no, o.order_no,
           0::numeric, COALESCE(s.total_amount,0)::numeric,
           'Admin approved sales return', NULL::timestamptz
    FROM public.sales_returns s
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = s.order_id
    WHERE lower(btrim(COALESCE(s.approval_status,''))) = 'approved'
      AND COALESCE(s.total_amount,0) > 0
      AND NOT EXISTS (SELECT 1 FROM tb WHERE tb.order_id = s.order_id)
    UNION ALL
    -- money given back to the party (Cash Out > Party refund): Debit, the advance with us goes down
    SELECT rf.refund_date, 'PARTY_REFUND', btrim(rf.party),
           rf.mode || COALESCE(' ' || NULLIF(btrim(rf.ref_no),''),''), NULL::text,
           rf.amount::numeric, 0::numeric,
           'Refund to party' || COALESCE(' · ' || NULLIF(btrim(rf.remark),''),''), rf.created_at
    FROM public.lwb_party_refunds rf
    WHERE rf.cancelled_at IS NULL
  ) e(entry_date, entry_kind, customer_name, ref_no, order_no, debit, credit, note, created_at)
  WHERE public.lwb_ledger_viewer();
$function$;
CREATE OR REPLACE FUNCTION public.lwb_party_ledger_b()
 RETURNS TABLE(entry_date date, entry_kind text, customer_name text, ref_no text, order_no text, debit numeric, credit numeric, note text, created_at timestamp with time zone, company_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH op AS (
    SELECT public.lwb_party_parent(ob.customer_name) AS parent, ob.as_of_date, ob.amount, ob.updated_at, ob.company_id
    FROM public.lwb_party_opening_balances ob
  ), pp AS (
    SELECT public.lwb_party_parent(p.party) AS parent, p.pay_date, p.amount, p.created_at, p.company_id
    FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
  )
  SELECT l.entry_date, l.entry_kind, l.customer_name, l.ref_no, l.order_no, l.debit, l.credit, l.note, l.created_at,
         CASE l.entry_kind WHEN 'OPENING' THEN o1.company_id WHEN 'PARTY_PAYMENT' THEN p1.company_id
                           WHEN 'PARTY_REFUND' THEN r1.company_id ELSE b.c END
  FROM public.lwb_party_ledger() l
  -- the PO of this party with this number (the one with the Tally bill first), then its brand
  LEFT JOIN LATERAL (
    SELECT public.lwb_order_company(o.id) AS c
    FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o
    WHERE nullif(btrim(l.order_no),'') IS NOT NULL AND o.order_no::text = l.order_no
    ORDER BY (public.lwb_party_key(public.lwb_party_parent(o.customer_name)) = public.lwb_party_key(l.customer_name)) DESC,
             EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id) DESC,
             o.order_date DESC NULLS LAST, o.id
    LIMIT 1) b ON true
  LEFT JOIN LATERAL (SELECT op.company_id FROM op WHERE l.entry_kind = 'OPENING' AND op.parent = l.customer_name
                       AND op.as_of_date = l.entry_date AND op.updated_at IS NOT DISTINCT FROM l.created_at
                       AND GREATEST(op.amount,0) = l.debit AND GREATEST(-op.amount,0) = l.credit LIMIT 1) o1 ON true
  LEFT JOIN LATERAL (SELECT pp.company_id FROM pp WHERE l.entry_kind = 'PARTY_PAYMENT' AND pp.parent = l.customer_name
                       AND pp.pay_date = l.entry_date AND pp.created_at IS NOT DISTINCT FROM l.created_at
                       AND pp.amount = l.credit LIMIT 1) p1 ON true
  LEFT JOIN LATERAL (SELECT rf.company_id FROM public.lwb_party_refunds rf WHERE l.entry_kind = 'PARTY_REFUND'
                       AND rf.cancelled_at IS NULL AND rf.created_at = l.created_at AND rf.amount = l.debit LIMIT 1) r1 ON true;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_party_ledger_bal()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  WITH l AS (SELECT * FROM public.lwb_party_ledger_b())
  SELECT jsonb_build_object(
    'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('parent', z.parent, 'company_id', z.company_id, 'bal', z.bal)), '[]'::jsonb)
             FROM (SELECT l.customer_name AS parent, l.company_id, round(sum(coalesce(l.debit,0) - coalesce(l.credit,0)), 2) AS bal
                   FROM l GROUP BY 1, 2) z),
    'over', (SELECT coalesce(jsonb_agg(jsonb_build_object('parent', z.parent, 'company_id', z.company_id, 'order_no', z.order_no, 'amount', z.amt)), '[]'::jsonb)
             FROM (SELECT l.customer_name AS parent, l.company_id, l.order_no, round(sum(coalesce(l.credit,0) - coalesce(l.debit,0)), 2) AS amt
                   FROM l WHERE nullif(btrim(l.order_no),'') IS NOT NULL GROUP BY 1, 2, 3) z
             WHERE z.amt > 0.5));
$function$;
CREATE OR REPLACE FUNCTION public.lwb_po_billable(p_status text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT coalesce(lower(btrim(p_status)),'') IN
    ('approved','approved_next','manager_approved','warehouse_approved','transport_allocated','allocated',
     'loading','loaded','invoiced','dispatched','delivered');
$function$;
CREATE OR REPLACE FUNCTION public.lwb_sku_words(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT string_agg(w, ' ' ORDER BY w)
  FROM unnest(string_to_array(upper(btrim(regexp_replace(coalesce(p,''), '\s+', ' ', 'g'))), ' ')) w
  WHERE w <> '';
$function$;
CREATE OR REPLACE FUNCTION public.lwb_tally_bill_rows(p_days integer)
 RETURNS TABLE(order_id uuid, order_no text, party text, status text, order_date date, dispatch_date date, invoice_no text, invoice_date date, bill_amount numeric, erp_amount numeric, approved_return numeric, pending_return numeric, credit_notes numeric, debit_notes numeric, collected numeric, verified numeric, due numeric, credit_pending numeric, delivery text, notes jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH o AS (
    SELECT o.id, o.order_no::text AS order_no, btrim(o.customer_name::text) AS party,
           lower(btrim(coalesce(o.status::text,''))) AS status, o.order_date::date AS order_date,
           coalesce((SELECT max(a.loading_completed_at) FROM public.dispatch_assignments a WHERE a.order_id = o.id)
                    AT TIME ZONE 'Asia/Kolkata', o.order_date::timestamp)::date AS dispatch_date
    FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o
    WHERE (lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched','delivered')
           -- billed before loading: the Tally bill is due from the day it is made
           OR (public.lwb_po_billable(o.status::text)
               AND EXISTS (SELECT 1 FROM public.lwb_tally_invoices ti WHERE ti.order_id = o.id)))
      AND o.order_date::date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - least(greatest(coalesce(p_days,120),1),400)
  )
  SELECT o.id, o.order_no, o.party, o.status, o.order_date, o.dispatch_date,
         t.invoice_no, t.invoice_date, t.amount, b.gross, b.approved_return, b.pending_return,
         coalesce(n.cr,0), coalesce(n.dr,0), coalesce(c.got,0) + op.amt, coalesce(c.ok,0) + op.amt,
         round(coalesce(t.amount, b.net + coalesce(n.cr,0)) - coalesce(n.cr,0) + coalesce(n.dr,0) - coalesce(c.got,0) - op.amt, 2),
         greatest(0, round(b.approved_return - coalesce(n.cr,0), 2)),
         coalesce(c.delivery,''),
         coalesce(n.list,'[]'::jsonb)
  FROM o
  CROSS JOIN LATERAL public.lwb_order_bill_numbers(o.id) b
  CROSS JOIN LATERAL (SELECT public.lwb_order_office_paid(o.id) AS amt) op
  LEFT JOIN public.lwb_tally_invoices t ON t.order_id = o.id
  LEFT JOIN LATERAL (
    SELECT sum(x.amount) FILTER (WHERE x.kind = 'CREDIT' AND x.cancelled_at IS NULL) AS cr,
           sum(x.amount) FILTER (WHERE x.kind = 'DEBIT' AND x.cancelled_at IS NULL) AS dr,
           jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'note_no', x.note_no, 'note_date', x.note_date,
                     'amount', x.amount, 'reason', x.reason, 'cancelled', x.cancelled_at IS NOT NULL)
                     ORDER BY x.created_at) AS list
    FROM public.lwb_tally_notes x WHERE x.order_id = o.id) n ON true
  LEFT JOIN LATERAL (
    SELECT sum(d.cash_reported) FILTER (WHERE coalesce(d.payment_status,'') <> 'REJECTED') AS got,
           sum(d.cash_reported) FILTER (WHERE d.payment_status = 'VERIFIED') AS ok,
           max(d.delivery_status::text) AS delivery
    FROM public.lwb_delivery_reports d WHERE d.order_id = o.id) c ON true
  ORDER BY o.dispatch_date DESC, o.party, o.order_no;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_tally_staff()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) IN ('accounts','admin'));
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_cash_at(p_date date)
 RETURNS TABLE(amount numeric, is_set boolean, base_date date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE c public.lwb_acc_day_close%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.lwb_acc_day_close x
  WHERE x.cancelled_at IS NULL AND x.close_date < p_date ORDER BY x.close_date DESC LIMIT 1;
  IF c.id IS NULL THEN
    RETURN QUERY SELECT 0::numeric, false, NULL::date;
    RETURN;
  END IF;
  RETURN QUERY
  SELECT round(coalesce(c.returned_amount, c.counted) + coalesce((
           SELECT sum(l.cash_effect) FROM public.lwb_acc_lines() l
           WHERE l.book_date > c.close_date AND l.book_date < p_date), 0), 2),
         true, c.close_date;
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_dashboard(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_from date := coalesce(p_from, public.lwb_acc_today());
  v_to date := coalesce(p_to, public.lwb_acc_today());
  v_open record; v_close record; v_last date;
BEGIN
  IF NOT public.lwb_acc_user() THEN RAISE EXCEPTION 'Accounts Dashboard is for active Accounts or Admin only'; END IF;
  IF v_to < v_from THEN v_to := v_from; END IF;
  IF v_to - v_from > 400 THEN RAISE EXCEPTION 'Choose 400 days or less'; END IF;
  SELECT * INTO v_open FROM public.lwb_acc_cash_at(v_from);
  SELECT * INTO v_close FROM public.lwb_acc_cash_at(v_to + 1);
  SELECT max(c.close_date) INTO v_last FROM public.lwb_acc_day_close c WHERE c.cancelled_at IS NULL;

  RETURN jsonb_build_object(
    'today', public.lwb_acc_today(),
    'from', v_from, 'to', v_to,
    'is_admin', public.lwb_acc_admin(), 'can_check', public.lwb_acc_tally_user(), 'is_cashier', public.lwb_acc_cashier(),
    'opening', v_open.amount, 'opening_set', v_open.is_set,
    'closing', v_close.amount, 'closing_set', v_close.is_set,
    'last_close', v_last,
    'lines', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'src', l.src, 'id', l.id, 'date', l.book_date, 'at', l.at, 'kind', l.kind, 'mode', l.mode, 'amount', l.amount,
        'category', l.category, 'party', l.party, 'ref', l.ref, 'remark', l.remark, 'order_no', l.order_no,
        'bank_id', coalesce(v.bank_id, l.bank_id), 'cash', l.cash_effect, 'needs_verify', l.needs_verify,
        'status', CASE WHEN NOT l.needs_verify THEN 'NA' ELSE coalesce(v.status,'PENDING') END,
        'v_note', v.note, 'v_by', vp.full_name, 'v_at', v.verified_at,
        'by', cp.full_name, 'mine', l.created_by = auth.uid()) ORDER BY l.at DESC)
      FROM public.lwb_acc_lines() l
      LEFT JOIN public.lwb_acc_verify v ON v.src = l.src AND v.src_id = l.id
      LEFT JOIN public.user_profiles vp ON vp.id = v.verified_by
      LEFT JOIN public.user_profiles cp ON cp.id = l.created_by
      WHERE l.book_date BETWEEN v_from AND v_to), '[]'::jsonb),
    -- waiting for the bank check, any date
    'pending', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'src', l.src, 'id', l.id, 'date', l.book_date, 'at', l.at, 'kind', l.kind, 'mode', l.mode, 'amount', l.amount,
        'category', l.category, 'party', l.party, 'ref', l.ref, 'remark', l.remark, 'order_no', l.order_no,
        'bank_id', l.bank_id, 'by', cp.full_name) ORDER BY l.at)
      FROM public.lwb_acc_lines() l
      LEFT JOIN public.user_profiles cp ON cp.id = l.created_by
      WHERE l.needs_verify AND NOT EXISTS (SELECT 1 FROM public.lwb_acc_verify v WHERE v.src = l.src AND v.src_id = l.id)), '[]'::jsonb),
    'closes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'date', c.close_date, 'is_start', c.is_start, 'opening', c.opening, 'cash_in', c.cash_in,
        'cash_out', c.cash_out, 'deposit', c.deposit, 'withdraw', c.withdraw, 'expected', c.expected,
        'counted', c.counted, 'notes', c.counted_notes, 'handed_to', c.handed_to, 'handed_to_name', c.handed_to_name,
        'note', c.note, 'closed_by', bp.full_name, 'closed_at', c.closed_at, 'returned', c.returned_amount,
        'returned_at', c.returned_at, 'returned_by', rp.full_name, 'return_note', c.return_note) ORDER BY c.close_date DESC)
      FROM public.lwb_acc_day_close c
      LEFT JOIN public.user_profiles bp ON bp.id = c.closed_by
      LEFT JOIN public.user_profiles rp ON rp.id = c.returned_by
      WHERE c.cancelled_at IS NULL AND (c.close_date BETWEEN v_from - 1 AND v_to
            OR (c.handed_to IS NOT NULL AND c.returned_at IS NULL AND c.close_date = v_last))), '[]'::jsonb),
    'banks', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'account_no', b.account_no, 'active', b.active,
        'opening_balance', b.opening_balance, 'opening_date', b.opening_date,
        'balance', round(b.opening_balance + coalesce((
          SELECT sum(CASE WHEN l.kind IN ('IN','DEPOSIT') THEN l.amount ELSE -l.amount END)
          FROM public.lwb_acc_lines() l
          LEFT JOIN public.lwb_acc_verify v ON v.src = l.src AND v.src_id = l.id
          WHERE coalesce(v.bank_id, l.bank_id) = b.id
            AND (b.opening_date IS NULL OR l.book_date >= b.opening_date)
            AND CASE WHEN l.needs_verify THEN v.status = 'VERIFIED'
                     ELSE (l.kind = 'WITHDRAW' OR (l.kind = 'OUT' AND l.mode <> 'CASH')) END), 0), 2))
        ORDER BY b.active DESC, b.name)
      FROM public.lwb_acc_banks b), '[]'::jsonb),
    'categories', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'active', c.active)
             ORDER BY c.kind, c.sort, c.name)
      FROM public.lwb_acc_categories c), '[]'::jsonb),
    'holders', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name),''), 'User'),
             'role', lower(btrim(p.role))) ORDER BY lower(btrim(p.role)), p.full_name)
      FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) IN ('admin','manager')), '[]'::jsonb)
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_acc_lines_all()
 RETURNS TABLE(src text, id uuid, book_date date, at timestamp with time zone, kind text, mode text, amount numeric, category text, party text, ref text, remark text, order_no text, bank_id bigint, cash_effect numeric, needs_verify boolean, created_by uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  RETURN QUERY
  SELECT 'ENTRY'::text, e.id, e.entry_date, e.created_at, e.kind, e.mode, e.amount,
         coalesce(c.name, CASE WHEN EXISTS (SELECT 1 FROM public.lwb_acc_swaps sw WHERE sw.entry_id = e.id) THEN 'Friend swap' END, CASE e.kind WHEN 'DEPOSIT' THEN 'Bank deposit' WHEN 'WITHDRAW' THEN 'Cash from bank' END),
         e.party, e.ref_no, e.remark, NULL::text, e.bank_id,
         CASE WHEN e.kind = 'IN' AND e.mode = 'CASH' THEN e.amount
              WHEN e.kind = 'OUT' AND e.mode = 'CASH' THEN -e.amount
              WHEN e.kind = 'DEPOSIT' THEN -e.amount
              WHEN e.kind = 'WITHDRAW' THEN e.amount ELSE 0 END,
         (e.kind = 'IN' AND e.mode <> 'CASH') OR e.kind = 'DEPOSIT',
         e.created_by
  FROM public.lwb_acc_entries e
  LEFT JOIN public.lwb_acc_categories c ON c.id = e.category_id
  WHERE e.cancelled_at IS NULL;

  RETURN QUERY
  SELECT 'PAYMENT'::text, p.id, public.lwb_acc_pay_day(p.pay_date, p.created_at), p.created_at, 'IN'::text, p.mode, p.amount,
         CASE WHEN p.order_id IS NULL THEN 'Party payment' ELSE 'Payment collection' END::text,
         coalesce(btrim(o.customer_name::text), public.lwb_party_parent(p.party)), p.ref_no,
         concat_ws(' · ', 'Tally bill ' || nullif(t.invoice_no,''), 'paid on ' || to_char(p.pay_date,'DD/MM/YYYY'), p.remark),
         o.order_no::text, NULL::bigint,
         CASE WHEN p.mode = 'CASH' THEN p.amount ELSE 0 END, p.mode <> 'CASH', p.created_by
  FROM public.lwb_tally_payments p
  LEFT JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = p.order_id
  LEFT JOIN public.lwb_tally_invoices t ON t.order_id = p.order_id
  WHERE p.cancelled_at IS NULL;

  -- Driver money once Office received / verified it. Older rows have only cash_reported + payment_mode.
  RETURN QUERY
  WITH d AS (
    SELECT r.id, r.payment_reviewed_at AS at, r.payment_reviewed_by, btrim(o.customer_name::text) AS party,
           o.order_no::text AS order_no, coalesce(dp.full_name, 'Driver') AS driver,
           coalesce(r.cash_amount, CASE WHEN r.online_amount IS NULL AND coalesce(r.payment_mode,'CASH') = 'CASH'
                                        THEN r.cash_reported ELSE 0 END) AS cash,
           coalesce(r.online_amount, CASE WHEN r.cash_amount IS NULL AND coalesce(r.payment_mode,'CASH') <> 'CASH'
                                          THEN r.cash_reported ELSE 0 END) AS online,
           coalesce(nullif(r.online_mode,''), nullif(regexp_replace(coalesce(r.payment_mode,''), '^CASH\+?', ''), ''), 'UPI') AS omode,
           coalesce(nullif(btrim(r.bank_ref),''), nullif(btrim(r.online_reference),''), nullif(btrim(r.payment_reference),'')) AS ref
    FROM public.lwb_delivery_reports r
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = r.order_id
    LEFT JOIN public.user_profiles dp ON dp.id = r.driver_user_id
    WHERE r.payment_status = 'VERIFIED' AND r.payment_reviewed_at IS NOT NULL AND coalesce(r.cash_reported,0) > 0
  )
  SELECT 'DRIVER_CASH'::text, d.id, public.lwb_acc_book_day(d.at), d.at, 'IN'::text, 'CASH'::text, d.cash,
         'Driver collection'::text, d.party, NULL::text, 'Driver ' || d.driver, d.order_no, NULL::bigint,
         d.cash, false, d.payment_reviewed_by
  FROM d WHERE d.cash > 0
  UNION ALL
  SELECT 'DRIVER_ONLINE'::text, d.id, public.lwb_acc_book_day(d.at), d.at, 'IN'::text,
         CASE WHEN d.omode IN ('UPI','BANK','CHEQUE') THEN d.omode ELSE 'UPI' END, d.online,
         'Driver collection'::text, d.party, d.ref, 'Driver ' || d.driver, d.order_no, NULL::bigint,
         0::numeric, true, d.payment_reviewed_by
  FROM d WHERE d.online > 0;

  RETURN QUERY
  SELECT 'OLD'::text, c.id, public.lwb_acc_book_day(coalesce(c.reviewed_at, c.submitted_at)), coalesce(c.reviewed_at, c.submitted_at),
         'IN'::text, CASE WHEN c.payment_mode IN ('CASH','UPI','BANK','CHEQUE') THEN c.payment_mode ELSE 'BANK' END, c.amount,
         'Payment collection'::text, btrim(o.customer_name::text), c.reference_no, c.remarks, o.order_no::text, NULL::bigint,
         CASE WHEN c.payment_mode = 'CASH' THEN c.amount ELSE 0 END, c.payment_mode <> 'CASH', c.submitted_by
  FROM public.lwb_payment_collections c
  LEFT JOIN public.tax_invoices i ON i.id = c.invoice_id
  LEFT JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = i.order_id
  WHERE c.status = 'POSTED';
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_bank_payer(p text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE n text := upper(btrim(regexp_replace(coalesce(p,''), '\s+', ' ', 'g'))); a text[]; k text; nm text; t text; i integer;
BEGIN
  IF n ~ '^UPI/' THEN
    a := string_to_array(n, '/');
    IF coalesce(array_length(a,1),0) >= 5 AND a[4] LIKE '%@%' THEN
      k := 'UPI:' || btrim(a[4]) || '|' || regexp_replace(a[5], '[^A-Z]', '', 'g');
    END IF;
  ELSIF n ~ '^(NEFT|RTGS)[-/ ]' THEN
    a := regexp_split_to_array(n, '[-/]');
    nm := btrim(a[3]);
    IF coalesce(array_length(a,1),0) >= 4 THEN
      FOR i IN 4 .. array_length(a,1) LOOP
        t := btrim(a[i]);
        IF t ~ '^\d{9,18}$' THEN k := 'AC:' || t; EXIT; END IF;
      END LOOP;
    END IF;
    IF k IS NULL AND length(regexp_replace(coalesce(nm,''), '[^A-Z]', '', 'g')) >= 4 THEN
      k := 'NM:' || regexp_replace(nm, '[^A-Z0-9]', '', 'g');
    END IF;
  ELSIF n ~ '^MMT/IMPS/' THEN
    a := string_to_array(n, '/');
    nm := btrim(a[5]);
    IF length(regexp_replace(coalesce(nm,''), '[^A-Z]', '', 'g')) >= 3 THEN
      k := 'IMPS:' || regexp_replace(nm, '[^A-Z0-9]', '', 'g') || '|' || regexp_replace(coalesce(a[6],''), '[^A-Z]', '', 'g');
    END IF;
  ELSE
    t := substring(n from '([A-Z0-9._-]{3,}@[A-Z]{2,})');
    IF t IS NOT NULL THEN k := 'VPA:' || t; END IF;
  END IF;
  IF nm IS NOT NULL AND length(regexp_replace(nm, '[^A-Z]', '', 'g')) < 3 THEN nm := NULL; END IF;
  RETURN jsonb_build_object('key', k, 'name', nullif(nm,''));
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_bank_reco_data(p_bank_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE b record; v_props jsonb := '[]'::jsonb; v_seen text[] := '{}'; x jsonb; v_banks jsonb; v_all_from date; v_all_to date; v_miss jsonb;
BEGIN
  FOR b IN SELECT k.id FROM public.lwb_acc_banks k WHERE k.active AND (p_bank_id IS NULL OR k.id = p_bank_id)
             AND EXISTS (SELECT 1 FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id AND s.status = 'OPEN' AND s.credit > 0)
           ORDER BY k.id LOOP
    FOR x IN SELECT * FROM jsonb_array_elements(public.lwb_bank_reco_scan(b.id)) LOOP
      CONTINUE WHEN (x->>'src') || ':' || (x->>'id') = ANY(v_seen);
      v_seen := v_seen || ((x->>'src') || ':' || (x->>'id'));
      v_props := v_props || jsonb_build_array(x);
    END LOOP;
  END LOOP;

  WITH r AS (SELECT k.id, k.name, k.account_no,
                    (SELECT min(s.txn_date) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id) AS f,
                    (SELECT max(s.txn_date) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id) AS t,
                    (SELECT count(*) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id AND s.status = 'OPEN') AS o,
                    (SELECT max(i.created_at) FROM public.lwb_bank_stmt_imports i WHERE i.bank_id = k.id) AS up
             FROM public.lwb_acc_banks k WHERE k.active)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'account_no', r.account_no, 'from', r.f, 'to', r.t,
                                               'open', r.o, 'uploaded_at', r.up) ORDER BY r.name), '[]'::jsonb),
         CASE WHEN bool_and(r.f IS NOT NULL) THEN max(r.f) END, CASE WHEN bool_and(r.t IS NOT NULL) THEN min(r.t) END
    INTO v_banks, v_all_from, v_all_to FROM r;

  WITH r AS (SELECT k.id, (SELECT min(s.txn_date) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id) AS f,
                          (SELECT max(s.txn_date) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id) AS t
             FROM public.lwb_acc_banks k WHERE k.active),
  w AS (SELECT l.* FROM public.lwb_acc_lines() l
        LEFT JOIN public.lwb_acc_verify v ON v.src = l.src AND v.src_id = l.id
        WHERE l.needs_verify AND v.src_id IS NULL
          AND (p_bank_id IS NULL OR coalesce(l.bank_id, p_bank_id) = p_bank_id)
          AND NOT ((l.src || ':' || l.id) = ANY(v_seen))
          AND NOT EXISTS (SELECT 1 FROM public.lwb_bank_stmt_lines s WHERE s.link_src = l.src AND s.link_id = l.id AND s.status IN ('MATCHED','ASSIGNED')))
  SELECT jsonb_build_object('count', count(*), 'amount', coalesce(sum(w.amount),0),
           'items', coalesce(jsonb_agg(jsonb_build_object('src', w.src, 'id', w.id, 'date', w.book_date, 'amount', w.amount, 'party', w.party,
                     'mode', w.mode, 'kind', w.kind, 'bank_id', w.bank_id, 'ref', w.ref, 'by', p.full_name) ORDER BY w.book_date, w.amount DESC), '[]'::jsonb))
    INTO v_miss
  FROM w LEFT JOIN r ON r.id = w.bank_id
  LEFT JOIN public.user_profiles p ON p.id = w.created_by
  WHERE CASE WHEN w.bank_id IS NOT NULL THEN r.f <= w.book_date AND r.t >= w.book_date + CASE WHEN w.mode = 'CHEQUE' THEN 10 ELSE 3 END
             ELSE v_all_from <= w.book_date AND v_all_to >= w.book_date + CASE WHEN w.mode = 'CHEQUE' THEN 10 ELSE 3 END END;

  RETURN jsonb_build_object('today', public.lwb_acc_today(), 'banks', v_banks, 'proposals', v_props,
    'proposal_amount', coalesce((SELECT sum((e->>'amount')::numeric) FROM jsonb_array_elements(v_props) e), 0),
    'missing', v_miss);
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_bank_reco_preview(p_bank_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.lwb_acc_tally_user() THEN RAISE EXCEPTION 'Accounts or Admin only'; END IF;
  RETURN public.lwb_bank_reco_data(p_bank_id) || jsonb_build_object('is_admin', public.lwb_acc_admin());
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_bank_reco_scan(p_bank bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_since date; r record; g record; v_p_ids uuid[]; v_p_dt date; v_p_amt numeric; v_also jsonb; v_short numeric; v_us uuid[] := '{}'; v_uc text[] := '{}'; v_out jsonb := '[]'::jsonb;
BEGIN
  SELECT min(s.txn_date) - 45 INTO v_since FROM public.lwb_bank_stmt_lines s
  WHERE s.bank_id = p_bank AND s.status = 'OPEN' AND s.credit > 0;
  IF v_since IS NULL THEN RETURN v_out; END IF;

  -- A. cash deposits: all open cash lines of one day (or of one machine that day) = the deposit.
  --    Else (Mohit, 19 Dec 2026: the machine takes ₹1,95,000 of ₹2,00,000, ₹5,000 stays with the person):
  --    deposit + one open "machine took less" remainder of this bank = the lines (remainder went in now), or
  --    the lines are a little less than the deposit (short: up to 20 %, at most ₹1,00,000).
  FOR r IN SELECT c.* FROM public.lwb_bank_candidates(p_bank, v_since) c
           WHERE c.dir = 'C' AND c.kind = 'DEPOSIT' AND c.need ORDER BY (c.ref = 'CDM-SHORT'), c.book_date, c.amount DESC LOOP
    CONTINUE WHEN (r.src || ':' || r.id) = ANY(v_uc);
    v_p_ids := NULL; v_also := NULL; v_short := 0;
    FOR g IN SELECT x.ids, x.dt, x.amt FROM (
      SELECT s.txn_date AS dt, array_agg(s.id ORDER BY s.seq) AS ids, sum(s.credit) AS amt, 0 AS o
      FROM public.lwb_bank_stmt_lines s
      WHERE s.bank_id = p_bank AND s.status = 'OPEN' AND s.credit > 0 AND upper(coalesce(s.narration,'')) ~ '(CASH|CDM|CSH)'
        AND s.txn_date BETWEEN r.book_date AND r.book_date + 2 AND NOT (s.id = ANY(v_us))
      GROUP BY s.txn_date
      UNION ALL
      SELECT s.txn_date, array_agg(s.id ORDER BY s.seq), sum(s.credit), 1
      FROM public.lwb_bank_stmt_lines s
      WHERE s.bank_id = p_bank AND s.status = 'OPEN' AND s.credit > 0 AND upper(coalesce(s.narration,'')) ~ '^CAM/[^/]+/'
        AND s.txn_date BETWEEN r.book_date AND r.book_date + 2 AND NOT (s.id = ANY(v_us))
      GROUP BY s.txn_date, substring(upper(s.narration) from '^CAM/([^/]+)/')) x
      ORDER BY x.dt - r.book_date, x.o, cardinality(x.ids) LOOP
      IF g.amt = r.amount THEN v_p_ids := g.ids; v_p_dt := g.dt; v_p_amt := g.amt; v_also := NULL; v_short := 0; EXIT; END IF;
      IF v_also IS NULL AND g.amt > r.amount THEN
        SELECT jsonb_build_object('src', c2.src, 'id', c2.id, 'amount', c2.amount, 'date', c2.book_date) INTO v_also
        FROM public.lwb_bank_candidates(p_bank, r.book_date - 30) c2
        WHERE c2.kind = 'DEPOSIT' AND c2.need AND c2.ref = 'CDM-SHORT' AND c2.id <> r.id AND c2.book_date <= r.book_date
          AND c2.amount = g.amt - r.amount AND NOT ((c2.src || ':' || c2.id) = ANY(v_uc))
        ORDER BY c2.book_date LIMIT 1;
        IF v_also IS NOT NULL THEN v_p_ids := g.ids; v_p_dt := g.dt; v_p_amt := g.amt; v_short := 0; END IF;
      END IF;
      IF v_also IS NULL AND g.amt < r.amount AND r.amount - g.amt <= least(100000, r.amount * 0.2)
         AND (v_p_ids IS NULL OR g.amt > v_p_amt) THEN
        v_p_ids := g.ids; v_p_dt := g.dt; v_p_amt := g.amt; v_short := r.amount - g.amt;
      END IF;
    END LOOP;
    CONTINUE WHEN v_p_ids IS NULL;
    v_us := v_us || v_p_ids; v_uc := v_uc || (r.src || ':' || r.id);
    IF v_also IS NOT NULL THEN v_uc := v_uc || ((v_also->>'src') || ':' || (v_also->>'id')); END IF;
    v_out := v_out || jsonb_build_array(jsonb_build_object('kind', 'CASH', 'bank_id', p_bank, 'src', r.src, 'id', r.id,
      'amount', r.amount, 'bank_amount', v_p_amt, 'short', v_short, 'also', v_also, 'remainder', r.ref = 'CDM-SHORT',
      'date', r.book_date, 'party', r.party, 'mode', r.mode, 'category', r.category,
      'dd', v_p_dt - r.book_date, 'many', v_short > 0, 'mode_ok', true, 'same_day', true,
      'lines', (SELECT jsonb_agg(jsonb_build_object('id', s.id, 'date', s.txn_date, 'amount', s.credit, 'narration', left(s.narration, 90)) ORDER BY s.seq)
                FROM public.lwb_bank_stmt_lines s WHERE s.id = ANY(v_p_ids))));
  END LOOP;

  -- B. same amount, one line for one entry, nearest date first
  FOR r IN
    -- pd = the day the money was paid (party payment: "paid on" date the staff entered; else the entry date)
    WITH c AS (SELECT k.*, coalesce((SELECT t.pay_date FROM public.lwb_tally_payments t WHERE k.src = 'PAYMENT' AND t.id = k.id), k.book_date) AS pd
               FROM public.lwb_bank_candidates(p_bank, v_since) k WHERE k.dir = 'C' AND k.need),
    s AS (SELECT x.id, x.txn_date, x.credit AS amt, x.narration, x.seq,
                 public.lwb_bank_payer_sure(public.lwb_bank_payer(x.narration)->>'key') AS who
          FROM public.lwb_bank_stmt_lines x
          WHERE x.bank_id = p_bank AND x.status = 'OPEN' AND x.credit > 0 AND NOT (x.id = ANY(v_us))),
    p AS (SELECT s.id AS sid, s.txn_date, s.narration, s.seq, c.src, c.id AS cid, c.book_date, c.amount, c.party, c.mode, c.category,
                 abs(c.pd - s.txn_date) AS dd, (s.who IS NOT NULL) AS same, c.pd,
                 -- Mohit (19 Dec 2026): same day as paid (NEFT / IMPS may land the next day, a cheque up to 10 days)
                 s.txn_date BETWEEN c.pd AND c.pd + CASE WHEN c.mode = 'CHEQUE' THEN 10 WHEN c.mode = 'UPI' THEN 0 ELSE 1 END AS sameday,
                 public.lwb_bank_mode_fits(c.mode, s.narration) AS fits
          FROM s JOIN c ON c.amount = s.amt
           AND least(c.book_date, c.pd) BETWEEN s.txn_date - CASE WHEN c.mode = 'CHEQUE' THEN 30 ELSE 5 END AND s.txn_date + 4
          WHERE NOT ((c.src || ':' || c.id) = ANY(v_uc))
            AND (s.who IS NULL OR upper(btrim(coalesce(c.party,''))) = s.who))
    SELECT p.*, count(*) OVER (PARTITION BY p.sid) AS nc, count(*) OVER (PARTITION BY p.src, p.cid) AS ns
    FROM p ORDER BY p.same DESC, p.sameday DESC, p.fits DESC, p.dd, p.txn_date, p.book_date, p.seq
  LOOP
    CONTINUE WHEN r.sid = ANY(v_us) OR (r.src || ':' || r.cid) = ANY(v_uc);
    v_us := v_us || r.sid; v_uc := v_uc || (r.src || ':' || r.cid);
    v_out := v_out || jsonb_build_array(jsonb_build_object('kind', 'SAME', 'bank_id', p_bank, 'src', r.src, 'id', r.cid,
      'amount', r.amount, 'date', r.book_date, 'party', r.party, 'mode', r.mode, 'category', r.category,
      'dd', r.dd, 'many', r.nc > 1 OR r.ns > 1, 'sure_party', r.same, 'mode_ok', r.fits, 'same_day', r.sameday, 'paid', r.pd,
      'lines', jsonb_build_array(jsonb_build_object('id', r.sid, 'date', r.txn_date, 'amount', r.amount, 'narration', left(r.narration, 90)))));
  END LOOP;
  RETURN v_out;
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_party_billing(p_days integer DEFAULT 400)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_days int := least(greatest(coalesce(p_days,400),30),400);
  v_rows jsonb;
  v_parties jsonb := '[]'::jsonb;
BEGIN
  IF NOT (public.lwb_tally_staff() OR public.lwb_acc_cashier()) THEN
    RAISE EXCEPTION 'Active Admin / Accounts role required.';
  END IF;
  IF to_regclass('public.lwb_customer_master') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(jsonb_agg(DISTINCT btrim(m.customer_name::text)), ''[]''::jsonb)
             FROM public.lwb_customer_master m WHERE nullif(btrim(m.customer_name::text),'''') IS NOT NULL'
      INTO v_parties;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'order_id', r.order_id, 'order_no', r.order_no, 'party', r.party,
           'parent', public.lwb_party_parent(r.party), 'status', r.status,
           'company_id', public.lwb_order_company(r.order_id),
           'order_date', r.order_date, 'dispatch_date', r.dispatch_date,
           'invoice_no', r.invoice_no, 'invoice_date', r.invoice_date,
           'bill_amount', r.bill_amount, 'erp_amount', r.erp_amount,
           'approved_return', r.approved_return, 'pending_return', r.pending_return,
           'credit_notes', r.credit_notes, 'debit_notes', r.debit_notes,
           'driver', r.collected - public.lwb_order_office_paid(r.order_id),
           'office', public.lwb_order_office_paid(r.order_id),
           'due', r.due, 'credit_pending', r.credit_pending, 'delivery', r.delivery,
           'bills', coalesce(t.bills, '[]'::jsonb), 'entered_at', t.entered_at)
         ORDER BY r.dispatch_date, r.order_no), '[]'::jsonb)
    INTO v_rows
  FROM public.lwb_tally_bill_rows(v_days) r
  LEFT JOIN public.lwb_tally_invoices t ON t.order_id = r.order_id;

  RETURN jsonb_build_object(
    'today', (now() AT TIME ZONE 'Asia/Kolkata')::date,
    'orders', v_rows,
    'companies', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color) ORDER BY c.sort_no, c.name), '[]'::jsonb)
                  FROM public.lwb_companies c WHERE c.active),
    'receipts', (
      SELECT coalesce(jsonb_agg(x ORDER BY x->>'pay_date' DESC, x->>'at' DESC), '[]'::jsonb) FROM (
        SELECT jsonb_build_object(
          'receipt_id', p.receipt_id, 'party', public.lwb_party_parent(min(p.party)), 'pay_date', min(p.pay_date), 'at', min(p.created_at),
          'company_id', (array_agg(p.company_id))[1],
          'remark', min(p.remark), 'cancelled', bool_or(p.cancelled_at IS NOT NULL),
          'total', sum(p.amount),
          'modes', jsonb_agg(jsonb_build_object('mode', p.mode, 'amount', p.amount, 'ref', p.ref_no, 'notes', p.cash_notes) ORDER BY p.mode),
          'by', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = min(p.created_by::text)::uuid),
          'allocs', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'order_id', a.order_id, 'order_no', o.order_no,
                       'invoice_no', ti.invoice_no, 'amount', a.amount, 'at', a.created_at) ORDER BY a.created_at), '[]'::jsonb)
                     FROM public.lwb_party_allocs a JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = a.order_id
                     LEFT JOIN public.lwb_tally_invoices ti ON ti.order_id = a.order_id
                     WHERE a.receipt_id = p.receipt_id AND a.cancelled_at IS NULL)) AS x
        FROM public.lwb_tally_payments p
        WHERE p.order_id IS NULL
          AND (p.cancelled_at IS NULL OR p.pay_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - 30)
        GROUP BY p.receipt_id) q),
    'advance', (
      SELECT coalesce(jsonb_object_agg(z.parent, z.free), '{}'::jsonb) FROM (
        SELECT r.parent, round(sum(r.free),2) AS free FROM (
          SELECT public.lwb_party_parent(min(p.party)) AS parent,
                 sum(p.amount) - coalesce((SELECT sum(a.amount) FROM public.lwb_party_allocs a
                                           WHERE a.receipt_id = p.receipt_id AND a.cancelled_at IS NULL),0) AS free
          FROM public.lwb_tally_payments p
          WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
          GROUP BY p.receipt_id) r
        GROUP BY r.parent) z
      WHERE abs(z.free) >= 0.01),
    'advance_b', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('parent', z.parent, 'company_id', z.c, 'amount', z.free)), '[]'::jsonb) FROM (
        SELECT r.parent, r.c, round(sum(r.free),2) AS free FROM (
          SELECT public.lwb_party_parent(min(p.party)) AS parent, (array_agg(p.company_id))[1] AS c,
                 sum(p.amount) - coalesce((SELECT sum(a.amount) FROM public.lwb_party_allocs a
                                           WHERE a.receipt_id = p.receipt_id AND a.cancelled_at IS NULL),0) AS free
          FROM public.lwb_tally_payments p
          WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
          GROUP BY p.receipt_id) r
        GROUP BY r.parent, r.c) z
      WHERE abs(z.free) >= 0.01),
    'groups', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('member', m.tally_name, 'parent', btrim(m.customer_name)) ORDER BY m.customer_name, m.tally_name), '[]'::jsonb)
      FROM public.lwb_tally_party_map m
      WHERE nullif(btrim(m.customer_name),'') IS NOT NULL AND public.lwb_party_key(m.customer_name) <> m.tally_key),
    'openings', (
      SELECT coalesce(jsonb_object_agg(z.parent, z.amt), '{}'::jsonb) FROM (
        SELECT public.lwb_party_parent(b.customer_name) AS parent, sum(b.amount) AS amt
        FROM public.lwb_party_opening_balances b GROUP BY 1) z),
    'openings_b', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('parent', z.parent, 'company_id', z.c, 'amount', z.amt, 'as_of', z.d)), '[]'::jsonb) FROM (
        SELECT public.lwb_party_parent(b.customer_name) AS parent, b.company_id AS c, sum(b.amount) AS amt, min(b.as_of_date) AS d
        FROM public.lwb_party_opening_balances b GROUP BY 1, 2) z),
    'parties', v_parties
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_party_parent(p_name text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v text := btrim(coalesce(p_name,''));
  p text;
  i int := 0;
BEGIN
  LOOP
    p := NULL;
    SELECT btrim(m.customer_name) INTO p FROM public.lwb_tally_party_map m
    WHERE m.tally_key = public.lwb_party_key(v) AND nullif(btrim(m.customer_name),'') IS NOT NULL;
    EXIT WHEN p IS NULL OR public.lwb_party_key(p) = public.lwb_party_key(v) OR i >= 3;
    v := p; i := i + 1;
  END LOOP;
  RETURN v;
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_bank_line_kind(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN upper(coalesce(p,'')) ~ '^\s*UPI' OR p ~ '@' THEN 'UPI'
              WHEN upper(coalesce(p,'')) ~ '^\s*(NEFT|RTGS|IMPS|MMT|BIL/|INFT|TRF|TRANSFER|FT[-/ ])' THEN 'BANK'
              WHEN upper(coalesce(p,'')) ~ '(CLG|CHQ|CHEQUE|CTS|INWARD)' THEN 'CHEQUE' END
$function$;

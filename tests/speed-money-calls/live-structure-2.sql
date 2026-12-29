-- Structure only of the live tables and functions behind the money calls (25 Dec 2026). No business data.
SET check_function_bodies=off;
SET client_min_messages=warning;
CREATE SEQUENCE IF NOT EXISTS public.lwb_acc_banks_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.lwb_acc_categories_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.lwb_acc_day_close_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.lwb_acc_resets_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.lwb_acc_shift_handovers_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.lwb_bank_stmt_imports_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.lwb_company_targets_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.lwb_internal_bill_no_seq;
CREATE TABLE public.dispatch_assignments ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "order_id" uuid, "loading_person" text, "driver_name" text, "driver_mobile" text, "vehicle_no" text, "transporter_name" text, "assigned_by" uuid, "assigned_at" timestamp with time zone DEFAULT now(), "loading_started_at" timestamp with time zone, "loading_completed_at" timestamp with time zone, "remarks" text, "loading_manager_id" uuid, "created_at" timestamp with time zone DEFAULT now(), "updated_at" timestamp with time zone, "trip_id" bigint, "loaded_from" text, "drop_no" integer);
CREATE TABLE public.lwb_acc_banks ("id" bigint DEFAULT nextval('lwb_acc_banks_id_seq'::regclass) NOT NULL, "name" text, "account_no" text, "opening_balance" numeric(14,2) DEFAULT 0, "opening_date" date, "active" boolean DEFAULT true, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now());
CREATE TABLE public.lwb_acc_categories ("id" bigint DEFAULT nextval('lwb_acc_categories_id_seq'::regclass) NOT NULL, "kind" text, "name" text, "active" boolean DEFAULT true, "sort" integer DEFAULT 100, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "staff_link" boolean DEFAULT false);
CREATE TABLE public.lwb_acc_day_close ("id" bigint DEFAULT nextval('lwb_acc_day_close_id_seq'::regclass) NOT NULL, "close_date" date, "is_start" boolean DEFAULT false, "opening" numeric(14,2) DEFAULT 0, "cash_in" numeric(14,2) DEFAULT 0, "cash_out" numeric(14,2) DEFAULT 0, "deposit" numeric(14,2) DEFAULT 0, "withdraw" numeric(14,2) DEFAULT 0, "expected" numeric(14,2) DEFAULT 0, "counted" numeric(14,2), "counted_notes" jsonb, "handed_to" uuid, "handed_to_name" text, "note" text, "closed_by" uuid, "closed_at" timestamp with time zone DEFAULT now(), "returned_amount" numeric(14,2), "returned_by" uuid, "returned_at" timestamp with time zone, "return_note" text, "cancelled_by" uuid, "cancelled_at" timestamp with time zone, "cancel_reason" text);
CREATE TABLE public.lwb_acc_entries ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "entry_date" date, "kind" text, "category_id" bigint, "mode" text, "bank_id" bigint, "amount" numeric(14,2), "party" text, "ref_no" text, "remark" text, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "cancelled_by" uuid, "cancelled_at" timestamp with time zone, "cancel_reason" text, "staff_id" bigint, "photo_paths" text[] DEFAULT '{}'::text[], "gst_bill" boolean DEFAULT false, "gst_amount" numeric(14,2), "gstin" text, "entry_time" time without time zone, "cash_notes" jsonb, "vehicle_id" uuid, "over_salary" boolean DEFAULT false);
CREATE TABLE public.lwb_acc_resets ("id" bigint DEFAULT nextval('lwb_acc_resets_id_seq'::regclass) NOT NULL, "start_date" date, "opening_cash" numeric(14,2), "banks" jsonb DEFAULT '[]'::jsonb, "counts" jsonb DEFAULT '{}'::jsonb, "done_by" uuid, "done_by_name" text, "done_at" timestamp with time zone DEFAULT now());
CREATE TABLE public.lwb_acc_shift_handovers ("id" bigint DEFAULT nextval('lwb_acc_shift_handovers_id_seq'::regclass) NOT NULL, "given_by" uuid, "given_to" uuid, "given_at" timestamp with time zone DEFAULT now(), "book_cash" numeric(14,2) DEFAULT 0, "counted" numeric(14,2), "counted_notes" jsonb, "note" text, "status" text DEFAULT 'PENDING'::text, "received_amount" numeric(14,2), "received_by" uuid, "received_at" timestamp with time zone, "receive_note" text, "cancelled_by" uuid, "cancelled_at" timestamp with time zone, "batch_id" bigint, "bag_no" text, "give_sign" text, "give_signed_at" timestamp with time zone, "recv_sign" text, "recv_signed_at" timestamp with time zone, "recv_notes" jsonb, "part_notes" jsonb, "auto_tijori" boolean DEFAULT false);
CREATE TABLE public.lwb_acc_swaps ("entry_id" uuid, "person" text, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now());
CREATE TABLE public.lwb_acc_verify ("src" text, "src_id" uuid, "status" text, "bank_id" bigint, "note" text, "verified_by" uuid, "verified_at" timestamp with time zone DEFAULT now());
CREATE TABLE public.lwb_admin_po_settings ("id" boolean DEFAULT true NOT NULL, "maker_roles" text[] DEFAULT ARRAY['admin'::text], "viewer_roles" text[] DEFAULT ARRAY['admin'::text, 'manager'::text, 'accounts'::text, 'cashier'::text, 'warehouse'::text, 'transport'::text, 'driver'::text], "updated_at" timestamp with time zone DEFAULT now());
CREATE TABLE public.lwb_bank_payer_map ("pkey" text, "party" text, "company_id" uuid, "n" integer DEFAULT 1, "last_at" timestamp with time zone DEFAULT now());
CREATE TABLE public.lwb_bank_stmt_imports ("id" bigint DEFAULT nextval('lwb_bank_stmt_imports_id_seq'::regclass) NOT NULL, "bank_id" bigint, "file_name" text, "from_date" date, "to_date" date, "rows_in_file" integer DEFAULT 0, "rows_new" integer DEFAULT 0, "rows_skipped" integer DEFAULT 0, "auto_matched" integer DEFAULT 0, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now());
CREATE TABLE public.lwb_bank_stmt_lines ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "bank_id" bigint, "import_id" bigint, "seq" integer DEFAULT 0, "fp" text, "txn_date" date, "narration" text, "ref_no" text, "debit" numeric(14,2) DEFAULT 0, "credit" numeric(14,2) DEFAULT 0, "balance" numeric(16,2), "status" text DEFAULT 'OPEN'::text, "how" text, "link_src" text, "link_id" uuid, "receipt_id" uuid, "verified_here" boolean DEFAULT false, "party" text, "category_id" bigint, "note" text, "no_auto" boolean DEFAULT false, "done_by" uuid, "done_at" timestamp with time zone, "created_at" timestamp with time zone DEFAULT now(), "pair_entry" uuid);
CREATE TABLE public.lwb_companies ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "name" text, "color" text DEFAULT '#2362a4'::text, "supplier_credit_days" integer DEFAULT 0, "market_credit_days" integer DEFAULT 0, "active" boolean DEFAULT true, "sort_no" integer DEFAULT 0, "created_at" timestamp with time zone DEFAULT now(), "updated_at" timestamp with time zone DEFAULT now(), "updated_by" uuid, "pack_unit" text DEFAULT 'CASE'::text, "purchase_billing" text DEFAULT 'TAXABLE'::text, "quick_slip" boolean DEFAULT false, "direct_out" boolean DEFAULT false);
CREATE TABLE public.lwb_company_payments ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "company_id" uuid, "pay_date" date, "amount" numeric(14,2), "mode" text DEFAULT 'BANK'::text, "ref_no" text, "note" text, "created_by" uuid DEFAULT auth.uid(), "created_at" timestamp with time zone DEFAULT now(), "cancelled_at" timestamp with time zone, "cancelled_by" uuid, "acc_entry_id" uuid);
CREATE TABLE public.lwb_company_targets ("id" bigint DEFAULT nextval('lwb_company_targets_id_seq'::regclass) NOT NULL, "month" date, "company_id" uuid, "salesman_id" uuid, "target_amount" numeric(16,2) DEFAULT 0, "target_cases" numeric(14,2) DEFAULT 0, "updated_at" timestamp with time zone DEFAULT now(), "updated_by" uuid);
CREATE TABLE public.lwb_customer_master ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "customer_no" bigint GENERATED BY DEFAULT AS IDENTITY, "customer_code" text GENERATED ALWAYS AS (('CUS-'::text || lpad((customer_no)::text, 6, '0'::text))) STORED, "customer_name" text, "gstin" text, "billing_address" text, "city" text, "state" text, "pincode" text, "contact_person" text, "mobile" text, "credit_days" integer DEFAULT 0, "is_active" boolean DEFAULT true, "created_at" timestamp with time zone DEFAULT now(), "updated_at" timestamp with time zone DEFAULT now(), "pan" text, "gst_registration_status" text DEFAULT 'UNREGISTERED'::text, "kyc_free_orders" integer, "kyc_orders_used" integer DEFAULT 0, "min_order_kg" numeric(10,2), "order_every_days" integer, "merged_into" uuid, "merged_at" timestamp with time zone, "geo_lat" double precision, "geo_lng" double precision, "geo_set_at" timestamp with time zone, "credit_limit" numeric(14,2), "area" text, "brand_ids" uuid[], "is_cash_sale" boolean DEFAULT false, "party_type" text DEFAULT 'WS'::text, "bill_type" text, "rate_slab_code" text, "rate_slab_by" uuid, "rate_slab_at" timestamp with time zone, "tax_reg" text, "shop_photo" text, "landmark" text, "shop_photo2" text, "geo_status" text, "geo_by" uuid, "geo_acc" numeric, "geo_order_id" uuid, "geo_ok_by" uuid, "geo_ok_at" timestamp with time zone, "pickup_only" boolean, "pickup_at" timestamp with time zone, "pickup_by" uuid, "billed_by" text);
CREATE TABLE public.lwb_delivery_reports ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "order_id" uuid, "assignment_id" uuid, "driver_user_id" uuid, "delivery_status" text, "received_by" text, "pod_path" text, "delivery_note" text, "cash_reported" numeric(14,2) DEFAULT 0, "payment_mode" text, "payment_reference" text, "collection_review_status" text DEFAULT 'NO_COLLECTION'::text, "reported_at" timestamp with time zone DEFAULT now(), "cash_amount" numeric(14,2), "cash_notes" jsonb, "online_amount" numeric(14,2), "online_mode" text, "online_reference" text, "online_photo_paths" text[] DEFAULT '{}'::text[], "payment_saved_at" timestamp with time zone, "payment_status" text, "payment_reviewed_by" uuid, "payment_reviewed_at" timestamp with time zone, "payment_review_note" text, "bank_ref" text, "office_received" boolean DEFAULT false, "created_at" timestamp with time zone DEFAULT now(), "updated_at" timestamp with time zone);
CREATE TABLE public.lwb_driver_delivery_return_items ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "return_id" uuid, "order_item_id" uuid, "sku_name" text, "reason" text, "uom" text, "qty" integer, "pcs_per_case" integer, "qty_cases" numeric(18,8), "rate_per_case" numeric(16,2), "return_amount" numeric(16,2));
CREATE TABLE public.lwb_driver_delivery_returns ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "order_id" uuid, "driver_user_id" uuid, "note" text, "status" text DEFAULT 'PENDING_OFFICE'::text, "total_return_amount" numeric(16,2) DEFAULT 0, "created_at" timestamp with time zone DEFAULT now(), "reviewed_by" uuid, "reviewed_at" timestamp with time zone, "review_note" text, "photo_paths" text[] DEFAULT '{}'::text[], "goods_received_at" timestamp with time zone, "goods_received_by" uuid, "goods_received_note" text, "updated_at" timestamp with time zone, "count_status" text, "count_lines" jsonb, "count_by" uuid, "count_at" timestamp with time zone, "count_note" text, "verify_by" uuid, "verify_at" timestamp with time zone, "verify_note" text);
CREATE TABLE public.lwb_goods_inward ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "warehouse_id" uuid, "supplier_name" text, "invoice_no" text, "invoice_date" date, "received_date" date, "transport_name" text, "vehicle_no" text, "lr_no" text, "remarks" text, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "driver_name" text, "driver_mobile" text, "supplier_id" uuid, "updated_at" timestamp with time zone, "time_in" timestamp with time zone, "time_out" timestamp with time zone, "godown_user_id" uuid);
CREATE TABLE public.lwb_goods_inward_items ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "inward_id" uuid, "line_no" integer, "sku_id" uuid, "pcs_per_case_snapshot" integer, "cases" integer, "loose_pcs" integer, "quantity_pcs" integer, "rate_per_case" numeric(14,2), "taxable_amount" numeric(16,2), "total_amount" numeric(16,2), "billing_mode" text, "net_amount" numeric(14,2), "mrp_amount" numeric(14,2), "mrp_per_case" numeric(14,2), "deemed_value" numeric(14,2), "created_at" timestamp with time zone DEFAULT now(), "updated_at" timestamp with time zone);
CREATE TABLE public.lwb_internal_bills ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "order_id" uuid, "internal_bill_no" text DEFAULT ('LWB-EB-'::text || lpad((nextval('lwb_internal_bill_no_seq'::regclass))::text, 6, '0'::text)), "bill_date" date DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata'::text))::date, "order_no" text, "customer_name" text, "loaded_qty" numeric(16,3), "goods_amount" numeric(16,2), "items" jsonb, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "updated_at" timestamp with time zone);
CREATE TABLE public.lwb_party_allocs ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "receipt_id" uuid, "order_id" uuid, "amount" numeric(14,2), "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "cancelled_by" uuid, "cancelled_at" timestamp with time zone, "refund_id" uuid);
CREATE TABLE public.lwb_party_company_credit ("party_key" text, "company_id" uuid, "credit_days" integer, "updated_at" timestamp with time zone DEFAULT now(), "updated_by" uuid);
CREATE TABLE public.lwb_party_opening_balances ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "customer_name" text, "as_of_date" date, "amount" numeric(14,2), "remarks" text, "updated_by" uuid, "updated_at" timestamp with time zone DEFAULT now(), "company_id" uuid);
CREATE TABLE public.lwb_party_refunds ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "acc_entry_id" uuid, "party" text, "company_id" uuid, "refund_date" date, "amount" numeric(14,2), "mode" text, "ref_no" text, "remark" text, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "cancelled_by" uuid, "cancelled_at" timestamp with time zone);
CREATE TABLE public.lwb_party_return_items ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "return_id" uuid, "order_item_id" text, "sku_name" text, "cases" integer DEFAULT 0, "pcs" integer DEFAULT 0, "pcs_per_case" integer, "qty_cases" numeric(18,6), "rate" numeric(14,2), "amount" numeric(14,2));
CREATE TABLE public.lwb_party_returns ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "return_no" text, "party" text, "order_id" uuid, "company_id" uuid, "return_date" date, "amount" numeric(14,2), "note" text, "note_id" uuid, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "cancelled_by" uuid, "cancelled_at" timestamp with time zone, "tally_cn" text, "tally_cn_by" uuid, "tally_cn_at" timestamp with time zone);
CREATE TABLE public.lwb_party_salesman ("customer_id" uuid, "salesman_id" uuid, "assigned_at" timestamp with time zone DEFAULT now(), "assigned_by" uuid);
CREATE TABLE public.lwb_pay_hide ("id" smallint DEFAULT 1 NOT NULL, "is_on" boolean DEFAULT false, "word_hash" text, "owner_id" uuid, "changed_at" timestamp with time zone, "changed_by" uuid, "changed_by_name" text, "otp_hash" text, "otp_expires" timestamp with time zone, "otp_tries" integer DEFAULT 0, "otp_sent_at" timestamp with time zone, "otp_window" timestamp with time zone, "otp_sends" integer DEFAULT 0, "word_fails" integer DEFAULT 0, "word_fail_at" timestamp with time zone);
CREATE TABLE public.lwb_payment_claims ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "party" text, "company_id" uuid, "mode" text, "amount" numeric(14,2), "pay_date" date, "utr" text, "shot_path" text, "note" text, "status" text DEFAULT 'PENDING'::text, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "decided_by" uuid, "decided_at" timestamp with time zone, "decide_note" text, "bank_id" bigint, "receipt_id" uuid);
CREATE TABLE public.lwb_payment_collections ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "invoice_id" uuid, "collection_date" date DEFAULT CURRENT_DATE, "amount" numeric(14,2), "payment_mode" text, "reference_no" text, "remarks" text, "status" text DEFAULT 'PENDING'::text, "submitted_by" uuid DEFAULT auth.uid(), "submitted_at" timestamp with time zone DEFAULT now(), "reviewed_by" uuid, "reviewed_at" timestamp with time zone, "review_note" text, "internal_bill_id" uuid, "created_at" timestamp with time zone DEFAULT now(), "updated_at" timestamp with time zone);
CREATE TABLE public.lwb_payment_followups ("id" bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL, "order_id" uuid, "party" text, "note" text, "due" numeric(14,2), "sent_to" integer DEFAULT 0, "created_by" uuid, "created_by_name" text, "created_at" timestamp with time zone DEFAULT now());
CREATE TABLE public.lwb_salesmen ("user_id" uuid, "kind" text DEFAULT 'FIELD'::text, "area" text, "updated_at" timestamp with time zone DEFAULT now(), "updated_by" uuid, "head_id" uuid);
CREATE TABLE public.lwb_sku_alias ("alias_key" text, "sku_id" uuid, "source" text DEFAULT 'RENAME'::text, "created_at" timestamp with time zone DEFAULT now());
CREATE TABLE public.lwb_tally_invoices ("order_id" uuid, "invoice_no" text, "invoice_date" date, "note" text, "entered_by" uuid, "entered_at" timestamp with time zone DEFAULT now(), "updated_by" uuid, "updated_at" timestamp with time zone, "amount" numeric(14,2), "bills" jsonb DEFAULT '[]'::jsonb, "created_at" timestamp with time zone DEFAULT now(), "made_by_role" text, "verify_needed" boolean DEFAULT false, "verified_by" uuid, "verified_at" timestamp with time zone);
CREATE TABLE public.lwb_tally_notes ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "order_id" uuid, "kind" text, "note_no" text, "note_date" date, "amount" numeric(14,2), "reason" text, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "cancelled_by" uuid, "cancelled_at" timestamp with time zone, "is_kasar" boolean DEFAULT false);
CREATE TABLE public.lwb_tally_party_map ("tally_key" text, "tally_name" text, "customer_name" text, "updated_at" timestamp with time zone DEFAULT now(), "updated_by" uuid, "pan" text, "pan_set_by" uuid, "pan_set_at" timestamp with time zone, "pan_reason" text, "pan_reason_by" uuid, "pan_reason_by_name" text, "pan_reason_at" timestamp with time zone);
CREATE TABLE public.lwb_tally_payments ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "receipt_id" uuid, "order_id" uuid, "pay_date" date, "mode" text, "amount" numeric(14,2), "ref_no" text, "cash_notes" jsonb, "remark" text, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "cancelled_by" uuid, "cancelled_at" timestamp with time zone, "party" text, "company_id" uuid, "for_party" text);
CREATE TABLE public.lwb_user_companies ("user_id" uuid, "company_id" uuid, "updated_at" timestamp with time zone DEFAULT now(), "updated_by" uuid);
CREATE TABLE public.lwb_viha_margin ("id" bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL, "kind" text, "receipt_id" uuid, "order_id" uuid, "refund_id" uuid, "company_id" uuid, "amount" numeric, "made_at" timestamp with time zone DEFAULT now(), "made_by" uuid DEFAULT auth.uid());
CREATE TABLE public.lwb_viha_settings ("id" smallint DEFAULT 1 NOT NULL, "live" boolean DEFAULT false, "live_at" timestamp with time zone, "luxury_party" text, "gap" numeric DEFAULT 5, "prefix" text DEFAULT ''::text, "next_no" bigint, "next_note" bigint DEFAULT 1, "seller" jsonb DEFAULT '{}'::jsonb, "updated_by" uuid, "updated_at" timestamp with time zone);
CREATE TABLE public.order_items ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "order_id" uuid, "sku_name" text, "ordered_qty" numeric DEFAULT 0, "approved_qty" numeric, "loaded_qty" numeric, "rate" numeric DEFAULT 0, "unit_weight" numeric DEFAULT 0, "amount" numeric DEFAULT 0, "total_weight" numeric DEFAULT 0, "created_at" timestamp with time zone DEFAULT now(), "entry_uom" text DEFAULT 'CS'::text, "ordered_pallet_qty" integer, "cases_per_pallet_snapshot" integer, "updated_at" timestamp with time zone, "asked_rate" numeric(12,2), "ask_note" text, "ask_status" text, "ask_by" uuid, "ask_at" timestamp with time zone, "ask_decided_by" uuid, "ask_decided_at" timestamp with time zone, "ask_fixed_rate" numeric(12,2), "roi_used" numeric(12,2));
CREATE TABLE public.orders ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "order_no" text, "order_date" timestamp with time zone DEFAULT now(), "customer_name" text, "transportation" text, "sales_person" text, "status" text DEFAULT 'pending_approval'::text, "total_qty" numeric DEFAULT 0, "total_amount" numeric DEFAULT 0, "total_weight" numeric DEFAULT 0, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "approved_by" uuid, "approved_at" timestamp with time zone, "cancelled_by" uuid, "cancelled_at" timestamp with time zone, "cancellation_reason" text, "notes" text, "cancel_reason" text, "manager_note" text, "priority" text DEFAULT 'NORMAL'::text, "priority_set_by" uuid, "priority_set_at" timestamp with time zone, "updated_at" timestamp with time zone, "sp_pallets" integer, "sp_sheets" integer, "bill_changes" jsonb, "sp_ret_pallets" integer, "sp_ret_sheets" integer, "cash_buyer_name" text, "cash_buyer_mobile" text, "reapprove_from" text, "reapprove_by" uuid, "reapprove_at" timestamp with time zone, "reapprove_note" text, "bill_type" text, "bill_type_set_by" uuid, "bill_type_set_at" timestamp with time zone, "bill_note" text, "bill_made_as" text, "billed_by" text, "billed_gap" numeric);
CREATE TABLE public.sales_returns ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "return_no" text, "return_date" date DEFAULT CURRENT_DATE, "customer_id" uuid, "original_invoice_no" text, "reason" text, "total_amount" numeric(14,2) DEFAULT 0, "credit_note_no" text, "status" text DEFAULT 'Pending'::text, "notes" text, "created_at" timestamp with time zone DEFAULT now(), "order_id" uuid, "challan_no" text, "challan_date" date, "approval_status" text DEFAULT 'pending'::text, "approved_by" uuid, "approved_at" timestamp with time zone, "rejection_reason" text, "original_order_id" uuid, "requires_admin_approval" boolean DEFAULT false, "admin_approved_by" uuid, "admin_approved_at" timestamp with time zone, "updated_at" timestamp with time zone);
CREATE TABLE public.sku_master ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "sku_name" text, "pcs_per_case" integer, "is_active" boolean DEFAULT true, "created_at" timestamp with time zone DEFAULT now(), "hsn_code" text, "pack_size" integer, "gst_rate" numeric(5,2), "cess_rate" numeric(5,2), "unit_weight_kg" numeric(12,3), "cases_per_pallet" integer, "category" text, "company_id" uuid, "pack_unit" text, "mrp_per_case" numeric(14,2), "updated_at" timestamp with time zone, "image_url" text, "image_raw_url" text, "seq_no" integer);
CREATE TABLE public.tax_invoices ("id" uuid DEFAULT gen_random_uuid() NOT NULL, "order_id" uuid, "invoice_no" text, "invoice_date" date DEFAULT CURRENT_DATE, "taxable_amount" numeric DEFAULT 0, "cgst_amount" numeric DEFAULT 0, "sgst_amount" numeric DEFAULT 0, "igst_amount" numeric DEFAULT 0, "cess_amount" numeric DEFAULT 0, "discount_amount" numeric DEFAULT 0, "round_off" numeric DEFAULT 0, "grand_total" numeric DEFAULT 0, "eway_bill_no" text, "eway_bill_date" date, "payment_terms" text, "created_by" uuid, "created_at" timestamp with time zone DEFAULT now(), "notes" text, "updated_at" timestamp with time zone);
CREATE TABLE public.user_profiles ("id" uuid NOT NULL, "full_name" text, "role" text DEFAULT 'sales'::text, "mobile" text, "active" boolean DEFAULT true, "created_at" timestamp with time zone DEFAULT now(), "updated_at" timestamp with time zone);
SET check_function_bodies=off;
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

  RETURN (WITH al AS MATERIALIZED (SELECT * FROM public.lwb_acc_lines())  -- lwb_speed: read once
  SELECT jsonb_build_object(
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
      FROM al l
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
      FROM al l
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
          FROM al l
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
  ));
END;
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
  WITH s AS MATERIALIZED (SELECT public.lwb_acc_start_date() AS d)
  SELECT l.* FROM public.lwb_acc_lines_all() l
  WHERE l.book_date >= (SELECT s.d FROM s)
     OR (l.src = 'PAYMENT' AND (l.at AT TIME ZONE 'Asia/Kolkata')::date >= (SELECT s.d FROM s));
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
  WITH pn AS MATERIALIZED (  -- lwb_speed: main party once per name
    SELECT x.k, public.lwb_party_parent(x.k) AS main
    FROM (SELECT DISTINCT coalesce(p0.party,'') AS k FROM public.lwb_tally_payments p0 WHERE p0.cancelled_at IS NULL) x)
  SELECT 'PAYMENT'::text, p.id, public.lwb_acc_pay_day(p.pay_date, p.created_at), p.created_at, 'IN'::text, p.mode, p.amount,
         CASE WHEN p.order_id IS NULL THEN 'Party payment' ELSE 'Payment collection' END::text,
         coalesce(btrim(o.customer_name::text), pn.main), p.ref_no,
         concat_ws(' · ', 'Tally bill ' || nullif(t.invoice_no,''), 'paid on ' || to_char(p.pay_date,'DD/MM/YYYY'), p.remark),
         o.order_no::text, NULL::bigint,
         CASE WHEN p.mode = 'CASH' THEN p.amount ELSE 0 END, p.mode <> 'CASH', p.created_by
  FROM public.lwb_tally_payments p
  JOIN pn ON pn.k = coalesce(p.party,'')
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
CREATE OR REPLACE FUNCTION public.lwb_accounts_money(p_days integer DEFAULT 120)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.lwb_tally_staff() THEN
    RAISE EXCEPTION 'Active Admin / Accounts role required.';
  END IF;
  RETURN QUERY
  SELECT to_jsonb(r) || jsonb_build_object(
           'delivered_at', d.reported_at,
           'collected_at', coalesce(d.payment_saved_at, CASE WHEN d.cash_reported > 0 THEN d.reported_at END),
           'verified_at', CASE WHEN d.payment_status = 'VERIFIED' THEN d.payment_reviewed_at END,
           'payment_status', coalesce(d.payment_status, CASE WHEN d.cash_reported > 0 THEN 'PENDING' END),
           'driver', coalesce(nullif(btrim(dp.full_name), ''), nullif(btrim(a.driver_name::text), '')),
           'vehicle', a.vehicle_no)
  FROM public.lwb_tally_bill_rows(p_days) r
  LEFT JOIN LATERAL (SELECT y.* FROM public.lwb_delivery_reports y WHERE y.order_id = r.order_id
                     ORDER BY y.reported_at DESC LIMIT 1) d ON true
  LEFT JOIN LATERAL (SELECT x.driver_name, x.vehicle_no FROM public.dispatch_assignments x
                     WHERE x.order_id = r.order_id ORDER BY x.loading_completed_at DESC NULLS LAST LIMIT 1) a ON true
  LEFT JOIN public.user_profiles dp ON dp.id = d.driver_user_id;
END;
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
CREATE OR REPLACE FUNCTION public.lwb_bank_claim_windows()
RETURNS TABLE(id uuid, amount numeric, d1 date, d2 date, mode text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF to_regclass('public.lwb_payment_claims') IS NULL THEN RETURN; END IF;
  RETURN QUERY EXECUTE $q$
    SELECT c.id, c.amount, c.pay_date, c.pay_date + CASE WHEN c.mode = 'CHEQUE' THEN 10 WHEN c.mode = 'UPI' THEN 0 ELSE 1 END, c.mode
    FROM public.lwb_payment_claims c
    WHERE c.status = 'PENDING' AND c.pay_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - 60 $q$;
END;
$fn$;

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
CREATE OR REPLACE FUNCTION public.lwb_bank_payer_sure(p_key text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN count(*) = 1 AND (max(m.n) >= 2 OR p_key ~ '^(AC|IMPS):') THEN max(m.party) END
  FROM public.lwb_bank_payer_map m WHERE m.pkey = p_key;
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
DECLARE v_since date; v_pass int; r record; g record; v_p_ids uuid[]; v_p_dt date; v_p_amt numeric; v_also jsonb; v_short numeric; v_us uuid[] := '{}'; v_uc text[] := '{}'; v_out jsonb := '[]'::jsonb;
BEGIN
  SELECT min(s.txn_date) - 45 INTO v_since FROM public.lwb_bank_stmt_lines s
  WHERE s.bank_id = p_bank AND s.status = 'OPEN' AND s.credit > 0;
  IF v_since IS NULL THEN RETURN v_out; END IF;

  -- A. cash deposits: all open cash lines of one day (or of one machine that day) = the deposit.
  --    Else (Mohit, 19 Dec 2026: the machine takes ₹1,95,000 of ₹2,00,000, ₹5,000 stays with the person):
  --    deposit + one open "machine took less" remainder of this bank = the lines (remainder went in now), or
  --    the lines are a little less than the deposit (short: up to 20 %, at most ₹1,00,000).
  --    Mohit (25 Dec 2026): exact first for every deposit, a short machine deposit only after that (so
  --    ₹1,10,000 never takes the ₹95,500 line that is exactly another ₹95,500 deposit), and never for a
  --    friend swap (that money is the friend's, the bank line must be exact).
  FOR v_pass IN 1..2 LOOP
  FOR r IN SELECT c.* FROM public.lwb_bank_candidates(p_bank, v_since) c
           WHERE c.dir = 'C' AND c.kind = 'DEPOSIT' AND c.need ORDER BY (c.ref = 'CDM-SHORT'), c.book_date, c.amount DESC LOOP
    CONTINUE WHEN (r.src || ':' || r.id) = ANY(v_uc);
    CONTINUE WHEN v_pass = 2 AND r.category IS NOT DISTINCT FROM 'Friend swap';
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
      IF v_pass = 2 THEN
        IF g.amt < r.amount AND r.amount - g.amt <= least(100000, r.amount * 0.2) AND (v_p_ids IS NULL OR g.amt > v_p_amt) THEN
          v_p_ids := g.ids; v_p_dt := g.dt; v_p_amt := g.amt; v_short := r.amount - g.amt;
        END IF;
        CONTINUE;
      END IF;
      IF g.amt = r.amount THEN v_p_ids := g.ids; v_p_dt := g.dt; v_p_amt := g.amt; v_also := NULL; v_short := 0; EXIT; END IF;
      IF v_also IS NULL AND g.amt > r.amount THEN
        SELECT jsonb_build_object('src', c2.src, 'id', c2.id, 'amount', c2.amount, 'date', c2.book_date) INTO v_also
        FROM public.lwb_bank_candidates(p_bank, r.book_date - 30) c2
        WHERE c2.kind = 'DEPOSIT' AND c2.need AND c2.ref = 'CDM-SHORT' AND c2.id <> r.id AND c2.book_date <= r.book_date
          AND c2.amount = g.amt - r.amount AND NOT ((c2.src || ':' || c2.id) = ANY(v_uc))
        ORDER BY c2.book_date LIMIT 1;
        IF v_also IS NOT NULL THEN v_p_ids := g.ids; v_p_dt := g.dt; v_p_amt := g.amt; v_short := 0; END IF;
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
                 -- a bank deposit entry (mode "cash") also fits money sent from our own account (RTGS from
                 -- LUXURY WRIST BRAND / Self); a friend swap fits any line (the friend pays by UPI / IMPS)
                 CASE WHEN c.kind = 'DEPOSIT' THEN c.category IS NOT DISTINCT FROM 'Friend swap'
                        OR upper(coalesce(s.narration,'')) ~ '(CASH|^CAM/|CDM|LUXURY ?WR|SELF)'
                      ELSE public.lwb_bank_mode_fits(c.mode, s.narration) END AS fits
          FROM s JOIN c ON c.amount = s.amt
           AND least(c.book_date, c.pd) BETWEEN s.txn_date - CASE WHEN c.mode = 'CHEQUE' THEN 30 ELSE 5 END AND s.txn_date + 4
          WHERE NOT ((c.src || ':' || c.id) = ANY(v_uc))
            AND (s.who IS NULL OR upper(btrim(coalesce(c.party,''))) = s.who)),
    -- Mohit (25 Dec 2026): never guess. Same day + mode fits is "clear" only when no other entry of that
    -- amount fits this line as near, and no other line fits this entry as near (two ₹10,000 UPI of two
    -- parties on one day = check by hand). A remembered sender of that party is clear too.
    ok AS (SELECT p.sid, p.src, p.cid, p.dd, p.party FROM p WHERE p.sameday AND p.fits),
    -- Mohit (28 Dec 2026): three parties pay ₹25,000 the same day and three such lines came = all three are done;
    -- three entries and two lines = all wait. A group: entries of different parties that fit exactly the same
    -- lines, as many entries as lines, and no other entry fits those lines.
    og AS (SELECT ok.src, ok.cid, max(upper(btrim(coalesce(ok.party,'')))) AS party, array_agg(ok.sid ORDER BY ok.sid) AS sids FROM ok GROUP BY ok.src, ok.cid),
    fg AS (SELECT og.sids FROM og GROUP BY og.sids
           HAVING count(*) = cardinality(og.sids) AND count(DISTINCT og.party) = count(*)),
    fg2 AS (SELECT fg.sids FROM fg WHERE NOT EXISTS (SELECT 1 FROM og x WHERE x.sids && fg.sids AND x.sids <> fg.sids)),
    -- a Sales Head bank payment still waiting may be the money of this line: a person decides
    cw AS (SELECT * FROM public.lwb_bank_claim_windows()),
    q AS (SELECT p.*, p.sameday AND p.fits
            AND NOT EXISTS (SELECT 1 FROM cw WHERE cw.amount = p.amount AND p.txn_date BETWEEN cw.d1 AND cw.d2 AND public.lwb_bank_mode_fits(cw.mode, p.narration))
            AND (p.same
            OR ((SELECT count(*) FROM ok WHERE ok.sid = p.sid AND ok.dd <= p.dd) = 1
            AND (SELECT count(*) FROM ok WHERE ok.src = p.src AND ok.cid = p.cid AND ok.dd <= p.dd) = 1)
            OR EXISTS (SELECT 1 FROM og JOIN fg2 ON fg2.sids = og.sids WHERE og.src = p.src AND og.cid = p.cid)) AS clear
          FROM p)
    SELECT q.*, count(*) OVER (PARTITION BY q.sid) AS nc, count(*) OVER (PARTITION BY q.src, q.cid) AS ns
    FROM q ORDER BY q.same DESC, q.clear DESC, q.sameday DESC, q.fits DESC, q.dd, q.txn_date, q.book_date, q.seq
  LOOP
    CONTINUE WHEN r.sid = ANY(v_us) OR (r.src || ':' || r.cid) = ANY(v_uc);
    v_us := v_us || r.sid; v_uc := v_uc || (r.src || ':' || r.cid);
    v_out := v_out || jsonb_build_array(jsonb_build_object('kind', 'SAME', 'bank_id', p_bank, 'src', r.src, 'id', r.cid,
      'amount', r.amount, 'date', r.book_date, 'party', r.party, 'mode', r.mode, 'category', r.category,
      'dd', r.dd, 'many', r.nc > 1 OR r.ns > 1, 'sure_party', r.same, 'mode_ok', r.fits, 'same_day', r.sameday, 'paid', r.pd, 'clear', r.clear,
      'lines', jsonb_build_array(jsonb_build_object('id', r.sid, 'date', r.txn_date, 'amount', r.amount, 'narration', left(r.narration, 90)))));
  END LOOP;
  RETURN v_out;
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_bill_gap(p_order uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce((SELECT o.billed_gap FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o WHERE o.id = p_order AND o.billed_by = 'VIHA'), 0);
$function$;
CREATE OR REPLACE FUNCTION public.lwb_bill_qty_col(p_status text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN coalesce(lower(btrim(p_status)),'') IN ('loaded','invoiced','dispatched','delivered')
              THEN 'loaded_qty' ELSE 'approved_qty' END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_company_bill_rows(p_company_id uuid)
 RETURNS TABLE(inward_id uuid, invoice_no text, invoice_date date, supplier_name text, amount numeric, due_date date, paid numeric, balance numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE v_days integer; v_paid numeric;
BEGIN
  SELECT c.supplier_credit_days INTO v_days FROM public.lwb_companies c WHERE c.id = p_company_id;
  SELECT coalesce(sum(p.amount),0) INTO v_paid FROM public.lwb_company_payments p WHERE p.company_id = p_company_id AND p.cancelled_at IS NULL;
  RETURN QUERY
    WITH b AS (
      SELECT g.id, g.invoice_no::text AS no, coalesce(g.invoice_date, g.received_date)::date AS d, g.supplier_name::text AS sup,
             round(sum(coalesce(i.total_amount,0))::numeric, 2) AS amt
      FROM public.lwb_goods_inward g
      JOIN public.lwb_goods_inward_items i ON i.inward_id = g.id
      JOIN public.sku_master s ON s.id::text = i.sku_id::text
      WHERE s.company_id = p_company_id
      GROUP BY g.id, g.invoice_no, g.invoice_date, g.received_date, g.supplier_name
    ), c AS (
      SELECT b.*, coalesce(sum(b.amt) OVER (ORDER BY b.d, b.no, b.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS before FROM b
    )
    SELECT c.id, c.no, c.d, c.sup, c.amt, c.d + coalesce(v_days,0),
           least(c.amt, greatest(0, v_paid - c.before)), c.amt - least(c.amt, greatest(0, v_paid - c.before))
    FROM c ORDER BY c.d, c.no;
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_company_overview(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_role text := coalesce(public.lwb_company_user_role(),'');
  v_my uuid[] := public.lwb_my_companies();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_from date := coalesce(p_from, date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata'))::date);
  v_to date := coalesce(p_to, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_m0 date; v_m1 date;
  v_sales jsonb; v_month jsonb; v_out jsonb; v_pay jsonb := '{}'::jsonb; v_comp jsonb; v_t jsonb; v_c record; v_err text;
BEGIN
  IF v_role NOT IN ('admin','manager','accounts') THEN RAISE EXCEPTION 'Admin, Sales Head or Accounts required'; END IF;
  IF v_to < v_from THEN RAISE EXCEPTION 'To date is before From date'; END IF;
  v_m0 := date_trunc('month', v_to)::date; v_m1 := (v_m0 + interval '1 month')::date;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color,
           'supplier_credit_days', c.supplier_credit_days, 'market_credit_days', c.market_credit_days, 'pack_unit', c.pack_unit) ORDER BY c.sort_no, c.name), '[]'::jsonb)
    INTO v_comp FROM public.lwb_companies c WHERE c.active AND (v_my IS NULL OR c.id = ANY(v_my));

  -- Order value split by line value; the order total stays the same as on every other screen.
  WITH l AS (
    SELECT o.id AS oid, timezone('Asia/Kolkata', o.order_date::timestamptz)::date AS d, s.company_id AS c,
      CASE WHEN sum(coalesce(i.approved_qty, i.ordered_qty) * i.rate) OVER (PARTITION BY o.id) > 0 AND coalesce(o.total_amount,0) > 0
        THEN o.total_amount * coalesce(i.approved_qty, i.ordered_qty) * i.rate / sum(coalesce(i.approved_qty, i.ordered_qty) * i.rate) OVER (PARTITION BY o.id)
        ELSE coalesce(i.amount, coalesce(i.approved_qty, i.ordered_qty) * i.rate, 0) END AS amt,
      coalesce(i.approved_qty, i.ordered_qty, 0) AS cs, coalesce(s.pack_unit, co.pack_unit, 'CASE') AS u
    FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o
    JOIN public.order_items i ON i.order_id = o.id
    LEFT JOIN public.sku_master s ON upper(btrim(s.sku_name)) = upper(btrim(i.sku_name))
    LEFT JOIN public.lwb_companies co ON co.id = s.company_id
    WHERE timezone('Asia/Kolkata', o.order_date::timestamptz)::date >= least(v_from, v_m0)
      AND timezone('Asia/Kolkata', o.order_date::timestamptz)::date < greatest(v_to + 1, v_m1)
      AND lower(btrim(coalesce(o.status,''))) NOT IN ('cancelled','canceled','rejected')
  ), f AS (SELECT * FROM l WHERE v_my IS NULL OR l.c IS NULL OR l.c = ANY(v_my))
  SELECT
    (SELECT coalesce(jsonb_object_agg(coalesce(x.c::text,'none'), jsonb_build_object('amount', round(x.a,2), 'cases', x.q, 'boxes', x.b, 'orders', x.n)), '{}'::jsonb)
       FROM (SELECT f.c, sum(f.amt) a, coalesce(sum(f.cs) FILTER (WHERE f.u = 'CASE'),0) q, coalesce(sum(f.cs) FILTER (WHERE f.u = 'BOX'),0) b,
                    count(DISTINCT f.oid) n FROM f WHERE f.d BETWEEN v_from AND v_to GROUP BY f.c) x),
    (SELECT coalesce(jsonb_object_agg(coalesce(x.c::text,'none'), jsonb_build_object('amount', round(x.a,2), 'cases', x.q, 'boxes', x.b)), '{}'::jsonb)
       FROM (SELECT f.c, sum(f.amt) a, coalesce(sum(f.cs) FILTER (WHERE f.u = 'CASE'),0) q, coalesce(sum(f.cs) FILTER (WHERE f.u = 'BOX'),0) b
             FROM f WHERE f.d >= v_m0 AND f.d < v_m1 GROUP BY f.c) x)
  INTO v_sales, v_month;

  -- Month target: company total, else sum of salesman targets.
  SELECT coalesce(jsonb_object_agg(z.c::text, jsonb_build_object('amount', z.a, 'cases', z.q)), '{}'::jsonb) INTO v_t FROM (
    SELECT t.company_id AS c,
      coalesce(max(t.target_amount) FILTER (WHERE t.salesman_id IS NULL), sum(t.target_amount) FILTER (WHERE t.salesman_id IS NOT NULL), 0) AS a,
      coalesce(max(t.target_cases) FILTER (WHERE t.salesman_id IS NULL), sum(t.target_cases) FILTER (WHERE t.salesman_id IS NOT NULL), 0) AS q
    FROM public.lwb_company_targets t WHERE t.month = v_m0 AND (v_my IS NULL OR t.company_id = ANY(v_my)) GROUP BY t.company_id) z;

  -- Outstanding: each billed PO's due split by its loaded SKU value; overdue after party / company udhari days.
  BEGIN
    WITH r AS (SELECT * FROM public.lwb_tally_bill_rows(400) b WHERE b.due > 0.005),
    l AS (
      SELECT r.order_id, r.party, r.due, coalesce(r.invoice_date, r.dispatch_date, r.order_date) AS bd, s.company_id AS c,
        sum(coalesce(nullif(i.loaded_qty,0), i.approved_qty, i.ordered_qty, 0) * coalesce(i.rate,0)) AS v
      FROM r JOIN public.order_items i ON i.order_id = r.order_id
      LEFT JOIN public.sku_master s ON upper(btrim(s.sku_name)) = upper(btrim(i.sku_name))
      GROUP BY r.order_id, r.party, r.due, r.invoice_date, r.dispatch_date, r.order_date, s.company_id
    ), sh AS (
      SELECT l.*, CASE WHEN sum(l.v) OVER (PARTITION BY l.order_id) > 0 THEN l.due * l.v / sum(l.v) OVER (PARTITION BY l.order_id)
                       ELSE l.due / count(*) OVER (PARTITION BY l.order_id) END AS part,
        l.bd + coalesce((SELECT pc.credit_days FROM public.lwb_party_company_credit pc WHERE pc.party_key = upper(btrim(l.party)) AND pc.company_id = l.c),
                        (SELECT co.market_credit_days FROM public.lwb_companies co WHERE co.id = l.c), 0) AS due_date
      FROM l
    )
    SELECT coalesce(jsonb_object_agg(coalesce(x.c::text,'none'), jsonb_build_object('due', round(x.a,2), 'overdue', round(x.o,2), 'bills', x.n, 'parties', x.p)), '{}'::jsonb)
      INTO v_out
    FROM (SELECT sh.c, sum(sh.part) a, coalesce(sum(sh.part) FILTER (WHERE sh.due_date < v_today),0) o,
                 count(DISTINCT sh.order_id) n, count(DISTINCT upper(btrim(sh.party))) p
          FROM sh WHERE v_my IS NULL OR sh.c IS NULL OR sh.c = ANY(v_my) GROUP BY sh.c) x;
  EXCEPTION WHEN undefined_function OR undefined_table OR undefined_column THEN v_out := NULL; v_err := SQLERRM;
  END;

  -- To pay the company (Admin / Accounts).
  IF v_role IN ('admin','accounts') THEN
    BEGIN
      FOR v_c IN SELECT x.id FROM public.lwb_companies x WHERE x.active LOOP
        v_pay := v_pay || jsonb_build_object(v_c.id::text, (
          SELECT jsonb_build_object('balance', coalesce(round(sum(b.balance),2),0),
                   'overdue', coalesce(round(sum(b.balance) FILTER (WHERE b.due_date < v_today),2),0),
                   'today', coalesce(round(sum(b.balance) FILTER (WHERE b.due_date = v_today),2),0),
                   'next_due', min(b.due_date) FILTER (WHERE b.balance > 0.005 AND b.due_date >= v_today))
          FROM public.lwb_company_bill_rows(v_c.id) b));
      END LOOP;
    EXCEPTION WHEN undefined_table OR undefined_column THEN v_pay := NULL; v_err := coalesce(v_err || ' · ','') || SQLERRM;
    END;
  ELSE
    v_pay := NULL;
  END IF;

  RETURN jsonb_build_object('today', v_today, 'from', v_from, 'to', v_to, 'month', v_m0, 'limited', v_my IS NOT NULL,
    'companies', v_comp, 'sales', v_sales, 'month_sales', v_month, 'targets', v_t,
    'outstanding', v_out, 'payable', v_pay, 'error', v_err,
    'skus_without_company', (SELECT count(*) FROM public.sku_master s WHERE s.company_id IS NULL AND s.is_active IS NOT FALSE));
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_company_user_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_is_cash_sale_party(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.lwb_customer_master c
    WHERE c.is_cash_sale AND upper(btrim(c.customer_name)) = upper(btrim(coalesce(p_name, ''))));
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
CREATE OR REPLACE FUNCTION public.lwb_my_companies()
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN lower(btrim(coalesce(p.role,''))) IN ('manager','sales','salesman')
              THEN (SELECT array_agg(u.company_id ORDER BY u.company_id) FROM public.lwb_user_companies u WHERE u.user_id = p.id)
         END
  FROM public.user_profiles p WHERE p.id = auth.uid();
$function$;
CREATE OR REPLACE FUNCTION public.lwb_my_party_names()
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT upper(btrim(m.customer_name)) FROM public.lwb_party_salesman a
  JOIN public.lwb_customer_master m ON m.id = a.customer_id
  WHERE a.salesman_id = auth.uid();
$function$;
CREATE OR REPLACE FUNCTION public.lwb_order_bill_numbers(p_order_id uuid)
 RETURNS TABLE(gross numeric, approved_return numeric, pending_return numeric, net numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH g AS (
    SELECT COALESCE(SUM(ROUND(COALESCE(i.loaded_qty,0)::numeric * (COALESCE(i.rate,0)::numeric - public.lwb_bill_gap(p_order_id)),2)),0) AS gross
    FROM public.order_items i WHERE i.order_id = p_order_id AND COALESCE(i.loaded_qty,0) > 0),
  r AS (
    SELECT COALESCE(SUM(x.total_return_amount - public.lwb_viha_return_gap(x.id)) FILTER (WHERE x.status = 'APPROVED'),0) AS ok,
           COALESCE(SUM(x.total_return_amount - public.lwb_viha_return_gap(x.id)) FILTER (WHERE x.status = 'PENDING_OFFICE'),0) AS wait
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
CREATE OR REPLACE FUNCTION public.lwb_order_credit(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_name text;
BEGIN
  SELECT btrim(o.customer_name::text) INTO v_name FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o WHERE o.id = p_order_id;
  IF v_name IS NULL THEN RETURN NULL; END IF;
  RETURN public.lwb_party_credit(v_name, public.lwb_order_company(p_order_id));
END;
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
CREATE OR REPLACE FUNCTION public.lwb_order_party(p_customer text, p_buyer text, p_mobile text, p_billed text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN p_billed = 'VIHA' THEN coalesce((SELECT s.luxury_party FROM public.lwb_viha_settings s WHERE s.id = 1), p_customer)
              ELSE public.lwb_order_party(p_customer, p_buyer, p_mobile) END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_order_party(p_customer text, p_buyer text, p_mobile text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN p_mobile ~ '^[6-9][0-9]{9}$' AND nullif(btrim(p_buyer), '') IS NOT NULL
                   AND public.lwb_is_cash_sale_party(p_customer)
              THEN btrim(p_buyer) || ' (' || p_mobile || ')' ELSE p_customer END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_order_tally_due(p_order_id uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT round(t.amount
    - COALESCE((SELECT sum(n.amount) FROM public.lwb_tally_notes n WHERE n.order_id = t.order_id AND n.kind = 'CREDIT' AND n.cancelled_at IS NULL),0)
    + COALESCE((SELECT sum(n.amount) FROM public.lwb_tally_notes n WHERE n.order_id = t.order_id AND n.kind = 'DEBIT' AND n.cancelled_at IS NULL),0)
    - COALESCE((SELECT sum(d.cash_reported) FROM public.lwb_delivery_reports d
                WHERE d.order_id = t.order_id AND coalesce(d.payment_status,'') <> 'REJECTED'),0)
    - public.lwb_order_office_paid(t.order_id), 2)
  FROM public.lwb_tally_invoices t WHERE t.order_id = p_order_id AND t.amount IS NOT NULL;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_outstanding_viewer()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) IN ('admin','accounts','manager'));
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

  SELECT coalesce(jsonb_agg(z.n), '[]'::jsonb) INTO v_parties FROM (
    SELECT v.n FROM jsonb_array_elements_text(v_parties) v(n) WHERE NOT public.lwb_is_cash_sale_party(v.n)
    UNION
    SELECT public.lwb_party_parent(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by))
    FROM public.orders o
    WHERE o.cash_buyer_mobile IS NOT NULL AND public.lwb_is_cash_sale_party(o.customer_name)
      AND o.order_date > now() - interval '90 days'
      AND lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled', 'rejected')
      AND NOT coalesce(public.lwb_admin_po_blind() AND o.created_by = ANY (public.lwb_admin_po_makers()), false)) z(n);

  WITH br AS MATERIALIZED (SELECT * FROM public.lwb_tally_bill_rows(v_days)),
  pn AS MATERIALIZED (  -- lwb_speed: main party once per name, office money once per PO
    SELECT x.k, public.lwb_party_parent(x.k) AS main FROM (SELECT DISTINCT coalesce(br.party,'') AS k FROM br) x)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'order_id', r.order_id, 'order_no', r.order_no, 'party', r.party,
           'parent', pn.main, 'status', r.status,
           'company_id', public.lwb_order_company(r.order_id),
           'order_date', r.order_date, 'dispatch_date', r.dispatch_date,
           'invoice_no', r.invoice_no, 'invoice_date', r.invoice_date,
           'bill_amount', r.bill_amount, 'erp_amount', r.erp_amount,
           'approved_return', r.approved_return, 'pending_return', r.pending_return,
           'credit_notes', r.credit_notes, 'debit_notes', r.debit_notes,
           'driver', r.collected - op.amt,
           'office', op.amt,
           'due', r.due, 'credit_pending', r.credit_pending, 'delivery', r.delivery,
           'bills', coalesce(t.bills, '[]'::jsonb), 'entered_at', t.entered_at)
         ORDER BY r.dispatch_date, r.order_no), '[]'::jsonb)
    INTO v_rows
  FROM br r JOIN pn ON pn.k = coalesce(r.party,'')
  CROSS JOIN LATERAL (SELECT public.lwb_order_office_paid(r.order_id) AS amt OFFSET 0) op
  LEFT JOIN public.lwb_tally_invoices t ON t.order_id = r.order_id;

  RETURN (WITH pm AS MATERIALIZED (
    SELECT x.k, public.lwb_party_parent(x.k) AS main
    FROM (SELECT DISTINCT coalesce(p.party,'') AS k FROM public.lwb_tally_payments p WHERE p.order_id IS NULL) x),
  rc AS MATERIALIZED (  -- one row per live receipt with what is still free
    SELECT q.c, q.free, pm.main AS parent FROM (
      SELECT min(p.party) AS party, (array_agg(p.company_id))[1] AS c,
             sum(p.amount) - coalesce((SELECT sum(a.amount) FROM public.lwb_party_allocs a
                                       WHERE a.receipt_id = p.receipt_id AND a.cancelled_at IS NULL),0) AS free
      FROM public.lwb_tally_payments p
      WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
      GROUP BY p.receipt_id) q JOIN pm ON pm.k = coalesce(q.party,''))
  SELECT jsonb_build_object(
    'today', (now() AT TIME ZONE 'Asia/Kolkata')::date,
    'orders', v_rows,
    'companies', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color) ORDER BY c.sort_no, c.name), '[]'::jsonb)
                  FROM public.lwb_companies c WHERE c.active),
    'receipts', (
      SELECT coalesce(jsonb_agg(x ORDER BY x->>'pay_date' DESC, x->>'at' DESC), '[]'::jsonb) FROM (
        SELECT jsonb_build_object(
          'receipt_id', p.receipt_id, 'party', (SELECT pm.main FROM pm WHERE pm.k = coalesce(min(p.party),'')), 'pay_date', min(p.pay_date), 'at', min(p.created_at),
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
        SELECT r.parent, round(sum(r.free),2) AS free FROM rc r
        GROUP BY r.parent) z
      WHERE abs(z.free) >= 0.01),
    'advance_b', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('parent', z.parent, 'company_id', z.c, 'amount', z.free)), '[]'::jsonb) FROM (
        SELECT r.parent, r.c, round(sum(r.free),2) AS free FROM rc r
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
  ));
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_party_credit(p_party text, p_company uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_party text := btrim(coalesce(p_party,''));
  v_parent text; v_key text;
  v_due numeric := 0; v_open numeric := 0; v_adv numeric := 0; v_bal numeric;
  v_oldest date; v_open_date date; v_bills int := 0;
  v_days int; v_limit numeric; v_mkt int; v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_age int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) IN ('admin','manager','sales','salesman','accounts','warehouse')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF v_party = '' THEN RETURN NULL; END IF;
  IF NOT public.lwb_party_name_visible(v_party) THEN RAISE EXCEPTION 'Not your party'; END IF;
  v_parent := public.lwb_party_parent(v_party);
  v_key := public.lwb_party_key(v_parent);

  SELECT coalesce(sum(r.due) FILTER (WHERE r.due > 0), 0),
         min(coalesce(r.invoice_date, r.dispatch_date)) FILTER (WHERE r.due > 0.5),
         count(*) FILTER (WHERE r.due > 0.5)
    INTO v_due, v_oldest, v_bills
  FROM public.lwb_tally_bill_rows(400) r
  WHERE public.lwb_party_key(public.lwb_party_parent(r.party)) = v_key
    AND (p_company IS NULL OR public.lwb_order_company(r.order_id) IS NOT DISTINCT FROM p_company);

  SELECT coalesce(sum(b.amount), 0), min(b.as_of_date) FILTER (WHERE b.amount > 0)
    INTO v_open, v_open_date
  FROM public.lwb_party_opening_balances b
  WHERE public.lwb_party_key(public.lwb_party_parent(b.customer_name)) = v_key
    AND (p_company IS NULL OR b.company_id IS NOT DISTINCT FROM p_company);

  IF p_company IS NOT NULL THEN
    SELECT coalesce(sum(f.free), 0) INTO v_adv FROM public.lwb_party_receipt_free_b(v_parent, p_company) f WHERE f.free > 0;
  END IF;

  IF v_open > 0 AND v_open_date IS NOT NULL AND (v_oldest IS NULL OR v_open_date < v_oldest) THEN v_oldest := v_open_date; END IF;
  v_bal := round(v_due + v_open - v_adv, 2);
  IF v_bal <= 0.5 THEN v_oldest := NULL; END IF;

  SELECT nullif(m.credit_limit, 0), m.credit_days INTO v_limit, v_days
  FROM public.lwb_customer_master m
  WHERE upper(btrim(m.customer_name)) IN (upper(v_party), upper(btrim(v_parent)))
  ORDER BY (upper(btrim(m.customer_name)) = upper(btrim(v_parent))) DESC LIMIT 1;
  IF p_company IS NOT NULL THEN
    SELECT c.credit_days INTO v_mkt FROM public.lwb_party_company_credit c
    WHERE c.company_id = p_company AND c.party_key IN (upper(v_party), upper(btrim(v_parent))) LIMIT 1;
    IF v_mkt IS NOT NULL THEN v_days := v_mkt;
    ELSIF coalesce(v_days, 0) = 0 THEN
      SELECT nullif(c.market_credit_days, 0) INTO v_days FROM public.lwb_companies c WHERE c.id = p_company;
    END IF;
  END IF;

  v_age := CASE WHEN v_oldest IS NULL THEN NULL ELSE v_today - v_oldest END;
  RETURN jsonb_build_object(
    'party', v_parent, 'company_id', p_company,
    'due', round(v_due, 2), 'opening', round(v_open, 2), 'advance', round(v_adv, 2), 'balance', v_bal,
    'bills', v_bills, 'oldest_date', v_oldest, 'oldest_days', v_age,
    'credit_days', nullif(v_days, 0), 'credit_limit', v_limit,
    'over_limit', (v_limit IS NOT NULL AND v_bal > v_limit),
    'over_days', (coalesce(v_days, 0) > 0 AND v_age IS NOT NULL AND v_age > v_days));
END;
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
  ), raw AS MATERIALIZED (  -- lwb_speed: main party once per name
  SELECT e.* FROM (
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
    SELECT i.invoice_date::date, 'OLD_INVOICE', btrim(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)),
           i.invoice_no, o.order_no,
           COALESCE(i.grand_total,0)::numeric, 0::numeric,
           'Old ERP invoice record', NULL::timestamptz
    FROM public.tax_invoices i
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = i.order_id
    WHERE NOT EXISTS (SELECT 1 FROM tb WHERE tb.order_id = i.order_id)

    UNION ALL
    -- one row per Tally bill line, with the name the bill was made in
    SELECT tb.invoice_date, 'TALLY_BILL', btrim(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)),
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
           btrim(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)), n.note_no, o.order_no,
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
           btrim(COALESCE(b.customer_name, public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by))),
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
    SELECT p.pay_date, 'OFFICE_PAYMENT', btrim(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)),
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
           btrim(COALESCE(b.customer_name, public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by))),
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
           btrim(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)), 'Driver return', o.order_no,
           0::numeric, r.total_return_amount::numeric,
           'Office approved driver return', r.reviewed_at
    FROM public.lwb_driver_delivery_returns r
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = r.order_id
    WHERE r.status = 'APPROVED' AND r.total_return_amount > 0
      AND NOT EXISTS (SELECT 1 FROM tb WHERE tb.order_id = r.order_id)

    UNION ALL
    SELECT s.return_date::date, 'SALES_RETURN', btrim(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)),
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
  WHERE public.lwb_ledger_viewer()
  ), pn AS MATERIALIZED (
    SELECT y.k, y.main, public.lwb_party_key(y.main) <> public.lwb_party_key(y.k) AS moved
    FROM (SELECT x.k, public.lwb_party_parent(x.k) AS main
          FROM (SELECT DISTINCT coalesce(raw.customer_name,'') AS k FROM raw) x OFFSET 0) y)
  -- every row on the main party (group); a row of a name under it says that name
  SELECT e.entry_date, e.entry_kind, pn.main, e.ref_no, e.order_no, e.debit, e.credit,
         CASE WHEN pn.moved THEN concat_ws(' · ', e.note, 'PO party ' || e.customer_name) ELSE e.note END,
         e.created_at
  FROM raw e JOIN pn ON pn.k = coalesce(e.customer_name,'');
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
  ), pn AS MATERIALIZED (  -- lwb_speed: main party once per name, brand once per PO
    SELECT x.k, public.lwb_party_parent(x.k) AS parent
    FROM (SELECT DISTINCT coalesce(p.party,'') AS k FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL) x
  ), pq AS MATERIALIZED (
    SELECT p.party, p.pay_date, p.amount, p.created_at, p.company_id, row_number() OVER () AS n
    FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
  ), pp AS MATERIALIZED (
    SELECT DISTINCT ON (pn.parent, pq.pay_date, pq.created_at, pq.amount) pn.parent, pq.pay_date, pq.amount, pq.created_at, pq.company_id
    FROM pq JOIN pn ON pn.k = coalesce(pq.party,'')
    ORDER BY pn.parent, pq.pay_date, pq.created_at, pq.amount, pq.n
  ), l AS MATERIALIZED (
    SELECT * FROM public.lwb_party_ledger()
  ), po AS MATERIALIZED (
    -- the PO of this party with this number (the one with the Tally bill first)
    SELECT DISTINCT ON (k.order_no, k.customer_name) k.order_no, k.customer_name, o.id
    FROM (SELECT DISTINCT l.order_no, l.customer_name FROM l WHERE nullif(btrim(l.order_no),'') IS NOT NULL) k
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o
      ON o.order_no::text = k.order_no
    ORDER BY k.order_no, k.customer_name,
             (public.lwb_party_key(public.lwb_party_parent(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by))) = public.lwb_party_key(k.customer_name)) DESC,
             EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id) DESC,
             o.order_date DESC NULLS LAST, o.id
  ), b AS MATERIALIZED (
    SELECT po.order_no, po.customer_name, public.lwb_order_company(po.id) AS c FROM po
  )
  SELECT l.entry_date, l.entry_kind, l.customer_name, l.ref_no, l.order_no, l.debit, l.credit, l.note, l.created_at,
         CASE l.entry_kind WHEN 'OPENING' THEN o1.company_id WHEN 'PARTY_PAYMENT' THEN p1.company_id
                           WHEN 'PARTY_REFUND' THEN r1.company_id ELSE b.c END
  FROM l
  LEFT JOIN b ON b.order_no = l.order_no AND b.customer_name = l.customer_name
  LEFT JOIN LATERAL (SELECT op.company_id FROM op WHERE l.entry_kind = 'OPENING' AND op.parent = l.customer_name
                       AND op.as_of_date = l.entry_date AND op.updated_at IS NOT DISTINCT FROM l.created_at
                       AND GREATEST(op.amount,0) = l.debit AND GREATEST(-op.amount,0) = l.credit LIMIT 1) o1 ON true
  LEFT JOIN pp p1 ON l.entry_kind = 'PARTY_PAYMENT' AND p1.parent = l.customer_name AND p1.pay_date = l.entry_date
                  AND p1.created_at IS NOT DISTINCT FROM l.created_at AND p1.amount = l.credit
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
CREATE OR REPLACE FUNCTION public.lwb_party_name_visible(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT NOT public.lwb_is_field_salesman()
    OR upper(btrim(coalesce(p_name,''))) IN (SELECT public.lwb_my_party_names());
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
CREATE OR REPLACE FUNCTION public.lwb_party_receipt_free_b(p_parent text, p_company uuid)
 RETURNS TABLE(receipt_id uuid, pay_date date, created_at timestamp with time zone, total numeric, free numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT r.receipt_id, r.pay_date, r.created_at, r.total,
         round(r.total - COALESCE((SELECT sum(a.amount) FROM public.lwb_party_allocs a
                                   WHERE a.receipt_id = r.receipt_id AND a.cancelled_at IS NULL),0)
           - COALESCE((SELECT sum(m.amount) FROM public.lwb_viha_margin m WHERE m.receipt_id = r.receipt_id),0), 2)
  FROM (SELECT p.receipt_id, min(p.pay_date) AS pay_date, min(p.created_at) AS created_at, sum(p.amount) AS total
        FROM public.lwb_tally_payments p
        WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
          AND p.company_id IS NOT DISTINCT FROM p_company
          AND public.lwb_party_key(public.lwb_party_parent(p.party)) = public.lwb_party_key(p_parent)
        GROUP BY p.receipt_id) r
  ORDER BY r.pay_date, r.created_at;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_pay_hidden()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce((SELECT h.is_on FROM public.lwb_pay_hide h WHERE h.id = 1), false);
$function$;
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_can(p_what text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE p_what
    WHEN 'enter' THEN EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                              AND lower(btrim(p.role)) IN ('manager','admin'))
    WHEN 'check' THEN coalesce(public.lwb_tally_staff() OR public.lwb_acc_cashier(), false)
    ELSE false END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_check boolean := public.lwb_payment_claim_can('check'); v_enter boolean := public.lwb_payment_claim_can('enter');
BEGIN
  IF NOT v_check AND NOT v_enter THEN RAISE EXCEPTION 'Sales Head, Accounts, Cashier or Admin only'; END IF;
  RETURN jsonb_build_object('me', auth.uid(), 'can_check', v_check, 'can_enter', v_enter,
    'today', (now() AT TIME ZONE 'Asia/Kolkata')::date,
    'my_companies', to_jsonb(public.lwb_my_companies()),
    'companies', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) ORDER BY k.name), '[]'::jsonb) FROM public.lwb_companies k WHERE k.active),
    'banks', CASE WHEN v_check THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) ORDER BY b.id), '[]'::jsonb)
                                     FROM public.lwb_acc_banks b WHERE b.active) ELSE '[]'::jsonb END,
    'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'party', c.party, 'company_id', c.company_id, 'mode', c.mode, 'amount', c.amount,
        'pay_date', c.pay_date, 'utr', c.utr, 'shot', c.shot_path, 'note', c.note, 'status', c.status, 'at', c.created_at,
        'by', m.full_name, 'mine', c.created_by = auth.uid(), 'done_by', d.full_name, 'done_at', c.decided_at, 'reason', c.decide_note,
        'bank', (SELECT b.name FROM public.lwb_acc_banks b WHERE b.id = c.bank_id),
        'same', CASE WHEN v_check AND c.status = 'PENDING' THEN public.lwb_payment_claim_same(c.id) ELSE '[]'::jsonb END,
        'stmt', CASE WHEN v_check AND c.status = 'PENDING' THEN (
           SELECT jsonb_build_object('bank_id', s.bank_id, 'bank', b.name, 'date', s.txn_date, 'amount', s.credit,
                    'by', CASE WHEN c.utr IS NULL THEN 'AMOUNT' ELSE 'UTR' END, 'n', count(*) OVER (), 'text', left(s.narration, 90))
           FROM public.lwb_bank_stmt_lines s JOIN public.lwb_acc_banks b ON b.id = s.bank_id
           WHERE s.credit > 0 AND CASE WHEN c.utr IS NULL
             THEN s.status = 'OPEN' AND s.credit = c.amount AND s.txn_date BETWEEN c.pay_date - 1 AND c.pay_date + 3
             ELSE s.txn_date BETWEEN c.pay_date - 3 AND c.pay_date + 10
              AND position(c.utr IN public.lwb_bank_norm(coalesce(s.narration,'') || ' ' || coalesce(s.ref_no,''))) > 0 END
           ORDER BY (s.credit = c.amount) DESC, s.txn_date LIMIT 1) END)
        ORDER BY (c.status = 'PENDING') DESC, CASE WHEN c.status = 'PENDING' THEN c.created_at END, c.created_at DESC), '[]'::jsonb)
      FROM public.lwb_payment_claims c
      LEFT JOIN public.user_profiles m ON m.id = c.created_by LEFT JOIN public.user_profiles d ON d.id = c.decided_by
      WHERE (v_check OR c.created_by = auth.uid()) AND (c.status = 'PENDING' OR c.created_at > now() - interval '60 days')));
END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_same(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object('date', p.pay_date, 'mode', p.mode, 'by', u.full_name, 'at', p.created_at) ORDER BY p.created_at), '[]'::jsonb)
  FROM public.lwb_payment_claims c
  JOIN public.lwb_tally_payments p ON p.cancelled_at IS NULL AND p.mode <> 'CASH' AND p.amount = c.amount
       AND p.pay_date BETWEEN c.pay_date - 1 AND c.pay_date + 1
  LEFT JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = p.order_id
  LEFT JOIN public.user_profiles u ON u.id = p.created_by
  WHERE c.id = p_id
    AND public.lwb_party_key(public.lwb_party_parent(coalesce(p.party, public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)::text))) = public.lwb_party_key(public.lwb_party_parent(c.party))
    AND NOT EXISTS (SELECT 1 FROM public.lwb_payment_claims z WHERE z.receipt_id = p.receipt_id AND z.utr IS NOT NULL AND c.utr IS NOT NULL);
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
CREATE OR REPLACE FUNCTION public.lwb_sales_outstanding(p_days integer DEFAULT 400)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_days int := least(greatest(coalesce(p_days,400),30),400);
  v_rows jsonb;
BEGIN
  IF NOT public.lwb_outstanding_viewer() THEN
    RAISE EXCEPTION 'Admin / Accounts / Sales Head only.';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'order_id', r.order_id, 'order_no', r.order_no, 'party', r.party,
           'parent', public.lwb_party_parent(r.party), 'status', r.status,
           'company_id', public.lwb_order_company(r.order_id),
           'sales_person', nullif(btrim(o.sales_person::text),''),
           'order_date', r.order_date, 'dispatch_date', r.dispatch_date,
           'invoice_no', r.invoice_no, 'invoice_date', r.invoice_date,
           'bill_amount', r.bill_amount, 'erp_amount', r.erp_amount,
           'approved_return', r.approved_return, 'pending_return', r.pending_return,
           'credit_notes', r.credit_notes, 'debit_notes', r.debit_notes,
           'driver', r.collected - public.lwb_order_office_paid(r.order_id),
           'office', public.lwb_order_office_paid(r.order_id),
           'due', r.due, 'credit_pending', r.credit_pending, 'delivery', r.delivery,
           'bills', coalesce(t.bills, '[]'::jsonb), 'entered_at', t.entered_at,
           'told', (SELECT jsonb_build_object('at', f.created_at, 'by', f.created_by_name)
                    FROM public.lwb_payment_followups f WHERE f.order_id = r.order_id
                    ORDER BY f.created_at DESC LIMIT 1))
         ORDER BY r.dispatch_date, r.order_no), '[]'::jsonb)
    INTO v_rows
  FROM public.lwb_tally_bill_rows(v_days) r
  JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o ON o.id = r.order_id
  LEFT JOIN public.lwb_tally_invoices t ON t.order_id = r.order_id
  WHERE r.invoice_no IS NOT NULL
     OR public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by) IS DISTINCT FROM o.customer_name;

  RETURN jsonb_build_object(
    'today', (now() AT TIME ZONE 'Asia/Kolkata')::date,
    'orders', v_rows,
    'companies', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color) ORDER BY c.sort_no, c.name), '[]'::jsonb)
                  FROM public.lwb_companies c WHERE c.active),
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
    -- goods returned without a bill = credit on the main party (as in lwb_party_return_list)
    'returns', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('party', r.party, 'parent', public.lwb_party_parent(r.party),
               'order_id', r.order_id, 'company_id', r.company_id, 'amount', r.amount, 'cancelled', false)), '[]'::jsonb)
      FROM public.lwb_party_returns r
      WHERE r.cancelled_at IS NULL AND r.order_id IS NULL
        AND r.return_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - v_days),
    'told', (
      SELECT coalesce(jsonb_object_agg(z.party, jsonb_build_object('at', z.at, 'by', z.by)), '{}'::jsonb) FROM (
        SELECT DISTINCT ON (f.party) f.party, f.created_at AS at, f.created_by_name AS by
        FROM public.lwb_payment_followups f WHERE f.order_id IS NULL AND f.created_at > now() - interval '30 days'
        ORDER BY f.party, f.created_at DESC) z)
  );
END;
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
    SELECT o.id, o.order_no::text AS order_no, btrim(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)::text) AS party,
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
CREATE OR REPLACE FUNCTION public.lwb_tally_bill_status(p_days integer DEFAULT 120)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.lwb_tally_staff() THEN
    RAISE EXCEPTION 'Active Admin / Accounts role required.';
  END IF;
  RETURN QUERY SELECT to_jsonb(r) FROM public.lwb_tally_bill_rows(p_days) r;
END;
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
CREATE OR REPLACE FUNCTION public.lwb_viha_is(p_party text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.lwb_viha_settings s WHERE s.id = 1 AND nullif(btrim(s.luxury_party),'') IS NOT NULL
                 AND public.lwb_party_key(public.lwb_party_parent(p_party)) = public.lwb_party_key(public.lwb_party_parent(s.luxury_party)));
$function$;
CREATE OR REPLACE FUNCTION public.lwb_viha_live()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce((SELECT s.live FROM public.lwb_viha_settings s WHERE s.id = 1), false);
$function$;
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_due(p_order uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN coalesce(public.lwb_order_tally_due(p_order), 0) <= 0.5 AND EXISTS (SELECT 1 FROM public.lwb_party_allocs a
      WHERE a.order_id = p_order AND a.cancelled_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.receipt_id = a.receipt_id AND p.for_party IS NOT NULL))
    THEN 0 ELSE public.lwb_viha_margin_left(p_order) END;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_full(p_order uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT round(public.lwb_bill_gap(p_order) * greatest(0,
           coalesce((SELECT sum(i.loaded_qty) FROM public.order_items i WHERE i.order_id = p_order), 0)
         - coalesce((SELECT sum(r.qty) FROM public.lwb_viha_returned(p_order) r), 0)), 2);
$function$;
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_left(p_order uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT greatest(0, public.lwb_viha_margin_full(p_order)
    - coalesce((SELECT sum(m.amount) FROM public.lwb_viha_margin m WHERE m.order_id = p_order AND m.kind <> 'PAID'
                AND (m.receipt_id IS NULL OR EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.receipt_id = m.receipt_id AND p.cancelled_at IS NULL))), 0));
$function$;
CREATE OR REPLACE FUNCTION public.lwb_viha_margin_rows()
 RETURNS SETOF lwb_viha_margin
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT m.* FROM public.lwb_viha_margin m WHERE m.kind = 'PAID' OR m.receipt_id IS NULL
    OR EXISTS (SELECT 1 FROM public.lwb_tally_payments p WHERE p.receipt_id = m.receipt_id AND p.cancelled_at IS NULL);
$function$;
CREATE OR REPLACE FUNCTION public.lwb_viha_money_can(p_write boolean)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF p_write AND NOT public.lwb_tally_staff() THEN RAISE EXCEPTION 'Only active Accounts or Admin can change this'; END IF;
  IF NOT (public.lwb_outstanding_viewer() OR public.lwb_tally_staff()) THEN RAISE EXCEPTION 'Admin / Accounts / Sales Head only.'; END IF;
  IF public.lwb_pay_hidden() THEN RAISE EXCEPTION 'Not found'; END IF;
END $function$;
CREATE OR REPLACE FUNCTION public.lwb_viha_return_gap(p_return uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce((SELECT round(sum(i.qty_cases) * public.lwb_bill_gap(r.order_id), 2) FROM public.lwb_driver_delivery_returns r
                   JOIN public.lwb_driver_delivery_return_items i ON i.return_id = r.id WHERE r.id = p_return GROUP BY r.order_id), 0);
$function$;
CREATE OR REPLACE FUNCTION public.lwb_viha_returned(p_order uuid)
 RETURNS TABLE(sku text, qty numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT z.sku, greatest(sum(z.d), sum(z.a)) FROM (
    SELECT upper(btrim(i.sku_name)) AS sku, i.qty_cases AS d, 0::numeric AS a FROM public.lwb_driver_delivery_returns r
      JOIN public.lwb_driver_delivery_return_items i ON i.return_id = r.id WHERE r.order_id = p_order AND r.status = 'APPROVED'
    UNION ALL
    SELECT upper(btrim(i.sku_name)), 0, i.qty_cases FROM public.lwb_party_returns r
      JOIN public.lwb_party_return_items i ON i.return_id = r.id WHERE r.order_id = p_order AND r.cancelled_at IS NULL) z
  GROUP BY z.sku;
$function$;
CREATE OR REPLACE FUNCTION public.lwb_viha_split()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_party text; v_since timestamptz; v jsonb;
BEGIN
  PERFORM public.lwb_viha_money_can(false);
  SELECT public.lwb_party_parent(s.luxury_party), s.live_at INTO v_party, v_since FROM public.lwb_viha_settings s WHERE s.id = 1;
  WITH o AS MATERIALIZED (
    SELECT x.id, x.order_no, btrim(x.customer_name) AS party, x.billed_by, x.order_date::date AS d, lower(btrim(coalesce(x.status::text,''))) AS st
    FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) x WHERE x.billed_by = 'VIHA' OR public.lwb_party_key(x.customer_name) = public.lwb_party_key(v_party)
  ), b AS MATERIALIZED (
    SELECT o.*, t.invoice_no, t.invoice_date, t.amount, public.lwb_order_tally_due(o.id) AS due,
           CASE WHEN o.billed_by = 'VIHA' THEN public.lwb_viha_margin_due(o.id) ELSE 0 END AS mdue, CASE WHEN o.billed_by = 'VIHA' THEN public.lwb_viha_margin_full(o.id) ELSE 0 END AS mfull,
           CASE WHEN o.billed_by = 'VIHA' THEN o.party ELSE v_party END AS grp
    FROM o JOIN public.lwb_tally_invoices t ON t.order_id = o.id WHERE t.amount IS NOT NULL AND o.st NOT IN ('cancelled','canceled','rejected')
  ), p AS (
    SELECT p.receipt_id, max(p.for_party) AS fp, min(p.pay_date) AS d, string_agg(DISTINCT p.mode, ' + ') AS mode, sum(p.amount) AS amt, min(p.created_at) AS at
    FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL AND public.lwb_viha_is(p.party) GROUP BY p.receipt_id
  ), g AS MATERIALIZED (SELECT * FROM public.lwb_viha_margin_rows()
  ), h AS (
    SELECT g.receipt_id, sum(g.amount) AS amt FROM g WHERE g.receipt_id IS NOT NULL GROUP BY 1
  ), f AS (
    SELECT p.*, coalesce(h.amt, 0) AS held, round(p.amt - coalesce(h.amt, 0)
             - coalesce((SELECT sum(a.amount) FROM public.lwb_party_allocs a WHERE a.receipt_id = p.receipt_id AND a.cancelled_at IS NULL), 0), 2) AS free
    FROM p LEFT JOIN h ON h.receipt_id = p.receipt_id)
  SELECT jsonb_build_object('party', v_party, 'live', public.lwb_viha_live(),
    'parties', (SELECT coalesce(jsonb_agg(z ORDER BY (z->>'due')::numeric DESC), '[]'::jsonb) FROM (
      SELECT jsonb_build_object('party', b.grp, 'own', b.grp = v_party AND bool_and(b.billed_by IS DISTINCT FROM 'VIHA'), 'due', sum(greatest(b.due, 0) + b.mdue), 'bill_due', sum(greatest(b.due, 0)), 'margin_due', sum(b.mdue),
        'open', count(*) FILTER (WHERE greatest(b.due, 0) + b.mdue > 0.5),
        'rows', (jsonb_agg(jsonb_build_object('order_id', b.id, 'order_no', b.order_no, 'invoice_no', b.invoice_no, 'date', b.invoice_date, 'bill', b.amount, 'margin', b.mfull, 'amount', b.amount + b.mfull, 'bill_due', greatest(b.due, 0), 'margin_due', b.mdue, 'due', greatest(b.due, 0) + b.mdue,
          'paid', (SELECT coalesce(jsonb_agg(jsonb_build_object('date', y.d, 'mode', y.m, 'amount', y.a) ORDER BY y.d), '[]'::jsonb) FROM (
              SELECT f.d, f.mode AS m, sum(a.amount) AS a FROM (SELECT x.receipt_id, x.amount FROM public.lwb_party_allocs x WHERE x.order_id = b.id AND x.cancelled_at IS NULL
                UNION ALL SELECT g.receipt_id, g.amount FROM g WHERE g.order_id = b.id AND g.receipt_id IS NOT NULL AND g.kind <> 'PAID') a JOIN f ON f.receipt_id = a.receipt_id GROUP BY f.receipt_id, f.d, f.mode
              UNION ALL SELECT q.pay_date, q.mode, q.amount FROM public.lwb_tally_payments q WHERE q.order_id = b.id AND q.cancelled_at IS NULL
              UNION ALL SELECT (r.reported_at AT TIME ZONE 'Asia/Kolkata')::date, 'DRIVER', r.cash_reported FROM public.lwb_delivery_reports r
                WHERE r.order_id = b.id AND r.cash_reported > 0 AND coalesce(r.payment_status,'') <> 'REJECTED'
              UNION ALL SELECT n.note_date, n.kind || ' NOTE', CASE WHEN n.kind = 'CREDIT' THEN n.amount ELSE -n.amount END FROM public.lwb_tally_notes n
                WHERE n.order_id = b.id AND n.cancelled_at IS NULL) y)) ORDER BY b.invoice_date DESC, b.order_no DESC))) AS z
      FROM b GROUP BY b.grp) g),
    'due', (SELECT coalesce(sum(greatest(b.due, 0) + b.mdue), 0) FROM b), 'bill_due', (SELECT coalesce(sum(greatest(b.due, 0)), 0) FROM b),
    'margin_due', (SELECT coalesce(sum(b.mdue), 0) FROM b), 'claim', (SELECT coalesce(sum(g.amount), 0) FROM g),
    'brands', (SELECT coalesce(jsonb_agg(jsonb_build_object('company_id', y.co, 'name', (SELECT c.name FROM public.lwb_companies c WHERE c.id = y.co), 'claim', y.claim, 'held', y.held, 'margin_due', y.md)), '[]'::jsonb)
               FROM (SELECT z.co, sum(z.claim) AS claim, sum(z.held) AS held, sum(z.md) AS md FROM (
                       SELECT g.company_id AS co, g.amount AS claim, CASE WHEN g.receipt_id IS NOT NULL THEN g.amount ELSE 0 END AS held, 0 AS md FROM g
                       UNION ALL SELECT public.lwb_order_company(b.id), 0, 0, b.mdue FROM b WHERE b.mdue > 0) z GROUP BY z.co) y),
    'ledger', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', g.kind, 'at', g.made_at, 'amount', g.amount, 'order_no', o.order_no, 'party', o.party) ORDER BY g.id), '[]'::jsonb) FROM g LEFT JOIN o ON o.id = g.order_id),
    'advance', (SELECT coalesce(jsonb_agg(jsonb_build_object('for', a.fp, 'amount', a.s)), '[]'::jsonb) FROM (SELECT f.fp, sum(f.free) s FROM f GROUP BY f.fp HAVING sum(f.free) > 0.5) a),
    'opening', (SELECT coalesce(sum(ob.amount), 0) FROM public.lwb_party_opening_balances ob WHERE public.lwb_viha_is(ob.customer_name)),
    'to_bill', (SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'party', o.party, 'date', o.d, 'amount', n.net) ORDER BY o.d), '[]'::jsonb)
                FROM o CROSS JOIN LATERAL public.lwb_order_bill_numbers(o.id) n(gross, approved_return, pending_return, net)
                WHERE o.billed_by = 'VIHA' AND public.lwb_bill_qty_col(o.st) = 'loaded_qty' AND NOT EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id)),
    'unnamed', (SELECT coalesce(jsonb_agg(jsonb_build_object('receipt_id', f.receipt_id, 'date', f.d, 'mode', f.mode, 'amount', f.amt) ORDER BY f.d DESC), '[]'::jsonb)
                FROM f WHERE f.fp IS NULL AND v_since IS NOT NULL AND f.at >= v_since),
    'banks', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) ORDER BY k.name), '[]'::jsonb) FROM public.lwb_acc_banks k WHERE k.active),
    'names', (SELECT coalesce(jsonb_agg(btrim(c.customer_name) ORDER BY c.customer_name), '[]'::jsonb) FROM public.lwb_customer_master c WHERE c.billed_by = 'VIHA' AND c.is_active))
  INTO v;
  RETURN v;
END $function$;
CREATE UNIQUE INDEX lwb_customer_master_customer_code_key ON public.lwb_customer_master USING btree (customer_code);
CREATE UNIQUE INDEX lwb_customer_master_customer_no_key ON public.lwb_customer_master USING btree (customer_no);
CREATE UNIQUE INDEX lwb_customer_master_pkey ON public.lwb_customer_master USING btree (id);
CREATE UNIQUE INDEX lwb_customer_name_unique ON public.lwb_customer_master USING btree (lower(btrim(customer_name)));
CREATE INDEX lwb_customer_master_geo_pending_idx ON public.lwb_customer_master USING btree (geo_set_at DESC) WHERE (geo_status = 'PENDING'::text);
CREATE UNIQUE INDEX lwb_payment_followups_pkey ON public.lwb_payment_followups USING btree (id);
CREATE INDEX lwb_payment_followups_order_idx ON public.lwb_payment_followups USING btree (order_id, created_at DESC);
CREATE INDEX lwb_payment_followups_party_idx ON public.lwb_payment_followups USING btree (party, created_at DESC);
CREATE UNIQUE INDEX lwb_acc_shift_handovers_pkey ON public.lwb_acc_shift_handovers USING btree (id);
CREATE INDEX lwb_acc_shift_given_at ON public.lwb_acc_shift_handovers USING btree (given_at DESC);
CREATE UNIQUE INDEX lwb_acc_shift_batch_to ON public.lwb_acc_shift_handovers USING btree (batch_id, given_to);
CREATE INDEX lwb_acc_shift_pending ON public.lwb_acc_shift_handovers USING btree (status) WHERE (status = 'PENDING'::text);
CREATE UNIQUE INDEX lwb_payment_claims_pkey ON public.lwb_payment_claims USING btree (id);
CREATE UNIQUE INDEX lwb_payment_claims_utr_uidx ON public.lwb_payment_claims USING btree (utr) WHERE (status = ANY (ARRAY['PENDING'::text, 'CONFIRMED'::text]));
CREATE INDEX lwb_payment_claims_status_idx ON public.lwb_payment_claims USING btree (status, created_at);
CREATE UNIQUE INDEX lwb_driver_delivery_returns_pkey ON public.lwb_driver_delivery_returns USING btree (id);
CREATE INDEX lwb_driver_returns_order_idx ON public.lwb_driver_delivery_returns USING btree (order_id, created_at DESC);
CREATE INDEX lwb_ddr_count_open ON public.lwb_driver_delivery_returns USING btree (count_status) WHERE (count_status = ANY (ARRAY['WAITING'::text, 'SENT_BACK'::text]));
CREATE UNIQUE INDEX lwb_party_refunds_pkey ON public.lwb_party_refunds USING btree (id);
CREATE UNIQUE INDEX lwb_party_refunds_acc_entry_id_key ON public.lwb_party_refunds USING btree (acc_entry_id);
CREATE INDEX lwb_party_refunds_party_idx ON public.lwb_party_refunds USING btree (upper(btrim(party))) WHERE (cancelled_at IS NULL);
CREATE UNIQUE INDEX lwb_pay_hide_pkey ON public.lwb_pay_hide USING btree (id);
CREATE UNIQUE INDEX lwb_admin_po_settings_pkey ON public.lwb_admin_po_settings USING btree (id);
CREATE UNIQUE INDEX lwb_party_returns_pkey ON public.lwb_party_returns USING btree (id);
CREATE UNIQUE INDEX lwb_party_returns_return_no_key ON public.lwb_party_returns USING btree (return_no);
CREATE INDEX lwb_party_returns_date_idx ON public.lwb_party_returns USING btree (return_date DESC);
CREATE INDEX lwb_party_returns_order_idx ON public.lwb_party_returns USING btree (order_id) WHERE (cancelled_at IS NULL);
CREATE UNIQUE INDEX lwb_delivery_reports_order_id_key ON public.lwb_delivery_reports USING btree (order_id);
CREATE UNIQUE INDEX lwb_delivery_reports_pkey ON public.lwb_delivery_reports USING btree (id);
CREATE INDEX lwb_delivery_reports_driver_idx ON public.lwb_delivery_reports USING btree (driver_user_id, reported_at DESC);
CREATE UNIQUE INDEX sales_returns_pkey ON public.sales_returns USING btree (id);
CREATE INDEX idx_sales_returns_original_order ON public.sales_returns USING btree (original_order_id);
CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id);
CREATE INDEX lwb_orders_created_at_idx ON public.orders USING btree (created_at DESC);
CREATE INDEX lwb_orders_created_by_idx ON public.orders USING btree (created_by);
CREATE INDEX lwb_orders_order_date_idx ON public.orders USING btree (order_date);
CREATE INDEX lwb_orders_status_idx ON public.orders USING btree (status);
CREATE UNIQUE INDEX lwb_viha_settings_pkey ON public.lwb_viha_settings USING btree (id);
CREATE UNIQUE INDEX lwb_viha_margin_pkey ON public.lwb_viha_margin USING btree (id);
CREATE INDEX lwb_viha_margin_receipt ON public.lwb_viha_margin USING btree (receipt_id);
CREATE INDEX lwb_viha_margin_order ON public.lwb_viha_margin USING btree (order_id);
CREATE INDEX lwb_viha_margin_refund ON public.lwb_viha_margin USING btree (refund_id);
CREATE UNIQUE INDEX dispatch_assignments_pkey ON public.dispatch_assignments USING btree (id);
CREATE INDEX dispatch_assignments_trip_idx ON public.dispatch_assignments USING btree (trip_id) WHERE (trip_id IS NOT NULL);
CREATE INDEX lwb_dispatch_assignments_order_idx ON public.dispatch_assignments USING btree (order_id);
CREATE UNIQUE INDEX lwb_dispatch_assignments_order_unique ON public.dispatch_assignments USING btree (order_id);
CREATE UNIQUE INDEX lwb_acc_banks_pkey ON public.lwb_acc_banks USING btree (id);
CREATE UNIQUE INDEX lwb_acc_banks_name_uidx ON public.lwb_acc_banks USING btree (lower(btrim(name)));
CREATE UNIQUE INDEX lwb_acc_categories_pkey ON public.lwb_acc_categories USING btree (id);
CREATE UNIQUE INDEX lwb_acc_categories_name_uidx ON public.lwb_acc_categories USING btree (kind, lower(btrim(name)));
CREATE UNIQUE INDEX lwb_acc_day_close_pkey ON public.lwb_acc_day_close USING btree (id);
CREATE UNIQUE INDEX lwb_acc_day_close_date_uidx ON public.lwb_acc_day_close USING btree (close_date) WHERE (cancelled_at IS NULL);
CREATE UNIQUE INDEX lwb_acc_entries_pkey ON public.lwb_acc_entries USING btree (id);
CREATE INDEX lwb_acc_entries_date_idx ON public.lwb_acc_entries USING btree (entry_date);
CREATE INDEX lwb_acc_entries_vehicle_idx ON public.lwb_acc_entries USING btree (vehicle_id, entry_date) WHERE (vehicle_id IS NOT NULL);
CREATE UNIQUE INDEX lwb_acc_resets_pkey ON public.lwb_acc_resets USING btree (id);
CREATE UNIQUE INDEX lwb_acc_verify_pkey ON public.lwb_acc_verify USING btree (src, src_id);
CREATE UNIQUE INDEX lwb_bank_stmt_imports_pkey ON public.lwb_bank_stmt_imports USING btree (id);
CREATE UNIQUE INDEX lwb_bank_stmt_lines_pkey ON public.lwb_bank_stmt_lines USING btree (id);
CREATE UNIQUE INDEX lwb_bank_stmt_lines_fp_uidx ON public.lwb_bank_stmt_lines USING btree (bank_id, fp);
CREATE INDEX lwb_bank_stmt_lines_open_idx ON public.lwb_bank_stmt_lines USING btree (bank_id, status, txn_date);
CREATE UNIQUE INDEX lwb_bank_stmt_lines_link_uidx ON public.lwb_bank_stmt_lines USING btree (link_src, link_id) WHERE ((link_src IS NOT NULL) AND (status = ANY (ARRAY['MATCHED'::text, 'ASSIGNED'::text])) AND (how IS DISTINCT FROM 'PART'::text));
CREATE UNIQUE INDEX lwb_company_payments_pkey ON public.lwb_company_payments USING btree (id);
CREATE UNIQUE INDEX lwb_company_payments_acc_uq ON public.lwb_company_payments USING btree (acc_entry_id) WHERE (acc_entry_id IS NOT NULL);
CREATE INDEX lwb_company_payments_c_idx ON public.lwb_company_payments USING btree (company_id, pay_date);
CREATE UNIQUE INDEX lwb_company_targets_pkey ON public.lwb_company_targets USING btree (id);
CREATE UNIQUE INDEX lwb_company_targets_uidx ON public.lwb_company_targets USING btree (month, company_id, COALESCE(salesman_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE UNIQUE INDEX lwb_driver_delivery_return_items_pkey ON public.lwb_driver_delivery_return_items USING btree (id);
CREATE INDEX lwb_driver_return_lines_item_idx ON public.lwb_driver_delivery_return_items USING btree (order_item_id);
CREATE UNIQUE INDEX lwb_companies_pkey ON public.lwb_companies USING btree (id);
CREATE UNIQUE INDEX lwb_companies_name_uidx ON public.lwb_companies USING btree (upper(btrim(name)));
CREATE UNIQUE INDEX lwb_bank_payer_map_pkey ON public.lwb_bank_payer_map USING btree (pkey, party);
CREATE UNIQUE INDEX lwb_goods_inward_pkey ON public.lwb_goods_inward USING btree (id);
CREATE UNIQUE INDEX lwb_goods_inward_master_invoice_unique ON public.lwb_goods_inward USING btree (supplier_id, lower(btrim(invoice_no))) WHERE (supplier_id IS NOT NULL);
CREATE INDEX lwb_goods_inward_supplier_id_idx ON public.lwb_goods_inward USING btree (supplier_id);
CREATE UNIQUE INDEX lwb_goods_inward_supplier_invoice_unique ON public.lwb_goods_inward USING btree (lower(btrim(supplier_name)), lower(btrim(invoice_no)));
CREATE UNIQUE INDEX lwb_goods_inward_items_inward_id_line_no_key ON public.lwb_goods_inward_items USING btree (inward_id, line_no);
CREATE UNIQUE INDEX lwb_goods_inward_items_inward_id_sku_id_key ON public.lwb_goods_inward_items USING btree (inward_id, sku_id);
CREATE UNIQUE INDEX lwb_goods_inward_items_pkey ON public.lwb_goods_inward_items USING btree (id);
CREATE INDEX lwb_goods_inward_items_sku_idx ON public.lwb_goods_inward_items USING btree (sku_id);
CREATE UNIQUE INDEX lwb_internal_bills_internal_bill_no_key ON public.lwb_internal_bills USING btree (internal_bill_no);
CREATE UNIQUE INDEX lwb_internal_bills_order_unique ON public.lwb_internal_bills USING btree (order_id);
CREATE UNIQUE INDEX lwb_internal_bills_pkey ON public.lwb_internal_bills USING btree (id);
CREATE INDEX lwb_internal_bills_created_at_idx ON public.lwb_internal_bills USING btree (created_at DESC);
CREATE UNIQUE INDEX lwb_payment_collections_pkey ON public.lwb_payment_collections USING btree (id);
CREATE UNIQUE INDEX lwb_payment_collections_electronic_ref_uidx ON public.lwb_payment_collections USING btree (payment_mode, upper(btrim(reference_no))) WHERE ((reference_no IS NOT NULL) AND (btrim(reference_no) <> ''::text) AND (payment_mode = ANY (ARRAY['BANK'::text, 'UPI'::text, 'CHEQUE'::text])) AND (status <> 'REJECTED'::text));
CREATE INDEX lwb_payment_collections_internal_bill_idx ON public.lwb_payment_collections USING btree (internal_bill_id, status);
CREATE INDEX lwb_payment_collections_invoice_idx ON public.lwb_payment_collections USING btree (invoice_id, status);
CREATE INDEX lwb_payment_collections_status_date_idx ON public.lwb_payment_collections USING btree (status, submitted_at DESC);
CREATE UNIQUE INDEX tax_invoices_invoice_no_key ON public.tax_invoices USING btree (invoice_no);
CREATE UNIQUE INDEX tax_invoices_order_id_key ON public.tax_invoices USING btree (order_id);
CREATE UNIQUE INDEX tax_invoices_pkey ON public.tax_invoices USING btree (id);
CREATE UNIQUE INDEX sku_master_pkey ON public.sku_master USING btree (id);
CREATE UNIQUE INDEX sku_master_sku_name_key ON public.sku_master USING btree (sku_name);
CREATE INDEX lwb_sku_master_company_idx ON public.sku_master USING btree (company_id);
CREATE INDEX lwb_sku_master_key_idx ON public.sku_master USING btree (upper(btrim(sku_name)));
CREATE UNIQUE INDEX lwb_party_company_credit_pkey ON public.lwb_party_company_credit USING btree (party_key, company_id);
CREATE UNIQUE INDEX lwb_party_opening_balances_pkey ON public.lwb_party_opening_balances USING btree (id);
CREATE UNIQUE INDEX lwb_party_opening_balances_party_co_uidx ON public.lwb_party_opening_balances USING btree (upper(btrim(customer_name)), COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE UNIQUE INDEX lwb_party_return_items_pkey ON public.lwb_party_return_items USING btree (id);
CREATE INDEX lwb_party_return_items_item_idx ON public.lwb_party_return_items USING btree (order_item_id);
CREATE INDEX lwb_party_return_items_ret_idx ON public.lwb_party_return_items USING btree (return_id);
CREATE UNIQUE INDEX lwb_party_salesman_pkey ON public.lwb_party_salesman USING btree (customer_id);
CREATE INDEX lwb_party_salesman_sm_idx ON public.lwb_party_salesman USING btree (salesman_id);
CREATE UNIQUE INDEX lwb_party_allocs_pkey ON public.lwb_party_allocs USING btree (id);
CREATE INDEX lwb_party_allocs_order_idx ON public.lwb_party_allocs USING btree (order_id) WHERE (cancelled_at IS NULL);
CREATE INDEX lwb_party_allocs_receipt_idx ON public.lwb_party_allocs USING btree (receipt_id);
CREATE INDEX lwb_party_allocs_refund_idx ON public.lwb_party_allocs USING btree (refund_id) WHERE (refund_id IS NOT NULL);
CREATE UNIQUE INDEX lwb_acc_swaps_pkey ON public.lwb_acc_swaps USING btree (entry_id);
CREATE UNIQUE INDEX lwb_sku_alias_pkey ON public.lwb_sku_alias USING btree (alias_key);
CREATE INDEX lwb_sku_alias_sku_idx ON public.lwb_sku_alias USING btree (sku_id);
CREATE UNIQUE INDEX lwb_tally_party_map_pkey ON public.lwb_tally_party_map USING btree (tally_key);
CREATE UNIQUE INDEX lwb_salesmen_pkey ON public.lwb_salesmen USING btree (user_id);
CREATE UNIQUE INDEX lwb_tally_payments_pkey ON public.lwb_tally_payments USING btree (id);
CREATE INDEX lwb_tally_payments_company_idx ON public.lwb_tally_payments USING btree (company_id) WHERE (order_id IS NULL);
CREATE INDEX lwb_tally_payments_order_idx ON public.lwb_tally_payments USING btree (order_id);
CREATE INDEX lwb_tally_payments_party_idx ON public.lwb_tally_payments USING btree (party) WHERE (order_id IS NULL);
CREATE INDEX lwb_tally_payments_receipt_idx ON public.lwb_tally_payments USING btree (receipt_id);
CREATE UNIQUE INDEX lwb_tally_notes_pkey ON public.lwb_tally_notes USING btree (id);
CREATE INDEX lwb_tally_notes_order_idx ON public.lwb_tally_notes USING btree (order_id);
CREATE INDEX lwb_tally_notes_kasar_idx ON public.lwb_tally_notes USING btree (note_date) WHERE (is_kasar AND (cancelled_at IS NULL));
CREATE UNIQUE INDEX lwb_user_companies_pkey ON public.lwb_user_companies USING btree (user_id, company_id);
CREATE UNIQUE INDEX order_items_pkey ON public.order_items USING btree (id);
CREATE INDEX lwb_order_items_order_id_idx ON public.order_items USING btree (order_id);
CREATE UNIQUE INDEX user_profiles_pkey ON public.user_profiles USING btree (id);
CREATE UNIQUE INDEX lwb_tally_invoices_pkey ON public.lwb_tally_invoices USING btree (order_id);
CREATE INDEX lwb_tally_invoices_to_verify ON public.lwb_tally_invoices USING btree (order_id) WHERE (verify_needed AND (verified_at IS NULL));

-- LUXURY WRIST BRAND ERP — COMPANY ROI MONTH WISE, SHOWN APART IN PROFIT (4 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_party_rate_roi_setup.sql). Safe to run again. Nothing is dropped.
--
-- Mohit (4 Dec 2026): Gross Profit is worked out WITHOUT ROI (rate − landing before ROI). Company ROI is a line of its
-- own, only for the months the company really gave it: "+ Company ROI". Net Profit = Gross Profit + Company ROI − Expenses.
--   * lwb_company_roi_months(month, roi_per_case): Admin types the ROI ₹ / case the company gave for a month
--     (no row = not given that month).
--   * lwb_company_roi_get(p_from, p_to): Coca-Cola purchase cases (Goods Inward, by invoice / received date, SKUs not in a
--     "no ROI" category of the ROI setting) × that month's ROI ₹. Admin only.
--   * lwb_company_roi_set(p_month, p_roi): Admin; p_roi NULL = not given that month.
-- Only this new table is written. No order, bill, stock, ledger or Tally change.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_company_roi_months (
  month date PRIMARY KEY CHECK (month = date_trunc('month', month)::date),
  roi_per_case numeric(12,2) NOT NULL CHECK (roi_per_case >= 0 AND roi_per_case <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.lwb_company_roi_months ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_company_roi_months FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_company_roi_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles u WHERE u.id = auth.uid() AND u.active = true AND lower(btrim(u.role)) = 'admin');
$fn$;
REVOKE ALL ON FUNCTION public.lwb_company_roi_is_admin() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_company_roi_set(p_month date, p_roi numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_m date := date_trunc('month', p_month)::date;
BEGIN
  IF NOT public.lwb_company_roi_is_admin() THEN RAISE EXCEPTION 'Only Admin can set the company ROI.'; END IF;
  IF p_month IS NULL THEN RAISE EXCEPTION 'Pick the month.'; END IF;
  IF p_roi IS NULL THEN DELETE FROM public.lwb_company_roi_months WHERE month = v_m; RETURN; END IF;
  IF p_roi < 0 OR p_roi > 1000 THEN RAISE EXCEPTION 'Enter ROI ₹ per case (0 to 1000).'; END IF;
  INSERT INTO public.lwb_company_roi_months(month, roi_per_case, updated_by) VALUES (v_m, round(p_roi, 2), auth.uid())
  ON CONFLICT (month) DO UPDATE SET roi_per_case = EXCLUDED.roi_per_case, updated_at = now(), updated_by = auth.uid();
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_company_roi_set(date, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_company_roi_set(date, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_company_roi_get(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_skip text[]; v_coke uuid; v_rows jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.lwb_company_roi_is_admin() THEN RAISE EXCEPTION 'Only Admin can see the company ROI.'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION 'Pick the dates.'; END IF;
  SELECT coalesce(no_roi_categories, '{}') INTO v_skip FROM public.lwb_party_roi_settings WHERE id = 1;
  v_skip := coalesce(v_skip, '{}');
  SELECT c.id INTO v_coke FROM public.lwb_companies c WHERE c.name ILIKE 'coca%' ORDER BY c.name LIMIT 1;

  IF to_regclass('public.lwb_goods_inward_items') IS NOT NULL THEN
    WITH m AS (
      SELECT gs::date AS month FROM generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') gs
    ), buy AS (
      SELECT date_trunc('month', x.d)::date AS month, sum(x.cases) AS cases
      FROM (
        SELECT coalesce(nullif(gj->>'invoice_date', '')::date, nullif(gj->>'received_date', '')::date) AS d,
               coalesce(nullif(it->>'quantity_pcs', ''), nullif(it->>'total_pcs', ''), nullif(it->>'qty_pcs', ''), '0')::numeric
                 / greatest(coalesce(s.pcs_per_case, 1), 1) AS cases
        FROM public.lwb_goods_inward g
        CROSS JOIN LATERAL to_jsonb(g) gj
        JOIN public.lwb_goods_inward_items ii ON ii.inward_id = g.id
        CROSS JOIN LATERAL to_jsonb(ii) it
        LEFT JOIN public.sku_master s ON s.id::text = ii.sku_id::text
        WHERE NOT (coalesce(nullif(upper(btrim(s.category)), ''), 'NO CATEGORY') = ANY(v_skip))
          AND (v_coke IS NULL OR nullif(to_jsonb(s)->>'company_id', '') IS NULL OR (to_jsonb(s)->>'company_id')::uuid = v_coke)
      ) x
      WHERE x.d BETWEEN p_from AND p_to
      GROUP BY 1
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'roi', r.roi_per_case, 'cases', round(coalesce(b.cases, 0), 2),
             'amount', round(coalesce(b.cases, 0) * coalesce(r.roi_per_case, 0), 2)) ORDER BY m.month), '[]'::jsonb)
      INTO v_rows
    FROM m LEFT JOIN public.lwb_company_roi_months r ON r.month = m.month LEFT JOIN buy b ON b.month = m.month;
  ELSE
    SELECT coalesce(jsonb_agg(jsonb_build_object('month', gs::date, 'roi', r.roi_per_case, 'cases', 0, 'amount', 0) ORDER BY gs), '[]'::jsonb)
      INTO v_rows
    FROM generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') gs
    LEFT JOIN public.lwb_company_roi_months r ON r.month = gs::date;
  END IF;

  RETURN jsonb_build_object('coke_id', v_coke, 'months', v_rows,
    'amount', (SELECT coalesce(sum((x->>'amount')::numeric), 0) FROM jsonb_array_elements(v_rows) x),
    'unset', (SELECT count(*) FROM jsonb_array_elements(v_rows) x WHERE x->>'roi' IS NULL AND (x->>'cases')::numeric > 0));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_company_roi_get(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_company_roi_get(date, date) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

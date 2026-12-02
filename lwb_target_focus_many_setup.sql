-- LUXURY WRIST BRAND ERP — FOCUS PARTIES: MANY AT ONCE, FROM → TILL (Mohit, 2 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. Needs lwb_sales_targets_plan_setup.sql.
-- Only writes focus-party rows (lwb_target_focus). No order, bill, stock, payment or ledger row is changed.
--
-- Mohit: "each salesman gets 5 focus parties (more is OK, e.g. 8); they are followed up every day
-- for orders and reviewed every day." A Sales Head now picks several parties once and a From → Till
-- range; one row per party per day is made, so the daily review (done / not done) keeps working.

CREATE OR REPLACE FUNCTION public.lwb_target_focus_save_many(p_from date, p_to date, p_salesman uuid, p_parties text[], p_note text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text; v_n integer := 0; v_to date := coalesce(p_to, p_from); v_note text := nullif(btrim(coalesce(p_note,'')),'');
BEGIN
  SELECT lower(btrim(coalesce(x.role,''))) INTO v_role FROM public.user_profiles x WHERE x.id = auth.uid() AND x.active;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Admin or Sales Head required'; END IF;
  IF p_salesman IS NULL OR NOT EXISTS (SELECT 1 FROM public.lwb_target_scope() s WHERE s.user_id = p_salesman) THEN
    RAISE EXCEPTION 'This salesman is not in your team';
  END IF;
  IF p_from IS NULL OR coalesce(array_length(p_parties,1),0) = 0 THEN RAISE EXCEPTION 'Pick a day and at least one party'; END IF;
  IF v_to < p_from THEN RAISE EXCEPTION 'Till date cannot be before From date'; END IF;
  IF v_to - p_from > 62 THEN RAISE EXCEPTION 'Maximum 2 months at one time'; END IF;
  IF array_length(p_parties,1) > 30 THEN RAISE EXCEPTION 'Maximum 30 parties at one time'; END IF;

  INSERT INTO public.lwb_target_focus(focus_date, salesman_id, party_name, note, created_by)
  SELECT d::date, p_salesman, pty, v_note, auth.uid()
    FROM generate_series(p_from, v_to, interval '1 day') d
   CROSS JOIN (SELECT DISTINCT upper(btrim(x)) AS pty FROM unnest(p_parties) x WHERE nullif(btrim(x),'') IS NOT NULL) q
  ON CONFLICT (focus_date, salesman_id, upper(btrim(party_name))) DO UPDATE SET note = coalesce(excluded.note, public.lwb_target_focus.note);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_target_focus_save_many(date, date, uuid, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_target_focus_save_many(date, date, uuid, text[], text) TO authenticated;

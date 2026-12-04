-- LUXURY WRIST BRAND ERP — GRADE MEANING + WHICH GRADE A CASH SALE / NO-GRADE PARTY GETS (4 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_party_grade_setup.sql). Safe to run again. Nothing is dropped.
--
-- Mohit asked (4 Dec 2026): on Slab Rate, a meaning (description) for every grade (A+, A, B+, B, C+, C, Case sale)
-- that Admin fills in; and a mapping so a cash sale always counts as the CASE SALE grade. Admin gets one task to
-- fill the meanings.
--   * lwb_rate_slabs.auto_for: 'cash' = the grade of the Cash Sale party; 'nograde' = the grade of a party with no grade.
--   * lwb_rate_grade_pick: a party with no grade starts from that mapped grade (same ladder as a graded party).
--   * lwb_rate_grade_info_save(p): Admin / Sales Head save the meanings and the two mappings.
-- Only the slab list and one task row are written. No order, bill, stock, ledger or Tally change.

BEGIN;

ALTER TABLE public.lwb_rate_slabs ADD COLUMN IF NOT EXISTS auto_for text;
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lwb_rate_slabs_auto_for_chk') THEN
    ALTER TABLE public.lwb_rate_slabs ADD CONSTRAINT lwb_rate_slabs_auto_for_chk CHECK (auto_for IS NULL OR auto_for IN ('cash','nograde'));
  END IF;
END $do$;
CREATE UNIQUE INDEX IF NOT EXISTS lwb_rate_slabs_auto_for_uq ON public.lwb_rate_slabs(auto_for) WHERE auto_for IS NOT NULL;

-- First time only: a cash sale counts as the CASE SALE grade (when that grade exists and nothing is mapped yet).
UPDATE public.lwb_rate_slabs s SET auto_for = 'cash'
 WHERE s.kind = 'grade' AND upper(btrim(s.name)) IN ('CASE SALE','CASH SALE')
   AND NOT EXISTS (SELECT 1 FROM public.lwb_rate_slabs z WHERE z.auto_for = 'cash')
   AND s.code = (SELECT min(z.code) FROM public.lwb_rate_slabs z WHERE z.kind = 'grade' AND upper(btrim(z.name)) IN ('CASE SALE','CASH SALE'));

-- Grade ladder: from the party's grade (or the mapped grade for a cash sale / a party with no grade) down,
-- the first ON grade whose condition the order meets; none = the last grade.
CREATE OR REPLACE FUNCTION public.lwb_rate_grade_pick(p_party text, p_transport text, p_kg numeric, p_pallets numeric)
RETURNS public.lwb_rate_slabs LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_start public.lwb_rate_slabs%ROWTYPE; v public.lwb_rate_slabs%ROWTYPE; v_tp text := upper(btrim(split_part(coalesce(p_transport,''), '|', 1)));
  v_name text := upper(btrim(coalesce(p_party,''))); v_cash boolean;
BEGIN
  SELECT s.* INTO v_start FROM public.lwb_rate_slabs s
  WHERE s.kind = 'grade' AND s.code = (SELECT c.rate_slab_code FROM public.lwb_customer_master c
                                       WHERE c.rate_slab_code IS NOT NULL AND upper(btrim(c.customer_name)) = v_name
                                       ORDER BY c.rate_slab_at DESC NULLS LAST LIMIT 1);
  IF NOT FOUND AND v_name <> '' THEN
    v_cash := v_name ~ '^CASH\s+SALES?$' OR EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE c.is_cash_sale AND upper(btrim(c.customer_name)) = v_name);
    SELECT s.* INTO v_start FROM public.lwb_rate_slabs s
     WHERE s.kind = 'grade' AND s.active AND s.auto_for = CASE WHEN v_cash THEN 'cash' ELSE 'nograde' END;
  END IF;
  IF v_start.code IS NULL THEN RETURN NULL; END IF;
  SELECT s.* INTO v FROM public.lwb_rate_slabs s
  WHERE s.kind = 'grade' AND s.active AND (s.sort_no, s.code) >= (v_start.sort_no, v_start.code)
    AND (s.transport IS NULL OR v_tp = s.transport)
    AND (s.min_kg IS NULL OR coalesce(p_kg,0) >= s.min_kg)
    AND (s.below_kg IS NULL OR coalesce(p_kg,0) < s.below_kg)
    AND (s.min_pallets IS NULL OR coalesce(p_pallets,0) >= s.min_pallets)
  ORDER BY s.sort_no, s.code LIMIT 1;
  IF FOUND THEN RETURN v; END IF;
  SELECT s.* INTO v FROM public.lwb_rate_slabs s
  WHERE s.kind = 'grade' AND s.active AND (s.sort_no, s.code) >= (v_start.sort_no, v_start.code)
  ORDER BY s.sort_no DESC, s.code DESC LIMIT 1;
  RETURN v;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_grade_pick(text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;

-- Save grade meanings + mappings. p = {"notes":[{"code":"s5","note":"..."}], "cash":"s11"|null, "nograde":"s9"|null}
CREATE OR REPLACE FUNCTION public.lwb_rate_grade_info_save(p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v jsonb; k text;
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can change grade meanings.'; END IF;
  FOR v IN SELECT x FROM jsonb_array_elements(coalesce(p->'notes','[]'::jsonb)) x LOOP
    UPDATE public.lwb_rate_slabs s SET note = nullif(left(btrim(coalesce(v->>'note','')), 200), ''), updated_at = now(), updated_by = auth.uid()
     WHERE s.code = v->>'code' AND s.kind IN ('grade','focus') AND s.note IS DISTINCT FROM nullif(left(btrim(coalesce(v->>'note','')), 200), '');
  END LOOP;
  FOREACH k IN ARRAY ARRAY['cash','nograde'] LOOP
    IF p ? k THEN
      IF nullif(p->>k,'') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_rate_slabs s WHERE s.code = p->>k AND s.kind = 'grade') THEN
        RAISE EXCEPTION 'Pick a party grade for the % mapping.', CASE k WHEN 'cash' THEN 'cash sale' ELSE 'no-grade party' END;
      END IF;
      UPDATE public.lwb_rate_slabs SET auto_for = NULL WHERE auto_for = k AND code IS DISTINCT FROM nullif(p->>k,'');
      UPDATE public.lwb_rate_slabs SET auto_for = k WHERE code = nullif(p->>k,'');
    END IF;
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_grade_info_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_grade_info_save(jsonb) TO authenticated;

-- One task for every active Admin: write the meaning of each grade (once only, key GRADE_MEANING_SETUP).
DO $do$
DECLARE a record; v_id bigint; v_due date := (now() AT TIME ZONE 'Asia/Kolkata')::date + 1;
  v_title text := 'Write the meaning of each party grade (A+, A, B+, B, C+, C, Case sale)';
BEGIN
  IF to_regclass('public.lwb_tasks') IS NULL THEN RETURN; END IF;
  FOR a IN SELECT p.id, coalesce(nullif(btrim(p.full_name),''),'Admin') AS nm FROM public.user_profiles p
            WHERE p.active AND lower(btrim(p.role)) = 'admin' LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.auto_key = 'GRADE_MEANING_SETUP' AND t.assigned_to = a.id);
    INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
      assigned_by, assigned_by_name, assigned_by_role, auto_key)
    VALUES (nextval('public.lwb_task_batch_seq'), v_title,
      'हर ग्रेड का मतलब लिखें: A+ में क्या, A में क्या, B+, B, C+, C और Case sale में क्या। '
      || 'कैसे: Rate & Scheme → Slab Rate → "Grade meaning" दबाएँ → हर ग्रेड के सामने लिखें → Save। '
      || 'वहीं चुनें: Cash sale किस ग्रेड में गिने, और बिना ग्रेड वाली पार्टी किस ग्रेड में। '
      || 'लिंक: https://luxurywristbrand.com/rates.html#slab-rate' || chr(10) || chr(10)
      || 'Write what each grade means (A+, A, B+, B, C+, C, Case sale). Open Slab Rate → "Grade meaning", '
      || 'type each meaning and Save. Also pick the grade for a cash sale and for a party with no grade. '
      || 'https://luxurywristbrand.com/rates.html#slab-rate',
      v_due, 'URGENT', a.id, a.nm, 'admin', a.id, a.nm, 'admin', 'GRADE_MEANING_SETUP')
    RETURNING id INTO v_id;
    INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
    VALUES (a.id, left('New task: ' || v_title, 150),
      left('TSK-' || v_id || ' · ' || v_title || ' · Due ' || to_char(v_due,'DD Mon YYYY') || '. Open Slab Rate → Grade meaning.', 600), 'TASK_NEW');
  END LOOP;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

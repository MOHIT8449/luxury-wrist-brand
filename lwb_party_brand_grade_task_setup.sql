-- LUXURY WRIST BRAND ERP — URGENT TASK FOR SALES HEAD: BRAND + COCA-COLA GRADE OF EVERY PARTY (4 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_party_brands_setup.sql, lwb_party_slab_setup.sql, lwb_party_grade_setup.sql).
-- Safe to run again (one task per Sales Head only, key PARTY_BRAND_GRADE). Nothing is dropped.
--
-- Mohit (4 Dec 2026): give Sales Head an urgent task; for every party pick the brand: Rajnigandha, Coca-Cola or Both.
-- Coca-Cola or Both = the Coca-Cola grade is a must. Rajnigandha only = just save (Rajnigandha grade is decided later).
-- The task (tasks.html) shows the party list with these boxes right inside.
--   * lwb_party_brand_grade_list(): active parties (not the CASH SALE party) with brand + grade, for Admin / Sales Head.
--   * lwb_party_brand_grade_save(p_customer, p_brand 'COKE'|'RAJ'|'BOTH', p_grade): writes the party's brands, and the
--     grade through lwb_party_slab_set (same log as Party Master).
-- Only party brand / grade and one task row per Sales Head are written. No order, bill, stock, ledger or Tally change.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_party_brand_ids()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT jsonb_build_object(
    'coke', (SELECT c.id FROM public.lwb_companies c WHERE c.name ILIKE 'coca%' ORDER BY c.name LIMIT 1),
    'raj',  (SELECT c.id FROM public.lwb_companies c WHERE c.name ILIKE 'rajni%' ORDER BY c.name LIMIT 1));
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_brand_ids() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_brand_grade_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE b jsonb := public.lwb_party_brand_ids();
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head.'; END IF;
  RETURN jsonb_build_object(
    'grades', coalesce((SELECT jsonb_agg(jsonb_build_object('code', s.code, 'name', s.name, 'note', s.note) ORDER BY s.sort_no, s.code)
                          FROM public.lwb_rate_slabs s WHERE s.kind = 'grade' AND s.active), '[]'::jsonb),
    'parties', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.customer_name, 'city', c.city,
                  'coke', (b->>'coke')::uuid = ANY(coalesce(c.brand_ids, '{}')),
                  'raj', (b->>'raj')::uuid = ANY(coalesce(c.brand_ids, '{}')),
                  'grade', (SELECT s.code FROM public.lwb_rate_slabs s WHERE s.code = c.rate_slab_code AND s.kind = 'grade'))
                  ORDER BY c.customer_name)
               FROM public.lwb_customer_master c
              WHERE c.is_active AND NOT coalesce(c.is_cash_sale, false)
                AND nullif(to_jsonb(c)->>'merged_into', '') IS NULL), '[]'::jsonb));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_brand_grade_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_brand_grade_list() TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_brand_grade_save(p_customer uuid, p_brand text, p_grade text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE b jsonb := public.lwb_party_brand_ids(); v_brand text := upper(btrim(coalesce(p_brand,''))); v_ids uuid[] := '{}';
  v_grade text := nullif(btrim(coalesce(p_grade,'')), '');
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head.'; END IF;
  IF v_brand NOT IN ('COKE','RAJ','BOTH') THEN RAISE EXCEPTION 'Pick the brand: Coca-Cola, Rajnigandha or Both.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE c.id = p_customer) THEN RAISE EXCEPTION 'Party not found.'; END IF;
  IF v_brand IN ('COKE','BOTH') THEN
    IF b->>'coke' IS NULL THEN RAISE EXCEPTION 'Coca-Cola company not found.'; END IF;
    IF v_grade IS NULL OR NOT EXISTS (SELECT 1 FROM public.lwb_rate_slabs s WHERE s.code = v_grade AND s.kind = 'grade') THEN
      RAISE EXCEPTION 'Pick the Coca-Cola grade.';
    END IF;
    v_ids := v_ids || (b->>'coke')::uuid;
  END IF;
  IF v_brand IN ('RAJ','BOTH') THEN
    IF b->>'raj' IS NULL THEN RAISE EXCEPTION 'Rajnigandha company not found.'; END IF;
    v_ids := v_ids || (b->>'raj')::uuid;
  END IF;
  -- keep any other brand already on the party; set Coca-Cola / Rajnigandha as picked
  UPDATE public.lwb_customer_master c
     SET brand_ids = (SELECT array_agg(DISTINCT x) FROM unnest(
           array(SELECT y FROM unnest(coalesce(c.brand_ids, '{}')) y WHERE y IS DISTINCT FROM (b->>'coke')::uuid AND y IS DISTINCT FROM (b->>'raj')::uuid) || v_ids) x)
   WHERE c.id = p_customer;
  IF v_brand IN ('COKE','BOTH') THEN PERFORM public.lwb_party_slab_set(p_customer, v_grade); END IF;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_brand_grade_save(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_brand_grade_save(uuid, text, text) TO authenticated;

COMMIT;

-- One URGENT task for every active Sales Head.
DO $do$
DECLARE a record; v_id bigint; v_due date := (now() AT TIME ZONE 'Asia/Kolkata')::date + 1;
  v_by uuid; v_by_name text; v_title text := '🔥 URGENT: Set brand + Coca-Cola grade of every party';
BEGIN
  IF to_regclass('public.lwb_tasks') IS NULL THEN RETURN; END IF;
  SELECT p.id, coalesce(nullif(btrim(p.full_name),''),'Admin') INTO v_by, v_by_name FROM public.user_profiles p
   WHERE p.active AND lower(btrim(p.role)) = 'admin' ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  FOR a IN SELECT p.id, coalesce(nullif(btrim(p.full_name),''),'Sales Head') AS nm FROM public.user_profiles p
            WHERE p.active AND lower(btrim(p.role)) = 'manager' LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.auto_key = 'PARTY_BRAND_GRADE' AND t.assigned_to = a.id);
    INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
      assigned_by, assigned_by_name, assigned_by_role, auto_key)
    VALUES (nextval('public.lwb_task_batch_seq'), v_title,
      'हर पार्टी के लिए चुनें: Coca-Cola, Rajnigandha या Both (दोनों)। Coca-Cola या Both चुनें तो Coca-Cola का ग्रेड चुनना ज़रूरी है। '
      || 'सिर्फ़ Rajnigandha हो तो बस Save करें (Rajnigandha का ग्रेड बाद में तय होगा)। नीचे लिस्ट में ही चुनकर हर पार्टी पर Save दबाएँ।' || chr(10) || chr(10)
      || 'For every party pick the brand: Coca-Cola, Rajnigandha or Both. Coca-Cola or Both: the Coca-Cola grade is a must. '
      || 'Rajnigandha only: just Save. Use the list below in this task.',
      v_due, 'URGENT', a.id, a.nm, 'manager', coalesce(v_by, a.id), coalesce(v_by_name, a.nm), 'admin', 'PARTY_BRAND_GRADE')
    RETURNING id INTO v_id;
    INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
    VALUES (a.id, left('URGENT · New task: ' || v_title, 150),
      left('TSK-' || v_id || ' · ' || v_title || ' · Due ' || to_char(v_due,'DD Mon YYYY') || ' · by ' || coalesce(v_by_name,'Admin')
        || '. Open Tasks → this task and fill the list.', 600), 'TASK_NEW');
  END LOOP;
END
$do$;

NOTIFY pgrst, 'reload schema';

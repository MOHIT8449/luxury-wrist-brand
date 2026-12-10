-- LUXURY WRIST BRAND ERP — read-only check: why Admin Dashboard Expenses show "—" (10 Dec 2026).
-- Diagnostic branch only (never merged). Changes nothing: every step is rolled back.
-- Prints counts / timings / error text only (LWB-REPORT), never row data.
BEGIN;
DO $d$
DECLARE v_uid uuid; t0 timestamptz; r jsonb; v_ms numeric; v_to date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_from date;
  v_cfg text;
BEGIN
  v_from := v_to - 29;
  SELECT p.id INTO v_uid FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role))='admin'
   ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  RAISE NOTICE 'LWB-REPORT admin found: %', v_uid IS NOT NULL;
  RAISE NOTICE 'LWB-REPORT pay hidden: %', (SELECT public.lwb_pay_hidden());
  SELECT string_agg(array_to_string(r.rolconfig, ','), ' | ') INTO v_cfg FROM pg_roles r WHERE r.rolname IN ('authenticated','authenticator');
  RAISE NOTICE 'LWB-REPORT role config: %', coalesce(v_cfg,'none');
  RAISE NOTICE 'LWB-REPORT dashboard fn overloads: %', (SELECT count(*) FROM pg_proc WHERE proname='lwb_acc_dashboard');
  RAISE NOTICE 'LWB-REPORT entries OUT in range: %', (SELECT count(*) FROM public.lwb_acc_entries e WHERE e.kind='OUT' AND e.cancelled_at IS NULL AND e.entry_date BETWEEN v_from AND v_to);
  RAISE NOTICE 'LWB-REPORT banks: %', (SELECT count(*) FROM public.lwb_acc_banks);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
  RAISE NOTICE 'LWB-REPORT acc_user as admin: %', (SELECT public.lwb_acc_user());
  t0 := clock_timestamp();
  BEGIN
    r := public.lwb_acc_dashboard(v_from, v_to);
    v_ms := extract(epoch FROM clock_timestamp()-t0)*1000;
    RAISE NOTICE 'LWB-REPORT 30d OK ms=% lines=% banks=% size_kb=%', round(v_ms), jsonb_array_length(r->'lines'), jsonb_array_length(r->'banks'), round(length(r::text)/1024.0);
  EXCEPTION WHEN others THEN
    RAISE NOTICE 'LWB-REPORT 30d ERROR after ms=%: % (%)', round(extract(epoch FROM clock_timestamp()-t0)*1000), SQLERRM, SQLSTATE;
  END;
  t0 := clock_timestamp();
  BEGIN
    r := public.lwb_acc_dashboard(v_to, v_to);
    RAISE NOTICE 'LWB-REPORT 1d OK ms=% lines=%', round(extract(epoch FROM clock_timestamp()-t0)*1000), jsonb_array_length(r->'lines');
  EXCEPTION WHEN others THEN
    RAISE NOTICE 'LWB-REPORT 1d ERROR: % (%)', SQLERRM, SQLSTATE;
  END;
  t0 := clock_timestamp();
  BEGIN
    PERFORM count(*) FROM public.lwb_acc_lines();
    RAISE NOTICE 'LWB-REPORT acc_lines() ms=% rows=%', round(extract(epoch FROM clock_timestamp()-t0)*1000), (SELECT count(*) FROM public.lwb_acc_lines());
  EXCEPTION WHEN others THEN RAISE NOTICE 'LWB-REPORT acc_lines ERROR: %', SQLERRM;
  END;
END
$d$;
ROLLBACK;

-- Staff App Use board (Mohit, 16 Dec 2026).
-- Mohit: "आज कितने ड्राइवर हैं, कौन ड्राइवर ने ऐप यूज़ किया / नहीं किया, कौन क्या एक्टिविटी कर रहा है; 42 एम्प्लॉयज़ में
--         कितनों के पास ऐप चल रहा है, एक्टिव / इनएक्टिव; जिस ड्राइवर को असाइन करें उसके पास ऐप है या नहीं".
--
--   * People = every active Employee Master row (lwb_acc_staff) + every active login that is not an employee.
--     Login of an employee = its linked user_id, else an active login with the same 10-digit mobile, else the same name.
--   * App use comes from Supabase login sessions (auth.sessions): last seen = last token refresh (about hourly
--     while the app / site is open). "Android app" = a session made by the Android app (user agent Dalvik).
--   * Today's work = rows the person made today (IST): POs, deliveries, reached, trips, loading, cash, payments,
--     goods inward, market report, task updates, collections, returns, labour, gate duty.
--   * Driver "ready for a trip" = login with role Driver + signed in at least once + app seen in the last 2 days.
--     Waiting loads (loaded POs on his mobile, not delivered) and the open trip come from lwb_driver_trip_setup.sql.
--   * Admin only (lwb_is_admin). Read only, changes nothing. Safe to run again.
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_staff_app_board()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_now timestamptz := now();
  v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_from timestamptz := ((now() AT TIME ZONE 'Asia/Kolkata')::date)::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_people jsonb; v_track boolean := false;
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Admin permission required'; END IF;

  BEGIN v_track := coalesce((public.lwb_track_me() ->> 'paused')::boolean, true) = false; EXCEPTION WHEN OTHERS THEN v_track := false; END;

  WITH staff AS (
    SELECT s.id, s.name, s.mobile, s.emp_code, s.designation, coalesce(s.third_party, false) AS third_party,
      coalesce(
        (SELECT p.id FROM public.user_profiles p WHERE p.id = s.user_id AND p.active = true),
        (SELECT p.id FROM public.user_profiles p
          WHERE s.user_id IS NULL AND p.active = true AND public.lwb_driver_phone_matches(p.mobile, s.mobile)
            AND NOT EXISTS (SELECT 1 FROM public.lwb_acc_staff s2 WHERE s2.active AND s2.user_id = p.id)
          ORDER BY p.created_at LIMIT 1),
        (SELECT p.id FROM public.user_profiles p
          WHERE s.user_id IS NULL AND p.active = true AND upper(btrim(p.full_name)) = upper(btrim(s.name))
            AND NOT EXISTS (SELECT 1 FROM public.lwb_acc_staff s2 WHERE s2.active AND s2.user_id = p.id)
          ORDER BY p.created_at LIMIT 1)) AS user_id
    FROM public.lwb_acc_staff s WHERE s.active = true
  ),
  ppl AS (
    SELECT st.id AS staff_id, st.name, coalesce(nullif(btrim(st.mobile), ''), (SELECT p.mobile FROM public.user_profiles p WHERE p.id = st.user_id)) AS mobile, st.emp_code, st.designation, st.third_party, st.user_id FROM staff st
    UNION ALL
    SELECT NULL, p.full_name, p.mobile, NULL, NULL, false, p.id FROM public.user_profiles p
    WHERE p.active = true AND NOT EXISTS (SELECT 1 FROM staff st WHERE st.user_id = p.id)
  ),
  sess AS (
    SELECT s.user_id, max(coalesce(s.refreshed_at AT TIME ZONE 'UTC', s.updated_at, s.created_at)) AS last_seen,
      bool_or(coalesce(s.user_agent, '') ILIKE 'Dalvik%') AS android_app,
      max(coalesce(s.refreshed_at AT TIME ZONE 'UTC', s.updated_at, s.created_at)) FILTER (WHERE coalesce(s.user_agent, '') ILIKE 'Dalvik%') AS app_seen,
      count(*) AS sessions
    FROM auth.sessions s GROUP BY s.user_id
  ),
  ev AS (
    SELECT created_by AS uid, created_at AS at, 'PO बनाया' AS what FROM public.orders WHERE created_at >= v_from AND created_by IS NOT NULL
    UNION ALL SELECT driver_user_id, coalesce(reported_at, created_at), 'Delivery की' FROM public.lwb_delivery_reports WHERE coalesce(reported_at, created_at) >= v_from
    UNION ALL SELECT driver_id, at, 'पार्टी पर पहुँचा' FROM public.lwb_driver_reached WHERE at >= v_from
    UNION ALL SELECT driver_id, started_at, 'Trip शुरू की' FROM public.lwb_dtrip WHERE started_at >= v_from
    UNION ALL SELECT driver_id, closed_at, 'Godown वापस' FROM public.lwb_dtrip WHERE closed_at >= v_from
    UNION ALL SELECT assigned_by, assigned_at, 'Loading assign की' FROM public.dispatch_assignments WHERE assigned_at >= v_from
    UNION ALL SELECT loading_manager_id, loading_completed_at, 'Loading पूरी की' FROM public.dispatch_assignments WHERE loading_completed_at >= v_from
    UNION ALL SELECT created_by, created_at, 'Cash entry' FROM public.lwb_acc_entries WHERE created_at >= v_from
    UNION ALL SELECT created_by, created_at, 'Payment entry' FROM public.lwb_tally_payments WHERE created_at >= v_from
    UNION ALL SELECT created_by, created_at, 'Goods inward' FROM public.lwb_goods_inward WHERE created_at >= v_from
    UNION ALL SELECT created_by, created_at, 'Market report' FROM public.lwb_market_reports WHERE created_at >= v_from
    UNION ALL SELECT by_user, created_at, 'Task update' FROM public.lwb_task_updates WHERE created_at >= v_from
    UNION ALL SELECT submitted_by, created_at, 'Collection दी' FROM public.lwb_payment_collections WHERE created_at >= v_from
    UNION ALL SELECT created_by, created_at, 'Return entry' FROM public.lwb_party_returns WHERE created_at >= v_from
    UNION ALL SELECT created_by, created_at, 'Labour entry' FROM public.lwb_labour WHERE created_at >= v_from
    UNION ALL SELECT created_by, created_at, 'Gate duty' FROM public.lwb_gate_duty WHERE created_at >= v_from
  ),
  evu AS (
    SELECT e.uid, count(*) AS n, max(e.at) AS last_at,
      (array_agg(e.what ORDER BY e.at DESC))[1] AS last_what,
      (SELECT jsonb_object_agg(w, c) FROM (SELECT e2.what AS w, count(*) AS c FROM ev e2 WHERE e2.uid = e.uid GROUP BY e2.what) z) AS kinds
    FROM ev e WHERE e.uid IS NOT NULL GROUP BY e.uid
  ),
  rows AS (
    SELECT x.*, p.role, p.full_name AS login_name, au.last_sign_in_at, au.created_at AS login_made,
      se.last_seen, coalesce(se.android_app, false) AS android_app, se.app_seen, coalesce(se.sessions, 0) AS sessions,
      EXISTS (SELECT 1 FROM public.lwb_push_subscriptions ps WHERE ps.user_id = x.user_id) AS push_on,
      EXISTS (SELECT 1 FROM public.lwb_pw_reset_codes r WHERE r.user_id = x.user_id AND r.code_hash IS NOT NULL AND r.expires_at > v_now) AS code_given,
      loc.updated_at AS loc_at,
      evu.n AS today_n, evu.last_at AS today_last_at, evu.last_what AS today_last_what, evu.kinds AS today_kinds,
      CASE
        WHEN lower(coalesce(p.role, '')) = 'driver' OR upper(coalesce(x.designation, '')) = 'DRIVER' THEN 'driver'
        WHEN lower(coalesce(p.role, '')) = 'sales' OR upper(coalesce(x.designation, '')) LIKE 'SALES%' THEN 'sales'
        WHEN lower(coalesce(p.role, '')) IN ('warehouse', 'transport') OR upper(coalesce(x.designation, '')) IN ('GODOWN MANAGER', 'SUPERVISOR') THEN 'godown'
        WHEN upper(coalesce(x.designation, '')) IN ('LOADER', 'GODOWN HELPER') AND x.user_id IS NULL THEN 'loader'
        ELSE 'office'
      END AS grp
    FROM ppl x
    LEFT JOIN public.user_profiles p ON p.id = x.user_id
    LEFT JOIN auth.users au ON au.id = x.user_id
    LEFT JOIN sess se ON se.user_id = x.user_id
    LEFT JOIN public.lwb_staff_location loc ON loc.user_id = x.user_id
    LEFT JOIN evu ON evu.uid = x.user_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'staff_id', r.staff_id, 'name', coalesce(nullif(btrim(r.name), ''), r.login_name, r.mobile), 'mobile', r.mobile,
      'emp_code', r.emp_code, 'designation', r.designation, 'third_party', r.third_party, 'grp', r.grp,
      'user_id', r.user_id, 'role', lower(r.role), 'last_sign_in_at', r.last_sign_in_at, 'login_made', r.login_made,
      'last_seen', coalesce(r.last_seen, r.last_sign_in_at), 'android_app', r.android_app, 'app_seen', r.app_seen,
      'sessions', r.sessions, 'push_on', r.push_on, 'code_given', r.code_given, 'loc_at', r.loc_at,
      'today_n', coalesce(r.today_n, 0), 'today_last_at', r.today_last_at, 'today_last_what', r.today_last_what,
      'today_kinds', coalesce(r.today_kinds, '{}'::jsonb),
      'status', CASE
        WHEN r.user_id IS NULL THEN 'NO_LOGIN'
        WHEN r.last_sign_in_at IS NULL THEN 'NEVER'
        WHEN coalesce(r.last_seen, r.last_sign_in_at) >= v_now - interval '75 minutes' THEN 'ONLINE'
        WHEN coalesce(r.last_seen, r.last_sign_in_at) >= v_from OR coalesce(r.today_n, 0) > 0 THEN 'TODAY'
        WHEN coalesce(r.last_seen, r.last_sign_in_at) >= v_now - interval '7 days' THEN 'IDLE'
        ELSE 'INACTIVE' END,
      'driver', CASE WHEN r.grp = 'driver' THEN (
        SELECT jsonb_build_object(
          'loads', (SELECT count(*) FROM public.lwb_dtrip_pending(r.mobile)),
          'vehicle', (SELECT vd.vehicle_no FROM public.lwb_vehicle_driver vd
                       WHERE public.lwb_driver_phone_matches(r.mobile, vd.driver_mobile) ORDER BY vd.updated_at DESC NULLS LAST LIMIT 1),
          'today_loads', (SELECT count(DISTINCT a.order_id) FROM public.dispatch_assignments a
                           WHERE public.lwb_driver_phone_matches(r.mobile, a.driver_mobile)
                             AND coalesce(a.loading_completed_at, a.assigned_at, a.created_at) >= v_from),
          'delivered_today', (SELECT count(*) FROM public.lwb_delivery_reports d
                               WHERE d.driver_user_id = r.user_id AND coalesce(d.reported_at, d.created_at) >= v_from),
          'trip', (SELECT jsonb_build_object('id', t.id, 'status', t.status, 'stops', coalesce(array_length(t.stops, 1), 0),
                            'started_at', t.started_at, 'vehicle_no', t.vehicle_no)
                   FROM public.lwb_dtrip t WHERE r.user_id IS NOT NULL AND t.driver_id = r.user_id
                     AND (t.status IN ('READY', 'STARTED', 'RETURNING') OR t.day = v_day) AND t.status <> 'CANCELLED'
                   ORDER BY (t.status IN ('READY', 'STARTED', 'RETURNING')) DESC, t.id DESC LIMIT 1),
          'ready', (r.user_id IS NOT NULL AND lower(coalesce(r.role, '')) = 'driver' AND r.last_sign_in_at IS NOT NULL
                    AND coalesce(r.last_seen, r.last_sign_in_at) >= v_now - interval '2 days'),
          'why', CASE
            WHEN r.user_id IS NULL THEN 'Login ID नहीं बनी'
            WHEN lower(coalesce(r.role, '')) <> 'driver' THEN 'Login का role Driver नहीं (' || coalesce(r.role, '-') || ')'
            WHEN r.last_sign_in_at IS NULL THEN 'App में कभी login नहीं किया'
            WHEN coalesce(r.last_seen, r.last_sign_in_at) < v_now - interval '2 days' THEN '2 दिन से app नहीं खोला'
            ELSE NULL END)
      ) END)
      ORDER BY CASE r.grp WHEN 'driver' THEN 0 WHEN 'sales' THEN 1 WHEN 'godown' THEN 2 WHEN 'office' THEN 3 ELSE 4 END,
               coalesce(r.last_seen, r.last_sign_in_at) DESC NULLS LAST, r.name), '[]'::jsonb)
  INTO v_people FROM rows r;

  RETURN jsonb_build_object('now', v_now, 'day', v_day, 'tracking_on', v_track, 'people', v_people);
END $fn$;

REVOKE ALL ON FUNCTION public.lwb_staff_app_board() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_staff_app_board() TO authenticated;

COMMIT;

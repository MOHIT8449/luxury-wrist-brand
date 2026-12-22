-- LUXURY WRIST BRAND ERP — TASK DETAIL: WHICH PARTIES ARE PENDING, WHO HAS DONE (Mohit, voice, 22 Dec 2026)
--
-- Mohit: opening a task must show which parties are pending, how many, who has done theirs and who has not. A Sales Head
-- is responsible for the tasks of the whole team.
--
-- lwb_task_work(kind): read-only. Kinds = the auto_key of the party tasks: PARTY_SHOP, PARTY_OWNER_PAN, PARTY_MOBILE,
-- PARTY_DUP. No kind = the numbers of every kind, person by person (cards on Tasks); one kind = also its party list.
--   * Pending is decided only by the functions that make and close these tasks (lwb_party_shop_base, lwb_party_owner_base,
--     lwb_party_mobile_base, lwb_party_dup_base), so a changed rule there is followed here by itself.
--   * Admin / Sales Head: every party. Salesman: only his own. Everyone else: nothing.
--   * PARTY_DUP has no "done" list: a party without a double number was never part of it (total is null).
--
-- Run after lwb_party_shop_task_setup.sql, lwb_party_owner_pan_task_setup.sql and lwb_party_mobile_daily_setup.sql.
-- Safe to run again. Changes no data.
SET lock_timeout = '20s';
BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_task_work(p_kind text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_all boolean := v_role IN ('admin', 'manager');
  v_out jsonb;
BEGIN
  IF v_role NOT IN ('admin', 'manager', 'sales', 'salesman') THEN RETURN jsonb_build_object('people', '[]'::jsonb, 'items', '[]'::jsonb); END IF;
  WITH m AS MATERIALIZED (   -- every party a task can be about, with its active salesman
    SELECT c.id, c.customer_name::text AS name, c.area::text AS area, c.city::text AS city, c.mobile::text AS mobile,
      p.id AS owner_id, coalesce(nullif(btrim(p.full_name), ''), 'Salesman') AS owner_name
    FROM public.lwb_customer_master c
    LEFT JOIN public.lwb_party_salesman a ON a.customer_id = c.id
    LEFT JOIN public.user_profiles p ON p.id = a.salesman_id AND p.active = true AND lower(btrim(p.role)) IN ('sales', 'salesman')
    WHERE coalesce(c.is_active, true) AND c.merged_into IS NULL
  ), w AS (
    SELECT 'PARTY_SHOP'::text AS kind, b.customer_id AS id, b.owner_id, NOT (b.need_loc OR b.need_photo) AS done, false AS open_only,
      array_remove(ARRAY[CASE WHEN b.need_loc THEN 'No location' END, CASE WHEN b.need_photo THEN 'No photo' END], NULL) AS miss,
      f.filled_at AS at, f.filled_by AS by_id, NULL::text AS by_name
    FROM public.lwb_party_shop_base() b
    LEFT JOIN LATERAL (SELECT x.filled_at, x.filled_by FROM public.lwb_party_shop_fills x WHERE x.customer_id = b.customer_id ORDER BY x.id DESC LIMIT 1) f ON true
    WHERE p_kind IS NULL OR p_kind = 'PARTY_SHOP'
    UNION ALL
    SELECT 'PARTY_OWNER_PAN', m.id, m.owner_id, b.customer_id IS NULL, false,
      CASE WHEN nullif(btrim(coalesce(b.contact_person, '')), '') IS NOT NULL AND coalesce(nullif(btrim(b.pan), ''), nullif(btrim(b.gstin), '')) IS NOT NULL THEN ARRAY['Owner name to check']
        ELSE array_remove(ARRAY[CASE WHEN nullif(btrim(coalesce(b.contact_person, '')), '') IS NULL THEN 'No owner name' END,
          CASE WHEN coalesce(nullif(btrim(b.pan), ''), nullif(btrim(b.gstin), '')) IS NULL THEN 'No GST / PAN' END], NULL) END,
      f.filled_at, NULL::uuid, f.filled_by_name::text
    FROM m
    LEFT JOIN public.lwb_party_owner_base() b ON b.customer_id = m.id
    LEFT JOIN LATERAL (SELECT x.filled_at, x.filled_by_name FROM public.lwb_party_owner_fills x WHERE x.customer_id = m.id ORDER BY x.filled_at DESC LIMIT 1) f ON true
    WHERE p_kind IS NULL OR p_kind = 'PARTY_OWNER_PAN'
    UNION ALL
    SELECT 'PARTY_MOBILE', m.id, m.owner_id, b.customer_id IS NULL, false, ARRAY['No mobile number'], f.filled_at, NULL::uuid, f.filled_by_name::text
    FROM m
    LEFT JOIN public.lwb_party_mobile_base() b ON b.customer_id = m.id
    LEFT JOIN LATERAL (SELECT x.filled_at, x.filled_by_name FROM public.lwb_party_mobile_fills x WHERE x.customer_id = m.id ORDER BY x.filled_at DESC LIMIT 1) f ON true
    WHERE p_kind IS NULL OR p_kind = 'PARTY_MOBILE'
    UNION ALL
    SELECT 'PARTY_DUP', b.customer_id, b.owner_id, false, true, ARRAY['Same number as ' || coalesce(b.same_as, 'another party')], NULL::timestamptz, NULL::uuid, NULL::text
    FROM public.lwb_party_dup_base() b
    WHERE p_kind IS NULL OR p_kind = 'PARTY_DUP'
  ), v AS MATERIALIZED (SELECT w.* FROM w WHERE v_all OR w.owner_id = auth.uid()
  ), n AS (
    SELECT v.kind, v.owner_id, CASE WHEN bool_or(v.open_only) THEN NULL ELSE count(*) END AS total, count(*) FILTER (WHERE NOT v.done) AS pending,
      count(*) FILTER (WHERE v.done AND (v.at AT TIME ZONE 'Asia/Kolkata')::date = public.lwb_task_today()) AS today
    FROM v GROUP BY 1, 2
  )
  SELECT jsonb_build_object(
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object('kind', n.kind, 'id', n.owner_id, 'name', nullif(btrim(coalesce(p.full_name, '')), ''), 'role', lower(btrim(p.role)),
        'head_id', CASE WHEN lower(btrim(p.role)) = 'manager' THEN p.id ELSE h.id END, 'head_name', CASE WHEN lower(btrim(p.role)) = 'manager' THEN p.full_name ELSE h.full_name END,
        'total', n.total, 'pending', n.pending, 'today', n.today) ORDER BY n.kind, n.pending DESC, p.full_name)
      FROM n LEFT JOIN public.user_profiles p ON p.id = n.owner_id
      LEFT JOIN public.lwb_salesmen s ON s.user_id = n.owner_id LEFT JOIN public.user_profiles h ON h.id = s.head_id AND h.active = true), '[]'::jsonb),
    'items', CASE WHEN p_kind IS NULL THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'name', c.customer_name, 'area', coalesce(nullif(btrim(c.area), ''), c.city),
        'mobile', c.mobile, 'owner_id', v.owner_id, 'done', v.done, 'miss', CASE WHEN v.done THEN NULL ELSE to_jsonb(v.miss) END,
        'at', CASE WHEN v.done THEN v.at END, 'by', CASE WHEN v.done THEN coalesce(v.by_name, u.full_name) END) ORDER BY v.done, v.at DESC NULLS LAST, c.customer_name)
      FROM v JOIN public.lwb_customer_master c ON c.id = v.id LEFT JOIN public.user_profiles u ON u.id = v.by_id), '[]'::jsonb) END)
  INTO v_out;
  RETURN v_out;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_task_work(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_task_work(text) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

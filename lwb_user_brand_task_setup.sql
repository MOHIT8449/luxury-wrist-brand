-- LUXURY WRIST BRAND ERP — BRAND OF EVERY STAFF LOGIN (Accounts, Cashier, Sales Head, Salesman) + ADMIN TASK (6 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_company_brand_setup.sql). Safe to run again. Nothing is dropped.
--
-- Mohit (6 Dec 2026): give Admin a task with a filter; for every Accounts / Cashier / Sales Head / Salesman login pick
-- Coca-Cola, Rajnigandha or Both. After that each person sees only their brand(s): one brand = no brand picker on top.
--   * lwb_user_brand_set: which logins Admin has already set (so "Both" = all brands also counts as done).
--   * lwb_set_user_companies(user, ids): now also takes Accounts / Cashier logins (Admin only) and marks the login as set.
--     Sales Head may still set his own salesmen (unchanged). Empty / every brand = all brands (old rule).
--   * lwb_my_brands(): brands of the signed-in login for every role except Admin / Godown / Driver / Transport (NULL = all).
--     Pages use it to limit the brand picker and lists. Sales Head / Salesman are also limited in the database
--     (lwb_my_companies, unchanged); Accounts / Cashier are limited on the pages only (cash, bank and day book stay shared).
--   * lwb_user_brand_list(): Admin only, every active login with role, brands and set flag, for the task box.
--   * One URGENT task (auto_key USER_BRANDS) for the main Admin.
-- NOTE: re-running lwb_company_brand_setup.sql puts back the old lwb_set_user_companies (Sales Head / Salesman only);
-- run this file again after it.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_user_brand_set (
  user_id uuid PRIMARY KEY,
  saved_at timestamptz NOT NULL DEFAULT now(),
  saved_by uuid
);
ALTER TABLE public.lwb_user_brand_set ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_user_brand_set FROM PUBLIC, anon, authenticated;

-- Roles whose brands can be set.
CREATE OR REPLACE FUNCTION public.lwb_brand_roles()
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT ARRAY['manager','sales','salesman','accounts','cashier']::text[] $fn$;

-- Admin: any Sales Head / Salesman / Accounts / Cashier. Sales Head: salesmen only, within his own companies.
CREATE OR REPLACE FUNCTION public.lwb_set_user_companies(p_user_id uuid, p_company_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_me text := coalesce(public.lwb_company_user_role(),''); v_role text; v_my uuid[] := public.lwb_my_companies(); v_n integer;
  v_ids uuid[] := ARRAY(SELECT DISTINCT c.id FROM public.lwb_companies c WHERE c.id = ANY(coalesce(p_company_ids,'{}')));
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = p_user_id;
  IF v_role IS NULL OR NOT (v_role = ANY(public.lwb_brand_roles())) THEN
    RAISE EXCEPTION 'Brands can be set only for Accounts, Cashier, Sales Head or Salesman';
  END IF;
  IF v_me = 'admin' THEN NULL;
  ELSIF v_me = 'manager' THEN
    IF v_role NOT IN ('sales','salesman') THEN RAISE EXCEPTION 'Only Admin can set this login''s brands'; END IF;
    IF v_my IS NOT NULL AND (cardinality(v_ids) = 0 OR NOT (v_ids <@ v_my)) THEN
      RAISE EXCEPTION 'You can give only your own companies';
    END IF;
    IF v_my IS NOT NULL AND EXISTS (SELECT 1 FROM public.lwb_user_companies u WHERE u.user_id = p_user_id AND NOT (u.company_id = ANY(v_my))) THEN
      RAISE EXCEPTION 'This salesman also has another company; ask Admin';
    END IF;
  ELSE RAISE EXCEPTION 'Admin or Sales Head required';
  END IF;
  -- Every active brand ticked = all brands (stored as none, so a brand added later is seen too).
  IF cardinality(v_ids) > 0 AND NOT EXISTS (SELECT 1 FROM public.lwb_companies c WHERE coalesce(c.active, true) AND NOT (c.id = ANY(v_ids))) THEN
    v_ids := '{}';
  END IF;
  DELETE FROM public.lwb_user_companies WHERE user_id = p_user_id;
  INSERT INTO public.lwb_user_companies(user_id, company_id, updated_by)
  SELECT p_user_id, x, auth.uid() FROM unnest(v_ids) x;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  INSERT INTO public.lwb_user_brand_set(user_id, saved_at, saved_by) VALUES (p_user_id, now(), auth.uid())
  ON CONFLICT (user_id) DO UPDATE SET saved_at = excluded.saved_at, saved_by = excluded.saved_by;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_set_user_companies(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_set_user_companies(uuid, uuid[]) TO authenticated;

-- Brands of the signed-in login (any brand role); NULL = all brands.
CREATE OR REPLACE FUNCTION public.lwb_my_brands()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN lower(btrim(coalesce(p.role,''))) = ANY(public.lwb_brand_roles())
              THEN (SELECT array_agg(u.company_id ORDER BY u.company_id) FROM public.lwb_user_companies u WHERE u.user_id = p.id)
         END
  FROM public.user_profiles p WHERE p.id = auth.uid();
$fn$;
REVOKE ALL ON FUNCTION public.lwb_my_brands() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_my_brands() TO authenticated;

-- Admin: every active login with its role, brands (empty = all) and whether Admin has set it.
CREATE OR REPLACE FUNCTION public.lwb_user_brand_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF coalesce(public.lwb_company_user_role(),'') <> 'admin' THEN RAISE EXCEPTION 'Only Admin.'; END IF;
  RETURN jsonb_build_object(
    'companies', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color) ORDER BY c.sort_no, c.name)
                             FROM public.lwb_companies c WHERE coalesce(c.active, true)), '[]'::jsonb),
    'users', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name),''), 'No name'),
                 'role', lower(btrim(p.role)),
                 'ids', coalesce((SELECT jsonb_agg(u.company_id) FROM public.lwb_user_companies u WHERE u.user_id = p.id), '[]'::jsonb),
                 'set', EXISTS (SELECT 1 FROM public.lwb_user_brand_set s WHERE s.user_id = p.id)
                        OR EXISTS (SELECT 1 FROM public.lwb_user_companies u WHERE u.user_id = p.id))
                 ORDER BY array_position(ARRAY['admin','accounts','cashier','manager','sales','salesman'], lower(btrim(p.role))), p.full_name)
               FROM public.user_profiles p
              WHERE p.active AND lower(btrim(p.role)) IN ('admin','manager','sales','salesman','accounts','cashier')), '[]'::jsonb));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_user_brand_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_user_brand_list() TO authenticated;

COMMIT;

-- One URGENT task for the main Admin (Mohit first).
DO $do$
DECLARE v_id bigint; v_due date := (now() AT TIME ZONE 'Asia/Kolkata')::date + 1; v_by uuid; v_by_name text;
  v_title text := '🔥 URGENT: Set the brand of every staff login (Coca-Cola / Rajnigandha / Both)';
BEGIN
  IF to_regclass('public.lwb_tasks') IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.auto_key = 'USER_BRANDS') THEN RETURN; END IF;
  SELECT p.id, coalesce(nullif(btrim(p.full_name),''),'Admin') INTO v_by, v_by_name FROM public.user_profiles p
   WHERE p.active AND lower(btrim(p.role)) = 'admin' ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_by IS NULL THEN RETURN; END IF;
  INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
    assigned_by, assigned_by_name, assigned_by_role, auto_key)
  VALUES (nextval('public.lwb_task_batch_seq'), v_title,
    'हर Accounts, Cashier, Sales Head और Salesman के लिए चुनें: Coca-Cola, Rajnigandha या Both (दोनों)। ऊपर Role और Brand से filter करें। '
    || 'एक ब्रांड वाले को सिर्फ़ वही ब्रांड दिखेगा, ऊपर ब्रांड चुनने का बटन नहीं आएगा। Admin को हमेशा सभी ब्रांड दिखते हैं।' || chr(10) || chr(10)
    || 'For every Accounts, Cashier, Sales Head and Salesman login pick Coca-Cola, Rajnigandha or Both. Filter by role and brand above the list. '
    || 'One brand = they see only that brand, no brand picker. Admin always sees every brand.',
    v_due, 'URGENT', v_by, v_by_name, 'admin', v_by, v_by_name, 'admin', 'USER_BRANDS')
  RETURNING id INTO v_id;
  INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
  VALUES (v_by, left('URGENT · New task: ' || v_title, 150),
    left('TSK-' || v_id || ' · ' || v_title || ' · Due ' || to_char(v_due,'DD Mon YYYY') || '. Open Tasks → this task and fill the list.', 600), 'TASK_NEW');
END
$do$;

NOTIFY pgrst, 'reload schema';

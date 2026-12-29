-- LUXURY WRIST BRAND ERP — Accounts adds a new SKU; Admin and Sales Head press OK (Mohit, 29 Dec 2026)
--
--   * Accounts may ADD a SKU in SKU Master. Changing or deleting a saved SKU stays with Admin / Sales Head as before.
--   * Accounts' new SKU joins its rate pack like everybody's (lwb_link_rate_skus): only a SKU this login added in the
--     last day, only when it has no pack yet. Accounts reads pack names only (lwb_sku_pack_names), never landing or rates.
--   * Every new SKU, whoever adds it (form, bulk add, Excel): each active Admin and Sales Head gets a SKU_NEW bell and
--     one row in lwb_sku_new_ok. The person who added it needs no OK. OK = "I have seen it"; the SKU works at once
--     and never waits for it. "Mark all read" in the bell is not an OK.
--
-- Run after lwb_core_table_write_rules.sql (it sets the insert rule to Admin / Sales Head: do not re-run it after this
-- file) and the rate pack setup. SKUs saved before this file are not asked. No SKU, rate, stock or PO is changed.
-- Safe to run again.

BEGIN;
SET LOCAL lock_timeout = '15s';

-- 1. Who added which SKU, and who has to say OK.
CREATE TABLE IF NOT EXISTS public.lwb_sku_new (
  sku_id uuid PRIMARY KEY REFERENCES public.sku_master(id) ON DELETE CASCADE,
  added_by uuid,
  added_by_name text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_sku_new_at_idx ON public.lwb_sku_new (added_at DESC);
CREATE TABLE IF NOT EXISTS public.lwb_sku_new_ok (
  sku_id uuid NOT NULL REFERENCES public.lwb_sku_new(sku_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  ok_at timestamptz,
  PRIMARY KEY (sku_id, user_id)
);
CREATE INDEX IF NOT EXISTS lwb_sku_new_ok_wait_idx ON public.lwb_sku_new_ok (user_id) WHERE ok_at IS NULL;
ALTER TABLE public.lwb_sku_new ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_sku_new_ok ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_sku_new, public.lwb_sku_new_ok FROM PUBLIC, anon, authenticated;

-- 2. Accounts may add. Update and delete rules are not touched.
DROP POLICY IF EXISTS lwb_write_role_insert ON public.sku_master;
CREATE POLICY lwb_write_role_insert ON public.sku_master AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.lwb_role_in(ARRAY['admin','manager','accounts']));

-- 3. New SKU -> rows to OK + bell.
CREATE OR REPLACE FUNCTION public.lwb_sku_new_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_name text;
  v_brand text;
  v_n integer;
  v_bell uuid;
  r record;
BEGIN
  SELECT nullif(btrim(p.full_name), '') INTO v_name FROM public.user_profiles p WHERE p.id = auth.uid();
  INSERT INTO public.lwb_sku_new (sku_id, added_by, added_by_name)
  VALUES (NEW.id, auth.uid(), coalesce(v_name, 'ERP')) ON CONFLICT (sku_id) DO NOTHING;
  SELECT c.name INTO v_brand FROM public.lwb_companies c WHERE c.id = NEW.company_id;

  FOR r IN
    SELECT p.id FROM public.user_profiles p
    WHERE p.active IS TRUE AND lower(btrim(p.role)) IN ('admin','manager') AND p.id IS DISTINCT FROM auth.uid()
      -- a Sales Head who is given only some brands hears only of those
      AND (NEW.company_id IS NULL OR lower(btrim(p.role)) = 'admin'
           OR NOT EXISTS (SELECT 1 FROM public.lwb_user_companies u WHERE u.user_id = p.id)
           OR EXISTS (SELECT 1 FROM public.lwb_user_companies u WHERE u.user_id = p.id AND u.company_id = NEW.company_id))
  LOOP
    INSERT INTO public.lwb_sku_new_ok (sku_id, user_id) VALUES (NEW.id, r.id) ON CONFLICT DO NOTHING;
    -- A bell that fails never stops the SKU from being saved.
    BEGIN
      -- Many SKUs in one go (bulk add, Excel): one bell that counts up, not one per SKU.
      SELECT n.id INTO v_bell FROM public.erp_notifications n
      WHERE n.user_id = r.id AND n.notification_type = 'SKU_NEW' AND NOT n.is_read
        AND n.created_at > now() - interval '10 minutes'
      ORDER BY n.created_at DESC LIMIT 1;
      IF v_bell IS NULL THEN
        INSERT INTO public.erp_notifications (user_id, title, message, notification_type, ref_type, ref_id)
        VALUES (r.id, 'New SKU added',
          concat_ws(' · ', NEW.sku_name, v_brand) || '. Added by ' || coalesce(v_name, 'ERP') || '. Press OK: you have seen it.',
          'SKU_NEW', 'SKU', NEW.id::text);
      ELSE
        SELECT count(*) INTO v_n FROM public.lwb_sku_new_ok o WHERE o.user_id = r.id AND o.ok_at IS NULL;
        UPDATE public.erp_notifications SET title = 'New SKUs added',
          message = v_n || ' new SKUs · last: ' || NEW.sku_name || '. Added by ' || coalesce(v_name, 'ERP') || '. Press OK: you have seen them.'
        WHERE id = v_bell;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'lwb_sku_new_trg bell: %', SQLERRM;
    END;
  END LOOP;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_sku_new_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_sku_new ON public.sku_master;
CREATE TRIGGER trg_lwb_sku_new AFTER INSERT ON public.sku_master
  FOR EACH ROW EXECUTE FUNCTION public.lwb_sku_new_trg();

-- 4. SKUs waiting for my OK (Admin / Sales Head; everybody else gets an empty list).
CREATE OR REPLACE FUNCTION public.lwb_sku_new_pending()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'sku', s.sku_name, 'brand', c.name, 'category', s.category,
      'pcs', s.pcs_per_case, 'unit', coalesce(s.pack_unit, c.pack_unit), 'mrp', s.mrp_per_case, 'active', s.is_active,
      'pack', k.pack_name, 'by', n.added_by_name, 'at', n.added_at) ORDER BY n.added_at DESC, s.sku_name), '[]'::jsonb)
  FROM public.lwb_sku_new_ok o
  JOIN public.lwb_sku_new n ON n.sku_id = o.sku_id
  JOIN public.sku_master s ON s.id = o.sku_id
  LEFT JOIN public.lwb_companies c ON c.id = s.company_id
  LEFT JOIN public.lwb_rate_pack_skus l ON l.sku_key = upper(btrim(s.sku_name))
  LEFT JOIN public.lwb_rate_packs k ON k.id = l.pack_id
  WHERE o.user_id = auth.uid() AND o.ok_at IS NULL AND public.lwb_role_in(ARRAY['admin','manager']);
$fn$;

-- 5. OK. Only my own rows; the first OK time stays. Returns how many were marked now.
CREATE OR REPLACE FUNCTION public.lwb_sku_new_mark_ok(p_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_n integer;
BEGIN
  IF NOT public.lwb_role_in(ARRAY['admin','manager']) THEN
    RAISE EXCEPTION 'Only Admin or Sales Head can press OK on a new SKU';
  END IF;
  UPDATE public.lwb_sku_new_ok SET ok_at = now()
  WHERE user_id = auth.uid() AND sku_id = ANY (coalesce(p_ids, '{}'::uuid[])) AND ok_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF NOT EXISTS (SELECT 1 FROM public.lwb_sku_new_ok o WHERE o.user_id = auth.uid() AND o.ok_at IS NULL) THEN
    UPDATE public.erp_notifications SET is_read = true
    WHERE user_id = auth.uid() AND notification_type = 'SKU_NEW' AND is_read = false;
  END IF;
  RETURN v_n;
END;
$fn$;

-- 6. New SKUs of the last days with every person's OK (Admin, Sales Head, Accounts).
CREATE OR REPLACE FUNCTION public.lwb_sku_new_list(p_days integer DEFAULT 90)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_role_in(ARRAY['admin','manager','accounts']) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'sku', s.sku_name, 'brand', c.name, 'category', s.category,
      'by', n.added_by_name, 'at', n.added_at,
      'oks', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', p.full_name, 'role', lower(btrim(p.role)), 'ok_at', o.ok_at,
                'me', p.id = auth.uid()) ORDER BY o.ok_at NULLS LAST, p.full_name), '[]'::jsonb)
              FROM public.lwb_sku_new_ok o JOIN public.user_profiles p ON p.id = o.user_id
              WHERE o.sku_id = s.id AND (o.ok_at IS NOT NULL OR p.active IS TRUE))) ORDER BY n.added_at DESC, s.sku_name), '[]'::jsonb)
    FROM public.lwb_sku_new n
    JOIN public.sku_master s ON s.id = n.sku_id
    LEFT JOIN public.lwb_companies c ON c.id = s.company_id
    WHERE n.added_at > now() - make_interval(days => least(greatest(coalesce(p_days, 90), 1), 366))
      AND (public.lwb_my_companies() IS NULL OR s.company_id IS NULL OR s.company_id = ANY (public.lwb_my_companies())));
END;
$fn$;

-- 7. Pack names for the Add SKU form of Accounts: no rate, landing or scheme in it.
CREATE OR REPLACE FUNCTION public.lwb_sku_pack_names()
RETURNS TABLE (id uuid, pack_name text, case_config numeric, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT k.id, k.pack_name::text, k.case_config::numeric, k.active FROM public.lwb_rate_packs k
  WHERE k.active IS DISTINCT FROM false AND public.lwb_role_in(ARRAY['admin','manager','accounts'])
  ORDER BY k.sort_no;
$fn$;

-- 8. Link SKU -> rate pack: live version, plus the narrow Accounts case.
CREATE OR REPLACE FUNCTION public.lwb_link_rate_skus(p_links jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_link jsonb;
  v_key text;
  v_pack uuid;
  v_count integer := 0;
  v_editor boolean := public.lwb_rate_editor();
BEGIN
  IF NOT v_editor AND NOT public.lwb_role_in(ARRAY['accounts']) THEN
    RAISE EXCEPTION 'Only an active Admin or Manager can link SKUs to rates';
  END IF;
  IF jsonb_typeof(COALESCE(p_links,'null'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'Link list is missing';
  END IF;

  FOR v_link IN SELECT * FROM jsonb_array_elements(p_links) LOOP
    v_key := upper(btrim(COALESCE(v_link->>'sku_name','')));
    IF v_key = '' THEN CONTINUE; END IF;
    v_pack := NULLIF(v_link->>'pack_id','')::uuid;
    IF NOT v_editor AND (v_pack IS NULL
       OR EXISTS (SELECT 1 FROM public.lwb_rate_pack_skus x WHERE x.sku_key = v_key)
       OR NOT EXISTS (SELECT 1 FROM public.lwb_sku_new n JOIN public.sku_master s ON s.id = n.sku_id
                      WHERE upper(btrim(s.sku_name)) = v_key AND n.added_by = auth.uid()
                        AND n.added_at > now() - interval '1 day')) THEN
      RAISE EXCEPTION 'Accounts can link only a new SKU it has just added. Ask Admin or Sales Head to change the rate pack of %', v_key;
    END IF;
    IF v_pack IS NULL THEN
      DELETE FROM public.lwb_rate_pack_skus WHERE sku_key = v_key;
    ELSE
      IF NOT EXISTS (SELECT 1 FROM public.lwb_rate_packs WHERE id = v_pack) THEN
        RAISE EXCEPTION 'Rate pack not found for SKU %', v_key;
      END IF;
      INSERT INTO public.lwb_rate_pack_skus(sku_key, pack_id, updated_at, updated_by)
      VALUES (v_key, v_pack, now(), auth.uid())
      ON CONFLICT (sku_key) DO UPDATE
        SET pack_id = excluded.pack_id, updated_at = now(), updated_by = auth.uid();
    END IF;
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_sku_new_pending(), public.lwb_sku_new_mark_ok(uuid[]), public.lwb_sku_new_list(integer),
  public.lwb_sku_pack_names(), public.lwb_link_rate_skus(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_sku_new_pending(), public.lwb_sku_new_mark_ok(uuid[]), public.lwb_sku_new_list(integer),
  public.lwb_sku_pack_names(), public.lwb_link_rate_skus(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

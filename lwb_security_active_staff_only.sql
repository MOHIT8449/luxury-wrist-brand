-- LUXURY WRIST BRAND ERP — A SWITCHED-OFF LOGIN GETS NO DATA AND IS SIGNED OUT
--
-- Applied automatically on merge (Supabase apply workflow). Safe to run again.
--
-- Security audit (Mohit, 18 Dec 2026, "Pre-Launch Security Audit" PDF check 3.1 / 4.5):
-- nine tables still had the first-day read rule "every signed-in user" (USING true):
--   orders, order_items, tax_invoices, dispatch_assignments, order_audit_log, sku_master,
--   lwb_rate_slab_roi, lwb_sales_settings, lwb_sku_alias.
-- The role / brand / salesman limits on them do not look at user_profiles.active, and switching a
-- user off (Manage Users) did not end his Supabase login. So a switched-off staff member could keep
-- reading every PO, bill and rate from his old phone session (or log in with his email + password).
--
-- 1. RESTRICTIVE rule on those nine tables: only a login whose user_profiles row is active.
--    Active staff see exactly what they see today (a restrictive rule never gives more access).
--    The same rule also blocks a stranger who somehow got a login without an ERP profile.
-- 2. Switching a user off now signs him out everywhere (his sessions are deleted) and blocks new
--    logins (banned_until). Switching him on again lifts the block.
-- Database functions (RPC, SECURITY DEFINER) are not changed.

BEGIN;

DO $rules$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['orders','order_items','tax_invoices','dispatch_assignments','order_audit_log',
                           'sku_master','lwb_rate_slab_roi','lwb_sales_settings','lwb_sku_alias'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS lwb_active_staff_only ON public.%I', t);
    EXECUTE format($p$CREATE POLICY lwb_active_staff_only ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
                      USING ((SELECT public.lwb_active_role()) IS NOT NULL)
                      WITH CHECK ((SELECT public.lwb_active_role()) IS NOT NULL)$p$, t);
  END LOOP;
END
$rules$;

-- Switch off = sign out + no new login. Switch on = login allowed again.
CREATE OR REPLACE FUNCTION public.lwb_user_active_login_sync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.active IS DISTINCT FROM TRUE THEN
    UPDATE auth.users SET banned_until = 'infinity' WHERE id = NEW.id
      AND (banned_until IS NULL OR banned_until < 'infinity');
    DELETE FROM auth.sessions WHERE user_id = NEW.id;
  ELSIF TG_OP = 'UPDATE' AND OLD.active IS DISTINCT FROM TRUE THEN
    UPDATE auth.users SET banned_until = NULL WHERE id = NEW.id AND banned_until = 'infinity';
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_user_active_login_sync() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_lwb_user_active_login_sync ON public.user_profiles;
CREATE TRIGGER zz_lwb_user_active_login_sync
  AFTER INSERT OR UPDATE OF active ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.lwb_user_active_login_sync();

-- Logins that are already switched off today.
UPDATE auth.users u SET banned_until = 'infinity'
FROM public.user_profiles p
WHERE p.id = u.id AND p.active IS DISTINCT FROM TRUE
  AND (u.banned_until IS NULL OR u.banned_until < 'infinity');
DELETE FROM auth.sessions s USING public.user_profiles p
WHERE p.id = s.user_id AND p.active IS DISTINCT FROM TRUE;

COMMIT;

-- LUXURY WRIST BRAND ERP — Night audit: close the old save (bug check, 16 Dec 2026).
--
-- #802 added the "count every SKU before Submit" check in lwb_stx_audit_save2. The old
-- lwb_stx_audit_save could still be called straight from the API with p_submit = true, and
-- stock-audit.html fell back to it on some errors, so the check could be skipped.
-- Now only the server itself can call the old save: lwb_stx_audit_save2 (SECURITY DEFINER, owner
-- postgres) keeps using it inside; logins call lwb_stx_audit_save2 only (stock-audit.html has no
-- fallback any more).
--
-- NOTE: lwb_stock_transfer_setup.sql and lwb_security_restore_revokes.sql grant the old save to
--       logins again. If either is run again, run this file after it.
-- No data is changed.

BEGIN;
REVOKE EXECUTE ON FUNCTION public.lwb_stx_audit_save(date, jsonb, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_stx_audit_save(date, jsonb, boolean, text) TO service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';

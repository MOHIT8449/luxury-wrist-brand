-- LUXURY WRIST BRAND ERP — FIRST-TIME ACCESS CODE (Mohit, 6 Dec 2026)
-- Manage Users: "Create access code" (never signed in) / "Reset code" (App active) gives a 6-digit code
-- that Admin sends on WhatsApp. The user opens luxurywristbrand.com/login.html > "First time / Access code",
-- types Login Mobile + code + a new password. The code is checked by the lwb-forgot-password-wa Edge
-- Function ("reset" action): same table, same hash, 5 wrong tries, used once.
-- Code kept only as a hash; valid 3 days. Needs lwb_password_reset_whatsapp_setup.sql. Safe to run again.
-- No order, stock, bill, payment, ledger or Tally data is changed.

CREATE TABLE IF NOT EXISTS public.lwb_pw_reset_codes (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash text,
  expires_at timestamptz,
  tries integer NOT NULL DEFAULT 0,
  sent_at timestamptz,
  window_start timestamptz,
  send_count integer NOT NULL DEFAULT 0
);
ALTER TABLE public.lwb_pw_reset_codes ADD COLUMN IF NOT EXISTS issued_by uuid;
ALTER TABLE public.lwb_pw_reset_codes ADD COLUMN IF NOT EXISTS issued_at timestamptz;
ALTER TABLE public.lwb_pw_reset_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_pw_reset_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.lwb_pw_reset_codes TO service_role;

-- Admin: make a new access code for one login. Returns the plain code once (only the hash is kept).
CREATE OR REPLACE FUNCTION public.lwb_admin_access_code(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_code text;
  v_mobile text;
  v_name text;
  v_active boolean;
  v_exp timestamptz := now() + interval '3 days';
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Only an active Admin can make an access code.'; END IF;
  SELECT p.mobile, p.full_name, p.active INTO v_mobile, v_name, v_active
    FROM public.user_profiles p WHERE p.id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found.'; END IF;
  IF v_active IS NOT TRUE THEN RAISE EXCEPTION 'This login is INACTIVE. Make it ACTIVE first.'; END IF;
  IF coalesce(btrim(v_mobile), '') = '' THEN RAISE EXCEPTION 'Save a Login Mobile for this user first. The access code works with the Login Mobile.'; END IF;
  -- 6 random digits from gen_random_uuid (secure random, no extension needed)
  v_code := lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text, 6, '0');
  INSERT INTO public.lwb_pw_reset_codes AS r (user_id, code_hash, expires_at, tries, issued_by, issued_at)
  VALUES (p_user_id, encode(sha256(convert_to('reset:' || p_user_id::text || ':' || v_code, 'UTF8')), 'hex'), v_exp, 0, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0,
        issued_by = excluded.issued_by, issued_at = excluded.issued_at;
  RETURN jsonb_build_object('code', v_code, 'mobile', v_mobile, 'name', v_name, 'expires_at', v_exp);
END;
$fn$;

-- Admin: which logins have an access code waiting (made by Admin, not used, not expired).
CREATE OR REPLACE FUNCTION public.lwb_admin_access_codes()
RETURNS TABLE (user_id uuid, issued_at timestamptz, expires_at timestamptz, tries integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
#variable_conflict use_column
BEGIN
  IF NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Admin permission required'; END IF;
  RETURN QUERY
    SELECT r.user_id, r.issued_at, r.expires_at, r.tries
      FROM public.lwb_pw_reset_codes r
     WHERE r.issued_at IS NOT NULL AND r.code_hash IS NOT NULL AND r.expires_at > now();
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_admin_access_code(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.lwb_admin_access_codes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_admin_access_code(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_admin_access_codes() TO authenticated;

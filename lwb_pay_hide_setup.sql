-- LUXURY WRIST BRAND ERP — PAYMENT HIDE (secret Admin switch, Mohit 7 Dec 2026)
--
-- Runs by itself on merge (Supabase apply workflow). Safe to run again.
--
-- Mohit: one secret switch that hides EVERY payment / accounting detail from EVERYBODY (Admin, Accounts,
-- Cashier, Sales Head, Salesman ...): party advance / due / outstanding, receipts, ledgers, cash in / out,
-- cashier, bank, cheques, Tally payments, GST. Only the PO / order flow stays.
--   * The switch page opens only from Module Search with a code word (no menu item, no link).
--     Before a code word is set, Admin types "payment hide" there once and sets one.
--   * Every ON / OFF and every code word change needs a 6-digit WhatsApp OTP sent to the OWNER's
--     Login Mobile (main Admin, Mohit), by the Edge Function lwb-pay-hide-otp.
--   * While ON, the PostgREST pre-request hook (lwb_maintenance_gate, which already runs before every
--     API request) refuses every payment table / RPC (names in lwb_pay_hide_blocks) for every login,
--     Admin included. Turning it OFF opens everything again at once. No data is changed or deleted.
-- Only the code word's SHA-256 is stored (this repository is public, so no code word is written here).

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_pay_hide (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_on boolean NOT NULL DEFAULT false,
  word_hash text,
  owner_id uuid,
  changed_at timestamptz,
  changed_by uuid,
  changed_by_name text,
  otp_hash text,
  otp_expires timestamptz,
  otp_tries int NOT NULL DEFAULT 0,
  otp_sent_at timestamptz,
  otp_window timestamptz,
  otp_sends int NOT NULL DEFAULT 0,
  word_fails int NOT NULL DEFAULT 0,
  word_fail_at timestamptz
);
INSERT INTO public.lwb_pay_hide(id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.lwb_pay_hide ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_pay_hide FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.lwb_pay_hide TO service_role;

-- Owner = main Admin (Mohit first), only when not set yet.
UPDATE public.lwb_pay_hide h SET owner_id = (
  SELECT p.id FROM public.user_profiles p
   WHERE p.active AND lower(btrim(p.role)) = 'admin'
   ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1)
 WHERE h.id = 1 AND h.owner_id IS NULL;

CREATE TABLE IF NOT EXISTS public.lwb_pay_hide_log (
  id bigserial PRIMARY KEY,
  action text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid,
  changed_by_name text
);
ALTER TABLE public.lwb_pay_hide_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_pay_hide_log FROM PUBLIC, anon, authenticated;

-- true while payments are hidden.
CREATE OR REPLACE FUNCTION public.lwb_pay_hidden()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce((SELECT h.is_on FROM public.lwb_pay_hide h WHERE h.id = 1), false);
$fn$;
REVOKE ALL ON FUNCTION public.lwb_pay_hidden() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_pay_hidden() TO anon, authenticated, service_role;

-- Pages ask this on every load (erp-shell.js): ON / OFF, and for Admin whether the first setup is still open.
CREATE OR REPLACE FUNCTION public.lwb_pay_hide_state()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT jsonb_build_object('hidden', public.lwb_pay_hidden(),
    'setup', public.lwb_is_admin() AND (SELECT h.word_hash IS NULL FROM public.lwb_pay_hide h WHERE h.id = 1));
$fn$;
REVOKE ALL ON FUNCTION public.lwb_pay_hide_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_pay_hide_state() TO authenticated;

-- Payment API names refused while hidden: the last part of the request path (/rpc/<name> or /<table>).
CREATE OR REPLACE FUNCTION public.lwb_pay_hide_blocks(p_path text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT public.lwb_pay_hidden()
     AND regexp_replace(coalesce(p_path, ''), '^.*/', '') ~ ('^lwb_(acc_|accounts_|cashbook|bank_stmt|sales_outstanding|payment_|receipt|'
       || 'party_ledger|party_opening|party_adjust|party_unadjust|party_credit|party_company_credit|party_receipt|party_refund|'
       || 'party_bills|party_billing|order_payments|order_credit|tally_payment|save_tally_payment|cancel_tally_payment|kasar|'
       || 'office_list_driver_collections|office_receive_driver_payment|review_collection|review_driver_collection|'
       || 'company_pay|dup_|set_party_opening|set_party_company_credit|gst_|hired_ledger|ledger_|dv_pay|direct_vehicle_pay|'
       || 'evening_|daily_summary|daily_wa_|money|finance|tijori|cash_)');
$fn$;
REVOKE ALL ON FUNCTION public.lwb_pay_hide_blocks(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_pay_hide_blocks(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lwb_pay_hide_hash(p_word text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT encode(sha256(convert_to(lower(btrim(coalesce(p_word, ''))), 'UTF8')), 'hex');
$fn$;
REVOKE ALL ON FUNCTION public.lwb_pay_hide_hash(text) FROM PUBLIC, anon, authenticated;

-- Admin + right code word (10 wrong words in 15 minutes = locked for 15 minutes).
CREATE OR REPLACE FUNCTION public.lwb_pay_hide_word_ok(p_word text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE h public.lwb_pay_hide;
BEGIN
  IF auth.uid() IS NULL OR NOT public.lwb_is_admin() THEN RETURN false; END IF;
  SELECT * INTO h FROM public.lwb_pay_hide WHERE id = 1;
  IF h.word_hash IS NULL OR coalesce(btrim(p_word), '') = '' THEN RETURN false; END IF;
  IF h.word_fails >= 10 AND h.word_fail_at > now() - interval '15 minutes' THEN RETURN false; END IF;
  IF public.lwb_pay_hide_hash(p_word) = h.word_hash THEN
    UPDATE public.lwb_pay_hide SET word_fails = 0 WHERE id = 1;
    RETURN true;
  END IF;
  UPDATE public.lwb_pay_hide
     SET word_fails = CASE WHEN word_fail_at > now() - interval '15 minutes' THEN word_fails + 1 ELSE 1 END,
         word_fail_at = now()
   WHERE id = 1;
  RETURN false;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_pay_hide_word_ok(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_pay_hide_word_ok(text) TO authenticated;

-- What the switch page shows. Admin + code word (or no code word set yet: first setup).
CREATE OR REPLACE FUNCTION public.lwb_pay_hide_info(p_word text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE h public.lwb_pay_hide; v_owner text; v_mob text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO h FROM public.lwb_pay_hide WHERE id = 1;
  -- a wrong word returns (not raises), so the wrong-try count is kept
  IF h.word_hash IS NOT NULL AND NOT public.lwb_pay_hide_word_ok(p_word) THEN RETURN jsonb_build_object('ok', false); END IF;
  SELECT coalesce(nullif(btrim(p.full_name), ''), 'Admin'), regexp_replace(coalesce(p.mobile, ''), '\D', '', 'g')
    INTO v_owner, v_mob FROM public.user_profiles p WHERE p.id = h.owner_id;
  RETURN jsonb_build_object(
    'ok', true,
    'hidden', h.is_on,
    'word_set', h.word_hash IS NOT NULL,
    'owner', v_owner,
    'to', CASE WHEN length(coalesce(v_mob, '')) >= 10 THEN '******' || right(v_mob, 4) END,
    'changed_at', h.changed_at,
    'changed_by', h.changed_by_name,
    'otp_live', h.otp_hash IS NOT NULL AND h.otp_expires > now(),
    'log', coalesce((SELECT jsonb_agg(jsonb_build_object('action', l.action, 'at', l.changed_at, 'by', l.changed_by_name) ORDER BY l.id DESC)
                     FROM (SELECT * FROM public.lwb_pay_hide_log ORDER BY id DESC LIMIT 8) l), '[]'::jsonb));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_pay_hide_info(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_pay_hide_info(text) TO authenticated;

-- ON / OFF and / or a new code word, with the WhatsApp OTP (lwb-pay-hide-otp sends it).
CREATE OR REPLACE FUNCTION public.lwb_pay_hide_set(p_word text, p_code text, p_on boolean, p_new_word text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE h public.lwb_pay_hide; v_name text; v_new text := btrim(coalesce(p_new_word, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.lwb_is_admin() THEN RAISE EXCEPTION 'Only Admin can use this'; END IF;
  SELECT * INTO h FROM public.lwb_pay_hide WHERE id = 1 FOR UPDATE;
  IF h.word_hash IS NOT NULL AND NOT public.lwb_pay_hide_word_ok(p_word) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Wrong code word');
  END IF;
  IF h.word_hash IS NULL AND v_new = '' THEN RAISE EXCEPTION 'Set a code word first'; END IF;
  IF v_new <> '' AND v_new !~ '^[A-Za-z0-9_-]{4,40}$' THEN
    RAISE EXCEPTION 'Code word: 4 to 40 letters or numbers, no spaces';
  END IF;
  IF p_on IS NULL AND v_new = '' THEN RAISE EXCEPTION 'Nothing to change'; END IF;
  IF h.otp_hash IS NULL OR h.otp_expires IS NULL OR h.otp_expires < now() THEN
    RAISE EXCEPTION 'OTP expired. Tap Send OTP again.';
  END IF;
  IF h.otp_tries >= 5 THEN RAISE EXCEPTION 'Too many wrong tries. Tap Send OTP again.'; END IF;
  IF encode(sha256(convert_to('payhide:' || regexp_replace(coalesce(p_code, ''), '\D', '', 'g'), 'UTF8')), 'hex') <> h.otp_hash THEN
    UPDATE public.lwb_pay_hide SET otp_tries = otp_tries + 1 WHERE id = 1;
    -- the wrong try must be kept, so this is not an exception
    RETURN jsonb_build_object('ok', false, 'error', 'Wrong OTP. Check WhatsApp and try again.');
  END IF;
  SELECT coalesce(nullif(btrim(p.full_name), ''), 'Admin') INTO v_name FROM public.user_profiles p WHERE p.id = auth.uid();
  UPDATE public.lwb_pay_hide
     SET otp_hash = NULL, otp_expires = NULL, otp_tries = 0,
         is_on = coalesce(p_on, is_on),
         word_hash = CASE WHEN v_new <> '' THEN public.lwb_pay_hide_hash(v_new) ELSE word_hash END,
         changed_at = CASE WHEN p_on IS NOT NULL THEN now() ELSE changed_at END,
         changed_by = CASE WHEN p_on IS NOT NULL THEN auth.uid() ELSE changed_by END,
         changed_by_name = CASE WHEN p_on IS NOT NULL THEN v_name ELSE changed_by_name END
   WHERE id = 1;
  IF p_on IS NOT NULL THEN
    INSERT INTO public.lwb_pay_hide_log(action, changed_by, changed_by_name)
    VALUES (CASE WHEN p_on THEN 'Payments hidden (ON)' ELSE 'Payments shown (OFF)' END, auth.uid(), v_name);
  END IF;
  IF v_new <> '' THEN
    INSERT INTO public.lwb_pay_hide_log(action, changed_by, changed_by_name)
    VALUES (CASE WHEN h.word_hash IS NULL THEN 'Code word set' ELSE 'Code word changed' END, auth.uid(), v_name);
  END IF;
  RETURN jsonb_build_object('ok', true, 'hidden', public.lwb_pay_hidden());
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_pay_hide_set(text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_pay_hide_set(text, text, boolean, text) TO authenticated;

-- The PostgREST pre-request hook from lwb_maintenance_mode_setup.sql, same Maintenance check as before,
-- plus: payment tables / RPCs refused for every login while Payment hide is ON.
-- NOTE: if lwb_maintenance_mode_setup.sql is ever run again, run this file again after it.
CREATE OR REPLACE FUNCTION public.lwb_maintenance_gate()
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $fn$
DECLARE
  v_block boolean := false;
  v_pay boolean := false;
  v_path text;
BEGIN
  IF current_user <> 'authenticated' THEN RETURN; END IF;
  BEGIN
    v_path := coalesce(current_setting('request.path', true), '');
    v_block := public.lwb_maintenance_on()
      AND v_path NOT LIKE '%/rpc/lwb_maintenance_status'
      -- Pages first read the login's own profile (role, name); allowed so they open and show the
      -- maintenance screen instead of logging the user out. Only the own row (policy below).
      AND NOT (v_path LIKE '%/user_profiles' AND current_setting('request.method', true) IN ('GET', 'HEAD')
               AND coalesce((SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid = 'public.user_profiles'::regclass), false))
      AND NOT public.lwb_is_admin();
  EXCEPTION WHEN OTHERS THEN
    v_block := false;
  END;
  IF v_block THEN
    RAISE SQLSTATE 'PT423' USING
      MESSAGE = 'System under maintenance. Please try again later.',
      HINT = 'lwb_maintenance';
  END IF;
  -- Payment hide (7 Dec 2026). A fault in the check lets the request through.
  BEGIN
    v_pay := public.lwb_pay_hide_blocks(v_path);
  EXCEPTION WHEN OTHERS THEN
    v_pay := false;
  END;
  IF v_pay THEN
    -- plain "Not found": nothing on screen may say that payments are hidden (Mohit 7 Dec 2026)
    RAISE SQLSTATE 'PT404' USING
      MESSAGE = 'Not found',
      HINT = 'lwb_ph';
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_maintenance_gate() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_maintenance_gate() TO anon, authenticated, service_role;

-- Notifications (Mohit 7 Dec 2026: "no notification to anybody"): while ON, payment / cash bells are not shown
-- (bell, popup, live) and no phone push is sent for them. They come back in the bell when it is turned OFF.
CREATE OR REPLACE FUNCTION public.lwb_pay_note(p_type text, p_title text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT upper(coalesce(p_type, '')) ~ '^(ACC_|PAYMENT|RECEIPT|CASH|CHEQUE|BANK|DUP_NOTE|DELIVERY_COLLECTION|DRIVER_PAY|TALLY_PAY|PARTY_PAY|OUTSTANDING|EVENING|GST|DOC_GST|KASAR|LEDGER|TIJORI)'
      OR coalesce(p_title, '') ~* '(payment|cheque|receipt|outstanding|tijori|cash (in|out|handover)|handover|upad|ledger|collection)';
$fn$;
REVOKE ALL ON FUNCTION public.lwb_pay_note(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_pay_note(text, text) TO authenticated, service_role;

DO $$
BEGIN
  IF to_regclass('public.erp_notifications') IS NOT NULL
     AND (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.erp_notifications'::regclass) THEN
    DROP POLICY IF EXISTS lwb_pay_hide_notes ON public.erp_notifications;
    CREATE POLICY lwb_pay_hide_notes ON public.erp_notifications AS RESTRICTIVE FOR SELECT TO authenticated
      USING (NOT ((SELECT public.lwb_pay_hidden()) AND public.lwb_pay_note(notification_type, title)));
  END IF;
END $$;

-- Phone push (lwb_web_push_setup.sql), same as before plus: no push for a payment bell while ON.
-- NOTE: if lwb_web_push_setup.sql is ever run again, run this file again after it.
DO $do$
BEGIN
  IF to_regclass('public.lwb_push_config') IS NULL OR to_regclass('public.lwb_push_jobs') IS NULL THEN RETURN; END IF;
  CREATE OR REPLACE FUNCTION public.lwb_push_enqueue()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
  BEGIN
   IF NOT EXISTS(SELECT 1 FROM public.lwb_push_config WHERE id=1 AND enabled AND vapid_public IS NOT NULL) THEN RETURN NEW; END IF;
   IF coalesce(NEW.is_read,false) OR upper(coalesce(NEW.notification_type,'')) LIKE 'CC\_%' ESCAPE '\' THEN RETURN NEW; END IF;
   IF public.lwb_pay_hidden() AND public.lwb_pay_note(NEW.notification_type, NEW.title) THEN RETURN NEW; END IF;
   INSERT INTO public.lwb_push_jobs(notification_id) VALUES(NEW.id::text) ON CONFLICT DO NOTHING;
   PERFORM public.lwb_push_notify(NEW.id::text);
   RETURN NEW;
  EXCEPTION WHEN OTHERS THEN RETURN NEW;
  END $$;
  REVOKE ALL ON FUNCTION public.lwb_push_enqueue() FROM PUBLIC,anon,authenticated;
END
$do$;

-- Hook on (same as the Maintenance file). Refuses to replace a different pre-request hook.
DO $$
DECLARE v_old text;
BEGIN
  SELECT split_part(cfg, '=', 2) INTO v_old
  FROM pg_db_role_setting s, unnest(s.setconfig) cfg
  WHERE s.setrole = 'authenticator'::regrole AND s.setdatabase = 0 AND cfg LIKE 'pgrst.db_pre_request=%';
  IF v_old IS NOT NULL AND v_old NOT IN ('public.lwb_maintenance_gate', 'lwb_maintenance_gate') THEN
    RAISE EXCEPTION 'Another PostgREST pre-request hook (%) is already set; not replacing it', v_old;
  END IF;
END $$;
ALTER ROLE authenticator SET pgrst.db_pre_request TO 'public.lwb_maintenance_gate';

COMMIT;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';

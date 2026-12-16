-- LUXURY WRIST BRAND ERP — Website order: Verify the mobile first (16 Dec 2026, Mohit)
--
-- Before: order.html asked for the WhatsApp code only at the last step (Check your order), and a known
-- party still had to type name, shop and city.
-- After: a Verify button next to Mobile sends the code (Edge Function lwb-web-order-otp, unchanged).
-- lwb_web_otp_verify checks the code and gives back a 30-minute token, and, for a number that is a known
-- party, the party's name, shop and area, so the page fills them in. A new number fills the details.
-- lwb_web_order_submit takes the order with that token (or the code, as before).
--
-- Party details are given only after the right code, so only the owner of the WhatsApp number sees them.
-- Needs lwb_web_order_otp_setup.sql. Safe to run again. lwb_web_order_intake is not changed.

ALTER TABLE public.lwb_web_order_otp ADD COLUMN IF NOT EXISTS token_hash text;
ALTER TABLE public.lwb_web_order_otp ADD COLUMN IF NOT EXISTS token_expires timestamptz;

-- Checks the code for this mobile. A wrong / old code returns {error} (no exception, so the try stays
-- counted). Right code: {ok, token, party:{name, shop, city} or null, parties:n}.
CREATE OR REPLACE FUNCTION public.lwb_web_otp_verify(p_mobile text, p_code text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_mobile text := right(regexp_replace(coalesce(p_mobile,''), '[^0-9]', '', 'g'), 10);
  v_code text := regexp_replace(coalesce(p_code,''), '[^0-9]', '', 'g');
  v_row public.lwb_web_order_otp%ROWTYPE;
  v_token text;
  v_count integer;
  v_party jsonb;
BEGIN
  IF v_mobile !~ '^[6-9][0-9]{9}$' THEN RETURN jsonb_build_object('error', 'Enter a valid 10-digit mobile number.'); END IF;
  IF length(v_code) <> 6 THEN RETURN jsonb_build_object('error', 'Enter the 6-digit code we sent on WhatsApp.'); END IF;

  SELECT * INTO v_row FROM public.lwb_web_order_otp WHERE mobile = v_mobile FOR UPDATE;
  IF NOT FOUND OR v_row.code_hash IS NULL OR v_row.expires_at < now() THEN
    RETURN jsonb_build_object('error', 'The code has expired. Tap Verify again for a new code.', 'need_code', true);
  END IF;
  IF v_row.tries >= 5 THEN
    RETURN jsonb_build_object('error', 'Too many wrong tries. Tap Verify again for a new code.', 'need_code', true);
  END IF;
  UPDATE public.lwb_web_order_otp SET tries = tries + 1 WHERE mobile = v_mobile;
  IF encode(sha256(convert_to('web:' || v_mobile || ':' || v_code, 'UTF8')), 'hex') IS DISTINCT FROM v_row.code_hash THEN
    RETURN jsonb_build_object('error', 'Wrong code. Check WhatsApp and try again.');
  END IF;

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  UPDATE public.lwb_web_order_otp SET code_hash = NULL, expires_at = NULL,
    token_hash = encode(sha256(convert_to('tok:' || v_token, 'UTF8')), 'hex'), token_expires = now() + interval '30 minutes'
  WHERE mobile = v_mobile;

  SELECT count(*) INTO v_count FROM public.lwb_customer_master c
    WHERE c.is_active = true AND right(regexp_replace(coalesce(c.mobile,''), '[^0-9]', '', 'g'), 10) = v_mobile;
  IF v_count = 1 THEN
    SELECT jsonb_build_object(
        'name', coalesce(nullif(btrim(c.contact_person), ''), c.customer_name),
        'shop', c.customer_name,
        'city', nullif(concat_ws(', ', nullif(btrim(c.area), ''), nullif(btrim(c.city), '')), ''))
      INTO v_party FROM public.lwb_customer_master c
      WHERE c.is_active = true AND right(regexp_replace(coalesce(c.mobile,''), '[^0-9]', '', 'g'), 10) = v_mobile;
  END IF;
  RETURN jsonb_build_object('ok', true, 'token', v_token, 'party', v_party, 'parties', v_count);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_otp_verify(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_web_otp_verify(text, text) TO anon, authenticated;

-- The public order page calls this (no login). It needs p.token from lwb_web_otp_verify (30 minutes,
-- can be used for more than one order) or p.code, the WhatsApp code itself.
CREATE OR REPLACE FUNCTION public.lwb_web_order_submit(p jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_mobile text := right(regexp_replace(coalesce(p->>'mobile',''), '[^0-9]', '', 'g'), 10);
  v_code text := regexp_replace(coalesce(p->>'code',''), '[^0-9]', '', 'g');
  v_token text := coalesce(p->>'token','');
  v_row public.lwb_web_order_otp%ROWTYPE;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid order'; END IF;
  IF v_mobile !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Enter a valid 10-digit mobile number'; END IF;

  IF v_token <> '' THEN
    SELECT * INTO v_row FROM public.lwb_web_order_otp WHERE mobile = v_mobile;
    IF NOT FOUND OR v_row.token_hash IS NULL OR v_row.token_expires < now()
       OR encode(sha256(convert_to('tok:' || v_token, 'UTF8')), 'hex') IS DISTINCT FROM v_row.token_hash THEN
      RETURN jsonb_build_object('error', 'Please verify your mobile number again.', 'need_verify', true);
    END IF;
    RETURN public.lwb_web_order_intake(p - 'code' - 'token', 'WEB');
  END IF;

  IF length(v_code) <> 6 THEN
    RETURN jsonb_build_object('error', 'Verify your mobile number first.', 'need_verify', true);
  END IF;
  SELECT * INTO v_row FROM public.lwb_web_order_otp WHERE mobile = v_mobile FOR UPDATE;
  IF NOT FOUND OR v_row.code_hash IS NULL OR v_row.expires_at < now() THEN
    RETURN jsonb_build_object('error', 'The code has expired. Tap Verify again.', 'need_verify', true);
  END IF;
  IF v_row.tries >= 5 THEN
    RETURN jsonb_build_object('error', 'Too many wrong tries. Tap Verify again.', 'need_verify', true);
  END IF;
  UPDATE public.lwb_web_order_otp SET tries = tries + 1 WHERE mobile = v_mobile;
  IF encode(sha256(convert_to('web:' || v_mobile || ':' || v_code, 'UTF8')), 'hex') IS DISTINCT FROM v_row.code_hash THEN
    RETURN jsonb_build_object('error', 'Wrong code. Check WhatsApp and try again.');
  END IF;
  UPDATE public.lwb_web_order_otp SET code_hash = NULL, expires_at = NULL WHERE mobile = v_mobile;
  RETURN public.lwb_web_order_intake(p - 'code' - 'token', 'WEB');
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_submit(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_web_order_submit(jsonb) TO anon, authenticated;

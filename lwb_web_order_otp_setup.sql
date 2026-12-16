-- LUXURY WRIST BRAND ERP — Website order: WhatsApp code check (bug check item 4, 16 Dec 2026, Mohit)
--
-- Before: order.html (no login) could send an order with ANY mobile number. When that number was a
-- known party's, lwb_web_order_intake made a pending PO in that party's name at once, so anyone could
-- put fake POs on a real party.
-- After: the website sends a 6-digit code on WhatsApp to the mobile typed on the order page
-- (Edge Function lwb-web-order-otp, same Meta template as the login OTP). lwb_web_order_submit takes
-- the order only with the right code for that mobile. WhatsApp orders (lwb-wa-order, channel WHATSAPP)
-- do not change: WhatsApp itself proves the number.
--
-- Code rules: hashed, 10 minutes, 5 wrong tries, then a new code is needed. Sending: 45 s between codes,
-- 4 an hour and 10 a day per mobile, 60 mobiles an hour for the whole site (WhatsApp costs per message).
-- A wrong code is counted even though the order is not taken (the submit returns an error instead of
-- raising, so the count is saved).
--
-- Safe to run again. lwb_web_order_intake is not changed.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_web_order_otp (
  mobile text PRIMARY KEY CHECK (mobile ~ '^[6-9][0-9]{9}$'),
  code_hash text,
  expires_at timestamptz,
  tries integer NOT NULL DEFAULT 0,
  sent_at timestamptz,
  hour_start timestamptz,
  hour_count integer NOT NULL DEFAULT 0,
  day_start timestamptz,
  day_count integer NOT NULL DEFAULT 0
);
ALTER TABLE public.lwb_web_order_otp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_web_order_otp FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.lwb_web_order_otp TO service_role;
CREATE INDEX IF NOT EXISTS lwb_web_order_otp_sent_idx ON public.lwb_web_order_otp (sent_at);

-- Edge Function lwb-web-order-otp calls this (server key only) BEFORE it sends the WhatsApp message.
-- p_hash = sha256('web:' || mobile || ':' || code), made in the Edge Function; the code itself never
-- reaches the database. Returns {ok:true} or {ok:false, wait} or {ok:false, error}.
CREATE OR REPLACE FUNCTION public.lwb_web_otp_reserve(p_mobile text, p_hash text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_row public.lwb_web_order_otp%ROWTYPE;
  v_now timestamptz := now();
  v_hour_count integer;
  v_day_count integer;
BEGIN
  IF coalesce(p_mobile,'') !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Enter a valid 10-digit mobile number'; END IF;
  IF coalesce(p_hash,'') !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid code'; END IF;

  -- One send at a time for the whole site, so the site-wide cap can not be passed by many calls at once.
  PERFORM pg_advisory_xact_lock(hashtextextended('lwb_web_otp_reserve', 0));
  DELETE FROM public.lwb_web_order_otp WHERE coalesce(sent_at, '-infinity') < v_now - interval '2 days';

  IF p_mobile NOT IN (SELECT mobile FROM public.lwb_web_order_otp)
     AND (SELECT count(*) FROM public.lwb_web_order_otp WHERE sent_at > v_now - interval '1 hour') >= 60 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Too many codes right now. Please try again later or call us.');
  END IF;

  INSERT INTO public.lwb_web_order_otp(mobile) VALUES (p_mobile) ON CONFLICT (mobile) DO NOTHING;
  SELECT * INTO v_row FROM public.lwb_web_order_otp WHERE mobile = p_mobile FOR UPDATE;

  IF v_row.sent_at > v_now - interval '45 seconds' THEN
    RETURN jsonb_build_object('ok', false, 'wait', ceil(extract(epoch FROM v_row.sent_at + interval '45 seconds' - v_now)));
  END IF;
  v_hour_count := CASE WHEN v_row.hour_start > v_now - interval '1 hour' THEN v_row.hour_count ELSE 0 END;
  v_day_count := CASE WHEN v_row.day_start > v_now - interval '1 day' THEN v_row.day_count ELSE 0 END;
  IF v_hour_count >= 4 OR v_day_count >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Too many codes for this number. Please try again later or call us.');
  END IF;

  UPDATE public.lwb_web_order_otp SET
    code_hash = p_hash, expires_at = v_now + interval '10 minutes', tries = 0, sent_at = v_now,
    hour_start = CASE WHEN v_hour_count = 0 THEN v_now ELSE hour_start END, hour_count = v_hour_count + 1,
    day_start = CASE WHEN v_day_count = 0 THEN v_now ELSE day_start END, day_count = v_day_count + 1
  WHERE mobile = p_mobile;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_otp_reserve(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_web_otp_reserve(text, text) TO service_role;

-- The public order page calls this (no login). It now needs p.code, the WhatsApp code for p.mobile.
-- A wrong / missing / old code returns {error, need_code} (no exception, so the wrong try stays counted).
CREATE OR REPLACE FUNCTION public.lwb_web_order_submit(p jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_mobile text := right(regexp_replace(coalesce(p->>'mobile',''), '[^0-9]', '', 'g'), 10);
  v_code text := regexp_replace(coalesce(p->>'code',''), '[^0-9]', '', 'g');
  v_row public.lwb_web_order_otp%ROWTYPE;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid order'; END IF;
  IF v_mobile !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Enter a valid 10-digit mobile number'; END IF;
  IF length(v_code) <> 6 THEN
    RETURN jsonb_build_object('error', 'Enter the 6-digit code we sent on WhatsApp.', 'need_code', true);
  END IF;

  SELECT * INTO v_row FROM public.lwb_web_order_otp WHERE mobile = v_mobile FOR UPDATE;
  IF NOT FOUND OR v_row.code_hash IS NULL OR v_row.expires_at < now() THEN
    RETURN jsonb_build_object('error', 'The code has expired. Tap Send code again.', 'need_code', true);
  END IF;
  IF v_row.tries >= 5 THEN
    RETURN jsonb_build_object('error', 'Too many wrong tries. Tap Send code again.', 'need_code', true);
  END IF;
  UPDATE public.lwb_web_order_otp SET tries = tries + 1 WHERE mobile = v_mobile;
  IF encode(sha256(convert_to('web:' || v_mobile || ':' || v_code, 'UTF8')), 'hex') IS DISTINCT FROM v_row.code_hash THEN
    RETURN jsonb_build_object('error', 'Wrong code. Check WhatsApp and try again.');
  END IF;

  -- Right code: use it once. If the order itself fails below, this is rolled back and the code still works.
  UPDATE public.lwb_web_order_otp SET code_hash = NULL, expires_at = NULL WHERE mobile = v_mobile;
  RETURN public.lwb_web_order_intake(p - 'code', 'WEB');
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_submit(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_web_order_submit(jsonb) TO anon, authenticated;

COMMIT;

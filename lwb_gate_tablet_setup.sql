-- LUXURY WRIST BRAND ERP — SHARED GATE PASS TABLET (Mohit, 28 Dec 2026)
--
-- One tablet stays at the gate. It has no ERP login of its own (its e-mail and mobile number are only for the
-- tablet itself). Admin adds it once with an 8-digit code; after that it keeps a secret key.
--   * The tablet shows who has Gate Pass today. When the duty is given or handed over, the OTP goes by itself to that
--     person's OWN WhatsApp (Edge Function lwb-gate-tablet). The right OTP opens that person's own login on the
--     tablet, so every entry is saved under the person, never under the tablet.
--   * Mohit's choice (decision card, 28 Dec 2026): the tablet opens only Gate Pass work. lwb_gate_tablet_gate runs
--     before every API call and refuses everything else for a login opened on the tablet.
--   * That login works only while the person holds today's duty: another person gets the duty, midnight, "Lock tablet"
--     or "Remove tablet" stops it at once, in the database.
--   * Handover: the tablet locks, the OTP goes to the next person, and the old holder stays on duty until it is entered.
--   * 15 minutes without a touch: 4-digit PIN of that person (bcrypt, 5 wrong tries = new OTP).
--   * OTP does not come: Admin / Sales Head press "Open tablet" (saved with their name), or he works on his own phone.
--
--   lwb_gate_tablet           the tablet (only one at a time), secret key kept as a hash
--   lwb_gate_tablet_otp       the code on its way: hash only, 5 minutes, 5 tries, 45 s between two, 12 an hour
--   lwb_gate_tablet_ask       "Ask to open" and the Admin / Sales Head OK (10 minutes)
--   lwb_gate_tablet_session   logins opened on the tablet
--   lwb_gate_tablet_pin       PIN per person
--   lwb_gate_tablet_log       who opened / locked it, when and how
-- Called by the tablet with its key (no login yet): _pair _state _pin _lock _cancel _ask
-- Called only by the Edge Function (service_role):   _otp_put _otp_fail _check _open
-- Called by Admin / Sales Head:                      _admin
-- Needs: lwb_gate_pass_setup.sql, lwb_mpin_setup.sql, lwb_punch_login_setup.sql, lwb_viha_billing_setup.sql.
-- NOTE: a later file that defines lwb_maintenance_gate() again must keep the lwb_gate_tablet_gate line.
-- No order, stock, bill or money data is changed. Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_gate_tablet (
  id bigserial PRIMARY KEY,
  key_hash text UNIQUE,
  pair_hash text, pair_until timestamptz, pair_tries int NOT NULL DEFAULT 0,
  added_by uuid NOT NULL, added_name text, created_at timestamptz NOT NULL DEFAULT now(),
  paired_at timestamptz, last_seen timestamptz,
  removed_at timestamptz, removed_name text
);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_gate_tablet_one ON public.lwb_gate_tablet ((true)) WHERE removed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.lwb_gate_tablet_otp (
  tablet_id bigint PRIMARY KEY REFERENCES public.lwb_gate_tablet(id) ON DELETE CASCADE,
  user_id uuid NOT NULL, auto_duty bigint,
  code_hash text, expires_at timestamptz, tries int NOT NULL DEFAULT 0,
  sent_at timestamptz, window_start timestamptz, send_count int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS public.lwb_gate_tablet_ask (
  tablet_id bigint PRIMARY KEY REFERENCES public.lwb_gate_tablet(id) ON DELETE CASCADE,
  user_id uuid NOT NULL, asked_at timestamptz, ok_at timestamptz, ok_name text
);
CREATE TABLE IF NOT EXISTS public.lwb_gate_tablet_session (
  session_id uuid PRIMARY KEY,
  tablet_id bigint NOT NULL REFERENCES public.lwb_gate_tablet(id) ON DELETE CASCADE,
  user_id uuid NOT NULL, day date NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(), locked_at timestamptz, ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS lwb_gate_tablet_session_open ON public.lwb_gate_tablet_session (tablet_id) WHERE ended_at IS NULL;
CREATE TABLE IF NOT EXISTS public.lwb_gate_tablet_pin (
  user_id uuid PRIMARY KEY, pin_hash text NOT NULL, fails int NOT NULL DEFAULT 0, set_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.lwb_gate_tablet_log (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), tablet_id bigint, who text, what text NOT NULL
);
CREATE INDEX IF NOT EXISTS lwb_gate_tablet_log_at ON public.lwb_gate_tablet_log (at DESC);

DO $do$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['lwb_gate_tablet','lwb_gate_tablet_otp','lwb_gate_tablet_ask','lwb_gate_tablet_session','lwb_gate_tablet_pin','lwb_gate_tablet_log'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $do$;

-- ---------- helpers (nobody calls these from outside) ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_hash(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT encode(sha256(convert_to(p, 'UTF8')), 'hex') $fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_of(p_key text)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT t.id FROM public.lwb_gate_tablet t WHERE length(p_key) = 64 AND t.key_hash = public.lwb_gate_tablet_hash(p_key) AND t.removed_at IS NULL $fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_mobile(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT substring(right(regexp_replace(coalesce(p.mobile,''), '\D', '', 'g'), 10) FROM '^[6-9]\d{9}$') FROM public.user_profiles p WHERE p.id = p_user $fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_note(p_tablet bigint, p_user uuid, p_what text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$ INSERT INTO public.lwb_gate_tablet_log(tablet_id, who, what) VALUES (p_tablet, CASE WHEN p_user IS NOT NULL THEN public.lwb_gate_name(p_user) END, left(p_what, 200)) $fn$;

-- Who may open the tablet now: the one a handover waits for, else today's holder. No row = nobody has the duty.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_target(OUT duty_id bigint, OUT user_id uuid, OUT pending boolean, OUT from_user uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT d.id, d.holder, d.status = 'PENDING', d.from_user FROM public.lwb_gate_duty d
  WHERE d.day = public.lwb_gate_today() AND d.status IN ('PENDING','ACTIVE') ORDER BY d.status = 'PENDING' DESC LIMIT 1
$fn$;

-- One login opened on the tablet: none (not a tablet login) | ok | locked | ended
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_live(p_session uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce((SELECT CASE
    WHEN s.ended_at IS NOT NULL OR s.day <> public.lwb_gate_today() OR t.removed_at IS NOT NULL
      OR public.lwb_gate_role(s.user_id) IS NULL OR NOT public.lwb_gate_is_holder(s.user_id) THEN 'ended'
    WHEN s.locked_at IS NOT NULL THEN 'locked' ELSE 'ok' END
    FROM public.lwb_gate_tablet_session s JOIN public.lwb_gate_tablet t ON t.id = s.tablet_id WHERE s.session_id = p_session), 'none')
$fn$;

-- End logins of this tablet: all, or (p_dead) only those that may not work any more.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_end(p_tablet bigint, p_dead boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN UPDATE public.lwb_gate_tablet_session s SET ended_at = now()
    WHERE s.tablet_id = p_tablet AND s.ended_at IS NULL AND (NOT p_dead OR public.lwb_gate_tablet_live(s.session_id) = 'ended')
    RETURNING s.session_id, s.user_id LOOP
    n := n + 1;
    BEGIN DELETE FROM auth.sessions WHERE id = r.session_id; EXCEPTION WHEN OTHERS THEN NULL; END;
    PERFORM public.lwb_gate_tablet_note(p_tablet, r.user_id, 'Closed');
  END LOOP;
  RETURN n;
END;
$fn$;

-- A handover locks the tablet of the one who gives it.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_on_duty()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.status = 'PENDING' THEN UPDATE public.lwb_gate_tablet_session SET locked_at = now() WHERE ended_at IS NULL AND locked_at IS NULL; END IF;
  RETURN NULL;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_lwb_gate_tablet_on_duty ON public.lwb_gate_duty;
CREATE TRIGGER trg_lwb_gate_tablet_on_duty AFTER INSERT ON public.lwb_gate_duty FOR EACH ROW EXECUTE FUNCTION public.lwb_gate_tablet_on_duty();

-- ---------- the tablet, with its key ----------
-- The 8-digit code from Admin's screen turns this device into the gate tablet. Answer: its secret key, given once.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_pair(p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_gate_tablet%ROWTYPE; v_key text;
BEGIN
  SELECT * INTO r FROM public.lwb_gate_tablet WHERE removed_at IS NULL AND pair_hash IS NOT NULL AND pair_until > now() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'No tablet is being added now. Ask Admin for a new code.'); END IF;
  IF r.pair_tries >= 10 THEN RETURN jsonb_build_object('error', 'Too many wrong tries. Ask Admin for a new code.'); END IF;
  IF r.pair_hash <> public.lwb_gate_tablet_hash(coalesce(p_code,'')) THEN
    UPDATE public.lwb_gate_tablet SET pair_tries = pair_tries + 1 WHERE id = r.id;
    RETURN jsonb_build_object('error', 'Wrong code. Check it on Admin''s screen.');
  END IF;
  v_key := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  UPDATE public.lwb_gate_tablet SET key_hash = public.lwb_gate_tablet_hash(v_key), pair_hash = NULL, pair_until = NULL, paired_at = now(), last_seen = now() WHERE id = r.id;
  PERFORM public.lwb_gate_tablet_note(r.id, NULL, 'Tablet added');
  RETURN jsonb_build_object('key', v_key);
END;
$fn$;

-- All the tablet's lock screen shows. gone = removed by Admin.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_state(p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_t bigint := public.lwb_gate_tablet_of(p_key); g record; o record; a record; s record; d record;
BEGIN
  IF v_t IS NULL THEN RETURN jsonb_build_object('gone', true); END IF;
  UPDATE public.lwb_gate_tablet SET last_seen = now() WHERE id = v_t AND last_seen < now() - interval '1 minute';
  PERFORM public.lwb_gate_tablet_end(v_t, true);
  SELECT * INTO g FROM public.lwb_gate_tablet_target();
  SELECT * INTO o FROM public.lwb_gate_tablet_otp WHERE tablet_id = v_t;
  SELECT * INTO a FROM public.lwb_gate_tablet_ask WHERE tablet_id = v_t;
  SELECT x.session_id, x.user_id, x.locked_at INTO s FROM public.lwb_gate_tablet_session x WHERE x.tablet_id = v_t AND x.ended_at IS NULL ORDER BY x.opened_at DESC LIMIT 1;
  SELECT kind, created_by, coalesce(started_at, created_at) AS at INTO d FROM public.lwb_gate_duty WHERE id = g.duty_id;
  RETURN jsonb_build_object('now', now(),
    'target', CASE WHEN g.user_id IS NOT NULL THEN jsonb_build_object('id', g.user_id, 'name', public.lwb_gate_name(g.user_id),
        'end', right(public.lwb_gate_tablet_mobile(g.user_id), 4), 'duty', g.duty_id, 'pending', g.pending,
        'from', CASE WHEN g.pending THEN public.lwb_gate_name(g.from_user) END, 'kind', d.kind, 'at', d.at, 'by', public.lwb_gate_name(d.created_by),
        'auto', coalesce(o.auto_duty = g.duty_id, false)) END,
    'people', CASE WHEN g.user_id IS NULL THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', public.lwb_gate_name(p.id),
        'end', right(public.lwb_gate_tablet_mobile(p.id), 4)) ORDER BY p.full_name), '[]'::jsonb)
        FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'warehouse') END,
    'otp', CASE WHEN o.code_hash IS NOT NULL AND o.expires_at > now() THEN jsonb_build_object('user', o.user_id, 'until', o.expires_at,
        'wait', greatest(0, ceil(extract(epoch FROM o.sent_at + interval '45 seconds' - now())))::int) END,
    'ask', CASE WHEN a.ok_at > now() - interval '10 minutes' THEN jsonb_build_object('user', a.user_id, 'ok', true)
                WHEN a.asked_at > now() - interval '10 minutes' THEN jsonb_build_object('user', a.user_id, 'ok', false) END,
    'open', CASE WHEN s.session_id IS NOT NULL THEN jsonb_build_object('session', s.session_id, 'user', s.user_id, 'name', public.lwb_gate_name(s.user_id),
        'locked', s.locked_at IS NOT NULL, 'pin', EXISTS (SELECT 1 FROM public.lwb_gate_tablet_pin p WHERE p.user_id = s.user_id)) END);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_lock(p_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  UPDATE public.lwb_gate_tablet_session SET locked_at = now() WHERE tablet_id = public.lwb_gate_tablet_of(p_key) AND ended_at IS NULL AND locked_at IS NULL;
  RETURN FOUND;
END;
$fn$;

-- First time after the OTP: choose the PIN. Later: the PIN opens the locked tablet.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_pin(p_key text, p_pin text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_t bigint := public.lwb_gate_tablet_of(p_key); s public.lwb_gate_tablet_session%ROWTYPE; r public.lwb_gate_tablet_pin%ROWTYPE;
BEGIN
  IF coalesce(p_pin,'') !~ '^\d{4}$' THEN RETURN jsonb_build_object('error', 'Enter 4 digits.'); END IF;
  SELECT * INTO s FROM public.lwb_gate_tablet_session x WHERE x.tablet_id = v_t AND x.ended_at IS NULL ORDER BY x.opened_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND OR public.lwb_gate_tablet_live(s.session_id) = 'ended' OR (SELECT g.pending FROM public.lwb_gate_tablet_target() g) THEN
    RETURN jsonb_build_object('error', 'This login has ended. A new OTP is needed.', 'ended', true); END IF;
  SELECT * INTO r FROM public.lwb_gate_tablet_pin WHERE user_id = s.user_id FOR UPDATE;
  IF NOT FOUND THEN
    IF s.locked_at IS NOT NULL THEN
      PERFORM public.lwb_gate_tablet_end(v_t, false);
      RETURN jsonb_build_object('error', 'No PIN is set. A new OTP is needed.', 'ended', true);
    END IF;
    IF public.lwb_mpin_weak(p_pin) THEN RETURN jsonb_build_object('error', 'This PIN is too easy (like 1111 or 1234). Choose another.'); END IF;
    INSERT INTO public.lwb_gate_tablet_pin(user_id, pin_hash) VALUES (s.user_id, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)));
    RETURN jsonb_build_object('ok', true, 'set', true);
  END IF;
  IF r.pin_hash = extensions.crypt(p_pin, r.pin_hash) THEN
    UPDATE public.lwb_gate_tablet_pin SET fails = 0 WHERE user_id = s.user_id;
    UPDATE public.lwb_gate_tablet_session SET locked_at = NULL WHERE session_id = s.session_id;
    RETURN jsonb_build_object('ok', true);
  END IF;
  IF r.fails + 1 >= 5 THEN
    DELETE FROM public.lwb_gate_tablet_pin WHERE user_id = s.user_id;
    PERFORM public.lwb_gate_tablet_note(v_t, s.user_id, '5 wrong PINs');
    PERFORM public.lwb_gate_tablet_end(v_t, false);
    RETURN jsonb_build_object('error', '5 wrong tries. A new OTP is needed.', 'ended', true);
  END IF;
  UPDATE public.lwb_gate_tablet_pin SET fails = r.fails + 1 WHERE user_id = s.user_id;
  RETURN jsonb_build_object('error', 'Wrong PIN. ' || (4 - r.fails) || CASE WHEN r.fails = 3 THEN ' try' ELSE ' tries' END || ' left.');
END;
$fn$;

-- Take a waiting handover back on the tablet it was given from. The giver then enters his PIN again.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_cancel(p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_t bigint := public.lwb_gate_tablet_of(p_key); g record;
BEGIN
  SELECT * INTO g FROM public.lwb_gate_tablet_target();
  IF v_t IS NULL OR g.pending IS NOT TRUE THEN RETURN jsonb_build_object('error', 'No handover is waiting.'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lwb_gate_tablet_session s WHERE s.tablet_id = v_t AND s.user_id = g.from_user AND s.ended_at IS NULL) THEN
    RETURN jsonb_build_object('error', public.lwb_gate_name(g.from_user) || ' can cancel it from his phone.'); END IF;
  UPDATE public.lwb_gate_duty SET status = 'CANCELLED', ended_at = now() WHERE id = g.duty_id AND status = 'PENDING';
  UPDATE public.erp_notifications SET is_read = true WHERE user_id = g.user_id AND notification_type = 'GATE_HANDOVER' AND is_read = false;
  PERFORM public.lwb_gate_tablet_note(v_t, g.from_user, 'Handover to ' || public.lwb_gate_name(g.user_id) || ' cancelled');
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- May this person open the tablet now? '' = yes, else why not.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_why_not(p_tablet bigint, p_user uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE g record;
BEGIN
  IF p_tablet IS NULL THEN RETURN 'This tablet was removed by Admin.'; END IF;
  SELECT * INTO g FROM public.lwb_gate_tablet_target();
  IF g.user_id IS NOT NULL AND g.user_id IS DISTINCT FROM p_user THEN RETURN public.lwb_gate_name(g.user_id) || ' has Gate Pass now.'; END IF;
  IF public.lwb_gate_role(p_user) IS DISTINCT FROM 'warehouse' THEN RETURN 'Only an active Godown Manager can open the tablet.'; END IF;
  RETURN '';
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_ask(p_key text, p_user uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_t bigint := public.lwb_gate_tablet_of(p_key); w text := public.lwb_gate_tablet_why_not(v_t, p_user);
BEGIN
  IF w <> '' THEN RETURN jsonb_build_object('error', w); END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_gate_tablet_ask a WHERE a.tablet_id = v_t AND a.user_id = p_user AND a.asked_at > now() - interval '2 minutes') THEN
    RETURN jsonb_build_object('ok', true); END IF;
  INSERT INTO public.lwb_gate_tablet_ask(tablet_id, user_id, asked_at) VALUES (v_t, p_user, now())
  ON CONFLICT (tablet_id) DO UPDATE SET user_id = excluded.user_id, asked_at = excluded.asked_at, ok_at = NULL, ok_name = NULL;
  PERFORM public.lwb_gate_bell(public.lwb_gate_heads(), 'GATE_TABLET', 'Open the gate tablet for ' || public.lwb_gate_name(p_user),
    'The OTP did not come to ' || public.lwb_gate_name(p_user) || ' on WhatsApp. Open Gate Pass > Tablet and press Open tablet.');
  PERFORM public.lwb_gate_tablet_note(v_t, p_user, 'Asked to open without OTP');
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- ---------- only the Edge Function (service_role) ----------
-- Keeps the new code (its hash) after all limits. p_auto = sent by itself: only once for one duty.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_otp_put(p_key text, p_user uuid, p_auto boolean, p_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_t bigint := public.lwb_gate_tablet_of(p_key); w text := public.lwb_gate_tablet_why_not(v_t, p_user);
  o public.lwb_gate_tablet_otp%ROWTYPE; g record; v_mob text; v_new boolean;
BEGIN
  IF w <> '' THEN RETURN jsonb_build_object('error', w); END IF;
  PERFORM 1 FROM public.lwb_gate_tablet WHERE id = v_t FOR UPDATE;
  SELECT * INTO g FROM public.lwb_gate_tablet_target();
  SELECT * INTO o FROM public.lwb_gate_tablet_otp WHERE tablet_id = v_t;
  IF p_auto AND (g.duty_id IS NULL OR o.auto_duty = g.duty_id) THEN RETURN jsonb_build_object('skip', true); END IF;
  v_mob := public.lwb_gate_tablet_mobile(p_user);
  IF v_mob IS NULL THEN
    RETURN jsonb_build_object('error', 'No mobile number is saved for ' || public.lwb_gate_name(p_user) || '. Ask Admin to open.', 'no_mobile', true); END IF;
  IF o.user_id = p_user AND o.code_hash IS NOT NULL AND o.sent_at > now() - interval '45 seconds' THEN
    IF g.duty_id IS NOT NULL THEN UPDATE public.lwb_gate_tablet_otp SET auto_duty = g.duty_id WHERE tablet_id = v_t; END IF;
    RETURN jsonb_build_object('skip', true); END IF;
  v_new := o.window_start IS NULL OR o.window_start < now() - interval '1 hour';
  IF NOT v_new AND o.send_count >= 12 THEN RETURN jsonb_build_object('error', 'Too many OTPs in one hour. Ask Admin or Sales Head to open.'); END IF;
  INSERT INTO public.lwb_gate_tablet_otp(tablet_id, user_id, auto_duty, code_hash, expires_at, tries, sent_at, window_start, send_count)
  VALUES (v_t, p_user, g.duty_id, p_hash, now() + interval '5 minutes', 0, now(), now(), 1)
  ON CONFLICT (tablet_id) DO UPDATE SET user_id = excluded.user_id, auto_duty = excluded.auto_duty, code_hash = excluded.code_hash,
    expires_at = excluded.expires_at, tries = 0, sent_at = now(),
    window_start = CASE WHEN v_new THEN now() ELSE lwb_gate_tablet_otp.window_start END,
    send_count = CASE WHEN v_new THEN 1 ELSE lwb_gate_tablet_otp.send_count + 1 END;
  RETURN jsonb_build_object('mobile', v_mob);
END;
$fn$;

-- WhatsApp refused the message: the code is dropped, so Send OTP works again at once.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_otp_fail(p_key text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$ UPDATE public.lwb_gate_tablet_otp SET code_hash = NULL, expires_at = NULL WHERE tablet_id = public.lwb_gate_tablet_of(p_key) $fn$;

-- p_hash = typed code; NULL = opened by Admin / Sales Head. A right code or OK works once.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_check(p_key text, p_user uuid, p_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_t bigint := public.lwb_gate_tablet_of(p_key); w text := public.lwb_gate_tablet_why_not(v_t, p_user); o public.lwb_gate_tablet_otp%ROWTYPE; v_by text;
BEGIN
  IF w <> '' THEN RETURN jsonb_build_object('error', w); END IF;
  IF p_hash IS NULL THEN
    DELETE FROM public.lwb_gate_tablet_ask a WHERE a.tablet_id = v_t AND a.user_id = p_user AND a.ok_at > now() - interval '10 minutes' RETURNING a.ok_name INTO v_by;
    IF v_by IS NULL THEN RETURN jsonb_build_object('error', 'Not opened by Admin or Sales Head yet.'); END IF;
    RETURN jsonb_build_object('ok', true, 'how', 'Opened by ' || v_by || ', without OTP');
  END IF;
  SELECT * INTO o FROM public.lwb_gate_tablet_otp WHERE tablet_id = v_t FOR UPDATE;
  IF NOT FOUND OR o.user_id <> p_user OR o.code_hash IS NULL OR o.expires_at < now() THEN RETURN jsonb_build_object('error', 'OTP expired. Tap Resend OTP.'); END IF;
  IF o.tries >= 5 THEN RETURN jsonb_build_object('error', 'Too many wrong tries. Tap Resend OTP.'); END IF;
  IF o.code_hash <> p_hash THEN
    UPDATE public.lwb_gate_tablet_otp SET tries = tries + 1 WHERE tablet_id = v_t;
    RETURN jsonb_build_object('error', 'Wrong OTP. Check WhatsApp and try again.');
  END IF;
  UPDATE public.lwb_gate_tablet_otp SET code_hash = NULL, expires_at = NULL WHERE tablet_id = v_t;
  RETURN jsonb_build_object('ok', true, 'how', 'OTP on WhatsApp');
END;
$fn$;

-- The new login of this person belongs to the tablet; the duty starts / the handover is taken in the same step.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_open(p_key text, p_user uuid, p_session uuid, p_how text, p_new_pin boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_t bigint := public.lwb_gate_tablet_of(p_key); w text := public.lwb_gate_tablet_why_not(v_t, p_user); g record;
BEGIN
  IF w <> '' THEN RAISE EXCEPTION '%', w; END IF;
  SELECT * INTO g FROM public.lwb_gate_tablet_target();
  -- the duty functions work for auth.uid(): this person, only inside this transaction
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true), set_config('request.jwt.claims', jsonb_build_object('sub', p_user)::text, true);
  IF g.user_id IS NULL THEN PERFORM public.lwb_gate_start('Gate tablet');
  ELSIF g.pending THEN PERFORM public.lwb_gate_accept(g.duty_id); END IF;
  PERFORM public.lwb_gate_tablet_end(v_t, false);
  IF p_new_pin THEN DELETE FROM public.lwb_gate_tablet_pin WHERE user_id = p_user; END IF;
  INSERT INTO public.lwb_gate_tablet_session(session_id, tablet_id, user_id, day) VALUES (p_session, v_t, p_user, public.lwb_gate_today());
  DELETE FROM public.lwb_gate_tablet_ask WHERE tablet_id = v_t;
  PERFORM public.lwb_gate_tablet_note(v_t, p_user, p_how);
END;
$fn$;

-- ---------- Admin / Sales Head ----------
-- p_do: NULL = only show | ADD (Admin: 8-digit code, 10 minutes) | REMOVE (Admin) | LOCK (new OTP needed) | OPEN (without OTP)
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_admin(p_do text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := coalesce(public.lwb_gate_role(auth.uid()), ''); v_me text := public.lwb_gate_name(auth.uid());
  t public.lwb_gate_tablet%ROWTYPE; g record; a record; s record; v_code text; v_who uuid;
BEGIN
  IF v_role NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Admin / Sales Head only.'; END IF;
  IF p_do IN ('ADD','REMOVE') AND v_role <> 'admin' THEN RAISE EXCEPTION 'Only Admin can add or remove the tablet.'; END IF;
  IF p_do IS NOT NULL AND p_do NOT IN ('ADD','REMOVE','LOCK','OPEN') THEN RAISE EXCEPTION 'Unknown action.'; END IF;
  SELECT * INTO t FROM public.lwb_gate_tablet WHERE removed_at IS NULL FOR UPDATE;
  IF p_do = 'ADD' THEN
    IF t.paired_at IS NOT NULL THEN RAISE EXCEPTION 'A gate tablet is already added. Remove it first.'; END IF;
    v_code := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 100000000)::text, 8, '0');
    IF t.id IS NULL THEN INSERT INTO public.lwb_gate_tablet(added_by, added_name) VALUES (auth.uid(), v_me) RETURNING * INTO t; END IF;
    UPDATE public.lwb_gate_tablet SET pair_hash = public.lwb_gate_tablet_hash(v_code), pair_until = now() + interval '10 minutes', pair_tries = 0 WHERE id = t.id RETURNING * INTO t;
  ELSIF p_do IS NOT NULL THEN
    IF t.paired_at IS NULL THEN RAISE EXCEPTION 'No gate tablet is added.'; END IF;
    IF p_do = 'REMOVE' THEN
      PERFORM public.lwb_gate_tablet_end(t.id, false);
      UPDATE public.lwb_gate_tablet SET removed_at = now(), removed_name = v_me WHERE id = t.id;
      PERFORM public.lwb_gate_tablet_note(t.id, auth.uid(), 'Tablet removed');
      t := NULL;
    ELSIF p_do = 'LOCK' THEN
      PERFORM public.lwb_gate_tablet_end(t.id, false);
      UPDATE public.lwb_gate_tablet_otp SET code_hash = NULL, expires_at = NULL WHERE tablet_id = t.id;
      DELETE FROM public.lwb_gate_tablet_ask WHERE tablet_id = t.id;
      PERFORM public.lwb_gate_tablet_note(t.id, auth.uid(), 'Locked from the ERP');
    ELSE
      SELECT * INTO g FROM public.lwb_gate_tablet_target();
      SELECT * INTO a FROM public.lwb_gate_tablet_ask WHERE tablet_id = t.id AND asked_at > now() - interval '10 minutes';
      v_who := coalesce(g.user_id, a.user_id);
      IF v_who IS NULL THEN RAISE EXCEPTION 'Nobody has Gate Pass today. Assign it first.'; END IF;
      INSERT INTO public.lwb_gate_tablet_ask(tablet_id, user_id, ok_at, ok_name) VALUES (t.id, v_who, now(), v_me)
      ON CONFLICT (tablet_id) DO UPDATE SET user_id = excluded.user_id, ok_at = excluded.ok_at, ok_name = excluded.ok_name;
    END IF;
  END IF;
  IF t.id IS NOT NULL THEN PERFORM public.lwb_gate_tablet_end(t.id, true); END IF;
  -- Always filled, also without a tablet (no row = empty): an unfilled record is an error on the first run of a connection.
  SELECT * INTO g FROM public.lwb_gate_tablet_target();
  SELECT * INTO a FROM public.lwb_gate_tablet_ask WHERE tablet_id = t.id AND greatest(asked_at, ok_at) > now() - interval '10 minutes';
  SELECT public.lwb_gate_name(x.user_id) AS name, x.locked_at INTO s FROM public.lwb_gate_tablet_session x WHERE x.tablet_id = t.id AND x.ended_at IS NULL ORDER BY x.opened_at DESC LIMIT 1;
  RETURN jsonb_build_object('admin', v_role = 'admin', 'added', t.paired_at IS NOT NULL, 'code', v_code, 'last_seen', t.last_seen,
    'open', CASE WHEN t.id IS NOT NULL THEN s.name END, 'locked', CASE WHEN t.id IS NOT NULL THEN s.locked_at IS NOT NULL END,
    'waits', CASE WHEN t.id IS NOT NULL THEN public.lwb_gate_name(coalesce(g.user_id, a.user_id)) END,
    'asked', CASE WHEN t.id IS NOT NULL THEN coalesce(a.asked_at IS NOT NULL AND a.ok_at IS NULL, false) END,
    'allowed', CASE WHEN t.id IS NOT NULL THEN a.ok_at IS NOT NULL END,
    'log', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'who', l.who, 'what', l.what) ORDER BY l.id DESC), '[]'::jsonb)
            FROM (SELECT * FROM public.lwb_gate_tablet_log x WHERE x.at > now() - interval '7 days' ORDER BY x.id DESC LIMIT 30) l));
END;
$fn$;

-- ---------- a login opened on the tablet does only Gate Pass work ----------
-- Runs before every API call (from lwb_maintenance_gate). Any other login: one look-up, nothing changes.
CREATE OR REPLACE FUNCTION public.lwb_gate_tablet_gate(p_path text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_sid text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', ''); v text; v_rpc text; v_get boolean;
BEGIN
  IF v_sid !~ '^[0-9a-fA-F-]{36}$' THEN RETURN; END IF;
  v := public.lwb_gate_tablet_live(v_sid::uuid);
  IF v = 'none' THEN RETURN; END IF;
  v_rpc := coalesce(substring(coalesce(p_path,'') FROM '/rpc/([A-Za-z0-9_]+)/?$'), '');
  v_get := coalesce(current_setting('request.method', true), '') IN ('GET','HEAD');
  IF v_rpc IN ('lwb_login_otp_ok','lwb_maintenance_status','lwb_punch_status') THEN RETURN; END IF;
  IF v_get AND coalesce(p_path,'') ~ '/user_profiles$' THEN RETURN; END IF;
  IF v <> 'ok' THEN
    RAISE SQLSTATE 'PT403' USING MESSAGE = CASE v WHEN 'locked' THEN 'The gate tablet is locked.' ELSE 'This login on the gate tablet has ended.' END, HINT = 'lwb_gate_tablet';
  END IF;
  IF v_rpc IN ('lwb_gate_board','lwb_gate_dash','lwb_gate_extra','lwb_gate_handover','lwb_gate_cancel','lwb_gate_bill_need','lwb_gate_out_bills','lwb_gate_undo_out','lwb_gate_note',
      'lwb_gate_cash_add','lwb_gate_cash_cancel','lwb_gate_cash_out','lwb_gate_cash_get','lwb_gate_visit_in','lwb_gate_visit_out',
      'lwb_gate_pallet_board','lwb_gate_pallet_check','lwb_gate_pallet_in_add','lwb_gate_purchase_in_add','lwb_gate_purchase_in_list','lwb_gate_purchase_in_remove',
      'lwb_loading_qty_list','lwb_driver_pending_list','lwb_load_driver_choices','lwb_load_set_driver','lwb_dtrip_live','lwb_dtrip_gate_code',
      'lwb_purchase_damage_report','lwb_purchase_vehicle_mark','lwb_purchase_vehicle_time','lwb_purchase_check_batches',
      'lwb_gate_me','lwb_gate_return_add','lwb_gate_return_cancel','lwb_gate_return_driver','lwb_gate_return_list','lwb_office_driver_return_photos','lwb_office_list_driver_returns',
      'lwb_office_return_receipts','lwb_return_count','lwb_return_receive_lines','lwb_return_verify_list','lwb_return_verify_seen','lwb_review_driver_return','lwb_receive_return_goods3',
      'lwb_sku_aliases','lwb_my_brands','lwb_my_companies','lwb_page_trouble') THEN RETURN; END IF;
  IF v_get AND coalesce(p_path,'') ~ '/(lwb_goods_inward|lwb_goods_inward_items|lwb_purchase_checks|sku_master|dispatch_assignments)$' THEN RETURN; END IF;
  RAISE SQLSTATE 'PT403' USING MESSAGE = 'The gate tablet opens only Gate Pass work. Use your own phone for this.', HINT = 'lwb_gate_tablet_only';
END;
$fn$;

DO $patch$
DECLARE d text; a text := '  -- View as user (7 Dec 2026).';
  b text := '  PERFORM public.lwb_gate_tablet_gate(v_path);  -- a login opened on the gate tablet: only Gate Pass work (lwb_gate_tablet_setup.sql)' || chr(10);
BEGIN
  SELECT pg_get_functiondef('public.lwb_maintenance_gate()'::regprocedure) INTO d;
  IF position('lwb_gate_tablet_gate' IN d) = 0 THEN
    IF position(a IN d) = 0 THEN RAISE EXCEPTION 'lwb_gate_tablet: expected line not found in lwb_maintenance_gate'; END IF;
    EXECUTE replace(d, a, b || a);
  END IF;
END $patch$;

-- ---------- who may call what ----------
DO $do$ DECLARE f record; r text; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^lwb_gate_tablet_' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    r := CASE WHEN f.proname IN ('lwb_gate_tablet_pair','lwb_gate_tablet_state','lwb_gate_tablet_pin','lwb_gate_tablet_lock','lwb_gate_tablet_cancel','lwb_gate_tablet_ask') THEN 'anon'
              WHEN f.proname IN ('lwb_gate_tablet_admin','lwb_gate_tablet_gate') THEN 'authenticated'
              WHEN f.proname IN ('lwb_gate_tablet_otp_put','lwb_gate_tablet_otp_fail','lwb_gate_tablet_check','lwb_gate_tablet_open') THEN 'service_role' END;
    IF r IS NOT NULL THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', f.sig, r); END IF;
  END LOOP;
END $do$;

COMMIT;

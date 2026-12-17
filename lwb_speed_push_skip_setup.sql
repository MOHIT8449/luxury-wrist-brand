-- LUXURY WRIST BRAND ERP — speed: phone alerts only for people who have phone alerts on (17 Dec 2026).
-- Runs by itself on merge (Supabase apply workflow). Safe to run again. Changes no data.
-- Before: every new bell (about 1,150 a day) made the database call the lwb-web-push function, and each
-- call read the database about 8 times, even when the person had no phone with alerts turned on.
-- Only about 15 in 100 bells belong to someone with a phone that can get the alert, so about 85 in 100
-- of those calls did nothing but load the database. In a morning rush (many orders in one minute) this
-- made every page in the ERP slow (see PROJECT_HANDOFF.md, 17 Dec 2026).
-- Now: the bell is still saved for everyone exactly as before; the phone-alert job is made only when the
-- person has a phone with alerts on for https://luxurywristbrand.com (the only address alerts go to).
-- Everything else is the same as lwb_pay_hide_setup.sql's version (no push for a payment bell while hidden).
-- NOTE: if lwb_web_push_setup.sql or lwb_pay_hide_setup.sql is ever run again, run this file again after it.
DO $do$
BEGIN
  IF to_regclass('public.lwb_push_config') IS NULL OR to_regclass('public.lwb_push_jobs') IS NULL
     OR to_regclass('public.lwb_push_subscriptions') IS NULL THEN RETURN; END IF;
  IF to_regprocedure('public.lwb_pay_hidden()') IS NULL OR to_regprocedure('public.lwb_pay_note(text,text)') IS NULL THEN
    RAISE EXCEPTION 'Run lwb_pay_hide_setup.sql first';
  END IF;
  CREATE OR REPLACE FUNCTION public.lwb_push_enqueue()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
  BEGIN
   IF NOT EXISTS(SELECT 1 FROM public.lwb_push_config WHERE id=1 AND enabled AND vapid_public IS NOT NULL) THEN RETURN NEW; END IF;
   IF coalesce(NEW.is_read,false) OR upper(coalesce(NEW.notification_type,'')) LIKE 'CC\_%' ESCAPE '\' THEN RETURN NEW; END IF;
   -- Nobody to send to: no phone with alerts on for this person (the function would only skip it).
   IF NOT EXISTS(SELECT 1 FROM public.lwb_push_subscriptions s
                 WHERE s.user_id=NEW.user_id AND s.origin='https://luxurywristbrand.com') THEN RETURN NEW; END IF;
   IF public.lwb_pay_hidden() AND public.lwb_pay_note(NEW.notification_type, NEW.title) THEN RETURN NEW; END IF;
   INSERT INTO public.lwb_push_jobs(notification_id) VALUES(NEW.id::text) ON CONFLICT DO NOTHING;
   PERFORM public.lwb_push_notify(NEW.id::text);
   RETURN NEW;
  EXCEPTION WHEN OTHERS THEN RETURN NEW;
  END $$;
  REVOKE ALL ON FUNCTION public.lwb_push_enqueue() FROM PUBLIC,anon,authenticated;
END
$do$;
CREATE INDEX IF NOT EXISTS lwb_push_subscriptions_user_origin_idx ON public.lwb_push_subscriptions (user_id, origin);
SELECT 'push_skip_ready' AS status;

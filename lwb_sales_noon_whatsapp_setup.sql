-- LUXURY WRIST BRAND ERP — COCA-COLA SALES REPORT AT 1 PM AND 6:30 PM ON WHATSAPP TO ADMIN (Mohit, 2 Jan 2027)
--
-- Every day at 1 PM and again at 6:30 PM each Admin gets Coca-Cola sales as two images like the night report, up to that minute:
--   1. only salesmen
--   2. office and salesmen: salesmen, SALESMEN TOTAL, office (Sales Heads, Admin), OFFICE TOTAL, TOTAL
-- The second send of the day has "@2" at the end of its report_key in the log, so each image goes once per time.
-- Rajnigandha and Direct Vehicle images are never in it.
-- Numbers come from lwb_sales_day_docs (the night report), so both follow one rule. The night report is unchanged.
-- Run after lwb_sales_day_whatsapp_setup.sql. Own switch and time: Reports > WhatsApp Reports.
-- Edge Function lwb-daily-whatsapp, body {noon: date} -> lwb_sales_noon_claim(date); log lwb_daily_wa_log kind SALES_NOON
-- (not SALES_DAY: the night report reads that kind for "After last report").
-- Reads orders only. No order, stock, bill or money row changes. Runs by itself when merged. Safe to run again.

BEGIN;

ALTER TABLE public.lwb_daily_wa_config ADD COLUMN IF NOT EXISTS noon_on boolean NOT NULL DEFAULT true;
ALTER TABLE public.lwb_daily_wa_config ADD COLUMN IF NOT EXISTS noon_time time NOT NULL DEFAULT '13:00';
ALTER TABLE public.lwb_daily_wa_config ADD COLUMN IF NOT EXISTS noon_time2 time DEFAULT '18:30';   -- empty = once a day

-- The Coca-Cola by-person image of the night report, as two images, with the time in the Date row
CREATE OR REPLACE FUNCTION public.lwb_sales_noon_docs(p_date date, p_now timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE d jsonb; r jsonb; out jsonb := '[]'::jsonb; rows jsonb; sm jsonb; ofc jsonb; tail jsonb; tot jsonb; v_sm boolean;
  s numeric[]; t numeric[]; v_when text; top jsonb; r_sm jsonb; r_of jsonb;
BEGIN
  v_when := to_char(p_date, 'DD/MM/YYYY') || CASE WHEN (p_now AT TIME ZONE 'Asia/Kolkata')::date = p_date
              THEN ' · up to ' || to_char(p_now AT TIME ZONE 'Asia/Kolkata', 'FMHH12:MI AM') ELSE '' END;
  FOR d IN SELECT e FROM jsonb_array_elements(public.lwb_sales_day_docs(p_date)) WITH ORDINALITY z(e, n)
           WHERE e->>'key' = 'coca-people' ORDER BY n LOOP
    rows := '[]'::jsonb; sm := '[]'::jsonb; ofc := '[]'::jsonb; tail := '[]'::jsonb; tot := NULL; s := ARRAY[0, 0, 0];
    FOR r IN SELECT e FROM jsonb_array_elements(d->'doc'->'rows') WITH ORDINALITY z(e, n) ORDER BY n LOOP
      IF r->>0 = 'kv' AND r->>1 = 'Date' THEN
        rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Date', v_when));
      ELSIF r->>0 = 'th' THEN
        rows := rows || jsonb_build_array(r);
      ELSIF r->>0 = 'tr' AND coalesce((r->>2)::boolean, false) THEN
        tot := r;
      ELSIF r->>0 = 'tr' THEN
        v_sm := EXISTS (SELECT 1 FROM public.user_profiles p WHERE upper(btrim(p.full_name)) = r->1->>0 AND lower(btrim(p.role)) IN ('sales', 'salesman'));
        IF v_sm THEN
          sm := sm || jsonb_build_array(r);
          s := ARRAY[s[1] + public.lwb_sales_noon_n(r->1->>1), s[2] + public.lwb_sales_noon_n(r->1->>2), s[3] + public.lwb_sales_noon_n(r->1->>3)];
        ELSE ofc := ofc || jsonb_build_array(r); END IF;
      ELSE
        tail := tail || jsonb_build_array(r);
      END IF;
    END LOOP;
    IF tot IS NOT NULL THEN
      -- office = total less salesmen, so the three totals always agree
      t := ARRAY[public.lwb_sales_noon_n(tot->1->>1), public.lwb_sales_noon_n(tot->1->>2), public.lwb_sales_noon_n(tot->1->>3)];
      r_sm := jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('SALESMEN TOTAL', s[1]::text, public.lwb_wa_num(s[2]), public.lwb_wa_inr(s[3])), true));
      r_of := jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('OFFICE TOTAL', (t[1] - s[1])::text, public.lwb_wa_num(t[2] - s[2]), public.lwb_wa_inr(t[3] - s[3])), true));
      top := rows;
      -- the notes (not approved yet ...) are about all orders, so only the full image has them
      out := out || jsonb_build_array(
        jsonb_build_object('key', 'coca-salesmen', 'title', 'Coca-Cola sales: only salesmen',
          'doc', jsonb_build_object('who', 'COCA-COLA · ONLY SALESMEN', 'rows', top || sm || r_sm)),
        jsonb_build_object('key', 'coca-people', 'title', 'Coca-Cola sales: office and salesmen',
          'doc', jsonb_build_object('who', 'COCA-COLA · OFFICE & SALESMEN', 'rows', top || sm || r_sm || ofc || r_of || jsonb_build_array(tot) || tail)));
    END IF;
  END LOOP;
  RETURN out;
END;
$fn$;

-- "₹ 2,13,100" -> 213100; "No sale" -> 0
CREATE OR REPLACE FUNCTION public.lwb_sales_noon_n(p text)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT coalesce(nullif(regexp_replace(coalesce(p, ''), '[^0-9.-]', '', 'g'), '')::numeric, 0) $fn$;

-- Which send of the day it is: '' = first time, '@2' = second time
CREATE OR REPLACE FUNCTION public.lwb_sales_noon_slot(p_now timestamptz)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN (p_now AT TIME ZONE 'Asia/Kolkata')::time >= c.noon_time2 THEN '@2' ELSE '' END FROM public.lwb_daily_wa_config c WHERE c.id = 1
$fn$;

-- Edge Function: what to send. Each image once per time per Admin; FAILED may go again. p_test_user = only to that Admin.
DROP FUNCTION IF EXISTS public.lwb_sales_noon_claim(date, uuid);
CREATE OR REPLACE FUNCTION public.lwb_sales_noon_claim(p_date date, p_test_user uuid DEFAULT NULL, p_now timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE d jsonb; u record; v_id bigint; out jsonb := '[]'::jsonb; docs jsonb := public.lwb_sales_noon_docs(p_date, p_now);
  v_slot text := public.lwb_sales_noon_slot(p_now);
BEGIN
  FOR u IN SELECT p.id, coalesce(nullif(btrim(p.full_name), ''), 'Admin') AS name, public.lwb_daily_wa_mobile(p.mobile::text) AS mobile
           FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'admin'
             AND (p_test_user IS NULL OR p.id = p_test_user) AND public.lwb_daily_wa_mobile(p.mobile::text) IS NOT NULL LOOP
    FOR d IN SELECT e FROM jsonb_array_elements(docs) WITH ORDINALITY z(e, n) ORDER BY n LOOP
      v_id := NULL;
      INSERT INTO public.lwb_daily_wa_log(report_date, kind, report_key, user_id, name, mobile, test)
      VALUES (p_date, 'SALES_NOON', (d->>'key') || v_slot, u.id, u.name || ' (' || (d->>'title') || ')', right(u.mobile, 4), p_test_user IS NOT NULL)
      ON CONFLICT (report_date, kind, report_key, user_id) WHERE NOT test DO NOTHING RETURNING id INTO v_id;
      IF v_id IS NULL THEN
        UPDATE public.lwb_daily_wa_log l SET status = 'QUEUED', error = NULL, created_at = now()
        WHERE l.report_date = p_date AND l.kind = 'SALES_NOON' AND l.report_key = (d->>'key') || v_slot AND l.user_id = u.id AND NOT l.test AND l.status = 'FAILED'
        RETURNING l.id INTO v_id;
      END IF;
      CONTINUE WHEN v_id IS NULL;
      out := out || jsonb_build_array(jsonb_build_object('id', v_id, 'to', '91' || u.mobile, 'kind', 'SALES_NOON', 'title', d->>'title', 'doc', d->'doc', 'pdf', false));
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('date', p_date, 'test', p_test_user IS NOT NULL,
    'template', (SELECT template FROM public.lwb_daily_wa_config WHERE id = 1),
    'template_doc', (SELECT template_doc FROM public.lwb_daily_wa_config WHERE id = 1),
    'lang', (SELECT lang FROM public.lwb_daily_wa_config WHERE id = 1), 'messages', out);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_sales_noon_call(p_date date, p_test_user uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE c public.lwb_daily_wa_config;
BEGIN
  SELECT * INTO c FROM public.lwb_daily_wa_config WHERE id = 1;
  IF c.id IS NULL OR to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL THEN RETURN false; END IF;
  EXECUTE 'SELECT net.http_post(url := $1, body := $3, params := ''{}''::jsonb, headers := $2, timeout_milliseconds := 120000)'
    USING c.project_url || '/functions/v1/lwb-daily-whatsapp',
          jsonb_build_object('Content-Type', 'application/json', 'x-lwb-wa-secret', c.webhook_secret),
          jsonb_strip_nulls(jsonb_build_object('noon', p_date::text, 'test_user', p_test_user));
  RETURN true;
END;
$fn$;

-- cron every 5 minutes: from each set time, for one hour, while an image is not sent (also tries a failed one again)
CREATE OR REPLACE FUNCTION public.lwb_sales_noon_tick(p_now timestamptz DEFAULT now())
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE c public.lwb_daily_wa_config; v_ist timestamp := p_now AT TIME ZONE 'Asia/Kolkata'; v_day date := v_ist::date; v_slot text := public.lwb_sales_noon_slot(p_now); v_from timestamp;
BEGIN
  SELECT * INTO c FROM public.lwb_daily_wa_config WHERE id = 1;
  v_from := v_day + CASE WHEN v_slot = '@2' THEN c.noon_time2 ELSE c.noon_time END;
  IF c.id IS NULL OR NOT c.noon_on OR v_ist < v_from OR v_ist >= v_from + interval '1 hour' THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_daily_wa_log l WHERE l.kind = 'SALES_NOON' AND NOT l.test AND l.report_date = v_day AND (l.report_key LIKE '%@2') = (v_slot = '@2'))
     AND NOT EXISTS (SELECT 1 FROM public.lwb_daily_wa_log l WHERE l.kind = 'SALES_NOON' AND NOT l.test AND l.report_date = v_day AND (l.report_key LIKE '%@2') = (v_slot = '@2')
                       AND l.status = 'FAILED') THEN
    RETURN false;
  END IF;
  RETURN public.lwb_sales_noon_call(v_day);
END;
$fn$;

-- WhatsApp Reports page (Admin)
CREATE OR REPLACE FUNCTION public.lwb_sales_noon_page()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_daily_wa_admin() THEN RAISE EXCEPTION 'WhatsApp Reports is for Admin only'; END IF;
  RETURN (SELECT jsonb_build_object('on', c.noon_on, 'time', to_char(c.noon_time, 'HH24:MI'), 'time2', to_char(c.noon_time2, 'HH24:MI')) FROM public.lwb_daily_wa_config c WHERE c.id = 1);
END;
$fn$;

DROP FUNCTION IF EXISTS public.lwb_sales_noon_save(boolean, text);
CREATE OR REPLACE FUNCTION public.lwb_sales_noon_save(p_on boolean, p_time text, p_time2 text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_t time; v_t2 time;
BEGIN
  IF NOT public.lwb_daily_wa_admin() THEN RAISE EXCEPTION 'Only Admin can change WhatsApp Reports'; END IF;
  BEGIN v_t := btrim(p_time)::time; EXCEPTION WHEN others THEN v_t := NULL; END;
  IF v_t IS NULL OR v_t > time '22:55' THEN RAISE EXCEPTION 'Choose a time up to 10:55 PM'; END IF;
  IF nullif(btrim(p_time2), '') IS NOT NULL THEN
    BEGIN v_t2 := btrim(p_time2)::time; EXCEPTION WHEN others THEN v_t2 := NULL; END;
    IF v_t2 IS NULL OR v_t2 > time '22:55' THEN RAISE EXCEPTION 'Choose a time up to 10:55 PM'; END IF;
    IF v_t2 <= v_t THEN RAISE EXCEPTION 'The second time must be later than the first'; END IF;
  END IF;
  UPDATE public.lwb_daily_wa_config SET noon_on = coalesce(p_on, false), noon_time = v_t, noon_time2 = v_t2, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_sales_noon_test()
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_daily_wa_admin() THEN RAISE EXCEPTION 'Only Admin can send WhatsApp Reports'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND public.lwb_daily_wa_mobile(p.mobile::text) IS NOT NULL) THEN
    RAISE EXCEPTION 'Your login has no Login Mobile. Add it in Manage Users first.';
  END IF;
  IF NOT public.lwb_sales_noon_call((now() AT TIME ZONE 'Asia/Kolkata')::date, auth.uid()) THEN
    RAISE EXCEPTION 'Sending is not set up on the server (pg_net)';
  END IF;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_sales_noon_n(text), public.lwb_sales_noon_docs(date, timestamptz), public.lwb_sales_noon_slot(timestamptz), public.lwb_sales_noon_claim(date, uuid, timestamptz),
  public.lwb_sales_noon_call(date, uuid), public.lwb_sales_noon_tick(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_sales_noon_page(), public.lwb_sales_noon_save(boolean, text, text), public.lwb_sales_noon_test() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_sales_noon_page(), public.lwb_sales_noon_save(boolean, text, text), public.lwb_sales_noon_test() TO authenticated;
DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.lwb_sales_noon_claim(date, uuid, timestamptz) TO service_role;
  END IF;
END $g$;

DO $c$ BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lwb_sales_noon_whatsapp') THEN
      PERFORM cron.schedule('lwb_sales_noon_whatsapp', '*/5 * * * *', 'SELECT public.lwb_sales_noon_tick()');
    END IF;
  END IF;
END $c$;

COMMIT;

NOTIFY pgrst, 'reload schema';

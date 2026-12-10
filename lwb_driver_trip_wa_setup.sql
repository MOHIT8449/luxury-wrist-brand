-- Driver WhatsApp "Out for delivery" + 📍 Reached link (Mohit, 10 Dec 2026).
-- Mohit: "गाड़ी आउट फ़ॉर डिलीवरी हो तो ड्राइवर को WhatsApp जाए, पार्टी की लोकेशन, और 'पहुँच गया' दबाए तो
--         उसकी GPS लोकेशन सेव हो ... एडमिन में एक-आध मैसेज टेस्टिंग के लिए डालो।"
--
--   * When a vehicle leaves the godown (GPS trip event LEFT_GODOWN, lwb_gps_trip_events_setup.sql), each
--     undelivered loaded PO of that vehicle sends ONE WhatsApp to its driver (dispatch driver mobile):
--     PO, party, vehicle, cases, party map link and a "📍 Reached" button that opens
--     https://luxurywristbrand.com/driver-delivery.html?reach=<order> (lwb_driver_reached saves his phone GPS).
--   * Sent by the Edge Function lwb-driver-trip-wa with the approved Meta template lwb_driver_out_for_delivery
--     (same WhatsApp number / secrets as the daily reports). Until Meta approves it, real sends fail and are
--     logged FAILED; the Admin TEST goes as a normal message (WhatsApp delivers that only if Admin sent any
--     message to the business number in the last 24 hours).
--   * lwb_trip_wa_test(): Admin sends a sample (latest out-for-delivery PO) to his own Login Mobile.
--   * lwb_trip_wa_last(): Admin sees the result of the last sends.
-- Needs lwb_daily_whatsapp_setup.sql (secret + project URL) and lwb_gps_trip_events_setup.sql. Safe to run again.
BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_trip_wa_config (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  auto_on boolean NOT NULL DEFAULT true,
  template text NOT NULL DEFAULT 'lwb_driver_out_for_delivery',
  lang text NOT NULL DEFAULT 'en'
);
INSERT INTO public.lwb_trip_wa_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.lwb_trip_wa_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_trip_wa_config FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_trip_wa_log (
  id bigserial PRIMARY KEY,
  order_id uuid,
  order_no text,
  name text,
  mobile text,                -- last 4 digits only
  test boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENT','FAILED')),
  how text,                   -- template / text
  wa_message_id text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_trip_wa_log_once ON public.lwb_trip_wa_log (order_id) WHERE NOT test;
ALTER TABLE public.lwb_trip_wa_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_trip_wa_log FROM PUBLIC, anon, authenticated;

-- One message as the Edge Function needs it.
CREATE OR REPLACE FUNCTION public.lwb_trip_wa_msg(p_order_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'party', o.customer_name,
    'vehicle', upper(regexp_replace(coalesce(a.vehicle_no,''), '[^A-Za-z0-9]', '', 'g')),
    'cases', coalesce((SELECT round(sum(coalesce(i.approved_qty, i.ordered_qty, 0)))::text FROM public.order_items i WHERE i.order_id = o.id), ''),
    'map', CASE WHEN cm.geo_lat IS NOT NULL THEN 'https://maps.google.com/?q=' || round(cm.geo_lat::numeric, 6) || ',' || round(cm.geo_lng::numeric, 6) END,
    'driver_mobile', a.driver_mobile, 'driver_name', a.driver_name)
  FROM public.orders o
  JOIN public.dispatch_assignments a ON a.order_id = o.id
  LEFT JOIN LATERAL (SELECT cc.geo_lat, cc.geo_lng FROM public.lwb_customer_master cc
                     WHERE lower(btrim(cc.customer_name)) = lower(btrim(o.customer_name)) AND cc.geo_lat IS NOT NULL
                     ORDER BY cc.customer_code LIMIT 1) cm ON true
  WHERE o.id = p_order_id
  LIMIT 1;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_trip_wa_msg(uuid) FROM PUBLIC, anon, authenticated;

-- Hand the messages to the Edge Function (after this transaction commits).
CREATE OR REPLACE FUNCTION public.lwb_trip_wa_call(p_msgs jsonb)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE c record; t public.lwb_trip_wa_config%ROWTYPE;
BEGIN
  IF jsonb_array_length(coalesce(p_msgs, '[]'::jsonb)) = 0 THEN RETURN false; END IF;
  IF to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL OR to_regclass('public.lwb_daily_wa_config') IS NULL THEN RETURN false; END IF;
  EXECUTE 'SELECT project_url, webhook_secret FROM public.lwb_daily_wa_config WHERE id = 1' INTO c;
  SELECT * INTO t FROM public.lwb_trip_wa_config WHERE id = 1;
  EXECUTE 'SELECT net.http_post(url := $1, body := $3, params := ''{}''::jsonb, headers := $2, timeout_milliseconds := 60000)'
    USING c.project_url || '/functions/v1/lwb-driver-trip-wa',
          jsonb_build_object('Content-Type', 'application/json', 'x-lwb-wa-secret', c.webhook_secret),
          jsonb_build_object('template', t.template, 'lang', t.lang, 'messages', p_msgs);
  RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_trip_wa_call(jsonb) FROM PUBLIC, anon, authenticated;

-- Edge Function: SENT / FAILED.
CREATE OR REPLACE FUNCTION public.lwb_trip_wa_mark(p_id bigint, p_ok boolean, p_how text DEFAULT NULL, p_wa_id text DEFAULT NULL, p_error text DEFAULT NULL)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
  UPDATE public.lwb_trip_wa_log SET status = CASE WHEN p_ok THEN 'SENT' ELSE 'FAILED' END, how = p_how,
    wa_message_id = p_wa_id, error = left(p_error, 300), done_at = now() WHERE id = p_id;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_trip_wa_mark(bigint, boolean, text, text, text) FROM PUBLIC, anon, authenticated;
DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.lwb_trip_wa_mark(bigint, boolean, text, text, text) TO service_role;
  END IF;
END $g$;

-- Vehicle left the godown: one WhatsApp per undelivered loaded PO of that vehicle, to its driver.
CREATE OR REPLACE FUNCTION public.lwb_trip_wa_on_out()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE r record; m jsonb; v_to text; v_id bigint; out jsonb := '[]'::jsonb;
BEGIN
  IF NEW.kind <> 'LEFT_GODOWN' OR NOT coalesce((SELECT auto_on FROM public.lwb_trip_wa_config WHERE id = 1), false) THEN RETURN NEW; END IF;
  FOR r IN
    SELECT DISTINCT ON (o.id) o.id FROM public.dispatch_assignments a
    JOIN public.orders o ON o.id = a.order_id
    LEFT JOIN public.lwb_delivery_reports dr ON dr.order_id = o.id
    WHERE upper(regexp_replace(coalesce(a.vehicle_no,''), '[^A-Za-z0-9]', '', 'g')) = NEW.vehicle_key
      AND dr.id IS NULL AND lower(coalesce(o.status,'')) IN ('loaded', 'invoiced', 'dispatched')
      AND coalesce(a.loading_completed_at, o.order_date::timestamptz) > now() - interval '3 days'
    ORDER BY o.id
  LOOP
    m := public.lwb_trip_wa_msg(r.id);
    v_to := CASE WHEN length(regexp_replace(coalesce(m->>'driver_mobile',''), '\D', '', 'g')) >= 10
                  AND right(regexp_replace(m->>'driver_mobile', '\D', '', 'g'), 10) ~ '^[6-9]'
                 THEN right(regexp_replace(m->>'driver_mobile', '\D', '', 'g'), 10) END;
    CONTINUE WHEN v_to IS NULL;
    v_id := NULL;
    INSERT INTO public.lwb_trip_wa_log (order_id, order_no, name, mobile) VALUES (r.id, m->>'order_no', m->>'driver_name', right(v_to, 4))
    ON CONFLICT (order_id) WHERE NOT test DO NOTHING RETURNING id INTO v_id;
    CONTINUE WHEN v_id IS NULL;
    out := out || jsonb_build_array(m - 'driver_mobile' || jsonb_build_object('id', v_id, 'to', '91' || v_to, 'test', false));
  END LOOP;
  PERFORM public.lwb_trip_wa_call(out);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;   -- never stop GPS trip tracking because of WhatsApp
END $fn$;
DROP TRIGGER IF EXISTS trg_lwb_trip_wa_on_out ON public.lwb_gps_events;
CREATE TRIGGER trg_lwb_trip_wa_on_out AFTER INSERT ON public.lwb_gps_events
  FOR EACH ROW EXECUTE FUNCTION public.lwb_trip_wa_on_out();

-- Admin: a sample to my own WhatsApp (latest loaded PO with a vehicle).
CREATE OR REPLACE FUNCTION public.lwb_trip_wa_test()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_role text; v_to text; v_name text; v_order uuid; m jsonb; v_id bigint;
BEGIN
  SELECT lower(btrim(p.role)), right(regexp_replace(coalesce(p.mobile::text,''), '\D', '', 'g'), 10), p.full_name
  INTO v_role, v_to, v_name FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Only Admin can send a test'; END IF;
  IF v_to IS NULL OR v_to !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Your login has no Login Mobile. Add it in Manage Users first.'; END IF;
  SELECT o.id INTO v_order FROM public.orders o JOIN public.dispatch_assignments a ON a.order_id = o.id
  WHERE nullif(btrim(a.vehicle_no), '') IS NOT NULL AND lower(coalesce(o.status,'')) NOT IN ('cancelled','canceled','rejected')
  ORDER BY (lower(coalesce(o.status,'')) IN ('loaded','invoiced','dispatched')) DESC, a.loading_completed_at DESC NULLS LAST, o.created_at DESC
  LIMIT 1;
  IF v_order IS NULL THEN RAISE EXCEPTION 'No PO with a vehicle found for the sample'; END IF;
  m := public.lwb_trip_wa_msg(v_order);
  INSERT INTO public.lwb_trip_wa_log (order_id, order_no, name, mobile, test)
  VALUES (v_order, m->>'order_no', coalesce(v_name, 'Admin') || ' (test)', right(v_to, 4), true) RETURNING id INTO v_id;
  PERFORM public.lwb_trip_wa_call(jsonb_build_array(m - 'driver_mobile' || jsonb_build_object('id', v_id, 'to', '91' || v_to, 'test', true)));
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'order_no', m->>'order_no', 'party', m->>'party', 'mobile', right(v_to, 4));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_trip_wa_test() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_trip_wa_test() TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_trip_wa_last()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF (SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true) IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only Admin';
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'order_no', l.order_no, 'name', l.name, 'mobile', l.mobile, 'test', l.test,
            'status', l.status, 'how', l.how, 'error', l.error, 'at', l.created_at) ORDER BY l.id DESC), '[]'::jsonb)
          FROM (SELECT * FROM public.lwb_trip_wa_log ORDER BY id DESC LIMIT 20) l);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_trip_wa_last() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_trip_wa_last() TO authenticated;

COMMIT;

SELECT 'driver trip WhatsApp' AS item, to_regprocedure('public.lwb_trip_wa_test()') IS NOT NULL AS ok;

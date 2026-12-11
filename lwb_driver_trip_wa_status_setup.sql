-- Driver WhatsApp: real delivery result + Admin test only when WhatsApp allows it (Mohit, 11 Dec 2026).
-- Mohit: "Send test to me दो बार दबाया, मैसेज नहीं आया".
-- Cause: a normal (text) WhatsApp is accepted by Meta even when it cannot be delivered (no message from that
-- person in the last 24 hours); Meta tells the real result later on the webhook (lwb-wa-order), which ignored it.
--   * lwb_trip_wa_status(wa_id, status, error): webhook writes delivered / read / failed on lwb_trip_wa_log.
--   * lwb_trip_wa_test(): looks at the WhatsApp order chat (lwb_wa_seen) - did Admin's mobile write to the business
--     number in the last 24 hours? Yes = normal message; no = template (needs Meta approval), and the page says
--     to send "hi" first.
-- Needs lwb_driver_trip_wa_setup.sql. Safe to run again.
BEGIN;

ALTER TABLE public.lwb_trip_wa_log ADD COLUMN IF NOT EXISTS wa_status text;
ALTER TABLE public.lwb_trip_wa_log ADD COLUMN IF NOT EXISTS wa_status_at timestamptz;
ALTER TABLE public.lwb_trip_wa_log ADD COLUMN IF NOT EXISTS open_window boolean;
CREATE INDEX IF NOT EXISTS lwb_trip_wa_log_wa_idx ON public.lwb_trip_wa_log (wa_message_id) WHERE wa_message_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.lwb_trip_wa_status(p_wa_id text, p_status text, p_error text DEFAULT NULL)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
  UPDATE public.lwb_trip_wa_log SET
    wa_status = CASE WHEN wa_status = 'read' AND p_status = 'delivered' THEN wa_status ELSE lower(p_status) END,
    wa_status_at = now(),
    status = CASE WHEN lower(p_status) = 'failed' THEN 'FAILED' ELSE status END,
    error = CASE WHEN lower(p_status) = 'failed' THEN left(coalesce(p_error, 'WhatsApp could not deliver'), 300) ELSE error END
  WHERE wa_message_id = p_wa_id AND lower(coalesce(p_status, '')) IN ('sent', 'delivered', 'read', 'failed');
$fn$;
REVOKE ALL ON FUNCTION public.lwb_trip_wa_status(text, text, text) FROM PUBLIC, anon, authenticated;
DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.lwb_trip_wa_status(text, text, text) TO service_role;
  END IF;
END $g$;

-- Did this mobile write to the business WhatsApp number in the last 24 hours (order chat keeps message ids 3 days)?
CREATE OR REPLACE FUNCTION public.lwb_trip_wa_window(p_mobile10 text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE ok boolean := false;
BEGIN
  IF to_regclass('public.lwb_wa_seen') IS NULL THEN RETURN false; END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.lwb_wa_seen WHERE mobile = $1 AND at > now() - interval ''23 hours 50 minutes'')' INTO ok USING p_mobile10;
  RETURN ok;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_trip_wa_window(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_trip_wa_test()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_role text; v_to text; v_name text; v_order uuid; m jsonb; v_id bigint; v_win boolean;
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
  v_win := public.lwb_trip_wa_window(v_to);
  m := public.lwb_trip_wa_msg(v_order);
  INSERT INTO public.lwb_trip_wa_log (order_id, order_no, name, mobile, test, open_window)
  VALUES (v_order, m->>'order_no', coalesce(v_name, 'Admin') || ' (test)', right(v_to, 4), true, v_win) RETURNING id INTO v_id;
  PERFORM public.lwb_trip_wa_call(jsonb_build_array(m - 'driver_mobile' || jsonb_build_object('id', v_id, 'to', '91' || v_to, 'test', true, 'window', v_win)));
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'order_no', m->>'order_no', 'party', m->>'party', 'mobile', right(v_to, 4), 'window', v_win);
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
            'status', l.status, 'how', l.how, 'error', l.error, 'at', l.created_at, 'wa_status', l.wa_status, 'window', l.open_window) ORDER BY l.id DESC), '[]'::jsonb)
          FROM (SELECT * FROM public.lwb_trip_wa_log ORDER BY id DESC LIMIT 20) l);
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_trip_wa_last() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_trip_wa_last() TO authenticated;

COMMIT;

SELECT 'driver WhatsApp status' AS item, to_regprocedure('public.lwb_trip_wa_status(text,text,text)') IS NOT NULL AS ok;

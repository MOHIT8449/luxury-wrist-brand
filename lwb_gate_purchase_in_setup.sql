-- LUXURY WRIST BRAND ERP — GATE PASS: ADD PURCHASE (Mohit, 28 Dec 2026)
--
-- Mohit: the Gate Pass person has two jobs: Pending out for delivery, and the purchase vehicles that come in. Every
-- vehicle that comes is written at the gate at once: invoice number, vehicle number, driver name, driver mobile.
-- The full purchase bill (SKUs, amounts) is still made by the office in Goods Inward, often hours later.
--   lwb_gate_purchase_in                 one row per vehicle that came (removed_at = taken back)
--   lwb_gate_purchase_in_list(range)     TODAY / YDAY / WEEK -> {rows:[...], known:[{v,d,m}]}; bill = same invoice number is in Goods Inward
--   lwb_gate_purchase_in_add(invoice, vehicle, driver, mobile)   today's holder or Admin
--   lwb_gate_purchase_in_remove(id)      today's wrong entry, by the same people
-- Same day (Mohit): every vehicle added is told to Admin, Sales Head and Accounts, and New Purchase fills itself from it.
--   lwb_gate_purchase_bell               trigger: bell GATE_PURCHASE_IN to them; read by itself when removed or its bill is made
--   lwb_gate_purchase_pending()          vehicles of the last 15 days without a purchase bill (Admin, Sales Head, Accounts)
--   lwb_gate_purchase_in_done(id)        its bill is made (New Purchase saved it, or the number at the gate was wrong)
-- No stock, bill, payment or Goods Inward row is changed. The gate register gets one line per vehicle.
-- Needs: lwb_gate_pass_setup.sql, lwb_gate_bill_check_setup.sql. Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_gate_purchase_in (
  id            bigserial PRIMARY KEY,
  day           date NOT NULL,
  at            timestamptz NOT NULL DEFAULT now(),
  invoice_no    text NOT NULL CHECK (length(invoice_no) BETWEEN 1 AND 60),
  vehicle_no    text NOT NULL CHECK (length(vehicle_no) BETWEEN 4 AND 20),
  driver_name   text CHECK (driver_name IS NULL OR length(driver_name) <= 80),
  driver_mobile text CHECK (driver_mobile IS NULL OR driver_mobile ~ '^[0-9]{10}$'),
  log_id        bigint,
  by_user       uuid NOT NULL,
  by_name       text,
  removed_at    timestamptz,
  removed_by    uuid
);
ALTER TABLE public.lwb_gate_purchase_in ADD COLUMN IF NOT EXISTS done_at timestamptz;
ALTER TABLE public.lwb_gate_purchase_in ADD COLUMN IF NOT EXISTS done_by uuid;
CREATE INDEX IF NOT EXISTS lwb_gate_purchase_in_day ON public.lwb_gate_purchase_in (day DESC);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_gate_purchase_in_once ON public.lwb_gate_purchase_in (upper(invoice_no), vehicle_no) WHERE removed_at IS NULL;
ALTER TABLE public.lwb_gate_purchase_in ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gate_purchase_in FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_gate_purchase_in_id_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_gate_purchase_in_list(p_range text DEFAULT 'TODAY')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_r text := upper(btrim(coalesce(p_range, 'TODAY'))); v_day date := public.lwb_gate_today(); v_from date; v_to date;
  v_rows jsonb; v_known jsonb;
BEGIN
  IF NOT (public.lwb_gate_is_holder(auth.uid()) OR coalesce(public.lwb_gate_role(auth.uid()), '') IN ('admin', 'manager')) THEN
    RAISE EXCEPTION 'Only today''s gate duty holder, Sales Head or Admin.';
  END IF;
  IF v_r NOT IN ('TODAY', 'YDAY', 'WEEK') THEN RAISE EXCEPTION 'Pick Today, Yesterday or Last 7 days.'; END IF;
  v_from := CASE v_r WHEN 'TODAY' THEN v_day WHEN 'YDAY' THEN v_day - 1 ELSE v_day - 6 END;
  v_to := CASE v_r WHEN 'YDAY' THEN v_day - 1 ELSE v_day END;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'at', p.at, 'day', p.day, 'inv', p.invoice_no, 'veh', p.vehicle_no,
           'driver', p.driver_name, 'mobile', p.driver_mobile, 'by', p.by_name, 'mine', p.day = v_day,
           'bill', p.done_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.lwb_goods_inward g WHERE upper(btrim(g.invoice_no)) = upper(p.invoice_no)
                           AND g.received_date >= p.day - 30))
         ORDER BY p.at DESC), '[]')
  INTO v_rows FROM public.lwb_gate_purchase_in p WHERE p.removed_at IS NULL AND p.day BETWEEN v_from AND v_to;
  -- the driver who came last with a vehicle, to fill his name and mobile when the same vehicle comes again
  IF v_r = 'TODAY' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('v', k.v, 'd', k.d, 'm', k.m)), '[]') INTO v_known FROM (
      SELECT DISTINCT ON (x.v) x.v, x.d, x.m FROM (
        SELECT upper(regexp_replace(coalesce(g.vehicle_no, ''), '[^A-Za-z0-9]', '', 'g')) AS v, nullif(btrim(g.driver_name), '') AS d,
               nullif(btrim(g.driver_mobile), '') AS m, g.created_at AS at
        FROM public.lwb_goods_inward g WHERE g.created_at >= now() - interval '90 days'
        UNION ALL
        SELECT p.vehicle_no, p.driver_name, p.driver_mobile, p.at FROM public.lwb_gate_purchase_in p
        WHERE p.removed_at IS NULL AND p.at >= now() - interval '90 days') x
      WHERE x.v <> '' AND x.d IS NOT NULL ORDER BY x.v, x.at DESC LIMIT 500) k;
  END IF;
  RETURN jsonb_build_object('rows', v_rows, 'known', coalesce(v_known, '[]'::jsonb));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_purchase_in_add(p_invoice text, p_vehicle text, p_driver text DEFAULT NULL, p_mobile text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_inv text := upper(btrim(regexp_replace(coalesce(p_invoice, ''), '\s+', ' ', 'g')));
  v_veh text := upper(regexp_replace(coalesce(p_vehicle, ''), '[^A-Za-z0-9]', '', 'g'));
  v_drv text := nullif(left(btrim(coalesce(p_driver, '')), 80), '');
  v_mob text := regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g');
  v_id bigint; v_log bigint;
BEGIN
  IF NOT (public.lwb_gate_is_holder(auth.uid()) OR public.lwb_gate_role(auth.uid()) IS NOT DISTINCT FROM 'admin') THEN
    RAISE EXCEPTION 'Only today''s gate duty holder (or Admin) can add a purchase vehicle.';
  END IF;
  IF v_inv = '' THEN RAISE EXCEPTION 'Enter the invoice number.'; END IF;
  IF length(v_inv) > 60 THEN RAISE EXCEPTION 'Invoice number is too long.'; END IF;
  IF length(v_veh) NOT BETWEEN 4 AND 20 THEN RAISE EXCEPTION 'Enter the full vehicle number.'; END IF;
  IF length(v_mob) = 12 AND v_mob LIKE '91%' THEN v_mob := right(v_mob, 10); ELSIF length(v_mob) = 11 AND v_mob LIKE '0%' THEN v_mob := right(v_mob, 10); END IF;
  IF v_mob <> '' AND length(v_mob) <> 10 THEN RAISE EXCEPTION 'Driver mobile must be 10 digits.'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_gate_purchase_in p WHERE p.removed_at IS NULL AND upper(p.invoice_no) = v_inv AND p.vehicle_no = v_veh) THEN
    RAISE EXCEPTION 'Invoice % of vehicle % is already added.', v_inv, v_veh;
  END IF;
  v_log := public.lwb_gate_add_log('OTHER_IN', 'Purchase vehicle in · invoice ' || v_inv || coalesce(' · ' || v_drv, ''), v_veh, NULL, NULL,
    jsonb_build_object('purchase_in', true, 'invoice', v_inv), NULL);
  INSERT INTO public.lwb_gate_purchase_in(day, invoice_no, vehicle_no, driver_name, driver_mobile, log_id, by_user, by_name)
  VALUES (public.lwb_gate_today(), v_inv, v_veh, v_drv, nullif(v_mob, ''), v_log, auth.uid(), public.lwb_gate_name(auth.uid()))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_purchase_in_remove(p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_log bigint;
BEGIN
  IF NOT (public.lwb_gate_is_holder(auth.uid()) OR public.lwb_gate_role(auth.uid()) IS NOT DISTINCT FROM 'admin') THEN
    RAISE EXCEPTION 'Only today''s gate duty holder (or Admin) can change this.';
  END IF;
  UPDATE public.lwb_gate_purchase_in SET removed_at = now(), removed_by = auth.uid()
  WHERE id = p_id AND removed_at IS NULL AND day = public.lwb_gate_today() RETURNING log_id INTO v_log;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only an entry of today can be removed.'; END IF;
  UPDATE public.lwb_gate_log SET note = 'Entry removed: wrong entry' WHERE id = v_log;
END;
$fn$;

-- Bell to every active Admin, Sales Head and Accounts login. A bell that fails never stops the gate.
CREATE OR REPLACE FUNCTION public.lwb_gate_purchase_bell()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.lwb_gate_bell(
      (SELECT array_agg(u.id) FROM public.user_profiles u WHERE u.active = true AND lower(btrim(u.role)) IN ('admin', 'manager', 'accounts')),
      'GATE_PURCHASE_IN', 'Purchase vehicle at the godown: ' || NEW.vehicle_no,
      'Invoice ' || NEW.invoice_no || ' · ' || NEW.vehicle_no || coalesce(' · ' || NEW.driver_name, '') || coalesce(' · ' || NEW.driver_mobile, '') || '. Purchase bill to be made.',
      'GATE_PURCHASE_IN', NEW.id::text);
  ELSIF NEW.removed_at IS NOT NULL OR NEW.done_at IS NOT NULL THEN
    UPDATE public.erp_notifications SET is_read = true
    WHERE notification_type = 'GATE_PURCHASE_IN' AND ref_id = NEW.id::text AND is_read = false;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'lwb_gate_purchase_bell: %', SQLERRM; RETURN NULL;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_gate_purchase_bell ON public.lwb_gate_purchase_in;
CREATE TRIGGER lwb_gate_purchase_bell AFTER INSERT OR UPDATE OF removed_at, done_at ON public.lwb_gate_purchase_in
  FOR EACH ROW EXECUTE FUNCTION public.lwb_gate_purchase_bell();

CREATE OR REPLACE FUNCTION public.lwb_gate_purchase_pending()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF coalesce(public.lwb_gate_role(auth.uid()), '') NOT IN ('admin', 'manager', 'accounts') THEN
    RAISE EXCEPTION 'Only Admin, Sales Head or Accounts.';
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'at', p.at, 'day', p.day, 'inv', p.invoice_no, 'veh', p.vehicle_no,
           'driver', p.driver_name, 'mobile', p.driver_mobile, 'by', p.by_name) ORDER BY p.at), '[]')
    FROM public.lwb_gate_purchase_in p
    WHERE p.removed_at IS NULL AND p.done_at IS NULL AND p.day >= public.lwb_gate_today() - 15
      AND NOT EXISTS (SELECT 1 FROM public.lwb_goods_inward g WHERE upper(btrim(g.invoice_no)) = upper(p.invoice_no)
                      AND g.received_date >= p.day - 30));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_purchase_in_done(p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF coalesce(public.lwb_gate_role(auth.uid()), '') NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only Admin or Sales Head.';
  END IF;
  UPDATE public.lwb_gate_purchase_in SET done_at = now(), done_by = auth.uid() WHERE id = p_id AND removed_at IS NULL AND done_at IS NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_gate_purchase_bell() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_gate_purchase_pending(), public.lwb_gate_purchase_in_done(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_purchase_pending(), public.lwb_gate_purchase_in_done(bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.lwb_gate_purchase_in_list(text), public.lwb_gate_purchase_in_add(text,text,text,text), public.lwb_gate_purchase_in_remove(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_purchase_in_list(text), public.lwb_gate_purchase_in_add(text,text,text,text), public.lwb_gate_purchase_in_remove(bigint) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

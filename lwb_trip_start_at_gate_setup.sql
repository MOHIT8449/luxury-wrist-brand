-- Trip starts at the gate, no Trip OTP (TEMPORARY, Mohit, 21 Dec 2026, voice):
-- "अभी टेम्पररी ऐसा कर दीजिए विदाउट OTP सभी का आउट ऑफ डिलीवरी कर सके ऐसा।"
--
--   * When a PO goes Out for delivery (Gate Pass holder / Admin: a row in lwb_po_out_delivery), the driver's
--     waiting trip (lwb_dtrip READY) that has this PO as a stop starts at once (start_how = 'GATE'). The driver
--     does not type the gate OTP; his map / next stop open as usual.
--   * A READY trip made later (lwb_dtrip_ensure) whose stops are already Out for delivery starts the same way.
--   * A driver with no app login has no trip: nothing changes for him (Out for delivery always worked).
--   * Busy-vehicle rule (lwb_loading_close_rule_setup.sql) is unchanged: the PO is out, so the vehicle stays busy
--     until its delivery is entered.
--   * To bring the Trip OTP back later: set lwb_trip_gate_settings.auto_start = false (both triggers check it).
-- Needs: lwb_driver_trip_setup.sql, lwb_driver_trip_v2_setup.sql, lwb_po_out_for_delivery_setup.sql. Safe to run again.
SET lock_timeout = '20s';
BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_trip_gate_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  auto_start boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.lwb_trip_gate_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.lwb_trip_gate_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_trip_gate_settings FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_trip_gate_auto()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT coalesce((SELECT s.auto_start FROM public.lwb_trip_gate_settings s WHERE s.id = 1), false) $fn$;
REVOKE ALL ON FUNCTION public.lwb_trip_gate_auto() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_trip_gate_auto() TO authenticated;

-- A READY trip with any stop already Out for delivery becomes STARTED (no OTP).
CREATE OR REPLACE FUNCTION public.lwb_dtrip_gate_auto_start()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.status = 'READY' AND public.lwb_trip_gate_auto()
     AND EXISTS (SELECT 1 FROM public.lwb_po_out_delivery x WHERE x.order_id = ANY (NEW.stops)) THEN
    NEW.status := 'STARTED'; NEW.started_at := now(); NEW.start_how := 'GATE'; NEW.gate_hash := NULL;
    NEW.day := (now() AT TIME ZONE 'Asia/Kolkata')::date;
    IF NEW.id IS NOT NULL THEN
      PERFORM public.lwb_dtrip_bell('TRIP_START', '🚚 ' || coalesce(NEW.driver_name, 'Driver') || ' started trip T-' || NEW.id,
        cardinality(NEW.stops) || ' stops · ' || coalesce(NEW.vehicle_no, '') || ' · Out for delivery at the gate (no OTP)');
    END IF;
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dtrip_gate_auto_start() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS lwb_dtrip_gate_auto_start ON public.lwb_dtrip;
CREATE TRIGGER lwb_dtrip_gate_auto_start BEFORE INSERT OR UPDATE ON public.lwb_dtrip
  FOR EACH ROW EXECUTE FUNCTION public.lwb_dtrip_gate_auto_start();

-- A PO goes Out for delivery: make / refresh the trip of every driver login on that PO's mobile, then touch the
-- READY trips that have this PO as a stop (the trigger above starts them).
CREATE OR REPLACE FUNCTION public.lwb_out_delivery_trip_start()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE u record;
BEGIN
  IF NOT public.lwb_trip_gate_auto() THEN RETURN NULL; END IF;
  FOR u IN SELECT DISTINCT p.id FROM public.dispatch_assignments a JOIN public.user_profiles p
             ON p.active = true AND lower(btrim(p.role)) = 'driver' AND public.lwb_driver_phone_matches(p.mobile, a.driver_mobile)
           WHERE a.order_id = NEW.order_id AND coalesce(a.driver_mobile, '') <> '' LOOP
    PERFORM public.lwb_dtrip_ensure(u.id);
  END LOOP;
  UPDATE public.lwb_dtrip t SET gate_tries = t.gate_tries WHERE t.status = 'READY' AND NEW.order_id = ANY (t.stops);
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_out_delivery_trip_start() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS lwb_out_delivery_trip_start ON public.lwb_po_out_delivery;
CREATE TRIGGER lwb_out_delivery_trip_start AFTER INSERT ON public.lwb_po_out_delivery
  FOR EACH ROW EXECUTE FUNCTION public.lwb_out_delivery_trip_start();

-- Trips already waiting today whose POs are out: start them now.
UPDATE public.lwb_dtrip t SET gate_tries = t.gate_tries WHERE t.status = 'READY'
  AND EXISTS (SELECT 1 FROM public.lwb_po_out_delivery x WHERE x.order_id = ANY (t.stops));

COMMIT;
NOTIFY pgrst, 'reload schema';

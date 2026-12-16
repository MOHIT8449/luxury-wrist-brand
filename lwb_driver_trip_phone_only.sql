-- Driver trip: phone location only (Mohit, 16 Dec 2026).
-- The trip map uses only the driver's own phone location; the vehicle GPS (Reflect) no longer closes a
-- trip. Remove the old trigger. Small file, no big transaction, short lock wait (GPS saves every minute).
SET lock_timeout = '15s';
DROP TRIGGER IF EXISTS trg_lwb_dtrip_on_gps_back ON public.lwb_gps_events;
DROP FUNCTION IF EXISTS public.lwb_dtrip_on_gps_back();

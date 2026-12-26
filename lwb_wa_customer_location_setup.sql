-- LUXURY WRIST BRAND ERP — WhatsApp order page: a new customer sends its location instead of area + address (26 Dec 2026, Mohit)
--
-- Before: a new number had to write area and full address on its first order.
-- After: it can tap "Send my location" (the phone asks to Allow). Area and address are needed only without a location.
--
--   * lwb_wa_customers.geo_lat / geo_lng / geo_acc; area and address can be empty when a location is there.
--   * lwb_web_orders.geo_lat / geo_lng / geo_acc: filled on a new customer's WhatsApp order. Website Orders shows
--     "Map", and + New Party in Make PO comes with this shop location (staff can change it before Save).
--
-- Run after lwb_wa_customer_details_setup.sql, never before it (that file has the older lwb_web_order_keep_quote).
-- Safe to run again. No order, party, bill, stock or ledger row is changed.

BEGIN;

ALTER TABLE public.lwb_wa_customers
  ADD COLUMN IF NOT EXISTS geo_lat double precision CHECK (geo_lat BETWEEN 6 AND 38),
  ADD COLUMN IF NOT EXISTS geo_lng double precision CHECK (geo_lng BETWEEN 68 AND 98),
  ADD COLUMN IF NOT EXISTS geo_acc numeric CHECK (geo_acc BETWEEN 0 AND 100),
  ALTER COLUMN area DROP NOT NULL,
  ALTER COLUMN address DROP NOT NULL;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lwb_wa_customers_place_chk') THEN
    ALTER TABLE public.lwb_wa_customers ADD CONSTRAINT lwb_wa_customers_place_chk CHECK (
      (geo_lat IS NOT NULL AND geo_lng IS NOT NULL AND geo_acc IS NOT NULL) OR (area IS NOT NULL AND address IS NOT NULL));
  END IF;
END $do$;

ALTER TABLE public.lwb_web_orders
  ADD COLUMN IF NOT EXISTS geo_lat double precision,
  ADD COLUMN IF NOT EXISTS geo_lng double precision,
  ADD COLUMN IF NOT EXISTS geo_acc numeric;

-- A new customer's order keeps the rates it was shown, and on WhatsApp its address and location.
CREATE OR REPLACE FUNCTION public.lwb_web_order_keep_quote()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE c public.lwb_wa_customers%ROWTYPE;
BEGIN
  IF NEW.wait_reason = 'NEW_CUSTOMER' THEN
    IF NEW.quote IS NULL THEN NEW.quote := public.lwb_new_customer_quote(NEW.items); END IF;
    IF NEW.channel = 'WHATSAPP' AND NEW.address IS NULL AND NEW.geo_lat IS NULL THEN
      SELECT * INTO c FROM public.lwb_wa_customers x WHERE x.mobile = NEW.mobile;
      NEW.address := c.address; NEW.geo_lat := c.geo_lat; NEW.geo_lng := c.geo_lng; NEW.geo_acc := c.geo_acc;
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_keep_quote() FROM PUBLIC, anon, authenticated;

COMMIT;

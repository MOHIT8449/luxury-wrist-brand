-- LUXURY WRIST BRAND ERP — A LOWER RATE CAN BE ASKED AGAIN AFTER AN APPROVAL (Mohit, 29 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. No order, rate or bill row is changed.
--
-- A salesman may send a second rate request for a line that was already approved or rejected (440 -> 438 -> 436).
-- The line keeps one open request, so the earlier decision is copied to lwb_rate_ask_log first and stays in
-- Rate Requests > History. The request itself is saved by lwb_sales_modify_order (lwb_sales_modify_order_setup.sql).

BEGIN;
-- CREATE OR REPLACE TRIGGER (no DROP): can run during a database copy; never holds up staff for long.
SET LOCAL lock_timeout = '15s';

CREATE TABLE IF NOT EXISTS public.lwb_rate_ask_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL, order_id uuid NOT NULL, sku_name text, ordered_qty numeric, rate numeric,
  asked_rate numeric NOT NULL, ask_fixed_rate numeric, ask_note text, ask_status text NOT NULL,
  ask_by uuid, ask_at timestamptz, ask_decided_by uuid, ask_decided_at timestamptz
);
CREATE INDEX IF NOT EXISTS lwb_rate_ask_log_at_idx ON public.lwb_rate_ask_log (ask_at);
ALTER TABLE public.lwb_rate_ask_log ENABLE ROW LEVEL SECURITY;   -- read only through lwb_rate_ask_list
REVOKE ALL ON public.lwb_rate_ask_log FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_rate_ask_keep_log()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  INSERT INTO public.lwb_rate_ask_log(item_id, order_id, sku_name, ordered_qty, rate, asked_rate, ask_fixed_rate, ask_note, ask_status, ask_by, ask_at, ask_decided_by, ask_decided_at)
  VALUES (OLD.id, OLD.order_id, OLD.sku_name, OLD.ordered_qty, CASE WHEN OLD.ask_status = 'APPROVED' THEN OLD.asked_rate ELSE OLD.rate END, OLD.asked_rate,
          OLD.ask_fixed_rate, OLD.ask_note, OLD.ask_status, OLD.ask_by, OLD.ask_at, OLD.ask_decided_by, OLD.ask_decided_at);
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_ask_keep_log() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER lwb_rate_ask_keep_log AFTER UPDATE OF asked_rate, ask_note ON public.order_items FOR EACH ROW
  WHEN (OLD.asked_rate IS NOT NULL AND OLD.ask_status IN ('APPROVED','REJECTED') AND NEW.ask_status IS DISTINCT FROM OLD.ask_status)
  EXECUTE FUNCTION public.lwb_rate_ask_keep_log();

-- The list also shows the earlier decisions.
DO $do$
DECLARE d text := pg_get_functiondef('public.lwb_rate_ask_list(integer)'::regprocedure);
        f text := 'FROM public.order_items i JOIN';
BEGIN
  IF position('lwb_rate_ask_log' IN d) = 0 THEN
    IF position(f IN d) = 0 THEN RAISE EXCEPTION 'lwb_rate_ask_list changed: earlier decisions not added'; END IF;
    EXECUTE replace(d, f, 'FROM (SELECT id, order_id, sku_name, ordered_qty, rate, asked_rate, ask_fixed_rate, ask_note, ask_status, ask_by, ask_at, ask_decided_by, ask_decided_at FROM public.order_items WHERE asked_rate IS NOT NULL
          UNION ALL SELECT id, order_id, sku_name, ordered_qty, rate, asked_rate, ask_fixed_rate, ask_note, ask_status, ask_by, ask_at, ask_decided_by, ask_decided_at FROM public.lwb_rate_ask_log) i JOIN');
  END IF;
END;
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

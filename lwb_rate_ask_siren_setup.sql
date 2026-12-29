-- LUXURY WRIST BRAND ERP — A RATE REQUEST IS CLOSED BY APPROVE / REJECT, NOT BY DONE (Mohit, 29 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. No old row is changed.
--
-- The siren of a rate request had a Done button. It closed the task, but the rate was not decided (51 times). While the
-- PO can still take the rate (waiting for approval / approved), Done is refused until each line is approved or rejected;
-- lwb_rate_ask_decide closes the task by itself after the last one. A PO that moved ahead or was cancelled: Done works.

BEGIN;
-- CREATE OR REPLACE TRIGGER (no DROP): can run during a database copy; never holds up staff for long.
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION public.lwb_rate_ask_task_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders o JOIN public.order_items i ON i.order_id = o.id
              WHERE o.order_no = regexp_replace(NEW.title, '^.* · ', '') AND i.ask_status = 'PENDING'
                AND lower(btrim(coalesce(o.status,''))) IN ('pending_approval','pending','approved')) THEN
    RAISE EXCEPTION 'Done does not approve the rate. Press Approve or Reject on the rate request first.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_ask_task_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER trg_lwb_rate_ask_task_guard BEFORE UPDATE OF status ON public.lwb_tasks FOR EACH ROW
  WHEN (NEW.status = 'DONE' AND OLD.status IS DISTINCT FROM 'DONE' AND NEW.title LIKE 'Lower rate asked: %')
  EXECUTE FUNCTION public.lwb_rate_ask_task_guard();

-- The text named a page that is off the menu.
DO $do$
DECLARE d text;
BEGIN
  IF to_regprocedure('public.lwb_rate_ask_tell()') IS NULL THEN RETURN; END IF;
  d := pg_get_functiondef('public.lwb_rate_ask_tell()'::regprocedure);
  d := replace(d, 'Open Party Rate Offer > Lower rate asks to Approve or Reject.', 'Approve or Reject it in the PO or in PO / Sales > Rate Requests.');
  d := replace(d, 'Approve if you want: Party Rate Offer > Lower rate asks.', 'Approve if you want: PO / Sales > Rate Requests.');
  EXECUTE d;
END;
$do$;

COMMIT;

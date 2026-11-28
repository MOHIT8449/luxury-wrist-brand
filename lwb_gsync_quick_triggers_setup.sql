-- Gmail quick sync for every Dial Book change (Mohit, 28 Nov 2026):
-- a party / login / staff number or name change now reaches Google Contacts in
-- about 10 minutes (the 10-minute quick check), not only at the 2 AM nightly sync.
-- Uses public.lwb_gsync_dirty() from lwb_vehicle_driver_history_setup.sql.

DO $do$
BEGIN
  IF to_regclass('public.lwb_customer_master') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_lwb_gsync_dirty ON public.lwb_customer_master;
    CREATE TRIGGER trg_lwb_gsync_dirty
      AFTER INSERT OR UPDATE OF mobile, customer_name, city, party_type, is_active, brand_ids OR DELETE
      ON public.lwb_customer_master FOR EACH STATEMENT EXECUTE FUNCTION public.lwb_gsync_dirty();
  END IF;
  IF to_regclass('public.lwb_contact_numbers') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_lwb_gsync_dirty ON public.lwb_contact_numbers;
    CREATE TRIGGER trg_lwb_gsync_dirty AFTER INSERT OR UPDATE OR DELETE
      ON public.lwb_contact_numbers FOR EACH STATEMENT EXECUTE FUNCTION public.lwb_gsync_dirty();
  END IF;
  IF to_regclass('public.user_profiles') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_lwb_gsync_dirty ON public.user_profiles;
    CREATE TRIGGER trg_lwb_gsync_dirty AFTER INSERT OR UPDATE OF mobile, full_name, role, active OR DELETE
      ON public.user_profiles FOR EACH STATEMENT EXECUTE FUNCTION public.lwb_gsync_dirty();
  END IF;
  IF to_regclass('public.lwb_acc_staff') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_lwb_gsync_dirty ON public.lwb_acc_staff;
    CREATE TRIGGER trg_lwb_gsync_dirty AFTER INSERT OR UPDATE OF mobile, name, designation, active OR DELETE
      ON public.lwb_acc_staff FOR EACH STATEMENT EXECUTE FUNCTION public.lwb_gsync_dirty();
  END IF;
  IF to_regclass('public.lwb_party_salesman') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_lwb_gsync_dirty ON public.lwb_party_salesman;
    CREATE TRIGGER trg_lwb_gsync_dirty AFTER INSERT OR UPDATE OR DELETE
      ON public.lwb_party_salesman FOR EACH STATEMENT EXECUTE FUNCTION public.lwb_gsync_dirty();
  END IF;
END $do$;

-- Push the changes already made today in the next quick check.
UPDATE public.lwb_gsync_config SET dirty_at = now() WHERE id = 1 AND refresh_token IS NOT NULL;

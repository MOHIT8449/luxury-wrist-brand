-- LUXURY WRIST BRAND ERP — Drop 4 duplicate indexes (bug check tidy-up, 16 Dec 2026).
--
-- Each of these is an exact copy of an index that lwb_speed_setup.sql makes (same table, same column):
--   idx_dispatch_order     = lwb_dispatch_assignments_order_idx (dispatch_assignments.order_id)
--   idx_order_items_order  = lwb_order_items_order_id_idx       (order_items.order_id)
--   idx_orders_created_by  = lwb_orders_created_by_idx          (orders.created_by)
--   idx_orders_status      = lwb_orders_status_idx              (orders.status)
-- The idx_ copies were made outside this repo. Two copies make every save on these tables do the
-- index work twice and give reads nothing extra. The lwb_ copies stay, so reads are just as fast.
-- No data is changed. Safe to run again.

BEGIN;
DO $d$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('idx_dispatch_order', 'lwb_dispatch_assignments_order_idx'),
    ('idx_order_items_order', 'lwb_order_items_order_id_idx'),
    ('idx_orders_created_by', 'lwb_orders_created_by_idx'),
    ('idx_orders_status', 'lwb_orders_status_idx')) AS t(dup, keep)
  LOOP
    -- Drop the copy only while its lwb_ twin is there.
    IF to_regclass('public.' || r.keep) IS NOT NULL AND to_regclass('public.' || r.dup) IS NOT NULL THEN
      EXECUTE format('DROP INDEX public.%I', r.dup);
    ELSE
      RAISE NOTICE 'Kept % (twin % missing, or already dropped)', r.dup, r.keep;
    END IF;
  END LOOP;
END
$d$;
COMMIT;

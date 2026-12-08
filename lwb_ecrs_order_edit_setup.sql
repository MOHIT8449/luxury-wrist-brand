-- LUXURY WRIST BRAND ERP — PURCHASE LIST: UPDATE / CANCEL / DELETE AN ECRS ORDER (8 Dec 2026)
--
-- Mohit asked (8 Dec 2026): on the Purchase List (Stages), every ECRS order needs Update, Cancel and
-- Delete, and each order must show its SKUs.
--
--   lwb_ecrs_truck_log         full copy of the order before / after every change (who, when, reason).
--                              Filled by a trigger, so changes made on the ECRS page are kept too.
--   lwb_ecrs_truck_update      change SKU / pallets of an order (Admin, Sales Head = same as the ECRS page)
--   lwb_ecrs_truck_delete      delete an order (Admin only, with a reason)
--   lwb_ecrs_truck_log_list    history of one order (Admin, Sales Head, Accounts)
--   Cancel = the existing lwb_ecrs_close ("Not coming", reason in close_note); it is now logged too.
--
-- An order that is already received on a purchase bill cannot be changed or deleted here: change or
-- delete the purchase bill (that one takes the stock back). An ECRS order never moves stock or money,
-- so these changes do not touch stock or accounts.
-- Safe to run again. Nothing is dropped or deleted.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_ecrs_truck_log (
  id bigserial PRIMARY KEY,
  truck_id bigint NOT NULL,
  day date,
  action text NOT NULL,
  reason text,
  old_row jsonb,
  new_row jsonb,
  done_by uuid DEFAULT auth.uid(),
  done_by_name text,
  done_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_ecrs_truck_log_truck_idx ON public.lwb_ecrs_truck_log (truck_id, id);
ALTER TABLE public.lwb_ecrs_truck_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_ecrs_truck_log FROM PUBLIC, anon, authenticated;

-- Every change of SKU / pallets / truck size / cancel and every delete is kept.
CREATE OR REPLACE FUNCTION public.lwb_ecrs_truck_logger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_act text; v_why text := nullif(current_setting('lwb.ecrs_why', true), '');
BEGIN
  IF TG_OP = 'DELETE' THEN v_act := 'DELETE';
  ELSIF OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL THEN v_act := 'CANCEL'; v_why := coalesce(v_why, NEW.close_note);
  ELSIF OLD.closed_at IS NOT NULL AND NEW.closed_at IS NULL THEN v_act := 'REOPEN';
  ELSIF OLD.rows IS DISTINCT FROM NEW.rows OR OLD.cap IS DISTINCT FROM NEW.cap THEN v_act := 'UPDATE';
  ELSE RETURN NULL;
  END IF;
  INSERT INTO public.lwb_ecrs_truck_log (truck_id, day, action, reason, old_row, new_row, done_by, done_by_name)
  VALUES (OLD.id, OLD.day, v_act, left(v_why, 300), to_jsonb(OLD), CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END,
          auth.uid(), (SELECT p.full_name FROM public.user_profiles p WHERE p.id = auth.uid()));
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_truck_logger() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_ecrs_truck_logger ON public.lwb_ecrs_trucks;
CREATE TRIGGER lwb_ecrs_truck_logger AFTER UPDATE OR DELETE ON public.lwb_ecrs_trucks
  FOR EACH ROW EXECUTE FUNCTION public.lwb_ecrs_truck_logger();

-- Update: new SKU lines [{sku_id, name, pal}] (pal > 0), truck size and a reason.
CREATE OR REPLACE FUNCTION public.lwb_ecrs_truck_update(p_truck bigint, p_rows jsonb, p_cap integer, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t public.lwb_ecrs_trucks; v_rows jsonb;
BEGIN
  IF coalesce(public.lwb_pst_role(), '') NOT IN ('admin','manager') THEN
    RAISE EXCEPTION 'Only Admin or Sales Head can change an ECRS order';
  END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Write the reason for the change'; END IF;
  SELECT * INTO t FROM public.lwb_ecrs_trucks WHERE id = p_truck FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ECRS order not found (already deleted?)'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_purchase_stage s WHERE s.ecrs_truck_id = p_truck) THEN
    RAISE EXCEPTION 'This ECRS order is already received on a purchase bill. Change the purchase bill instead.';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('sku_id', x.sku_id, 'name', x.name, 'pal', x.pal) ORDER BY x.ord), '[]'::jsonb)
    INTO v_rows
    FROM (SELECT r->>'sku_id' AS sku_id, left(coalesce(r->>'name', ''), 120) AS name,
                 round(coalesce(nullif(r->>'pal', '')::numeric, 0), 2) AS pal, o AS ord
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_rows) = 'array' THEN p_rows ELSE '[]'::jsonb END) WITH ORDINALITY e(r, o)) x
   WHERE coalesce(x.sku_id, '') <> '' AND x.pal > 0;
  IF jsonb_array_length(v_rows) = 0 THEN RAISE EXCEPTION 'Keep at least one SKU with pallets (or delete the order)'; END IF;
  IF (SELECT count(DISTINCT e->>'sku_id') FROM jsonb_array_elements(v_rows) e) < jsonb_array_length(v_rows) THEN
    RAISE EXCEPTION 'The same SKU is twice in the order';
  END IF;
  PERFORM set_config('lwb.ecrs_why', left(btrim(p_reason), 300), true);
  UPDATE public.lwb_ecrs_trucks SET rows = v_rows,
    cap = CASE WHEN p_cap BETWEEN 1 AND 60 THEN p_cap ELSE cap END, updated_at = now()
  WHERE id = p_truck;
  PERFORM set_config('lwb.ecrs_why', '', true);
  RETURN jsonb_build_object('id', p_truck, 'rows', jsonb_array_length(v_rows));
END $$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_truck_update(bigint, jsonb, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_ecrs_truck_update(bigint, jsonb, integer, text) TO authenticated;

-- Delete: Admin only, with a reason. A copy is kept in lwb_ecrs_truck_log.
CREATE OR REPLACE FUNCTION public.lwb_ecrs_truck_delete(p_truck bigint, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t public.lwb_ecrs_trucks;
BEGIN
  IF coalesce(public.lwb_pst_role(), '') <> 'admin' THEN RAISE EXCEPTION 'Only Admin can delete an ECRS order'; END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Write the reason for deleting this order'; END IF;
  SELECT * INTO t FROM public.lwb_ecrs_trucks WHERE id = p_truck FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ECRS order not found (already deleted?)'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_purchase_stage s WHERE s.ecrs_truck_id = p_truck) THEN
    RAISE EXCEPTION 'This ECRS order is already received on a purchase bill. Delete the purchase bill first.';
  END IF;
  PERFORM set_config('lwb.ecrs_why', left(btrim(p_reason), 300), true);
  DELETE FROM public.lwb_ecrs_trucks WHERE id = p_truck;
  PERFORM set_config('lwb.ecrs_why', '', true);
  RETURN jsonb_build_object('id', p_truck, 'day', t.day);
END $$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_truck_delete(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_ecrs_truck_delete(bigint, text) TO authenticated;

-- History of one order, newest first.
CREATE OR REPLACE FUNCTION public.lwb_ecrs_truck_log_list(p_truck bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce(public.lwb_pst_role(), '') NOT IN ('admin','manager','accounts') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('action', l.action, 'reason', l.reason, 'by', l.done_by_name, 'at', l.done_at,
            'old_rows', l.old_row->'rows', 'new_rows', l.new_row->'rows') ORDER BY l.id DESC)
    FROM public.lwb_ecrs_truck_log l WHERE l.truck_id = p_truck), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_truck_log_list(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_ecrs_truck_log_list(bigint) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

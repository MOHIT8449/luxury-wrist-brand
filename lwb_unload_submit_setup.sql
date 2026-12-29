-- LUXURY WRIST BRAND ERP — UNLOADING: SUBMIT REPORT ENDS THE WORK (Mohit, 29 Dec 2026)
--
-- Mohit: add the damaged plates one after another, take the photo at the end, press Submit report, finished. No second
-- page (vehicle check form) after it. Same item, type and batch = one line; another batch or item = its own line.
--   lwb_unload_submit(id)   finishes the unloading and makes the vehicle check of its purchase bills: damage lines from the
--                           plates, or All OK for a bill without damage. Returns {sent:[invoice], left:[item], bills:n}.
--   A bill made after the report gets its vehicle check by itself when it is saved (trigger trg_lwb_unload_report).
-- A plate whose item is in no bill stays open (left) and its bill is not marked All OK.
-- Stock, claim and notifications: as before, by lwb_purchase_damage_report.
-- Needs: lwb_unload_setup.sql, lwb_purchase_claim_batch_setup.sql. Safe to run again.

BEGIN;

-- One bill. Returns true when its vehicle check was written.
CREATE OR REPLACE FUNCTION public.lwb_unload_report(p_inward uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  u public.lwb_unload; c record; x record; v_ids bigint[] := '{}'; v_items jsonb; v_room jsonb; v_pcs numeric; v_had boolean; v_note text;
BEGIN
  SELECT * INTO u FROM public.lwb_unload WHERE id = public.lwb_unload_of_bill(p_inward);
  IF NOT FOUND OR u.ended_at IS NULL OR u.damage IS NULL THEN RETURN false; END IF;
  SELECT k.id, k.claim_status, k.note, k.verified_on INTO c FROM public.lwb_purchase_checks k WHERE k.inward_id = p_inward;
  v_had := FOUND;
  -- pieces of each item still free in this bill
  SELECT coalesce(jsonb_object_agg(b.sku, b.pcs - coalesce((SELECT sum(i.cases * greatest(i.pcs_per_case, 1) + i.pcs) FROM public.lwb_purchase_check_items i
      WHERE i.check_id = c.id AND i.sku_id::text = b.sku), 0)), '{}') INTO v_room
  FROM (SELECT i.sku_id::text AS sku, sum(coalesce(i.quantity_pcs, 0)) AS pcs FROM public.lwb_goods_inward_items i
        WHERE i.inward_id = p_inward AND i.sku_id IS NOT NULL GROUP BY 1) b;
  FOR x IN SELECT p.* FROM public.lwb_unload_plates p WHERE p.unload_id = u.id AND p.removed_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks k WHERE k.inward_id = p.used_inward) ORDER BY p.id LOOP
    v_pcs := x.cases * greatest(x.pcs_per_case, 1) + x.pcs;
    CONTINUE WHEN coalesce((v_room ->> x.sku_id::text)::numeric, 0) < v_pcs;
    v_ids := v_ids || x.id;
    v_room := jsonb_set(v_room, ARRAY[x.sku_id::text], to_jsonb((v_room ->> x.sku_id::text)::numeric - v_pcs));
  END LOOP;
  IF cardinality(v_ids) = 0 THEN
    IF v_had THEN RETURN false; END IF;
    -- damage that fits no bill yet: do not call this bill All OK
    IF EXISTS (SELECT 1 FROM public.lwb_unload_plates p WHERE p.unload_id = u.id AND p.removed_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks k WHERE k.inward_id = p.used_inward)) THEN RETURN false; END IF;
  ELSIF v_had AND coalesce(c.claim_status, 'NONE') NOT IN ('NONE', 'PENDING') THEN
    RAISE EXCEPTION 'The claim of this bill is already with the company. Ask Admin / Sales Head to add these plates.';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('sku_id', q.sku_id, 'sku_name', q.sku_name, 'pcs_per_case', q.pack, 'issue', q.issue,
      'cases', q.cs, 'pcs', q.pc, 'batch_no', q.batch) ORDER BY q.sku_name, q.issue, q.batch), '[]') INTO v_items
  FROM (SELECT z.sku_id, z.sku_name, z.pack, z.issue, z.batch, sum(z.cs)::int AS cs, sum(z.pc)::int AS pc FROM (
      SELECT p.sku_id, p.sku_name, greatest(p.pcs_per_case, 1) AS pack, p.issue, p.batch_no AS batch, p.cases AS cs, p.pcs AS pc FROM public.lwb_unload_plates p WHERE p.id = ANY(v_ids)
      UNION ALL
      SELECT i.sku_id, i.sku_name, greatest(i.pcs_per_case, 1), i.issue, i.batch_no, i.cases, i.pcs FROM public.lwb_purchase_check_items i WHERE i.check_id = c.id) z
    GROUP BY 1, 2, 3, 4, 5) q;
  UPDATE public.lwb_goods_inward g SET
    time_in = coalesce(g.time_in, (SELECT min(p.at) FROM public.lwb_gate_purchase_in p WHERE p.removed_at IS NULL AND p.vehicle_no = u.vehicle_no
      AND p.day >= u.day - 2 AND public.lwb_unload_at(p.vehicle_no, p.at) = u.id), u.started_at),
    time_out = coalesce(g.time_out, u.ended_at)
  WHERE g.id = p_inward AND (g.time_in IS NULL OR g.time_out IS NULL) AND coalesce(g.time_in, u.started_at) <= u.ended_at;
  -- plates first: their photos then belong to the bill when the report is sent
  IF cardinality(v_ids) > 0 THEN PERFORM public.lwb_unload_use(p_inward, v_ids, false); END IF;
  v_note := coalesce(c.note, 'Report from unloading' || coalesce(' by ' || nullif(btrim(u.started_name), ''), ''));
  PERFORM public.lwb_purchase_damage_report(p_inward, coalesce(c.verified_on, public.lwb_gate_today()), v_note, v_items);
  PERFORM public.lwb_purchase_check_batches(p_inward, (SELECT coalesce(jsonb_agg(i), '[]') FROM jsonb_array_elements(v_items) i WHERE i ->> 'batch_no' IS NOT NULL));
  RETURN true;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_unload_submit(p_id bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE u public.lwb_unload; g record; v_sent jsonb := '[]'; v_n integer := 0; v_left jsonb;
BEGIN
  IF NOT public.lwb_unload_can() THEN RAISE EXCEPTION 'Only Admin, Sales Head or Godown Manager.'; END IF;
  PERFORM public.lwb_unload_do(p_id, 'FINISH'); -- locks it; asks for damage / no damage and the plates
  SELECT * INTO u FROM public.lwb_unload WHERE id = p_id;
  FOR g IN SELECT b.id, b.invoice_no FROM public.lwb_goods_inward b
      WHERE b.received_date BETWEEN u.day - 30 AND u.day + 15 AND public.lwb_unload_veh(b.vehicle_no) = u.vehicle_no AND public.lwb_unload_of_bill(b.id) = p_id
      ORDER BY b.invoice_no, b.id LOOP
    v_n := v_n + 1;
    IF public.lwb_unload_report(g.id) THEN v_sent := v_sent || to_jsonb(g.invoice_no); END IF;
  END LOOP;
  -- a bill passed over while a plate was still open is All OK once every plate found its bill
  IF v_n > 1 THEN
    FOR g IN SELECT b.id, b.invoice_no FROM public.lwb_goods_inward b
        WHERE b.received_date BETWEEN u.day - 30 AND u.day + 15 AND public.lwb_unload_veh(b.vehicle_no) = u.vehicle_no AND public.lwb_unload_of_bill(b.id) = p_id
          AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks k WHERE k.inward_id = b.id) ORDER BY b.invoice_no, b.id LOOP
      IF public.lwb_unload_report(g.id) THEN v_sent := v_sent || to_jsonb(g.invoice_no); END IF;
    END LOOP;
  END IF;
  SELECT coalesce(jsonb_agg(DISTINCT p.sku_name), '[]') INTO v_left FROM public.lwb_unload_plates p WHERE p.unload_id = p_id AND p.removed_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks k WHERE k.inward_id = p.used_inward);
  RETURN jsonb_build_object('sent', v_sent, 'left', v_left, 'bills', v_n);
END;
$fn$;

-- The bill is saved after the report: its vehicle check is made by itself. A problem here never stops the bill;
-- the vehicle check then stays pending as before.
CREATE OR REPLACE FUNCTION public.lwb_unload_report_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE g record; v_u bigint;
BEGIN
  BEGIN
    IF coalesce(public.lwb_pc_checker(), false) AND public.lwb_unload_report(NEW.id) THEN
      -- a bill that waited because a plate was still open
      v_u := public.lwb_unload_of_bill(NEW.id);
      FOR g IN SELECT b.id FROM public.lwb_goods_inward b WHERE b.id <> NEW.id AND b.received_date BETWEEN NEW.received_date - 15 AND NEW.received_date + 15
          AND public.lwb_unload_veh(b.vehicle_no) = public.lwb_unload_veh(NEW.vehicle_no) AND public.lwb_unload_of_bill(b.id) = v_u
          AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks k WHERE k.inward_id = b.id) LOOP
        PERFORM public.lwb_unload_report(g.id);
      END LOOP;
      SET CONSTRAINTS public.trg_lwb_pdr_stock IMMEDIATE; -- its stock entry now, so that an error stays in here
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'lwb_unload_report %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_lwb_unload_report ON public.lwb_goods_inward;
CREATE CONSTRAINT TRIGGER trg_lwb_unload_report AFTER INSERT ON public.lwb_goods_inward
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.lwb_unload_report_trg();

DO $patch$ DECLARE d text; a text := '''lwb_unload_board'','; BEGIN
  SELECT pg_get_functiondef('public.lwb_gate_tablet_gate(text)'::regprocedure) INTO d;
  IF position('lwb_unload_submit' IN d) = 0 THEN
    IF position(a IN d) = 0 THEN RAISE EXCEPTION 'lwb_unload_submit: expected line not found in lwb_gate_tablet_gate'; END IF;
    EXECUTE replace(d, a, a || '''lwb_unload_submit'',');
  END IF;
END $patch$;

REVOKE ALL ON FUNCTION public.lwb_unload_report(uuid), public.lwb_unload_report_trg() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_unload_submit(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_unload_submit(bigint) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

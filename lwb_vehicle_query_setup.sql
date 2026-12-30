-- LUXURY WRIST BRAND ERP — UNLOADING: ONE LIST, AND A TASK FOR A VEHICLE WITH A QUERY (Mohit, 30 Dec 2026)
--
-- Mohit: one page showed the unloading, the other did not. Now both read lwb_unload_board(): To unload, Unloading now,
-- Unloaded (7 days), and for each unloaded vehicle "No damage" or its query. A vehicle with a query gives the Sales Head
-- a popup (vehicle-query.js) and one task by itself: he writes an update, then closes it as solved.
--   Query = damage / gasless / short of the vehicle check, mismatch of Gate Pass (wrong / extra / not in bill), and a
--   damaged plate that fits no bill. One open task per vehicle visit (auto_key VEHICLE_QUERY:…), all its bills together.
--   Who: the Sales Head who made the purchase bill; without one, the Sales Head who made the most purchase bills in
--   60 days; else Admin. The task closes by itself only when the query is removed (report corrected to All OK).
-- Needs: lwb_unload_submit_setup.sql, lwb_gate_pass_setup.sql, lwb_task_auto_links_setup.sql, lwb_purchase_claim_batch_setup.sql.
-- NOTE: lwb_unload_setup.sql also defines lwb_unload_board(); if it is run again, run this file after it.
-- No stock, claim or bill is changed here. Safe to run again.

BEGIN;

-- What is wrong with a vehicle: [{inv, what, item, qty, batch, note}]
CREATE OR REPLACE FUNCTION public.lwb_vehicle_query(p_unload bigint, p_bills uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH l AS (
    SELECT g.invoice_no AS inv, CASE i.issue WHEN 'DAMAGE' THEN 'Damage' WHEN 'LEAKAGE' THEN 'Damage' WHEN 'SHORTAGE' THEN 'Short' ELSE 'Gasless' END AS what,
           i.sku_name AS item, i.cases::numeric AS cs, i.pcs::numeric AS pc, i.batch_no AS batch, NULL::text AS note
    FROM public.lwb_purchase_checks c JOIN public.lwb_purchase_check_items i ON i.check_id = c.id JOIN public.lwb_goods_inward g ON g.id = c.inward_id
    WHERE c.inward_id = ANY(coalesce(p_bills, '{}'))
    UNION ALL
    SELECT g.invoice_no, CASE upper(x ->> 'what') WHEN 'WRONG_SKU' THEN 'Wrong item' WHEN 'EXTRA' THEN 'Extra' WHEN 'NOT_BILLED' THEN 'Not in bill' ELSE 'Mismatch' END,
           coalesce(nullif(btrim(x ->> 'got_sku'), ''), x ->> 'billed_sku'), coalesce(nullif(x ->> 'cs', ''), '0')::numeric, coalesce(nullif(x ->> 'pcs', ''), '0')::numeric, NULL,
           CASE WHEN upper(x ->> 'what') = 'WRONG_SKU' THEN 'billed ' || nullif(btrim(x ->> 'billed_sku'), '') END
    FROM public.lwb_gate_log m JOIN public.lwb_goods_inward g ON g.id = m.inward_id
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.detail) = 'array' THEN m.detail ELSE '[]'::jsonb END) x
    WHERE m.kind = 'MISMATCH' AND m.inward_id = ANY(coalesce(p_bills, '{}'))
    UNION ALL
    SELECT NULL, CASE p.issue WHEN 'SHORTAGE' THEN 'Short' WHEN 'GASLESS' THEN 'Gasless' ELSE 'Damage' END, p.sku_name, p.cases, p.pcs, p.batch_no,
           CASE WHEN cardinality(coalesce(p_bills, '{}')) = 0 THEN 'bill not made yet' ELSE 'does not fit the bill' END
    FROM public.lwb_unload_plates p JOIN public.lwb_unload u ON u.id = p.unload_id
    WHERE p.unload_id = p_unload AND p.removed_at IS NULL AND u.ended_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks k WHERE k.inward_id = p.used_inward)),
  s AS (SELECT inv, what, item, batch, note, sum(cs) AS cs, sum(pc) AS pc FROM l GROUP BY 1, 2, 3, 4, 5)
  SELECT coalesce(jsonb_agg(jsonb_build_object('inv', inv, 'what', what, 'item', item, 'cs', cs::int, 'pc', pc::int, 'batch', batch, 'note', note,
      'qty', concat_ws(' + ', CASE WHEN cs > 0 THEN cs::int || ' cs' END, CASE WHEN pc > 0 THEN pc::int || ' pcs' END)) ORDER BY what, item, batch, inv), '[]')
  FROM s
$fn$;

-- Make / change / close the task of one vehicle visit.
CREATE OR REPLACE FUNCTION public.lwb_vehicle_query_sync(p_unload bigint, p_inward uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  u public.lwb_unload; t public.lwb_tasks; v_un bigint := coalesce(p_unload, public.lwb_unload_of_bill(p_inward));
  v_bills uuid[]; v_ids text[]; q jsonb; v_sig text; v_key text; v_to uuid; v_veh text; v_inv text; v_sum text; v_txt text; v_res text; v_data jsonb; v_id bigint; v_link text;
BEGIN
  SELECT * INTO u FROM public.lwb_unload WHERE id = v_un AND removed_at IS NULL;
  IF u.id IS NOT NULL THEN
    SELECT array_agg(b.id ORDER BY b.invoice_no) INTO v_bills FROM public.lwb_goods_inward b
    WHERE b.received_date BETWEEN u.day - 30 AND u.day + 15 AND public.lwb_unload_veh(b.vehicle_no) = u.vehicle_no AND public.lwb_unload_of_bill(b.id) = u.id;
  END IF;
  IF p_inward IS NOT NULL AND NOT p_inward = ANY(coalesce(v_bills, '{}')) THEN v_bills := coalesce(v_bills, '{}') || p_inward; END IF;
  v_bills := coalesce(v_bills, '{}');
  v_ids := ARRAY(SELECT x::text FROM unnest(v_bills) x);
  IF u.id IS NULL AND cardinality(v_bills) = 0 THEN RETURN 'none'; END IF;
  v_key := 'VEHICLE_QUERY:' || coalesce('U' || u.id, 'B' || v_ids[1]);
  PERFORM pg_advisory_xact_lock(hashtext(v_key));
  q := public.lwb_vehicle_query(u.id, v_bills);
  SELECT * INTO t FROM public.lwb_tasks x WHERE x.auto_key LIKE 'VEHICLE\_QUERY:%' AND x.parent_id IS NULL
    AND (x.auto_key = v_key OR x.auto_data -> 'ids' ?| v_ids) ORDER BY x.id DESC LIMIT 1;
  IF jsonb_array_length(q) = 0 THEN
    IF t.status IN ('OPEN', 'IN_PROGRESS') THEN RETURN public.lwb_task_auto_put(t.auto_key, t.assigned_to, NULL, NULL, NULL, NULL, NULL, NULL, false); END IF;
    RETURN 'none';
  END IF;
  -- same goods = same query, also when its bill is made later
  SELECT string_agg(z.k, ';' ORDER BY z.k) INTO v_sig FROM (
    SELECT concat_ws('|', x ->> 'what', x ->> 'item', x ->> 'batch', sum((x ->> 'cs')::int), sum((x ->> 'pc')::int)) AS k FROM jsonb_array_elements(q) x GROUP BY x ->> 'what', x ->> 'item', x ->> 'batch') z;
  IF t.id IS NOT NULL AND t.status NOT IN ('OPEN', 'IN_PROGRESS') AND t.auto_data ->> 'sig' = v_sig THEN RETURN 'same'; END IF;
  -- an old report touched again (claim mail, amount) makes no new task
  IF t.id IS NULL AND NOT (coalesce(u.ended_at > now() - interval '3 days', false)
      OR EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id = ANY(v_bills) AND c.created_at > now() - interval '3 days')
      OR EXISTS (SELECT 1 FROM public.lwb_gate_log m WHERE m.inward_id = ANY(v_bills) AND m.kind = 'MISMATCH' AND m.at > now() - interval '3 days')) THEN RETURN 'old'; END IF;

  SELECT coalesce(u.vehicle_no, (SELECT nullif(public.lwb_unload_veh(b.vehicle_no), '') FROM public.lwb_goods_inward b WHERE b.id = v_bills[1]), 'Vehicle') INTO v_veh;
  SELECT string_agg(b.invoice_no, ', ' ORDER BY b.invoice_no) INTO v_inv FROM public.lwb_goods_inward b WHERE b.id = ANY(v_bills);
  SELECT string_agg(w.what || ' ' || concat_ws(' + ', CASE WHEN w.cs > 0 THEN w.cs || ' cs' END, CASE WHEN w.pc > 0 THEN w.pc || ' pcs' END), ', ' ORDER BY w.what) INTO v_sum
  FROM (SELECT x ->> 'what' AS what, sum((x ->> 'cs')::int) AS cs, sum((x ->> 'pc')::int) AS pc FROM jsonb_array_elements(q) x GROUP BY 1) w;
  SELECT string_agg(concat_ws(' · ', x ->> 'what', x ->> 'item', x ->> 'qty', 'Batch ' || nullif(x ->> 'batch', ''), 'Inv ' || (x ->> 'inv'), x ->> 'note'), E'\n') INTO v_txt FROM jsonb_array_elements(q) x;

  IF t.status IN ('OPEN', 'IN_PROGRESS') THEN v_to := t.assigned_to; v_key := t.auto_key;
  ELSE
    SELECT p.id INTO v_to FROM public.lwb_goods_inward b JOIN public.user_profiles p ON p.id = b.created_by AND p.active AND lower(btrim(p.role)) = 'manager'
    WHERE b.id = ANY(v_bills) ORDER BY b.created_at DESC LIMIT 1;
    IF v_to IS NULL THEN
      SELECT p.id INTO v_to FROM public.lwb_goods_inward b JOIN public.user_profiles p ON p.id = b.created_by AND p.active AND lower(btrim(p.role)) = 'manager'
      WHERE b.created_at > now() - interval '60 days' GROUP BY p.id ORDER BY count(*) DESC, p.id LIMIT 1;
    END IF;
    IF v_to IS NULL THEN
      SELECT p.id INTO v_to FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin' ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
    END IF;
  END IF;
  v_data := jsonb_build_object('veh', v_veh, 'unload', u.id, 'ids', to_jsonb(v_ids), 'inv', v_inv, 'q', q, 'sig', v_sig,
    'by', (SELECT nullif(btrim(p.full_name), '') FROM public.user_profiles p WHERE p.id = coalesce(u.ended_by, auth.uid())), 'at', coalesce(u.ended_at, now()));
  -- a small change (bill made later) keeps the time and name of the first report
  IF t.status IN ('OPEN', 'IN_PROGRESS') AND t.auto_data ->> 'sig' = v_sig THEN v_data := v_data || jsonb_build_object('by', t.auto_data -> 'by', 'at', t.auto_data -> 'at'); END IF;
  v_link := CASE WHEN cardinality(v_bills) > 0 THEN 'purchase-register.html?report=' || v_ids[1] ELSE 'gate-pass.html?tab=pur' END;
  v_res := public.lwb_task_auto_put(v_key, v_to, '🚛 ' || v_veh || ' · ' || v_sum,
    'This purchase vehicle was unloaded with a query' || coalesce(' (Inv ' || v_inv || ')', ' (bill not made yet)') || ':' || E'\n' || v_txt || E'\n'
      || 'Write your update here. When it is settled, close the task with a note.',
    coalesce(t.due_date, public.lwb_task_today()), v_link, v_data, NULL, true);
  SELECT max(x.id) INTO v_id FROM public.lwb_tasks x WHERE x.auto_key = v_key AND x.assigned_to = v_to AND x.status IN ('OPEN', 'IN_PROGRESS');
  UPDATE public.lwb_tasks SET proof = 'NOTE', link_id = v_link WHERE id = v_id AND (proof, link_id) IS DISTINCT FROM ('NOTE', v_link);
  -- more goods found after the update: ask again
  IF t.status = 'IN_PROGRESS' AND t.auto_data ->> 'sig' IS DISTINCT FROM v_sig THEN
    UPDATE public.lwb_tasks SET status = 'OPEN' WHERE id = t.id;
    PERFORM public.lwb_task_notify(v_to, 'Vehicle query changed: ' || v_veh, 'TSK-' || t.id || ' · ' || v_sum || '.', 'TASK_NOTE');
  END IF;
  RETURN v_res;
END;
$fn$;

-- After the vehicle check, the mismatch and the end of unloading. A problem here never stops those.
CREATE OR REPLACE FUNCTION public.lwb_vehicle_query_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r jsonb := to_jsonb(NEW);
BEGIN
  BEGIN
    IF TG_TABLE_NAME = 'lwb_unload' THEN PERFORM public.lwb_vehicle_query_sync(NEW.id, NULL);
    ELSE PERFORM public.lwb_vehicle_query_sync(NULL, (r ->> 'inward_id')::uuid);
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'lwb_vehicle_query % %: %', TG_TABLE_NAME, r ->> 'id', SQLERRM;
  END;
  RETURN NULL;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_lwb_vehicle_query ON public.lwb_purchase_checks;
CREATE CONSTRAINT TRIGGER trg_lwb_vehicle_query AFTER INSERT OR UPDATE ON public.lwb_purchase_checks
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.lwb_vehicle_query_trg();
DROP TRIGGER IF EXISTS trg_lwb_vehicle_query ON public.lwb_gate_log;
CREATE CONSTRAINT TRIGGER trg_lwb_vehicle_query AFTER INSERT ON public.lwb_gate_log
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.kind = 'MISMATCH') EXECUTE FUNCTION public.lwb_vehicle_query_trg();
DROP TRIGGER IF EXISTS trg_lwb_vehicle_query ON public.lwb_unload;
CREATE CONSTRAINT TRIGGER trg_lwb_vehicle_query AFTER UPDATE OF ended_at ON public.lwb_unload
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.ended_at IS NOT NULL AND OLD.ended_at IS NULL) EXECUTE FUNCTION public.lwb_vehicle_query_trg();

-- ---------- the one list ----------
-- Its latest task with the last update a person wrote.
CREATE OR REPLACE FUNCTION public.lwb_vehicle_query_task(p_unload bigint, p_bills uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT jsonb_build_object('id', t.id, 'status', t.status, 'to', t.assigned_to_name, 'mine', t.assigned_to = auth.uid(),
    'note', (SELECT jsonb_build_object('t', regexp_replace(n.body, '^(Started|Marked done|Opened again)( · |$)', ''), 'by', n.by_name, 'at', n.created_at)
             FROM public.lwb_task_updates n WHERE n.task_id = t.id AND n.by_name <> 'System' ORDER BY n.id DESC LIMIT 1))
  FROM public.lwb_tasks t WHERE t.auto_key LIKE 'VEHICLE\_QUERY:%' AND t.parent_id IS NULL AND t.status <> 'CANCELLED'
    AND (t.auto_key = 'VEHICLE_QUERY:U' || p_unload OR t.auto_data -> 'ids' ?| p_bills::text[]) ORDER BY t.id DESC LIMIT 1
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_unload_board()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_day date := public.lwb_gate_today();
BEGIN
  IF NOT public.lwb_unload_can() THEN RAISE EXCEPTION 'Only Admin, Sales Head or Godown Manager.'; END IF;
  RETURN jsonb_build_object(
    'skus', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'n', s.sku_name, 'p', greatest(coalesce(s.pcs_per_case, 1), 1), 'k', s.cases_per_pallet,
               'u', coalesce(s.pack_unit, c.pack_unit, 'CASE')) ORDER BY s.sku_name), '[]')
             FROM public.sku_master s LEFT JOIN public.lwb_companies c ON c.id = s.company_id WHERE s.is_active),
    'codes', (SELECT coalesce(jsonb_object_agg(k.code, k.sku_id), '{}') FROM public.lwb_unload_codes k),
    'vehicles', (
      WITH gate AS (
        SELECT * FROM (
          SELECT p.day, p.vehicle_no AS veh, p.at, p.invoice_no AS inv, p.driver_name AS drv, p.driver_mobile AS mob, public.lwb_unload_at(p.vehicle_no, p.at) AS u
          FROM public.lwb_gate_purchase_in p WHERE p.removed_at IS NULL AND p.day >= v_day - 10) z
        WHERE z.u IS NOT NULL OR z.day >= v_day - 1),
      bill AS (
        SELECT * FROM (
          SELECT g.id, public.lwb_unload_veh(g.vehicle_no) AS veh, g.invoice_no AS inv, g.driver_name AS drv, g.driver_mobile AS mob, coalesce(g.time_in, g.created_at) AS at, g.received_date AS rd,
                 g.supplier_name AS sup, public.lwb_unload_of_bill(g.id) AS u, EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id = g.id) AS checked
          FROM public.lwb_goods_inward g WHERE g.received_date >= v_day - 10 AND length(public.lwb_unload_veh(g.vehicle_no)) BETWEEN 4 AND 20) z
        WHERE z.u IS NOT NULL OR z.rd >= v_day - 3),
      visit AS (
        SELECT x.veh, x.u FROM gate x UNION SELECT b.veh, b.u FROM bill b WHERE b.u IS NOT NULL OR NOT b.checked
        UNION SELECT w.vehicle_no, w.id FROM public.lwb_unload w WHERE w.removed_at IS NULL AND w.day >= v_day - 7),
      full_ AS (
        SELECT v.veh, v.u,
          (SELECT min(x.at) FROM gate x WHERE x.veh = v.veh AND x.u IS NOT DISTINCT FROM v.u) AS gate_at,
          (SELECT min(b.at) FROM bill b WHERE b.veh = v.veh AND b.u IS NOT DISTINCT FROM v.u) AS bill_at,
          coalesce((SELECT max(x.drv) FROM gate x WHERE x.veh = v.veh AND x.u IS NOT DISTINCT FROM v.u), (SELECT max(b.drv) FROM bill b WHERE b.veh = v.veh AND b.u IS NOT DISTINCT FROM v.u)) AS drv,
          coalesce((SELECT max(x.mob) FROM gate x WHERE x.veh = v.veh AND x.u IS NOT DISTINCT FROM v.u), (SELECT max(b.mob) FROM bill b WHERE b.veh = v.veh AND b.u IS NOT DISTINCT FROM v.u)) AS mob,
          (SELECT coalesce(jsonb_agg(x.inv ORDER BY x.at), '[]') FROM gate x WHERE x.veh = v.veh AND x.u IS NOT DISTINCT FROM v.u) AS invs,
          (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'inv', b.inv, 'sup', b.sup, 'checked', b.checked,
               'cs', (SELECT sum(i.cases) FROM public.lwb_goods_inward_items i WHERE i.inward_id = b.id),
               'skus', (SELECT coalesce(jsonb_agg(DISTINCT i.sku_id), '[]') FROM public.lwb_goods_inward_items i WHERE i.inward_id = b.id AND i.sku_id IS NOT NULL)) ORDER BY b.inv), '[]')
             FROM bill b WHERE b.veh = v.veh AND b.u IS NOT DISTINCT FROM v.u) AS bills,
          (SELECT coalesce(array_agg(b.id), '{}') FROM bill b WHERE b.veh = v.veh AND b.u IS NOT DISTINCT FROM v.u) AS ids,
          (SELECT count(*) FROM gate x WHERE x.veh = v.veh AND x.u IS NOT DISTINCT FROM v.u
             AND NOT EXISTS (SELECT 1 FROM bill b WHERE b.veh = v.veh AND upper(btrim(b.inv)) = upper(x.inv) AND b.checked)) AS open_inv
        FROM visit v)
      SELECT coalesce(jsonb_agg(jsonb_build_object('veh', f.veh, 'at', coalesce(f.gate_at, f.bill_at, w.started_at), 'driver', f.drv, 'mobile', f.mob, 'invs', f.invs, 'bills', f.bills,
          'query', public.lwb_vehicle_query(w.id, f.ids),
          'task', public.lwb_vehicle_query_task(w.id, f.ids),
          'unload', CASE WHEN w.id IS NOT NULL THEN jsonb_build_object('id', w.id, 'at', w.started_at, 'by', w.started_name, 'damage', w.damage, 'end', w.ended_at,
             'plates', public.lwb_unload_plate_json(w.id)) END)
        ORDER BY (w.id IS NOT NULL AND w.ended_at IS NULL) DESC, (w.id IS NULL) DESC, coalesce(w.started_at, f.gate_at, f.bill_at) DESC), '[]')
      FROM full_ f LEFT JOIN public.lwb_unload w ON w.id = f.u
      -- a vehicle checked the old way, without Start unloading, is not asked again
      WHERE (w.id IS NOT NULL AND w.day >= CASE WHEN w.ended_at IS NULL THEN v_day - 1 ELSE v_day - 7 END)
         OR (w.id IS NULL AND (f.open_inv > 0 OR EXISTS (SELECT 1 FROM jsonb_array_elements(f.bills) b WHERE NOT (b ->> 'checked')::boolean))))
      -- checked without Start unloading ("vehicle arrived" popup, Check vehicle): shown as unloaded too
      || (SELECT coalesce(jsonb_agg(jsonb_build_object('veh', public.lwb_unload_veh(g.vehicle_no), 'at', coalesce(g.time_in, g.created_at), 'driver', g.driver_name, 'mobile', g.driver_mobile, 'invs', '[]'::jsonb,
            'bills', jsonb_build_array(jsonb_build_object('id', g.id, 'inv', g.invoice_no, 'sup', g.supplier_name, 'checked', true, 'skus', '[]'::jsonb,
               'cs', (SELECT sum(i.cases) FROM public.lwb_goods_inward_items i WHERE i.inward_id = g.id))),
            'query', public.lwb_vehicle_query(NULL, ARRAY[g.id]), 'task', public.lwb_vehicle_query_task(NULL, ARRAY[g.id]), 'unload', NULL,
            'chk', jsonb_build_object('at', c.created_at, 'by', public.lwb_gate_name(c.created_by))) ORDER BY c.created_at DESC), '[]')
          FROM public.lwb_purchase_checks c JOIN public.lwb_goods_inward g ON g.id = c.inward_id
          WHERE c.created_at >= (v_day - 7)::timestamp AT TIME ZONE 'Asia/Kolkata' AND public.lwb_unload_of_bill(g.id) IS NULL));
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_vehicle_query(bigint, uuid[]), public.lwb_vehicle_query_task(bigint, uuid[]), public.lwb_vehicle_query_sync(bigint, uuid), public.lwb_vehicle_query_trg() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_unload_board() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_unload_board() TO authenticated;

-- Vehicles of the last 3 days with a query get their task now.
DO $now$ DECLARE r record; BEGIN
  FOR r IN SELECT c.inward_id FROM public.lwb_purchase_checks c WHERE c.has_damage AND c.created_at > now() - interval '3 days' ORDER BY c.created_at LOOP
    PERFORM public.lwb_vehicle_query_sync(NULL, r.inward_id);
  END LOOP;
END $now$;

COMMIT;

NOTIFY pgrst, 'reload schema';

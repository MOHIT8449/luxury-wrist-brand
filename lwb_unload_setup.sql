-- LUXURY WRIST BRAND ERP — START UNLOADING + DAMAGED PLATES BY STICKER (Mohit, 29 Dec 2026)
--
-- Mohit: when a purchase vehicle starts to unload, press Start unloading, then say damage or no damage. For damage,
-- gasless, leakage, breakage or shortage the sticker of that plate (pallet) is scanned there and the quantity entered,
-- so that every damage has its batch number for the company claim. Only plates with damage are scanned.
--   lwb_unload            one row per unloading of a vehicle (start, damage yes / no, finish)
--   lwb_unload_plates     one row per damaged plate: item, batch, plate number, type, cases, pcs
--   lwb_unload_codes      product code on the sticker -> our SKU (learned when a plate is saved)
--   lwb_unload_board()                vehicles of today and yesterday (Add purchase + purchase bills), their unloading and plates
--   lwb_unload_start(vehicle)         Start unloading; Time In of its bills is filled when empty
--   lwb_unload_do(id, what)           DAMAGE / NO_DAMAGE / FINISH (Time Out of its bills) / CANCEL (wrong start, no plate yet)
--   lwb_unload_plate(p) / lwb_unload_plate_remove(id) / lwb_unload_photo(plate, path, mime, size)
--   lwb_unload_for_bill(bill)         plates that wait for this bill: the vehicle check fills itself from them
--   lwb_unload_use(bill, ids, undo)   these plates are in the vehicle check of this bill; their photos move to the bill
--   lwb_unload_batches(from, to)      batch-wise damage report (Admin, Sales Head)
-- No stock moves here: stock and the claim still come only from the vehicle check (lwb_purchase_damage_report).
-- Photos: lwb-documents, entity PLATE. lwb_doc_types / lwb_doc_access and the gate tablet list are patched in place
-- (after re-running lwb_documents_setup.sql or lwb_gate_tablet_setup.sql, run this file again).
-- Needs: lwb_gate_pass_setup.sql, lwb_gate_purchase_in_setup.sql, lwb_purchase_claim_batch_setup.sql, lwb_documents_setup.sql,
-- lwb_gate_tablet_setup.sql. Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_unload (
  id          bigserial PRIMARY KEY,
  day         date NOT NULL,
  vehicle_no  text NOT NULL CHECK (vehicle_no ~ '^[A-Z0-9]{4,20}$'),
  started_at  timestamptz NOT NULL DEFAULT now(),
  started_by  uuid NOT NULL,
  started_name text,
  damage      boolean,
  damage_at   timestamptz,
  ended_at    timestamptz,
  ended_by    uuid,
  removed_at  timestamptz,
  removed_by  uuid
);
CREATE INDEX IF NOT EXISTS lwb_unload_vehicle ON public.lwb_unload (vehicle_no, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_unload_one_open ON public.lwb_unload (vehicle_no) WHERE ended_at IS NULL AND removed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.lwb_unload_plates (
  id           bigserial PRIMARY KEY,
  unload_id    bigint NOT NULL REFERENCES public.lwb_unload(id),
  sku_id       uuid NOT NULL,
  sku_name     text NOT NULL,
  pcs_per_case integer NOT NULL DEFAULT 1,
  issue        text NOT NULL CHECK (issue IN ('DAMAGE','GASLESS','SHORTAGE')),
  cases        integer NOT NULL DEFAULT 0 CHECK (cases BETWEEN 0 AND 2000),
  pcs          integer NOT NULL DEFAULT 0 CHECK (pcs BETWEEN 0 AND 20000),
  batch_no     text CHECK (batch_no IS NULL OR length(batch_no) BETWEEN 2 AND 30),
  no_sticker   boolean NOT NULL DEFAULT false,
  plate_no     text CHECK (plate_no IS NULL OR plate_no ~ '^[0-9]{6,20}$'),
  product_code text CHECK (product_code IS NULL OR product_code ~ '^[0-9]{4,10}$'),
  best_before  date,
  plate_cases  integer CHECK (plate_cases IS NULL OR plate_cases BETWEEN 1 AND 2000),
  by_user      uuid NOT NULL,
  by_name      text,
  at           timestamptz NOT NULL DEFAULT now(),
  used_inward  uuid,
  used_at      timestamptz,
  removed_at   timestamptz,
  removed_by   uuid,
  CHECK (cases + pcs > 0)
);
CREATE INDEX IF NOT EXISTS lwb_unload_plates_unload ON public.lwb_unload_plates (unload_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS lwb_unload_plates_used ON public.lwb_unload_plates (used_inward) WHERE used_inward IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS lwb_unload_plates_once ON public.lwb_unload_plates (plate_no, issue) WHERE removed_at IS NULL AND plate_no IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.lwb_unload_codes (
  code   text PRIMARY KEY CHECK (code ~ '^[0-9]{4,10}$'),
  sku_id uuid NOT NULL,
  at     timestamptz NOT NULL DEFAULT now(),
  by_user uuid
);

DO $do$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['lwb_unload','lwb_unload_plates','lwb_unload_codes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
  REVOKE ALL ON SEQUENCE public.lwb_unload_id_seq, public.lwb_unload_plates_id_seq FROM PUBLIC, anon, authenticated;
END $do$;

-- ---------- helpers (no login may call them) ----------
CREATE OR REPLACE FUNCTION public.lwb_unload_can()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT coalesce(public.lwb_gate_role(auth.uid()), '') IN ('admin','manager','warehouse') $fn$;

CREATE OR REPLACE FUNCTION public.lwb_unload_veh(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) $fn$;

-- The unloading an arrival at this time belongs to: the first one of the vehicle that was not over by then.
-- An unloading that was never finished counts for 20 hours.
CREATE OR REPLACE FUNCTION public.lwb_unload_at(p_vehicle text, p_at timestamptz)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT u.id FROM public.lwb_unload u
  WHERE u.vehicle_no = p_vehicle AND u.removed_at IS NULL AND u.started_at < p_at + interval '3 days'
    AND coalesce(u.ended_at, u.started_at + interval '20 hours') >= p_at
  ORDER BY u.started_at LIMIT 1
$fn$;

-- The unloading of a purchase bill: by its invoice at the gate; else the last one of the vehicle around the received date
-- (the bill is often made after the vehicle is empty).
CREATE OR REPLACE FUNCTION public.lwb_unload_of_bill(p_inward uuid)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_veh text; v_inv text; v_day date; v_at timestamptz;
BEGIN
  SELECT public.lwb_unload_veh(g.vehicle_no), upper(btrim(g.invoice_no)), g.received_date INTO v_veh, v_inv, v_day
  FROM public.lwb_goods_inward g WHERE g.id = p_inward;
  IF v_day IS NULL OR v_veh = '' THEN RETURN NULL; END IF;
  SELECT p.at, p.vehicle_no INTO v_at, v_veh FROM public.lwb_gate_purchase_in p
  WHERE p.removed_at IS NULL AND upper(p.invoice_no) = v_inv AND p.vehicle_no = v_veh AND v_day BETWEEN p.day - 30 AND p.day + 15
  ORDER BY p.at DESC LIMIT 1;
  IF FOUND THEN RETURN public.lwb_unload_at(v_veh, v_at); END IF;
  SELECT public.lwb_unload_veh(g.vehicle_no) INTO v_veh FROM public.lwb_goods_inward g WHERE g.id = p_inward;
  RETURN (SELECT u.id FROM public.lwb_unload u WHERE u.vehicle_no = v_veh AND u.removed_at IS NULL
            AND u.day BETWEEN v_day - 1 AND v_day + 3 ORDER BY abs(u.day - v_day), u.started_at DESC LIMIT 1);
END;
$fn$;

-- A plate is used only while the vehicle check of its bill is there.
CREATE OR REPLACE FUNCTION public.lwb_unload_plate_json(p_unload bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'sku', x.sku_id, 'name', x.sku_name, 'pack', x.pcs_per_case, 'issue', x.issue,
      'cs', x.cases, 'pc', x.pcs, 'batch', x.batch_no, 'nosticker', x.no_sticker, 'plate', x.plate_no, 'code', x.product_code,
      'bb', x.best_before, 'pcases', x.plate_cases, 'by', x.by_name, 'at', x.at,
      'used', EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id = x.used_inward),
      'photos', (SELECT coalesce(jsonb_agg(d.path ORDER BY d.id), '[]') FROM public.lwb_documents d
                 WHERE d.removed_at IS NULL AND d.path LIKE 'PLATE/' || x.id || '/%'
                   AND d.entity_id IN (x.id::text, x.used_inward::text))) ORDER BY x.id), '[]')
  FROM public.lwb_unload_plates x WHERE x.unload_id = p_unload AND x.removed_at IS NULL
$fn$;

REVOKE ALL ON FUNCTION public.lwb_unload_can(), public.lwb_unload_veh(text), public.lwb_unload_at(text, timestamptz),
  public.lwb_unload_of_bill(uuid), public.lwb_unload_plate_json(bigint) FROM PUBLIC, anon, authenticated;

-- ---------- the list on the gate screen ----------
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
        SELECT p.vehicle_no AS veh, p.at, p.invoice_no AS inv, p.driver_name AS drv, p.driver_mobile AS mob, public.lwb_unload_at(p.vehicle_no, p.at) AS u
        FROM public.lwb_gate_purchase_in p WHERE p.removed_at IS NULL AND p.day >= v_day - 1),
      bill AS (
        SELECT g.id, public.lwb_unload_veh(g.vehicle_no) AS veh, g.invoice_no AS inv, g.driver_name AS drv, g.driver_mobile AS mob, coalesce(g.time_in, g.created_at) AS at,
               g.supplier_name AS sup, public.lwb_unload_of_bill(g.id) AS u, EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id = g.id) AS checked
        FROM public.lwb_goods_inward g WHERE g.received_date >= v_day - 3 AND length(public.lwb_unload_veh(g.vehicle_no)) BETWEEN 4 AND 20),
      visit AS (
        SELECT x.veh, x.u FROM gate x UNION SELECT b.veh, b.u FROM bill b WHERE b.u IS NOT NULL OR NOT b.checked
        UNION SELECT w.vehicle_no, w.id FROM public.lwb_unload w WHERE w.removed_at IS NULL AND w.day >= v_day - 1),
      full_ AS (
        SELECT v.veh, v.u,
          (SELECT min(x.at) FROM gate x WHERE x.veh = v.veh AND x.u IS NOT DISTINCT FROM v.u) AS gate_at,
          (SELECT min(b.at) FROM bill b WHERE b.veh = v.veh AND b.u IS NOT DISTINCT FROM v.u) AS bill_at,
          coalesce((SELECT max(x.drv) FROM gate x WHERE x.veh = v.veh AND x.u IS NOT DISTINCT FROM v.u), (SELECT max(b.drv) FROM bill b WHERE b.veh = v.veh AND b.u IS NOT DISTINCT FROM v.u)) AS drv,
          coalesce((SELECT max(x.mob) FROM gate x WHERE x.veh = v.veh AND x.u IS NOT DISTINCT FROM v.u), (SELECT max(b.mob) FROM bill b WHERE b.veh = v.veh AND b.u IS NOT DISTINCT FROM v.u)) AS mob,
          (SELECT coalesce(jsonb_agg(x.inv ORDER BY x.at), '[]') FROM gate x WHERE x.veh = v.veh AND x.u IS NOT DISTINCT FROM v.u) AS invs,
          (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'inv', b.inv, 'sup', b.sup, 'checked', b.checked,
               'skus', (SELECT coalesce(jsonb_agg(DISTINCT i.sku_id), '[]') FROM public.lwb_goods_inward_items i WHERE i.inward_id = b.id AND i.sku_id IS NOT NULL)) ORDER BY b.inv), '[]')
             FROM bill b WHERE b.veh = v.veh AND b.u IS NOT DISTINCT FROM v.u) AS bills,
          (SELECT count(*) FROM gate x WHERE x.veh = v.veh AND x.u IS NOT DISTINCT FROM v.u
             AND NOT EXISTS (SELECT 1 FROM bill b WHERE b.veh = v.veh AND upper(btrim(b.inv)) = upper(x.inv) AND b.checked)) AS open_inv
        FROM visit v)
      SELECT coalesce(jsonb_agg(jsonb_build_object('veh', f.veh, 'at', coalesce(f.gate_at, f.bill_at, w.started_at), 'driver', f.drv, 'mobile', f.mob, 'invs', f.invs, 'bills', f.bills,
          'unload', CASE WHEN w.id IS NOT NULL THEN jsonb_build_object('id', w.id, 'at', w.started_at, 'by', w.started_name, 'damage', w.damage, 'end', w.ended_at,
             'plates', public.lwb_unload_plate_json(w.id)) END)
        ORDER BY (w.id IS NOT NULL AND w.ended_at IS NULL) DESC, (w.id IS NULL) DESC, coalesce(w.started_at, f.gate_at, f.bill_at) DESC), '[]')
      FROM full_ f LEFT JOIN public.lwb_unload w ON w.id = f.u
      -- a vehicle checked the old way, without Start unloading, is not asked again
      WHERE (w.id IS NOT NULL AND w.day >= v_day - 1)
         OR (w.id IS NULL AND (f.open_inv > 0 OR EXISTS (SELECT 1 FROM jsonb_array_elements(f.bills) b WHERE NOT (b ->> 'checked')::boolean)))));
END;
$fn$;

-- ---------- start / damage yes or no / finish ----------
CREATE OR REPLACE FUNCTION public.lwb_unload_start(p_vehicle text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_veh text := public.lwb_unload_veh(p_vehicle); v_id bigint; v_open timestamptz;
BEGIN
  IF NOT public.lwb_unload_can() THEN RAISE EXCEPTION 'Only Admin, Sales Head or Godown Manager can start unloading.'; END IF;
  IF length(v_veh) NOT BETWEEN 4 AND 20 THEN RAISE EXCEPTION 'Enter the full vehicle number.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_unload:' || v_veh));
  -- one that nobody finished is closed at the time it stopped counting
  UPDATE public.lwb_unload SET ended_at = started_at + interval '20 hours'
  WHERE vehicle_no = v_veh AND ended_at IS NULL AND removed_at IS NULL AND started_at < now() - interval '20 hours';
  SELECT started_at INTO v_open FROM public.lwb_unload WHERE vehicle_no = v_veh AND ended_at IS NULL AND removed_at IS NULL;
  IF FOUND THEN RAISE EXCEPTION 'Unloading of % already started at %.', v_veh, to_char(v_open AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM'); END IF;
  INSERT INTO public.lwb_unload(day, vehicle_no, started_by, started_name) VALUES (public.lwb_gate_today(), v_veh, auth.uid(), public.lwb_gate_name(auth.uid())) RETURNING id INTO v_id;
  -- Time In = when it came to the gate (Add purchase), else now
  UPDATE public.lwb_goods_inward g SET time_in = coalesce((SELECT min(p.at) FROM public.lwb_gate_purchase_in p WHERE p.removed_at IS NULL
    AND p.vehicle_no = v_veh AND p.day >= public.lwb_gate_today() - 1 AND public.lwb_unload_at(p.vehicle_no, p.at) = v_id), now())
  WHERE g.time_in IS NULL AND g.received_date >= public.lwb_gate_today() - 3 AND public.lwb_unload_veh(g.vehicle_no) = v_veh AND public.lwb_unload_of_bill(g.id) = v_id;
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_unload_do(p_id bigint, p_do text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE u public.lwb_unload; v text := upper(btrim(coalesce(p_do, ''))); v_n integer;
BEGIN
  IF NOT public.lwb_unload_can() THEN RAISE EXCEPTION 'Only Admin, Sales Head or Godown Manager.'; END IF;
  SELECT * INTO u FROM public.lwb_unload WHERE id = p_id AND removed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This unloading was removed. Open the list again.'; END IF;
  SELECT count(*) INTO v_n FROM public.lwb_unload_plates WHERE unload_id = p_id AND removed_at IS NULL;
  IF v = 'DAMAGE' THEN UPDATE public.lwb_unload SET damage = true, damage_at = now() WHERE id = p_id;
  ELSIF v = 'NO_DAMAGE' THEN
    IF v_n > 0 THEN RAISE EXCEPTION 'Remove the % damaged plate(s) first.', v_n; END IF;
    UPDATE public.lwb_unload SET damage = false, damage_at = now() WHERE id = p_id;
  ELSIF v = 'FINISH' THEN
    IF u.ended_at IS NOT NULL THEN RETURN; END IF;
    IF u.damage IS NULL THEN RAISE EXCEPTION 'First press Damage or No damage.'; END IF;
    IF u.damage AND v_n = 0 THEN RAISE EXCEPTION 'Add the damaged plate, or press No damage.'; END IF;
    UPDATE public.lwb_unload SET ended_at = now(), ended_by = auth.uid() WHERE id = p_id;
    UPDATE public.lwb_goods_inward g SET time_out = now()
    WHERE g.time_in IS NOT NULL AND g.time_out IS NULL AND g.time_in > now() - interval '3 days' AND g.received_date >= u.day - 3
      AND public.lwb_unload_veh(g.vehicle_no) = u.vehicle_no AND public.lwb_unload_of_bill(g.id) = p_id;
  ELSIF v = 'CANCEL' THEN
    IF v_n > 0 THEN RAISE EXCEPTION 'Remove the % damaged plate(s) first.', v_n; END IF;
    IF u.ended_at IS NOT NULL THEN RAISE EXCEPTION 'Unloading is already finished.'; END IF;
    UPDATE public.lwb_unload SET removed_at = now(), removed_by = auth.uid() WHERE id = p_id;
  ELSE RAISE EXCEPTION 'Unknown step.';
  END IF;
END;
$fn$;

-- ---------- damaged plate ----------
CREATE OR REPLACE FUNCTION public.lwb_unload_plate(p jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  u public.lwb_unload; s record; o record; v_id bigint;
  v_issue text := upper(btrim(coalesce(p->>'issue', ''))); v_cs integer; v_pc integer; v_kc integer; v_bb date;
  v_batch text := nullif(upper(regexp_replace(coalesce(p->>'batch', ''), '\s+', '', 'g')), '');
  v_ns boolean := coalesce((p->>'nosticker')::boolean, false);
  v_plate text := nullif(regexp_replace(coalesce(p->>'plate', ''), '[^0-9]', '', 'g'), '');
  v_code text := nullif(regexp_replace(coalesce(p->>'code', ''), '[^0-9]', '', 'g'), '');
BEGIN
  IF NOT public.lwb_unload_can() THEN RAISE EXCEPTION 'Only Admin, Sales Head or Godown Manager can add a damaged plate.'; END IF;
  SELECT * INTO u FROM public.lwb_unload WHERE id = (p->>'unload')::bigint AND removed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Press Start unloading first.'; END IF;
  IF coalesce(p->>'cs', '') !~ '^[0-9]{0,5}$' OR coalesce(p->>'pc', '') !~ '^[0-9]{0,5}$' OR coalesce(p->>'pcases', '') !~ '^[0-9]{0,4}$' THEN
    RAISE EXCEPTION 'Cases and PCS must be whole numbers.'; END IF;
  v_cs := coalesce(nullif(p->>'cs', '')::int, 0); v_pc := coalesce(nullif(p->>'pc', '')::int, 0); v_kc := nullif(nullif(p->>'pcases', '')::int, 0);
  v_bb := CASE WHEN coalesce(p->>'bb', '') ~ '^20[0-9]{2}-(0[1-9]|1[0-2])-[0-3][0-9]$' THEN (p->>'bb')::date END;
  SELECT k.id, k.sku_name, greatest(coalesce(k.pcs_per_case, 1), 1) AS pack INTO s FROM public.sku_master k WHERE k.id::text = p->>'sku';
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose the item.'; END IF;
  IF v_issue NOT IN ('DAMAGE','GASLESS','SHORTAGE') THEN RAISE EXCEPTION 'Choose Damage, Gasless or Shortage.'; END IF;
  IF v_cs + v_pc = 0 THEN RAISE EXCEPTION 'Enter the cases or PCS.'; END IF;
  IF v_ns THEN v_plate := NULL; v_code := NULL;
  ELSIF v_batch IS NULL THEN RAISE EXCEPTION 'Scan the sticker or type the batch number. No sticker on the plate? Press No sticker.'; END IF;
  IF length(v_batch) NOT BETWEEN 2 AND 30 THEN RAISE EXCEPTION 'Check the batch number.'; END IF;
  IF v_plate IS NOT NULL AND length(v_plate) NOT BETWEEN 6 AND 20 THEN v_plate := NULL; END IF;
  IF v_code IS NOT NULL AND length(v_code) NOT BETWEEN 4 AND 10 THEN v_code := NULL; END IF;
  IF v_kc IS NOT NULL AND v_cs * s.pack + v_pc > v_kc * s.pack THEN RAISE EXCEPTION 'More than the plate: it has % cases.', v_kc; END IF;
  v_id := nullif(p->>'id', '')::bigint;
  IF v_plate IS NOT NULL THEN
    SELECT x.cases, x.pcs, w.vehicle_no, x.issue INTO o FROM public.lwb_unload_plates x JOIN public.lwb_unload w ON w.id = x.unload_id
    WHERE x.plate_no = v_plate AND x.removed_at IS NULL AND x.id IS DISTINCT FROM v_id AND (x.issue = v_issue OR x.unload_id <> u.id) LIMIT 1;
    IF FOUND THEN RAISE EXCEPTION 'This plate is already added (% cases, vehicle %). Change that entry.', o.cases, o.vehicle_no; END IF;
  END IF;
  IF v_id IS NOT NULL THEN
    UPDATE public.lwb_unload_plates x SET sku_id = s.id, sku_name = s.sku_name, pcs_per_case = s.pack, issue = v_issue, cases = v_cs, pcs = v_pc, batch_no = v_batch,
      no_sticker = v_ns, plate_no = v_plate, product_code = v_code, best_before = v_bb, plate_cases = v_kc
    WHERE x.id = v_id AND x.unload_id = u.id AND x.removed_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id = x.used_inward);
    IF NOT FOUND THEN RAISE EXCEPTION 'This plate is already in the vehicle check. Change it there.'; END IF;
  ELSE
    INSERT INTO public.lwb_unload_plates(unload_id, sku_id, sku_name, pcs_per_case, issue, cases, pcs, batch_no, no_sticker, plate_no, product_code, best_before, plate_cases, by_user, by_name)
    VALUES (u.id, s.id, s.sku_name, s.pack, v_issue, v_cs, v_pc, v_batch, v_ns, v_plate, v_code, v_bb, v_kc, auth.uid(), public.lwb_gate_name(auth.uid())) RETURNING id INTO v_id;
  END IF;
  UPDATE public.lwb_unload SET damage = true, damage_at = now() WHERE id = u.id AND damage IS DISTINCT FROM true;
  IF v_code IS NOT NULL THEN
    INSERT INTO public.lwb_unload_codes AS k (code, sku_id, by_user) VALUES (v_code, s.id, auth.uid())
    ON CONFLICT (code) DO UPDATE SET sku_id = excluded.sku_id, by_user = excluded.by_user, at = now() WHERE k.sku_id <> excluded.sku_id;
  END IF;
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_unload_plate_remove(p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_unload_can() THEN RAISE EXCEPTION 'Only Admin, Sales Head or Godown Manager.'; END IF;
  UPDATE public.lwb_unload_plates x SET removed_at = now(), removed_by = auth.uid()
  WHERE x.id = p_id AND x.removed_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id = x.used_inward);
  IF NOT FOUND THEN RAISE EXCEPTION 'This plate is already in the vehicle check. Change it there.'; END IF;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_unload_photo(p_plate bigint, p_path text, p_mime text, p_size integer DEFAULT 0)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.lwb_unload_plates WHERE id = p_plate AND removed_at IS NULL) THEN RAISE EXCEPTION 'Save the plate first.'; END IF;
  RETURN public.lwb_doc_add('PLATE', p_plate::text, 'DAMAGE', p_path, NULL, p_mime, p_size, NULL);
END;
$fn$;

-- ---------- vehicle check of the bill ----------
CREATE OR REPLACE FUNCTION public.lwb_unload_for_bill(p_inward uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE u public.lwb_unload; v_all jsonb;
BEGIN
  IF NOT coalesce(public.lwb_pc_checker(), false) THEN RAISE EXCEPTION 'Only Admin, Sales Head, Accounts or Godown Manager.'; END IF;
  SELECT * INTO u FROM public.lwb_unload WHERE id = public.lwb_unload_of_bill(p_inward);
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(jsonb_agg(x), '[]') INTO v_all FROM jsonb_array_elements(public.lwb_unload_plate_json(u.id)) x WHERE NOT (x->>'used')::boolean;
  RETURN jsonb_build_object('id', u.id, 'at', u.started_at, 'end', u.ended_at, 'damage', u.damage,
    'gate_at', (SELECT min(p.at) FROM public.lwb_gate_purchase_in p WHERE p.removed_at IS NULL AND p.vehicle_no = u.vehicle_no AND p.day >= u.day - 2 AND public.lwb_unload_at(p.vehicle_no, p.at) = u.id),
    'plates', (SELECT coalesce(jsonb_agg(x), '[]') FROM jsonb_array_elements(v_all) x WHERE EXISTS (SELECT 1 FROM public.lwb_goods_inward_items i WHERE i.inward_id = p_inward AND i.sku_id::text = x->>'sku')),
    'other', (SELECT coalesce(jsonb_agg(x), '[]') FROM jsonb_array_elements(v_all) x WHERE NOT EXISTS (SELECT 1 FROM public.lwb_goods_inward_items i WHERE i.inward_id = p_inward AND i.sku_id::text = x->>'sku')));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_unload_use(p_inward uuid, p_ids bigint[], p_undo boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_u bigint; v_ids bigint[];
BEGIN
  IF NOT coalesce(public.lwb_pc_checker(), false) THEN RAISE EXCEPTION 'Only Admin, Sales Head, Accounts or Godown Manager.'; END IF;
  v_u := public.lwb_unload_of_bill(p_inward);
  IF p_undo THEN
    WITH t AS (UPDATE public.lwb_unload_plates SET used_inward = NULL, used_at = NULL
      WHERE id = ANY(p_ids) AND unload_id = v_u AND used_inward = p_inward AND used_at > now() - interval '10 minutes' RETURNING id)
    SELECT array_agg(id) INTO v_ids FROM t;
    UPDATE public.lwb_documents d SET entity_type = 'PLATE', entity_id = split_part(d.path, '/', 2)
    WHERE d.entity_type = 'PURCHASE_BILL' AND d.entity_id = p_inward::text AND d.path LIKE 'PLATE/%' AND split_part(d.path, '/', 2) = ANY(v_ids::text[]);
  ELSE
    WITH t AS (UPDATE public.lwb_unload_plates x SET used_inward = p_inward, used_at = now()
      WHERE x.id = ANY(p_ids) AND x.unload_id = v_u AND x.removed_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id = x.used_inward) RETURNING x.id)
    SELECT array_agg(id) INTO v_ids FROM t;
    UPDATE public.lwb_documents d SET entity_type = 'PURCHASE_BILL', entity_id = p_inward::text
    WHERE d.removed_at IS NULL AND d.path LIKE 'PLATE/%' AND split_part(d.path, '/', 2) = ANY(v_ids::text[]);
  END IF;
  RETURN coalesce(cardinality(v_ids), 0);
END;
$fn$;

-- ---------- batch-wise report ----------
CREATE OR REPLACE FUNCTION public.lwb_unload_batches(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF coalesce(public.lwb_gate_role(auth.uid()), '') NOT IN ('admin', 'manager') THEN RAISE EXCEPTION 'Only Admin or Sales Head.'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(r ORDER BY r->>'day' DESC, r->>'sku'), '[]') FROM (
    SELECT jsonb_build_object('batch', i.batch_no, 'sku', i.sku_name, 'pack', greatest(i.pcs_per_case, 1), 'issue', CASE i.issue WHEN 'LEAKAGE' THEN 'DAMAGE' ELSE i.issue END,
        'cs', i.cases, 'pc', i.pcs, 'day', c.verified_on, 'inv', g.invoice_no, 'veh', g.vehicle_no, 'status', c.claim_status, 'bill', g.id,
        'plates', (SELECT count(*) FROM public.lwb_unload_plates x WHERE x.used_inward = g.id AND x.removed_at IS NULL AND x.sku_id = i.sku_id AND x.issue = i.issue AND x.batch_no IS NOT DISTINCT FROM i.batch_no)) AS r
    FROM public.lwb_purchase_check_items i JOIN public.lwb_purchase_checks c ON c.id = i.check_id JOIN public.lwb_goods_inward g ON g.id = c.inward_id
    WHERE c.verified_on BETWEEN p_from AND p_to
    UNION ALL
    -- scanned at the gate, its vehicle check is not made yet
    SELECT jsonb_build_object('batch', x.batch_no, 'sku', x.sku_name, 'pack', x.pcs_per_case, 'issue', x.issue, 'cs', x.cases, 'pc', x.pcs, 'day', u.day, 'inv', NULL, 'veh', u.vehicle_no,
        'status', 'WAITING', 'bill', NULL, 'plates', 1)
    FROM public.lwb_unload_plates x JOIN public.lwb_unload u ON u.id = x.unload_id
    WHERE x.removed_at IS NULL AND u.removed_at IS NULL AND u.day BETWEEN p_from AND p_to
      AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id = x.used_inward)) q);
END;
$fn$;

-- ---------- photos of a plate: a new record type of the documents ----------
DO $patch$
DECLARE d text; a text;
BEGIN
  SELECT pg_get_functiondef('public.lwb_doc_types(text)'::regprocedure) INTO d;
  IF position('''PLATE''' IN d) = 0 THEN
    a := '    ELSE NULL END';
    IF position(a IN d) = 0 THEN RAISE EXCEPTION 'lwb_unload: expected line not found in lwb_doc_types'; END IF;
    EXECUTE replace(d, a, '    WHEN ''PLATE'' THEN ARRAY[''DAMAGE'']' || chr(10) || a);
  END IF;
  SELECT pg_get_functiondef('public.lwb_doc_access(text,text,text)'::regprocedure) INTO d;
  IF position('''PLATE''' IN d) = 0 THEN
    a := '  END CASE;';
    IF position(a IN d) = 0 THEN RAISE EXCEPTION 'lwb_unload: expected line not found in lwb_doc_access'; END IF;
    EXECUTE replace(d, a, '    WHEN ''PLATE'' THEN v_edit := ARRAY[''admin'',''manager'',''warehouse'']; v_view := ARRAY[''admin'',''manager'',''warehouse'',''accounts'']; v_page := ''gate-pass.html'';' || chr(10) || a);
  END IF;
  -- the shared gate tablet may do this work
  SELECT pg_get_functiondef('public.lwb_gate_tablet_gate(text)'::regprocedure) INTO d;
  IF position('lwb_unload_board' IN d) = 0 THEN
    a := '''lwb_purchase_check_batches'',';
    IF position(a IN d) = 0 THEN RAISE EXCEPTION 'lwb_unload: expected line not found in lwb_gate_tablet_gate'; END IF;
    EXECUTE replace(d, a, a || '''lwb_unload_board'',''lwb_unload_start'',''lwb_unload_do'',''lwb_unload_plate'',''lwb_unload_plate_remove'',''lwb_unload_photo'',''lwb_unload_for_bill'',''lwb_unload_use'',');
  END IF;
END $patch$;

DO $do$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['lwb_unload_board()','lwb_unload_start(text)','lwb_unload_do(bigint,text)','lwb_unload_plate(jsonb)','lwb_unload_plate_remove(bigint)',
      'lwb_unload_photo(bigint,text,text,integer)','lwb_unload_for_bill(uuid)','lwb_unload_use(uuid,bigint[],boolean)','lwb_unload_batches(date,date)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

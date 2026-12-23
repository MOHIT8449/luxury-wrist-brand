-- LUXURY WRIST BRAND ERP — GATE PASS: PURCHASE VEHICLE REGISTER, PALLETS PER VEHICLE, DAILY MANPOWER (Mohit, 23 Dec 2026)
--
-- Mohit: in the morning the Gate Pass holder says how many purchase vehicles come today (e.g. 7), more can be added later.
-- Vehicles the Sales Head entered (purchase bills) count by themselves; for the others the holder enters invoice no.,
-- vehicle no., driver name and mobile, and the work stays open until every vehicle has all four. Pallets and sheets are
-- counted for each vehicle. Vehicles, drivers and labour of the day are written once a day.
--   lwb_gate_reg(range)       TODAY / YDAY / WEEK: vehicles with details and counts, expected number, manpower
--   lwb_gate_reg_save(p)      kind EXPECT {n} / VEHICLE {vehicle_no, invoice_no, driver_name, driver_mobile, id?} /
--                             PALLET {vehicle_no, pallets, sheets} / MAN {vehicles, drivers, labour}. Today only.
-- Holder and Admin write; Sales Head can also set the number and add vehicles. The purchase bill itself, stock, ledger and
-- the Sheet & Pallet ledger are not changed: this is the count at the gate.
-- Needs lwb_gate_pass_setup.sql, lwb_purchase_register_setup.sql (lwb_inv_key). Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_gate_day_plan (
  day        date PRIMARY KEY,
  expected   integer CHECK (expected BETWEEN 0 AND 100),
  vehicles   integer CHECK (vehicles BETWEEN 0 AND 200),
  drivers    integer CHECK (drivers BETWEEN 0 AND 200),
  labour     integer CHECK (labour BETWEEN 0 AND 500),
  updated_by uuid NOT NULL,
  updated_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.lwb_gate_purchase_vehicles (
  id            bigserial PRIMARY KEY,
  day           date NOT NULL,
  vehicle_no    text NOT NULL CHECK (vehicle_no ~ '^[A-Z0-9]{4,12}$'),
  invoice_no    text CHECK (length(invoice_no) <= 60),
  driver_name   text CHECK (length(driver_name) <= 80),
  driver_mobile text CHECK (driver_mobile ~ '^[6-9][0-9]{9}$'),
  pallets       integer CHECK (pallets BETWEEN 0 AND 200),
  sheets        integer CHECK (sheets BETWEEN 0 AND 5000),
  by_user       uuid NOT NULL,
  by_name       text,
  at            timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz,
  UNIQUE (day, vehicle_no)
);
ALTER TABLE public.lwb_gate_day_plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_gate_purchase_vehicles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gate_day_plan, public.lwb_gate_purchase_vehicles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_gate_purchase_vehicles_id_seq FROM PUBLIC, anon, authenticated;

-- One row per vehicle and day: purchase bills of the Sales Head + entries of the gate.
CREATE OR REPLACE FUNCTION public.lwb_gate_reg_rows(p_from date, p_to date)
RETURNS TABLE (day date, vehicle_no text, invoice_no text, driver_name text, driver_mobile text, pallets integer, sheets integer, gate_id bigint, bills integer, by_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH v AS (SELECT * FROM public.lwb_gate_purchase_vehicles x WHERE x.day BETWEEN p_from AND p_to),
  g AS (
    SELECT i.received_date AS day, i.id, btrim(i.invoice_no) AS inv, nullif(btrim(i.driver_name), '') AS dn, nullif(right(regexp_replace(coalesce(i.driver_mobile, ''), '\D', '', 'g'), 10), '') AS dm,
      -- a bill without a vehicle no. goes to the gate entry with the same invoice no.
      coalesce(nullif(upper(regexp_replace(coalesce(i.vehicle_no, ''), '[^A-Za-z0-9]', '', 'g')), ''),
        (SELECT v.vehicle_no FROM v WHERE v.day = i.received_date AND public.lwb_inv_key(v.invoice_no) = public.lwb_inv_key(i.invoice_no) LIMIT 1), '') AS veh
    FROM public.lwb_goods_inward i WHERE i.received_date BETWEEN p_from AND p_to AND coalesce(i.invoice_no, '') NOT LIKE '~%'
  ), gg AS (
    SELECT g.day, g.veh, string_agg(DISTINCT nullif(g.inv, ''), ', ') AS inv, max(g.dn) AS dn, max(g.dm) FILTER (WHERE g.dm ~ '^[6-9][0-9]{9}$') AS dm, count(*)::int AS n
    FROM g GROUP BY g.day, g.veh, CASE WHEN g.veh = '' THEN g.id END
  )
  SELECT coalesce(gg.day, v.day), coalesce(gg.veh, v.vehicle_no), coalesce(gg.inv, v.invoice_no), coalesce(v.driver_name, gg.dn), coalesce(v.driver_mobile, gg.dm),
         v.pallets, v.sheets, v.id, coalesce(gg.n, 0), v.by_name
  FROM gg FULL JOIN v ON v.day = gg.day AND v.vehicle_no = gg.veh
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_reg(p_range text DEFAULT 'TODAY')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_gate_role(auth.uid()); v_day date := public.lwb_gate_today(); v_r text := upper(btrim(coalesce(p_range, 'TODAY'))); v_from date; v_to date; h boolean := public.lwb_gate_is_holder(auth.uid());
BEGIN
  IF NOT (h OR coalesce(v_role, '') IN ('admin', 'manager')) THEN RAISE EXCEPTION 'Only today''s gate duty holder, Sales Head or Admin.'; END IF;
  IF v_r NOT IN ('TODAY', 'YDAY', 'WEEK') THEN RAISE EXCEPTION 'Pick Today, Yesterday or Last 7 days.'; END IF;
  v_from := CASE v_r WHEN 'TODAY' THEN v_day WHEN 'YDAY' THEN v_day - 1 ELSE v_day - 6 END;
  v_to := CASE v_r WHEN 'YDAY' THEN v_day - 1 ELSE v_day END;
  RETURN jsonb_build_object('can_count', h OR v_role = 'admin',
    'vehicles', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', r.day, 'veh', r.vehicle_no, 'inv', r.invoice_no, 'driver', r.driver_name, 'mobile', r.driver_mobile,
        'p', r.pallets, 's', r.sheets, 'id', r.gate_id, 'head', r.bills > 0, 'by', r.by_name,
        'full', r.vehicle_no <> '' AND r.invoice_no IS NOT NULL AND r.driver_name IS NOT NULL AND r.driver_mobile IS NOT NULL) ORDER BY r.day DESC, r.vehicle_no), '[]')
      FROM public.lwb_gate_reg_rows(v_from, v_to) r),
    'plan', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'expected', d.expected, 'vehicles', d.vehicles, 'drivers', d.drivers, 'labour', d.labour,
        'by', d.updated_by_name, 'at', d.updated_at) ORDER BY d.day DESC), '[]') FROM public.lwb_gate_day_plan d WHERE d.day BETWEEN v_from AND v_to));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_reg_save(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_gate_role(auth.uid()); v_day date := public.lwb_gate_today(); v_kind text := upper(btrim(coalesce(p->>'kind', '')));
  v_veh text := upper(regexp_replace(coalesce(p->>'vehicle_no', ''), '[^A-Za-z0-9]', '', 'g')); v_inv text := nullif(btrim(p->>'invoice_no'), '');
  v_drv text := upper(regexp_replace(btrim(coalesce(p->>'driver_name', '')), '\s+', ' ', 'g')); v_mob text := right(regexp_replace(coalesce(p->>'driver_mobile', ''), '\D', '', 'g'), 10);
  v_id bigint; v_name text := public.lwb_gate_name(auth.uid()); v_other text; k text;
BEGIN
  IF NOT (public.lwb_gate_is_holder(auth.uid()) OR coalesce(v_role, '') = 'admin' OR (v_role = 'manager' AND v_kind IN ('EXPECT', 'VEHICLE'))) THEN
    RAISE EXCEPTION 'Only today''s gate duty holder (or Admin) can enter this.';
  END IF;
  FOREACH k IN ARRAY ARRAY['n', 'pallets', 'sheets', 'vehicles', 'drivers', 'labour'] LOOP
    IF p ? k AND coalesce(p->>k, '') !~ '^[0-9]{1,4}$' THEN RAISE EXCEPTION 'Enter a whole number for %.', CASE k WHEN 'n' THEN 'vehicles' ELSE k END; END IF;
  END LOOP;
  IF v_kind = 'EXPECT' THEN
    IF NOT p ? 'n' OR (p->>'n')::int > 100 THEN RAISE EXCEPTION 'Enter how many purchase vehicles come today (up to 100).'; END IF;
    INSERT INTO public.lwb_gate_day_plan AS d (day, expected, updated_by, updated_by_name) VALUES (v_day, (p->>'n')::int, auth.uid(), v_name)
    ON CONFLICT (day) DO UPDATE SET expected = excluded.expected, updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name, updated_at = now();
  ELSIF v_kind = 'MAN' THEN
    IF NOT (p ? 'vehicles' AND p ? 'drivers' AND p ? 'labour') THEN RAISE EXCEPTION 'Enter vehicles, drivers and labour.'; END IF;
    IF (p->>'vehicles')::int > 200 OR (p->>'drivers')::int > 200 OR (p->>'labour')::int > 500 THEN RAISE EXCEPTION 'The number is too big. Check it.'; END IF;
    INSERT INTO public.lwb_gate_day_plan AS d (day, vehicles, drivers, labour, updated_by, updated_by_name)
    VALUES (v_day, (p->>'vehicles')::int, (p->>'drivers')::int, (p->>'labour')::int, auth.uid(), v_name)
    ON CONFLICT (day) DO UPDATE SET vehicles = excluded.vehicles, drivers = excluded.drivers, labour = excluded.labour,
      updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name, updated_at = now();
  ELSIF v_kind = 'VEHICLE' THEN
    IF v_veh !~ '^[A-Z0-9]{4,12}$' THEN RAISE EXCEPTION 'Enter the vehicle number, e.g. GJ06AB1234.'; END IF;
    IF v_inv IS NULL OR length(v_inv) > 60 THEN RAISE EXCEPTION 'Enter the invoice number.'; END IF;
    IF length(v_drv) < 2 OR length(v_drv) > 80 THEN RAISE EXCEPTION 'Enter the driver name.'; END IF;
    IF v_mob !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Enter the 10 digit mobile number of the driver.'; END IF;
    v_id := nullif(p->>'id', '')::bigint;
    IF v_id IS NULL AND EXISTS (SELECT 1 FROM public.lwb_gate_reg_rows(v_day, v_day) r WHERE r.vehicle_no = v_veh
         AND r.driver_name IS NOT NULL AND r.driver_mobile IS NOT NULL AND r.invoice_no IS NOT NULL) THEN
      RAISE EXCEPTION 'Vehicle % is already entered today.', v_veh;
    END IF;
    SELECT x.vehicle_no INTO v_other FROM public.lwb_gate_purchase_vehicles x
    WHERE x.day = v_day AND x.vehicle_no <> v_veh AND x.id IS DISTINCT FROM v_id AND public.lwb_inv_key(x.invoice_no) = public.lwb_inv_key(v_inv) LIMIT 1;
    IF v_other IS NOT NULL THEN RAISE EXCEPTION 'Invoice % is already entered with vehicle %.', v_inv, v_other; END IF;
    IF v_id IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM public.lwb_gate_purchase_vehicles x WHERE x.day = v_day AND x.vehicle_no = v_veh AND x.id <> v_id) THEN RAISE EXCEPTION 'Vehicle % is already entered today.', v_veh; END IF;
      UPDATE public.lwb_gate_purchase_vehicles SET vehicle_no = v_veh, invoice_no = v_inv, driver_name = v_drv, driver_mobile = v_mob, updated_at = now()
      WHERE id = v_id AND day = v_day;
      IF NOT FOUND THEN RAISE EXCEPTION 'Only today''s vehicles can be changed.'; END IF;
    ELSE
      INSERT INTO public.lwb_gate_purchase_vehicles AS x (day, vehicle_no, invoice_no, driver_name, driver_mobile, by_user, by_name)
      VALUES (v_day, v_veh, v_inv, v_drv, v_mob, auth.uid(), v_name)
      ON CONFLICT (day, vehicle_no) DO UPDATE SET invoice_no = excluded.invoice_no, driver_name = excluded.driver_name, driver_mobile = excluded.driver_mobile, updated_at = now();
    END IF;
  ELSIF v_kind = 'PALLET' THEN
    IF NOT (p ? 'pallets' AND p ? 'sheets') OR (p->>'pallets')::int > 200 OR (p->>'sheets')::int > 5000 THEN RAISE EXCEPTION 'Enter pallets and sheets (0 if none).'; END IF;
    IF v_veh = '' OR NOT EXISTS (SELECT 1 FROM public.lwb_gate_reg_rows(v_day, v_day) r WHERE r.vehicle_no = v_veh) THEN RAISE EXCEPTION 'Enter the vehicle first.'; END IF;
    INSERT INTO public.lwb_gate_purchase_vehicles AS x (day, vehicle_no, pallets, sheets, by_user, by_name)
    VALUES (v_day, v_veh, (p->>'pallets')::int, (p->>'sheets')::int, auth.uid(), v_name)
    ON CONFLICT (day, vehicle_no) DO UPDATE SET pallets = excluded.pallets, sheets = excluded.sheets, updated_at = now();
  ELSE
    RAISE EXCEPTION 'Unknown entry.';
  END IF;
  RETURN public.lwb_gate_reg('TODAY');
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_gate_reg_rows(date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_gate_reg(text), public.lwb_gate_reg_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_reg(text), public.lwb_gate_reg_save(jsonb) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- LUXURY WRIST BRAND ERP — DRIVER ENTERS GOODS RETURNED BY THE PARTY (23 Dec 2026, Mohit, voice; OPTIONAL for now)
--
--   * The driver may write what a party gave back (expiry, damage, gasless, leakage / breakage, good) on a PO he delivered today.
--     It is saved as a return without a bill (lwb_gate_returns) with status DRIVER: nothing goes into stock and no money changes.
--   * The Godown Manager counts it when the vehicle is back (same "Add return" form, filled with the driver's figures) and it goes
--     on as before: WAITING -> Sales Head / salesman verifies -> stock.
--   * Driver wrote nothing: the Godown Manager adds the return himself, as today, and may link it to the driver's PO.
--   * One entry per party: with an open driver entry the godown cannot add a second one, and the driver cannot add after the godown did.
--   * The driver's "Today total return" box shows these returns too (once per PO, never together with the office credit note of it).
--
--   lwb_driver_return_form(order)              SKU list + the driver's own open entry. Driver of this PO only.
--   lwb_driver_return_save(order, lines, note) lines = [{sku_name, kind: EXPIRY|DAMAGE|GASLESS|LEAKAGE|GOOD, cs, pcs}]; no lines = take back.
--   lwb_gate_return_driver(party)              the PO of this party a driver has out / delivered today, for the godown's form.
-- New empty columns and functions; no row is changed by running this file. Needs lwb_return_no_bill_setup.sql, lwb_return_expiry_setup.sql,
-- lwb_driver_stage_view_setup.sql. Safe to run again.

BEGIN;

ALTER TABLE public.lwb_gate_returns ADD COLUMN IF NOT EXISTS order_id uuid, ADD COLUMN IF NOT EXISTS driver_by uuid, ADD COLUMN IF NOT EXISTS driver_lines jsonb;
ALTER TABLE public.lwb_gate_returns DROP CONSTRAINT IF EXISTS lwb_gate_returns_status_check;
ALTER TABLE public.lwb_gate_returns ADD CONSTRAINT lwb_gate_returns_status_check CHECK (status IN ('DRIVER', 'WAITING', 'SENT_BACK', 'VERIFIED', 'CANCELLED'));
CREATE UNIQUE INDEX IF NOT EXISTS lwb_gate_returns_driver_open ON public.lwb_gate_returns (order_id) WHERE status = 'DRIVER';
CREATE INDEX IF NOT EXISTS lwb_gate_returns_order ON public.lwb_gate_returns (order_id) WHERE order_id IS NOT NULL;

-- May this driver write a return on this PO now? His PO, gone out, and not delivered before today.
CREATE OR REPLACE FUNCTION public.lwb_driver_return_ok(p_order uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles p JOIN public.dispatch_assignments a ON a.order_id = p_order
    JOIN public.orders o ON o.id = a.order_id
    WHERE p.id = auth.uid() AND p.active = true AND lower(btrim(p.role)) = 'driver'
      AND public.lwb_driver_phone_matches(p.mobile, a.driver_mobile) AND lower(btrim(coalesce(o.status::text, ''))) IN ('loaded', 'invoiced'))
  AND NOT EXISTS (SELECT 1 FROM public.lwb_dtrip_held(auth.uid()) h WHERE h.order_id = p_order)
  AND (EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = p_order
               AND (d.reported_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date)
       OR EXISTS (SELECT 1 FROM public.lwb_dtrip t WHERE t.driver_id = auth.uid() AND t.status IN ('STARTED', 'RETURNING') AND p_order = ANY (t.stops)))
$fn$;
REVOKE ALL ON FUNCTION public.lwb_driver_return_ok(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_driver_return_form(p_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_driver_return_ok(p_order) THEN RAISE EXCEPTION 'A return can be added only on your delivery of today'; END IF;
  RETURN jsonb_build_object(
    'skus', (SELECT coalesce(jsonb_agg(jsonb_build_object('sku', s.sku, 'per', s.per) ORDER BY s.sku), '[]'::jsonb)
             FROM (SELECT DISTINCT ON (upper(btrim(m.sku_name::text))) btrim(m.sku_name::text) AS sku, greatest(coalesce(m.pcs_per_case, 1), 1) AS per
                   FROM public.sku_master m WHERE m.is_active IS TRUE AND btrim(coalesce(m.sku_name::text, '')) <> '' ORDER BY upper(btrim(m.sku_name::text))) s),
    'mine', (SELECT jsonb_build_object('return_no', r.return_no, 'lines', r.driver_lines, 'note', r.count_note)
             FROM public.lwb_gate_returns r WHERE r.order_id = p_order AND r.status = 'DRIVER'),
    'counted', (SELECT r.return_no FROM public.lwb_gate_returns r WHERE r.order_id = p_order AND r.status IN ('WAITING', 'SENT_BACK', 'VERIFIED') ORDER BY r.created_at DESC LIMIT 1));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_driver_return_form(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_driver_return_form(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_driver_return_save(p_order uuid, p_lines jsonb, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_party text; v_order_no text; v_cust uuid; v_sales uuid; v_gm uuid; v_by text;
  v_old public.lwb_gate_returns%ROWTYPE; v_id uuid; v_no text;
  e jsonb; s record; v_kind text; v_key text; v_pcs bigint; v_lines jsonb := '[]'::jsonb; v_out jsonb; v_txt text[] := '{}'; v_seen text[] := '{}';
BEGIN
  IF NOT public.lwb_driver_return_ok(p_order) THEN RAISE EXCEPTION 'A return can be added only on your delivery of today'; END IF;
  IF length(coalesce(v_note, '')) > 300 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) > 60 THEN RAISE EXCEPTION 'Check the items'; END IF;
  -- One save at a time per PO (driver and godown together).
  SELECT upper(btrim(o.customer_name::text)), o.order_no::text INTO v_party, v_order_no FROM public.orders o WHERE o.id = p_order FOR UPDATE;
  SELECT r.return_no INTO v_no FROM public.lwb_gate_returns r WHERE r.order_id = p_order AND r.status IN ('WAITING', 'SENT_BACK', 'VERIFIED') LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION 'The godown has already counted this return (%)', v_no; END IF;
  SELECT * INTO v_old FROM public.lwb_gate_returns r WHERE r.order_id = p_order AND r.status = 'DRIVER' FOR UPDATE;

  FOR e IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_kind := upper(btrim(coalesce(e->>'kind', '')));
    v_key := CASE v_kind WHEN 'EXPIRY' THEN 'expiry' WHEN 'DAMAGE' THEN 'damage' WHEN 'GASLESS' THEN 'gasless' WHEN 'LEAKAGE' THEN 'leak' WHEN 'GOOD' THEN 'good' END;
    IF v_key IS NULL THEN RAISE EXCEPTION 'Choose why the goods came back'; END IF;
    SELECT x.id, btrim(x.sku_name::text) AS sku_name, greatest(coalesce(x.pcs_per_case, 1), 1)::integer AS per INTO s
    FROM public.sku_master x WHERE upper(btrim(x.sku_name)) = upper(btrim(coalesce(e->>'sku_name', ''))) ORDER BY coalesce(x.is_active, true) DESC LIMIT 1;
    IF s.id IS NULL THEN RAISE EXCEPTION 'Choose the item from the list'; END IF;
    IF s.sku_name || v_key = ANY (v_seen) THEN RAISE EXCEPTION '% is added twice', s.sku_name; END IF;
    v_seen := v_seen || (s.sku_name || v_key);
    IF coalesce(nullif(btrim(e->>'cs'), ''), '0') !~ '^[0-9]{1,5}$' OR coalesce(nullif(btrim(e->>'pcs'), ''), '0') !~ '^[0-9]{1,5}$' THEN
      RAISE EXCEPTION 'Enter whole cases and pcs for %', s.sku_name;
    END IF;
    v_pcs := coalesce(nullif(btrim(e->>'cs'), ''), '0')::bigint * s.per + coalesce(nullif(btrim(e->>'pcs'), ''), '0')::bigint;
    IF v_pcs = 0 THEN RAISE EXCEPTION 'Enter the quantity of %', s.sku_name; END IF;
    v_lines := v_lines || jsonb_build_object('sku_id', s.id, 'sku_name', s.sku_name, 'per', s.per, 'kind', v_kind, 'key', v_key, 'pcs', v_pcs);
    v_txt := v_txt || (s.sku_name || ': ' || lower(v_kind) || ' ' || public.lwb_rc_qty(v_pcs, s.per));
  END LOOP;

  IF jsonb_array_length(v_lines) = 0 THEN   -- taken back by the driver
    IF v_old.id IS NULL THEN RAISE EXCEPTION 'Add at least one item'; END IF;
    UPDATE public.lwb_gate_returns SET status = 'CANCELLED', verify_by = auth.uid(), verify_at = now(), verify_note = 'Taken back by the driver' WHERE id = v_old.id;
    UPDATE public.erp_notifications SET is_read = true WHERE ref_type = 'GATE_RETURN_NB' AND ref_id = v_old.id::text AND is_read = false;
    RETURN jsonb_build_object('return_no', v_old.return_no, 'status', 'CANCELLED');
  END IF;

  -- One line per SKU, as the godown's count form keeps it.
  SELECT jsonb_agg(jsonb_build_object('sku_id', g.sku_id, 'sku_name', g.sku_name, 'per', g.per, 'driver', g.tot, 'good', g.good, 'damage', g.damage,
           'gasless', g.gasless, 'leak', g.leak, 'expiry', g.expiry, 'short', 0, 'in_master', true) ORDER BY g.sku_name) INTO v_out
  FROM (SELECT l->>'sku_id' AS sku_id, l->>'sku_name' AS sku_name, (l->>'per')::integer AS per, sum((l->>'pcs')::bigint)::bigint AS tot,
          coalesce(sum((l->>'pcs')::bigint) FILTER (WHERE l->>'key' = 'good'), 0)::bigint AS good, coalesce(sum((l->>'pcs')::bigint) FILTER (WHERE l->>'key' = 'damage'), 0)::bigint AS damage,
          coalesce(sum((l->>'pcs')::bigint) FILTER (WHERE l->>'key' = 'gasless'), 0)::bigint AS gasless, coalesce(sum((l->>'pcs')::bigint) FILTER (WHERE l->>'key' = 'leak'), 0)::bigint AS leak,
          coalesce(sum((l->>'pcs')::bigint) FILTER (WHERE l->>'key' = 'expiry'), 0)::bigint AS expiry
        FROM jsonb_array_elements(v_lines) l GROUP BY 1, 2, 3) g;

  SELECT c.id INTO v_cust FROM public.lwb_customer_master c WHERE upper(btrim(c.customer_name)) = v_party ORDER BY coalesce(c.is_active, true) DESC LIMIT 1;
  SELECT ps.salesman_id INTO v_sales FROM public.lwb_party_salesman ps WHERE ps.customer_id = v_cust;
  IF v_old.id IS NULL THEN
    v_no := 'GR-' || lpad(nextval('public.lwb_gate_return_no_seq')::text, 4, '0');
    INSERT INTO public.lwb_gate_returns(return_no, party, customer_id, salesman, lines, status, count_note, count_by, order_id, driver_by, driver_lines)
    VALUES (v_no, v_party, v_cust, v_sales, v_out, 'DRIVER', v_note, auth.uid(), p_order, auth.uid(), v_lines) RETURNING id INTO v_id;
  ELSE
    v_id := v_old.id; v_no := v_old.return_no;
    UPDATE public.lwb_gate_returns SET lines = v_out, driver_lines = v_lines, driver_by = auth.uid(), count_by = auth.uid(), count_note = v_note, count_at = now() WHERE id = v_id;
    UPDATE public.erp_notifications SET is_read = true WHERE ref_type = 'GATE_RETURN_NB' AND ref_id = v_id::text AND notification_type = 'DRIVER_RETURN_ENTRY' AND is_read = false;
  END IF;

  -- Bell: the Godown Manager who loaded this vehicle, or all when nobody was given.
  v_gm := public.lwb_return_gm(p_order);
  SELECT nullif(btrim(u.full_name), '') INTO v_by FROM public.user_profiles u WHERE u.id = auth.uid();
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, ref_type, ref_id)
  SELECT u.id, left('Return coming: ' || v_party, 150),
         left(array_to_string(v_txt, ' · ') || '. Entered by driver ' || coalesce(v_by, '') || ' (' || v_no || ').' || coalesce(' Note: ' || v_note, '') || ' Count it when the vehicle is back.', 600),
         'DRIVER_RETURN_ENTRY', 'GATE_RETURN_NB', v_id::text
  FROM public.user_profiles u WHERE u.active = true AND lower(btrim(u.role)) = 'warehouse' AND (v_gm IS NULL OR u.id = v_gm);
  RETURN jsonb_build_object('return_no', v_no, 'status', 'DRIVER');
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_driver_return_save(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_driver_return_save(uuid, jsonb, text) TO authenticated;

-- For the godown's form: the PO of this party that a driver has out or delivered today, and the driver's open entry.
CREATE OR REPLACE FUNCTION public.lwb_gate_return_driver(p_party text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v jsonb;
BEGIN
  IF coalesce(public.lwb_gr_role(), '') NOT IN ('warehouse', 'manager', 'admin') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', x.id, 'order_no', x.order_no, 'driver', x.driver_name, 'vehicle_no', x.vehicle_no,
           'entry', (SELECT r.return_no FROM public.lwb_gate_returns r WHERE r.order_id = x.id AND r.status = 'DRIVER'))), '[]'::jsonb) INTO v
  FROM (SELECT DISTINCT ON (o.id) o.id, o.order_no, a.driver_name, a.vehicle_no
        FROM public.orders o JOIN public.dispatch_assignments a ON a.order_id = o.id
        WHERE upper(btrim(o.customer_name::text)) = upper(btrim(coalesce(p_party, ''))) AND lower(btrim(coalesce(o.status::text, ''))) IN ('loaded', 'invoiced')
          AND (EXISTS (SELECT 1 FROM public.lwb_delivery_reports d WHERE d.order_id = o.id
                       AND (d.reported_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date)
               OR EXISTS (SELECT 1 FROM public.lwb_dtrip t WHERE t.status IN ('STARTED', 'RETURNING') AND o.id = ANY (t.stops)))
        ORDER BY o.id, a.created_at DESC NULLS LAST) x;
  RETURN v;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_return_driver(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_return_driver(text) TO authenticated;

-- Checks for a new godown entry: the PO is of this party, and no open entry of a driver for the party (count that one instead).
CREATE OR REPLACE FUNCTION public.lwb_gate_return_link(p_order text, p_party text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id uuid := nullif(p_order, '')::uuid; v_no text;
BEGIN
  IF v_id IS NOT NULL THEN
    PERFORM 1 FROM public.orders o WHERE o.id = v_id AND upper(btrim(o.customer_name::text)) = p_party FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'This PO is not of %', p_party; END IF;
  END IF;
  SELECT r.return_no INTO v_no FROM public.lwb_gate_returns r WHERE r.status = 'DRIVER' AND r.party = p_party LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION 'The driver has already entered a return of this party (%). Open it in the list and press Count.', v_no; END IF;
  RETURN v_id;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_return_link(text, text) FROM PUBLIC, anon, authenticated;

-- The live functions are changed in place; a line that is not found stops the file, so nothing is half changed.
DO $do$
DECLARE d text; r text[]; f text; reps text[][];
BEGIN
  FOREACH f IN ARRAY ARRAY['public.lwb_gate_return_add(jsonb)', 'public.lwb_gate_return_cancel(uuid,text)', 'public.lwb_dtrip_today()'] LOOP
    d := pg_get_functiondef(f::regprocedure);
    IF position('DRIVER_RETURN_ENTRY' IN d) > 0 OR position('''DRIVER''' IN d) > 0 OR position('lwb_gate_returns g' IN d) > 0 THEN CONTINUE; END IF;
    reps := CASE f
      WHEN 'public.lwb_gate_return_add(jsonb)' THEN ARRAY[
        [$s$v_old.status <> 'SENT_BACK'$s$, $s$v_old.status NOT IN ('SENT_BACK', 'DRIVER')$s$],
        [$s$notification_type = 'GATE_RETURN_BACK'$s$, $s$notification_type IN ('GATE_RETURN_BACK', 'DRIVER_RETURN_ENTRY')$s$],
        ['salesman, lines, count_note, count_by)', 'salesman, lines, count_note, count_by, order_id)'],
        ['v_sales, v_out, v_note, auth.uid())', $s$v_sales, v_out, v_note, auth.uid(), public.lwb_gate_return_link(p->>'order_id', v_party))$s$]]
      WHEN 'public.lwb_gate_return_cancel(uuid,text)' THEN ARRAY[
        ['v_r.count_by = auth.uid())', $s$v_r.count_by = auth.uid() OR (v_role = 'warehouse' AND v_r.status = 'DRIVER'))$s$],
        [$s$NOT IN ('WAITING','SENT_BACK')$s$, $s$NOT IN ('WAITING','SENT_BACK','DRIVER')$s$]]
      ELSE ARRAY[
        ['WHERE p.return_date = v_day AND p.cancelled_at IS NULL
    UNION ALL', $s$WHERE p.return_date = v_day AND p.cancelled_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.lwb_gate_returns g WHERE g.order_id = p.order_id AND g.status <> 'CANCELLED')
    UNION ALL
    -- written by the driver, or counted by the godown for his PO
    SELECT g.order_id, m.customer_name, g.created_at,
      (SELECT jsonb_agg(jsonb_build_object('sku', l->>'sku_name', 'cases', (l->>k.k)::bigint / greatest((l->>'per')::int, 1), 'pcs', (l->>k.k)::bigint % greatest((l->>'per')::int, 1), 'reason', k.t)
                ORDER BY l->>'sku_name', k.t)
       FROM jsonb_array_elements(g.lines) l CROSS JOIN (VALUES ('good', 'Good'), ('damage', 'Damage'), ('gasless', 'Gasless'), ('leak', 'Leakage'), ('expiry', 'Expiry')) k(k, t)
       WHERE coalesce((l->>k.k)::bigint, 0) > 0)
    FROM public.lwb_gate_returns g JOIN mine m ON m.id = g.order_id
    WHERE g.status <> 'CANCELLED' AND (g.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_day
    UNION ALL$s$],
        ['AND p.return_date = v_day AND p.cancelled_at IS NULL))', $s$AND p.return_date = v_day AND p.cancelled_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM public.lwb_gate_returns g WHERE g.order_id = d.order_id AND g.status <> 'CANCELLED'))$s$],
        [$s$'items', coalesce(r.items, '[]'::jsonb),$s$, $s$'items', coalesce(r.items, '[]'::jsonb), 'mine', EXISTS (SELECT 1 FROM public.lwb_gate_returns g WHERE g.order_id = r.order_id AND g.status = 'DRIVER'),$s$]]
      END;
    FOREACH r SLICE 1 IN ARRAY reps LOOP
      IF position(r[1] IN d) = 0 THEN RAISE EXCEPTION '%: line not found: %', f, r[1]; END IF;
      d := replace(d, r[1], r[2]);
    END LOOP;
    EXECUTE d;
  END LOOP;
END $do$;

CREATE OR REPLACE FUNCTION public.lwb_gate_return_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_gr_role(); v jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','sales','warehouse','accounts') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'kind', 'NB', 'return_no', r.return_no, 'party', r.party, 'bill_ref', r.bill_ref,
      'salesman', (SELECT nullif(btrim(u.full_name),'') FROM public.user_profiles u WHERE u.id = r.salesman),
      'status', r.status, 'lines', r.lines, 'driver_lines', r.driver_lines,
      'po_no', (SELECT o.order_no::text FROM public.orders o WHERE o.id = r.order_id),
      'driver', (SELECT nullif(btrim(u.full_name),'') FROM public.user_profiles u WHERE u.id = r.driver_by),
      'count_by', (SELECT nullif(btrim(u.full_name),'') FROM public.user_profiles u WHERE u.id = r.count_by), 'count_at', r.count_at, 'count_note', r.count_note,
      'verify_by', (SELECT nullif(btrim(u.full_name),'') FROM public.user_profiles u WHERE u.id = r.verify_by), 'verify_at', r.verify_at, 'verify_note', r.verify_note,
      'mine', r.count_by = auth.uid(),
      'can_verify', r.status = 'WAITING' AND (v_role IN ('admin','manager') OR r.salesman = auth.uid()),
      'can_count', r.status IN ('SENT_BACK','DRIVER') AND v_role IN ('admin','manager','warehouse'),
      'can_cancel', (r.status IN ('WAITING','SENT_BACK','DRIVER') AND (v_role IN ('admin','manager') OR r.count_by = auth.uid())) OR (r.status = 'DRIVER' AND v_role = 'warehouse'))
    ORDER BY CASE r.status WHEN 'DRIVER' THEN 1 WHEN 'WAITING' THEN 2 WHEN 'SENT_BACK' THEN 3 ELSE 4 END, r.count_at DESC), '[]'::jsonb)
  INTO v FROM public.lwb_gate_returns r
  WHERE (r.status IN ('DRIVER','WAITING','SENT_BACK') OR (r.status = 'VERIFIED' AND r.verify_at >= now() - interval '7 days'))
    AND (v_role <> 'sales' OR r.salesman = auth.uid());
  RETURN v;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_return_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_return_list() TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- LUXURY WRIST BRAND ERP — MARKET RETURN: GODOWN COUNTS AT THE GATE, SALES VERIFIES, THEN STOCK (Mohit, 9 Dec 2026)
--
-- Mohit: when the vehicle comes back with a market return, the Godown Manager (gate pass) counts each SKU as
-- Good / Damage / Gasless / Leakage-Breakage. The return stays "waiting" until the Sales Head or the salesman of
-- the PO verifies it; only then the goods go into stock. Leakage / Breakage goes to its own stock place (LEAKAGE).
--
--   lwb_driver_delivery_returns.count_*   the count of the godown + its status:
--        count_status  NULL (not counted) / WAITING (sent for verify) / SENT_BACK (count again) / VERIFIED (in stock)
--        count_lines   [{item_id, sku_name, per, driver, good, damage, gasless, leak, short}] all in pcs
--   lwb_return_count(return, lines, note)   Godown (own vehicle / gate holder / nobody given), Sales Head, Admin.
--        lines = [{item_id, good_cs, good_pcs, dmg_cs, dmg_pcs, gas_cs, gas_pcs, leak_cs, leak_pcs}]
--        good + damage + gasless + leak <= driver qty, the rest is Short. Stock is NOT changed.
--        Bell RETURN_VERIFY to the salesman of the PO, Sales Heads and Admin.
--   lwb_return_verify(return, ok, note)     Sales Head, Admin or the salesman of the PO.
--        ok = true : stock moves (Good -> SALEABLE, Damage -> DAMAGE, Gasless -> GASLESS, Leak/Break -> LEAKAGE),
--                    goods received, bell RETURN_CHECKED.
--        ok = false: note needed, SENT_BACK, bell GATE_RETURN_BACK to the Godown Manager who counted.
--   lwb_return_verify_list()                 counts to verify / sent back / verified (last 7 days) for this login.
-- Patched in place (text replace, safe to run again):
--   lwb_receive_return_goods3 / 2            a Godown login can no longer put return goods into stock directly,
--                                            and nobody can while a count is waiting / sent back.
--   lwb_my_verify_queue                      "Receive return goods" leaves out counts waiting for verify;
--                                            new item RETURN_VERIFY for Sales Head / Admin / salesman.
--   lwb_gate_board                           each return carries count_status / count_by / count_at / verify_note.
-- Needs: lwb_gm_return_check_setup.sql, lwb_gate_pass_setup.sql. Nothing is dropped or deleted. Safe to run again.

BEGIN;

ALTER TABLE public.lwb_driver_delivery_returns
  ADD COLUMN IF NOT EXISTS count_status text,
  ADD COLUMN IF NOT EXISTS count_lines  jsonb,
  ADD COLUMN IF NOT EXISTS count_by     uuid,
  ADD COLUMN IF NOT EXISTS count_at     timestamptz,
  ADD COLUMN IF NOT EXISTS count_note   text,
  ADD COLUMN IF NOT EXISTS verify_by    uuid,
  ADD COLUMN IF NOT EXISTS verify_at    timestamptz,
  ADD COLUMN IF NOT EXISTS verify_note  text;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lwb_ddr_count_status_chk') THEN
    ALTER TABLE public.lwb_driver_delivery_returns ADD CONSTRAINT lwb_ddr_count_status_chk
      CHECK (count_status IS NULL OR count_status IN ('WAITING','SENT_BACK','VERIFIED'));
  END IF;
END $do$;
CREATE INDEX IF NOT EXISTS lwb_ddr_count_open ON public.lwb_driver_delivery_returns (count_status)
  WHERE count_status IN ('WAITING','SENT_BACK');

-- Lines of a return with SKU + pcs (no role check; only called by the functions below).
CREATE OR REPLACE FUNCTION public.lwb_rv_lines(p_return_id uuid)
RETURNS TABLE(item_id uuid, sku_name text, pcs_per_case integer, qty_pcs integer, sku_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT li.id, li.sku_name::text,
    greatest(coalesce(li.pcs_per_case, s.pcs_per_case, 1), 1)::integer,
    greatest(round(li.qty_cases * greatest(coalesce(li.pcs_per_case, s.pcs_per_case, 1), 1)), 1)::integer,
    s.id
  FROM public.lwb_driver_delivery_return_items li
  LEFT JOIN LATERAL (
    SELECT x.id, x.pcs_per_case FROM public.sku_master x
    WHERE upper(btrim(x.sku_name)) = upper(btrim(li.sku_name))
    ORDER BY coalesce(x.is_active, true) DESC LIMIT 1
  ) s ON true
  WHERE li.return_id = p_return_id
  ORDER BY li.sku_name;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rv_lines(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_rv_name(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT nullif(btrim(p.full_name),'') FROM public.user_profiles p WHERE p.id = p_user $fn$;
REVOKE ALL ON FUNCTION public.lwb_rv_name(uuid) FROM PUBLIC, anon, authenticated;

-- ---------- 1. Godown counts ----------
CREATE OR REPLACE FUNCTION public.lwb_return_count(p_return_id uuid, p_lines jsonb, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_r public.lwb_driver_delivery_returns%ROWTYPE;
  v_role text; v_gm uuid; v_holder boolean := false;
  v_note text := nullif(btrim(coalesce(p_note,'')),'');
  v_order_no text; v_party text; v_sales uuid; v_by text;
  l record; e jsonb; k text;
  v_g bigint; v_d bigint; v_s bigint; v_k bigint; v_short bigint;
  v_out jsonb := '[]'::jsonb; v_txt text[] := '{}'; v_tg bigint := 0; v_tbad bigint := 0; v_ts bigint := 0;
  q CONSTANT text[] := ARRAY['good_cs','good_pcs','dmg_cs','dmg_pcs','gas_cs','gas_pcs','leak_cs','leak_pcs'];
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS NULL OR v_role NOT IN ('warehouse','manager','admin') THEN
    RAISE EXCEPTION 'Only Godown, Sales Head or Admin can count return goods';
  END IF;
  IF length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN RAISE EXCEPTION 'Enter the count of each SKU'; END IF;
  SELECT * INTO v_r FROM public.lwb_driver_delivery_returns WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found'; END IF;
  IF v_r.status <> 'APPROVED' THEN RAISE EXCEPTION 'Only returns approved by the office can be counted'; END IF;
  IF v_r.goods_received_at IS NOT NULL OR v_r.count_status = 'VERIFIED' THEN RAISE EXCEPTION 'Goods already in stock'; END IF;
  IF v_r.count_status = 'WAITING' THEN RAISE EXCEPTION 'Already sent for verify. Sales Head / salesman has to verify or send it back.'; END IF;
  IF v_role = 'warehouse' THEN
    v_gm := public.lwb_return_gm(v_r.order_id);
    BEGIN v_holder := public.lwb_gate_is_holder(auth.uid()); EXCEPTION WHEN undefined_function THEN v_holder := false; END;
    IF v_gm IS NOT NULL AND v_gm <> auth.uid() AND NOT v_holder THEN
      RAISE EXCEPTION 'This vehicle was given to another Godown Manager';
    END IF;
  END IF;
  SELECT o.order_no::text, o.customer_name::text, o.created_by INTO v_order_no, v_party, v_sales
  FROM public.orders o WHERE o.id = v_r.order_id;

  FOR l IN SELECT * FROM public.lwb_rv_lines(p_return_id) LOOP
    e := NULL;
    SELECT x INTO e FROM jsonb_array_elements(p_lines) x WHERE x->>'item_id' = l.item_id::text LIMIT 1;
    IF e IS NULL THEN RAISE EXCEPTION 'Enter the count of %', l.sku_name; END IF;
    FOREACH k IN ARRAY q LOOP
      IF coalesce(nullif(btrim(e->>k),''),'0') !~ '^[0-9]{1,6}$' THEN RAISE EXCEPTION 'Enter whole cases and pcs for %', l.sku_name; END IF;
    END LOOP;
    v_g := coalesce(nullif(btrim(e->>'good_cs'),''),'0')::bigint * l.pcs_per_case + coalesce(nullif(btrim(e->>'good_pcs'),''),'0')::bigint;
    v_d := coalesce(nullif(btrim(e->>'dmg_cs'),''),'0')::bigint * l.pcs_per_case + coalesce(nullif(btrim(e->>'dmg_pcs'),''),'0')::bigint;
    v_s := coalesce(nullif(btrim(e->>'gas_cs'),''),'0')::bigint * l.pcs_per_case + coalesce(nullif(btrim(e->>'gas_pcs'),''),'0')::bigint;
    v_k := coalesce(nullif(btrim(e->>'leak_cs'),''),'0')::bigint * l.pcs_per_case + coalesce(nullif(btrim(e->>'leak_pcs'),''),'0')::bigint;
    IF v_g + v_d + v_s + v_k > l.qty_pcs THEN
      RAISE EXCEPTION '% : % entered, but the driver returned only %', l.sku_name,
        public.lwb_rc_qty(v_g + v_d + v_s + v_k, l.pcs_per_case), public.lwb_rc_qty(l.qty_pcs, l.pcs_per_case);
    END IF;
    v_short := l.qty_pcs - v_g - v_d - v_s - v_k;
    v_tg := v_tg + v_g; v_tbad := v_tbad + v_d + v_s + v_k; v_ts := v_ts + v_short;
    v_out := v_out || jsonb_build_object('item_id', l.item_id, 'sku_name', l.sku_name, 'per', l.pcs_per_case, 'driver', l.qty_pcs,
      'good', v_g, 'damage', v_d, 'gasless', v_s, 'leak', v_k, 'short', v_short, 'in_master', l.sku_id IS NOT NULL);
    v_txt := v_txt || (btrim(l.sku_name) || ': ' || coalesce(nullif(concat_ws(', ',
      CASE WHEN v_g > 0 THEN 'good ' || public.lwb_rc_qty(v_g, l.pcs_per_case) END,
      CASE WHEN v_d > 0 THEN 'damage ' || public.lwb_rc_qty(v_d, l.pcs_per_case) END,
      CASE WHEN v_s > 0 THEN 'gasless ' || public.lwb_rc_qty(v_s, l.pcs_per_case) END,
      CASE WHEN v_k > 0 THEN 'leak/break ' || public.lwb_rc_qty(v_k, l.pcs_per_case) END,
      CASE WHEN v_short > 0 THEN 'SHORT ' || public.lwb_rc_qty(v_short, l.pcs_per_case) END),''), 'nothing'));
  END LOOP;
  IF jsonb_array_length(v_out) = 0 THEN RAISE EXCEPTION 'This return has no SKU lines'; END IF;

  UPDATE public.lwb_driver_delivery_returns
  SET count_status = 'WAITING', count_lines = v_out, count_by = auth.uid(), count_at = now(), count_note = v_note
  WHERE id = p_return_id;
  UPDATE public.erp_notifications SET is_read = true
  WHERE order_id = v_r.order_id AND notification_type IN ('DELIVERY_RETURN_RECEIVE','GATE_RETURN','GATE_RETURN_BACK') AND is_read = false;

  v_by := public.lwb_rv_name(auth.uid());
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
  SELECT p.id, left('Verify return: ' || coalesce(v_order_no,'') || CASE WHEN v_ts > 0 THEN ' (SHORT)' ELSE '' END, 150),
         left(coalesce(v_party,'') || ' · ' || array_to_string(v_txt, ' · ') || '.' || coalesce(' Counted by ' || v_by || '.', '')
              || coalesce(' Note: ' || v_note, '') || ' Verify to add it to stock.', 600),
         'RETURN_VERIFY', v_r.order_id
  FROM public.user_profiles p
  WHERE p.active = true AND p.id <> auth.uid()
    AND (lower(btrim(p.role)) IN ('admin','manager') OR p.id = v_sales);

  RETURN jsonb_build_object('status','WAITING','good_pcs',v_tg,'bad_pcs',v_tbad,'short_pcs',v_ts);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_return_count(uuid,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_return_count(uuid,jsonb,text) TO authenticated;

-- ---------- 2. Sales Head / salesman verifies ----------
CREATE OR REPLACE FUNCTION public.lwb_return_verify(p_return_id uuid, p_ok boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_r public.lwb_driver_delivery_returns%ROWTYPE;
  v_role text; v_note text := nullif(btrim(coalesce(p_note,'')),'');
  v_order_no text; v_party text; v_sales uuid; v_by text;
  v_batch uuid := gen_random_uuid();
  x jsonb; v_sku uuid; v_rid uuid; b record; v_moved integer := 0; v_skipped text[] := '{}'; v_short bigint := 0;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS NULL THEN RAISE EXCEPTION 'Login is not active'; END IF;
  IF length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  SELECT * INTO v_r FROM public.lwb_driver_delivery_returns WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found'; END IF;
  SELECT o.order_no::text, o.customer_name::text, o.created_by INTO v_order_no, v_party, v_sales
  FROM public.orders o WHERE o.id = v_r.order_id;
  IF NOT (v_role IN ('admin','manager') OR auth.uid() = v_sales) THEN
    RAISE EXCEPTION 'Only the Sales Head, Admin or the salesman of this PO can verify';
  END IF;
  IF v_r.count_status IS DISTINCT FROM 'WAITING' THEN RAISE EXCEPTION 'This return is not waiting for verify'; END IF;
  IF v_r.goods_received_at IS NOT NULL THEN RAISE EXCEPTION 'Goods already in stock'; END IF;
  v_by := public.lwb_rv_name(auth.uid());

  UPDATE public.erp_notifications SET is_read = true
  WHERE order_id = v_r.order_id AND notification_type = 'RETURN_VERIFY' AND is_read = false;

  IF NOT coalesce(p_ok, false) THEN
    IF coalesce(length(v_note),0) < 3 THEN RAISE EXCEPTION 'Write why it is sent back'; END IF;
    UPDATE public.lwb_driver_delivery_returns
    SET count_status = 'SENT_BACK', verify_by = auth.uid(), verify_at = now(), verify_note = v_note
    WHERE id = p_return_id;
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
    SELECT DISTINCT u, left('Count return again: ' || coalesce(v_order_no,''), 150),
           left(coalesce(v_party,'') || ' · sent back by ' || coalesce(v_by,'Sales') || ': ' || v_note, 600), 'GATE_RETURN_BACK', v_r.order_id
    FROM unnest(ARRAY[v_r.count_by, public.lwb_return_gm(v_r.order_id)]) u
    WHERE u IS NOT NULL AND u <> auth.uid();
    RETURN jsonb_build_object('status','SENT_BACK');
  END IF;

  -- Verified: each counted part goes to its stock place. The first stock line of a return line carries its id.
  FOR x IN SELECT * FROM jsonb_array_elements(coalesce(v_r.count_lines,'[]'::jsonb)) LOOP
    v_short := v_short + coalesce((x->>'short')::bigint, 0);
    SELECT s.id INTO v_sku FROM public.sku_master s WHERE upper(btrim(s.sku_name)) = upper(btrim(x->>'sku_name'))
    ORDER BY coalesce(s.is_active, true) DESC LIMIT 1;
    IF v_sku IS NULL THEN v_skipped := v_skipped || (x->>'sku_name'); CONTINUE; END IF;
    v_rid := (x->>'item_id')::uuid;
    IF EXISTS (SELECT 1 FROM public.lwb_stock_moves m WHERE m.return_item_id = v_rid) THEN v_rid := NULL; END IF;
    FOR b IN SELECT * FROM (VALUES ('SALEABLE','good',1), ('DAMAGE','damage',2), ('GASLESS','gasless',3), ('LEAKAGE','leak',4)) t(bucket, k, ord) ORDER BY ord LOOP
      IF coalesce((x->>b.k)::bigint, 0) <= 0 THEN CONTINUE; END IF;
      INSERT INTO public.lwb_stock_moves(batch_id, kind, from_bucket, to_bucket, sku_id, sku_name, pcs_per_case, qty_pcs,
        requested_pcs, move_date, reason, note, source, status, requested_by, requested_at, decided_by, decided_at,
        decision_note, order_id, return_item_id)
      VALUES (v_batch, 'RETURN_IN', 'PARTY', b.bucket, v_sku, x->>'sku_name', (x->>'per')::integer, (x->>b.k)::bigint, (x->>b.k)::bigint,
        public.lwb_stx_today(),
        left('Party return ' || coalesce(v_order_no,'') || ' (' || CASE b.k WHEN 'good' THEN 'checked good' WHEN 'leak' THEN 'Leakage / Breakage'
             ELSE initcap(b.k) END || ')', 300),
        v_r.count_note, 'RETURN', 'APPROVED', coalesce(v_r.count_by, auth.uid()), coalesce(v_r.count_at, now()), auth.uid(), now(),
        left('Counted at gate, verified by ' || coalesce(v_by,'Sales'), 300), v_r.order_id, v_rid);
      v_moved := v_moved + 1; v_rid := NULL;
    END LOOP;
  END LOOP;

  UPDATE public.lwb_driver_delivery_returns
  SET count_status = 'VERIFIED', verify_by = auth.uid(), verify_at = now(), verify_note = v_note,
      goods_received_at = now(), goods_received_by = coalesce(v_r.count_by, auth.uid()),
      goods_received_note = left(concat_ws(' · ', v_r.count_note, 'Verified by ' || coalesce(v_by,'Sales'),
        CASE WHEN v_short > 0 THEN 'Short at godown' END,
        CASE WHEN cardinality(v_skipped) > 0 THEN 'Not in SKU Master, stock not changed: ' || array_to_string(v_skipped, ', ') END), 300)
  WHERE id = p_return_id;
  UPDATE public.erp_notifications SET is_read = true
  WHERE order_id = v_r.order_id AND notification_type IN ('DELIVERY_RETURN_RECEIVE','GATE_RETURN','GATE_RETURN_BACK') AND is_read = false;

  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
  SELECT p.id, left('Return verified, in stock: ' || coalesce(v_order_no,''), 150),
         left(coalesce(v_party,'') || ' · verified by ' || coalesce(v_by,'Sales') || CASE WHEN v_short > 0 THEN ' · SHORT at godown' ELSE '' END
              || coalesce(' · ' || v_note, ''), 600), 'RETURN_CHECKED', v_r.order_id
  FROM public.user_profiles p
  WHERE p.active = true AND p.id <> auth.uid() AND (lower(btrim(p.role)) IN ('admin','manager') OR p.id = v_sales);

  RETURN jsonb_build_object('status','VERIFIED','lines',v_moved,'short_pcs',v_short,'skipped',to_jsonb(v_skipped));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_return_verify(uuid,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_return_verify(uuid,boolean,text) TO authenticated;

-- ---------- 3. List for the Verify tab ----------
CREATE OR REPLACE FUNCTION public.lwb_return_verify_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text; v jsonb;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','sales','warehouse','accounts') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'order_id', r.order_id, 'order_no', o.order_no, 'party', o.customer_name,
      'vehicle_no', (SELECT a.vehicle_no FROM public.dispatch_assignments a WHERE a.order_id = r.order_id ORDER BY a.id DESC LIMIT 1),
      'driver', public.lwb_rv_name(r.driver_user_id), 'salesman', public.lwb_rv_name(o.created_by),
      'amount', r.total_return_amount, 'status', r.count_status, 'lines', r.count_lines,
      'count_by', public.lwb_rv_name(r.count_by), 'count_at', r.count_at, 'count_note', r.count_note,
      'verify_by', public.lwb_rv_name(r.verify_by), 'verify_at', r.verify_at, 'verify_note', r.verify_note,
      'can_verify', r.count_status = 'WAITING' AND (v_role IN ('admin','manager') OR o.created_by = auth.uid()))
    ORDER BY CASE r.count_status WHEN 'WAITING' THEN 1 WHEN 'SENT_BACK' THEN 2 ELSE 3 END, r.count_at DESC), '[]'::jsonb)
  INTO v
  FROM public.lwb_driver_delivery_returns r JOIN public.orders o ON o.id = r.order_id
  WHERE r.count_status IS NOT NULL
    AND (r.count_status <> 'VERIFIED' OR r.verify_at >= now() - interval '7 days')
    AND (v_role <> 'sales' OR o.created_by = auth.uid());
  RETURN v;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_return_verify_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_return_verify_list() TO authenticated;

-- ---------- 4. Patches in place ----------
DO $do$
DECLARE d text; n text; f text; guard text :=
  $s$IF EXISTS (SELECT 1 FROM public.lwb_driver_delivery_returns x WHERE x.id = p_return_id AND x.count_status IN ('WAITING','SENT_BACK')) THEN
    RAISE EXCEPTION 'This return is counted and waits for Sales verify. Use Verify on the Returns page.'; END IF;
  IF EXISTS (SELECT 1 FROM public.user_profiles x WHERE x.id = auth.uid() AND lower(btrim(x.role)) = 'warehouse') THEN
    RAISE EXCEPTION 'Count the return and send it for verify (lwb_return_verify)'; END IF;
  $s$;
BEGIN
  -- Old direct "goods into stock": not for a Godown login any more, and never while a count is open.
  FOREACH f IN ARRAY ARRAY['public.lwb_receive_return_goods3(uuid,jsonb,text)','public.lwb_receive_return_goods2(uuid,jsonb,text)'] LOOP
    IF to_regprocedure(f) IS NULL THEN CONTINUE; END IF;
    d := pg_get_functiondef(f::regprocedure);
    IF position('lwb_return_verify' IN d) > 0 THEN CONTINUE; END IF;
    n := replace(d, $s$IF v_return.goods_received_at IS NOT NULL THEN RAISE EXCEPTION 'Goods already received'; END IF;$s$,
                    $s$IF v_return.goods_received_at IS NOT NULL THEN RAISE EXCEPTION 'Goods already received'; END IF;
  $s$ || guard);
    IF n <> d THEN EXECUTE n; ELSE RAISE WARNING '%: received line not found, not changed', f; END IF;
  END LOOP;

  -- Pending Work: counts waiting for verify are not "to receive"; Sales Head / Admin / salesman get "Verify return count".
  IF to_regprocedure('public.lwb_my_verify_queue()') IS NOT NULL THEN
    d := pg_get_functiondef('public.lwb_my_verify_queue()'::regprocedure);
    IF position('RETURN_VERIFY' IN d) = 0 THEN
      n := replace(d, $s$r.status = 'APPROVED' AND r.goods_received_at IS NULL$s$,
                      $s$r.status = 'APPROVED' AND r.goods_received_at IS NULL AND r.count_status IS DISTINCT FROM 'WAITING'$s$);
      n := replace(n, $s$  -- Accounts: loaded vehicles without a Tally bill$s$,
        $s$  -- Sales Head / Admin / salesman of the PO: return counted at the gate, waiting for verify (lwb_return_verify_setup.sql)
  IF v_all OR v_role IN ('manager','sales') THEN BEGIN
    RETURN QUERY SELECT 'RETURN_VERIFY'::text, 'Verify return count'::text, count(*)::int, sum(r.total_return_amount)::numeric, 'driver-returns.html?verify=1'::text
      FROM public.lwb_driver_delivery_returns r JOIN public.orders o ON o.id = r.order_id
      WHERE r.count_status = 'WAITING' AND (v_role <> 'sales' OR o.created_by = auth.uid());
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL; END; END IF;

  -- Accounts: loaded vehicles without a Tally bill$s$);
      IF position('RETURN_VERIFY' IN n) > 0 THEN EXECUTE n; ELSE RAISE WARNING 'lwb_my_verify_queue: lines not found, not changed'; END IF;
    END IF;
  END IF;

  -- Gate Pass board: count status on each return.
  IF to_regprocedure('public.lwb_gate_board()') IS NOT NULL THEN
    d := pg_get_functiondef('public.lwb_gate_board()'::regprocedure);
    IF position('count_status' IN d) = 0 THEN
      n := replace(d, $s$'received_note', rj->>'goods_received_note',$s$,
        $s$'received_note', rj->>'goods_received_note', 'count_status', rj->>'count_status', 'count_at', rj->>'count_at',
             'count_by', public.lwb_gate_name(nullif(rj->>'count_by','')::uuid), 'verify_note', rj->>'verify_note',
             'verify_by', public.lwb_gate_name(nullif(rj->>'verify_by','')::uuid),$s$);
      IF n <> d THEN EXECUTE n; ELSE RAISE WARNING 'lwb_gate_board: return line not found, not changed'; END IF;
    END IF;
  END IF;
END $do$;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- LUXURY WRIST BRAND ERP — RETURN WITHOUT A BILL, ADDED AT THE GATE (Mohit, 9 Dec 2026)
--
-- Mohit: sometimes goods come back that are not on today's bill (an old return of a party). The Godown Manager
-- (gate pass) adds it by party name + SKU with the same count (Good / Damage / Gasless / Leakage-Breakage).
-- Like a bill return (lwb_return_verify_setup.sql) it waits for the Sales Head / the party's salesman to verify;
-- only then the goods go into stock. Party money (balance / credit note) is NOT changed here.
--
--   lwb_gate_returns                    one row per no-bill return: GR-0001, party, bill_ref (optional text),
--                                       salesman (party's salesman from Sales Team), lines (pcs), count / verify fields.
--   lwb_gate_return_add(p)              Godown, Sales Head, Admin. p = {id (to count again after Send back), party,
--                                       bill_ref, note, lines:[{sku_name, good_cs, good_pcs, dmg_cs, dmg_pcs,
--                                       gas_cs, gas_pcs, leak_cs, leak_pcs}]}. Bell RETURN_VERIFY.
--   lwb_gate_return_verify(id, ok, note) Sales Head, Admin, the party's salesman. ok -> stock moves
--                                       (SALEABLE / DAMAGE / GASLESS / LEAKAGE); no -> SENT_BACK + bell to the counter.
--   lwb_gate_return_cancel(id, note)    the one who added it (or Sales Head / Admin) while not verified.
--   lwb_gate_return_list()              open + last 7 days verified, for the Returns / Gate Pass pages.
-- Patched: lwb_my_verify_queue gets RETURN_VERIFY_NB (Sales Head / Admin / salesman).
-- Needs: lwb_return_verify_setup.sql, lwb_stock_transfer_setup.sql. Nothing is dropped or deleted. Safe to run again.

BEGIN;

CREATE SEQUENCE IF NOT EXISTS public.lwb_gate_return_no_seq;
CREATE TABLE IF NOT EXISTS public.lwb_gate_returns (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_no    text NOT NULL UNIQUE,
  party        text NOT NULL CHECK (length(btrim(party)) BETWEEN 1 AND 200),
  customer_id  uuid,
  bill_ref     text CHECK (bill_ref IS NULL OR length(bill_ref) <= 60),
  salesman     uuid,
  lines        jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','SENT_BACK','VERIFIED','CANCELLED')),
  count_note   text CHECK (count_note IS NULL OR length(count_note) <= 300),
  count_by     uuid NOT NULL,
  count_at     timestamptz NOT NULL DEFAULT now(),
  verify_by    uuid,
  verify_at    timestamptz,
  verify_note  text CHECK (verify_note IS NULL OR length(verify_note) <= 300),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_gate_returns_open ON public.lwb_gate_returns (status) WHERE status IN ('WAITING','SENT_BACK');
ALTER TABLE public.lwb_gate_returns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gate_returns FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_gate_return_no_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_gr_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT lower(btrim(p.role)) FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true $fn$;
REVOKE ALL ON FUNCTION public.lwb_gr_role() FROM PUBLIC, anon, authenticated;

-- ---------- add / count again ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_return_add(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_gr_role();
  v_id uuid := nullif(p->>'id','')::uuid;
  v_old public.lwb_gate_returns%ROWTYPE;
  v_party text := upper(btrim(coalesce(p->>'party','')));
  v_ref text := nullif(upper(btrim(coalesce(p->>'bill_ref',''))),'');
  v_note text := nullif(btrim(coalesce(p->>'note','')),'');
  v_cust uuid; v_sales uuid; v_no text; v_by text;
  e jsonb; k text; s record; v_out jsonb := '[]'::jsonb; v_txt text[] := '{}'; v_seen text[] := '{}';
  v_g bigint; v_d bigint; v_s bigint; v_k bigint;
  q CONSTANT text[] := ARRAY['good_cs','good_pcs','dmg_cs','dmg_pcs','gas_cs','gas_pcs','leak_cs','leak_pcs'];
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('warehouse','manager','admin') THEN
    RAISE EXCEPTION 'Only Godown, Sales Head or Admin can add a return';
  END IF;
  IF v_party = '' THEN RAISE EXCEPTION 'Choose the party'; END IF;
  IF length(v_party) > 200 OR length(coalesce(v_ref,'')) > 60 OR length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Text is too long'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION 'Add at least one SKU'; END IF;
  IF jsonb_array_length(p->'lines') > 60 THEN RAISE EXCEPTION 'Too many SKU lines'; END IF;

  SELECT c.id INTO v_cust FROM public.lwb_customer_master c
  WHERE upper(btrim(c.customer_name)) = v_party ORDER BY coalesce(c.is_active, true) DESC LIMIT 1;
  IF v_cust IS NULL THEN RAISE EXCEPTION 'Party % is not in Party Master', v_party; END IF;
  BEGIN
    SELECT ps.salesman_id INTO v_sales FROM public.lwb_party_salesman ps WHERE ps.customer_id = v_cust;
  EXCEPTION WHEN undefined_table THEN v_sales := NULL; END;

  FOR e IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    SELECT x.id, x.sku_name::text AS sku_name, greatest(coalesce(x.pcs_per_case,1),1)::integer AS per INTO s
    FROM public.sku_master x WHERE upper(btrim(x.sku_name)) = upper(btrim(coalesce(e->>'sku_name','')))
    ORDER BY coalesce(x.is_active, true) DESC LIMIT 1;
    IF s.id IS NULL THEN RAISE EXCEPTION 'SKU % is not in SKU Master', coalesce(e->>'sku_name',''); END IF;
    IF s.sku_name = ANY (v_seen) THEN RAISE EXCEPTION '% is added twice', s.sku_name; END IF;
    v_seen := v_seen || s.sku_name;
    FOREACH k IN ARRAY q LOOP
      IF coalesce(nullif(btrim(e->>k),''),'0') !~ '^[0-9]{1,6}$' THEN RAISE EXCEPTION 'Enter whole cases and pcs for %', s.sku_name; END IF;
    END LOOP;
    v_g := coalesce(nullif(btrim(e->>'good_cs'),''),'0')::bigint * s.per + coalesce(nullif(btrim(e->>'good_pcs'),''),'0')::bigint;
    v_d := coalesce(nullif(btrim(e->>'dmg_cs'),''),'0')::bigint * s.per + coalesce(nullif(btrim(e->>'dmg_pcs'),''),'0')::bigint;
    v_s := coalesce(nullif(btrim(e->>'gas_cs'),''),'0')::bigint * s.per + coalesce(nullif(btrim(e->>'gas_pcs'),''),'0')::bigint;
    v_k := coalesce(nullif(btrim(e->>'leak_cs'),''),'0')::bigint * s.per + coalesce(nullif(btrim(e->>'leak_pcs'),''),'0')::bigint;
    IF v_g + v_d + v_s + v_k = 0 THEN RAISE EXCEPTION 'Enter the quantity of %', s.sku_name; END IF;
    v_out := v_out || jsonb_build_object('sku_id', s.id, 'sku_name', s.sku_name, 'per', s.per, 'driver', v_g + v_d + v_s + v_k,
      'good', v_g, 'damage', v_d, 'gasless', v_s, 'leak', v_k, 'short', 0, 'in_master', true);
    v_txt := v_txt || (s.sku_name || ': ' || concat_ws(', ',
      CASE WHEN v_g > 0 THEN 'good ' || public.lwb_rc_qty(v_g, s.per) END,
      CASE WHEN v_d > 0 THEN 'damage ' || public.lwb_rc_qty(v_d, s.per) END,
      CASE WHEN v_s > 0 THEN 'gasless ' || public.lwb_rc_qty(v_s, s.per) END,
      CASE WHEN v_k > 0 THEN 'leak/break ' || public.lwb_rc_qty(v_k, s.per) END));
  END LOOP;

  IF v_id IS NOT NULL THEN
    SELECT * INTO v_old FROM public.lwb_gate_returns WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Return not found'; END IF;
    IF v_old.status <> 'SENT_BACK' THEN RAISE EXCEPTION 'Only a sent back return can be counted again'; END IF;
    UPDATE public.lwb_gate_returns SET party = v_party, customer_id = v_cust, bill_ref = v_ref, salesman = v_sales, lines = v_out,
      status = 'WAITING', count_note = v_note, count_by = auth.uid(), count_at = now()
    WHERE id = v_id;
    v_no := v_old.return_no;
    UPDATE public.erp_notifications SET is_read = true
    WHERE ref_type = 'GATE_RETURN_NB' AND ref_id = v_id::text AND notification_type = 'GATE_RETURN_BACK' AND is_read = false;
  ELSE
    v_no := 'GR-' || lpad(nextval('public.lwb_gate_return_no_seq')::text, 4, '0');
    INSERT INTO public.lwb_gate_returns(return_no, party, customer_id, bill_ref, salesman, lines, count_note, count_by)
    VALUES (v_no, v_party, v_cust, v_ref, v_sales, v_out, v_note, auth.uid()) RETURNING id INTO v_id;
  END IF;

  SELECT nullif(btrim(u.full_name),'') INTO v_by FROM public.user_profiles u WHERE u.id = auth.uid();
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, ref_type, ref_id)
  SELECT u.id, left('Verify return (no bill): ' || v_no || ' · ' || v_party, 150),
         left(array_to_string(v_txt, ' · ') || coalesce(' · old bill ' || v_ref, '') || '.' || coalesce(' Added by ' || v_by || '.', '')
              || coalesce(' Note: ' || v_note, '') || ' Verify to add it to stock.', 600),
         'RETURN_VERIFY', 'GATE_RETURN_NB', v_id::text
  FROM public.user_profiles u
  WHERE u.active = true AND u.id <> auth.uid() AND (lower(btrim(u.role)) IN ('admin','manager') OR u.id = v_sales);

  RETURN jsonb_build_object('id', v_id, 'return_no', v_no, 'status', 'WAITING', 'salesman', v_sales IS NOT NULL);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_return_add(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_return_add(jsonb) TO authenticated;

-- ---------- verify / send back ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_return_verify(p_id uuid, p_ok boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_gr_role();
  v_r public.lwb_gate_returns%ROWTYPE;
  v_note text := nullif(btrim(coalesce(p_note,'')),'');
  v_by text; v_batch uuid := gen_random_uuid(); x jsonb; b record; v_moved integer := 0;
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Login is not active'; END IF;
  IF length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  SELECT * INTO v_r FROM public.lwb_gate_returns WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found'; END IF;
  IF NOT (v_role IN ('admin','manager') OR auth.uid() = v_r.salesman) THEN
    RAISE EXCEPTION 'Only the Sales Head, Admin or the salesman of this party can verify';
  END IF;
  IF v_r.status <> 'WAITING' THEN RAISE EXCEPTION 'This return is not waiting for verify'; END IF;
  SELECT nullif(btrim(u.full_name),'') INTO v_by FROM public.user_profiles u WHERE u.id = auth.uid();
  UPDATE public.erp_notifications SET is_read = true
  WHERE ref_type = 'GATE_RETURN_NB' AND ref_id = p_id::text AND notification_type = 'RETURN_VERIFY' AND is_read = false;

  IF NOT coalesce(p_ok, false) THEN
    IF coalesce(length(v_note),0) < 3 THEN RAISE EXCEPTION 'Write why it is sent back'; END IF;
    UPDATE public.lwb_gate_returns SET status = 'SENT_BACK', verify_by = auth.uid(), verify_at = now(), verify_note = v_note WHERE id = p_id;
    IF v_r.count_by <> auth.uid() THEN
      INSERT INTO public.erp_notifications (user_id, title, message, notification_type, ref_type, ref_id)
      VALUES (v_r.count_by, left('Count return again: ' || v_r.return_no || ' · ' || v_r.party, 150),
              left('Sent back by ' || coalesce(v_by,'Sales') || ': ' || v_note, 600), 'GATE_RETURN_BACK', 'GATE_RETURN_NB', p_id::text);
    END IF;
    RETURN jsonb_build_object('status','SENT_BACK');
  END IF;

  FOR x IN SELECT * FROM jsonb_array_elements(v_r.lines) LOOP
    FOR b IN SELECT * FROM (VALUES ('SALEABLE','good',1), ('DAMAGE','damage',2), ('GASLESS','gasless',3), ('LEAKAGE','leak',4)) t(bucket, k, ord) ORDER BY ord LOOP
      IF coalesce((x->>b.k)::bigint, 0) <= 0 THEN CONTINUE; END IF;
      INSERT INTO public.lwb_stock_moves(batch_id, kind, from_bucket, to_bucket, sku_id, sku_name, pcs_per_case, qty_pcs,
        requested_pcs, move_date, reason, note, source, status, requested_by, requested_at, decided_by, decided_at, decision_note)
      VALUES (v_batch, 'RETURN_IN', 'PARTY', b.bucket, (x->>'sku_id')::uuid, x->>'sku_name', (x->>'per')::integer, (x->>b.k)::bigint, (x->>b.k)::bigint,
        public.lwb_stx_today(),
        left('Party return ' || v_r.return_no || ' ' || v_r.party || coalesce(' (old bill ' || v_r.bill_ref || ')', '') || ' · '
             || CASE b.k WHEN 'good' THEN 'good' WHEN 'leak' THEN 'Leakage / Breakage' ELSE initcap(b.k) END, 300),
        v_r.count_note, 'RETURN', 'APPROVED', v_r.count_by, v_r.count_at, auth.uid(), now(),
        left('No-bill return at gate, verified by ' || coalesce(v_by,'Sales'), 300));
      v_moved := v_moved + 1;
    END LOOP;
  END LOOP;
  UPDATE public.lwb_gate_returns SET status = 'VERIFIED', verify_by = auth.uid(), verify_at = now(), verify_note = v_note WHERE id = p_id;

  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, ref_type, ref_id)
  SELECT u.id, left('Return verified, in stock: ' || v_r.return_no || ' · ' || v_r.party, 150),
         left('Verified by ' || coalesce(v_by,'Sales') || coalesce(' · ' || v_note, ''), 600), 'RETURN_CHECKED', 'GATE_RETURN_NB', p_id::text
  FROM public.user_profiles u
  WHERE u.active = true AND u.id <> auth.uid() AND (lower(btrim(u.role)) IN ('admin','manager') OR u.id = v_r.salesman);
  RETURN jsonb_build_object('status','VERIFIED','lines',v_moved);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_return_verify(uuid,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_return_verify(uuid,boolean,text) TO authenticated;

-- ---------- cancel (wrong entry) ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_return_cancel(p_id uuid, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_gr_role(); v_r public.lwb_gate_returns%ROWTYPE; v_note text := nullif(btrim(coalesce(p_note,'')),'');
BEGIN
  SELECT * INTO v_r FROM public.lwb_gate_returns WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found'; END IF;
  IF NOT (v_role IN ('admin','manager') OR v_r.count_by = auth.uid()) THEN RAISE EXCEPTION 'Only the one who added it, Sales Head or Admin can cancel'; END IF;
  IF v_r.status NOT IN ('WAITING','SENT_BACK') THEN RAISE EXCEPTION 'A verified return cannot be cancelled'; END IF;
  IF coalesce(length(v_note),0) < 3 OR length(v_note) > 300 THEN RAISE EXCEPTION 'Write why it is cancelled'; END IF;
  UPDATE public.lwb_gate_returns SET status = 'CANCELLED', verify_by = auth.uid(), verify_at = now(), verify_note = v_note WHERE id = p_id;
  UPDATE public.erp_notifications SET is_read = true WHERE ref_type = 'GATE_RETURN_NB' AND ref_id = p_id::text AND is_read = false;
  RETURN jsonb_build_object('status','CANCELLED');
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_return_cancel(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_return_cancel(uuid,text) TO authenticated;

-- ---------- list ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_return_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_gr_role(); v jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','sales','warehouse','accounts') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'kind', 'NB', 'return_no', r.return_no, 'party', r.party, 'bill_ref', r.bill_ref,
      'salesman', (SELECT nullif(btrim(u.full_name),'') FROM public.user_profiles u WHERE u.id = r.salesman),
      'status', r.status, 'lines', r.lines,
      'count_by', (SELECT nullif(btrim(u.full_name),'') FROM public.user_profiles u WHERE u.id = r.count_by), 'count_at', r.count_at, 'count_note', r.count_note,
      'verify_by', (SELECT nullif(btrim(u.full_name),'') FROM public.user_profiles u WHERE u.id = r.verify_by), 'verify_at', r.verify_at, 'verify_note', r.verify_note,
      'mine', r.count_by = auth.uid(),
      'can_verify', r.status = 'WAITING' AND (v_role IN ('admin','manager') OR r.salesman = auth.uid()),
      'can_count', r.status = 'SENT_BACK' AND v_role IN ('admin','manager','warehouse'),
      'can_cancel', r.status IN ('WAITING','SENT_BACK') AND (v_role IN ('admin','manager') OR r.count_by = auth.uid()))
    ORDER BY CASE r.status WHEN 'WAITING' THEN 1 WHEN 'SENT_BACK' THEN 2 ELSE 3 END, r.count_at DESC), '[]'::jsonb)
  INTO v FROM public.lwb_gate_returns r
  WHERE (r.status IN ('WAITING','SENT_BACK') OR (r.status = 'VERIFIED' AND r.verify_at >= now() - interval '7 days'))
    AND (v_role <> 'sales' OR r.salesman = auth.uid());
  RETURN v;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_return_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_return_list() TO authenticated;

-- ---------- Pending Work ----------
DO $do$
DECLARE d text; n text;
BEGIN
  IF to_regprocedure('public.lwb_my_verify_queue()') IS NULL THEN RETURN; END IF;
  d := pg_get_functiondef('public.lwb_my_verify_queue()'::regprocedure);
  IF position('RETURN_VERIFY_NB' IN d) > 0 THEN RETURN; END IF;
  n := replace(d, $s$  -- Accounts: loaded vehicles without a Tally bill$s$,
    $s$  -- Sales Head / Admin / salesman of the party: return without a bill, added at the gate (lwb_return_no_bill_setup.sql)
  IF v_all OR v_role IN ('manager','sales') THEN BEGIN
    RETURN QUERY SELECT 'RETURN_VERIFY_NB'::text, 'Verify return (no bill)'::text, count(*)::int, NULL::numeric, 'driver-returns.html?verify=1'::text
      FROM public.lwb_gate_returns g WHERE g.status = 'WAITING' AND (v_role <> 'sales' OR g.salesman = auth.uid());
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL; END; END IF;

  -- Accounts: loaded vehicles without a Tally bill$s$);
  IF n <> d THEN EXECUTE n; ELSE RAISE WARNING 'lwb_my_verify_queue: line not found, not changed'; END IF;
END $do$;

COMMIT;
NOTIFY pgrst, 'reload schema';

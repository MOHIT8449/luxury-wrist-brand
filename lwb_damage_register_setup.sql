-- LUXURY WRIST BRAND ERP — DAMAGE REGISTER: DAMAGE / LEAKAGE / BREAKAGE / GASLESS / LOOSE PACKING (16 Dec 2026, Mohit)
--
-- Mohit: godown stock sometimes gets damaged, leaks, breaks, goes gasless, or the goods are fine but the
-- packing is loose. Enter it in cases + pieces, get approval, see today / till-date totals and what is left to do:
--   * in-house (godown) Damage / Leakage / Breakage  -> DESTROY (approval, witness)
--   * market return Damage / Leakage / Breakage      -> DESTROY
--   * damage at company purchase (vehicle check)     -> CLAIM to company
--   * GASLESS from market or godown                  -> CLAIM to company
--   * LOOSE packing (good stock)                     -> REPACK, back to saleable
-- The company also pays ~0.15% of turnover as a damage allowance (no manual claim): shown as information only.
--
-- Built on the Stock Transfer tables (lwb_stock_transfer_setup.sql): every line is a lwb_stock_moves row and is
-- approved with lwb_stx_decide (Admin / Sales Head). New here:
--   * bucket LOOSE (Saleable -> Loose, Loose -> Saleable = repack)
--   * lwb_stock_moves.dmg_src  INHOUSE / MARKET / PURCHASE. Old rows: market return (kind RETURN_IN) = MARKET,
--     purchase vehicle check (inward_id) = PURCHASE, anything else = INHOUSE.
--   * lwb_dmg_entry(p)   godown entry: Saleable -> Damage / Leakage / Breakage / Gasless / Loose (PENDING)
--   * lwb_dmg_close(p)   Destroy / Claim / Repack a source + type (PENDING), checked against what that source still holds
--   * lwb_dmg_board(from, to)  everything the page shows
-- Safe to run again.

-- ---------------------------------------------------------------------------
-- 1. LOOSE bucket + source column
-- ---------------------------------------------------------------------------
ALTER TABLE public.lwb_stock_moves ADD COLUMN IF NOT EXISTS dmg_src text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.lwb_stock_moves'::regclass AND conname = 'lwb_stock_moves_dmg_src_ck') THEN
    ALTER TABLE public.lwb_stock_moves ADD CONSTRAINT lwb_stock_moves_dmg_src_ck CHECK (dmg_src IS NULL OR dmg_src IN ('INHOUSE','MARKET','PURCHASE'));
  END IF;
END $$;

-- Drop every bucket-list CHECK (named or not) and add the wider ones.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.lwb_stock_moves'::regclass AND contype = 'c'
    AND pg_get_constraintdef(oid) ~ '(from_bucket|to_bucket) = ANY' AND pg_get_constraintdef(oid) !~ 'kind' LOOP
    EXECUTE format('ALTER TABLE public.lwb_stock_moves DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.lwb_stock_moves DROP CONSTRAINT IF EXISTS lwb_stock_moves_from_ck;
ALTER TABLE public.lwb_stock_moves ADD CONSTRAINT lwb_stock_moves_from_ck
  CHECK (from_bucket IN ('SALEABLE','DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOSS','PARTY','LOOSE'));
ALTER TABLE public.lwb_stock_moves DROP CONSTRAINT IF EXISTS lwb_stock_moves_to_ck;
ALTER TABLE public.lwb_stock_moves ADD CONSTRAINT lwb_stock_moves_to_ck
  CHECK (to_bucket IN ('SALEABLE','DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOSS','DESTROYED','COMPANY_RETURN','PARTY','LOOSE'));

-- Live stock: Loose stock is out of saleable and counted with the held (not saleable) stock.
CREATE OR REPLACE FUNCTION public.lwb_stx_adjust()
RETURNS TABLE(sku_id uuid, saleable_adj bigint, held_pcs bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT b.sku_id,
         coalesce(sum(b.pcs) FILTER (WHERE b.bucket = 'SALEABLE'), 0)::bigint,
         coalesce(sum(b.pcs) FILTER (WHERE b.bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE')), 0)::bigint
  FROM public.lwb_stx_bal() b GROUP BY b.sku_id;
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------
-- Source of a move: its own dmg_src, else market return / purchase check / in-house.
CREATE OR REPLACE FUNCTION public.lwb_dmg_src_of(p_src text, p_kind text, p_inward uuid)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT coalesce(p_src, CASE WHEN p_kind = 'RETURN_IN' THEN 'MARKET' WHEN p_inward IS NOT NULL THEN 'PURCHASE' ELSE 'INHOUSE' END);
$fn$;

-- What has to be done with a source + type.
CREATE OR REPLACE FUNCTION public.lwb_dmg_route(p_src text, p_bucket text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT CASE
    WHEN p_bucket = 'LOOSE' THEN 'REPACK'
    WHEN p_bucket = 'GASLESS' THEN 'CLAIM'
    WHEN p_src = 'PURCHASE' AND p_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','EXPIRY') THEN 'CLAIM'
    WHEN p_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','EXPIRY') THEN 'DESTROY' END;
$fn$;

-- Balance per source + type + SKU (approved), and what waits for approval to go out of it.
CREATE OR REPLACE FUNCTION public.lwb_dmg_pool()
RETURNS TABLE(src text, bucket text, sku_id uuid, pcs bigint, pending_out bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT x.src, x.bucket, x.sku_id,
         coalesce(sum(x.pcs) FILTER (WHERE x.st = 'APPROVED'), 0)::bigint,
         coalesce(sum(-x.pcs) FILTER (WHERE x.st = 'PENDING' AND x.pcs < 0), 0)::bigint
  FROM (
    SELECT public.lwb_dmg_src_of(m.dmg_src, m.kind, m.inward_id) AS src, m.to_bucket AS bucket, m.sku_id, m.qty_pcs::bigint AS pcs, m.status AS st
    FROM public.lwb_stock_moves m
    WHERE m.status IN ('APPROVED','PENDING') AND m.to_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE')
    UNION ALL
    SELECT public.lwb_dmg_src_of(m.dmg_src, m.kind, m.inward_id), m.from_bucket, m.sku_id, -m.qty_pcs::bigint, m.status
    FROM public.lwb_stock_moves m
    WHERE m.status IN ('APPROVED','PENDING') AND m.from_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE')
  ) x
  GROUP BY 1, 2, 3;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_dmg_src_of(text, text, uuid), public.lwb_dmg_route(text, text), public.lwb_dmg_pool() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dmg_src_of(text, text, uuid), public.lwb_dmg_route(text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Godown entry: Saleable -> Damage / Leakage / Breakage / Gasless / Loose (needs approval)
-- p = {type, move_date, reason, note, lines:[{sku_id, cases, pcs}]}
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_dmg_entry(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_to text := upper(btrim(coalesce(p->>'type','')));
  v_reason text := left(nullif(btrim(coalesce(p->>'reason','')),''), 300);
  v_date date; v_batch uuid := gen_random_uuid();
  e jsonb; s record; v_qty bigint; v_avail bigint; v_ids bigint[] := '{}'; v_id bigint; v_seen uuid[] := '{}'; v_by text;
BEGIN
  IF NOT public.lwb_stx_user() THEN RAISE EXCEPTION 'Only Godown Manager, Sales Head or Admin can enter damage'; END IF;
  IF v_to NOT IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','LOOSE') THEN RAISE EXCEPTION 'Choose the type: Damage, Leakage, Breakage, Gasless or Loose packing'; END IF;
  v_reason := coalesce(v_reason, CASE v_to WHEN 'LOOSE' THEN 'Loose packing in godown' ELSE 'Godown ' || lower(v_to) END);
  v_date := coalesce(nullif(p->>'move_date','')::date, public.lwb_stx_today());
  IF v_date > public.lwb_stx_today() OR v_date < public.lwb_stx_today() - 31 THEN RAISE EXCEPTION 'Date must be within the last 31 days'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION 'Add at least one SKU'; END IF;
  IF jsonb_array_length(p->'lines') > 100 THEN RAISE EXCEPTION 'At most 100 SKUs at once'; END IF;

  FOR e IN SELECT v FROM jsonb_array_elements(p->'lines') AS t(v) LOOP
    SELECT m.id, m.sku_name, greatest(coalesce(m.pcs_per_case,1),1) AS ppc INTO s FROM public.sku_master m WHERE m.id::text = coalesce(e->>'sku_id','');
    IF s.id IS NULL THEN RAISE EXCEPTION 'Select the SKU from SKU Master'; END IF;
    IF s.id = ANY (v_seen) THEN RAISE EXCEPTION '% is on two lines. Put it on one line.', s.sku_name; END IF;
    v_seen := v_seen || s.id;
    IF coalesce(e->>'cases','0') !~ '^\d{1,6}$' OR coalesce(e->>'pcs','0') !~ '^\d{1,6}$' THEN RAISE EXCEPTION 'Enter whole cases / pieces for %', s.sku_name; END IF;
    v_qty := coalesce(nullif(e->>'cases','')::bigint,0) * s.ppc + coalesce(nullif(e->>'pcs','')::bigint,0);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Enter the quantity for %', s.sku_name; END IF;
    PERFORM pg_advisory_xact_lock(hashtext('lwb_stx:' || s.id::text));
    v_avail := public.lwb_stx_saleable(s.id)
      - coalesce((SELECT b.pending_out FROM public.lwb_stx_bal() b WHERE b.sku_id = s.id AND b.bucket = 'SALEABLE'), 0);
    IF v_qty > v_avail THEN
      RAISE EXCEPTION '% has only % CS % PCS saleable (after requests waiting for approval). Asked: % CS % PCS.',
        s.sku_name, greatest(v_avail,0) / s.ppc, greatest(v_avail,0) % s.ppc, v_qty / s.ppc, v_qty % s.ppc;
    END IF;
    INSERT INTO public.lwb_stock_moves(batch_id, kind, from_bucket, to_bucket, sku_id, sku_name, pcs_per_case, qty_pcs, requested_pcs,
      move_date, reason, note, photo_path, requested_by, dmg_src)
    VALUES (v_batch, 'TRANSFER', 'SALEABLE', v_to, s.id, s.sku_name, s.ppc, v_qty, v_qty, v_date, v_reason,
      left(nullif(btrim(coalesce(p->>'note','')),''), 500), left(nullif(btrim(coalesce(p->>'photo_path','')),''), 300), auth.uid(), 'INHOUSE')
    RETURNING id INTO v_id;
    v_ids := v_ids || v_id;
  END LOOP;

  SELECT coalesce(nullif(btrim(u.full_name),''), 'Godown') INTO v_by FROM public.user_profiles u WHERE u.id = auth.uid();
  PERFORM public.lwb_stx_bell(ARRAY['admin','manager'], NULL,
    'Approve ' || CASE v_to WHEN 'LOOSE' THEN 'loose packing' ELSE lower(v_to) END || ' entry',
    'STM-' || v_ids[1] || ' · ' || array_length(v_ids,1) || ' SKU' || CASE WHEN array_length(v_ids,1) > 1 THEN 's' ELSE '' END
      || ' · ' || v_reason || ' · by ' || coalesce(v_by,'Godown') || '.', 'STOCK_MOVE_PENDING');
  RETURN jsonb_build_object('batch_id', v_batch, 'ids', to_jsonb(v_ids));
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 4. Destroy / Claim / Repack (needs approval)
-- p = {action DESTROY|CLAIM|REPACK, src, bucket, move_date, witness, method, note, lines:[{sku_id, cases, pcs}]}
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_dmg_close(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_act text := upper(btrim(coalesce(p->>'action','')));
  v_src text := upper(btrim(coalesce(p->>'src','')));
  v_from text := upper(btrim(coalesce(p->>'bucket','')));
  v_to text; v_kind text; v_reason text; v_date date; v_batch uuid := gen_random_uuid();
  v_witness text := left(nullif(btrim(coalesce(p->>'witness','')),''), 120);
  e jsonb; s record; v_qty bigint; v_pool bigint; v_bucket bigint; v_ids bigint[] := '{}'; v_id bigint; v_seen uuid[] := '{}'; v_by text;
  v_srcl text;
BEGIN
  IF NOT public.lwb_stx_user() THEN RAISE EXCEPTION 'Only Godown Manager, Sales Head or Admin can do this'; END IF;
  IF v_src NOT IN ('INHOUSE','MARKET','PURCHASE') THEN RAISE EXCEPTION 'Choose where the stock came from'; END IF;
  IF v_from NOT IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE') THEN RAISE EXCEPTION 'Choose the type'; END IF;
  IF v_act IS DISTINCT FROM public.lwb_dmg_route(v_src, v_from) THEN
    RAISE EXCEPTION '% % stock must go to %, not %', initcap(lower(v_src)), lower(v_from),
      lower(public.lwb_dmg_route(v_src, v_from)), lower(v_act);
  END IF;
  v_to := CASE v_act WHEN 'DESTROY' THEN 'DESTROYED' WHEN 'CLAIM' THEN 'COMPANY_RETURN' ELSE 'SALEABLE' END;
  v_kind := CASE v_act WHEN 'DESTROY' THEN 'DESTROY' WHEN 'CLAIM' THEN 'COMPANY_RETURN' ELSE 'TO_SALEABLE' END;
  IF v_act = 'DESTROY' AND v_witness IS NULL THEN RAISE EXCEPTION 'Enter who witnessed the destroy'; END IF;
  v_srcl := CASE v_src WHEN 'INHOUSE' THEN 'Godown' WHEN 'MARKET' THEN 'Market return' ELSE 'Purchase' END;
  v_reason := left(coalesce(nullif(btrim(coalesce(p->>'reason','')),''),
    CASE v_act WHEN 'DESTROY' THEN 'Destroy' WHEN 'CLAIM' THEN 'Claim to company' ELSE 'Repacked, back to saleable' END
      || ' · ' || v_srcl || ' ' || CASE v_from WHEN 'LOOSE' THEN 'loose packing' ELSE lower(v_from) END), 300);
  v_date := coalesce(nullif(p->>'move_date','')::date, public.lwb_stx_today());
  IF v_date > public.lwb_stx_today() OR v_date < public.lwb_stx_today() - 31 THEN RAISE EXCEPTION 'Date must be within the last 31 days'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION 'Add at least one SKU'; END IF;

  FOR e IN SELECT v FROM jsonb_array_elements(p->'lines') AS t(v) LOOP
    SELECT m.id, m.sku_name, greatest(coalesce(m.pcs_per_case,1),1) AS ppc INTO s FROM public.sku_master m WHERE m.id::text = coalesce(e->>'sku_id','');
    IF s.id IS NULL THEN RAISE EXCEPTION 'Select the SKU from SKU Master'; END IF;
    IF s.id = ANY (v_seen) THEN RAISE EXCEPTION '% is on two lines. Put it on one line.', s.sku_name; END IF;
    v_seen := v_seen || s.id;
    IF coalesce(e->>'cases','0') !~ '^\d{1,6}$' OR coalesce(e->>'pcs','0') !~ '^\d{1,6}$' THEN RAISE EXCEPTION 'Enter whole cases / pieces for %', s.sku_name; END IF;
    v_qty := coalesce(nullif(e->>'cases','')::bigint,0) * s.ppc + coalesce(nullif(e->>'pcs','')::bigint,0);
    IF v_qty <= 0 THEN CONTINUE; END IF;
    PERFORM pg_advisory_xact_lock(hashtext('lwb_stx:' || s.id::text));
    SELECT coalesce(sum(x.pcs - x.pending_out), 0) INTO v_pool FROM public.lwb_dmg_pool() x
      WHERE x.src = v_src AND x.bucket = v_from AND x.sku_id = s.id;
    SELECT coalesce(sum(b.pcs - b.pending_out), 0) INTO v_bucket FROM public.lwb_stx_bal() b WHERE b.sku_id = s.id AND b.bucket = v_from;
    IF v_qty > least(v_pool, v_bucket) THEN
      RAISE EXCEPTION '%: only % CS % PCS left in % % (after requests waiting for approval). Asked: % CS % PCS.',
        s.sku_name, greatest(least(v_pool, v_bucket),0) / s.ppc, greatest(least(v_pool, v_bucket),0) % s.ppc, v_srcl, lower(v_from),
        v_qty / s.ppc, v_qty % s.ppc;
    END IF;
    INSERT INTO public.lwb_stock_moves(batch_id, kind, from_bucket, to_bucket, sku_id, sku_name, pcs_per_case, qty_pcs, requested_pcs,
      move_date, reason, note, witness, method, photo_path, requested_by, dmg_src)
    VALUES (v_batch, v_kind, v_from, v_to, s.id, s.sku_name, s.ppc, v_qty, v_qty, v_date, v_reason,
      left(nullif(btrim(coalesce(p->>'note','')),''), 500), v_witness, left(nullif(btrim(coalesce(p->>'method','')),''), 120),
      left(nullif(btrim(coalesce(p->>'photo_path','')),''), 300), auth.uid(), v_src)
    RETURNING id INTO v_id;
    v_ids := v_ids || v_id;
  END LOOP;
  IF cardinality(v_ids) = 0 THEN RAISE EXCEPTION 'Enter the quantity for at least one SKU'; END IF;

  SELECT coalesce(nullif(btrim(u.full_name),''), 'Godown') INTO v_by FROM public.user_profiles u WHERE u.id = auth.uid();
  PERFORM public.lwb_stx_bell(ARRAY['admin','manager'], NULL, 'Approve: ' || v_reason,
    'STM-' || v_ids[1] || ' · ' || array_length(v_ids,1) || ' SKU' || CASE WHEN array_length(v_ids,1) > 1 THEN 's' ELSE '' END
      || coalesce(' · Witness ' || v_witness, '') || ' · by ' || coalesce(v_by,'Godown') || '.', 'STOCK_MOVE_PENDING');
  RETURN jsonb_build_object('batch_id', v_batch, 'ids', to_jsonb(v_ids));
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 5. Board: everything the Damage Register page shows
--   skus    : per source + type + SKU: in today / in dates / in till date, out (destroy / claim / repack) dates + till date,
--             balance (left to do) and waiting to go out
--   pending : requests waiting for approval on these types (in and out)
--   history : approved / rejected / cancelled lines in the dates
--   allowance: purchase value this month per company (Goods Inward) for the ~0.15% information line
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_dmg_board(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_today date := public.lwb_stx_today();
  v_to date := coalesce(p_to, v_today);
  v_from date := coalesce(p_from, v_to - 30);
  v_m0 date := date_trunc('month', v_today)::date;
  v_admin boolean := public.lwb_stx_role() = 'admin';
  v_appr boolean := public.lwb_stx_approver();
  r jsonb := '{}'::jsonb;
BEGIN
  IF NOT public.lwb_stx_viewer() THEN RAISE EXCEPTION 'Not allowed'; END IF;

  WITH mv AS (
    SELECT m.*, public.lwb_dmg_src_of(m.dmg_src, m.kind, m.inward_id) AS src
    FROM public.lwb_stock_moves m
    WHERE m.status = 'APPROVED'
      AND (m.to_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE')
        OR m.from_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE'))
  ), io AS (
    SELECT src, to_bucket AS bucket, sku_id, sku_name, pcs_per_case, move_date, qty_pcs::bigint AS in_pcs, 0::bigint AS out_pcs, NULL::text AS act FROM mv
      WHERE to_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE')
    UNION ALL
    SELECT src, from_bucket, sku_id, sku_name, pcs_per_case, move_date, 0, qty_pcs::bigint,
      CASE to_bucket WHEN 'DESTROYED' THEN 'DESTROY' WHEN 'COMPANY_RETURN' THEN 'CLAIM' WHEN 'SALEABLE' THEN 'REPACK' ELSE 'OTHER' END FROM mv
      WHERE from_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE')
  ), pool AS (SELECT * FROM public.lwb_dmg_pool())
  SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.sku_name, t.src, t.bucket), '[]'::jsonb) INTO STRICT r
  FROM (
    SELECT g.src, g.bucket, public.lwb_dmg_route(g.src, g.bucket) AS route, g.sku_id, max(g.sku_name) AS sku_name, max(g.pcs_per_case) AS pcs_per_case,
      sum(g.in_pcs) FILTER (WHERE g.move_date = v_today) AS in_today,
      sum(g.in_pcs) FILTER (WHERE g.move_date BETWEEN v_from AND v_to) AS in_range,
      sum(g.in_pcs) AS in_all,
      sum(g.out_pcs) FILTER (WHERE g.move_date BETWEEN v_from AND v_to) AS out_range,
      sum(g.out_pcs) AS out_all,
      sum(g.out_pcs) FILTER (WHERE g.act = 'DESTROY') AS destroyed_all,
      sum(g.out_pcs) FILTER (WHERE g.act = 'CLAIM') AS claimed_all,
      sum(g.out_pcs) FILTER (WHERE g.act = 'REPACK') AS repacked_all,
      max(pl.pcs) AS bal_pcs, max(pl.pending_out) AS pending_out
    FROM io g LEFT JOIN pool pl ON pl.src = g.src AND pl.bucket = g.bucket AND pl.sku_id = g.sku_id
    GROUP BY g.src, g.bucket, g.sku_id
  ) t;
  r := jsonb_build_object('skus', r);

  r := r || jsonb_build_object('pending', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'batch_id', m.batch_id, 'kind', m.kind, 'from_bucket', m.from_bucket, 'to_bucket', m.to_bucket,
      'src', public.lwb_dmg_src_of(m.dmg_src, m.kind, m.inward_id), 'sku_id', m.sku_id, 'sku_name', m.sku_name, 'pcs_per_case', m.pcs_per_case,
      'qty_pcs', m.qty_pcs, 'move_date', m.move_date, 'reason', m.reason, 'note', m.note, 'witness', m.witness, 'method', m.method, 'photo_path', m.photo_path,
      'requested_at', m.requested_at, 'requested_by_name', coalesce(u.full_name, 'User'),
      'can_decide', v_appr AND (m.requested_by IS DISTINCT FROM auth.uid() OR v_admin),
      'can_cancel', m.requested_by = auth.uid() OR v_appr) ORDER BY m.requested_at DESC, m.id), '[]'::jsonb)
    FROM public.lwb_stock_moves m LEFT JOIN public.user_profiles u ON u.id = m.requested_by
    WHERE m.status = 'PENDING'
      AND (m.to_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE') OR m.from_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE'))));

  r := r || jsonb_build_object('history', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'from_bucket', m.from_bucket, 'to_bucket', m.to_bucket,
      'src', public.lwb_dmg_src_of(m.dmg_src, m.kind, m.inward_id), 'sku_name', m.sku_name, 'pcs_per_case', m.pcs_per_case,
      'qty_pcs', m.qty_pcs, 'move_date', m.move_date, 'reason', m.reason, 'note', m.note, 'witness', m.witness, 'status', m.status,
      'requested_by_name', coalesce(u.full_name, 'User'), 'decided_by_name', d.full_name, 'decision_note', m.decision_note)
      ORDER BY m.move_date DESC, m.id DESC), '[]'::jsonb)
    FROM (SELECT * FROM public.lwb_stock_moves x
          WHERE x.status IN ('APPROVED','REJECTED','CANCELLED') AND x.move_date BETWEEN v_from AND v_to
            AND (x.to_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE') OR x.from_bucket IN ('DAMAGE','LEAKAGE','BREAKAGE','GASLESS','EXPIRY','LOOSE'))
          ORDER BY x.move_date DESC, x.id DESC LIMIT 1500) m
    LEFT JOIN public.user_profiles u ON u.id = m.requested_by LEFT JOIN public.user_profiles d ON d.id = m.decided_by));

  r := r || jsonb_build_object('allowance', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('company', a.company, 'purchase', a.amt) ORDER BY a.amt DESC), '[]'::jsonb)
    FROM (SELECT coalesce(c.name, 'Other') AS company, round(sum(coalesce(i.total_amount, 0))::numeric, 2) AS amt
          FROM public.lwb_goods_inward g JOIN public.lwb_goods_inward_items i ON i.inward_id = g.id
          LEFT JOIN public.sku_master s ON s.id = i.sku_id LEFT JOIN public.lwb_companies c ON c.id = s.company_id
          WHERE coalesce(g.received_date, g.invoice_date) BETWEEN v_m0 AND v_today
          GROUP BY 1 HAVING sum(coalesce(i.total_amount, 0)) > 0) a),
    'month_from', v_m0, 'today', v_today, 'from', v_from, 'to', v_to,
    'can_enter', public.lwb_stx_user(), 'can_approve', v_appr);

  -- Today's pending work for the gate / godown person (each part skipped if its table is not there).
  BEGIN
    r := r || jsonb_build_object('work', jsonb_build_object(
      'purchase_to_check', (SELECT count(*) FROM public.lwb_goods_inward g
         WHERE coalesce(g.received_date, g.invoice_date) >= v_today - 3
           AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_checks c WHERE c.inward_id = g.id)),
      'audit_status', coalesce((SELECT a.status FROM public.lwb_stock_audits a WHERE a.audit_date = v_today), 'NOT_DONE')));
  EXCEPTION WHEN undefined_table OR undefined_column THEN r := r || jsonb_build_object('work', jsonb_build_object('audit_status','NOT_DONE'));
  END;
  BEGIN
    r := jsonb_set(r, '{work,returns_to_count}', to_jsonb((SELECT count(*) FROM public.lwb_driver_delivery_returns d
      WHERE d.goods_received_at IS NULL AND upper(coalesce(d.status,'')) NOT IN ('REJECTED','CANCELLED')
        AND (d.count_status IS NULL OR d.count_status = 'SENT_BACK'))));
    r := jsonb_set(r, '{work,returns_to_verify}', to_jsonb((SELECT count(*) FROM public.lwb_driver_delivery_returns d WHERE d.count_status = 'WAITING')));
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;
  RETURN r;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_dmg_entry(jsonb), public.lwb_dmg_close(jsonb), public.lwb_dmg_board(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dmg_entry(jsonb), public.lwb_dmg_close(jsonb), public.lwb_dmg_board(date, date) TO authenticated;

-- Page access: same people as Stock Transfer (Admin, Sales Head, Godown Manager; Accounts view only).

-- ---------------------------------------------------------------------------
-- 6. Night audit (Mohit 16 Dec 2026)
--   * Stock put aside (Damage / Leakage / Gasless / Loose entry waiting for Sales Head) is not counted:
--     expected = system saleable - every waiting move out of saleable (was: only audit loss waiting).
--   * Godown Manager counts blind: the sheet gives him no system number until the audit is submitted.
--   * Godown Manager must count every SKU that has stock before Submit. After Submit nobody can change it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_stx_audit_pending(p_sku uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(sum(m.qty_pcs), 0)::bigint FROM public.lwb_stock_moves m
  WHERE m.sku_id = p_sku AND m.status = 'PENDING' AND m.from_bucket = 'SALEABLE';
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_stx_audit_sheet(p_date date)
RETURNS TABLE(audit_id bigint, audit_status text, sku_id uuid, sku_name text, pcs_per_case integer, system_pcs bigint, pending_pcs bigint,
  open_diff_pcs bigint, open_since date, physical_pcs integer, diff_pcs integer, line_status text, line_note text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE a public.lwb_stock_audits%ROWTYPE; v_blind boolean := NOT public.lwb_stx_approver() AND coalesce(public.lwb_stx_role(),'') <> 'accounts';
BEGIN
  IF NOT public.lwb_stx_viewer() THEN RAISE EXCEPTION 'Night audit: Admin, Sales Head, Godown Manager or Accounts only'; END IF;
  SELECT * INTO a FROM public.lwb_stock_audits x WHERE x.audit_date = coalesce(p_date, public.lwb_stx_today());
  v_blind := v_blind AND a.status IS DISTINCT FROM 'SUBMITTED';
  RETURN QUERY
  SELECT a.id, a.status, s.id, s.sku_name::text, greatest(coalesce(s.pcs_per_case,1),1)::integer,
    CASE WHEN v_blind THEN NULL WHEN a.status = 'SUBMITTED' THEN l.system_pcs::bigint ELSE public.lwb_stx_saleable(s.id) END,
    CASE WHEN v_blind THEN NULL WHEN a.status = 'SUBMITTED' THEN l.pending_pcs::bigint ELSE public.lwb_stx_audit_pending(s.id) END,
    CASE WHEN v_blind THEN 0::bigint ELSE
      coalesce((SELECT sum(o.diff_pcs) FROM public.lwb_stock_audit_lines o WHERE o.sku_id = s.id AND o.status = 'OPEN' AND o.audit_id IS DISTINCT FROM a.id),0)::bigint END,
    (SELECT min(o.open_since) FROM public.lwb_stock_audit_lines o WHERE o.sku_id = s.id AND o.status = 'OPEN' AND o.audit_id IS DISTINCT FROM a.id),
    l.physical_pcs, l.diff_pcs, l.status, l.line_note
  FROM public.sku_master s
  LEFT JOIN public.lwb_stock_audit_lines l ON l.audit_id = a.id AND l.sku_id = s.id
  WHERE coalesce(s.is_active, true) OR l.id IS NOT NULL
  ORDER BY s.sku_name;
END;
$fn$;

-- SKUs a blind counter must still count (active, stock left after waiting moves) for an audit date.
CREATE OR REPLACE FUNCTION public.lwb_stx_audit_missing(p_audit bigint)
RETURNS TABLE(sku_id uuid, sku_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT s.id, s.sku_name::text FROM public.sku_master s
  WHERE coalesce(s.is_active, true)
    AND public.lwb_stx_saleable(s.id) - public.lwb_stx_audit_pending(s.id) > 0
    AND NOT EXISTS (SELECT 1 FROM public.lwb_stock_audit_lines l WHERE l.audit_id = p_audit AND l.sku_id = s.id)
  ORDER BY s.sku_name;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_stx_audit_missing(bigint) FROM PUBLIC, anon;

-- Submit guard: a Godown Manager (not Admin / Sales Head) must count every SKU with stock.
-- Wraps the existing save: the guard runs first, then the unchanged lwb_stx_audit_save does the work.
CREATE OR REPLACE FUNCTION public.lwb_stx_audit_save2(p_date date, p_lines jsonb, p_submit boolean, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v jsonb; v_left integer; v_names text;
BEGIN
  -- Save the lines first (as draft), then check, then submit.
  v := public.lwb_stx_audit_save(p_date, p_lines, false, p_note);
  IF coalesce(p_submit, false) AND NOT public.lwb_stx_approver() THEN
    SELECT count(*), string_agg(x.sku_name, ', ' ORDER BY x.sku_name) FILTER (WHERE x.rn <= 5)
    INTO v_left, v_names
    FROM (SELECT m.*, row_number() OVER (ORDER BY m.sku_name) rn FROM public.lwb_stx_audit_missing((v->>'audit_id')::bigint) m) x;
    IF v_left > 0 THEN
      RAISE EXCEPTION 'Count every SKU before submitting. % left: %', v_left, v_names || CASE WHEN v_left > 5 THEN ' ...' ELSE '' END;
    END IF;
  END IF;
  IF coalesce(p_submit, false) THEN v := public.lwb_stx_audit_save(p_date, '[]'::jsonb, true, p_note); END IF;
  RETURN v;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_stx_audit_save2(date, jsonb, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_stx_audit_save2(date, jsonb, boolean, text) TO authenticated;

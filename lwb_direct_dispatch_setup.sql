-- lwb_direct_dispatch_setup.sql  (Mohit, 18 Dec 2026) — Coca-Cola only.
--
-- 1. "Direct vehicle" is now called "Direct dispatch" (the saved value stays 'DIRECT VEHICLE', so old POs keep working).
--    A direct dispatch PO goes from the company truck straight to the party:
--      * it never books godown stock, is never a godown load-out, and is not in Pending orders / Pending delivery;
--      * the company purchase bill of a DIRECT truck goes in and out together (the godown stock does not move).
-- 2. ECRS: each day's list keeps the company's suggested cases (sug); a lower final needs a reason (why).
--    Each ECRS truck is "Godown" or "Direct party" (with the party's direct PO).
-- 3. Next morning from 10:00 one task per ECRS truck: "confirm what the company loaded". Goes to the Sales Head;
--    to Admin when the Sales Head has no PagarGuru punch today, when PagarGuru has no punch at all today (not working),
--    or when Admin marks "Sales Head absent today" on the ECRS page. 12:00: still open -> Admin also gets one task.
--    Only the confirmed cases go on the way (transit).
-- 4. Confirm of a DIRECT truck: the party's direct PO is cut to what came (never filled from the godown);
--    the truck's pallets / sheets go to the company ledger and straight to the party's "to return".
-- 5. Party rate offer has a channel: Any / Godown / Direct. Order entry asks with the PO's channel.
-- 6. Sheet & Pallet return letter printed (Returned to Company) -> task to the Sales Head: upload the driver-signed page.
--
-- Writes no money. Safe to run again. Runs by itself when merged to main.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Helper: is this PO a direct dispatch? (transportation 'DIRECT VEHICLE', also 'DIRECT ...|note')
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_is_direct(p_tr text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT upper(btrim(split_part(coalesce(p_tr, ''), '|', 1))) LIKE 'DIRECT%';
$fn$;
GRANT EXECUTE ON FUNCTION public.lwb_is_direct(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. New columns / tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.lwb_ecrs_trucks
  ADD COLUMN IF NOT EXISTS dest text NOT NULL DEFAULT 'GODOWN',
  ADD COLUMN IF NOT EXISTS order_id uuid,
  ADD COLUMN IF NOT EXISTS party_name text,
  ADD COLUMN IF NOT EXISTS pallets integer,
  ADD COLUMN IF NOT EXISTS sheets integer,
  ADD COLUMN IF NOT EXISTS confirm_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirm_by uuid,
  ADD COLUMN IF NOT EXISTS confirm_name text,
  ADD COLUMN IF NOT EXISTS sp_in_id uuid,
  ADD COLUMN IF NOT EXISTS sp_out_id uuid;
DO $do$ BEGIN
  ALTER TABLE public.lwb_ecrs_trucks ADD CONSTRAINT lwb_ecrs_trucks_dest_chk CHECK (dest IN ('GODOWN','DIRECT'));
EXCEPTION WHEN duplicate_object THEN NULL; END $do$;
DO $do$ BEGIN
  ALTER TABLE public.lwb_ecrs_trucks ADD CONSTRAINT lwb_ecrs_trucks_order_fk FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $do$;
-- one company truck per direct PO
CREATE UNIQUE INDEX IF NOT EXISTS lwb_ecrs_trucks_order_uq ON public.lwb_ecrs_trucks(order_id) WHERE order_id IS NOT NULL;

-- Who confirms + Admin's "Sales Head absent / present today" (PagarGuru not working).
CREATE TABLE IF NOT EXISTS public.lwb_ecrs_confirm_cfg (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  head uuid,                                   -- Sales Head chosen by Admin (empty = the Sales Head who makes the ECRS trucks)
  since date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,  -- trucks of this day and later get the task
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.lwb_ecrs_confirm_cfg(id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.lwb_ecrs_confirm_cfg ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_ecrs_confirm_cfg FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_ecrs_confirm_day (
  day date PRIMARY KEY,
  mode text NOT NULL DEFAULT 'AUTO' CHECK (mode IN ('AUTO','ABSENT','PRESENT')),
  set_by uuid,
  set_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_ecrs_confirm_day ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_ecrs_confirm_day FROM PUBLIC, anon, authenticated;

-- Party rate offer: which kind of PO it is for.
ALTER TABLE public.lwb_party_rate_offers ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'ANY';
DO $do$ BEGIN
  ALTER TABLE public.lwb_party_rate_offers ADD CONSTRAINT lwb_party_rate_offers_channel_chk CHECK (channel IN ('ANY','GODOWN','DIRECT'));
EXCEPTION WHEN duplicate_object THEN NULL; END $do$;

-- Signed return letter page.
ALTER TABLE public.lwb_sp_entries
  ADD COLUMN IF NOT EXISTS signed_task_id bigint,
  ADD COLUMN IF NOT EXISTS signed_path text,
  ADD COLUMN IF NOT EXISTS signed_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. Godown counts leave direct dispatch POs out (copies of the live functions + one line each)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_count_load_out()
RETURNS TABLE(sku_id uuid, out_pcs bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  WITH cut AS (
    SELECT m.sku_id, max(m.created_at) AS at
    FROM public.lwb_inventory_movements m
    WHERE m.reference_no LIKE 'COUNT-%'
    GROUP BY 1
  ), lo AS (
    SELECT o.id, coalesce(
      (SELECT max(a.loading_completed_at) FROM public.dispatch_assignments a WHERE a.order_id = o.id),
      (SELECT CASE WHEN mk.mark_date = (mk.marked_at AT TIME ZONE 'Asia/Kolkata')::date THEN mk.marked_at
                   ELSE (mk.mark_date + time '12:00') AT TIME ZONE 'Asia/Kolkata' END
         FROM public.lwb_admin_order_marks mk WHERE mk.order_id = o.id AND mk.kind = 'LOADED' LIMIT 1),
      (SELECT q.created_at FROM public.lwb_quick_slips q WHERE q.order_id = o.id LIMIT 1),
      -- status says loaded / later but no loading time kept anywhere: the PO's own time
      CASE WHEN lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched','out_for_delivery',
                'delivered','partially_delivered','partial','closed','completed')
           THEN coalesce(nullif(to_jsonb(o)->>'loaded_at','')::timestamptz, o.created_at) END) AS at
    FROM public.orders o
    WHERE lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','canceled','rejected','draft','deleted')
      AND o.created_at > now() - interval '120 days'
      -- Direct dispatch POs go from the company truck to the party: never out of the godown
      AND NOT public.lwb_is_direct(o.transportation)
  )
  SELECT s.id, sum(i.loaded_qty * greatest(coalesce(s.pcs_per_case,1),1))::bigint
  FROM lo
  JOIN public.order_items i ON i.order_id = lo.id AND coalesce(i.loaded_qty,0) > 0
  JOIN LATERAL (
    SELECT x.id, x.pcs_per_case FROM public.sku_master x
    WHERE upper(btrim(x.sku_name)) = upper(btrim(coalesce(i.sku_name,''))) OR x.id = public.lwb_sku_id_of(i.sku_name)
    ORDER BY (upper(btrim(x.sku_name)) = upper(btrim(coalesce(i.sku_name,'')))) DESC, coalesce(x.is_active,true) DESC
    LIMIT 1) s ON true
  JOIN cut c ON c.sku_id = s.id
  WHERE lo.at IS NOT NULL AND lo.at >= c.at
  GROUP BY s.id;
$$;

CREATE OR REPLACE FUNCTION public.lwb_inventory_ledger(p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_from timestamptz; v_to timestamptz;
  v_base regclass := coalesce(to_regclass('public.lwb_live_stock_base'), to_regclass('public.lwb_live_stock'));
  v_def text := '';
  v_view_uses_orders boolean := false;
  v_trigger boolean := false;
  v_mv_orders boolean := false;
  v_mv_out boolean := false;
  v_rows jsonb; v_out jsonb; v_types jsonb; v_held jsonb;
  v_count boolean := false;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                 AND lower(btrim(p.role)) IN ('admin','manager','warehouse','accounts')) THEN
    RAISE EXCEPTION 'Inventory: Admin, Sales Head, Godown or Accounts only';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN RAISE EXCEPTION 'Select a valid From and To date'; END IF;
  IF p_to - p_from > 400 THEN RAISE EXCEPTION 'Choose 400 days or less'; END IF;
  v_from := p_from::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_to := (p_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata';   -- end of p_to (exclusive)

  -- Does live stock follow loading by itself?
  IF v_base IS NOT NULL THEN
    v_def := coalesce(pg_get_viewdef(v_base), '');
    WITH RECURSIVE dep(oid) AS (
      SELECT v_base::oid
      UNION
      SELECT d.refobjid FROM dep
      JOIN pg_rewrite r ON r.ev_class = dep.oid
      JOIN pg_depend d ON d.classid = 'pg_rewrite'::regclass AND d.objid = r.oid AND d.refclassid = 'pg_class'::regclass
      WHERE d.refobjid <> dep.oid)
    SELECT EXISTS (SELECT 1 FROM dep WHERE dep.oid IN (coalesce(to_regclass('public.order_items'),0::oid), coalesce(to_regclass('public.dispatch_assignments'),0::oid)))
      INTO v_view_uses_orders;
    v_view_uses_orders := v_view_uses_orders OR v_def ~* '(order_items|loaded_qty|dispatch_assignments)';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM pg_trigger t JOIN pg_proc f ON f.oid = t.tgfoid
    WHERE NOT t.tgisinternal
      AND t.tgrelid IN (coalesce(to_regclass('public.order_items'),0::oid), coalesce(to_regclass('public.orders'),0::oid),
                        coalesce(to_regclass('public.dispatch_assignments'),0::oid))
      AND f.prosrc ~* 'lwb_inventory_movements')
    INTO v_trigger;

  -- Stock rows (Opening, purchase, anything else) as they are saved.
  CREATE TEMP TABLE IF NOT EXISTS pg_temp.lwb_inv_mv(sku_id uuid, mtype text, pcs numeric, at timestamptz, has_order boolean, ref text) ON COMMIT DROP;
  DELETE FROM pg_temp.lwb_inv_mv WHERE true;  -- scratch rows of an earlier call (WHERE: Supabase safeupdate refuses a bare DELETE)
  IF to_regclass('public.lwb_inventory_movements') IS NOT NULL THEN
    INSERT INTO pg_temp.lwb_inv_mv
    SELECT nullif(j->>'sku_id','')::uuid,
           upper(btrim(coalesce(j->>'movement_type',''))),
           coalesce(nullif(j->>'quantity_pcs','')::numeric, nullif(j->>'qty_pcs','')::numeric, nullif(j->>'pcs','')::numeric, 0),
           coalesce(nullif(j->>'created_at','')::timestamptz, nullif(j->>'movement_at','')::timestamptz,
                    (nullif(j->>'movement_date','')::date)::timestamp AT TIME ZONE 'Asia/Kolkata'),
           nullif(j->>'order_id','') IS NOT NULL,
           j->>'reference_no'
    FROM public.lwb_inventory_movements m, LATERAL to_jsonb(m) j
    WHERE upper(coalesce(j->>'stock_bucket','SALEABLE')) = 'SALEABLE';
  END IF;
  SELECT EXISTS (SELECT 1 FROM pg_temp.lwb_inv_mv WHERE has_order),
         EXISTS (SELECT 1 FROM pg_temp.lwb_inv_mv WHERE pcs < 0 AND mtype ~ '(DISPATCH|SALE|LOAD|OUT)')
    INTO v_mv_orders, v_mv_out;
  SELECT coalesce(jsonb_agg(jsonb_build_object('type', t.mtype, 'rows', t.n, 'pcs', t.pcs) ORDER BY t.mtype), '[]'::jsonb)
    INTO v_types
    FROM (SELECT mtype, count(*) n, sum(pcs) pcs FROM pg_temp.lwb_inv_mv GROUP BY 1) t;

  -- Approved stock transfer / return / PO change moves that touch saleable.
  CREATE TEMP TABLE IF NOT EXISTS pg_temp.lwb_inv_sx(sku_id uuid, kind text, pcs numeric, at timestamptz) ON COMMIT DROP;
  DELETE FROM pg_temp.lwb_inv_sx WHERE true;  -- scratch rows of an earlier call (WHERE: Supabase safeupdate refuses a bare DELETE)
  IF to_regclass('public.lwb_stock_moves') IS NOT NULL THEN
    INSERT INTO pg_temp.lwb_inv_sx
    SELECT m.sku_id, CASE WHEN m.kind = 'BILL_CHANGE' THEN 'BILL_CHANGE'
                          WHEN m.from_bucket = 'PARTY' OR m.to_bucket = 'PARTY' THEN 'RETURN' ELSE 'OTHER' END,
           CASE WHEN m.to_bucket = 'SALEABLE' THEN m.qty_pcs ELSE -m.qty_pcs END,
           coalesce(m.decided_at, m.move_date::timestamp AT TIME ZONE 'Asia/Kolkata')
    FROM public.lwb_stock_moves m
    WHERE m.status = 'APPROVED' AND (m.to_bucket = 'SALEABLE' OR m.from_bucket = 'SALEABLE');
  END IF;

  -- Loaded PO lines (cases / IC) with the time the vehicle was loaded.
  CREATE TEMP TABLE IF NOT EXISTS pg_temp.lwb_inv_out(order_id uuid, order_no text, party text, status text, sku_id uuid,
    sku_name text, cases numeric, pcs numeric, at timestamptz, in_view boolean DEFAULT false, created_at timestamptz) ON COMMIT DROP;
  DELETE FROM pg_temp.lwb_inv_out WHERE true;  -- scratch rows of an earlier call (WHERE: Supabase safeupdate refuses a bare DELETE)
  INSERT INTO pg_temp.lwb_inv_out
  SELECT o.id, o.order_no::text, o.customer_name::text, o.status::text, s.id, coalesce(s.sku_name, j->>'sku_name'),
         nullif(j->>'loaded_qty','')::numeric,
         nullif(j->>'loaded_qty','')::numeric * greatest(coalesce(s.pcs_per_case,1),1), w.at, false,
         nullif(to_jsonb(o)->>'created_at','')::timestamptz
  FROM public.orders o
  CROSS JOIN LATERAL (
    SELECT coalesce(
      (SELECT max(a.loading_completed_at) FROM public.dispatch_assignments a WHERE a.order_id = o.id),
      (SELECT CASE WHEN mk.mark_date = (mk.marked_at AT TIME ZONE 'Asia/Kolkata')::date THEN mk.marked_at
                   ELSE (mk.mark_date + time '12:00') AT TIME ZONE 'Asia/Kolkata' END
         FROM public.lwb_admin_order_marks mk WHERE mk.order_id = o.id AND mk.kind = 'LOADED' LIMIT 1),
      -- Rajnigandha quick slip: goods leave with the slip (status 'loaded', no transport / loading row)
      (SELECT q.created_at FROM public.lwb_quick_slips q WHERE q.order_id = o.id),
      -- Status says loaded but no time was kept anywhere: the PO's own time
      CASE WHEN lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched','out_for_delivery','delivered',
                'partially_delivered','partial','closed','completed')
           THEN coalesce(nullif(to_jsonb(o)->>'loaded_at','')::timestamptz, nullif(to_jsonb(o)->>'created_at','')::timestamptz,
                         (nullif(to_jsonb(o)->>'order_date','')::date + time '12:00') AT TIME ZONE 'Asia/Kolkata') END) AS at) w
  JOIN public.order_items i ON i.order_id = o.id
  CROSS JOIN LATERAL to_jsonb(i) j
  LEFT JOIN LATERAL (
    SELECT x.id, x.sku_name, x.pcs_per_case FROM public.sku_master x
    WHERE x.id::text = j->>'sku_id' OR upper(btrim(x.sku_name)) = upper(btrim(coalesce(j->>'sku_name',''))) OR x.id = public.lwb_sku_id_of(j->>'sku_name')
    ORDER BY coalesce(x.id::text = j->>'sku_id', false) DESC, coalesce(x.is_active, true) DESC LIMIT 1) s ON true
  WHERE w.at IS NOT NULL AND w.at >= v_from
    AND lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','canceled','rejected','draft','deleted')
    AND NOT public.lwb_is_direct(o.transportation)  -- direct dispatch: not a godown load-out
    AND coalesce(nullif(j->>'loaded_qty','')::numeric, 0) > 0;

  -- Booked: POs given (pending approval, approved, transport given, loading) but not loaded yet.
  -- Drafts are not POs (own table), so they never count. Qty = approved qty, else ordered qty, less what is loaded.
  CREATE TEMP TABLE IF NOT EXISTS pg_temp.lwb_inv_bk(sku_id uuid, pcs numeric) ON COMMIT DROP;
  DELETE FROM pg_temp.lwb_inv_bk WHERE true;  -- scratch rows of an earlier call (WHERE: Supabase safeupdate refuses a bare DELETE)
  INSERT INTO pg_temp.lwb_inv_bk
  SELECT s.id, greatest(coalesce(nullif(j->>'approved_qty','')::numeric, nullif(j->>'ordered_qty','')::numeric, 0)
                        - coalesce(nullif(j->>'loaded_qty','')::numeric, 0), 0) * greatest(coalesce(s.pcs_per_case,1),1)
  FROM public.orders o
  JOIN public.order_items i ON i.order_id = o.id
  CROSS JOIN LATERAL to_jsonb(i) j
  JOIN LATERAL (
    SELECT x.id, x.pcs_per_case FROM public.sku_master x
    WHERE x.id::text = j->>'sku_id' OR upper(btrim(x.sku_name)) = upper(btrim(coalesce(j->>'sku_name',''))) OR x.id = public.lwb_sku_id_of(j->>'sku_name')
    ORDER BY coalesce(x.id::text = j->>'sku_id', false) DESC, coalesce(x.is_active, true) DESC LIMIT 1) s ON true
  WHERE lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','canceled','rejected','draft','deleted',
          'loaded','invoiced','dispatched','out_for_delivery','delivered','partially_delivered','partial','closed','completed','returned')
    AND NOT EXISTS (SELECT 1 FROM public.dispatch_assignments a WHERE a.order_id = o.id AND a.loading_completed_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM public.lwb_admin_order_marks mk WHERE mk.order_id = o.id AND mk.kind = 'LOADED')
    AND NOT EXISTS (SELECT 1 FROM public.lwb_quick_slips q WHERE q.order_id = o.id)
    AND NOT public.lwb_is_direct(o.transportation);  -- direct dispatch never books godown stock

  -- Godown count: from a SKU's latest count (reference COUNT-...) on, live stock takes loaded POs out by
  -- itself (lwb_count_load_out: PO made in the last 120 days). Mark those lines so they are not taken twice.
  CREATE TEMP TABLE IF NOT EXISTS pg_temp.lwb_inv_cut(sku_id uuid, at timestamptz) ON COMMIT DROP;
  DELETE FROM pg_temp.lwb_inv_cut WHERE true;
  IF to_regprocedure('public.lwb_count_load_out()') IS NOT NULL THEN
    INSERT INTO pg_temp.lwb_inv_cut
    SELECT sku_id, max(at) FROM pg_temp.lwb_inv_mv WHERE ref LIKE 'COUNT-%' AND sku_id IS NOT NULL GROUP BY 1;
    UPDATE pg_temp.lwb_inv_out x SET in_view = true
      FROM pg_temp.lwb_inv_cut c
     WHERE c.sku_id = x.sku_id AND x.at >= c.at
       AND (x.created_at IS NULL OR x.created_at > now() - interval '120 days');
    v_count := EXISTS (SELECT 1 FROM pg_temp.lwb_inv_cut);
  END IF;

  -- Damage / Leakage / Gasless / Loss per SKU (stock transfers: approved and waiting for approval).
  IF to_regclass('public.lwb_stock_moves') IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('sku_id', h.sku_id, 'bucket', h.bucket, 'pcs', h.pcs, 'pending_pcs', h.pending,
             'last_at', h.last_at)), '[]'::jsonb)
      INTO v_held
      FROM (SELECT t.sku_id, t.bucket,
                   sum(t.pcs) FILTER (WHERE t.status = 'APPROVED') AS pcs,
                   sum(t.pcs) FILTER (WHERE t.status = 'PENDING') AS pending,
                   max(t.at) AS last_at
              FROM (SELECT m.sku_id, m.to_bucket AS bucket, m.qty_pcs AS pcs, m.status, coalesce(m.decided_at, m.move_date::timestamp AT TIME ZONE 'Asia/Kolkata') AS at
                      FROM public.lwb_stock_moves m WHERE m.to_bucket NOT IN ('SALEABLE','PARTY')
                    UNION ALL
                    SELECT m.sku_id, m.from_bucket, -m.qty_pcs, m.status, coalesce(m.decided_at, m.move_date::timestamp AT TIME ZONE 'Asia/Kolkata')
                      FROM public.lwb_stock_moves m WHERE m.from_bucket NOT IN ('SALEABLE','PARTY')) t
             WHERE t.status IN ('APPROVED','PENDING') AND t.sku_id IS NOT NULL
             GROUP BY 1, 2) h;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('order_no', x.order_no, 'party', x.party, 'status', x.status,
           'sku_id', x.sku_id, 'sku_name', x.sku_name, 'cases', x.cases, 'pcs', x.pcs, 'at', x.at) ORDER BY x.at DESC), '[]'::jsonb)
    INTO v_out FROM pg_temp.lwb_inv_out x WHERE x.at < v_to;

  WITH live AS (
    SELECT l.sku_id::uuid AS sku_id, sum(coalesce(l.saleable_pcs,0))::numeric AS now_pcs FROM public.lwb_live_stock l
    WHERE l.sku_id IS NOT NULL GROUP BY 1),
  mv AS (
    SELECT sku_id,
      sum(pcs) FILTER (WHERE at >= v_from) AS since_from,
      sum(pcs) FILTER (WHERE at >= v_to) AS after_to,
      sum(pcs) FILTER (WHERE at >= v_from AND at < v_to AND mtype = 'OPENING') AS opening_entry,
      sum(pcs) FILTER (WHERE at >= v_from AND at < v_to AND mtype <> 'OPENING' AND mtype ~ '(PURCHASE|INWARD)') AS in_pcs,
      sum(pcs) FILTER (WHERE at >= v_from AND at < v_to AND mtype <> 'OPENING' AND mtype !~ '(PURCHASE|INWARD)'
                         AND NOT (has_order OR (pcs < 0 AND mtype ~ '(DISPATCH|SALE|LOAD|OUT)'))) AS other_pcs
    FROM pg_temp.lwb_inv_mv WHERE sku_id IS NOT NULL GROUP BY 1),
  sx AS (
    SELECT sku_id,
      sum(pcs) FILTER (WHERE at >= v_from) AS since_from,
      sum(pcs) FILTER (WHERE at >= v_to) AS after_to,
      sum(pcs) FILTER (WHERE at >= v_from AND at < v_to AND kind = 'RETURN') AS return_pcs,
      sum(pcs) FILTER (WHERE at >= v_from AND at < v_to AND kind = 'OTHER') AS other_pcs
    FROM pg_temp.lwb_inv_sx GROUP BY 1),
  ot AS (
    SELECT sku_id,
      sum(pcs) AS since_from,
      sum(pcs) FILTER (WHERE at >= v_to) AS after_to,
      sum(pcs) FILTER (WHERE at < v_to) AS out_pcs,
      sum(pcs) FILTER (WHERE in_view) AS view_since_from,
      sum(pcs) FILTER (WHERE in_view AND at >= v_to) AS view_after_to
    FROM pg_temp.lwb_inv_out WHERE sku_id IS NOT NULL GROUP BY 1),
  bk AS (SELECT sku_id, sum(pcs) AS booked_pcs FROM pg_temp.lwb_inv_bk GROUP BY 1),
  ids AS (SELECT sku_id FROM live UNION SELECT sku_id FROM mv UNION SELECT sku_id FROM sx UNION SELECT sku_id FROM ot),
  r AS (
    SELECT ids.sku_id, coalesce(live.now_pcs,0) AS now_pcs,
      -- system changes = stock rows + approved moves + loaded qty that live stock takes out by itself
      -- (all of it when the live view reads orders, else the lines after the SKU's godown count)
      coalesce(mv.since_from,0) + coalesce(sx.since_from,0)
        - CASE WHEN v_view_uses_orders THEN coalesce(ot.since_from,0) ELSE coalesce(ot.view_since_from,0) END AS sys_since_from,
      coalesce(mv.after_to,0) + coalesce(sx.after_to,0)
        - CASE WHEN v_view_uses_orders THEN coalesce(ot.after_to,0) ELSE coalesce(ot.view_after_to,0) END AS sys_after_to,
      cut.at AS count_at,
      coalesce(mv.opening_entry,0) AS opening_entry, coalesce(mv.in_pcs,0) AS in_pcs,
      coalesce(sx.return_pcs,0) AS return_pcs, coalesce(mv.other_pcs,0) + coalesce(sx.other_pcs,0) AS other_pcs,
      coalesce(ot.out_pcs,0) AS out_pcs, coalesce(bk.booked_pcs,0) AS booked_pcs
    FROM ids LEFT JOIN live USING (sku_id) LEFT JOIN mv USING (sku_id) LEFT JOIN sx USING (sku_id) LEFT JOIN ot USING (sku_id) LEFT JOIN bk USING (sku_id)
      LEFT JOIN pg_temp.lwb_inv_cut cut ON cut.sku_id = ids.sku_id)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'sku_id', r.sku_id, 'now_pcs', r.now_pcs, 'count_at', r.count_at,
      'opening_pcs', r.now_pcs - r.sys_since_from,
      'opening_entry', r.opening_entry, 'in_pcs', r.in_pcs, 'return_pcs', r.return_pcs, 'other_pcs', r.other_pcs,
      'out_pcs', r.out_pcs, 'booked_pcs', r.booked_pcs,
      'book_pcs', r.now_pcs - r.sys_since_from + r.opening_entry + r.in_pcs + r.return_pcs + r.other_pcs - r.out_pcs,
      'system_pcs', r.now_pcs - r.sys_after_to)), '[]'::jsonb)
    INTO v_rows FROM r;

  RETURN jsonb_build_object(
    'from', p_from, 'to', p_to,
    'link', jsonb_build_object('view_reads_orders', v_view_uses_orders, 'loading_trigger', v_trigger,
                               'stock_rows_with_order', v_mv_orders, 'stock_rows_out', v_mv_out,
                               'count_load_out', v_count,
                               'follows_loading', v_view_uses_orders OR v_trigger OR v_mv_orders OR v_mv_out OR v_count,
                               'movement_types', v_types),
    'rows', v_rows, 'out_lines', v_out, 'held_rows', coalesce(v_held, '[]'::jsonb));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_po_approval_summary(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  d1 date := coalesce(p_from, timezone('Asia/Kolkata', now())::date);
  d2 date := coalesce(p_to, p_from, timezone('Asia/Kolkata', now())::date);
  r jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.user_profiles p
    WHERE p.id = auth.uid() AND p.active = true
      AND lower(btrim(p.role)) IN ('admin','manager')
  ) THEN
    RAISE EXCEPTION 'PO summary is available to Admin and Sales Head only';
  END IF;
  IF d2 < d1 THEN
    d2 := d1;
  END IF;

  WITH
  done AS (
    SELECT x.order_id FROM public.lwb_delivery_reports x
    WHERE x.delivery_status IN ('DELIVERED','PARTIAL')
    UNION
    SELECT m.order_id FROM public.lwb_admin_order_marks m WHERE m.kind = 'DELIVERED'
  ),
  live AS (
    SELECT o.id, o.order_date, coalesce(o.total_qty,0) AS qty, coalesce(o.total_amount,0) AS amt,
           coalesce(o.total_weight,0) AS wt, coalesce(o.priority,'NORMAL') AS prio,
           coalesce(o.created_at, o.order_date::timestamptz) AS taken_at,
           regexp_replace(lower(btrim(coalesce(o.status::text,''))), '[\s-]+', '_', 'g') AS st,
           EXISTS (SELECT 1 FROM done WHERE done.order_id = o.id) AS delivered,
           EXISTS (SELECT 1 FROM public.dispatch_assignments a WHERE a.order_id = o.id) AS allocated,
           public.lwb_is_direct(o.transportation) AS direct
    FROM public.orders o
    WHERE regexp_replace(lower(btrim(coalesce(o.status::text,''))), '[\s-]+', '_', 'g')
          NOT IN ('cancelled','canceled')
  ),
  o AS (
    SELECT * FROM live
    WHERE timezone('Asia/Kolkata', live.order_date::timestamptz)::date BETWEEN d1 AND d2
  ),
  appr AS (
    SELECT * FROM o
    WHERE o.st NOT IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new')
  ),
  alloc AS (
    SELECT * FROM o
    WHERE o.allocated OR o.st IN ('transport_allocated','allocated','loading','loaded','invoiced','dispatched','delivered')
  ),
  load AS (
    SELECT * FROM o
    WHERE o.st IN ('loading','loaded','invoiced','dispatched') AND NOT o.delivered AND NOT o.direct
  ),
  dlv AS (
    SELECT dd.order_id, coalesce(ord.total_amount,0) AS amt
    FROM (
      SELECT dr.order_id FROM public.lwb_delivery_reports dr
      WHERE dr.delivery_status IN ('DELIVERED','PARTIAL')
        AND timezone('Asia/Kolkata', dr.reported_at)::date BETWEEN d1 AND d2
      UNION
      SELECT m.order_id FROM public.lwb_admin_order_marks m
      WHERE m.kind = 'DELIVERED' AND m.mark_date BETWEEN d1 AND d2
    ) dd
    JOIN public.orders ord ON ord.id = dd.order_id
  ),
  pend AS (
    SELECT * FROM live
    WHERE NOT live.delivered AND live.st NOT IN ('delivered','closed','completed')
      AND NOT live.direct  -- direct dispatch POs are not pending godown delivery
  ),
  late_appr AS (
    SELECT * FROM pend
    WHERE pend.st IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new')
      AND pend.taken_at < now() - interval '12 hours'
  ),
  late_dlv AS (
    SELECT * FROM pend WHERE pend.taken_at < now() - interval '36 hours'
  ),
  urgent AS (
    SELECT * FROM pend WHERE pend.prio IN ('HIGH','URGENT')
  )
  SELECT jsonb_build_object(
    'from', d1,
    'to', d2,
    'total',     jsonb_build_object('count', (SELECT count(*) FROM o),     'amount', (SELECT round(coalesce(sum(amt),0),2) FROM o)),
    'approved',  jsonb_build_object('count', (SELECT count(*) FROM appr),  'amount', (SELECT round(coalesce(sum(amt),0),2) FROM appr)),
    'allocated', jsonb_build_object('count', (SELECT count(*) FROM alloc), 'amount', (SELECT round(coalesce(sum(amt),0),2) FROM alloc)),
    'loading',   jsonb_build_object('count', (SELECT count(*) FROM load),  'amount', (SELECT round(coalesce(sum(amt),0),2) FROM load)),
    'delivered', jsonb_build_object('count', (SELECT count(DISTINCT order_id) FROM dlv), 'amount', (SELECT round(coalesce(sum(amt),0),2) FROM dlv)),
    'pending', jsonb_build_object(
      'count',  (SELECT count(*) FROM pend),
      'cases',  (SELECT round(coalesce(sum(qty),0),0) FROM pend),
      'weight', (SELECT round(coalesce(sum(wt),0),0) FROM pend),
      'amount', (SELECT round(coalesce(sum(amt),0),2) FROM pend),
      'oldest', (SELECT min(timezone('Asia/Kolkata', order_date::timestamptz)::date) FROM pend)),
    'late_approval', jsonb_build_object(
      'count',  (SELECT count(*) FROM late_appr),
      'amount', (SELECT round(coalesce(sum(amt),0),2) FROM late_appr),
      'max_hours', (SELECT floor(extract(epoch FROM now() - min(taken_at)) / 3600) FROM late_appr)),
    'late_delivery', jsonb_build_object(
      'count',  (SELECT count(*) FROM late_dlv),
      'amount', (SELECT round(coalesce(sum(amt),0),2) FROM late_dlv),
      'weight', (SELECT round(coalesce(sum(wt),0),0) FROM late_dlv),
      'max_hours', (SELECT floor(extract(epoch FROM now() - min(taken_at)) / 3600) FROM late_dlv)),
    'urgent', jsonb_build_object(
      'count',  (SELECT count(*) FROM urgent),
      'urgent', (SELECT count(*) FROM urgent WHERE prio = 'URGENT'),
      'amount', (SELECT round(coalesce(sum(amt),0),2) FROM urgent))
  ) INTO r;

  RETURN r;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_po_summary_orders(
  p_bucket text,
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL
)
RETURNS SETOF public.orders
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  d1 date := coalesce(p_from, timezone('Asia/Kolkata', now())::date);
  d2 date := coalesce(p_to, p_from, timezone('Asia/Kolkata', now())::date);
  b text := lower(btrim(coalesce(p_bucket, '')));
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.user_profiles p
    WHERE p.id = auth.uid() AND p.active = true
      AND lower(btrim(p.role)) IN ('admin','manager')
  ) THEN
    RAISE EXCEPTION 'PO summary is available to Admin and Sales Head only';
  END IF;
  IF d2 < d1 THEN
    d2 := d1;
  END IF;
  IF b NOT IN ('total','approved','allocated','loading','delivered','pending',
               'late_approval','late_delivery','urgent') THEN
    RAISE EXCEPTION 'Unknown summary card: %', p_bucket;
  END IF;

  IF b = 'delivered' THEN
    RETURN QUERY
      SELECT ord.*
      FROM public.orders ord
      WHERE ord.id IN (
        SELECT dr.order_id FROM public.lwb_delivery_reports dr
        WHERE dr.delivery_status IN ('DELIVERED','PARTIAL')
          AND timezone('Asia/Kolkata', dr.reported_at)::date BETWEEN d1 AND d2
        UNION
        SELECT m.order_id FROM public.lwb_admin_order_marks m
        WHERE m.kind = 'DELIVERED' AND m.mark_date BETWEEN d1 AND d2)
      ORDER BY ord.order_date DESC, ord.created_at DESC;
    RETURN;
  END IF;

  RETURN QUERY
  WITH
  done AS (
    SELECT x.order_id FROM public.lwb_delivery_reports x
    WHERE x.delivery_status IN ('DELIVERED','PARTIAL')
    UNION
    SELECT m.order_id FROM public.lwb_admin_order_marks m WHERE m.kind = 'DELIVERED'
  ),
  live AS (
    SELECT o.id, o.order_date,
           coalesce(o.priority,'NORMAL') AS prio,
           coalesce(o.created_at, o.order_date::timestamptz) AS taken_at,
           regexp_replace(lower(btrim(coalesce(o.status::text,''))), '[\s-]+', '_', 'g') AS st,
           EXISTS (SELECT 1 FROM done WHERE done.order_id = o.id) AS delivered,
           EXISTS (SELECT 1 FROM public.dispatch_assignments a WHERE a.order_id = o.id) AS allocated,
           public.lwb_is_direct(o.transportation) AS direct
    FROM public.orders o
    WHERE regexp_replace(lower(btrim(coalesce(o.status::text,''))), '[\s-]+', '_', 'g')
          NOT IN ('cancelled','canceled')
  ),
  inrange AS (
    SELECT * FROM live
    WHERE timezone('Asia/Kolkata', live.order_date::timestamptz)::date BETWEEN d1 AND d2
  ),
  pend AS (
    SELECT * FROM live
    WHERE NOT live.delivered AND live.st NOT IN ('delivered','closed','completed')
      AND NOT live.direct  -- direct dispatch POs are not pending godown delivery
  ),
  pick AS (
    SELECT i.id FROM inrange i WHERE b = 'total'
    UNION ALL
    SELECT i.id FROM inrange i WHERE b = 'approved'
      AND i.st NOT IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new')
    UNION ALL
    SELECT i.id FROM inrange i WHERE b = 'allocated'
      AND (i.allocated OR i.st IN ('transport_allocated','allocated','loading','loaded','invoiced','dispatched','delivered'))
    UNION ALL
    SELECT i.id FROM inrange i WHERE b = 'loading'
      AND i.st IN ('loading','loaded','invoiced','dispatched') AND NOT i.delivered AND NOT i.direct
    UNION ALL
    SELECT p.id FROM pend p WHERE b = 'pending'
    UNION ALL
    SELECT p.id FROM pend p WHERE b = 'late_approval'
      AND p.st IN ('','pending','submitted','pending_manager','pending_approval','pending_review','new')
      AND p.taken_at < now() - interval '12 hours'
    UNION ALL
    SELECT p.id FROM pend p WHERE b = 'late_delivery'
      AND p.taken_at < now() - interval '36 hours'
    UNION ALL
    SELECT p.id FROM pend p WHERE b = 'urgent'
      AND p.prio IN ('HIGH','URGENT')
  )
  SELECT ord.*
  FROM public.orders ord
  WHERE ord.id IN (SELECT pick.id FROM pick)
  ORDER BY ord.order_date DESC, ord.created_at DESC;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_stx_daily(p_from date, p_to date)
RETURNS TABLE(day date, inward_cases numeric, loaded_cases numeric, handled_cases numeric,
  damage_cases numeric, leakage_cases numeric, breakage_cases numeric, gasless_cases numeric, expiry_cases numeric, loss_cases numeric,
  destroyed_cases numeric, company_return_cases numeric, back_to_saleable_cases numeric, pending_requests integer,
  audit_status text, audit_skus integer, audit_diff_skus integer, audit_short_cases numeric, audit_excess_cases numeric,
  loss_per_1000 numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  d date; v_from date := coalesce(p_from, public.lwb_stx_today()); v_to date := coalesce(p_to, public.lwb_stx_today());
  v_in numeric; v_out numeric; a record; mv record;
BEGIN
  IF NOT public.lwb_stx_viewer() THEN RAISE EXCEPTION 'Stock reports: Admin, Sales Head, Godown Manager or Accounts only'; END IF;
  IF v_to < v_from THEN RAISE EXCEPTION 'From date is after To date'; END IF;
  IF v_to - v_from > 92 THEN RAISE EXCEPTION 'Choose at most 3 months'; END IF;
  d := v_from;
  WHILE d <= v_to LOOP
    -- Goods inward (live table names; a missing column just leaves the number blank).
    v_in := NULL;
    BEGIN
      EXECUTE 'SELECT coalesce(sum(i.cases::numeric + coalesce(i.pcs,0)::numeric / greatest(coalesce(s.pcs_per_case,1),1)),0)
               FROM public.lwb_goods_inward_items i JOIN public.lwb_goods_inward g ON g.id = i.inward_id
               LEFT JOIN public.sku_master s ON s.id = i.sku_id WHERE g.received_date = $1
                 AND NOT EXISTS (SELECT 1 FROM public.lwb_purchase_stage ps JOIN public.lwb_ecrs_trucks t ON t.id = ps.ecrs_truck_id
                                 WHERE ps.inward_id = g.id AND t.dest = ''DIRECT'')' INTO v_in USING d;
    EXCEPTION WHEN others THEN v_in := NULL;
    END;
    v_out := NULL;
    BEGIN
      EXECUTE 'SELECT coalesce(sum(it.loaded_qty),0)::numeric FROM public.order_items it
               JOIN public.orders o ON o.id = it.order_id
               WHERE lower(coalesce(o.status,'''')) NOT IN (''cancelled'',''canceled'',''rejected'')
                 AND NOT public.lwb_is_direct(o.transportation)
                 AND (SELECT (max(x.loading_completed_at) AT TIME ZONE ''Asia/Kolkata'')::date FROM public.dispatch_assignments x WHERE x.order_id = o.id) = $1'
        INTO v_out USING d;
    EXCEPTION WHEN others THEN v_out := NULL;
    END;
    SELECT
      sum(m.qty_pcs::numeric / m.pcs_per_case) FILTER (WHERE m.from_bucket = 'SALEABLE' AND m.to_bucket = 'DAMAGE') AS dmg,
      sum(m.qty_pcs::numeric / m.pcs_per_case) FILTER (WHERE m.from_bucket = 'SALEABLE' AND m.to_bucket = 'LEAKAGE') AS lkg,
      sum(m.qty_pcs::numeric / m.pcs_per_case) FILTER (WHERE m.from_bucket = 'SALEABLE' AND m.to_bucket = 'BREAKAGE') AS brk,
      sum(m.qty_pcs::numeric / m.pcs_per_case) FILTER (WHERE m.from_bucket = 'SALEABLE' AND m.to_bucket = 'GASLESS') AS gas,
      sum(m.qty_pcs::numeric / m.pcs_per_case) FILTER (WHERE m.from_bucket = 'SALEABLE' AND m.to_bucket = 'EXPIRY') AS exp,
      sum(m.qty_pcs::numeric / m.pcs_per_case) FILTER (WHERE m.from_bucket = 'SALEABLE' AND m.to_bucket = 'LOSS') AS los,
      sum(m.qty_pcs::numeric / m.pcs_per_case) FILTER (WHERE m.to_bucket = 'DESTROYED') AS des,
      sum(m.qty_pcs::numeric / m.pcs_per_case) FILTER (WHERE m.to_bucket = 'COMPANY_RETURN') AS ret,
      sum(m.qty_pcs::numeric / m.pcs_per_case) FILTER (WHERE m.to_bucket = 'SALEABLE') AS back
    INTO mv FROM public.lwb_stock_moves m WHERE m.status = 'APPROVED' AND m.move_date = d;
    SELECT x.status, count(l.id)::integer AS n, count(l.id) FILTER (WHERE l.diff_pcs <> 0)::integer AS bad,
      sum(-l.diff_pcs::numeric / l.pcs_per_case) FILTER (WHERE l.diff_pcs < 0) AS short,
      sum(l.diff_pcs::numeric / l.pcs_per_case) FILTER (WHERE l.diff_pcs > 0) AS excess
    INTO a FROM public.lwb_stock_audits x LEFT JOIN public.lwb_stock_audit_lines l ON l.audit_id = x.id
    WHERE x.audit_date = d GROUP BY x.status;
    day := d; inward_cases := round(v_in,2); loaded_cases := round(v_out,2);
    handled_cases := round(coalesce(v_in,0) + coalesce(v_out,0),2);
    damage_cases := round(coalesce(mv.dmg,0),2); leakage_cases := round(coalesce(mv.lkg,0),2); breakage_cases := round(coalesce(mv.brk,0),2);
    gasless_cases := round(coalesce(mv.gas,0),2); expiry_cases := round(coalesce(mv.exp,0),2); loss_cases := round(coalesce(mv.los,0),2);
    destroyed_cases := round(coalesce(mv.des,0),2); company_return_cases := round(coalesce(mv.ret,0),2); back_to_saleable_cases := round(coalesce(mv.back,0),2);
    pending_requests := (SELECT count(*) FROM public.lwb_stock_moves m WHERE m.status = 'PENDING' AND m.move_date = d)::integer;
    audit_status := a.status; audit_skus := a.n; audit_diff_skus := a.bad;
    audit_short_cases := round(coalesce(a.short,0),2); audit_excess_cases := round(coalesce(a.excess,0),2);
    loss_per_1000 := CASE WHEN coalesce(v_in,0) + coalesce(v_out,0) > 0 THEN round(coalesce(mv.los,0) * 1000 / (coalesce(v_in,0) + coalesce(v_out,0)), 2) END;
    RETURN NEXT;
    d := d + 1;
  END LOOP;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 3. Purchase bill of a DIRECT truck: in and out together, the godown stock does not move.
--    For each SKU of the bill's stock rows (reference 'GIN:<bill>') one minus row 'DDS:<bill>' (PURCHASE_IN, minus qty),
--    so purchase-in nets to 0 in the stock and the ledger. Runs again by itself when the bill, its link or the truck changes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_dd_stock_sync(p_inward uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_direct boolean; v_party text; n int := 0; r record;
BEGIN
  IF p_inward IS NULL THEN RETURN 0; END IF;
  SELECT count(*) > 0, max(coalesce(t.party_name, '')) INTO v_direct, v_party
  FROM public.lwb_purchase_stage ps JOIN public.lwb_ecrs_trucks t ON t.id = ps.ecrs_truck_id
  WHERE ps.inward_id = p_inward AND t.dest = 'DIRECT';
  v_direct := coalesce(v_direct, false);
  FOR r IN
    WITH gin AS (
      SELECT m.warehouse_id, m.sku_id, sum(m.quantity_pcs)::bigint AS pcs, min(m.created_at) AS at
      FROM public.lwb_inventory_movements m
      WHERE m.reference_no = 'GIN:' || p_inward AND m.movement_type = 'PURCHASE_IN' AND m.stock_bucket = 'SALEABLE'
      GROUP BY 1, 2
    ), dds AS (
      SELECT m.warehouse_id, m.sku_id, sum(m.quantity_pcs)::bigint AS pcs
      FROM public.lwb_inventory_movements m
      WHERE m.reference_no = 'DDS:' || p_inward
      GROUP BY 1, 2
    )
    SELECT coalesce(g.warehouse_id, d.warehouse_id) AS wh, coalesce(g.sku_id, d.sku_id) AS sku,
           CASE WHEN NOT v_direct THEN 0
                -- a stock count after this bill already shows the godown as it is: no new minus row
                WHEN coalesce(d.pcs, 0) = 0 AND EXISTS (SELECT 1 FROM public.lwb_inventory_movements c
                       WHERE c.sku_id = g.sku_id AND c.reference_no LIKE 'COUNT-%' AND c.created_at > g.at) THEN 0
                ELSE -coalesce(g.pcs, 0) END AS want,
           coalesce(d.pcs, 0) AS have
    FROM gin g FULL JOIN dds d ON d.warehouse_id = g.warehouse_id AND d.sku_id = g.sku_id
  LOOP
    IF r.want <> r.have THEN
      INSERT INTO public.lwb_inventory_movements(warehouse_id, sku_id, movement_type, stock_bucket, quantity_pcs, reference_no, remarks)
      VALUES (r.wh, r.sku, 'PURCHASE_IN', 'SALEABLE', (r.want - r.have)::integer, 'DDS:' || p_inward,
              left(CASE WHEN r.want <> 0
                        THEN 'Direct dispatch' || coalesce(' to ' || nullif(v_party, ''), '') || ': company truck went to the party, not to the godown'
                        ELSE 'Direct dispatch undone: this purchase is godown stock again' END, 300));
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dd_stock_sync(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_dd_stock_mv_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v text := coalesce(CASE WHEN TG_OP = 'DELETE' THEN OLD.reference_no ELSE NEW.reference_no END, '');
BEGIN
  IF v LIKE 'GIN:%' THEN
    BEGIN PERFORM public.lwb_dd_stock_sync(substr(v, 5)::uuid); EXCEPTION WHEN invalid_text_representation THEN NULL; END;
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dd_stock_mv_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_dd_stock_mv ON public.lwb_inventory_movements;
CREATE TRIGGER lwb_dd_stock_mv AFTER INSERT OR UPDATE OR DELETE ON public.lwb_inventory_movements
  FOR EACH ROW EXECUTE FUNCTION public.lwb_dd_stock_mv_trg();

CREATE OR REPLACE FUNCTION public.lwb_dd_stock_link_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN PERFORM public.lwb_dd_stock_sync(OLD.inward_id); END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN PERFORM public.lwb_dd_stock_sync(NEW.inward_id); END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dd_stock_link_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_dd_stock_link ON public.lwb_purchase_stage;
CREATE TRIGGER lwb_dd_stock_link AFTER INSERT OR DELETE OR UPDATE OF inward_id, ecrs_truck_id ON public.lwb_purchase_stage
  FOR EACH ROW EXECUTE FUNCTION public.lwb_dd_stock_link_trg();

CREATE OR REPLACE FUNCTION public.lwb_dd_stock_truck_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r record;
BEGIN
  IF NEW.dest IS NOT DISTINCT FROM OLD.dest THEN RETURN NULL; END IF;
  FOR r IN SELECT ps.inward_id FROM public.lwb_purchase_stage ps WHERE ps.ecrs_truck_id = NEW.id LOOP
    PERFORM public.lwb_dd_stock_sync(r.inward_id);
  END LOOP;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_dd_stock_truck_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_dd_stock_truck ON public.lwb_ecrs_trucks;
CREATE TRIGGER lwb_dd_stock_truck AFTER UPDATE OF dest ON public.lwb_ecrs_trucks
  FOR EACH ROW EXECUTE FUNCTION public.lwb_dd_stock_truck_trg();

-- ---------------------------------------------------------------------------
-- 4. ECRS day list: a final below the company's suggestion needs a reason.
--    Line = {sku_id, name, cs, sug, why, ...}; a line without sug (older lists) is not checked.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_ecrs_day_reason_trg()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $fn$
DECLARE l jsonb;
BEGIN
  IF jsonb_typeof(NEW.lines) <> 'array' THEN RETURN NEW; END IF;
  FOR l IN SELECT e FROM jsonb_array_elements(NEW.lines) e LOOP
    IF nullif(l->>'sug', '') IS NOT NULL
       AND coalesce(nullif(l->>'cs', '')::numeric, 0) < nullif(l->>'sug', '')::numeric
       AND btrim(coalesce(l->>'why', '')) = '' THEN
      RAISE EXCEPTION 'REASON_NEEDED: % is less than the company list (% → %). Write why.',
        coalesce(l->>'name', 'SKU'), l->>'sug', coalesce(nullif(l->>'cs', ''), '0');
    END IF;
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN invalid_text_representation THEN RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_ecrs_day_reason ON public.lwb_ecrs_days;
CREATE TRIGGER lwb_ecrs_day_reason BEFORE INSERT OR UPDATE OF lines ON public.lwb_ecrs_days
  FOR EACH ROW EXECUTE FUNCTION public.lwb_ecrs_day_reason_trg();

-- ---------------------------------------------------------------------------
-- 5. ECRS truck: Godown or Direct party (with the party's direct dispatch PO)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_ecrs_truck_label(p_truck bigint)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT to_char(t.day, 'DD/MM') || ' Order ' ||
         (SELECT count(*) FROM public.lwb_ecrs_trucks x WHERE x.day = t.day AND x.id <= t.id)
  FROM public.lwb_ecrs_trucks t WHERE t.id = p_truck;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_truck_label(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_ecrs_truck_label(bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_ecrs_truck_dest(p_truck bigint, p_dest text, p_order uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  t public.lwb_ecrs_trucks; o record; v_dest text := upper(btrim(coalesce(p_dest, ''))); v_co text; v_other bigint;
BEGIN
  IF coalesce(public.lwb_pst_role(), '') NOT IN ('admin','manager') THEN
    RAISE EXCEPTION 'Only Admin or Sales Head can set where the truck goes';
  END IF;
  IF v_dest NOT IN ('GODOWN','DIRECT') THEN RAISE EXCEPTION 'Pick Godown or Direct party'; END IF;
  SELECT * INTO t FROM public.lwb_ecrs_trucks WHERE id = p_truck FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ECRS order not found'; END IF;
  IF t.confirm_at IS NOT NULL AND (t.dest IS DISTINCT FROM v_dest OR t.order_id IS DISTINCT FROM p_order) THEN
    RAISE EXCEPTION 'This truck is already confirmed. Godown / party cannot change now.';
  END IF;
  IF v_dest = 'GODOWN' THEN
    UPDATE public.lwb_ecrs_trucks SET dest = 'GODOWN', order_id = NULL, party_name = NULL, updated_at = now() WHERE id = p_truck;
    UPDATE public.lwb_direct_vehicle SET truck_id = NULL, truck_label = NULL, updated_at = now()
     WHERE order_id = t.order_id AND truck_id = p_truck;
    RETURN jsonb_build_object('id', p_truck, 'dest', 'GODOWN');
  END IF;
  IF p_order IS NULL THEN RAISE EXCEPTION 'Pick the party''s Direct dispatch PO'; END IF;
  SELECT x.id, x.order_no, x.customer_name, x.transportation, x.status INTO o FROM public.orders x WHERE x.id = p_order;
  IF o.id IS NULL THEN RAISE EXCEPTION 'PO not found'; END IF;
  IF NOT public.lwb_is_direct(o.transportation) THEN RAISE EXCEPTION 'PO % is not a Direct dispatch PO', o.order_no; END IF;
  IF lower(btrim(coalesce(o.status::text, ''))) IN ('cancelled','canceled','rejected','draft','deleted') THEN
    RAISE EXCEPTION 'PO % is %', o.order_no, o.status;
  END IF;
  -- Coca-Cola only for now (Mohit): Rajnigandha has its own way, told later.
  BEGIN
    SELECT c.name INTO v_co FROM public.lwb_companies c WHERE c.id = public.lwb_order_company(p_order);
  EXCEPTION WHEN others THEN v_co := NULL;
  END;
  IF v_co IS NOT NULL AND v_co !~* 'coca' THEN RAISE EXCEPTION 'Direct dispatch is for Coca-Cola POs only (this PO is %)', v_co; END IF;
  SELECT x.id INTO v_other FROM public.lwb_ecrs_trucks x WHERE x.order_id = p_order AND x.id <> p_truck LIMIT 1;
  IF v_other IS NOT NULL THEN
    RAISE EXCEPTION 'PO % is already on truck %', o.order_no, public.lwb_ecrs_truck_label(v_other);
  END IF;
  UPDATE public.lwb_ecrs_trucks SET dest = 'DIRECT', order_id = p_order, party_name = o.customer_name, updated_at = now()
   WHERE id = p_truck;
  INSERT INTO public.lwb_direct_vehicle(order_id, truck_id, truck_label, updated_at, updated_by)
  VALUES (p_order, p_truck, public.lwb_ecrs_truck_label(p_truck), now(), auth.uid())
  ON CONFLICT (order_id) DO UPDATE SET truck_id = EXCLUDED.truck_id, truck_label = EXCLUDED.truck_label,
    updated_at = now(), updated_by = auth.uid();
  RETURN jsonb_build_object('id', p_truck, 'dest', 'DIRECT', 'order_no', o.order_no, 'party', o.customer_name);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_truck_dest(bigint, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_ecrs_truck_dest(bigint, text, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Confirm what the company loaded (the 10 AM task). Same as "Company dispatched" + pallets / sheets.
--    DIRECT truck: party PO cut to what came, pallets / sheets: company -> party "to return".
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_ecrs_confirm(p_truck bigint, p_vehicle text, p_invoice text, p_invoice_date date,
  p_rows jsonb, p_pallets integer DEFAULT NULL, p_sheets integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  t public.lwb_ecrs_trucks; o record; it record;
  v_name text; v_pal int; v_sht int;
  v_left jsonb := '{}'::jsonb; v_lines jsonb := '[]'::jsonb; v_amt numeric := 0; v_cs numeric := 0; v_po numeric := 0;
  v_got numeric; v_date date; v_mobile text; v_in uuid; v_out uuid; v_lbl text; v_no text; v_party text;
BEGIN
  PERFORM public.lwb_ecrs_dispatch(p_truck, p_vehicle, p_invoice, p_invoice_date, p_rows);  -- role check + transit
  SELECT * INTO t FROM public.lwb_ecrs_trucks WHERE id = p_truck FOR UPDATE;
  -- no pallets / sheets sent (Purchase Register popup): keep what the truck has
  v_pal := greatest(coalesce(p_pallets, CASE WHEN p_sheets IS NULL THEN t.pallets END, 0), 0);
  v_sht := greatest(coalesce(p_sheets, CASE WHEN p_pallets IS NULL THEN t.sheets END, 0), 0);
  SELECT coalesce(nullif(btrim(p.full_name), ''), 'Staff') INTO v_name FROM public.user_profiles p WHERE p.id = auth.uid();
  UPDATE public.lwb_ecrs_trucks SET confirm_at = now(), confirm_by = auth.uid(), confirm_name = v_name,
    pallets = CASE WHEN t.dest = 'DIRECT' THEN v_pal END, sheets = CASE WHEN t.dest = 'DIRECT' THEN v_sht END, updated_at = now()
   WHERE id = p_truck;
  v_lbl := public.lwb_ecrs_truck_label(p_truck);

  IF t.dest = 'DIRECT' AND t.order_id IS NOT NULL THEN
    SELECT x.id, x.order_no, x.customer_name INTO o FROM public.orders x WHERE x.id = t.order_id;
    v_no := o.order_no; v_party := o.customer_name;
    -- confirmed cases per SKU
    SELECT coalesce(jsonb_object_agg(k, q), '{}'::jsonb) INTO v_left FROM (
      SELECT r->>'sku_id' AS k, sum(greatest(coalesce(nullif(r->>'cs', '')::numeric, 0), 0)) AS q
      FROM jsonb_array_elements(t.sent_rows) r WHERE coalesce(r->>'sku_id', '') <> '' GROUP BY 1) z;
    -- PO lines: final = what came, never more than the PO (the godown never fills the gap)
    FOR it IN
      SELECT i.id, i.sku_name, coalesce(i.approved_qty, i.ordered_qty, 0) AS q, coalesce(i.rate, 0) AS rate,
        (SELECT x.id FROM public.sku_master x
          WHERE upper(btrim(x.sku_name)) = upper(btrim(coalesce(i.sku_name, ''))) OR x.id = public.lwb_sku_id_of(i.sku_name)
          ORDER BY (upper(btrim(x.sku_name)) = upper(btrim(coalesce(i.sku_name, '')))) DESC, coalesce(x.is_active, true) DESC
          LIMIT 1) AS sku
      FROM public.order_items i WHERE i.order_id = t.order_id ORDER BY i.created_at, i.id
    LOOP
      v_got := least(it.q, coalesce((v_left->>(it.sku::text))::numeric, 0));
      IF it.sku IS NOT NULL THEN v_left := v_left || jsonb_build_object(it.sku::text, coalesce((v_left->>(it.sku::text))::numeric, 0) - v_got); END IF;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('item_id', it.id, 'cs', v_got));
      v_amt := v_amt + v_got * it.rate; v_cs := v_cs + v_got; v_po := v_po + it.q;
    END LOOP;
    INSERT INTO public.lwb_direct_vehicle(order_id, truck_id, truck_label, final_lines, final_amount, final_cases, final_at, note, updated_at, updated_by, updated_by_name)
    VALUES (t.order_id, p_truck, v_lbl, v_lines, round(v_amt, 2), v_cs, now(),
            CASE WHEN v_cs < v_po THEN 'Company sent ' || trim_scale(v_cs) || ' of ' || trim_scale(v_po) || ' cs (ECRS confirm)' END, now(), auth.uid(), v_name)
    ON CONFLICT (order_id) DO UPDATE SET truck_id = EXCLUDED.truck_id, truck_label = EXCLUDED.truck_label,
      final_lines = EXCLUDED.final_lines, final_amount = EXCLUDED.final_amount, final_cases = EXCLUDED.final_cases,
      final_at = now(), note = coalesce(EXCLUDED.note, public.lwb_direct_vehicle.note),
      updated_at = now(), updated_by = auth.uid(), updated_by_name = v_name;

    -- Pallets / sheets: received from the company and given to the party on the same truck.
    v_date := coalesce(p_invoice_date, public.lwb_task_today());
    IF v_pal + v_sht > 0 THEN
      IF t.sp_in_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.lwb_sp_entries e WHERE e.id = t.sp_in_id) THEN
        UPDATE public.lwb_sp_entries SET pallets = v_pal, sheets = v_sht, entry_date = v_date,
          ref_no = nullif(btrim(coalesce(p_invoice, '')), ''), vehicle_no = upper(nullif(btrim(coalesce(p_vehicle, '')), ''))
         WHERE id = t.sp_in_id;
        v_in := t.sp_in_id;
      ELSIF public.lwb_sp_inv_key(p_invoice) IS NULL OR NOT EXISTS (
          SELECT 1 FROM public.lwb_sp_entries e WHERE e.entry_type = 'COMPANY_IN' AND public.lwb_sp_inv_key(e.ref_no) = public.lwb_sp_inv_key(p_invoice)) THEN
        INSERT INTO public.lwb_sp_entries(entry_date, entry_type, pallets, sheets, ref_no, vehicle_no, note, source, created_by)
        VALUES (v_date, 'COMPANY_IN', v_pal, v_sht, nullif(btrim(coalesce(p_invoice, '')), ''), upper(nullif(btrim(coalesce(p_vehicle, '')), '')),
                left('ECRS ' || v_lbl || ' · direct dispatch to ' || coalesce(o.customer_name, ''), 300), 'ECRS_DIRECT', auth.uid())
        RETURNING id INTO v_in;
      END IF;  -- else: this invoice is already in the ledger (typed by hand): keep that one
      IF t.sp_out_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.lwb_sp_entries e WHERE e.id = t.sp_out_id) THEN
        UPDATE public.lwb_sp_entries SET pallets = v_pal, sheets = v_sht, entry_date = v_date, party_name = o.customer_name, order_id = t.order_id,
          ref_no = nullif(btrim(coalesce(p_invoice, '')), ''), vehicle_no = upper(nullif(btrim(coalesce(p_vehicle, '')), ''))
         WHERE id = t.sp_out_id;
        v_out := t.sp_out_id;
      ELSE
        INSERT INTO public.lwb_sp_entries(entry_date, entry_type, party_name, pallets, sheets, order_id, ref_no, vehicle_no, note, source, created_by)
        VALUES (v_date, 'PARTY_OUT', o.customer_name, v_pal, v_sht, t.order_id, nullif(btrim(coalesce(p_invoice, '')), ''),
                upper(nullif(btrim(coalesce(p_vehicle, '')), '')), left('ECRS ' || v_lbl || ' · direct dispatch, came on the company truck', 300),
                'ECRS_DIRECT', auth.uid())
        RETURNING id INTO v_out;
      END IF;
    ELSE
      DELETE FROM public.lwb_sp_entries WHERE id IN (t.sp_in_id, t.sp_out_id) AND source = 'ECRS_DIRECT';
    END IF;
    UPDATE public.lwb_ecrs_trucks SET sp_in_id = v_in, sp_out_id = v_out WHERE id = p_truck;

    SELECT nullif(regexp_replace(coalesce(c.mobile, ''), '\D', '', 'g'), '') INTO v_mobile
    FROM public.lwb_customer_master c
    WHERE upper(btrim(c.customer_name)) = upper(btrim(coalesce(o.customer_name, ''))) AND c.merged_into IS NULL
    ORDER BY coalesce(c.is_active, true) DESC LIMIT 1;
  END IF;

  BEGIN PERFORM public.lwb_task_ecrs_confirm_sync(); EXCEPTION WHEN others THEN NULL; END;
  RETURN jsonb_build_object('id', p_truck, 'label', v_lbl, 'dest', t.dest, 'order_no', v_no, 'party', v_party,
    'mobile', v_mobile, 'final_cases', v_cs, 'po_cases', v_po, 'pallets', v_pal, 'sheets', v_sht,
    'vehicle', upper(nullif(btrim(coalesce(p_vehicle, '')), '')), 'invoice', nullif(btrim(coalesce(p_invoice, '')), ''));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_confirm(bigint, text, text, date, jsonb, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_ecrs_confirm(bigint, text, text, date, jsonb, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Who confirms: Sales Head, else Admin (no PagarGuru punch / PagarGuru not working / Admin says absent)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_ecrs_admin()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT p.id FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_admin() FROM PUBLIC, anon, authenticated;

-- Sales Head for a truck: the one Admin chose, else the Sales Head who made the truck, else the one who makes ECRS trucks.
CREATE OR REPLACE FUNCTION public.lwb_ecrs_head(p_truck bigint DEFAULT NULL)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(
    (SELECT c.head FROM public.lwb_ecrs_confirm_cfg c JOIN public.user_profiles p ON p.id = c.head
      WHERE p.active AND lower(btrim(p.role)) = 'manager'),
    (SELECT t.created_by FROM public.lwb_ecrs_trucks t JOIN public.user_profiles p ON p.id = t.created_by
      WHERE t.id = p_truck AND p.active AND lower(btrim(p.role)) = 'manager'),
    (SELECT t.created_by FROM public.lwb_ecrs_trucks t JOIN public.user_profiles p ON p.id = t.created_by
      WHERE p.active AND lower(btrim(p.role)) = 'manager' ORDER BY t.id DESC LIMIT 1),
    (SELECT p.id FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'manager' ORDER BY p.full_name LIMIT 1));
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_head(bigint) FROM PUBLIC, anon, authenticated;

-- PagarGuru employee code of a login: staff row linked to the login, else same name / mobile in PagarGuru.
CREATE OR REPLACE FUNCTION public.lwb_ecrs_pg_code(p_user uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v text; u record;
BEGIN
  IF p_user IS NULL THEN RETURN NULL; END IF;
  BEGIN
    SELECT public.lwb_pg_code_of(s.id) INTO v FROM public.lwb_acc_staff s WHERE s.user_id = p_user ORDER BY s.active DESC NULLS LAST, s.id LIMIT 1;
  EXCEPTION WHEN others THEN v := NULL;
  END;
  IF v IS NOT NULL THEN RETURN v; END IF;
  SELECT p.full_name, regexp_replace(coalesce(p.mobile, ''), '\D', '', 'g') AS mob INTO u FROM public.user_profiles p WHERE p.id = p_user;
  SELECT e.employee_code INTO v FROM public.lwb_pg_employee e
   WHERE upper(btrim(e.employee_name)) = upper(btrim(coalesce(u.full_name, '')))
      OR (length(u.mob) >= 10 AND right(regexp_replace(coalesce(e.mobile, ''), '\D', '', 'g'), 10) = right(u.mob, 10))
   ORDER BY (upper(btrim(e.employee_name)) = upper(btrim(coalesce(u.full_name, '')))) DESC LIMIT 1;
  RETURN v;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_pg_code(uuid) FROM PUBLIC, anon, authenticated;

-- {owner, head, admin, why, mode, pg_ok, pg_code, in_time}
--   why: ADMIN_ABSENT / ADMIN_PRESENT (Admin set it today), PG_DOWN (no punch of anyone today = PagarGuru not working),
--        NO_PUNCH (Sales Head has no punch today), NO_PG_LINK (Sales Head not in PagarGuru: cannot check), PRESENT, NO_HEAD
CREATE OR REPLACE FUNCTION public.lwb_ecrs_confirm_who(p_head uuid, p_day date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_admin uuid := public.lwb_ecrs_admin(); v_mode text; v_pg boolean; v_code text; v_in timestamp; v_why text;
BEGIN
  SELECT d.mode INTO v_mode FROM public.lwb_ecrs_confirm_day d WHERE d.day = p_day;
  v_mode := coalesce(v_mode, 'AUTO');
  v_pg := EXISTS (SELECT 1 FROM public.lwb_pg_attendance a WHERE a.att_date = p_day AND a.in_time IS NOT NULL);
  v_code := public.lwb_ecrs_pg_code(p_head);
  IF v_code IS NOT NULL THEN
    SELECT min(a.in_time) INTO v_in FROM public.lwb_pg_attendance a WHERE a.empl_code = v_code AND a.att_date = p_day AND a.in_time IS NOT NULL;
  END IF;
  v_why := CASE WHEN p_head IS NULL THEN 'NO_HEAD'
                WHEN v_mode = 'ABSENT' THEN 'ADMIN_ABSENT'
                WHEN v_mode = 'PRESENT' THEN 'ADMIN_PRESENT'
                WHEN NOT v_pg THEN 'PG_DOWN'
                WHEN v_code IS NULL THEN 'NO_PG_LINK'
                WHEN v_in IS NULL THEN 'NO_PUNCH'
                ELSE 'PRESENT' END;
  RETURN jsonb_build_object(
    'owner', CASE WHEN v_why IN ('NO_HEAD','ADMIN_ABSENT','PG_DOWN','NO_PUNCH') THEN v_admin ELSE p_head END,
    'head', p_head, 'admin', v_admin, 'why', v_why, 'mode', v_mode, 'pg_ok', v_pg, 'pg_code', v_code, 'in_time', v_in);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_confirm_who(uuid, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_ecrs_why_text(p_why text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT CASE p_why
    WHEN 'ADMIN_ABSENT' THEN 'Admin marked the Sales Head absent today.'
    WHEN 'PG_DOWN' THEN 'PagarGuru has no punch of anyone today (not working), so it came to Admin.'
    WHEN 'NO_PUNCH' THEN 'The Sales Head has no PagarGuru punch today, so it came to Admin.'
    WHEN 'NO_HEAD' THEN 'No active Sales Head login.'
    ELSE '' END;
$fn$;

-- The task job: one task per ECRS truck of yesterday or before that the company dispatch is not confirmed (from 10:00).
CREATE OR REPLACE FUNCTION public.lwb_task_ecrs_confirm_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_today date := public.lwb_task_today();
  v_time time := (now() AT TIME ZONE 'Asia/Kolkata')::time;
  v_since date; v_admin uuid := public.lwb_ecrs_admin();
  v_out jsonb := '{}'::jsonb; t record; w jsonb; v_owner uuid; v_key text; v_res text; k2 record; v_steps jsonb; v_late int;
BEGIN
  SELECT c.since INTO v_since FROM public.lwb_ecrs_confirm_cfg c WHERE c.id;
  CREATE TEMP TABLE IF NOT EXISTS lwb_ecrs_cf (id bigint, owner uuid, txt text, why text);
  DELETE FROM pg_temp.lwb_ecrs_cf WHERE true;
  IF v_time >= time '10:00' THEN
    FOR t IN
      SELECT x.id, x.day, x.dest, x.party_name, public.lwb_ecrs_truck_label(x.id) AS lbl,
             (SELECT coalesce(sum(nullif(r->>'pal', '')::numeric), 0) FROM jsonb_array_elements(coalesce(x.rows, '[]'::jsonb)) r) AS pal
      FROM public.lwb_ecrs_trucks x
      WHERE x.day < v_today AND x.day >= greatest(coalesce(v_since, v_today), v_today - 7)
        AND x.dispatched_at IS NULL AND x.closed_at IS NULL
      ORDER BY x.day, x.id
    LOOP
      w := public.lwb_ecrs_confirm_who(public.lwb_ecrs_head(t.id), v_today);
      v_owner := nullif(w->>'owner', '')::uuid;
      IF v_owner IS NULL THEN CONTINUE; END IF;
      v_key := 'ECRS_CONFIRM:' || t.id;
      INSERT INTO pg_temp.lwb_ecrs_cf VALUES (t.id, v_owner,
        left(t.lbl || ' · ' || CASE WHEN t.dest = 'DIRECT' THEN 'Direct: ' || coalesce(t.party_name, '?') ELSE 'Godown' END || ' · ' || t.pal || ' pallet', 150),
        w->>'why');
      v_res := public.lwb_task_auto_put(v_key, v_owner,
        '🚚 Confirm company loading: ' || t.lbl || ' · ' || CASE WHEN t.dest = 'DIRECT' THEN coalesce(t.party_name, 'Direct party') ELSE 'Godown' END,
        'Open ECRS › this truck › Company loaded. Type the vehicle / invoice and the cases the company really loaded'
          || CASE WHEN t.dest = 'DIRECT' THEN ', and the pallets / sheets on the truck. The party''s direct PO becomes what came (the godown never fills the gap).' ELSE '.' END
          || ' Only the confirmed cases go on the way. ' || public.lwb_ecrs_why_text(w->>'why'),
        v_today, 'ecrs.html?day=' || t.day || '&truck=' || t.id, jsonb_build_object('truck', t.id, 'day', t.day, 'why', w->>'why'), NULL, true);
      v_out := jsonb_set(v_out, ARRAY[v_res], to_jsonb(coalesce((v_out->>v_res)::int, 0) + 1));
      -- moved to someone else (Admin <-> Sales Head): the old one is closed
      FOR k2 IN SELECT k.assigned_to FROM public.lwb_tasks k WHERE k.auto_key = v_key AND k.status IN ('OPEN','IN_PROGRESS') AND k.assigned_to <> v_owner LOOP
        PERFORM public.lwb_task_auto_put(v_key, k2.assigned_to, NULL, NULL, NULL, NULL, NULL, NULL, false);
      END LOOP;
    END LOOP;
  END IF;
  -- confirmed / not coming / too old: done by itself
  FOR k2 IN SELECT k.auto_key, k.assigned_to FROM public.lwb_tasks k
           WHERE k.auto_key LIKE 'ECRS\_CONFIRM:%' AND k.status IN ('OPEN','IN_PROGRESS')
             AND NOT EXISTS (SELECT 1 FROM pg_temp.lwb_ecrs_cf c WHERE 'ECRS_CONFIRM:' || c.id = k.auto_key)
             AND (v_time >= time '10:00' OR EXISTS (SELECT 1 FROM public.lwb_ecrs_trucks e
                    WHERE 'ECRS_CONFIRM:' || e.id = k.auto_key AND (e.dispatched_at IS NOT NULL OR e.closed_at IS NOT NULL)))
  LOOP
    PERFORM public.lwb_task_auto_put(k2.auto_key, k2.assigned_to, NULL, NULL, NULL, NULL, NULL, NULL, false);
  END LOOP;
  -- 12:00 and still not confirmed by the Sales Head: Admin gets one list
  SELECT count(*) INTO v_late FROM pg_temp.lwb_ecrs_cf c WHERE c.owner IS DISTINCT FROM v_admin;
  IF v_admin IS NOT NULL AND v_time >= time '12:00' AND v_late > 0 THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('t', c.txt, 'd', false) ORDER BY c.id), '[]'::jsonb) INTO v_steps
    FROM (SELECT * FROM pg_temp.lwb_ecrs_cf WHERE owner IS DISTINCT FROM v_admin ORDER BY id LIMIT 30) c;
    PERFORM public.lwb_task_auto_put('ECRS_CONFIRM_LATE', v_admin, '⏰ ECRS loading not confirmed by 12: ' || v_late || ' truck',
      'The Sales Head has not confirmed what the company loaded on these trucks. Ask him, or open ECRS › the truck › Company loaded. Closes by itself when all are confirmed.',
      v_today, 'ecrs.html', jsonb_build_object('trucks', v_late), v_steps, true);
  ELSIF v_late = 0 AND v_admin IS NOT NULL THEN
    PERFORM public.lwb_task_auto_put('ECRS_CONFIRM_LATE', v_admin, NULL, NULL, NULL, NULL, NULL, NULL, false);
  END IF;
  RETURN v_out || jsonb_build_object('trucks', (SELECT count(*) FROM pg_temp.lwb_ecrs_cf), 'late', v_late);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_task_ecrs_confirm_sync() FROM PUBLIC, anon, authenticated;

-- ECRS page: who gets today's confirm task and why (Admin / Sales Head).
CREATE OR REPLACE FUNCTION public.lwb_ecrs_confirm_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_head uuid; w jsonb; v_today date := public.lwb_task_today();
BEGIN
  IF coalesce(public.lwb_pst_role(), '') NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Only Admin or Sales Head'; END IF;
  v_head := public.lwb_ecrs_head(NULL);
  w := public.lwb_ecrs_confirm_who(v_head, v_today);
  RETURN w || jsonb_build_object(
    'day', v_today, 'is_admin', public.lwb_pst_role() = 'admin',
    'head_name', (SELECT p.full_name FROM public.user_profiles p WHERE p.id = v_head),
    'owner_name', (SELECT p.full_name FROM public.user_profiles p WHERE p.id = nullif(w->>'owner', '')::uuid),
    'head_fixed', (SELECT c.head IS NOT NULL FROM public.lwb_ecrs_confirm_cfg c WHERE c.id),
    'heads', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) ORDER BY p.full_name), '[]'::jsonb)
              FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'manager'),
    'why_text', public.lwb_ecrs_why_text(w->>'why'));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_confirm_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_ecrs_confirm_state() TO authenticated;

-- Admin only: today AUTO (PagarGuru) / ABSENT (tasks to Admin) / PRESENT (tasks to the Sales Head); optional fixed Sales Head.
CREATE OR REPLACE FUNCTION public.lwb_ecrs_confirm_set(p_mode text, p_head uuid DEFAULT NULL, p_set_head boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_mode text := upper(btrim(coalesce(p_mode, 'AUTO')));
BEGIN
  IF coalesce(public.lwb_pst_role(), '') <> 'admin' THEN RAISE EXCEPTION 'Only Admin can change this'; END IF;
  IF v_mode NOT IN ('AUTO','ABSENT','PRESENT') THEN RAISE EXCEPTION 'Pick Auto, Absent or Present'; END IF;
  IF p_set_head THEN
    IF p_head IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_head AND p.active AND lower(btrim(p.role)) = 'manager') THEN
      RAISE EXCEPTION 'Pick an active Sales Head login';
    END IF;
    UPDATE public.lwb_ecrs_confirm_cfg SET head = p_head, updated_at = now(), updated_by = auth.uid() WHERE id;
  END IF;
  INSERT INTO public.lwb_ecrs_confirm_day(day, mode, set_by, set_at) VALUES (public.lwb_task_today(), v_mode, auth.uid(), now())
  ON CONFLICT (day) DO UPDATE SET mode = EXCLUDED.mode, set_by = EXCLUDED.set_by, set_at = now();
  BEGIN PERFORM public.lwb_task_ecrs_confirm_sync(); EXCEPTION WHEN others THEN NULL; END;
  RETURN public.lwb_ecrs_confirm_state();
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_ecrs_confirm_set(text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_ecrs_confirm_set(text, uuid, boolean) TO authenticated;

-- The 10-minute task job gets the ECRS confirm tasks too.
CREATE OR REPLACE FUNCTION public.lwb_task_auto_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE a jsonb; b jsonb; c jsonb; d jsonb;
BEGIN
  BEGIN a := public.lwb_task_appr_sync(); EXCEPTION WHEN others THEN a := jsonb_build_object('error', SQLERRM); END;
  BEGIN b := public.lwb_task_os_sync(); EXCEPTION WHEN others THEN b := jsonb_build_object('error', SQLERRM); END;
  BEGIN c := public.lwb_task_pcheck_sync(); EXCEPTION WHEN others THEN c := jsonb_build_object('error', SQLERRM); END;
  BEGIN d := public.lwb_task_ecrs_confirm_sync(); EXCEPTION WHEN others THEN d := jsonb_build_object('error', SQLERRM); END;
  INSERT INTO public.lwb_task_auto_run(id, last_at, last_result)
  VALUES (1, now(), jsonb_build_object('approvals', a, 'outstanding', b, 'purchase_check', c, 'ecrs_confirm', d))
  ON CONFLICT (id) DO UPDATE SET last_at = now(), last_result = EXCLUDED.last_result;
  RETURN jsonb_build_object('approvals', a, 'outstanding', b, 'purchase_check', c, 'ecrs_confirm', d);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_task_auto_sync() FROM PUBLIC, anon, authenticated;

-- PagarGuru attendance also at 9:55 IST, so the 10:00 check sees this morning's punches.
DO $do$
DECLARE v_cmd text;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN RETURN; END IF;
  SELECT j.command INTO v_cmd FROM cron.job j WHERE j.jobname = 'lwb-pg-attendance';
  IF v_cmd IS NOT NULL AND NOT EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = 'lwb-pg-attendance-early') THEN
    PERFORM cron.schedule('lwb-pg-attendance-early', '25 4 * * *', v_cmd);
  END IF;
EXCEPTION WHEN others THEN RAISE NOTICE 'PagarGuru 9:55 run not added: %', SQLERRM;
END $do$;

-- ---------------------------------------------------------------------------
-- 8. Party rate offer channel: Any / Godown / Direct dispatch.
--    The PO's channel = Direct when its transport is Direct dispatch, else Godown. Order: the party's own rate for this
--    channel, then its "Any" rate; no offer = the grade rate (unchanged).
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.lwb_party_offer_rates(text, uuid);
DROP FUNCTION IF EXISTS public.lwb_party_offer_rate_rows(text, uuid);
CREATE OR REPLACE FUNCTION public.lwb_party_offer_rate_rows(p_party text, p_order uuid DEFAULT NULL, p_channel text DEFAULT NULL)
RETURNS TABLE(sku_key text, item text, rate numeric, offer_id bigint, offer_no text, offer_type text, valid_to date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH ch AS (
    SELECT coalesce(upper(nullif(btrim(p_channel), '')),
                    (SELECT CASE WHEN public.lwb_is_direct(x.transportation) THEN 'DIRECT' ELSE 'GODOWN' END
                       FROM public.orders x WHERE x.id = p_order),
                    'GODOWN') AS v
  )
  SELECT DISTINCT ON (s.sku_key) s.sku_key, s.item, s.rate, s.offer_id, s.offer_no, s.offer_type, s.valid_to
  FROM (
    SELECT k.sku_key, l.item, l.rate, o.id AS offer_id, o.offer_no, o.offer_type, o.valid_to, o.offer_date,
           coalesce(o.channel, 'ANY') <> 'ANY' AS own_channel
    FROM public.lwb_party_rate_offers o
    JOIN public.lwb_party_rate_offer_lines l ON l.offer_id = o.id
    CROSS JOIN ch
    CROSS JOIN LATERAL (
      SELECT l.item_key AS sku_key
      UNION
      SELECT ps.sku_key FROM public.lwb_rate_pack_skus ps JOIN public.lwb_rate_packs pk ON pk.id = ps.pack_id
       WHERE public.lwb_party_rate_key(pk.pack_name) = l.item_key AND pk.active IS NOT FALSE
    ) k
    WHERE o.party_key = public.lwb_party_rate_key(p_party) AND btrim(coalesce(p_party, '')) <> ''
      AND o.status = 'ACTIVE'
      AND coalesce(o.channel, 'ANY') IN ('ANY', ch.v)
      AND o.valid_from <= public.lwb_party_rate_today()
      AND (o.offer_type <> 'DATED' OR o.valid_to >= public.lwb_party_rate_today())
      AND (o.offer_type <> 'ONE_TIME' OR o.used_order_id IS NULL OR o.used_order_id = p_order
           OR NOT EXISTS (SELECT 1 FROM public.orders x WHERE x.id = o.used_order_id))
  ) s
  ORDER BY s.sku_key, s.own_channel DESC, s.offer_date DESC, s.offer_id DESC
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_offer_rate_rows(text, uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_offer_rates(p_customer text, p_order uuid DEFAULT NULL, p_channel text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Login needed.'; END IF;
  RETURN jsonb_build_object('can_change', public.lwb_rate_editor(), 'rates', coalesce((
    SELECT jsonb_agg(jsonb_build_object('sku_key', r.sku_key, 'item', r.item, 'rate', r.rate, 'offer_no', r.offer_no,
                                        'offer_type', r.offer_type, 'valid_to', r.valid_to) ORDER BY r.sku_key)
    FROM public.lwb_party_offer_rate_rows(p_customer, p_order, p_channel) r), '[]'::jsonb));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_offer_rates(text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_offer_rates(text, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_rate_offer_channels(p_ids bigint[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can see party rates.'; END IF;
  RETURN coalesce((SELECT jsonb_object_agg(o.id::text, coalesce(o.channel, 'ANY')) FROM public.lwb_party_rate_offers o
                   WHERE o.id = ANY (coalesce(p_ids, '{}'::bigint[]))), '{}'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_rate_offer_channels(bigint[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_rate_offer_channels(bigint[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_rate_offer_channel_set(p_offer bigint, p_channel text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v text := upper(btrim(coalesce(p_channel, 'ANY')));
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can change party rates.'; END IF;
  IF v NOT IN ('ANY','GODOWN','DIRECT') THEN RAISE EXCEPTION 'Pick Any, Godown or Direct dispatch'; END IF;
  UPDATE public.lwb_party_rate_offers SET channel = v WHERE id = p_offer;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer not found'; END IF;
  RETURN v;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_rate_offer_channel_set(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_rate_offer_channel_set(bigint, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 9. Return letter printed (Returned to Company) -> task: upload the page signed by the driver.
--    Goes to the Sales Head (Admin when there is none). The photo on the task is kept on the return entry.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_sp_signed_task_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_to uuid; v_key text;
BEGIN
  IF NEW.entry_type <> 'COMPANY_OUT' OR NEW.signed_path IS NOT NULL THEN RETURN NEW; END IF;
  v_to := coalesce(public.lwb_ecrs_head(NULL), public.lwb_ecrs_admin());
  IF v_to IS NULL THEN RETURN NEW; END IF;
  v_key := 'SP_SIGNED:' || NEW.id;
  BEGIN
    PERFORM public.lwb_task_auto_put(v_key, v_to,
      '📄 Upload signed pallet return page · ' || to_char(NEW.entry_date, 'DD/MM') || coalesce(' · ' || nullif(btrim(NEW.vehicle_no), ''), ''),
      'Pallet / sheet return letter printed: ' || NEW.pallets || ' pallets, ' || NEW.sheets || ' sheets'
        || coalesce(', vehicle ' || nullif(btrim(NEW.vehicle_no), ''), '') || coalesce(', LR ' || nullif(btrim(NEW.ref_no), ''), '')
        || '. Add a photo of the letterhead page signed by the driver (he loaded these pallets / sheets). The task needs the photo to close.',
      public.lwb_task_today(), 'sheet-pallet.html#letter', jsonb_build_object('sp_entry', NEW.id), NULL, true);
    UPDATE public.lwb_tasks SET proof = 'PHOTO' WHERE auto_key = v_key AND status IN ('OPEN','IN_PROGRESS') RETURNING id INTO NEW.signed_task_id;
  EXCEPTION WHEN others THEN RAISE NOTICE 'Signed page task not made: %', SQLERRM;
  END;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_sp_signed_task_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_sp_signed_task ON public.lwb_sp_entries;
CREATE TRIGGER lwb_sp_signed_task BEFORE INSERT ON public.lwb_sp_entries
  FOR EACH ROW EXECUTE FUNCTION public.lwb_sp_signed_task_trg();

CREATE OR REPLACE FUNCTION public.lwb_sp_signed_photo_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v uuid;
BEGIN
  BEGIN v := substr(NEW.auto_key, 11)::uuid; EXCEPTION WHEN others THEN RETURN NULL; END;
  UPDATE public.lwb_sp_entries SET signed_path = NEW.proof_path, signed_at = now(), signed_task_id = NEW.id
   WHERE id = v AND signed_path IS DISTINCT FROM NEW.proof_path;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_sp_signed_photo_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_sp_signed_photo ON public.lwb_tasks;
CREATE TRIGGER lwb_sp_signed_photo AFTER INSERT OR UPDATE OF proof_path ON public.lwb_tasks
  FOR EACH ROW WHEN (NEW.auto_key LIKE 'SP_SIGNED:%' AND NEW.proof_path IS NOT NULL)
  EXECUTE FUNCTION public.lwb_sp_signed_photo_trg();

COMMIT;

NOTIFY pgrst, 'reload schema';

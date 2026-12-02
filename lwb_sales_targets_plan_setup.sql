-- LUXURY WRIST BRAND ERP — SALES TARGETS: COMPANY → ADMIN → SALES HEAD → SALESMAN (Mohit, 2 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. Needs lwb_sales_team_setup.sql.
-- Reads orders only: no order, bill, stock, payment, ledger or cash row is changed.
--
-- Mohit: "the company gives me a target, I give the same target down the chain: Sales Head
-- (Harsh, Vishal) and their salesmen (Mayur, Nadeem, Vimal, William). Month, 2 weeks, week, day,
-- custom; value, volume and SKU-wise. Each salesman sees today / yesterday vs target, SKUs sold,
-- active / inactive parties, focus parties; Sales Head sees his team, Admin sees all and the
-- company report. Salesmen must not see ROI support, rate + / -, margins."
--
-- Kept in the existing table lwb_sales_targets (month value + cases; salesman_id NULL = company).
-- New:
--   lwb_salesmen.head_id     which Sales Head a salesman works under
--   lwb_target_days          day changes of the month plan (a different amount, or off)
--   lwb_target_skus          SKU-wise month target (company row = salesman_id NULL)
--   lwb_target_focus         focus parties for a salesman on a day (Admin / Sales Head)
--   lwb_target_data(from,to) one read for the Sales Targets page, scoped by role:
--       Admin all, Sales Head himself + his team, Salesman only himself (+ his rank, no other values)
--   lwb_target_save(p)       Admin: month targets, heads, SKU targets, day plan (team total must = company)
--   lwb_target_focus_save / lwb_target_focus_delete   Admin / Sales Head
-- Sale credit = same as the daily WhatsApp report: the PO's sales person, else the login that made it.
-- Value = PO total (cancelled / rejected / deleted not counted), PO date (IST).

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.lwb_salesmen ADD COLUMN IF NOT EXISTS head_id uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.lwb_target_days (
  day date NOT NULL,
  salesman_id uuid NOT NULL REFERENCES public.lwb_salesmen(user_id) ON DELETE CASCADE,
  amount numeric(16,2) CHECK (amount IS NULL OR amount >= 0),   -- NULL with off = no target that day
  off boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (day, salesman_id),
  CHECK (off OR amount IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.lwb_target_skus (
  id bigserial PRIMARY KEY,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  salesman_id uuid REFERENCES public.lwb_salesmen(user_id) ON DELETE CASCADE,
  sku_key text NOT NULL CHECK (sku_key = upper(btrim(sku_key)) AND sku_key <> ''),
  qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (qty >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_target_skus_uidx
  ON public.lwb_target_skus (month, sku_key, coalesce(salesman_id,'00000000-0000-0000-0000-000000000000'::uuid));

CREATE TABLE IF NOT EXISTS public.lwb_target_focus (
  id bigserial PRIMARY KEY,
  focus_date date NOT NULL,
  salesman_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  party_name text NOT NULL CHECK (length(btrim(party_name)) BETWEEN 1 AND 200),
  note text CHECK (note IS NULL OR length(note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_target_focus_uidx ON public.lwb_target_focus (focus_date, salesman_id, upper(btrim(party_name)));

ALTER TABLE public.lwb_target_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_target_skus ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_target_focus ENABLE ROW LEVEL SECURITY;
-- Read and write only through the functions below.
REVOKE ALL ON TABLE public.lwb_target_days, public.lwb_target_skus, public.lwb_target_focus FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_target_skus_id_seq, public.lwb_target_focus_id_seq FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Who the signed-in user may see: Admin all, Sales Head himself + his team
--    (everyone while no salesman has a Sales Head yet), Salesman only himself.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_target_scope()
RETURNS TABLE (user_id uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
#variable_conflict use_column
DECLARE v_role text;
BEGIN
  SELECT lower(btrim(coalesce(p.role,''))) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role = 'admin' THEN
    RETURN QUERY SELECT p.id FROM public.user_profiles p
      WHERE lower(btrim(coalesce(p.role,''))) IN ('sales','salesman','manager')
         OR EXISTS (SELECT 1 FROM public.lwb_salesmen s WHERE s.user_id = p.id);
  ELSIF v_role = 'manager' THEN
    IF EXISTS (SELECT 1 FROM public.lwb_salesmen s WHERE s.head_id IS NOT NULL) THEN
      RETURN QUERY SELECT auth.uid() UNION SELECT s.user_id FROM public.lwb_salesmen s WHERE s.head_id = auth.uid();
    ELSE
      RETURN QUERY SELECT p.id FROM public.user_profiles p
        WHERE lower(btrim(coalesce(p.role,''))) IN ('sales','salesman','manager')
           OR EXISTS (SELECT 1 FROM public.lwb_salesmen s WHERE s.user_id = p.id);
    END IF;
  ELSIF v_role IN ('sales','salesman') THEN
    RETURN QUERY SELECT auth.uid();
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_target_scope() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. One read for the page.
--    {me, role, team_set, people:[..], targets:[..], days:[..], skus_t:[..], company:{..}, company_skus:[..],
--     o:[[person, day, party, amount, pos]], l:[[person, day, sku, qty, amount]], sku_info:{sku:[brand, unit]},
--     parties:[[person, party, last_day, avg_amount]], focus:[..], rank:{..} (salesman)}
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_target_data(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text; v_from date := least(p_from, p_to); v_to date := greatest(p_from, p_to);
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_m0 date; v_m1 date; v_ids uuid[]; v_sales boolean; res jsonb;
BEGIN
  SELECT lower(btrim(coalesce(p.role,''))) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','sales','salesman') THEN RAISE EXCEPTION 'Sales team only'; END IF;
  IF v_from IS NULL OR v_to - v_from > 370 THEN RAISE EXCEPTION 'Pick at most one year'; END IF;
  v_sales := v_role IN ('sales','salesman');
  v_m0 := date_trunc('month', v_from)::date; v_m1 := date_trunc('month', v_to)::date;
  SELECT array_agg(s.user_id) INTO v_ids FROM public.lwb_target_scope() s;
  v_ids := coalesce(v_ids, ARRAY[]::uuid[]);

  -- Orders in the dates with the credited person (all people: the rank needs everyone).
  -- Scratch table for this call: lives until the end of the transaction; emptied first so a second call in
  -- the same transaction works too.
  CREATE TEMP TABLE IF NOT EXISTS lwb_tg_o (id uuid, party text, amount numeric, day date, person uuid) ON COMMIT DROP;
  DELETE FROM pg_temp.lwb_tg_o WHERE true;
  INSERT INTO pg_temp.lwb_tg_o (id, party, amount, day, person)
  SELECT o.id, upper(btrim(o.customer_name)) AS party, coalesce(o.total_amount,0)::numeric AS amount,
         timezone('Asia/Kolkata', o.order_date::timestamptz)::date AS day,
         coalesce(sp.id, CASE WHEN lower(btrim(coalesce(cb.role,''))) IN ('sales','salesman','manager') THEN cb.id END) AS person
  FROM public.orders o
  LEFT JOIN LATERAL (
    SELECT p.id FROM public.user_profiles p
    WHERE nullif(btrim(o.sales_person),'') IS NOT NULL AND upper(btrim(p.full_name)) = upper(btrim(o.sales_person))
    ORDER BY p.active DESC, (lower(btrim(coalesce(p.role,''))) IN ('sales','salesman','manager')) DESC LIMIT 1) sp ON true
  LEFT JOIN public.user_profiles cb ON cb.id = o.created_by
  WHERE o.order_date >= v_from - 1 AND o.order_date < v_to + 2
    AND timezone('Asia/Kolkata', o.order_date::timestamptz)::date BETWEEN v_from AND v_to
    AND lower(btrim(coalesce(o.status,''))) NOT IN ('cancelled','canceled','rejected','deleted');

  res := jsonb_build_object(
    'me', auth.uid(), 'role', v_role, 'today', v_today, 'from', v_from, 'to', v_to,
    'team_set', EXISTS (SELECT 1 FROM public.lwb_salesmen s WHERE s.head_id IS NOT NULL),
    'people', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name),''),'User'),
                 'role', lower(btrim(coalesce(p.role,''))), 'active', p.active, 'kind', s.kind, 'head_id', s.head_id)
                 ORDER BY lower(btrim(coalesce(p.role,''))) = 'manager' DESC, p.full_name), '[]'::jsonb)
               FROM public.user_profiles p LEFT JOIN public.lwb_salesmen s ON s.user_id = p.id
               WHERE p.id = ANY(v_ids) AND (p.active OR EXISTS (SELECT 1 FROM pg_temp.lwb_tg_o o WHERE o.person = p.id))),
    'targets', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', t.month, 'id', t.salesman_id, 'amount', t.target_amount, 'cases', t.target_cases)), '[]'::jsonb)
               FROM public.lwb_sales_targets t WHERE t.month BETWEEN v_m0 AND v_m1 AND t.salesman_id = ANY(v_ids)),
    'company', CASE WHEN v_sales THEN '[]'::jsonb ELSE
               (SELECT coalesce(jsonb_agg(jsonb_build_object('month', t.month, 'amount', t.target_amount, 'cases', t.target_cases)), '[]'::jsonb)
                FROM public.lwb_sales_targets t WHERE t.month BETWEEN v_m0 AND v_m1 AND t.salesman_id IS NULL) END,
    'days', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'id', d.salesman_id, 'amount', d.amount, 'off', d.off)), '[]'::jsonb)
             FROM public.lwb_target_days d WHERE d.day BETWEEN v_m0 AND (v_m1 + interval '1 month - 1 day')::date AND d.salesman_id = ANY(v_ids)),
    'skus_t', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', k.month, 'id', k.salesman_id, 'sku', k.sku_key, 'qty', k.qty)), '[]'::jsonb)
               FROM public.lwb_target_skus k WHERE k.month BETWEEN v_m0 AND v_m1
                 AND (k.salesman_id = ANY(v_ids) OR (k.salesman_id IS NULL AND NOT v_sales))),
    'o', (SELECT coalesce(jsonb_agg(jsonb_build_array(z.person, z.day, z.party, z.amt, z.pos)), '[]'::jsonb)
          FROM (SELECT o.person, o.day, o.party, sum(o.amount) amt, count(*) pos FROM pg_temp.lwb_tg_o o
                WHERE o.person = ANY(v_ids) GROUP BY 1,2,3) z),
    'l', (SELECT coalesce(jsonb_agg(jsonb_build_array(z.person, z.day, z.sku, z.qty, z.amt)), '[]'::jsonb)
          FROM (SELECT o.person, o.day, upper(btrim(i.sku_name)) sku, sum(coalesce(i.approved_qty, i.ordered_qty, 0)) qty,
                       sum(coalesce(i.approved_qty, i.ordered_qty, 0) * coalesce(i.rate, 0)) amt
                FROM pg_temp.lwb_tg_o o JOIN public.order_items i ON i.order_id = o.id
                WHERE o.person = ANY(v_ids) AND nullif(btrim(i.sku_name),'') IS NOT NULL GROUP BY 1,2,3) z WHERE z.qty <> 0),
    'sku_info', (SELECT coalesce(jsonb_object_agg(z.k, jsonb_build_array(z.brand, z.unit)), '{}'::jsonb)
                 FROM (SELECT DISTINCT ON (upper(btrim(sm.sku_name))) upper(btrim(sm.sku_name)) k, co.name::text brand,
                         CASE WHEN upper(coalesce(to_jsonb(sm)->>'pack_unit', to_jsonb(co)->>'pack_unit', '')) = 'BOX' THEN 'IC' ELSE 'cs' END unit
                       FROM public.sku_master sm LEFT JOIN public.lwb_companies co ON co.id = sm.company_id
                       WHERE nullif(btrim(sm.sku_name),'') IS NOT NULL ORDER BY upper(btrim(sm.sku_name))) z),
    -- Assigned parties: last order (any time) and usual order value (last 90 days).
    'parties', (SELECT coalesce(jsonb_agg(jsonb_build_array(a.salesman_id, m.customer_name, x.last_day, x.avg_amt)), '[]'::jsonb)
                FROM public.lwb_party_salesman a JOIN public.lwb_customer_master m ON m.id = a.customer_id
                LEFT JOIN LATERAL (
                  SELECT max(timezone('Asia/Kolkata', o.order_date::timestamptz)::date) last_day,
                         round(avg(o.total_amount) FILTER (WHERE o.order_date >= now() - interval '90 days')) avg_amt
                  FROM public.orders o WHERE upper(btrim(o.customer_name)) = upper(btrim(m.customer_name))
                    AND lower(btrim(coalesce(o.status,''))) NOT IN ('cancelled','canceled','rejected','deleted')) x ON true
                WHERE a.salesman_id = ANY(v_ids) AND coalesce(m.is_active, true)),
    'focus', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'date', f.focus_date, 'sm', f.salesman_id, 'party', f.party_name, 'note', f.note,
                'done', EXISTS (SELECT 1 FROM pg_temp.lwb_tg_o o WHERE o.day = f.focus_date AND o.party = upper(btrim(f.party_name))),
                'amount', (SELECT sum(o.amount) FROM pg_temp.lwb_tg_o o WHERE o.day = f.focus_date AND o.party = upper(btrim(f.party_name))),
                'by', (SELECT coalesce(nullif(btrim(p.full_name),''),'') FROM public.user_profiles p WHERE p.id = f.created_by)) ORDER BY f.focus_date, f.id), '[]'::jsonb)
              FROM public.lwb_target_focus f WHERE f.focus_date BETWEEN v_from AND v_to AND f.salesman_id = ANY(v_ids)));

  -- Salesman: his place among the active salesmen (today, the dates), no other values.
  IF v_sales THEN
    res := res || jsonb_build_object('rank', (
      WITH sm AS (SELECT p.id FROM public.user_profiles p WHERE p.active AND lower(btrim(coalesce(p.role,''))) IN ('sales','salesman')),
      t1 AS (SELECT sm.id, rank() OVER (ORDER BY coalesce(x.a,0) DESC) r FROM sm
             LEFT JOIN (SELECT o.person, sum(o.amount) a FROM pg_temp.lwb_tg_o o WHERE o.day = v_today GROUP BY 1) x ON x.person = sm.id),
      t2 AS (SELECT sm.id, rank() OVER (ORDER BY coalesce(x.a,0) DESC) r FROM sm
             LEFT JOIN (SELECT o.person, sum(o.amount) a FROM pg_temp.lwb_tg_o o GROUP BY 1) x ON x.person = sm.id)
      SELECT jsonb_build_object('today', jsonb_build_object('r', (SELECT t1.r FROM t1 WHERE t1.id = auth.uid()), 'n', (SELECT count(*) FROM t1)),
                                'range', jsonb_build_object('r', (SELECT t2.r FROM t2 WHERE t2.id = auth.uid()), 'n', (SELECT count(*) FROM t2)))));
  END IF;
  RETURN res;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 4. Admin saves one month:
--    {month:'2026-12-01', company:{amount,cases}, people:[{id, head_id, amount, cases}],
--     skus:[{sku, company, per:{<id>:qty}}], days:[{id, day, amount, off}], days_for:[ids whose day plan is replaced]}
--    Total of the people must equal the company target (when a company target is given).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_target_save(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_month date := date_trunc('month', (p->>'month')::date)::date;
  v_end date; e jsonb; k text; v_id uuid; v_head uuid; v_amt numeric; v_cs numeric; v_co numeric; v_co_cs numeric; v_sum numeric := 0; v_sum_cs numeric := 0;
  v_role text; v_given numeric; n_people int := 0; n_sku int := 0; n_days int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles x WHERE x.id = auth.uid() AND x.active AND lower(btrim(x.role)) = 'admin') THEN
    RAISE EXCEPTION 'Only Admin sets targets';
  END IF;
  IF v_month IS NULL THEN RAISE EXCEPTION 'Month is missing'; END IF;
  v_end := (v_month + interval '1 month - 1 day')::date;
  v_co := greatest(coalesce((p->'company'->>'amount')::numeric, 0), 0);
  v_co_cs := greatest(coalesce((p->'company'->>'cases')::numeric, 0), 0);

  -- people: Sales Head link + month target
  FOR e IN SELECT x FROM jsonb_array_elements(coalesce(p->'people','[]'::jsonb)) x LOOP
    v_id := (e->>'id')::uuid; v_head := nullif(e->>'head_id','')::uuid;
    v_amt := coalesce((e->>'amount')::numeric, 0); v_cs := coalesce((e->>'cases')::numeric, 0);
    IF v_amt < 0 OR v_cs < 0 THEN RAISE EXCEPTION 'Target cannot be below 0'; END IF;
    SELECT lower(btrim(coalesce(x.role,''))) INTO v_role FROM public.user_profiles x WHERE x.id = v_id;
    IF v_role IS NULL OR v_role NOT IN ('sales','salesman','manager') THEN RAISE EXCEPTION 'Only salesmen and Sales Heads get a target'; END IF;
    IF v_head IS NOT NULL AND (v_head = v_id OR NOT EXISTS (SELECT 1 FROM public.user_profiles x WHERE x.id = v_head AND lower(btrim(x.role)) = 'manager')) THEN
      RAISE EXCEPTION 'Sales Head must be a Sales Head login';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.lwb_salesmen s WHERE s.user_id = v_id) THEN
      INSERT INTO public.lwb_salesmen(user_id, kind, updated_at, updated_by)
      VALUES (v_id, CASE WHEN v_role = 'manager' THEN 'OFFICE' ELSE 'FIELD' END, now(), auth.uid()) ON CONFLICT (user_id) DO NOTHING;
    END IF;
    UPDATE public.lwb_salesmen s SET head_id = CASE WHEN v_role = 'manager' THEN NULL ELSE v_head END WHERE s.user_id = v_id;
    DELETE FROM public.lwb_sales_targets t WHERE t.month = v_month AND t.salesman_id = v_id;
    IF v_amt > 0 OR v_cs > 0 THEN
      INSERT INTO public.lwb_sales_targets(month, salesman_id, target_amount, target_cases, updated_at, updated_by)
      VALUES (v_month, v_id, v_amt, v_cs, now(), auth.uid());
    END IF;
    n_people := n_people + 1;
  END LOOP;

  -- company row
  DELETE FROM public.lwb_sales_targets t WHERE t.month = v_month AND t.salesman_id IS NULL;
  IF v_co > 0 OR v_co_cs > 0 THEN
    INSERT INTO public.lwb_sales_targets(month, salesman_id, target_amount, target_cases, updated_at, updated_by)
    VALUES (v_month, NULL, v_co, v_co_cs, now(), auth.uid());
  END IF;
  SELECT coalesce(sum(t.target_amount),0), coalesce(sum(t.target_cases),0) INTO v_sum, v_sum_cs
    FROM public.lwb_sales_targets t WHERE t.month = v_month AND t.salesman_id IS NOT NULL;
  IF v_co > 0 AND abs(v_sum - v_co) >= 1 THEN
    RAISE EXCEPTION 'Team total (%) is not equal to the company target (%)', round(v_sum), round(v_co);
  END IF;

  -- SKU-wise (only when sent)
  IF p ? 'skus' THEN
    DELETE FROM public.lwb_target_skus t WHERE t.month = v_month;
    FOR e IN SELECT x FROM jsonb_array_elements(p->'skus') x LOOP
      k := upper(btrim(coalesce(e->>'sku','')));
      CONTINUE WHEN k = '';
      v_amt := coalesce((e->>'company')::numeric, 0);
      IF v_amt > 0 THEN
        INSERT INTO public.lwb_target_skus(month, salesman_id, sku_key, qty, updated_by) VALUES (v_month, NULL, k, v_amt, auth.uid());
      END IF;
      v_given := 0;
      FOR v_id, v_cs IN SELECT (j.key)::uuid, coalesce(nullif(j.value #>> '{}','')::numeric, 0) FROM jsonb_each(coalesce(e->'per','{}'::jsonb)) j LOOP
        IF v_cs < 0 THEN RAISE EXCEPTION 'SKU target cannot be below 0'; END IF;
        IF v_cs > 0 AND EXISTS (SELECT 1 FROM public.lwb_salesmen s WHERE s.user_id = v_id) THEN
          INSERT INTO public.lwb_target_skus(month, salesman_id, sku_key, qty, updated_by) VALUES (v_month, v_id, k, v_cs, auth.uid());
          v_given := v_given + v_cs;
        END IF;
      END LOOP;
      IF v_amt > 0 AND v_given > v_amt THEN RAISE EXCEPTION 'SKU % : given to team (%) is more than the company target (%)', k, v_given, v_amt; END IF;
      n_sku := n_sku + 1;
    END LOOP;
  END IF;

  -- Day plan of the people in days_for (replaced)
  IF p ? 'days_for' THEN
    DELETE FROM public.lwb_target_days d WHERE d.day BETWEEN v_month AND v_end
      AND d.salesman_id IN (SELECT (x #>> '{}')::uuid FROM jsonb_array_elements(p->'days_for') x);
    FOR e IN SELECT x FROM jsonb_array_elements(coalesce(p->'days','[]'::jsonb)) x LOOP
      IF (e->>'day')::date NOT BETWEEN v_month AND v_end THEN RAISE EXCEPTION 'Day % is not in this month', e->>'day'; END IF;
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p->'days_for') x WHERE x #>> '{}' = e->>'id') THEN CONTINUE; END IF;
      INSERT INTO public.lwb_target_days(day, salesman_id, amount, off, updated_by)
      VALUES ((e->>'day')::date, (e->>'id')::uuid, CASE WHEN coalesce((e->>'off')::boolean,false) THEN NULL ELSE greatest((e->>'amount')::numeric,0) END,
              coalesce((e->>'off')::boolean, false), auth.uid())
      ON CONFLICT (day, salesman_id) DO UPDATE SET amount = excluded.amount, off = excluded.off, updated_at = now(), updated_by = auth.uid();
      n_days := n_days + 1;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('people', n_people, 'skus', n_sku, 'days', n_days, 'total', v_sum);
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 5. Focus parties (Admin / Sales Head; a Sales Head only for his team)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_target_focus_save(p_date date, p_salesman uuid, p_party text, p_note text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_id bigint; v_role text;
BEGIN
  SELECT lower(btrim(coalesce(x.role,''))) INTO v_role FROM public.user_profiles x WHERE x.id = auth.uid() AND x.active;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Admin or Sales Head required'; END IF;
  IF p_salesman IS NULL OR NOT EXISTS (SELECT 1 FROM public.lwb_target_scope() s WHERE s.user_id = p_salesman) THEN
    RAISE EXCEPTION 'This salesman is not in your team';
  END IF;
  IF p_date IS NULL OR nullif(btrim(p_party),'') IS NULL THEN RAISE EXCEPTION 'Pick a day and a party'; END IF;
  INSERT INTO public.lwb_target_focus(focus_date, salesman_id, party_name, note, created_by)
  VALUES (p_date, p_salesman, upper(btrim(p_party)), nullif(btrim(coalesce(p_note,'')),''), auth.uid())
  ON CONFLICT (focus_date, salesman_id, upper(btrim(party_name))) DO UPDATE SET note = excluded.note
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_target_focus_delete(p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text;
BEGIN
  SELECT lower(btrim(coalesce(x.role,''))) INTO v_role FROM public.user_profiles x WHERE x.id = auth.uid() AND x.active;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Admin or Sales Head required'; END IF;
  DELETE FROM public.lwb_target_focus f WHERE f.id = p_id
    AND f.salesman_id IN (SELECT s.user_id FROM public.lwb_target_scope() s);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_target_data(date, date), public.lwb_target_save(jsonb),
  public.lwb_target_focus_save(date, uuid, text, text), public.lwb_target_focus_delete(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_target_data(date, date), public.lwb_target_save(jsonb),
  public.lwb_target_focus_save(date, uuid, text, text), public.lwb_target_focus_delete(bigint) TO authenticated;

COMMIT;

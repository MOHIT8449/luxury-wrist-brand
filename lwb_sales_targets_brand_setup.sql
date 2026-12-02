-- LUXURY WRIST BRAND ERP — SALES TARGETS BRAND-WISE + COCA-COLA CALENDAR (Mohit, 2 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. Needs lwb_sales_targets_plan_setup.sql
-- and lwb_company_brand_setup.sql. Reads orders only: no order, bill, stock, payment or ledger row is changed.
--
-- Mohit: "Coca-Cola has its own calendar: December = 28/11/2026 to 31/12/2026 (weeks Saturday to Friday).
-- Coca-Cola sale is counted by that calendar, Rajnigandha by the normal month." Chosen: a separate target
-- for each brand (Coca-Cola target / Rajnigandha target), each counted in its own month dates.
--
--   lwb_brand_calendar        month dates of a brand (Coca-Cola 2026 filled from the Coke calendar);
--                              a brand with no row for a month = the normal month (1st to last day)
--   lwb_company_targets       (already there) brand target of the company (salesman_id NULL) and of each person
--   lwb_target_days_b         day plan changes per brand (a different amount, or off)
--   lwb_sales_targets         kept = total of all brands, so old pages and the WhatsApp report still work
--   lwb_target_data(from,to)  now also: brands, cal, bt (brand targets), days per brand, o rows split by brand
--   lwb_target_save(p)        now brand-wise (team total of each brand must = that brand's company target)

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lwb_brand_calendar (
  company_id uuid NOT NULL REFERENCES public.lwb_companies(id) ON DELETE CASCADE,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  from_day date NOT NULL,
  to_day date NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (company_id, month),
  CHECK (to_day >= from_day AND to_day - from_day <= 45)
);

CREATE TABLE IF NOT EXISTS public.lwb_target_days_b (
  day date NOT NULL,
  salesman_id uuid NOT NULL REFERENCES public.lwb_salesmen(user_id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.lwb_companies(id) ON DELETE CASCADE,
  amount numeric(16,2) CHECK (amount IS NULL OR amount >= 0),
  off boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (day, salesman_id, company_id),
  CHECK (off OR amount IS NOT NULL)
);

ALTER TABLE public.lwb_brand_calendar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_target_days_b ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_brand_calendar, public.lwb_target_days_b FROM PUBLIC, anon, authenticated;

-- Coca-Cola calendar 2026 (from Mohit's "COCACOLA CALENDER - 2026"). Kept if Admin changed a month later.
INSERT INTO public.lwb_brand_calendar (company_id, month, from_day, to_day)
SELECT c.id, v.m::date, v.f::date, v.t::date
FROM (SELECT x.id FROM public.lwb_companies x
      WHERE upper(x.name) LIKE 'COCA%' OR upper(x.name) LIKE 'COKE%' ORDER BY x.name LIMIT 1) c
CROSS JOIN (VALUES
  ('2026-01-01','2026-01-01','2026-01-30'), ('2026-02-01','2026-01-31','2026-02-27'),
  ('2026-03-01','2026-02-28','2026-04-03'), ('2026-04-01','2026-04-04','2026-05-01'),
  ('2026-05-01','2026-05-02','2026-05-29'), ('2026-06-01','2026-05-30','2026-07-03'),
  ('2026-07-01','2026-07-04','2026-07-31'), ('2026-08-01','2026-08-01','2026-08-28'),
  ('2026-09-01','2026-08-29','2026-10-02'), ('2026-10-01','2026-10-03','2026-10-30'),
  ('2026-11-01','2026-10-31','2026-11-27'), ('2026-12-01','2026-11-28','2026-12-31')) v(m, f, t)
ON CONFLICT (company_id, month) DO NOTHING;

-- Targets set before this change had no brand. A person who works for one brand only: copy his
-- target to that brand (only when that brand has no target for him yet). Others: Admin splits in Setup.
INSERT INTO public.lwb_company_targets (month, company_id, salesman_id, target_amount, target_cases, updated_by)
SELECT t.month, u.company_id, t.salesman_id, t.target_amount, t.target_cases, t.updated_by
FROM public.lwb_sales_targets t
JOIN LATERAL (SELECT min(uc.company_id::text)::uuid company_id, count(*) n FROM public.lwb_user_companies uc WHERE uc.user_id = t.salesman_id) u ON u.n = 1
WHERE t.salesman_id IS NOT NULL AND t.month >= '2026-12-01'
  AND NOT EXISTS (SELECT 1 FROM public.lwb_company_targets x WHERE x.month = t.month AND x.salesman_id = t.salesman_id);

-- ---------------------------------------------------------------------------
-- 2. Month dates of a brand for a month (calendar row, else 1st to last day)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_brand_month(p_company uuid, p_month date)
RETURNS TABLE (from_day date, to_day date) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(c.from_day, date_trunc('month', p_month)::date),
         coalesce(c.to_day, (date_trunc('month', p_month) + interval '1 month - 1 day')::date)
  FROM (SELECT 1) one
  LEFT JOIN public.lwb_brand_calendar c ON c.company_id = p_company AND c.month = date_trunc('month', p_month)::date;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_brand_month(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_brand_month(uuid, date) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. One read for the page (same as before, plus brands).
--    New: brands:[{id,name,color,unit}], cal:[{c,month,from,to}], bt:[{month,c,id,amount,cases}] (id NULL = company,
--    not sent to salesmen), days:[{day,id,c,amount,off}], o:[[person, day, party, amount, pos, c]] (PO value split
--    by the brand of its lines), sku_info:{sku:[brand, unit, company_id]}, old:[..] targets saved before brands.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_target_data(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text; v_from date := least(p_from, p_to); v_to date := greatest(p_from, p_to);
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_m0 date; v_m1 date; v_ids uuid[]; v_sales boolean; v_my uuid[]; res jsonb;
BEGIN
  SELECT lower(btrim(coalesce(p.role,''))) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','sales','salesman') THEN RAISE EXCEPTION 'Sales team only'; END IF;
  IF v_from IS NULL OR v_to - v_from > 370 THEN RAISE EXCEPTION 'Pick at most one year'; END IF;
  v_sales := v_role IN ('sales','salesman');
  v_my := public.lwb_my_companies();
  -- a brand month can start in the month before (Coca-Cola December starts 28 November)
  v_m0 := date_trunc('month', v_from)::date; v_m1 := (date_trunc('month', v_to) + interval '1 month')::date;
  SELECT array_agg(s.user_id) INTO v_ids FROM public.lwb_target_scope() s;
  v_ids := coalesce(v_ids, ARRAY[]::uuid[]);

  CREATE TEMP TABLE IF NOT EXISTS lwb_tg_o (id uuid, party text, amount numeric, day date, person uuid) ON COMMIT DROP;
  CREATE TEMP TABLE IF NOT EXISTS lwb_tg_ob (id uuid, party text, amount numeric, day date, person uuid, c uuid) ON COMMIT DROP;
  DELETE FROM pg_temp.lwb_tg_o WHERE true;
  DELETE FROM pg_temp.lwb_tg_ob WHERE true;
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

  -- PO value split by the brand of its lines (a PO of one brand = its full value). No brand found = c NULL.
  INSERT INTO pg_temp.lwb_tg_ob (id, party, amount, day, person, c)
  SELECT o.id, o.party,
         CASE WHEN x.tot > 0 THEN o.amount * x.amt / x.tot ELSE o.amount / coalesce(x.n, 1) END,
         o.day, o.person, x.c
  FROM pg_temp.lwb_tg_o o
  LEFT JOIN LATERAL (
    SELECT b.c, b.amt, sum(b.amt) OVER () tot, count(*) OVER () n FROM (
      SELECT sm.company_id c, sum(coalesce(i.approved_qty, i.ordered_qty, 0) * coalesce(i.rate, 0)) amt
      FROM public.order_items i
      LEFT JOIN LATERAL (SELECT s.company_id FROM public.sku_master s
                         WHERE upper(btrim(s.sku_name)) = upper(btrim(i.sku_name)) AND s.company_id IS NOT NULL LIMIT 1) sm ON true
      WHERE i.order_id = o.id GROUP BY 1) b) x ON true
  WHERE v_my IS NULL OR x.c = ANY(v_my);

  res := jsonb_build_object(
    'me', auth.uid(), 'role', v_role, 'today', v_today, 'from', v_from, 'to', v_to,
    'team_set', EXISTS (SELECT 1 FROM public.lwb_salesmen s WHERE s.head_id IS NOT NULL),
    'brands', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'color', to_jsonb(c)->>'color',
                 'unit', CASE WHEN upper(coalesce(to_jsonb(c)->>'pack_unit','')) = 'BOX' THEN 'IC' ELSE 'cs' END)
                 ORDER BY coalesce((to_jsonb(c)->>'sort_no')::numeric, 0), c.name), '[]'::jsonb)
               FROM public.lwb_companies c WHERE coalesce((to_jsonb(c)->>'active')::boolean, true) AND (v_my IS NULL OR c.id = ANY(v_my))),
    'cal', (SELECT coalesce(jsonb_agg(jsonb_build_object('c', k.company_id, 'month', k.month, 'from', k.from_day, 'to', k.to_day) ORDER BY k.month), '[]'::jsonb)
            FROM public.lwb_brand_calendar k WHERE k.to_day >= v_from - 400 AND k.from_day <= v_to + 400),
    'people', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name),''),'User'),
                 'role', lower(btrim(coalesce(p.role,''))), 'active', p.active, 'kind', s.kind, 'head_id', s.head_id,
                 'brands', (SELECT coalesce(jsonb_agg(u.company_id), '[]'::jsonb) FROM public.lwb_user_companies u WHERE u.user_id = p.id))
                 ORDER BY lower(btrim(coalesce(p.role,''))) = 'manager' DESC, p.full_name), '[]'::jsonb)
               FROM public.user_profiles p LEFT JOIN public.lwb_salesmen s ON s.user_id = p.id
               WHERE p.id = ANY(v_ids) AND (p.active OR EXISTS (SELECT 1 FROM pg_temp.lwb_tg_o o WHERE o.person = p.id))),
    'bt', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', t.month, 'c', t.company_id, 'id', t.salesman_id, 'amount', t.target_amount, 'cases', t.target_cases)), '[]'::jsonb)
           FROM public.lwb_company_targets t WHERE t.month BETWEEN v_m0 AND v_m1
             AND (v_my IS NULL OR t.company_id = ANY(v_my))
             AND (t.salesman_id = ANY(v_ids) OR (t.salesman_id IS NULL AND NOT v_sales))),
    -- before brands: one target for all brands (Setup shows it so Admin can split it)
    'old', CASE WHEN v_sales THEN '[]'::jsonb ELSE
           (SELECT coalesce(jsonb_agg(jsonb_build_object('month', t.month, 'id', t.salesman_id, 'amount', t.target_amount, 'cases', t.target_cases)), '[]'::jsonb)
            FROM public.lwb_sales_targets t WHERE t.month BETWEEN v_m0 AND v_m1 AND (t.salesman_id = ANY(v_ids) OR t.salesman_id IS NULL)) END,
    'days', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'id', d.salesman_id, 'c', d.company_id, 'amount', d.amount, 'off', d.off)), '[]'::jsonb)
             FROM public.lwb_target_days_b d WHERE d.day BETWEEN v_from - 60 AND v_to + 60 AND d.salesman_id = ANY(v_ids)),
    'skus_t', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', k.month, 'id', k.salesman_id, 'sku', k.sku_key, 'qty', k.qty)), '[]'::jsonb)
               FROM public.lwb_target_skus k WHERE k.month BETWEEN v_m0 AND v_m1
                 AND (k.salesman_id = ANY(v_ids) OR (k.salesman_id IS NULL AND NOT v_sales))),
    'o', (SELECT coalesce(jsonb_agg(jsonb_build_array(z.person, z.day, z.party, z.amt, z.pos, z.c)), '[]'::jsonb)
          FROM (SELECT o.person, o.day, o.party, o.c, round(sum(o.amount), 2) amt, count(*) pos FROM pg_temp.lwb_tg_ob o
                WHERE o.person = ANY(v_ids) GROUP BY 1,2,3,4) z),
    'l', (SELECT coalesce(jsonb_agg(jsonb_build_array(z.person, z.day, z.sku, z.qty, z.amt)), '[]'::jsonb)
          FROM (SELECT o.person, o.day, upper(btrim(i.sku_name)) sku, sum(coalesce(i.approved_qty, i.ordered_qty, 0)) qty,
                       sum(coalesce(i.approved_qty, i.ordered_qty, 0) * coalesce(i.rate, 0)) amt
                FROM pg_temp.lwb_tg_o o JOIN public.order_items i ON i.order_id = o.id
                WHERE o.person = ANY(v_ids) AND nullif(btrim(i.sku_name),'') IS NOT NULL
                  AND (v_my IS NULL OR EXISTS (SELECT 1 FROM public.sku_master s WHERE upper(btrim(s.sku_name)) = upper(btrim(i.sku_name)) AND s.company_id = ANY(v_my)))
                GROUP BY 1,2,3) z WHERE z.qty <> 0),
    'sku_info', (SELECT coalesce(jsonb_object_agg(z.k, jsonb_build_array(z.brand, z.unit, z.c)), '{}'::jsonb)
                 FROM (SELECT DISTINCT ON (upper(btrim(sm.sku_name))) upper(btrim(sm.sku_name)) k, co.name::text brand, sm.company_id c,
                         CASE WHEN upper(coalesce(to_jsonb(sm)->>'pack_unit', to_jsonb(co)->>'pack_unit', '')) = 'BOX' THEN 'IC' ELSE 'cs' END unit
                       FROM public.sku_master sm LEFT JOIN public.lwb_companies co ON co.id = sm.company_id
                       WHERE nullif(btrim(sm.sku_name),'') IS NOT NULL AND (v_my IS NULL OR sm.company_id = ANY(v_my))
                       ORDER BY upper(btrim(sm.sku_name)), (sm.company_id IS NULL)) z),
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
-- 4. Admin saves one month, brand-wise:
--    {month:'2026-12-01', people:[{id, head_id}],
--     brands:[{company_id, cal:{from,to}|null, company:{amount,cases}, people:[{id,amount,cases}],
--              days_for:[ids whose day plan is replaced], days:[{id, day, amount, off}]}],
--     skus:[{sku, company, per:{<id>:qty}}]}
--    In each brand the team total must equal that brand's company target (when one is given).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_target_save(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_month date := date_trunc('month', (p->>'month')::date)::date;
  e jsonb; b jsonb; k text; v_c uuid; v_cname text; v_id uuid; v_head uuid; v_amt numeric; v_cs numeric; v_co numeric; v_co_cs numeric;
  v_sum numeric; v_role text; v_given numeric; v_f date; v_t date; n_people int := 0; n_sku int := 0; n_days int := 0; n_brands int := 0;
  v_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles x WHERE x.id = auth.uid() AND x.active AND lower(btrim(x.role)) = 'admin') THEN
    RAISE EXCEPTION 'Only Admin sets targets';
  END IF;
  IF v_month IS NULL THEN RAISE EXCEPTION 'Month is missing'; END IF;

  -- people: Sales Head link
  FOR e IN SELECT x FROM jsonb_array_elements(coalesce(p->'people','[]'::jsonb)) x LOOP
    v_id := (e->>'id')::uuid; v_head := nullif(e->>'head_id','')::uuid;
    SELECT lower(btrim(coalesce(x.role,''))) INTO v_role FROM public.user_profiles x WHERE x.id = v_id;
    IF v_role IS NULL OR v_role NOT IN ('sales','salesman','manager') THEN RAISE EXCEPTION 'Only salesmen and Sales Heads get a target'; END IF;
    IF v_head IS NOT NULL AND (v_head = v_id OR NOT EXISTS (SELECT 1 FROM public.user_profiles x WHERE x.id = v_head AND lower(btrim(x.role)) = 'manager')) THEN
      RAISE EXCEPTION 'Sales Head must be a Sales Head login';
    END IF;
    INSERT INTO public.lwb_salesmen(user_id, kind, updated_at, updated_by)
    VALUES (v_id, CASE WHEN v_role = 'manager' THEN 'OFFICE' ELSE 'FIELD' END, now(), auth.uid()) ON CONFLICT (user_id) DO NOTHING;
    UPDATE public.lwb_salesmen s SET head_id = CASE WHEN v_role = 'manager' THEN NULL ELSE v_head END WHERE s.user_id = v_id;
    v_ids := v_ids || v_id; n_people := n_people + 1;
  END LOOP;

  FOR b IN SELECT x FROM jsonb_array_elements(coalesce(p->'brands','[]'::jsonb)) x LOOP
    v_c := (b->>'company_id')::uuid;
    SELECT c.name INTO v_cname FROM public.lwb_companies c WHERE c.id = v_c;
    IF v_cname IS NULL THEN RAISE EXCEPTION 'Brand not found'; END IF;

    -- month dates of this brand
    IF jsonb_typeof(b->'cal') = 'object' AND nullif(b->'cal'->>'from','') IS NOT NULL AND nullif(b->'cal'->>'to','') IS NOT NULL THEN
      v_f := (b->'cal'->>'from')::date; v_t := (b->'cal'->>'to')::date;
      IF v_t < v_f OR v_t - v_f > 45 OR v_f > (v_month + interval '1 month - 1 day')::date OR v_t < v_month THEN
        RAISE EXCEPTION '% month dates are not right', v_cname;
      END IF;
      IF EXISTS (SELECT 1 FROM public.lwb_brand_calendar k WHERE k.company_id = v_c AND k.month <> v_month
                 AND k.from_day <= v_t AND k.to_day >= v_f) THEN
        RAISE EXCEPTION '% dates % to % cross another month of the calendar', v_cname, v_f, v_t;
      END IF;
      IF v_f = v_month AND v_t = (v_month + interval '1 month - 1 day')::date THEN
        DELETE FROM public.lwb_brand_calendar k WHERE k.company_id = v_c AND k.month = v_month;
      ELSE
        INSERT INTO public.lwb_brand_calendar(company_id, month, from_day, to_day, updated_by) VALUES (v_c, v_month, v_f, v_t, auth.uid())
        ON CONFLICT (company_id, month) DO UPDATE SET from_day = excluded.from_day, to_day = excluded.to_day, updated_at = now(), updated_by = auth.uid();
      END IF;
    END IF;
    SELECT m.from_day, m.to_day INTO v_f, v_t FROM public.lwb_brand_month(v_c, v_month) m;

    -- people targets of this brand
    FOR e IN SELECT x FROM jsonb_array_elements(coalesce(b->'people','[]'::jsonb)) x LOOP
      v_id := (e->>'id')::uuid; v_amt := coalesce((e->>'amount')::numeric, 0); v_cs := coalesce((e->>'cases')::numeric, 0);
      IF v_amt < 0 OR v_cs < 0 THEN RAISE EXCEPTION 'Target cannot be below 0'; END IF;
      SELECT lower(btrim(coalesce(x.role,''))) INTO v_role FROM public.user_profiles x WHERE x.id = v_id;
      IF v_role IS NULL OR v_role NOT IN ('sales','salesman','manager') THEN RAISE EXCEPTION 'Only salesmen and Sales Heads get a target'; END IF;
      INSERT INTO public.lwb_salesmen(user_id, kind, updated_at, updated_by)
      VALUES (v_id, CASE WHEN v_role = 'manager' THEN 'OFFICE' ELSE 'FIELD' END, now(), auth.uid()) ON CONFLICT (user_id) DO NOTHING;
      DELETE FROM public.lwb_company_targets t WHERE t.month = v_month AND t.company_id = v_c AND t.salesman_id = v_id;
      IF v_amt > 0 OR v_cs > 0 THEN
        INSERT INTO public.lwb_company_targets(month, company_id, salesman_id, target_amount, target_cases, updated_by)
        VALUES (v_month, v_c, v_id, v_amt, v_cs, auth.uid());
      END IF;
      IF NOT v_id = ANY(v_ids) THEN v_ids := v_ids || v_id; END IF;
    END LOOP;

    -- company target of this brand
    v_co := greatest(coalesce((b->'company'->>'amount')::numeric, 0), 0);
    v_co_cs := greatest(coalesce((b->'company'->>'cases')::numeric, 0), 0);
    DELETE FROM public.lwb_company_targets t WHERE t.month = v_month AND t.company_id = v_c AND t.salesman_id IS NULL;
    IF v_co > 0 OR v_co_cs > 0 THEN
      INSERT INTO public.lwb_company_targets(month, company_id, salesman_id, target_amount, target_cases, updated_by)
      VALUES (v_month, v_c, NULL, v_co, v_co_cs, auth.uid());
    END IF;
    SELECT coalesce(sum(t.target_amount),0) INTO v_sum FROM public.lwb_company_targets t
      WHERE t.month = v_month AND t.company_id = v_c AND t.salesman_id IS NOT NULL;
    IF v_co > 0 AND abs(v_sum - v_co) >= 1 THEN
      RAISE EXCEPTION '% : team total (%) is not equal to the company target (%)', v_cname, round(v_sum), round(v_co);
    END IF;

    -- day plan of this brand (only the people in days_for are replaced)
    IF b ? 'days_for' THEN
      DELETE FROM public.lwb_target_days_b d WHERE d.company_id = v_c AND d.day BETWEEN v_f AND v_t
        AND d.salesman_id IN (SELECT (x #>> '{}')::uuid FROM jsonb_array_elements(b->'days_for') x);
      FOR e IN SELECT x FROM jsonb_array_elements(coalesce(b->'days','[]'::jsonb)) x LOOP
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(b->'days_for') x WHERE x #>> '{}' = e->>'id') THEN CONTINUE; END IF;
        IF (e->>'day')::date NOT BETWEEN v_f AND v_t THEN RAISE EXCEPTION '% : day % is not in this month (% to %)', v_cname, e->>'day', v_f, v_t; END IF;
        INSERT INTO public.lwb_salesmen(user_id, kind, updated_at, updated_by)
        SELECT (e->>'id')::uuid, 'FIELD', now(), auth.uid() WHERE EXISTS (SELECT 1 FROM public.user_profiles x WHERE x.id = (e->>'id')::uuid)
        ON CONFLICT (user_id) DO NOTHING;
        INSERT INTO public.lwb_target_days_b(day, salesman_id, company_id, amount, off, updated_by)
        VALUES ((e->>'day')::date, (e->>'id')::uuid, v_c,
                CASE WHEN coalesce((e->>'off')::boolean,false) THEN NULL ELSE greatest((e->>'amount')::numeric,0) END,
                coalesce((e->>'off')::boolean, false), auth.uid())
        ON CONFLICT (day, salesman_id, company_id) DO UPDATE SET amount = excluded.amount, off = excluded.off, updated_at = now(), updated_by = auth.uid();
        n_days := n_days + 1;
      END LOOP;
    END IF;
    n_brands := n_brands + 1;
  END LOOP;

  -- Old one-number target = total of all brands (old pages, WhatsApp report).
  IF n_brands > 0 THEN
    DELETE FROM public.lwb_sales_targets t WHERE t.month = v_month AND (t.salesman_id = ANY(v_ids) OR t.salesman_id IS NULL);
    INSERT INTO public.lwb_sales_targets(month, salesman_id, target_amount, target_cases, updated_at, updated_by)
    SELECT v_month, t.salesman_id, sum(t.target_amount), sum(t.target_cases), now(), auth.uid()
    FROM public.lwb_company_targets t
    WHERE t.month = v_month AND (t.salesman_id = ANY(v_ids) OR t.salesman_id IS NULL)
      AND (t.salesman_id IS NULL OR EXISTS (SELECT 1 FROM public.lwb_salesmen s WHERE s.user_id = t.salesman_id))
    GROUP BY t.salesman_id HAVING sum(t.target_amount) > 0 OR sum(t.target_cases) > 0;
  END IF;

  -- SKU-wise (only when sent; the SKU's brand gives its month dates)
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

  RETURN jsonb_build_object('people', n_people, 'brands', n_brands, 'skus', n_sku, 'days', n_days);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_target_data(date, date), public.lwb_target_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_target_data(date, date), public.lwb_target_save(jsonb) TO authenticated;

COMMIT;

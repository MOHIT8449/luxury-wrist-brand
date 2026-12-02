-- LUXURY WRIST BRAND ERP — SALES TARGETS: SALE COUNTS FOR THE PARTY'S SALESMAN (Mohit, 2 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. Needs lwb_sales_targets_brand_setup.sql.
-- Reads orders only: no order, bill, stock, payment or ledger row is changed.
--
-- Mohit: "Harsh (Coca-Cola Sales Head) also takes orders for parties of Vimal, Mayur, Nadeem, William.
-- The value counts for the salesman the party is assigned to, and his target shows how much Harsh took and
-- how much he took himself. Parties not assigned to any salesman count for Harsh (Coca-Cola)."
-- Only lwb_target_data changes (Sales Targets page). o rows get the taker (o[6]); 'takers' gives their names.

BEGIN;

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
  CREATE TEMP TABLE IF NOT EXISTS lwb_tg_oc (id uuid, party text, amount numeric, day date, person uuid, c uuid, taker uuid) ON COMMIT DROP;
  DELETE FROM pg_temp.lwb_tg_o WHERE true;
  DELETE FROM pg_temp.lwb_tg_oc WHERE true;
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
  -- Credit (Mohit, 2 Dec 2026): the salesman the PARTY is assigned to, whoever took the order (taker kept to
  -- show "Harsh took ₹X for you"). Party not assigned: the Sales Head of that brand (one MANAGER login with
  -- that brand, e.g. Harsh for Coca-Cola); else the taker if he is a Sales Head; else the taker's Sales Head; else the taker.
  INSERT INTO pg_temp.lwb_tg_oc (id, party, amount, day, person, c, taker)
  SELECT o.id, o.party,
         CASE WHEN x.tot > 0 THEN o.amount * x.amt / x.tot ELSE o.amount / coalesce(x.n, 1) END,
         o.day,
         coalesce(asg.sid, bh.hid, CASE WHEN lower(btrim(coalesce(tk.role,''))) = 'manager' THEN o.person END, ts.head_id, o.person),
         x.c, o.person
  FROM pg_temp.lwb_tg_o o
  LEFT JOIN public.user_profiles tk ON tk.id = o.person
  LEFT JOIN public.lwb_salesmen ts ON ts.user_id = o.person
  LEFT JOIN LATERAL (SELECT a.salesman_id sid FROM public.lwb_customer_master m JOIN public.lwb_party_salesman a ON a.customer_id = m.id
                     WHERE upper(btrim(m.customer_name)) = o.party ORDER BY coalesce(m.is_active, true) DESC, a.assigned_at DESC LIMIT 1) asg ON true
  LEFT JOIN LATERAL (
    SELECT b.c, b.amt, sum(b.amt) OVER () tot, count(*) OVER () n FROM (
      SELECT sm.company_id c, sum(coalesce(i.approved_qty, i.ordered_qty, 0) * coalesce(i.rate, 0)) amt
      FROM public.order_items i
      LEFT JOIN LATERAL (SELECT s.company_id FROM public.sku_master s
                         WHERE upper(btrim(s.sku_name)) = upper(btrim(i.sku_name)) AND s.company_id IS NOT NULL LIMIT 1) sm ON true
      WHERE i.order_id = o.id GROUP BY 1) b) x ON true
  LEFT JOIN LATERAL (SELECT min(h.id::text)::uuid hid FROM public.user_profiles h JOIN public.lwb_user_companies u ON u.user_id = h.id
                     WHERE x.c IS NOT NULL AND u.company_id = x.c AND h.active AND lower(btrim(coalesce(h.role,''))) = 'manager'
                     HAVING count(*) = 1) bh ON true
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
               WHERE p.id = ANY(v_ids) AND (p.active OR EXISTS (SELECT 1 FROM pg_temp.lwb_tg_oc o WHERE o.person = p.id))),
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
    'o', (SELECT coalesce(jsonb_agg(jsonb_build_array(z.person, z.day, z.party, z.amt, z.pos, z.c, z.taker)), '[]'::jsonb)
          FROM (SELECT o.person, o.day, o.party, o.c, o.taker, round(sum(o.amount), 2) amt, count(*) pos FROM pg_temp.lwb_tg_oc o
                WHERE o.person = ANY(v_ids) GROUP BY 1,2,3,4,5) z),
    -- names of the logins who took orders for these people (salesman sees "Harsh took ₹X for you")
    'takers', (SELECT coalesce(jsonb_object_agg(p.id, coalesce(nullif(btrim(p.full_name),''),'User')), '{}'::jsonb) FROM public.user_profiles p
               WHERE p.id IN (SELECT o.taker FROM pg_temp.lwb_tg_oc o WHERE o.person = ANY(v_ids) AND o.taker IS NOT NULL)),
    'l', (SELECT coalesce(jsonb_agg(jsonb_build_array(z.person, z.day, z.sku, z.qty, z.amt)), '[]'::jsonb)
          FROM (SELECT o.person, o.day, upper(btrim(i.sku_name)) sku, sum(coalesce(i.approved_qty, i.ordered_qty, 0)) qty,
                       sum(coalesce(i.approved_qty, i.ordered_qty, 0) * coalesce(i.rate, 0)) amt
                FROM public.order_items i
                LEFT JOIN LATERAL (SELECT s.company_id FROM public.sku_master s
                                   WHERE upper(btrim(s.sku_name)) = upper(btrim(i.sku_name)) AND s.company_id IS NOT NULL LIMIT 1) sm ON true
                JOIN pg_temp.lwb_tg_oc o ON o.id = i.order_id AND o.c IS NOT DISTINCT FROM sm.company_id
                WHERE o.person = ANY(v_ids) AND nullif(btrim(i.sku_name),'') IS NOT NULL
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
             LEFT JOIN (SELECT o.person, sum(o.amount) a FROM pg_temp.lwb_tg_oc o WHERE o.day = v_today GROUP BY 1) x ON x.person = sm.id),
      t2 AS (SELECT sm.id, rank() OVER (ORDER BY coalesce(x.a,0) DESC) r FROM sm
             LEFT JOIN (SELECT o.person, sum(o.amount) a FROM pg_temp.lwb_tg_oc o GROUP BY 1) x ON x.person = sm.id)
      SELECT jsonb_build_object('today', jsonb_build_object('r', (SELECT t1.r FROM t1 WHERE t1.id = auth.uid()), 'n', (SELECT count(*) FROM t1)),
                                'range', jsonb_build_object('r', (SELECT t2.r FROM t2 WHERE t2.id = auth.uid()), 'n', (SELECT count(*) FROM t2)))));
  END IF;
  RETURN res;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_target_data(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_target_data(date, date) TO authenticated;

COMMIT;

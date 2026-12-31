-- LUXURY WRIST BRAND ERP — DAILY SALES REPORT ON WHATSAPP TO ADMIN (Mohit, 23 Dec 2026)
--
-- Every evening each Admin gets, for Coca-Cola and for Rajnigandha separately, two WhatsApp images:
--   1. who brought the sale: name, orders, cases / IC, amount, total
--   2. SKU-wise: product, size (Rajnigandha: MRP), cases / IC, amount, total
--   3. Direct Vehicle (31 Dec 2026): company truck straight to the party: today's orders and all that are still pending.
--      These orders are in no salesman's name and not in images 1 and 2. Sent only when there is one.
-- Run after lwb_direct_vehicle_apart_setup.sql (lwb_direct_pending_rows).
-- Rules (shown to Mohit in the preview):
--   sale = every order of the day that is not cancelled / rejected / deleted; not approved yet is in the total and shown below it
--   name = who took the order (orders.sales_person, else the login that made it), NOT the party's salesman (Sales Targets does that)
--   qty  = approved, else ordered; amount = order total shared over its lines
--   orders entered after the last report was sent are shown the next day in their own line, not in that day's total
-- Time and on / off: Reports > WhatsApp Reports (whatsapp-reports.html). Own switch, not the Close Day one.
-- Edge Function lwb-daily-whatsapp, body {sales: date} -> lwb_sales_day_claim(date); log lwb_daily_wa_log kind SALES_DAY.
-- Reads orders only. No order, stock, bill or money row changes. Runs by itself when merged. Safe to run again.

BEGIN;

ALTER TABLE public.lwb_daily_wa_config ADD COLUMN IF NOT EXISTS sales_on boolean NOT NULL DEFAULT true;
ALTER TABLE public.lwb_daily_wa_config ADD COLUMN IF NOT EXISTS sales_time time NOT NULL DEFAULT '19:00';

-- "740ML THUMS UP MRP 35" -> {p: THUMS UP, s: 740ML}; "RG 2.2GM 10/- (BOX MRP 540)" -> {p: RG 2.2GM 10/-, s: 540}
CREATE OR REPLACE FUNCTION public.lwb_sales_day_sku(p_sku text, p_box boolean)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $fn$
DECLARE k text := upper(btrim(coalesce(p_sku, ''))); n text; s text;
BEGIN
  IF p_box THEN
    s := coalesce(substring(k from 'MRP[^0-9]*([0-9]+)'), '');
    n := btrim(regexp_replace(regexp_replace(k, '\(?\s*(BOX\s*)?MRP.*$', ''), '\s+', ' ', 'g'), ' -(');
    -- keep the "/-" of a price at the end
    IF k LIKE n || '-%' AND n LIKE '%/' THEN n := n || '-'; END IF;
  ELSE
    s := coalesce(regexp_replace(substring(k from '[0-9]+(?:\.[0-9]+)?\s*(?:ML|LTR|L)\M'), '\s', '', 'g'), '');
    n := regexp_replace(k, 'MRP.*$', '');
    n := regexp_replace(n, '[0-9]+(\.[0-9]+)?\s*(ML|LTR|L)\M', ' ');
    n := regexp_replace(n, '[0-9]+\s*X\s*[0-9]+', ' ');
    n := regexp_replace(n, '\m(CAN|ZERO)\M', ' ', 'g');
    n := btrim(regexp_replace(n, '\s+', ' ', 'g'), ' -:');
    IF n = 'KINLEY' THEN n := 'KINLEY WATER'; END IF;
    n := n || CASE WHEN k ~ '\mZERO\M' THEN ' ZERO' ELSE '' END || CASE WHEN k ~ '\mCAN\M' THEN ' (CAN)' ELSE '' END;
  END IF;
  RETURN jsonb_build_object('p', coalesce(nullif(n, ''), k), 's', s);
END;
$fn$;

-- The images of one day: [{key, title, doc}]
CREATE OR REPLACE FUNCTION public.lwb_sales_day_docs(p_date date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  c record; out jsonb := '[]'::jsonb; rows jsonb; x jsonb; v_cut timestamptz; v_unit text; v_box boolean; v_nice text;
  v_dd text := to_char(p_date, 'DD/MM/YYYY'); t record; late record; lines jsonb;
  dv record; dp record; v_dv jsonb := '[]'::jsonb;
BEGIN
  -- when the report before this day went out (else that day at the set time)
  SELECT min(l.created_at) INTO v_cut FROM public.lwb_daily_wa_log l
  WHERE l.kind = 'SALES_DAY' AND NOT l.test AND l.status = 'SENT' AND l.report_date = p_date - 1;
  IF v_cut IS NULL THEN
    SELECT (p_date - 1 + g.sales_time) AT TIME ZONE 'Asia/Kolkata' INTO v_cut FROM public.lwb_daily_wa_config g WHERE g.id = 1;
  END IF;

  -- Direct Vehicle orders of the day and older ones entered after the last report
  SELECT coalesce(jsonb_agg(jsonb_build_object('o', o.id, 'late', (o.order_date::timestamptz AT TIME ZONE 'Asia/Kolkata')::date < p_date,
           'pend', public.lwb_order_pending(o.status::text), 'no', o.order_no, 'n', upper(btrim(coalesce(o.customer_name, '-'))),
           'q', coalesce(o.total_qty, 0), 'a', coalesce(o.total_amount, 0),
           'c', (SELECT s.company_id FROM public.order_items oi JOIN public.sku_master s ON upper(btrim(s.sku_name)) = upper(btrim(oi.sku_name))
                 WHERE oi.order_id = o.id AND s.company_id IS NOT NULL LIMIT 1)) ORDER BY o.order_no), '[]'::jsonb) INTO v_dv
  FROM public.orders o
  WHERE public.lwb_is_direct(o.transportation) AND lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled', 'rejected', 'deleted')
    AND ((o.order_date::timestamptz AT TIME ZONE 'Asia/Kolkata')::date = p_date
         OR ((o.order_date::timestamptz AT TIME ZONE 'Asia/Kolkata')::date < p_date AND o.created_at >= v_cut
             AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date <= p_date));

  FOR c IN SELECT co.id, upper(btrim(co.name::text)) AS name, upper(coalesce(co.pack_unit::text, '')) = 'BOX' AS box
           FROM public.lwb_companies co WHERE upper(co.name::text) LIKE 'COCA%' OR upper(co.name::text) LIKE 'RAJNI%'
           ORDER BY upper(co.name::text) LOOP
    v_box := c.box; v_unit := CASE WHEN v_box THEN 'BOX (IC)' ELSE 'CASES' END;
    v_nice := initcap(c.name);
    -- every line of this brand: orders of the day + older ones entered after the last report
    SELECT coalesce(jsonb_agg(jsonb_build_object('o', q.id, 'late', q.day < p_date, 'pend', q.pend, 'uid', q.uid, 'n', q.person,
             'sku', q.sku, 'q', q.qty, 'a', q.amt)), '[]'::jsonb) INTO lines
    FROM (
      SELECT o.id, (o.order_date::timestamptz AT TIME ZONE 'Asia/Kolkata')::date AS day,
             lower(btrim(coalesce(o.status, ''))) IN ('', 'pending', 'submitted', 'pending_manager', 'pending_approval', 'pending_review', 'new') AS pend,
             coalesce(sp.id, CASE WHEN nullif(btrim(o.sales_person), '') IS NULL THEN cb.id END) AS uid,
             upper(coalesce(nullif(btrim(o.sales_person), ''), nullif(btrim(cb.full_name), ''), 'Not set')) AS person,
             i.sku, i.cid, i.qty,
             CASE WHEN sum(i.amt) OVER (PARTITION BY o.id) > 0 THEN coalesce(o.total_amount, 0) * i.amt / sum(i.amt) OVER (PARTITION BY o.id) ELSE 0 END AS amt
      FROM public.orders o
      LEFT JOIN public.user_profiles cb ON cb.id = o.created_by
      LEFT JOIN LATERAL (SELECT p.id FROM public.user_profiles p WHERE nullif(btrim(o.sales_person), '') IS NOT NULL
                         AND upper(btrim(p.full_name)) = upper(btrim(o.sales_person)) ORDER BY p.active DESC LIMIT 1) sp ON true
      JOIN LATERAL (
        SELECT upper(btrim(oi.sku_name)) AS sku, coalesce(oi.approved_qty, oi.ordered_qty, 0)::numeric AS qty,
               coalesce(oi.approved_qty, oi.ordered_qty, 0)::numeric * coalesce(oi.rate, 0) AS amt,
               (SELECT s.company_id FROM public.sku_master s WHERE upper(btrim(s.sku_name)) = upper(btrim(oi.sku_name)) AND s.company_id IS NOT NULL LIMIT 1) AS cid
        FROM public.order_items oi WHERE oi.order_id = o.id) i ON true
      WHERE lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled', 'rejected', 'deleted')
        AND NOT public.lwb_is_direct(o.transportation)  -- in its own image, in no salesman's name
        AND ((o.order_date::timestamptz AT TIME ZONE 'Asia/Kolkata')::date = p_date
             OR ((o.order_date::timestamptz AT TIME ZONE 'Asia/Kolkata')::date < p_date AND o.created_at >= v_cut
                 AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date <= p_date))
    ) q WHERE q.cid = c.id AND q.qty <> 0;

    SELECT count(DISTINCT l->>'o') AS pos, coalesce(sum((l->>'q')::numeric), 0) AS q, coalesce(sum((l->>'a')::numeric), 0) AS a,
           count(DISTINCT l->>'o') FILTER (WHERE (l->>'pend')::boolean) AS pn, coalesce(sum((l->>'a')::numeric) FILTER (WHERE (l->>'pend')::boolean), 0) AS pa
      INTO t FROM jsonb_array_elements(lines) l WHERE NOT (l->>'late')::boolean;
    SELECT count(DISTINCT l->>'o') AS pos, coalesce(sum((l->>'a')::numeric), 0) AS a INTO late
      FROM jsonb_array_elements(lines) l WHERE (l->>'late')::boolean;

    -- 1. who brought it. The brand's salesmen and their Sales Head are always listed, also with no sale.
    WITH team AS (
      SELECT p.id FROM public.user_profiles p JOIN public.lwb_user_companies u ON u.user_id = p.id AND u.company_id = c.id
      WHERE p.active AND lower(btrim(p.role)) IN ('sales', 'salesman')),
    heads AS (SELECT DISTINCT s.head_id AS id FROM public.lwb_salesmen s WHERE s.head_id IS NOT NULL),
    listed AS (
      SELECT p.id, upper(btrim(p.full_name)) AS n FROM public.user_profiles p
      WHERE p.active AND (p.id IN (SELECT id FROM team) OR p.id IN (SELECT s.head_id FROM public.lwb_salesmen s JOIN team ON team.id = s.user_id))),
    sold AS (
      SELECT nullif(l->>'uid', '')::uuid AS id, l->>'n' AS n, count(DISTINCT l->>'o') AS pos, sum((l->>'q')::numeric) AS q, sum((l->>'a')::numeric) AS a
      FROM jsonb_array_elements(lines) l WHERE NOT (l->>'late')::boolean GROUP BY 1, 2),
    al AS (
      SELECT * FROM sold UNION ALL
      SELECT li.id, li.n, 0, 0, 0 FROM listed li WHERE NOT EXISTS (SELECT 1 FROM sold WHERE sold.id = li.id))
    SELECT coalesce(jsonb_agg(jsonb_build_array('tr', jsonb_build_array(al.n || CASE WHEN al.id IN (SELECT id FROM heads) THEN ' (SALES HEAD)' ELSE '' END,
             al.pos::text, public.lwb_wa_num(al.q), CASE WHEN al.pos = 0 THEN 'No sale' ELSE public.lwb_wa_num(al.a) END), false,
             CASE WHEN al.pos = 0 THEN 'r' END) ORDER BY al.a DESC, al.pos DESC, al.n), '[]'::jsonb) INTO x FROM al;
    rows := jsonb_build_array(jsonb_build_array('kv', 'Date', v_dd), jsonb_build_array('th', jsonb_build_array('NAME', 'ORDERS', v_unit, 'AMOUNT')))
      || CASE WHEN jsonb_array_length(x) = 0 THEN jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('No sale today', '0', '0', '0'), false, 'r')) ELSE x END
      || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('TOTAL', t.pos::text, public.lwb_wa_num(t.q), public.lwb_wa_inr(t.a)), true));
    IF t.pn > 0 THEN
      rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Not approved yet',
        t.pn || CASE WHEN t.pn = 1 THEN ' order · ' ELSE ' orders · ' END || public.lwb_wa_inr(t.pa) || ' (in total)', 'r'));
    END IF;
    IF late.pos > 0 THEN
      rows := rows || jsonb_build_array(jsonb_build_array('kv', 'After last report',
        late.pos || CASE WHEN late.pos = 1 THEN ' order · ' ELSE ' orders · ' END || public.lwb_wa_inr(late.a) || ' (not in total)', 'b'));
    END IF;
    SELECT count(*) AS pos, coalesce(sum((l->>'a')::numeric), 0) AS a INTO dv
      FROM jsonb_array_elements(v_dv) l WHERE NOT (l->>'late')::boolean AND l->>'c' = c.id::text;
    IF dv.pos > 0 THEN
      rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Direct Vehicle',
        dv.pos || CASE WHEN dv.pos = 1 THEN ' order · ' ELSE ' orders · ' END || public.lwb_wa_inr(dv.a) || ' (not in total)', 'b'));
    END IF;
    out := out || jsonb_build_array(jsonb_build_object('key', lower(split_part(c.name, '-', 1)) || '-people', 'title', v_nice || ' sales today',
      'doc', jsonb_build_object('who', c.name || ' · SALES TODAY', 'rows', rows)));

    -- 2. SKU-wise: products by quantity, sizes small to big. Nothing sold = no second image.
    CONTINUE WHEN t.pos = 0;
    WITH s AS (
      SELECT public.lwb_sales_day_sku(l->>'sku', v_box) AS k, (l->>'q')::numeric AS q, (l->>'a')::numeric AS a
      FROM jsonb_array_elements(lines) l WHERE NOT (l->>'late')::boolean),
    g AS (SELECT k->>'p' AS p, k->>'s' AS sz, sum(q) AS q, sum(a) AS a FROM s GROUP BY 1, 2),
    z AS (SELECT g.*, sum(g.q) OVER (PARTITION BY g.p) AS pq,
                 coalesce(substring(g.sz from '^[0-9]+(?:\.[0-9]+)?')::numeric, 0) * CASE WHEN g.sz ~ 'ML$' THEN 1 ELSE 1000 END AS ord FROM g)
    SELECT jsonb_agg(jsonb_build_array('tr', jsonb_build_array(z.p, z.sz, public.lwb_wa_num(z.q), public.lwb_wa_num(z.a))) ORDER BY z.pq DESC, z.p, z.ord) INTO x FROM z;
    rows := jsonb_build_array(jsonb_build_array('kv', 'Date', v_dd),
        jsonb_build_array('th', jsonb_build_array('PRODUCT', CASE WHEN v_box THEN 'MRP' ELSE 'SIZE' END, v_unit, 'AMOUNT')))
      || x || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('TOTAL', '', public.lwb_wa_num(t.q), public.lwb_wa_inr(t.a)), true));
    out := out || jsonb_build_array(jsonb_build_object('key', lower(split_part(c.name, '-', 1)) || '-sku', 'title', v_nice || ' SKU-wise sales',
      'doc', jsonb_build_object('who', c.name || ' · SKU-WISE', 'rows', rows)));
  END LOOP;

  -- 3. Direct Vehicle: today's orders, then every one that has not reached its party
  SELECT count(*) AS pos, coalesce(sum(r.cases), 0) AS q, coalesce(sum(r.amount), 0) AS a INTO dp FROM public.lwb_direct_pending_rows() r;
  IF jsonb_array_length(v_dv) > 0 OR dp.pos > 0 THEN
    SELECT count(*) AS pos, coalesce(sum((l->>'q')::numeric), 0) AS q, coalesce(sum((l->>'a')::numeric), 0) AS a,
           count(*) FILTER (WHERE (l->>'pend')::boolean) AS pn, coalesce(sum((l->>'a')::numeric) FILTER (WHERE (l->>'pend')::boolean), 0) AS pa
      INTO t FROM jsonb_array_elements(v_dv) l WHERE NOT (l->>'late')::boolean;
    SELECT count(*) AS pos, coalesce(sum((l->>'a')::numeric), 0) AS a INTO late FROM jsonb_array_elements(v_dv) l WHERE (l->>'late')::boolean;
    SELECT coalesce(jsonb_agg(jsonb_build_array('tr', jsonb_build_array(l->>'n', l->>'no', public.lwb_wa_num((l->>'q')::numeric),
             public.lwb_wa_num((l->>'a')::numeric)), false) ORDER BY (l->>'a')::numeric DESC, l->>'no'), '[]'::jsonb) INTO x
      FROM jsonb_array_elements(v_dv) l WHERE NOT (l->>'late')::boolean;
    rows := jsonb_build_array(jsonb_build_array('kv', 'Date', v_dd), jsonb_build_array('sec', 'Orders today'));
    IF t.pos = 0 THEN
      rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Orders', 'No Direct Vehicle order today'));
    ELSE
      rows := rows || jsonb_build_array(jsonb_build_array('th', jsonb_build_array('PARTY', 'PO', 'CASES', 'AMOUNT'))) || x
        || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('TOTAL', t.pos::text, public.lwb_wa_num(t.q), public.lwb_wa_inr(t.a)), true));
    END IF;
    IF t.pn > 0 THEN
      rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Not approved yet',
        t.pn || CASE WHEN t.pn = 1 THEN ' order · ' ELSE ' orders · ' END || public.lwb_wa_inr(t.pa) || ' (in total)', 'r'));
    END IF;
    IF late.pos > 0 THEN
      rows := rows || jsonb_build_array(jsonb_build_array('kv', 'After last report',
        late.pos || CASE WHEN late.pos = 1 THEN ' order · ' ELSE ' orders · ' END || public.lwb_wa_inr(late.a) || ' (not in total)', 'b'));
    END IF;
    rows := rows || jsonb_build_array(jsonb_build_array('sec', 'Delivery pending'));
    IF dp.pos = 0 THEN
      rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Pending', 'Nothing pending', 'g'));
    ELSE
      SELECT jsonb_agg(jsonb_build_array('tr', jsonb_build_array(to_char(z.day, 'DD/MM') || ' · ' || z.party, z.order_no, public.lwb_wa_num(z.cases),
               public.lwb_wa_num(z.amount)), false) ORDER BY z.day, z.order_no) INTO x
        FROM (SELECT * FROM public.lwb_direct_pending_rows() r ORDER BY r.day, r.order_no LIMIT 20) z;
      rows := rows || jsonb_build_array(jsonb_build_array('th', jsonb_build_array('PARTY', 'PO', 'CASES', 'AMOUNT'))) || x;
      IF dp.pos > 20 THEN rows := rows || jsonb_build_array(jsonb_build_array('kv', 'More', (dp.pos - 20) || ' newer orders')); END IF;
      rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('TOTAL PENDING', dp.pos::text, public.lwb_wa_num(dp.q), public.lwb_wa_inr(dp.a)), true));
    END IF;
    out := out || jsonb_build_array(jsonb_build_object('key', 'direct-vehicle', 'title', 'Direct Vehicle',
      'doc', jsonb_build_object('who', 'DIRECT VEHICLE', 'rows', rows)));
  END IF;
  RETURN out;
END;
$fn$;

-- Edge Function: what to send. p_test_user = only to that Admin, marked test. Each image once a day per Admin; FAILED may go again.
CREATE OR REPLACE FUNCTION public.lwb_sales_day_claim(p_date date, p_test_user uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE d jsonb; u record; v_id bigint; out jsonb := '[]'::jsonb; docs jsonb := public.lwb_sales_day_docs(p_date);
BEGIN
  FOR u IN SELECT p.id, coalesce(nullif(btrim(p.full_name), ''), 'Admin') AS name, public.lwb_daily_wa_mobile(p.mobile::text) AS mobile
           FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'admin'
             AND (p_test_user IS NULL OR p.id = p_test_user) AND public.lwb_daily_wa_mobile(p.mobile::text) IS NOT NULL LOOP
    FOR d IN SELECT e FROM jsonb_array_elements(docs) WITH ORDINALITY z(e, n) ORDER BY n LOOP
      v_id := NULL;
      INSERT INTO public.lwb_daily_wa_log(report_date, kind, report_key, user_id, name, mobile, test)
      VALUES (p_date, 'SALES_DAY', d->>'key', u.id, u.name || ' (' || (d->>'title') || ')', right(u.mobile, 4), p_test_user IS NOT NULL)
      ON CONFLICT (report_date, kind, report_key, user_id) WHERE NOT test DO NOTHING RETURNING id INTO v_id;
      IF v_id IS NULL THEN
        UPDATE public.lwb_daily_wa_log l SET status = 'QUEUED', error = NULL, created_at = now()
        WHERE l.report_date = p_date AND l.kind = 'SALES_DAY' AND l.report_key = d->>'key' AND l.user_id = u.id AND NOT l.test AND l.status = 'FAILED'
        RETURNING l.id INTO v_id;
      END IF;
      CONTINUE WHEN v_id IS NULL;
      out := out || jsonb_build_array(jsonb_build_object('id', v_id, 'to', '91' || u.mobile, 'kind', 'SALES_DAY', 'title', d->>'title', 'doc', d->'doc', 'pdf', false));
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('date', p_date, 'test', p_test_user IS NOT NULL,
    'template', (SELECT template FROM public.lwb_daily_wa_config WHERE id = 1),
    'template_doc', (SELECT template_doc FROM public.lwb_daily_wa_config WHERE id = 1),
    'lang', (SELECT lang FROM public.lwb_daily_wa_config WHERE id = 1), 'messages', out);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_sales_day_call(p_date date, p_test_user uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE c public.lwb_daily_wa_config;
BEGIN
  SELECT * INTO c FROM public.lwb_daily_wa_config WHERE id = 1;
  IF c.id IS NULL OR to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL THEN RETURN false; END IF;
  EXECUTE 'SELECT net.http_post(url := $1, body := $3, params := ''{}''::jsonb, headers := $2, timeout_milliseconds := 120000)'
    USING c.project_url || '/functions/v1/lwb-daily-whatsapp',
          jsonb_build_object('Content-Type', 'application/json', 'x-lwb-wa-secret', c.webhook_secret),
          jsonb_strip_nulls(jsonb_build_object('sales', p_date::text, 'test_user', p_test_user));
  RETURN true;
END;
$fn$;

-- cron every 5 minutes: from the set time, for one hour, while an image is not sent (also tries a failed one again).
CREATE OR REPLACE FUNCTION public.lwb_sales_day_tick(p_now timestamptz DEFAULT now())
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE c public.lwb_daily_wa_config; v_ist timestamp := p_now AT TIME ZONE 'Asia/Kolkata'; v_day date := v_ist::date;
BEGIN
  SELECT * INTO c FROM public.lwb_daily_wa_config WHERE id = 1;
  IF c.id IS NULL OR NOT c.sales_on OR v_ist < v_day + c.sales_time OR v_ist >= v_day + c.sales_time + interval '1 hour' THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_daily_wa_log l WHERE l.kind = 'SALES_DAY' AND NOT l.test AND l.report_date = v_day)
     AND NOT EXISTS (SELECT 1 FROM public.lwb_daily_wa_log l WHERE l.kind = 'SALES_DAY' AND NOT l.test AND l.report_date = v_day AND l.status = 'FAILED') THEN
    RETURN false;
  END IF;
  RETURN public.lwb_sales_day_call(v_day);
END;
$fn$;

-- WhatsApp Reports page (Admin)
CREATE OR REPLACE FUNCTION public.lwb_sales_day_page(p_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_daily_wa_admin() THEN RAISE EXCEPTION 'WhatsApp Reports is for Admin only'; END IF;
  RETURN (SELECT jsonb_build_object('on', c.sales_on, 'time', to_char(c.sales_time, 'HH24:MI'),
            'docs', public.lwb_sales_day_docs(coalesce(p_date, (now() AT TIME ZONE 'Asia/Kolkata')::date)))
          FROM public.lwb_daily_wa_config c WHERE c.id = 1);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_sales_day_save(p_on boolean, p_time text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_t time;
BEGIN
  IF NOT public.lwb_daily_wa_admin() THEN RAISE EXCEPTION 'Only Admin can change WhatsApp Reports'; END IF;
  BEGIN v_t := btrim(p_time)::time; EXCEPTION WHEN others THEN v_t := NULL; END;
  IF v_t IS NULL OR v_t > time '22:55' THEN RAISE EXCEPTION 'Choose a time up to 10:55 PM'; END IF;
  UPDATE public.lwb_daily_wa_config SET sales_on = coalesce(p_on, false), sales_time = v_t, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_sales_day_test(p_date date)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_daily_wa_admin() THEN RAISE EXCEPTION 'Only Admin can send WhatsApp Reports'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND public.lwb_daily_wa_mobile(p.mobile::text) IS NOT NULL) THEN
    RAISE EXCEPTION 'Your login has no Login Mobile. Add it in Manage Users first.';
  END IF;
  IF NOT public.lwb_sales_day_call(coalesce(p_date, (now() AT TIME ZONE 'Asia/Kolkata')::date), auth.uid()) THEN
    RAISE EXCEPTION 'Sending is not set up on the server (pg_net)';
  END IF;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_sales_day_sku(text, boolean), public.lwb_sales_day_docs(date), public.lwb_sales_day_claim(date, uuid),
  public.lwb_sales_day_call(date, uuid), public.lwb_sales_day_tick(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_sales_day_page(date), public.lwb_sales_day_save(boolean, text), public.lwb_sales_day_test(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_sales_day_page(date), public.lwb_sales_day_save(boolean, text), public.lwb_sales_day_test(date) TO authenticated;
DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.lwb_sales_day_claim(date, uuid) TO service_role;
  END IF;
END $g$;

DO $c$ BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lwb_sales_day_whatsapp') THEN
      PERFORM cron.schedule('lwb_sales_day_whatsapp', '*/5 * * * *', 'SELECT public.lwb_sales_day_tick()');
    END IF;
  END IF;
END $c$;

COMMIT;

NOTIFY pgrst, 'reload schema';

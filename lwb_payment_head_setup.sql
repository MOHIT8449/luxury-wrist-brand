-- LUXURY WRIST BRAND ERP — SALES HEAD TASK: OUTSTANDING, SALES, VEHICLE, DRIVER + 8 PM REPORT (Mohit, voice, 28 Dec 2026)
--
-- Mohit: Admin > HARSH GOLAKIYA > the other Sales Heads and all salesmen. Whoever makes the sale (Rajnigandha too), the
-- party's payment is followed up by one person: the answer of every party is saved, and Admin gets one report every night.
--
-- The head = the Sales Head with other Sales Heads under them in Team tree ("Reports to", lwb_task_boss). No name is written
-- here: change the tree and the work moves. Nobody there = nothing happens.
--
--   lwb_payment_follow          every answer: PROMISE (date), PAID, BILL (bill problem), NO_ANSWER; asked again on next_on
--   lwb_payment_head_report     one report a day, kept as it was sent
--   lwb_payment_head_board()    the page (head and Admin): every party with money due, seller, days, last answer, state
--   lwb_payment_head_answer     save an answer          lwb_payment_head_send   send today's report to Admin
--   lwb_payment_head_home       the 4 icons of the day   lwb_payment_head_sales(day)   who sold how much, by brand
--   lwb_payment_head_move(day)  own vehicles and drivers: tons loaded, delivered, not used (from lwb_vehicle_day)
--   lwb_payment_head_why        reason for a vehicle not used / a driver who did no delivery (lwb_payment_head_why_save)
--   lwb_payment_head_past(day)  an old report           lwb_payment_head_ask    Admin: remind the head
--   lwb_payment_head_tick(k)    cron: 10 AM reminder to the head, 8 PM report by itself if it was not sent (not on Sunday)
--   lwb_task_os_sync            parties without a salesman go to the head's "Collect payment" task, not to Admin
--
-- To answer = due over Rs 1,000 and oldest unpaid bill 15 days or more, or the day given has come and it is still unpaid.
-- The names start with lwb_payment_ so the Payment hide switch covers them (lwb_pay_hide_blocks).
-- Run after lwb_task_tree_setup.sql, lwb_vehicle_day_setup.sql, lwb_task_auto_links_setup.sql, lwb_cash_sale_dues_setup.sql. If one of the last two runs
-- again, run this again. Safe to run again.
SET lock_timeout = '20s';
BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_payment_follow (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  party   text NOT NULL CHECK (length(party) BETWEEN 1 AND 200),
  answer  text NOT NULL CHECK (answer IN ('PROMISE','PAID','BILL','NO_ANSWER')),
  next_on date NOT NULL,
  note    text CHECK (length(note) <= 300),
  due     numeric(14,2) NOT NULL,
  by_id   uuid NOT NULL,
  by_name text,
  at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_payment_follow_party_idx ON public.lwb_payment_follow(party, id DESC);
CREATE TABLE IF NOT EXISTS public.lwb_payment_head_report (
  day     date PRIMARY KEY,
  head_id uuid NOT NULL,
  head_name text,
  note    text CHECK (length(note) <= 500),
  by_itself boolean NOT NULL DEFAULT false,
  data    jsonb NOT NULL,
  at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.lwb_payment_head_why (
  day     date NOT NULL,
  kind    text NOT NULL CHECK (kind IN ('VEHICLE','DRIVER')),
  ref     text NOT NULL CHECK (length(ref) BETWEEN 1 AND 60),
  why     text NOT NULL CHECK (length(why) BETWEEN 2 AND 120),
  by_name text,
  at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, kind, ref)
);
ALTER TABLE public.lwb_payment_head_why ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_payment_follow ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_payment_head_report ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_payment_head_why, public.lwb_payment_follow, public.lwb_payment_head_report FROM PUBLIC, anon, authenticated;

-- The Sales Head with the most active Sales Heads directly under them, and no Sales Head above.
CREATE OR REPLACE FUNCTION public.lwb_payment_head()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT h.id FROM public.lwb_task_boss b
  JOIN public.user_profiles u ON u.id = b.user_id AND u.active AND lower(btrim(u.role)) = 'manager'
  JOIN public.user_profiles h ON h.id = b.boss_id AND h.active AND lower(btrim(h.role)) = 'manager'
  WHERE NOT EXISTS (SELECT 1 FROM public.lwb_task_boss x JOIN public.user_profiles y ON y.id = x.boss_id AND y.active AND lower(btrim(y.role)) = 'manager'
                    WHERE x.user_id = h.id)
  GROUP BY h.id, h.full_name ORDER BY count(*) DESC, h.full_name LIMIT 1
$fn$;

-- HEAD / ADMIN / '' for the login
CREATE OR REPLACE FUNCTION public.lwb_payment_head_me()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce((SELECT CASE WHEN lower(btrim(p.role)) = 'admin' THEN 'ADMIN' WHEN p.id = public.lwb_payment_head() THEN 'HEAD' ELSE '' END
                   FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active), '')
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_payment_head_brands()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'unit', CASE WHEN upper(coalesce(c.pack_unit::text, '')) = 'BOX' THEN 'IC' ELSE 'cs' END) ORDER BY c.name), '[]'::jsonb)
  FROM public.lwb_companies c
$fn$;

-- One row per party with money due, or paid today. Read as the login, so the ledger's own rules hold.
CREATE OR REPLACE FUNCTION public.lwb_payment_head_rows()
RETURNS TABLE(party text, due numeric, age integer, got numeric, seller_id uuid, seller text, seller_role text, mobile text,
              answer text, next_on date, note text, ans_at timestamptz, ans_by text, promises integer, state text, brands jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today),
  l AS MATERIALIZED (
    SELECT x.entry_date, x.entry_kind LIKE '%PAYMENT' AS pay, upper(regexp_replace(btrim(x.customer_name), '\s+', ' ', 'g')) AS party,
      coalesce(x.debit, 0) AS debit, coalesce(x.credit, 0) AS credit, x.order_no, x.created_at, coalesce(x.company_id::text, '') AS cid
    FROM public.lwb_party_ledger_b() x WHERE nullif(btrim(coalesce(x.customer_name, '')), '') IS NOT NULL),
  b AS (
    SELECT l.party, round(sum(l.debit - l.credit), 2) AS due, coalesce(sum(l.credit) FILTER (WHERE l.pay AND l.entry_date = d.today), 0) AS got,
      (array_agg(l.order_no ORDER BY l.entry_date DESC, l.created_at DESC NULLS LAST) FILTER (WHERE l.debit > 0 AND l.order_no IS NOT NULL))[1] AS last_po
    FROM l CROSS JOIN d GROUP BY l.party),
  -- days since the oldest bill still unpaid (the newest bills cover the balance first), as in lwb_task_os_sync;
  -- a small rest of an old bill (up to Rs 500 and 2% of the due) does not make the party old
  a AS (
    SELECT z.party, min(z.entry_date) AS since FROM (
      SELECT l.party, l.entry_date, sum(l.debit) OVER (PARTITION BY l.party ORDER BY l.entry_date DESC ROWS UNBOUNDED PRECEDING) - l.debit AS before
      FROM l WHERE l.debit > 0) z JOIN b ON b.party = z.party WHERE z.before < b.due - least(500, b.due * 0.02) GROUP BY z.party),
  f AS (SELECT DISTINCT ON (x.party) x.* FROM public.lwb_payment_follow x ORDER BY x.party, x.id DESC),
  -- paid what was due when it was answered (up to Rs 500 and 2% short): that answer is finished
  k AS (
    SELECT f.party FROM f JOIN l ON l.party = f.party AND l.pay AND l.created_at > f.at
    GROUP BY f.party, f.due HAVING sum(l.credit) >= f.due - least(500, f.due * 0.02)),
  -- due of each brand ('' = brand not set); a brand can be in advance while the other is due
  c AS (SELECT z.party, jsonb_object_agg(z.cid, z.v) AS brands, bool_or(z.v > 1) AS owes FROM (
      SELECT l.party, l.cid, round(sum(l.debit - l.credit), 2) AS v FROM l GROUP BY l.party, l.cid) z WHERE abs(z.v) > 1 GROUP BY z.party),
  m AS (
    SELECT DISTINCT ON (z.p) z.p, z.mobile, s.salesman_id FROM (
      SELECT upper(regexp_replace(btrim(c.customer_name), '\s+', ' ', 'g')) AS p, c.id, c.mobile FROM public.lwb_customer_master c) z
    LEFT JOIN public.lwb_party_salesman s ON s.customer_id = z.id ORDER BY z.p, s.salesman_id NULLS LAST)
  SELECT b.party, b.due, (d.today - a.since)::integer, b.got, u.id, coalesce(nullif(btrim(u.full_name), ''), nullif(btrim(o.sales_person::text), '')), lower(btrim(u.role)),
    right(regexp_replace(coalesce(nullif(btrim(m.mobile), ''), substring(b.party FROM '\(([6-9][0-9]{9})\)$'), ''), '\D', '', 'g'), 10),
    f.answer, f.next_on, f.note, f.at, f.by_name,
    (SELECT count(*)::integer FROM public.lwb_payment_follow x WHERE x.party = b.party AND x.answer = 'PROMISE' AND x.at > now() - interval '60 days'),
    CASE WHEN b.due <= 1 THEN 'CLEAR'
         WHEN b.due <= 1000 THEN 'LATER'
         WHEN f.party IS NOT NULL AND k.party IS NULL THEN
           CASE WHEN f.next_on > d.today THEN 'WAIT' WHEN f.answer <> 'PROMISE' THEN 'ASK' WHEN f.next_on = d.today THEN 'TODAY' ELSE 'BROKEN' END
         WHEN d.today - a.since >= 15 THEN 'ASK' ELSE 'LATER' END,
    coalesce(c.brands, '{}'::jsonb)
  FROM b CROSS JOIN d
  LEFT JOIN a ON a.party = b.party LEFT JOIN f ON f.party = b.party LEFT JOIN k ON k.party = b.party LEFT JOIN m ON m.p = b.party LEFT JOIN c ON c.party = b.party
  LEFT JOIN public.orders o ON o.order_no::text = b.last_po
  LEFT JOIN public.user_profiles u ON u.id = coalesce(m.salesman_id, o.created_by) AND u.active
  WHERE b.due > 1 OR b.got > 0 OR c.owes
$fn$;

-- Totals + parties + today's answers. Also what is kept in the report.
CREATE OR REPLACE FUNCTION public.lwb_payment_head_data()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH r AS MATERIALIZED (SELECT * FROM public.lwb_payment_head_rows()),
  d AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today)
  SELECT jsonb_build_object(
    'sum', (SELECT jsonb_build_object('due', coalesce(sum(r.due) FILTER (WHERE r.due > 1), 0), 'parties', count(*) FILTER (WHERE r.due > 1),
        'got', coalesce(sum(r.got), 0), 'paid_by', count(*) FILTER (WHERE r.got > 0),
        'over30', coalesce(sum(r.due) FILTER (WHERE r.due > 1 AND r.age > 30), 0), 'over30_n', count(*) FILTER (WHERE r.due > 1 AND r.age > 30),
        'todo', count(*) FILTER (WHERE r.state IN ('ASK','TODAY','BROKEN')), 'broken', count(*) FILTER (WHERE r.state = 'BROKEN')) FROM r),
    'rows', (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY array_position(ARRAY['BROKEN','TODAY','ASK','WAIT','LATER','CLEAR'], r.state), r.age DESC NULLS LAST, r.due DESC), '[]'::jsonb)
      FROM r WHERE r.due > 1 OR EXISTS (SELECT 1 FROM jsonb_each_text(r.brands) e WHERE e.value::numeric > 1)),
    'brands', public.lwb_payment_head_brands(),
    'answers', (SELECT coalesce(jsonb_agg(jsonb_build_object('party', f.party, 'answer', f.answer, 'next_on', f.next_on, 'note', f.note, 'due', f.due, 'at', f.at) ORDER BY f.due DESC), '[]'::jsonb)
      FROM (SELECT DISTINCT ON (x.party) x.* FROM public.lwb_payment_follow x, d WHERE (x.at AT TIME ZONE 'Asia/Kolkata')::date = d.today ORDER BY x.party, x.id DESC) f))
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_payment_head_board()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_me text := public.lwb_payment_head_me(); v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF v_me = '' THEN RAISE EXCEPTION 'Only Admin and the head of all sales can open this page.'; END IF;
  RETURN jsonb_build_object('me', v_me, 'today', v_day,
    'head', (SELECT jsonb_build_object('id', p.id, 'name', p.full_name) FROM public.user_profiles p WHERE p.id = public.lwb_payment_head()),
    'report', (SELECT jsonb_build_object('at', r.at, 'note', r.note, 'by_itself', r.by_itself) FROM public.lwb_payment_head_report r WHERE r.day = v_day),
    'days', (SELECT coalesce(jsonb_agg(z.day ORDER BY z.day DESC), '[]'::jsonb) FROM (SELECT r.day FROM public.lwb_payment_head_report r WHERE r.day < v_day ORDER BY r.day DESC LIMIT 14) z))
    || public.lwb_payment_head_data();
END;
$fn$;

-- Sales of one day: who took the orders, by brand. Same rules as the evening WhatsApp report (lwb_sales_day_docs): not cancelled,
-- approved else ordered quantity, order total shared over its lines, person = who took the order. Every seller is listed.
CREATE OR REPLACE FUNCTION public.lwb_payment_head_sales(p_day date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_day date := coalesce(p_day, (now() AT TIME ZONE 'Asia/Kolkata')::date); v_out jsonb;
BEGIN
  IF public.lwb_payment_head_me() = '' THEN RAISE EXCEPTION 'Only Admin and the head of all sales can open this page.'; END IF;
  WITH o AS MATERIALIZED (
    SELECT q.id, q.order_no::text AS no, q.customer_name::text AS party, coalesce(q.total_amount, 0) AS amt, lower(btrim(coalesce(q.status, ''))) AS st,
      upper(coalesce(nullif(btrim(q.sales_person::text), ''), nullif(btrim(cb.full_name), ''), 'Not set')) AS person, q.created_at
    FROM public.orders q LEFT JOIN public.user_profiles cb ON cb.id = q.created_by
    WHERE (q.order_date::timestamptz AT TIME ZONE 'Asia/Kolkata')::date = v_day AND lower(btrim(coalesce(q.status, ''))) NOT IN ('cancelled','canceled','rejected','deleted')),
  i AS (
    SELECT o.id, o.amt, coalesce((SELECT s.company_id::text FROM public.sku_master s WHERE upper(btrim(s.sku_name)) = upper(btrim(oi.sku_name)) AND s.company_id IS NOT NULL LIMIT 1), '') AS cid,
      coalesce(oi.approved_qty, oi.ordered_qty, 0) AS qty, coalesce(oi.approved_qty, oi.ordered_qty, 0) * coalesce(oi.rate, 0) AS v
    FROM o JOIN public.order_items oi ON oi.order_id = o.id),
  b AS (   -- order x brand
    SELECT z.id, z.cid, z.qty, CASE WHEN sum(z.v) OVER (PARTITION BY z.id) > 0 THEN round(z.amt * z.v / sum(z.v) OVER (PARTITION BY z.id), 2) ELSE 0 END AS amt
    FROM (SELECT i.id, i.cid, max(i.amt) AS amt, sum(i.qty) AS qty, sum(i.v) AS v FROM i GROUP BY i.id, i.cid) z WHERE z.qty <> 0),
  x AS (
    SELECT o.*, o.st IN ('', 'pending', 'submitted', 'pending_manager', 'pending_approval', 'pending_review', 'new') AS wait,
      coalesce((SELECT jsonb_object_agg(b.cid, jsonb_build_object('qty', b.qty, 'amount', b.amt)) FROM b WHERE b.id = o.id), '{}'::jsonb) AS brands FROM o),
  p AS (
    SELECT DISTINCT upper(btrim(u.full_name)) AS person FROM public.user_profiles u
    WHERE u.active AND nullif(btrim(u.full_name), '') IS NOT NULL AND (lower(btrim(u.role)) IN ('sales','salesman') OR lower(btrim(u.role)) = 'manager')
    UNION SELECT x.person FROM x)
  SELECT jsonb_build_object('day', v_day, 'brands', public.lwb_payment_head_brands(),
    'sum', (SELECT jsonb_build_object('orders', count(*), 'amount', coalesce(sum(x.amt), 0), 'wait', count(*) FILTER (WHERE x.wait), 'wait_amount', coalesce(sum(x.amt) FILTER (WHERE x.wait), 0),
        'sellers', count(DISTINCT x.person), 'parties', count(DISTINCT upper(btrim(x.party)))) FROM x),
    'people', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', p.person,
        'role', (SELECT lower(btrim(u.role)) FROM public.user_profiles u WHERE upper(btrim(u.full_name)) = p.person ORDER BY u.active DESC LIMIT 1),
        'orders', coalesce(t.n, 0), 'amount', coalesce(t.a, 0)) ORDER BY coalesce(t.a, 0) DESC, p.person), '[]'::jsonb)
      FROM p LEFT JOIN (SELECT x.person, count(*) AS n, sum(x.amt) AS a FROM x GROUP BY x.person) t ON t.person = p.person),
    'orders', (SELECT coalesce(jsonb_agg(jsonb_build_object('no', x.no, 'party', x.party, 'person', x.person, 'amount', x.amt, 'wait', x.wait, 'status', x.st, 'brands', x.brands) ORDER BY x.created_at DESC), '[]'::jsonb) FROM x))
  INTO v_out;
  RETURN v_out;
END;
$fn$;

-- Vehicles and drivers of one day, from the Vehicle Report's own list (lwb_vehicle_day): loaded that day, delivered that day,
-- still out from the last 7 days, given but not loaded. Own goods vehicles (not forklift / two wheeler) and own drivers are always
-- listed, so "did no work" shows. Party's own vehicles and company trucks are only counted.
CREATE OR REPLACE FUNCTION public.lwb_payment_head_move(p_day date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_day date := coalesce(p_day, v_today); src jsonb; v_out jsonb;
BEGIN
  IF public.lwb_payment_head_me() = '' THEN RAISE EXCEPTION 'Only Admin and the head of all sales can open this page.'; END IF;
  src := public.lwb_vehicle_day(v_day - 7, least(v_day + 10, greatest(v_today, v_day)));
  WITH q AS (
    SELECT e ->> 'order_no' AS no, e ->> 'party' AS party, e ->> 'kind' AS kind, coalesce(e ->> 'vehicle_key', '') AS vk, e ->> 'vehicle_no' AS vno,
      nullif(btrim(e ->> 'driver_name'), '') AS dn, right(regexp_replace(coalesce(e ->> 'driver_mobile', ''), '\D', '', 'g'), 10) AS dm,
      (e ->> 'cases')::numeric AS cs, (e ->> 'kg')::numeric AS kg, coalesce((e ->> 'ret_cases')::numeric, 0) AS ret,
      ((e ->> 'loaded_at')::timestamptz AT TIME ZONE 'Asia/Kolkata')::date AS ld,
      coalesce(CASE WHEN e ->> 'report' IN ('DELIVERED','PARTIAL') THEN ((e ->> 'reported_at')::timestamptz AT TIME ZONE 'Asia/Kolkata')::date END, (e ->> 'mark_delivered')::date) AS dd
    FROM jsonb_array_elements(src -> 'rows') e),
  r AS MATERIALIZED (
    SELECT q.*, coalesce(q.ld = v_day, false) AS load, coalesce(q.dd = v_day, false) AS done,
      coalesce(q.ld <= v_day, false) AND (q.dd IS NULL OR q.dd > v_day) AS out,
      q.ld IS NULL AND q.dd IS NULL AND v_day = v_today AS given,
      greatest(q.cs - q.ret, 0) AS dcs, CASE WHEN q.cs > 0 THEN q.kg * greatest(q.cs - q.ret, 0) / q.cs ELSE q.kg END AS dkg,
      coalesce((SELECT s.id::text FROM public.lwb_acc_staff s WHERE s.active AND upper(btrim(s.designation)) = 'DRIVER'
        AND ((length(q.dm) = 10 AND q.dm IN (right(regexp_replace(coalesce(s.mobile, ''), '\D', '', 'g'), 10), right(regexp_replace(coalesce(s.alt_mobile, ''), '\D', '', 'g'), 10)))
          OR upper(regexp_replace(q.dn, '\s+', ' ', 'g')) = upper(regexp_replace(btrim(s.name), '\s+', ' ', 'g'))) ORDER BY s.id LIMIT 1),
        CASE WHEN q.dn IS NOT NULL OR q.dm <> '' THEN 'x' || coalesce(nullif(q.dm, ''), upper(q.dn)) END) AS dk
    FROM q),
  g AS MATERIALIZED (SELECT * FROM r WHERE r.kind = 'GODOWN' AND (r.load OR r.done OR r.out OR r.given)),
  v AS (
    SELECT upper(regexp_replace(x.vehicle_no, '[^A-Za-z0-9]', '', 'g')) AS k, x.vehicle_no::text AS no, x.id, x.capacity_kg AS cap, x.body_type AS body, upper(coalesce(x.ownership, '')) = 'OWN' AS own
    FROM public.lwb_vehicles x WHERE x.is_active AND coalesce(x.body_type, '') NOT IN ('FORKLIFT','TWO_WHEELER')),
  vk AS (SELECT v.k FROM v WHERE v.own UNION SELECT g.vk FROM g),
  s AS (SELECT x.id, x.id::text AS k, x.name::text AS name, x.mobile::text AS mobile,
          -- an outside driver: marked third party, or fixed on a transporter's vehicle
          coalesce(x.third_party, false) OR EXISTS (SELECT 1 FROM public.lwb_vehicles o WHERE o.id = x.default_vehicle_id AND upper(coalesce(o.ownership, '')) <> 'OWN') AS tp, x.default_vehicle_id AS vid, public.lwb_pg_code_of(x.id) AS pg
        FROM public.lwb_acc_staff x WHERE x.active AND upper(btrim(x.designation)) = 'DRIVER'),
  dk AS (SELECT s.k FROM s WHERE NOT s.tp UNION SELECT g.dk FROM g WHERE g.dk IS NOT NULL),
  vr AS (
    SELECT vk.k, coalesce(v.no, max(g.vno), 'No vehicle given') AS no, coalesce(v.own, false) AS own, v.cap, v.body,
      (SELECT string_agg(s.name, ', ' ORDER BY s.name) FROM s WHERE s.vid = v.id) AS fixed, string_agg(DISTINCT g.dn, ', ') AS drove,
      count(g.no) FILTER (WHERE g.load) AS load_n, coalesce(sum(g.kg) FILTER (WHERE g.load), 0) AS load_kg, count(g.no) FILTER (WHERE g.done) AS done_n,
      coalesce(sum(g.dkg) FILTER (WHERE g.done), 0) AS done_kg, coalesce(sum(g.dcs) FILTER (WHERE g.done), 0) AS done_cs,
      count(g.no) FILTER (WHERE g.out) AS out_n, coalesce(sum(g.kg) FILTER (WHERE g.out), 0) AS out_kg, count(g.no) FILTER (WHERE g.given) AS given_n, count(g.no) FILTER (WHERE g.kg = 0) AS nokg,
      (SELECT w.why FROM public.lwb_payment_head_why w WHERE w.day = v_day AND w.kind = 'VEHICLE' AND w.ref = vk.k) AS why
    FROM vk LEFT JOIN v ON v.k = vk.k LEFT JOIN g ON g.vk = vk.k GROUP BY vk.k, v.id, v.no, v.own, v.cap, v.body),
  dr AS (
    SELECT dk.k, coalesce(s.name, max(g.dn), max(g.dm)) AS name, s.id IS NOT NULL AND NOT s.tp AS own, coalesce(nullif(s.mobile, ''), max(g.dm)) AS mobile,
      (SELECT v.no FROM v WHERE v.id = s.vid) AS fixed, string_agg(DISTINCT g.vno, ', ') AS drove,
      count(g.no) FILTER (WHERE g.load) AS load_n, coalesce(sum(g.kg) FILTER (WHERE g.load), 0) AS load_kg, count(g.no) FILTER (WHERE g.done) AS done_n,
      coalesce(sum(g.dkg) FILTER (WHERE g.done), 0) AS done_kg, coalesce(sum(g.dcs) FILTER (WHERE g.done), 0) AS done_cs,
      count(g.no) FILTER (WHERE g.out) AS out_n, coalesce(sum(g.kg) FILTER (WHERE g.out), 0) AS out_kg, count(g.no) FILTER (WHERE g.given) AS given_n, count(g.no) FILTER (WHERE g.kg = 0) AS nokg,
      (SELECT jsonb_build_object('status', a.status, 'in', to_char(a.in_time, 'HH24:MI'), 'late', coalesce(a.status2, '') ILIKE '%late%') FROM public.lwb_pg_attendance a
        WHERE a.empl_code = s.pg AND a.att_date = v_day LIMIT 1) AS att,
      (SELECT w.why FROM public.lwb_payment_head_why w WHERE w.day = v_day AND w.kind = 'DRIVER' AND w.ref = dk.k) AS why
    FROM dk LEFT JOIN s ON s.k = dk.k LEFT JOIN g ON g.dk = dk.k GROUP BY dk.k, s.id, s.name, s.tp, s.mobile, s.vid, s.pg)
  SELECT jsonb_build_object('day', v_day,
    'sum', jsonb_build_object('load_kg', coalesce((SELECT sum(g.kg) FROM g WHERE g.load), 0), 'load_n', (SELECT count(*) FROM g WHERE g.load),
      'done_kg', coalesce((SELECT sum(g.dkg) FROM g WHERE g.done), 0), 'done_n', (SELECT count(*) FROM g WHERE g.done),
      'out_n', (SELECT count(*) FROM g WHERE g.out), 'out_kg', coalesce((SELECT sum(g.kg) FROM g WHERE g.out), 0),
      'own', (SELECT count(*) FROM vr WHERE vr.own), 'own_worked', (SELECT count(*) FROM vr WHERE vr.own AND vr.load_n + vr.done_n + vr.out_n + vr.given_n > 0),
      'outside', (SELECT count(*) FROM vr WHERE NOT vr.own AND vr.k <> '' AND vr.load_n + vr.done_n > 0),
      'drivers', (SELECT count(*) FROM dr WHERE dr.own), 'drivers_worked', (SELECT count(*) FROM dr WHERE dr.own AND dr.load_n + dr.done_n + dr.out_n + dr.given_n > 0),
      'absent', (SELECT count(*) FROM dr WHERE dr.own AND dr.att ->> 'status' ILIKE 'absent%'),
      'v_no_why', (SELECT count(*) FROM vr WHERE vr.own AND vr.load_n + vr.done_n + vr.out_n + vr.given_n = 0 AND vr.why IS NULL),
      'd_no_why', (SELECT count(*) FROM dr WHERE dr.own AND dr.load_n + dr.done_n + dr.out_n + dr.given_n = 0 AND dr.why IS NULL),
      'self_n', (SELECT count(*) FROM r WHERE r.kind = 'SELF' AND r.done), 'self_kg', coalesce((SELECT sum(r.dkg) FROM r WHERE r.kind = 'SELF' AND r.done), 0),
      'direct_n', (SELECT count(*) FROM r WHERE r.kind = 'DIRECT' AND r.done), 'direct_kg', coalesce((SELECT sum(r.dkg) FROM r WHERE r.kind = 'DIRECT' AND r.done), 0)),
    'vehicles', (SELECT coalesce(jsonb_agg(to_jsonb(vr) ORDER BY vr.own DESC, vr.load_kg + vr.done_kg DESC, vr.no), '[]'::jsonb) FROM vr),
    'drivers', (SELECT coalesce(jsonb_agg(to_jsonb(dr) ORDER BY dr.own DESC, dr.load_kg + dr.done_kg DESC, dr.name), '[]'::jsonb) FROM dr),
    'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('no', g.no, 'party', g.party, 'vk', g.vk, 'dk', g.dk, 'cs', g.cs, 'kg', g.kg, 'load', g.load, 'done', g.done, 'out', g.out, 'given', g.given, 'ld', g.ld) ORDER BY g.no), '[]'::jsonb) FROM g))
  INTO v_out;
  RETURN v_out;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_payment_head_why_save(p_kind text, p_ref text, p_why text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_why text := left(btrim(coalesce(p_why, '')), 120);
BEGIN
  IF public.lwb_payment_head_me() <> 'HEAD' THEN RAISE EXCEPTION 'Only the head of all sales gives the reason.'; END IF;
  IF length(v_why) < 2 THEN RAISE EXCEPTION 'Write the reason.'; END IF;
  IF p_kind = 'VEHICLE' AND NOT EXISTS (SELECT 1 FROM public.lwb_vehicles v WHERE v.is_active AND upper(regexp_replace(v.vehicle_no, '[^A-Za-z0-9]', '', 'g')) = p_ref)
    OR p_kind = 'DRIVER' AND NOT EXISTS (SELECT 1 FROM public.lwb_acc_staff s WHERE s.active AND s.id::text = p_ref) OR coalesce(p_kind, '') NOT IN ('VEHICLE','DRIVER') THEN
    RAISE EXCEPTION 'Not found. Refresh the page.'; END IF;
  INSERT INTO public.lwb_payment_head_why(day, kind, ref, why, by_name)
  VALUES (v_day, p_kind, p_ref, v_why, (SELECT p.full_name FROM public.user_profiles p WHERE p.id = auth.uid()))
  ON CONFLICT (day, kind, ref) DO UPDATE SET why = EXCLUDED.why, by_name = EXCLUDED.by_name, at = now();
  RETURN jsonb_build_object('why', v_why);
END;
$fn$;

-- The 4 icons: totals only, no lists.
CREATE OR REPLACE FUNCTION public.lwb_payment_head_home()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE b jsonb := public.lwb_payment_head_board(); m jsonb;
BEGIN
  m := CASE WHEN b ->> 'head' IS NULL THEN NULL ELSE public.lwb_payment_head_move(NULL) END;
  RETURN (b - 'rows' - 'answers' - 'brands') || jsonb_build_object('sales', public.lwb_payment_head_sales(NULL) -> 'sum', 'move', m -> 'sum');
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_payment_head_answer(p_party text, p_answer text, p_date date DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_ans text := upper(btrim(coalesce(p_answer, ''))); v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 300);
  v_party text := upper(regexp_replace(btrim(coalesce(p_party, '')), '\s+', ' ', 'g')); v_due numeric; v_next date;
BEGIN
  IF public.lwb_payment_head_me() <> 'HEAD' THEN RAISE EXCEPTION 'Only the head of all sales gives the answer.'; END IF;
  IF v_ans NOT IN ('PROMISE','PAID','BILL','NO_ANSWER') THEN RAISE EXCEPTION 'Choose what the party said.'; END IF;
  IF v_ans = 'PROMISE' AND (p_date IS NULL OR p_date < v_day OR p_date > v_day + 60) THEN RAISE EXCEPTION 'Choose the day the party will pay: today or later, within 60 days.'; END IF;
  IF v_ans = 'BILL' AND v_note IS NULL THEN RAISE EXCEPTION 'Write what is wrong with the bill.'; END IF;
  SELECT r.due INTO v_due FROM public.lwb_payment_head_rows() r WHERE r.party = v_party AND r.due > 1;
  IF v_due IS NULL THEN RAISE EXCEPTION 'No money is due from this party now. Refresh the page.'; END IF;
  v_next := CASE v_ans WHEN 'PROMISE' THEN p_date WHEN 'BILL' THEN v_day + 3 ELSE v_day + 1 END;
  INSERT INTO public.lwb_payment_follow(party, answer, next_on, note, due, by_id, by_name)
  VALUES (v_party, v_ans, v_next, v_note, v_due, auth.uid(), (SELECT p.full_name FROM public.user_profiles p WHERE p.id = auth.uid()));
  RETURN jsonb_build_object('party', v_party, 'next_on', v_next);
END;
$fn$;

-- Keeps the report of the day (parties with no answer + answers) and tells every Admin. p_itself = the 8 PM timer.
CREATE OR REPLACE FUNCTION public.lwb_payment_head_keep(p_head uuid, p_note text, p_itself boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date; d jsonb := public.lwb_payment_head_data(); m jsonb := public.lwb_payment_head_move(NULL); s jsonb := public.lwb_payment_head_sales(NULL); v_name text; v_todo integer; v_ans integer;
BEGIN
  SELECT coalesce(nullif(btrim(p.full_name), ''), 'Sales Head') INTO v_name FROM public.user_profiles p WHERE p.id = p_head;
  d := jsonb_build_object('sum', d -> 'sum', 'answers', d -> 'answers',
    'missed', (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(d -> 'rows') e WHERE e ->> 'state' IN ('ASK','TODAY','BROKEN')));
  -- vehicles not used and drivers with no delivery go with their reason
  d := d || jsonb_build_object('sales', jsonb_build_object('sum', s -> 'sum', 'people', s -> 'people'), 'move', m -> 'sum',
    'idle', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', z.kind, 'name', z.name, 'why', z.e ->> 'why', 'absent', coalesce(z.e #>> '{att,status}', '') ILIKE 'absent%')), '[]'::jsonb)
      FROM (SELECT 'Vehicle' AS kind, e ->> 'no' AS name, e FROM jsonb_array_elements(m -> 'vehicles') e UNION ALL SELECT 'Driver', e ->> 'name', e FROM jsonb_array_elements(m -> 'drivers') e) z
      WHERE (z.e ->> 'own')::boolean AND (z.e ->> 'load_n')::int + (z.e ->> 'done_n')::int + (z.e ->> 'out_n')::int + (z.e ->> 'given_n')::int = 0));
  v_todo := (d #>> '{sum,todo}')::integer; v_ans := jsonb_array_length(d -> 'answers');
  INSERT INTO public.lwb_payment_head_report(day, head_id, head_name, note, by_itself, data)
  VALUES (v_day, p_head, v_name, left(nullif(btrim(coalesce(p_note, '')), ''), 500), p_itself, d)
  ON CONFLICT (day) DO UPDATE SET head_id = EXCLUDED.head_id, head_name = EXCLUDED.head_name, note = EXCLUDED.note, by_itself = EXCLUDED.by_itself, data = EXCLUDED.data, at = now();
  INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
  SELECT p.id, CASE WHEN p_itself THEN v_name || ' did not send the report' ELSE 'Sales Head report from ' || v_name END,
    'Outstanding ' || public.lwb_appr_inr((d #>> '{sum,due}')::numeric) || ' from ' || (d #>> '{sum,parties}') || ' parties. Collected today ' || public.lwb_appr_inr((d #>> '{sum,got}')::numeric)
      || '. Answers given: ' || v_ans || '. Not answered: ' || v_todo
      || '. Sales ' || public.lwb_appr_inr((s #>> '{sum,amount}')::numeric) || '. Loaded ' || round((m #>> '{sum,load_kg}')::numeric / 1000, 1) || ' T, delivered ' || round((m #>> '{sum,done_kg}')::numeric / 1000, 1)
      || ' T. Own vehicles used: ' || (m #>> '{sum,own_worked}') || ' of ' || (m #>> '{sum,own}') || '.', 'PAYMENT_HEAD_REPORT'
  FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin';
  RETURN jsonb_build_object('not_answered', v_todo, 'answers', v_ans);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_payment_head_send(p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF public.lwb_payment_head_me() <> 'HEAD' THEN RAISE EXCEPTION 'Only the head of all sales sends this report.'; END IF;
  RETURN public.lwb_payment_head_keep(auth.uid(), p_note, false);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_payment_head_past(p_day date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF public.lwb_payment_head_me() = '' THEN RAISE EXCEPTION 'Only Admin and the head of all sales can open this page.'; END IF;
  RETURN (SELECT to_jsonb(r) FROM public.lwb_payment_head_report r WHERE r.day = p_day);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_payment_head_ask()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_head uuid := public.lwb_payment_head(); n integer;
BEGIN
  IF public.lwb_payment_head_me() <> 'ADMIN' THEN RAISE EXCEPTION 'Only Admin can do this.'; END IF;
  IF v_head IS NULL THEN RAISE EXCEPTION 'Set the head in Tasks > Team tree first.'; END IF;
  IF EXISTS (SELECT 1 FROM public.erp_notifications e WHERE e.user_id = v_head AND e.notification_type = 'PAYMENT_HEAD_ASK' AND e.created_at > now() - interval '30 minutes') THEN
    RAISE EXCEPTION 'Already reminded in the last 30 minutes.'; END IF;
  SELECT count(*) INTO n FROM public.lwb_payment_head_rows() r WHERE r.state IN ('ASK','TODAY','BROKEN');
  IF n = 0 THEN RAISE EXCEPTION 'Every party is answered.'; END IF;
  INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
  VALUES (v_head, 'Admin asks: payment answers pending', n || CASE WHEN n = 1 THEN ' party has' ELSE ' parties have' END || ' no answer yet. Call and save what the party said.', 'PAYMENT_HEAD_ASK');
  RETURN jsonb_build_object('asked', n);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_payment_head_tick(p_kind text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_head uuid := public.lwb_payment_head(); v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date; s jsonb; v_today integer;
  v_was text := coalesce(current_setting('request.jwt.claim.sub', true), ''); v_was2 text := coalesce(current_setting('request.jwt.claims', true), '');
BEGIN
  IF v_head IS NULL OR extract(dow FROM v_day) = 0 THEN RETURN 'off'; END IF;
  IF p_kind = 'NIGHT' AND EXISTS (SELECT 1 FROM public.lwb_payment_head_report r WHERE r.day = v_day) THEN RETURN 'sent'; END IF;
  -- the timer has no login: read the ledger as the head, then put it back
  PERFORM set_config('request.jwt.claim.sub', v_head::text, true), set_config('request.jwt.claims', json_build_object('sub', v_head)::text, true);
  IF p_kind = 'NIGHT' THEN PERFORM public.lwb_payment_head_keep(v_head, NULL, true);
  ELSE
    SELECT jsonb_build_object('n', count(*), 'due', sum(r.due), 'broken', count(*) FILTER (WHERE r.state = 'BROKEN')), count(*) FILTER (WHERE r.state = 'TODAY') INTO s, v_today
    FROM public.lwb_payment_head_rows() r WHERE r.state IN ('ASK','TODAY','BROKEN');
    IF (s ->> 'n')::integer > 0 THEN
      INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
      VALUES (v_head, 'Payment follow-up: ' || (s ->> 'n') || ' to call today', public.lwb_appr_inr((s ->> 'due')::numeric) || ' due. Promised for today: ' || v_today
        || '. Promise not kept: ' || (s ->> 'broken') || '. Save every answer before 8 PM.', 'PAYMENT_HEAD_ASK');
    END IF;
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_was, true), set_config('request.jwt.claims', v_was2, true);
  RETURN 'done';
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_payment_head(), public.lwb_payment_head_me(), public.lwb_payment_head_rows(), public.lwb_payment_head_brands(), public.lwb_payment_head_data(), public.lwb_payment_head_board(),
  public.lwb_payment_head_sales(date), public.lwb_payment_head_move(date), public.lwb_payment_head_why_save(text,text,text), public.lwb_payment_head_home(),
  public.lwb_payment_head_answer(text,text,date,text), public.lwb_payment_head_keep(uuid,text,boolean), public.lwb_payment_head_send(text), public.lwb_payment_head_past(date),
  public.lwb_payment_head_ask(), public.lwb_payment_head_tick(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_payment_head_me(), public.lwb_payment_head_home(), public.lwb_payment_head_board(), public.lwb_payment_head_sales(date), public.lwb_payment_head_move(date),
  public.lwb_payment_head_why_save(text,text,text), public.lwb_payment_head_answer(text,text,date,text), public.lwb_payment_head_send(text),
  public.lwb_payment_head_past(date), public.lwb_payment_head_ask() TO authenticated;

-- The "Collect payment" task: parties without a salesman go to the head. Only the two lines named here change.
DO $do$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('public.lwb_task_os_sync()'::regprocedure);
  IF position('lwb_payment_head()' IN d) = 0 THEN
    n := regexp_replace(d, 'SET owner = (.+?) WHERE p\.bal > 1', 'SET owner = coalesce(\1, public.lwb_payment_head()) WHERE p.bal > 1');
    IF n = d THEN RAISE EXCEPTION 'lwb_task_os_sync: owner line not found'; END IF;
    d := n;
    n := replace(d, 'v_today, ''sales-outstanding.html''', 'v_today, CASE WHEN g.owner = public.lwb_payment_head() THEN ''sales-head.html'' ELSE ''sales-outstanding.html'' END');
    IF n = d THEN RAISE EXCEPTION 'lwb_task_os_sync: page line not found'; END IF;
    EXECUTE n;
  END IF;
END $do$;

DO $c$ BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.schedule('lwb_payment_head_morning', '30 4 * * *', 'SELECT public.lwb_payment_head_tick(''MORNING'')');   -- 10:00 AM IST
    PERFORM cron.schedule('lwb_payment_head_night', '30 14 * * *', 'SELECT public.lwb_payment_head_tick(''NIGHT'')');       -- 8:00 PM IST
  END IF;
END $c$;
COMMIT;
NOTIFY pgrst, 'reload schema';

-- LUXURY WRIST BRAND ERP — HEAD OF ALL SALES: PAYMENT FOLLOW-UP + 8 PM REPORT (Mohit, voice, 28 Dec 2026)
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
--   lwb_payment_head_past(day)  an old report           lwb_payment_head_ask    Admin: remind the head
--   lwb_payment_head_tick(k)    cron: 10 AM reminder to the head, 8 PM report by itself if it was not sent (not on Sunday)
--   lwb_task_os_sync            parties without a salesman go to the head's "Collect payment" task, not to Admin
--
-- To answer = due over Rs 1,000 and oldest unpaid bill 15 days or more, or the day given has come and it is still unpaid.
-- The names start with lwb_payment_ so the Payment hide switch covers them (lwb_pay_hide_blocks).
-- Run after lwb_task_tree_setup.sql, lwb_task_auto_links_setup.sql, lwb_cash_sale_dues_setup.sql. If one of the last two runs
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
ALTER TABLE public.lwb_payment_follow ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_payment_head_report ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_payment_follow, public.lwb_payment_head_report FROM PUBLIC, anon, authenticated;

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

-- One row per party with money due, or paid today. Read as the login, so the ledger's own rules hold.
CREATE OR REPLACE FUNCTION public.lwb_payment_head_rows()
RETURNS TABLE(party text, due numeric, age integer, got numeric, seller_id uuid, seller text, seller_role text, mobile text,
              answer text, next_on date, note text, ans_at timestamptz, ans_by text, promises integer, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today),
  l AS MATERIALIZED (
    SELECT x.entry_date, x.entry_kind LIKE '%PAYMENT' AS pay, upper(regexp_replace(btrim(x.customer_name), '\s+', ' ', 'g')) AS party,
      coalesce(x.debit, 0) AS debit, coalesce(x.credit, 0) AS credit, x.order_no, x.created_at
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
         WHEN d.today - a.since >= 15 THEN 'ASK' ELSE 'LATER' END
  FROM b CROSS JOIN d
  LEFT JOIN a ON a.party = b.party LEFT JOIN f ON f.party = b.party LEFT JOIN k ON k.party = b.party LEFT JOIN m ON m.p = b.party
  LEFT JOIN public.orders o ON o.order_no::text = b.last_po
  LEFT JOIN public.user_profiles u ON u.id = coalesce(m.salesman_id, o.created_by) AND u.active
  WHERE b.due > 1 OR b.got > 0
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
    'rows', (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY array_position(ARRAY['BROKEN','TODAY','ASK','WAIT','LATER'], r.state), r.age DESC NULLS LAST, r.due DESC), '[]'::jsonb) FROM r WHERE r.due > 1),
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
DECLARE v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date; d jsonb := public.lwb_payment_head_data(); v_name text; v_todo integer; v_ans integer;
BEGIN
  SELECT coalesce(nullif(btrim(p.full_name), ''), 'Sales Head') INTO v_name FROM public.user_profiles p WHERE p.id = p_head;
  d := jsonb_build_object('sum', d -> 'sum', 'answers', d -> 'answers',
    'missed', (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(d -> 'rows') e WHERE e ->> 'state' IN ('ASK','TODAY','BROKEN')));
  v_todo := (d #>> '{sum,todo}')::integer; v_ans := jsonb_array_length(d -> 'answers');
  INSERT INTO public.lwb_payment_head_report(day, head_id, head_name, note, by_itself, data)
  VALUES (v_day, p_head, v_name, left(nullif(btrim(coalesce(p_note, '')), ''), 500), p_itself, d)
  ON CONFLICT (day) DO UPDATE SET head_id = EXCLUDED.head_id, head_name = EXCLUDED.head_name, note = EXCLUDED.note, by_itself = EXCLUDED.by_itself, data = EXCLUDED.data, at = now();
  INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
  SELECT p.id, CASE WHEN p_itself THEN v_name || ' did not send the payment report' ELSE 'Payment report from ' || v_name END,
    'Outstanding ' || public.lwb_appr_inr((d #>> '{sum,due}')::numeric) || ' from ' || (d #>> '{sum,parties}') || ' parties. Collected today ' || public.lwb_appr_inr((d #>> '{sum,got}')::numeric)
      || '. Answers given: ' || v_ans || '. Not answered: ' || v_todo || '.', 'PAYMENT_HEAD_REPORT'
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

REVOKE ALL ON FUNCTION public.lwb_payment_head(), public.lwb_payment_head_me(), public.lwb_payment_head_rows(), public.lwb_payment_head_data(), public.lwb_payment_head_board(),
  public.lwb_payment_head_answer(text,text,date,text), public.lwb_payment_head_keep(uuid,text,boolean), public.lwb_payment_head_send(text), public.lwb_payment_head_past(date),
  public.lwb_payment_head_ask(), public.lwb_payment_head_tick(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_payment_head_me(), public.lwb_payment_head_board(), public.lwb_payment_head_answer(text,text,date,text), public.lwb_payment_head_send(text),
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

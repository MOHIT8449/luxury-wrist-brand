-- LUXURY WRIST BRAND ERP — TASKS FROM APPROVALS + OUTSTANDING (11 Dec 2026, Mohit)
--
-- Mohit asked: everything waiting on the Approvals page must become a task with the person who has to give it,
-- and unpaid bills must reach the Sales Head of the party as a "collect payment" task.
--
-- 1. Approval tasks (auto_key APPR_<kind>): one open task per kind per person, e.g.
--    "🛒 New order approval: 2 waiting · ₹15.1 L". The count and list move by themselves; the task closes
--    when nothing is left. Who gets it:
--      Sales Head of the party (party -> its salesman -> his Sales Head; Team tree pick first):
--        New order, Market order check, Order change, Loaded qty, Stock transfer, Driver return,
--        Labour extra cash, New party check
--      Admin: Low rate, Driver trip rent, Bank payment check, Sales return, Old cash payment change
--      No Sales Head found -> Admin.
--    The lists are read with the same functions the Approvals page uses (as the Admin), so the numbers match.
-- 2. Outstanding task (auto_key OUTSTANDING): one daily task per Sales Head: "₹ Collect payment: N parties ·
--    ₹X due", every party a step (oldest first). A paid party is ticked by itself; all paid -> task done.
--    Parties without a Sales Head -> one task to the Admin ("set Sales Head").
-- Runs every 10 minutes (pg_cron) and when someone opens Tasks (lwb_task_auto_sync_now, once in 3 min).
-- Nothing is approved, paid or changed here: tasks only. Safe to run again. Needs lwb_task_center_setup.sql.

BEGIN;

ALTER TABLE public.lwb_tasks ADD COLUMN IF NOT EXISTS auto_data jsonb;
CREATE INDEX IF NOT EXISTS lwb_tasks_auto_idx ON public.lwb_tasks(auto_key, assigned_to) WHERE auto_key IS NOT NULL AND status IN ('OPEN','IN_PROGRESS');

CREATE TABLE IF NOT EXISTS public.lwb_task_auto_run (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_at timestamptz,
  last_result jsonb
);
ALTER TABLE public.lwb_task_auto_run ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_task_auto_run FROM PUBLIC, anon, authenticated;

-- Login of a staff name (as written on POs / lists).
CREATE OR REPLACE FUNCTION public.lwb_appr_uid(p_name text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT p.id FROM public.user_profiles p
  WHERE nullif(btrim(coalesce(p_name,'')),'') IS NOT NULL
    AND upper(regexp_replace(btrim(p.full_name),'\s+',' ','g')) = upper(regexp_replace(btrim(p_name),'\s+',' ','g'))
  ORDER BY p.active DESC LIMIT 1;
$fn$;

-- Sales Head for an item: Team tree boss (if a Sales Head) of the person, else his Sales Head / the party's.
CREATE OR REPLACE FUNCTION public.lwb_appr_head(p_by uuid, p_party text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v uuid;
BEGIN
  IF p_by IS NOT NULL AND EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_by AND p.active AND lower(btrim(p.role)) = 'manager') THEN
    RETURN p_by;   -- a Sales Head's own item stays with him
  END IF;
  IF p_by IS NOT NULL AND to_regclass('public.lwb_task_boss') IS NOT NULL THEN
    SELECT b.boss_id INTO v FROM public.lwb_task_boss b JOIN public.user_profiles h ON h.id = b.boss_id AND h.active AND lower(btrim(h.role)) = 'manager'
    WHERE b.user_id = p_by;
    IF v IS NOT NULL THEN RETURN v; END IF;
  END IF;
  IF to_regprocedure('public.lwb_rate_ask_head(uuid,text)') IS NOT NULL THEN
    EXECUTE 'SELECT public.lwb_rate_ask_head($1, $2)' INTO v USING p_by, p_party;
  END IF;
  RETURN v;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_appr_inr(n numeric)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT CASE WHEN n IS NULL THEN '' WHEN abs(n) >= 1e7 THEN '₹' || trim(to_char(n/1e7, 'FM999990.00')) || ' Cr'
              WHEN abs(n) >= 1e5 THEN '₹' || trim(to_char(n/1e5, 'FM999990.00')) || ' L'
              ELSE '₹' || trim(to_char(round(n), 'FM999,999,990')) END;
$fn$;

-- Create / update / close one auto task. p_items null or empty = close the open one.
CREATE OR REPLACE FUNCTION public.lwb_task_auto_put(p_key text, p_to uuid, p_title text, p_details text, p_due date,
  p_link text, p_data jsonb, p_steps jsonb DEFAULT NULL, p_open boolean DEFAULT true)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  t record; u record; v_by uuid; v_by_name text; v_id bigint;
BEGIN
  SELECT * INTO t FROM public.lwb_tasks WHERE auto_key = p_key AND assigned_to = p_to AND status IN ('OPEN','IN_PROGRESS') ORDER BY id DESC LIMIT 1 FOR UPDATE;
  IF NOT p_open THEN
    IF t.id IS NULL THEN RETURN 'none'; END IF;
    UPDATE public.lwb_tasks SET status = 'DONE', done_at = now(), closed_by = NULL, closed_by_name = 'System', auto_data = coalesce(p_data, auto_data),
      checklist = coalesce(p_steps, checklist), last_activity_at = now() WHERE id = t.id;
    INSERT INTO public.lwb_task_updates(task_id, body, by_user, by_name, status_after)
    VALUES (t.id, 'Done by itself · nothing is waiting now', t.assigned_by, 'System', 'DONE');
    RETURN 'closed';
  END IF;
  IF t.id IS NOT NULL THEN
    IF t.title IS DISTINCT FROM left(p_title,150) OR t.details IS DISTINCT FROM left(p_details,2000) OR t.due_date IS DISTINCT FROM p_due
       OR t.auto_data IS DISTINCT FROM p_data OR (p_steps IS NOT NULL AND t.checklist IS DISTINCT FROM p_steps) THEN
      UPDATE public.lwb_tasks SET title = left(p_title,150), details = left(p_details,2000), due_date = p_due, auto_data = p_data,
        checklist = coalesce(p_steps, checklist),
        reminded_on = CASE WHEN t.due_date IS DISTINCT FROM p_due THEN NULL ELSE reminded_on END
      WHERE id = t.id;
      RETURN 'updated';
    END IF;
    RETURN 'same';
  END IF;
  SELECT x.id, coalesce(nullif(btrim(x.full_name),''),'Staff') AS name, lower(btrim(x.role)) AS role INTO u
  FROM public.user_profiles x WHERE x.id = p_to AND x.active;
  IF u.id IS NULL THEN RETURN 'no-user'; END IF;
  SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'Admin') INTO v_by, v_by_name FROM public.user_profiles p
  WHERE p.active AND lower(btrim(p.role)) = 'admin' ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
    assigned_by, assigned_by_name, assigned_by_role, auto_key, auto_data, checklist, allow_pass, link_type, link_id, link_label)
  VALUES (nextval('public.lwb_task_batch_seq'), left(p_title,150), left(p_details,2000), p_due, 'NORMAL', u.id, u.name, u.role,
    coalesce(v_by, u.id), 'System', 'admin', p_key, p_data, coalesce(p_steps,'[]'::jsonb), true, 'PAGE', p_link, 'Open')
  RETURNING id INTO v_id;
  PERFORM public.lwb_task_notify(u.id, 'New task: ' || left(p_title,100), 'TSK-' || v_id || ' · ' || left(p_title,150) || ' · made by the system.', 'TASK_NEW');
  RETURN 'new';
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 1. Approvals -> tasks
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_appr_kinds()
RETURNS TABLE(k text, icon text, title text, owner text, pos integer)
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  VALUES ('rate','₹','Low rate approval','ADMIN',1), ('market','⚠','Market order check','HEAD',2), ('po','🛒','New order approval','HEAD',3),
         ('change','✏','Order change approval','HEAD',4), ('loadqty','📦','Loaded qty differs','HEAD',5), ('rent','🚚','Driver trip rent','ADMIN',6),
         ('bank','🏦','Bank payment check','ADMIN',7), ('stock','📦','Stock transfer approval','HEAD',8), ('dreturn','↩','Driver return check','HEAD',9),
         ('sreturn','↩','Sales return approval','ADMIN',10), ('labour','👷','Labour extra cash','HEAD',11), ('payedit','✏️','Old cash payment change','ADMIN',12),
         ('party','👤','New party check','HEAD',13);
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_task_appr_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_admin uuid;
  v_old text := current_setting('request.jwt.claim.sub', true);
  v_today date := public.lwb_task_today();
  v_err text[] := '{}';
  v_out jsonb := '{}'::jsonb;
  v_j jsonb;
  r record; g record;
  v_res text; v_lines text;
BEGIN
  SELECT p.id INTO v_admin FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_admin IS NULL THEN RETURN jsonb_build_object('error','no admin'); END IF;

  CREATE TEMP TABLE IF NOT EXISTS lwb_appr_items (k text, item text, ref text, party text, by_uid uuid, by_name text, amount numeric, at timestamptz, owner uuid);
  DELETE FROM pg_temp.lwb_appr_items;

  -- Read the lists as the Admin (same functions as the Approvals page).
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);

  BEGIN
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_name,amount,at)
    SELECT 'rate', e->>'order_id', e->>'order_no', e->>'party', e->>'sales_person',
      (SELECT sum(coalesce((l->>'qty')::numeric,0) * coalesce((l->>'rate')::numeric,0)) FROM jsonb_array_elements(coalesce(e->'lines','[]'::jsonb)) l),
      (e->>'requested_at')::timestamptz
    FROM jsonb_array_elements(coalesce(public.lwb_rate_waiting(),'[]'::jsonb)) e WHERE coalesce((e->>'can_approve')::boolean, true);
  EXCEPTION WHEN others THEN v_err := v_err || ('rate: ' || SQLERRM); END;

  BEGIN
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_uid,by_name,amount,at)
    SELECT 'po', o.id::text, o.order_no, o.customer_name, o.created_by, o.sales_person, o.total_amount, coalesce(o.created_at, o.order_date)
    FROM public.orders o
    WHERE (o.status IS NULL OR lower(o.status) IN ('pending','submitted','pending_manager','pending_approval','pending_review','new'))
      AND NOT EXISTS (SELECT 1 FROM pg_temp.lwb_appr_items i WHERE i.k = 'rate' AND i.item = o.id::text)
    ORDER BY o.order_date DESC LIMIT 500;
  EXCEPTION WHEN others THEN v_err := v_err || ('po: ' || SQLERRM); END;

  BEGIN
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_uid,by_name,amount,at)
    SELECT 'change', e->>'id', e->>'order_no', e->>'party', o.created_by, e->>'by', (e->>'diff')::numeric, (e->>'requested_at')::timestamptz
    FROM jsonb_array_elements(coalesce(public.lwb_bill_change_list(1),'[]'::jsonb)) e
    LEFT JOIN public.orders o ON o.id::text = e->>'order_id'
    WHERE e->>'status' = 'WAITING';
  EXCEPTION WHEN others THEN v_err := v_err || ('change: ' || SQLERRM); END;

  BEGIN
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_uid,by_name,amount,at)
    SELECT 'loadqty', q.order_id::text, q.order_no, q.party, o.created_by, q.sales_person, q.value_diff, q.loaded_at
    FROM public.lwb_loading_qty_list() q LEFT JOIN public.orders o ON o.id = q.order_id WHERE q.can_decide;
  EXCEPTION WHEN others THEN v_err := v_err || ('loadqty: ' || SQLERRM); END;

  BEGIN
    v_j := public.lwb_hired_rate_list();
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_name,amount,at)
    SELECT 'rent', e->>'rate_id', e->>'no', e->>'party', e->>'set_by_name',
      coalesce((e->>'rate')::numeric,0) * coalesce((e->>'days')::numeric,0), (e->>'set_at')::timestamptz
    FROM jsonb_array_elements(coalesce(v_j->'groups','[]'::jsonb)) e WHERE e->>'status' = 'WAITING' AND e->>'rate_id' IS NOT NULL;
  EXCEPTION WHEN others THEN v_err := v_err || ('rent: ' || SQLERRM); END;

  BEGIN
    v_j := public.lwb_acc_dashboard(v_today, v_today);
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_name,amount,at)
    SELECT 'bank', (e->>'src') || '|' || (e->>'id'), coalesce(e->>'ref', e->>'mode'), coalesce(e->>'party', e->>'category'), e->>'by',
      (e->>'amount')::numeric, coalesce((e->>'at')::timestamptz, (e->>'date')::date::timestamptz)
    FROM jsonb_array_elements(coalesce(v_j->'pending','[]'::jsonb)) e;
  EXCEPTION WHEN others THEN v_err := v_err || ('bank: ' || SQLERRM); END;

  BEGIN
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_uid,by_name,at)
    SELECT 'stock', m.id::text, 'STM-' || m.id, m.sku_name, m.requested_by, m.requested_by_name, m.requested_at
    FROM public.lwb_stx_moves('PENDING', NULL, NULL) m WHERE m.can_decide;
  EXCEPTION WHEN others THEN v_err := v_err || ('stock: ' || SQLERRM); END;

  BEGIN
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_uid,by_name,amount,at)
    SELECT 'dreturn', coalesce(e->>'id', e->>'return_id', e->>'order_id'), coalesce(e->>'order_no','Return'), coalesce(e->>'party_name', e->>'customer_name'),
      o.created_by, e->>'driver_name', coalesce((e->>'total_return_amount')::numeric, (e->>'amount')::numeric), (e->>'created_at')::timestamptz
    FROM jsonb_array_elements(coalesce(public.lwb_office_list_driver_returns('PENDING_OFFICE'),'[]'::jsonb)) e
    LEFT JOIN public.orders o ON o.id::text = e->>'order_id';
  EXCEPTION WHEN others THEN v_err := v_err || ('dreturn: ' || SQLERRM); END;

  BEGIN
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_uid,amount,at)
    SELECT 'sreturn', sr.id::text, coalesce(sr.return_no,'Return'), o.customer_name, o.created_by, sr.total_amount, sr.created_at
    FROM public.sales_returns sr LEFT JOIN public.orders o ON o.id = sr.order_id
    WHERE lower(coalesce(sr.approval_status,'')) = 'pending' ORDER BY sr.created_at DESC LIMIT 200;
  EXCEPTION WHEN others THEN v_err := v_err || ('sreturn: ' || SQLERRM); END;

  BEGIN
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_uid,by_name,amount,at)
    SELECT 'labour', e->>'id', 'Labour ' || coalesce(e->>'day',''), e->>'gm', public.lwb_appr_uid(e->>'gm'), e->>'by', (e->>'amount')::numeric, (e->>'at')::timestamptz
    FROM jsonb_array_elements(coalesce(public.lwb_labour_extra_list(),'[]'::jsonb)) e WHERE coalesce((e->>'can_decide')::boolean, true);
  EXCEPTION WHEN others THEN v_err := v_err || ('labour: ' || SQLERRM); END;

  BEGIN
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_name,amount,at)
    SELECT 'payedit', e->>'id', 'Paid on ' || coalesce(e->>'date_old',''), e->>'party', e->>'by',
      coalesce((e->>'cash_new')::numeric,0) - coalesce((e->>'cash_old')::numeric,0), (e->>'at')::timestamptz
    FROM jsonb_array_elements(coalesce(public.lwb_receipt_edit_asks('WAITING', 60),'[]'::jsonb)) e WHERE coalesce((e->>'can_decide')::boolean, true);
  EXCEPTION WHEN others THEN v_err := v_err || ('payedit: ' || SQLERRM); END;

  PERFORM set_config('request.jwt.claim.sub', coalesce(v_old,''), true);

  -- Owner of each list item.
  UPDATE pg_temp.lwb_appr_items i SET by_uid = coalesce(i.by_uid, public.lwb_appr_uid(i.by_name));
  UPDATE pg_temp.lwb_appr_items i SET owner = CASE WHEN a.owner = 'ADMIN' THEN v_admin ELSE coalesce(public.lwb_appr_head(i.by_uid, i.party), v_admin) END
  FROM public.lwb_task_appr_kinds() a WHERE a.k = i.k;

  -- Market order check / New party check: each person's own unread bells, kept if he is the owner.
  BEGIN
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_uid,by_name,amount,at,owner)
    SELECT DISTINCT ON (n.user_id, n.order_id) 'market', n.order_id::text, coalesce(o.order_no,'PO'), o.customer_name, o.created_by, o.sales_person, o.total_amount, n.created_at, n.user_id
    FROM public.erp_notifications n JOIN public.user_profiles u ON u.id = n.user_id AND u.active AND lower(btrim(u.role)) IN ('admin','manager')
    LEFT JOIN public.orders o ON o.id = n.order_id
    WHERE n.notification_type = 'ORDER_RATE_CHECK' AND NOT n.is_read AND n.order_id IS NOT NULL
      AND coalesce(public.lwb_appr_head(o.created_by, o.customer_name), v_admin) = n.user_id
    ORDER BY n.user_id, n.order_id, n.created_at DESC;
    INSERT INTO pg_temp.lwb_appr_items(k,item,ref,party,by_uid,by_name,at,owner)
    SELECT 'party', n.id::text, 'Party', split_part(split_part(coalesce(n.message,''), '. ', 1), ' · ', 1), x.by_uid, x.by_name, n.created_at, n.user_id
    FROM public.erp_notifications n JOIN public.user_profiles u ON u.id = n.user_id AND u.active AND lower(btrim(u.role)) IN ('admin','manager')
    CROSS JOIN LATERAL (SELECT substring(coalesce(n.message,'') from 'Added by (.+?) from') AS by_name) y
    CROSS JOIN LATERAL (SELECT y.by_name, public.lwb_appr_uid(y.by_name) AS by_uid) x
    WHERE n.notification_type = 'PARTY_CREATED' AND NOT n.is_read
      AND coalesce(public.lwb_appr_head(x.by_uid, split_part(split_part(coalesce(n.message,''), '. ', 1), ' · ', 1)), v_admin) = n.user_id;
  EXCEPTION WHEN others THEN v_err := v_err || ('bells: ' || SQLERRM); END;

  -- One task per kind per owner.
  FOR g IN
    SELECT a.k, a.icon, a.title, a.pos, i.owner, count(*) AS n, sum(i.amount) AS amt, min(i.at) AS oldest,
      bool_or(i.amount IS NOT NULL) AS has_amt
    FROM pg_temp.lwb_appr_items i JOIN public.lwb_task_appr_kinds() a ON a.k = i.k
    WHERE i.owner IS NOT NULL GROUP BY a.k, a.icon, a.title, a.pos, i.owner
  LOOP
    SELECT string_agg('• ' || coalesce(nullif(x.ref,''),'') || coalesce(' · ' || nullif(x.party,''),'')
        || CASE WHEN x.amount IS NOT NULL THEN ' · ' || public.lwb_appr_inr(x.amount) ELSE '' END
        || coalesce(' · ' || (v_today - (x.at AT TIME ZONE 'Asia/Kolkata')::date) || ' d', '')
        || coalesce(' · by ' || nullif(x.by_name,''), ''), E'\n')
      INTO v_lines
    FROM (SELECT * FROM pg_temp.lwb_appr_items i WHERE i.k = g.k AND i.owner = g.owner ORDER BY i.at NULLS LAST LIMIT 15) x;
    v_res := public.lwb_task_auto_put('APPR_' || g.k, g.owner,
      g.icon || ' ' || g.title || ': ' || g.n || ' waiting' || CASE WHEN g.has_amt THEN ' · ' || public.lwb_appr_inr(g.amt) ELSE '' END,
      g.n || ' waiting for your approval. Open the Approvals page and approve or send back; this task closes by itself when nothing is left.'
        || E'\n\n' || coalesce(v_lines,'') || CASE WHEN g.n > 15 THEN E'\n+ ' || (g.n - 15) || ' more on the Approvals page' ELSE '' END,
      coalesce((g.oldest AT TIME ZONE 'Asia/Kolkata')::date + 2, v_today),
      'approvals.html#' || g.k,
      jsonb_build_object('kind', g.k, 'title', g.title, 'icon', g.icon, 'pos', g.pos, 'count', g.n, 'amount', CASE WHEN g.has_amt THEN round(g.amt) END,
        'oldest', (g.oldest AT TIME ZONE 'Asia/Kolkata')::date));
    v_out := jsonb_set(v_out, ARRAY[v_res], to_jsonb(coalesce((v_out->>v_res)::int,0) + 1));
  END LOOP;

  -- Close what is no longer waiting.
  FOR r IN SELECT t.id, t.auto_key, t.assigned_to FROM public.lwb_tasks t
    WHERE t.auto_key LIKE 'APPR\_%' AND t.status IN ('OPEN','IN_PROGRESS')
      AND NOT EXISTS (SELECT 1 FROM pg_temp.lwb_appr_items i WHERE 'APPR_' || i.k = t.auto_key AND i.owner = t.assigned_to)
      AND NOT (substr(t.auto_key, 6) = ANY (SELECT split_part(e, ':', 1) FROM unnest(v_err) e))   -- a list that failed to load: leave as is
  LOOP
    PERFORM public.lwb_task_auto_put(r.auto_key, r.assigned_to, NULL, NULL, NULL, NULL, NULL, NULL, false);
    v_out := jsonb_set(v_out, '{closed}', to_jsonb(coalesce((v_out->>'closed')::int,0) + 1));
  END LOOP;

  RETURN v_out || jsonb_build_object('items', (SELECT count(*) FROM pg_temp.lwb_appr_items), 'errors', to_jsonb(v_err));
EXCEPTION WHEN others THEN
  PERFORM set_config('request.jwt.claim.sub', coalesce(v_old,''), true);
  RAISE;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Outstanding -> "Collect payment" task per Sales Head
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_task_os_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_admin uuid;
  v_old text := current_setting('request.jwt.claim.sub', true);
  v_today date := public.lwb_task_today();
  v_out jsonb := '{}'::jsonb;
  g record; t record;
  v_steps jsonb; v_prev jsonb; v_res text; v_lines text;
BEGIN
  SELECT p.id INTO v_admin FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin'
  ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_admin IS NULL OR to_regprocedure('public.lwb_party_ledger_b()') IS NULL THEN RETURN jsonb_build_object('skipped', true); END IF;

  CREATE TEMP TABLE IF NOT EXISTS lwb_os_led (entry_date date, customer_name text, debit numeric, credit numeric);
  DELETE FROM pg_temp.lwb_os_led;
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  EXECUTE 'INSERT INTO pg_temp.lwb_os_led SELECT l.entry_date, upper(regexp_replace(btrim(l.customer_name),''\s+'','' '',''g'')), coalesce(l.debit,0), coalesce(l.credit,0)
           FROM public.lwb_party_ledger_b() l WHERE nullif(btrim(coalesce(l.customer_name,'''')),'''') IS NOT NULL';
  PERFORM set_config('request.jwt.claim.sub', coalesce(v_old,''), true);

  CREATE TEMP TABLE IF NOT EXISTS lwb_os_party (party text, bal numeric, age integer, paid_today numeric, sm uuid, sm_name text, owner uuid);
  DELETE FROM pg_temp.lwb_os_party;
  INSERT INTO pg_temp.lwb_os_party(party, bal, paid_today)
  SELECT customer_name, round(sum(debit - credit)), sum(credit) FILTER (WHERE entry_date = v_today) FROM pg_temp.lwb_os_led GROUP BY 1;
  -- Age = days since the oldest bill still unpaid (newest bills cover the balance first).
  UPDATE pg_temp.lwb_os_party p SET age = v_today - x.d
  FROM (SELECT customer_name, min(entry_date) AS d FROM (
          SELECT l.customer_name, l.entry_date, sum(l.debit) OVER (PARTITION BY l.customer_name ORDER BY l.entry_date DESC ROWS UNBOUNDED PRECEDING) - l.debit AS before
          FROM pg_temp.lwb_os_led l WHERE l.debit > 0) z
        JOIN pg_temp.lwb_os_party q ON q.party = z.customer_name WHERE z.before < q.bal GROUP BY 1) x
  WHERE x.customer_name = p.party;
  IF to_regclass('public.lwb_party_salesman') IS NOT NULL THEN
    EXECUTE 'UPDATE pg_temp.lwb_os_party p SET sm = a.salesman_id, sm_name = coalesce(nullif(btrim(u.full_name),''''),''Salesman'')
      FROM public.lwb_customer_master m JOIN public.lwb_party_salesman a ON a.customer_id = m.id
      LEFT JOIN public.user_profiles u ON u.id = a.salesman_id
      WHERE upper(regexp_replace(btrim(m.customer_name),''\s+'','' '',''g'')) = p.party';
  END IF;
  UPDATE pg_temp.lwb_os_party p SET owner = public.lwb_appr_head(p.sm, p.party) WHERE p.bal > 1 OR p.paid_today > 0;

  FOR g IN
    SELECT coalesce(owner, v_admin) AS owner, owner IS NULL AS nohead, count(*) FILTER (WHERE bal > 1) AS n, sum(bal) FILTER (WHERE bal > 1) AS due,
      sum(bal) FILTER (WHERE bal > 1 AND age > 30) AS over30, coalesce(sum(paid_today),0) AS today
    FROM pg_temp.lwb_os_party WHERE bal > 1 OR paid_today > 0 GROUP BY 1, 2
  LOOP
    CONTINUE WHEN g.n = 0 AND g.nohead;
    SELECT * INTO t FROM public.lwb_tasks WHERE auto_key = CASE WHEN g.nohead THEN 'OUTSTANDING_NOHEAD' ELSE 'OUTSTANDING' END
      AND assigned_to = g.owner AND status IN ('OPEN','IN_PROGRESS') ORDER BY id DESC LIMIT 1;
    v_prev := CASE WHEN t.id IS NOT NULL AND t.due_date = v_today THEN coalesce(t.checklist,'[]'::jsonb) ELSE '[]'::jsonb END;
    -- unpaid parties (oldest first) + parties on today's list that are now paid (ticked)
    SELECT coalesce(jsonb_agg(s ORDER BY o1, o2 DESC NULLS LAST, o3), '[]'::jsonb) INTO v_steps FROM (
      SELECT * FROM (SELECT jsonb_build_object('t', left(p.party || ' · ' || public.lwb_appr_inr(p.bal) || coalesce(' · ' || p.age || ' d','') || coalesce(' · ' || p.sm_name,''),150), 'd', false) AS s,
        0 AS o1, p.age AS o2, p.party AS o3
      FROM pg_temp.lwb_os_party p WHERE coalesce(p.owner, v_admin) = g.owner AND (p.owner IS NULL) = g.nohead AND p.bal > 1
      ORDER BY p.age DESC NULLS LAST LIMIT 30) z0
      UNION ALL SELECT * FROM (
      SELECT jsonb_build_object('t', left(split_part(e->>'t',' · ',1) || ' · paid ✓', 150), 'd', true, 'by', 'System') AS s, 1 AS o1, NULL::integer AS o2, split_part(e->>'t',' · ',1) AS o3
      FROM jsonb_array_elements(v_prev) e
      WHERE NOT EXISTS (SELECT 1 FROM pg_temp.lwb_os_party p WHERE p.party = split_part(e->>'t',' · ',1) AND p.bal > 1)
        AND EXISTS (SELECT 1 FROM pg_temp.lwb_os_party p WHERE p.party = split_part(e->>'t',' · ',1))) z1) zz;
    v_steps := (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM (SELECT e FROM jsonb_array_elements(v_steps) e LIMIT 30) x);
    IF g.n = 0 THEN
      v_res := public.lwb_task_auto_put('OUTSTANDING', g.owner, NULL, NULL, NULL, NULL,
        jsonb_build_object('parties', 0, 'due', 0, 'over30', 0, 'today', round(g.today)), v_steps, false);
    ELSE
      v_res := public.lwb_task_auto_put(CASE WHEN g.nohead THEN 'OUTSTANDING_NOHEAD' ELSE 'OUTSTANDING' END, g.owner,
        CASE WHEN g.nohead THEN '₹ Set Sales Head: ' || g.n || ' parties with ' || public.lwb_appr_inr(g.due) || ' due'
             ELSE '₹ Collect payment: ' || g.n || ' parties · ' || public.lwb_appr_inr(g.due) || ' due' END,
        CASE WHEN g.nohead THEN 'These parties have money due but no salesman / Sales Head. Give each party its salesman (Sales Targets › parties); the bills then go to that Sales Head''s task.'
             ELSE 'Unpaid bills of your parties, oldest first. Call / visit and collect. A party is ticked by itself when its payment is entered; the task is done when all are paid. ⤵ Pass down to give a salesman his parties.' END
          || E'\n\nOver 30 days: ' || coalesce(public.lwb_appr_inr(g.over30), '₹0') || ' · collected today: ' || public.lwb_appr_inr(g.today),
        v_today, 'sales-outstanding.html',
        jsonb_build_object('parties', g.n, 'due', round(g.due), 'over30', round(coalesce(g.over30,0)), 'today', round(g.today), 'nohead', g.nohead),
        v_steps, true);
    END IF;
    v_out := jsonb_set(v_out, ARRAY[v_res], to_jsonb(coalesce((v_out->>v_res)::int,0) + 1));
  END LOOP;
  -- Sales Heads with nothing due any more
  FOR t IN SELECT x.auto_key, x.assigned_to FROM public.lwb_tasks x WHERE x.auto_key IN ('OUTSTANDING','OUTSTANDING_NOHEAD') AND x.status IN ('OPEN','IN_PROGRESS')
    AND NOT EXISTS (SELECT 1 FROM pg_temp.lwb_os_party p WHERE p.bal > 1 AND coalesce(p.owner, v_admin) = x.assigned_to
                    AND (p.owner IS NULL) = (x.auto_key = 'OUTSTANDING_NOHEAD'))
  LOOP
    PERFORM public.lwb_task_auto_put(t.auto_key, t.assigned_to, NULL, NULL, NULL, NULL, NULL, NULL, false);
  END LOOP;
  RETURN v_out || jsonb_build_object('parties', (SELECT count(*) FROM pg_temp.lwb_os_party WHERE bal > 1));
EXCEPTION WHEN others THEN
  PERFORM set_config('request.jwt.claim.sub', coalesce(v_old,''), true);
  RAISE;
END;
$fn$;

-- Both, for the cron job.
CREATE OR REPLACE FUNCTION public.lwb_task_auto_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE a jsonb; b jsonb;
BEGIN
  BEGIN a := public.lwb_task_appr_sync(); EXCEPTION WHEN others THEN a := jsonb_build_object('error', SQLERRM); END;
  BEGIN b := public.lwb_task_os_sync(); EXCEPTION WHEN others THEN b := jsonb_build_object('error', SQLERRM); END;
  INSERT INTO public.lwb_task_auto_run(id, last_at, last_result) VALUES (1, now(), jsonb_build_object('approvals', a, 'outstanding', b))
  ON CONFLICT (id) DO UPDATE SET last_at = now(), last_result = EXCLUDED.last_result;
  RETURN jsonb_build_object('approvals', a, 'outstanding', b);
END;
$fn$;

-- From the Tasks page: run now if the last run is older than 3 minutes.
CREATE OR REPLACE FUNCTION public.lwb_task_auto_sync_now()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v timestamptz;
BEGIN
  IF public.lwb_task_my_role() = '' THEN RAISE EXCEPTION 'Login is not active'; END IF;
  SELECT last_at INTO v FROM public.lwb_task_auto_run WHERE id = 1;
  IF v IS NOT NULL AND v > now() - interval '3 minutes' THEN RETURN jsonb_build_object('skipped', true, 'last_at', v); END IF;
  RETURN public.lwb_task_auto_sync();
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_appr_uid(text), public.lwb_appr_head(uuid,text),
  public.lwb_task_auto_put(text,uuid,text,text,date,text,jsonb,jsonb,boolean), public.lwb_task_appr_sync(), public.lwb_task_os_sync(),
  public.lwb_task_auto_sync(), public.lwb_task_auto_sync_now() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_task_auto_sync_now() TO authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_appr_inr(numeric), public.lwb_task_appr_kinds() TO authenticated;

DO $do$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'lwb_task_auto_sync';
    PERFORM cron.schedule('lwb_task_auto_sync', '*/10 * * * *', 'SELECT public.lwb_task_auto_sync()');
  END IF;
END $do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- First run now, then the check.
SELECT public.lwb_task_auto_sync() AS first_run;
SELECT 'sync function' AS item, to_regprocedure('public.lwb_task_auto_sync()') IS NOT NULL AS ok
UNION ALL SELECT 'auto_data column', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lwb_tasks' AND column_name = 'auto_data');

-- LUXURY WRIST BRAND ERP — URGENT TASK FOR SALES HEAD HARSH: FOCUS PARTIES (Mohit, 2 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again (one open task only, key FOCUS_PARTY_SETUP).
-- Only adds one task + one bell for Harsh. No order, bill, stock, payment or ledger row is changed.
--
-- Mohit: "give Sales Head Harsh bhai an urgent task: put 5-5 focus parties for every salesman
-- (Mayur, Nadeem, Vimal, William), more is OK (e.g. 8). Focus parties are followed up every day
-- for orders and reviewed every day."

DO $do$
DECLARE
  v_to uuid; v_to_name text; v_to_role text; v_n int;
  v_by uuid; v_by_name text; v_by_role text;
  v_id bigint; v_due date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_title text := '🔥 URGENT: Add 5 focus parties for each salesman';
BEGIN
  -- Harsh = active Sales Head (manager) login named Harsh (not Harsh Gajera of the godown)
  SELECT count(*) INTO v_n FROM public.user_profiles p
   WHERE p.active AND lower(btrim(p.role)) = 'manager' AND p.full_name ILIKE 'harsh%';
  IF v_n <> 1 THEN RAISE EXCEPTION 'Expected exactly 1 active Sales Head named Harsh, found %', v_n; END IF;
  SELECT p.id, coalesce(nullif(btrim(p.full_name),''),'Harsh'), lower(btrim(p.role)) INTO v_to, v_to_name, v_to_role
    FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'manager' AND p.full_name ILIKE 'harsh%';

  IF EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.auto_key = 'FOCUS_PARTY_SETUP' AND t.assigned_to = v_to) THEN
    RETURN;  -- already given
  END IF;

  -- Given by Admin (Mohit)
  SELECT p.id INTO v_by FROM public.user_profiles p
   WHERE p.active AND lower(btrim(p.role)) = 'admin'
   ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_by IS NULL THEN RAISE EXCEPTION 'No active Admin login found'; END IF;
  SELECT coalesce(nullif(btrim(p.full_name),''),'Admin'), 'admin' INTO v_by_name, v_by_role FROM public.user_profiles p WHERE p.id = v_by;

  INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
    assigned_by, assigned_by_name, assigned_by_role, auto_key)
  VALUES (nextval('public.lwb_task_batch_seq'), v_title,
    'हर सेल्समैन (मयूर, नदीम, विमल, विलियम) के लिए कम से कम 5 फोकस पार्टी डालें, चाहें तो 8 तक। '
    || 'इन पार्टियों का रोज़ फॉलो-अप करके ऑर्डर निकालना है, और हर दिन रिव्यू होगा। '
    || 'कैसे: Sales Targets खोलें → Team → सेल्समैन के कार्ड पर "★ Focus party" दबाएँ → पार्टी चुनें → Add focus। '
    || 'लिंक: https://luxurywristbrand.com/sales-targets.html#team' || chr(10) || chr(10)
    || 'Add at least 5 focus parties for every salesman (Mayur, Nadeem, Vimal, William), up to 8 is fine. '
    || 'Follow them up daily for orders; they are reviewed every day. '
    || 'Open Sales Targets → Team → "★ Focus party" on each salesman card. https://luxurywristbrand.com/sales-targets.html#team',
    v_due, 'URGENT', v_to, v_to_name, v_to_role, v_by, v_by_name, v_by_role, 'FOCUS_PARTY_SETUP')
  RETURNING id INTO v_id;

  INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
  VALUES (v_to, left('URGENT · New task: ' || v_title, 150),
    left('TSK-' || v_id || ' · ' || v_title || ' · Due ' || to_char(v_due,'DD Mon YYYY') || ' · by ' || v_by_name
      || ' (Admin). Open Sales Targets → Team → ★ Focus party.', 600), 'TASK_NEW');
END
$do$;

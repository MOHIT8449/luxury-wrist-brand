-- LUXURY WRIST BRAND ERP — ENGLISH ONLY: NO HINDI TEXT FROM THE DATABASE (21 Dec 2026)
--
-- Mohit (21 Dec 2026): "no Hindi word anywhere in the project, professional English only". The pages and scripts
-- are changed in the same PR; this file does the same for text that the database writes or stores:
--   1. Godown address (Live Tracking > Settings, sent to truck drivers on WhatsApp): back to English when it
--      is still in Hindi. The WhatsApp message itself is English now (dial-book.js).
--   2. Setup tasks that were written in Hindi + English (auto tasks SKU_SEQUENCE_SETUP, GRADE_MEANING_SETUP,
--      PARTY_BRAND_GRADE, FOCUS_PARTY_SETUP, USER_BRANDS): keep only the English part.
--   3. "Tijori" -> "Safe" in the night-cash WhatsApp reports, bell messages and notes (Accounts).
--   4. "Location off" alert and "Approval aaya" bell to Admin: English instead of Hinglish.
-- Functions below are the latest bodies from their setup files with only the visible text changed. Same
-- signatures, so grants stay. Nothing is dropped or deleted. Safe to run again.

BEGIN;

DO $do$
BEGIN
  -- 1. Godown address
  IF to_regclass('public.lwb_tracking_settings') IS NOT NULL THEN
    UPDATE public.lwb_tracking_settings
       SET godown_address = 'Shed No. 15, Dev Campus, Ram Katha Ground, Simada Canal, Surat, Gujarat 395013'
     WHERE id = 1 AND godown_address ~ '[ऀ-ॿ]';
  END IF;
  -- 3. Night cash note already saved on handovers to Admin
  IF to_regclass('public.lwb_acc_shift_handovers') IS NOT NULL THEN
    UPDATE public.lwb_acc_shift_handovers SET receive_note = 'Safe · kept by Admin, no count'
     WHERE receive_note = 'Tijori · kept by Admin, no count';
  END IF;
  -- 2. Hindi + English setup tasks: English part only (the part after the first blank line)
  IF to_regclass('public.lwb_tasks') IS NULL THEN RETURN; END IF;
  UPDATE public.lwb_tasks t
     SET details = substr(t.details, strpos(t.details, chr(10) || chr(10)) + 2)
   WHERE t.auto_key IN ('SKU_SEQUENCE_SETUP', 'GRADE_MEANING_SETUP', 'PARTY_BRAND_GRADE', 'FOCUS_PARTY_SETUP', 'USER_BRANDS')
     AND t.details ~ '[ऀ-ॿ]'
     AND strpos(t.details, chr(10) || chr(10)) > 0
     AND substr(t.details, strpos(t.details, chr(10) || chr(10)) + 2) !~ '[ऀ-ॿ]'
     AND length(btrim(substr(t.details, strpos(t.details, chr(10) || chr(10)) + 2))) > 0;
END
$do$;

-- lwb_tijori_wa_doc: latest body from lwb_acc_cashier_morning_setup.sql, visible text in English
CREATE OR REPLACE FUNCTION public.lwb_tijori_wa_doc(p_date date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE t jsonb := public.lwb_acc_tijori_now(); rows jsonb := '[]'::jsonb; k text; n numeric; v_sum numeric := 0; v_people jsonb; v_notes jsonb;
BEGIN
  IF t IS NULL OR ((t->>'at')::timestamptz AT TIME ZONE 'Asia/Kolkata')::date >= p_date THEN RETURN NULL; END IF;   -- only last night's cash
  rows := rows || jsonb_build_array(
    jsonb_build_array('kv', 'Date', to_char(p_date, 'DD/MM/YYYY') || ' · morning'),
    jsonb_build_array('kv', 'Cash in safe', public.lwb_wa_inr((t->>'amount')::numeric), 'g'),
    jsonb_build_array('kv', 'Since', to_char((t->>'at')::timestamptz AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY · HH12:MI AM')),
    jsonb_build_array('kv', 'Given by', upper(public.lwb_acc_shift_name((t->>'by')::uuid))));
  v_notes := t->'notes';
  IF v_notes IS NOT NULL AND jsonb_typeof(v_notes) = 'object' THEN
    rows := rows || jsonb_build_array(jsonb_build_array('sec', 'Notes in the safe'), jsonb_build_array('th', jsonb_build_array('NOTE', 'COUNT', '', 'AMOUNT')));
    FOREACH k IN ARRAY ARRAY['500','200','100','50','20','10'] LOOP
      n := floor(coalesce(nullif(v_notes->>k, '')::numeric, 0));
      CONTINUE WHEN n <= 0;
      v_sum := v_sum + n * k::numeric;
      rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('₹ ' || k, public.lwb_wa_num(n), '×', public.lwb_wa_num(n * k::numeric))));
    END LOOP;
    n := round(coalesce(nullif(v_notes->>'coins', '')::numeric, 0), 2);
    IF n > 0 THEN v_sum := v_sum + n; rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('Coins', '', '', public.lwb_wa_num(n)))); END IF;
    rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('TOTAL', '', '', public.lwb_wa_inr(v_sum)), true));
  END IF;
  rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Today', 'Give to cashier / Substitute'));
  SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', u.id, 'name', coalesce(nullif(btrim(u.full_name), ''), 'Admin'),
                                               'mobile', public.lwb_daily_wa_mobile(to_jsonb(u)->>'mobile'))), '[]'::jsonb)
    INTO v_people FROM public.user_profiles u
  WHERE u.active = true AND u.id IN (SELECT (e #>> '{}')::uuid FROM jsonb_array_elements(t->'admins') e)
    AND public.lwb_daily_wa_mobile(to_jsonb(u)->>'mobile') IS NOT NULL;
  RETURN jsonb_build_object('date', p_date, 'title', 'Cash in safe', 'amount', (t->>'amount')::numeric,
    'doc', jsonb_build_object('who', 'SAFE · MORNING', 'rows', rows), 'people', v_people);
END;
$fn$;

-- lwb_tijori_wa_claim: latest body from lwb_acc_cashier_morning_setup.sql, visible text in English
CREATE OR REPLACE FUNCTION public.lwb_tijori_wa_claim(p_date date)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE d jsonb := public.lwb_tijori_wa_doc(p_date); s jsonb; v_id bigint; out jsonb := '[]'::jsonb;
BEGIN
  IF d IS NULL THEN RETURN jsonb_build_object('date', p_date, 'messages', '[]'::jsonb); END IF;
  FOR s IN SELECT x FROM jsonb_array_elements(d->'people') x LOOP
    v_id := NULL;
    INSERT INTO public.lwb_daily_wa_log(report_date, kind, report_key, user_id, name, mobile)
    VALUES (p_date, 'TIJORI', p_date::text, (s->>'user_id')::uuid, (s->>'name') || ' (safe, morning)', right(s->>'mobile', 4))
    ON CONFLICT (report_date, kind, report_key, user_id) WHERE NOT test DO NOTHING RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      UPDATE public.lwb_daily_wa_log l SET status = 'QUEUED', error = NULL, created_at = now()
      WHERE l.report_date = p_date AND l.kind = 'TIJORI' AND l.report_key = p_date::text AND l.user_id = (s->>'user_id')::uuid
        AND NOT l.test AND l.status = 'FAILED'
      RETURNING l.id INTO v_id;
    END IF;
    CONTINUE WHEN v_id IS NULL;
    out := out || jsonb_build_object('id', v_id, 'to', '91' || (s->>'mobile'), 'kind', 'TIJORI', 'title', d->>'title', 'doc', d->'doc', 'pdf', false);
  END LOOP;
  RETURN jsonb_build_object('date', p_date, 'test', false,
    'template', (SELECT template FROM public.lwb_daily_wa_config WHERE id = 1),
    'template_doc', (SELECT template_doc FROM public.lwb_daily_wa_config WHERE id = 1),
    'lang', (SELECT lang FROM public.lwb_daily_wa_config WHERE id = 1), 'messages', out);
END;
$fn$;

-- lwb_cashier_reminder: latest body from lwb_acc_cashier_morning_setup.sql, visible text in English
CREATE OR REPLACE FUNCTION public.lwb_cashier_reminder()
RETURNS int LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date; t jsonb := public.lwb_acc_tijori_now(); v_wait text; v_n int := 0;
BEGIN
  IF t IS NULL OR ((t->>'at')::timestamptz AT TIME ZONE 'Asia/Kolkata')::date >= v_day THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers h WHERE h.status = 'RECEIVED' AND NOT public.lwb_acc_is_admin_user(h.given_to)
             AND (h.received_at AT TIME ZONE 'Asia/Kolkata')::date = v_day) THEN RETURN 0; END IF;
  SELECT string_agg(public.lwb_acc_shift_name(h.given_to), ' + ') INTO v_wait FROM public.lwb_acc_shift_handovers h WHERE h.status = 'PENDING';
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  SELECT p.id, '⏰ No cashier yet today · safe Rs ' || to_char((t->>'amount')::numeric, 'FM99999999990'),
         CASE WHEN v_wait IS NOT NULL THEN 'Cash box handed to ' || v_wait || ', waiting for Received ✓.'
              ELSE 'It is 10 AM and the cash is still in the safe. Hand it to the cashier, or use 👤 Substitute if they are on leave / late.' END,
         'ACC_CASHIER_REMINDER'
  FROM public.user_profiles p
  WHERE p.active = true AND lower(btrim(p.role)) = 'admin'
    AND NOT EXISTS (SELECT 1 FROM public.erp_notifications n WHERE n.user_id = p.id AND n.notification_type = 'ACC_CASHIER_REMINDER'
                    AND (n.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_day);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;

-- lwb_shift_tijori_auto: latest body from lwb_acc_tijori_no_receive_setup.sql, visible text in English
CREATE OR REPLACE FUNCTION public.lwb_shift_tijori_auto()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.status = 'PENDING' AND public.lwb_acc_is_admin_user(NEW.given_to) AND NOT public.lwb_acc_is_admin_user(NEW.given_by) THEN
    NEW.status := 'RECEIVED';
    NEW.received_amount := NEW.counted;
    NEW.received_by := NEW.given_by;
    NEW.received_at := coalesce(NEW.given_at, now());
    NEW.receive_note := 'Safe · kept by Admin, no count';
    NEW.auto_tijori := true;
  END IF;
  RETURN NEW;
END
$fn$;

-- lwb_acc_shift_part_notes_ok: latest body from lwb_acc_tijori_no_receive_setup.sql, visible text in English
CREATE OR REPLACE FUNCTION public.lwb_acc_shift_part_notes_ok(p_part jsonb, p_all jsonb, p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $fn$
DECLARE v_sum numeric; v_out jsonb; k text; v numeric;
BEGIN
  v_sum := public.lwb_acc_shift_count(p_part);
  IF abs(v_sum - round(p_amount, 2)) >= 0.01 THEN
    RAISE EXCEPTION 'Admin (safe) notes add up to Rs % but the part is Rs %', to_char(v_sum, 'FM99999999990.00'), to_char(p_amount, 'FM99999999990.00'); END IF;
  FOR k, v IN SELECT e.key, e.value::text::numeric FROM jsonb_each(p_part) e LOOP
    IF v > coalesce(nullif(p_all->>k, '')::numeric, 0) THEN
      RAISE EXCEPTION 'Admin (safe) has more % notes than counted in all', CASE WHEN k = 'coins' THEN 'coins' ELSE 'Rs ' || k END; END IF;
  END LOOP;
  SELECT coalesce(jsonb_object_agg(e.key, CASE WHEN e.key = 'coins' THEN round(e.value::text::numeric, 2) ELSE floor(e.value::text::numeric) END), '{}'::jsonb)
    INTO v_out FROM jsonb_each(p_part) e WHERE e.value::text::numeric > 0;
  RETURN v_out;
END
$fn$;

-- lwb_acc_shift_give4: latest body from lwb_acc_tijori_no_receive_setup.sql, visible text in English
CREATE OR REPLACE FUNCTION public.lwb_acc_shift_give4(p_parts jsonb, p_notes jsonb, p_note text DEFAULT NULL, p_extra jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r jsonb; v_batch bigint; e jsonb; v_to uuid; v_pn jsonb; v_n int;
BEGIN
  IF p_parts IS NULL OR jsonb_typeof(p_parts) <> 'array' THEN RAISE EXCEPTION 'Choose the person who takes the cash'; END IF;
  v_n := jsonb_array_length(p_parts);
  r := public.lwb_acc_shift_give3(p_parts, p_notes, p_note, p_extra);
  v_batch := (r->>'batch')::bigint;
  FOR e IN SELECT x FROM jsonb_array_elements(p_parts) x LOOP
    v_to := nullif(e->>'to','')::uuid;
    CONTINUE WHEN NOT public.lwb_acc_is_admin_user(v_to);
    IF v_n = 1 THEN v_pn := public.lwb_acc_shift_part_notes_ok(p_notes, p_notes, public.lwb_acc_shift_count(p_notes));
    ELSIF e ? 'notes' AND jsonb_typeof(e->'notes') = 'object' AND e->'notes' <> '{}'::jsonb THEN
      v_pn := public.lwb_acc_shift_part_notes_ok(e->'notes', p_notes, round((e->>'amount')::numeric, 2));
    ELSE RAISE EXCEPTION 'Count the notes that go to Admin (safe)'; END IF;
    UPDATE public.lwb_acc_shift_handovers SET part_notes = v_pn, recv_notes = v_pn WHERE batch_id = v_batch AND given_to = v_to;
  END LOOP;
  -- Admin's bell: no "press Received" any more
  UPDATE public.erp_notifications n SET title = '🔒 Safe: Rs ' || to_char(h.counted, 'FM99999999990') || ' from ' || public.lwb_acc_shift_name(h.given_by),
         message = public.lwb_acc_shift_name(h.given_by) || ' put Rs ' || to_char(h.counted, 'FM99999999990.00') ||
                   ' in the safe for you. No Received needed; the note count is on your WhatsApp.'
  FROM public.lwb_acc_shift_handovers h
  WHERE h.batch_id = v_batch AND h.auto_tijori AND n.user_id = h.given_to AND n.notification_type = 'ACC_SHIFT_HANDOVER'
    AND n.is_read = false AND n.created_at >= now() - interval '1 minute';
  RETURN r || jsonb_build_object('tijori', (SELECT count(*) FROM public.lwb_acc_shift_handovers h WHERE h.batch_id = v_batch AND h.auto_tijori));
END
$fn$;

-- lwb_handover_wa_doc: latest body from lwb_acc_tijori_no_receive_setup.sql, visible text in English
CREATE OR REPLACE FUNCTION public.lwb_handover_wa_doc(p_batch bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  h record; rows jsonb := '[]'::jsonb; v_total numeric; v_ex numeric := 0; v_diff numeric; v_pending int; v_recv int;
  v_notes jsonb; k text; n numeric; p record; v_people jsonb; v_tj jsonb; v_who text; v_ncount numeric := 0; v_parts int;
BEGIN
  SELECT x.batch_id, x.given_by, x.given_at, x.book_cash, x.counted_notes, x.note, x.bag_no INTO h
  FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = p_batch ORDER BY x.id LIMIT 1;
  IF h.batch_id IS NULL THEN RETURN NULL; END IF;
  SELECT count(*) FILTER (WHERE x.status = 'PENDING'), count(*) FILTER (WHERE x.status = 'RECEIVED'),
         coalesce(sum(x.counted) FILTER (WHERE x.status <> 'CANCELLED'), 0), count(*) FILTER (WHERE x.status <> 'CANCELLED')
    INTO v_pending, v_recv, v_total, v_parts FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = p_batch;
  IF to_regclass('public.lwb_acc_shift_extra') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(sum(amount), 0) FROM public.lwb_acc_shift_extra WHERE batch_id = $1 AND cancelled_at IS NULL' INTO v_ex USING p_batch;
  END IF;
  v_diff := round(coalesce(h.book_cash, 0) - v_total - v_ex, 2);
  v_who := public.lwb_acc_shift_name(h.given_by);

  rows := rows || jsonb_build_array(
    jsonb_build_array('kv', 'Date', to_char(h.given_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY · HH12:MI AM')),
    jsonb_build_array('kv', 'Given by', upper(v_who) || coalesce(' (' || nullif(public.lwb_hwa_role(public.lwb_acc_shift_role(h.given_by)), '') || ')', '')),
    jsonb_build_array('kv', 'Cash handed', public.lwb_wa_inr(v_total), 'g'));
  IF v_ex > 0 THEN rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Office / other', public.lwb_wa_inr(v_ex))); END IF;
  rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Cash as per book', public.lwb_wa_inr(h.book_cash)));
  IF abs(v_diff) >= 1 THEN
    rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Difference', public.lwb_wa_inr(abs(v_diff)) || CASE WHEN v_diff > 0 THEN ' short' ELSE ' extra' END, 'r'));
  END IF;
  IF nullif(btrim(coalesce(h.bag_no, '')), '') IS NOT NULL THEN
    rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Bag no.', h.bag_no));
  END IF;

  rows := rows || jsonb_build_array(jsonb_build_array('sec', 'Who has the cash'),
                                    jsonb_build_array('th', jsonb_build_array('NAME', 'GIVEN', 'RECEIVED', 'STATUS')));
  FOR p IN SELECT x.given_to, x.counted, x.status, x.received_amount, x.receive_note, x.auto_tijori FROM public.lwb_acc_shift_handovers x
           WHERE x.batch_id = p_batch ORDER BY x.id LOOP
    rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array(
        upper(public.lwb_acc_shift_name(p.given_to)) || coalesce(' (' || nullif(public.lwb_hwa_role(public.lwb_acc_shift_role(p.given_to)), '') || ')', ''),
        public.lwb_wa_num(p.counted),
        CASE WHEN p.status = 'RECEIVED' THEN public.lwb_wa_num(p.received_amount) ELSE '—' END,
        CASE WHEN p.auto_tijori AND p.status = 'RECEIVED' THEN 'Safe' WHEN p.status = 'RECEIVED' THEN 'Received' WHEN p.status = 'CANCELLED' THEN 'Cancelled' ELSE 'Waiting' END),
      false, CASE WHEN p.status = 'CANCELLED' THEN 'r' WHEN p.status = 'RECEIVED' AND abs(coalesce(p.received_amount, 0) - p.counted) >= 1 THEN 'r'
                  WHEN p.status = 'RECEIVED' THEN 'g' END));
  END LOOP;
  IF to_regclass('public.lwb_acc_shift_extra') IS NOT NULL THEN
    FOR p IN EXECUTE 'SELECT kind, name, amount FROM public.lwb_acc_shift_extra WHERE batch_id = $1 AND cancelled_at IS NULL ORDER BY id' USING p_batch LOOP
      rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array(
        CASE WHEN p.kind = 'OFFICE' THEN 'OFFICE / GODOWN' ELSE coalesce(p.name, 'OTHER') END, public.lwb_wa_num(p.amount), '—', 'Kept')));
    END LOOP;
  END IF;

  -- notes of Admin's own part (split), then the full count
  FOR p IN SELECT x.given_to, x.part_notes FROM public.lwb_acc_shift_handovers x
           WHERE x.batch_id = p_batch AND x.auto_tijori AND x.status <> 'CANCELLED' AND x.part_notes IS NOT NULL AND v_parts > 1 ORDER BY x.id LOOP
    v_ncount := 0;
    rows := rows || jsonb_build_array(jsonb_build_array('sec', 'Notes to ' || upper(public.lwb_acc_shift_name(p.given_to)) || ' (safe)'),
                                      jsonb_build_array('th', jsonb_build_array('NOTE', 'COUNT', '', 'AMOUNT')));
    FOREACH k IN ARRAY ARRAY['500','200','100','50','20','10'] LOOP
      n := floor(coalesce(nullif(p.part_notes->>k, '')::numeric, 0));
      CONTINUE WHEN n <= 0;
      v_ncount := v_ncount + n * k::numeric;
      rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('₹ ' || k, public.lwb_wa_num(n), '×', public.lwb_wa_num(n * k::numeric))));
    END LOOP;
    n := round(coalesce(nullif(p.part_notes->>'coins', '')::numeric, 0), 2);
    IF n > 0 THEN v_ncount := v_ncount + n; rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('Coins', '', '', public.lwb_wa_num(n)))); END IF;
    rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('TOTAL', '', '', public.lwb_wa_inr(v_ncount)), true));
  END LOOP;

  v_ncount := 0;
  v_notes := h.counted_notes;
  IF v_notes IS NOT NULL AND jsonb_typeof(v_notes) = 'object' THEN
    rows := rows || jsonb_build_array(jsonb_build_array('sec', CASE WHEN v_parts > 1 THEN 'All notes counted by ' ELSE 'Notes counted by ' END || v_who),
                                      jsonb_build_array('th', jsonb_build_array('NOTE', 'COUNT', '', 'AMOUNT')));
    FOREACH k IN ARRAY ARRAY['500','200','100','50','20','10'] LOOP
      n := floor(coalesce(nullif(v_notes->>k, '')::numeric, 0));
      CONTINUE WHEN n <= 0;
      v_ncount := v_ncount + n * k::numeric;
      rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('₹ ' || k, public.lwb_wa_num(n), '×', public.lwb_wa_num(n * k::numeric))));
    END LOOP;
    n := round(coalesce(nullif(v_notes->>'coins', '')::numeric, 0), 2);
    IF n > 0 THEN
      v_ncount := v_ncount + n;
      rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('Coins', '', '', public.lwb_wa_num(n))));
    END IF;
    rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array('TOTAL', '', '', public.lwb_wa_inr(v_ncount)), true));
  END IF;
  IF nullif(btrim(coalesce(h.note, '')), '') IS NOT NULL THEN
    rows := rows || jsonb_build_array(jsonb_build_array('kv', 'Note', h.note));
  END IF;

  -- giver + every receiver (not cancelled), each once, only with a Login Mobile
  SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', u.id, 'name', coalesce(nullif(btrim(u.full_name), ''), 'User'),
                                               'mobile', public.lwb_daily_wa_mobile(to_jsonb(u)->>'mobile')) ORDER BY u.ord), '[]'::jsonb)
    INTO v_people
  FROM (SELECT DISTINCT ON (pp.id) pp.*, o.ord FROM (
          SELECT h.given_by AS uid, 0 AS ord
          UNION ALL SELECT x.given_to, x.id FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = p_batch AND x.status <> 'CANCELLED') o
        JOIN public.user_profiles pp ON pp.id = o.uid ORDER BY pp.id, o.ord) u
  WHERE public.lwb_daily_wa_mobile(to_jsonb(u)->>'mobile') IS NOT NULL;
  -- Admin (tijori) parts: they get it at once
  SELECT coalesce(jsonb_agg(e), '[]'::jsonb) INTO v_tj FROM jsonb_array_elements(v_people) e
  WHERE EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = p_batch AND x.auto_tijori AND x.status = 'RECEIVED'
                AND x.given_to = (e->>'user_id')::uuid);

  RETURN jsonb_build_object('done', v_pending = 0 AND v_recv > 0, 'date', (h.given_at AT TIME ZONE 'Asia/Kolkata')::date,
    'title', 'Cash handover', 'doc', jsonb_build_object('who', 'CASH HANDOVER · SLIP ' || p_batch, 'rows', rows),
    'people', v_people, 'tijori_people', v_tj);
END;
$fn$;

-- lwb_rate_ask_tell: latest body from lwb_rate_ask_head_only_setup.sql, visible text in English
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_tell()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_o public.orders%ROWTYPE; v_lines text; v_title text; v_det text; v_by text; u record; v_id bigint;
        v_head uuid; v_head_name text;
BEGIN
  IF NEW.ask_status IS DISTINCT FROM 'PENDING' THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND OLD.ask_status IS NOT DISTINCT FROM 'PENDING' AND OLD.asked_rate IS NOT DISTINCT FROM NEW.asked_rate THEN RETURN NULL; END IF;
  BEGIN
    SELECT * INTO v_o FROM public.orders WHERE id = NEW.order_id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT string_agg(upper(btrim(i.sku_name)) || ' ₹' || to_char(i.rate,'FM9999990.##') || ' → asked ₹' || to_char(i.asked_rate,'FM9999990.##')
                      || ' (' || i.ask_note || ')', ' | ' ORDER BY i.sku_name)
      INTO v_lines FROM public.order_items i WHERE i.order_id = v_o.id AND i.ask_status = 'PENDING';
    SELECT full_name INTO v_by FROM public.user_profiles WHERE id = NEW.ask_by;
    v_head := public.lwb_rate_ask_head(NEW.ask_by, v_o.customer_name);
    SELECT coalesce(nullif(btrim(full_name),''), 'Sales Head') INTO v_head_name FROM public.user_profiles WHERE id = v_head;
    v_title := left('Lower rate asked: ' || btrim(coalesce(v_o.customer_name,'')) || ' · ' || coalesce(v_o.order_no,''), 150);
    v_det := left(concat_ws(' · ', v_o.order_no, btrim(v_o.customer_name), coalesce(v_by, v_o.sales_person)) || ' — ' || v_lines ||
                  '. Open Party Rate Offer > Lower rate asks to Approve or Reject.', 2000);
    DELETE FROM public.erp_notifications WHERE order_id = v_o.id AND notification_type IN ('RATE_ASK','RATE_ASK_INFO') AND is_read = false;
    FOR u IN SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'Admin') AS name, lower(btrim(p.role)) AS role FROM public.user_profiles p
             WHERE p.active = true AND p.id IS DISTINCT FROM NEW.ask_by
               AND (p.id = v_head OR lower(btrim(p.role)) = 'admin') LOOP
      IF u.id = v_head THEN
        INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
        VALUES (u.id, v_title, left(v_det, 600), 'RATE_ASK', v_o.id);
      ELSE  -- Admin: quiet info only
        INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
        VALUES (u.id, left('Approval request: ' || v_title, 150),
                left(CASE WHEN v_head IS NULL THEN 'No Sales Head set for this salesman. ' ELSE 'Sent to ' || v_head_name || ' (Sales Head). ' END
                     || 'Approve if you want: Party Rate Offer > Lower rate asks. ' || v_det, 600), 'RATE_ASK_INFO', v_o.id);
        IF v_head IS NOT NULL THEN CONTINUE; END IF;  -- the Sales Head has the task; Admin gets no task
      END IF;
      IF to_regclass('public.lwb_tasks') IS NOT NULL THEN
        BEGIN
          v_id := NULL;
          SELECT t.id INTO v_id FROM public.lwb_tasks t
           WHERE t.assigned_to = u.id AND t.status IN ('OPEN','IN_PROGRESS') AND t.title = v_title LIMIT 1;
          IF v_id IS NULL THEN
            INSERT INTO public.lwb_tasks(title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
                                         assigned_by, assigned_by_name, assigned_by_role)
            VALUES (v_title, v_det, (now() AT TIME ZONE 'Asia/Kolkata')::date, CASE WHEN u.id = v_head THEN 'URGENT' ELSE 'NORMAL' END,
                    u.id, u.name, u.role, coalesce(NEW.ask_by, u.id), coalesce(v_by, 'Salesman'), 'sales');
          ELSE
            UPDATE public.lwb_tasks SET details = v_det, last_activity_at = now() WHERE id = v_id;
          END IF;
        EXCEPTION WHEN others THEN NULL;  -- task table differs: the bell still went
        END;
      END IF;
    END LOOP;
  EXCEPTION WHEN others THEN NULL;  -- a bell never stops the PO
  END;
  RETURN NULL;
END;
$fn$;

-- lwb_staff_location_off_alert: latest body from lwb_staff_location_alert_setup.sql, visible text in English
CREATE OR REPLACE FUNCTION public.lwb_staff_location_off_alert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_name text; v_role text; v_was text;
BEGIN
  IF NEW.status NOT IN ('OFF','DENIED') THEN RETURN NEW; END IF;
  -- INSERT ... ON CONFLICT runs the BEFORE INSERT trigger even when the row exists;
  -- then the UPDATE trigger decides, so skip here.
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.lwb_staff_location x WHERE x.user_id = NEW.user_id) THEN RETURN NEW; END IF;
  v_was := CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END;
  IF v_was IN ('OFF','DENIED') THEN RETURN NEW; END IF;            -- already off, already told
  IF TG_OP = 'UPDATE' AND OLD.off_alert_at > now() - interval '2 hours' THEN RETURN NEW; END IF;
  SELECT coalesce(nullif(btrim(p.full_name),''), 'Staff'), lower(btrim(p.role)) INTO v_name, v_role
  FROM public.user_profiles p WHERE p.id = NEW.user_id;
  IF v_role IS NULL OR v_role = 'admin' THEN RETURN NEW; END IF;
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  SELECT a.id, '📍 Location off: ' || v_name,
         v_name || ' (' || CASE v_role WHEN 'sales' THEN 'Salesman' WHEN 'salesman' THEN 'Salesman' WHEN 'driver' THEN 'Driver'
           WHEN 'warehouse' THEN 'Godown' WHEN 'manager' THEN 'Sales Head' WHEN 'accounts' THEN 'Accounts'
           WHEN 'transport' THEN 'Transport' ELSE initcap(v_role) END || ') '
         || CASE NEW.status WHEN 'DENIED' THEN 'blocked the location permission' ELSE 'turned off the phone location' END
         || ' · ' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM') || '. Check Live Tracking.',
         'LOCATION_OFF'
  FROM public.user_profiles a WHERE a.active = true AND lower(btrim(a.role)) = 'admin';
  NEW.off_alert_at := now();
  RETURN NEW;
END;
$fn$;

COMMIT;

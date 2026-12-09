-- LUXURY WRIST BRAND ERP — NIGHT CASH TO ADMIN: NO "RECEIVE" STEP, NOTE COUNT ON WHATSAPP
--                          + SUBSTITUTE CASHIER WHEN THE CASHIER IS ABSENT / LATE (Mohit, 9 Dec 2026)
--
-- Mohit (screenshot: "Receive the cash · YOGESH PATEL → you · Handed ₹2,00,000", count the notes + sign):
--   1. When the cash is handed to Admin at night (🔒 Tijori), Admin must not count / sign / press Received.
--      The part to Admin is taken as received at once, with the giver's note count, and Admin gets the
--      note-wise count on WhatsApp straight away (even when the other part, e.g. to Vishal, is still waiting).
--      Cashier -> cashier handovers stay as they are (the taker counts and presses Received ✓).
--      In a split (Admin + cashier) the giver counts Admin's notes separately (part_notes), so the WhatsApp
--      shows exactly the notes that went into the tijori.
--   2. Cashier absent / late: Admin can give the cash box to a substitute (someone in the cash list) without the
--      absent cashier: lwb_acc_shift_assign(to, reason). It is a normal waiting handover "from" the person who has
--      the cash now (the substitute counts the notes, signs, presses Received ✓ and becomes today's cashier; every
--      payment / Cash In / Out he makes is under his own name). When the cashier comes, the substitute hands the
--      box over the normal way.
--
--   lwb_acc_shift_handovers.part_notes        notes of this part (Admin's part in a split)
--   lwb_acc_shift_handovers.auto_tijori       true = Admin's part, taken as received without a count
--   trigger trg_lwb_shift_tijori_auto         Admin part -> RECEIVED at insert (any caller), WhatsApp starts
--   lwb_acc_shift_give4(parts, notes, note, extra)   = give3 + parts[].notes for Admin's part
--   lwb_handover_wa_doc / _claim             + Admin's own notes; Admin gets it before the rest is received
--   lwb_acc_shift_assign(to, reason)          Admin: substitute cashier
-- Waiting Admin parts from before are closed the same way (received, giver's count). Safe to run again.

BEGIN;

ALTER TABLE public.lwb_acc_shift_handovers ADD COLUMN IF NOT EXISTS part_notes jsonb;
ALTER TABLE public.lwb_acc_shift_handovers ADD COLUMN IF NOT EXISTS auto_tijori boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.lwb_acc_is_admin_user(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_user AND lower(btrim(p.role)) = 'admin');
$fn$;

-- 1. Cash to Admin = received at once (no count, no sign by Admin)
CREATE OR REPLACE FUNCTION public.lwb_shift_tijori_auto()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.status = 'PENDING' AND public.lwb_acc_is_admin_user(NEW.given_to) AND NOT public.lwb_acc_is_admin_user(NEW.given_by) THEN
    NEW.status := 'RECEIVED';
    NEW.received_amount := NEW.counted;
    NEW.received_by := NEW.given_by;
    NEW.received_at := coalesce(NEW.given_at, now());
    NEW.receive_note := 'Tijori · kept by Admin, no count';
    NEW.auto_tijori := true;
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION public.lwb_shift_tijori_auto() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_shift_tijori_auto ON public.lwb_acc_shift_handovers;
CREATE TRIGGER trg_lwb_shift_tijori_auto BEFORE INSERT ON public.lwb_acc_shift_handovers
  FOR EACH ROW EXECUTE FUNCTION public.lwb_shift_tijori_auto();

-- after the insert: the WhatsApp to Admin goes now (pg_net runs after the commit, so it sees the whole handover)
CREATE OR REPLACE FUNCTION public.lwb_shift_tijori_wa()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.auto_tijori AND NEW.batch_id IS NOT NULL AND to_regprocedure('public.lwb_handover_wa_call(bigint)') IS NOT NULL THEN
    PERFORM public.lwb_handover_wa_call(NEW.batch_id);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;      -- a WhatsApp problem must never stop the handover
END
$fn$;
REVOKE ALL ON FUNCTION public.lwb_shift_tijori_wa() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_shift_tijori_wa ON public.lwb_acc_shift_handovers;
CREATE TRIGGER trg_lwb_shift_tijori_wa AFTER INSERT ON public.lwb_acc_shift_handovers
  FOR EACH ROW EXECUTE FUNCTION public.lwb_shift_tijori_wa();

-- note count check for Admin's own part: keys / counts like lwb_acc_shift_count, each note not more than the full count
CREATE OR REPLACE FUNCTION public.lwb_acc_shift_part_notes_ok(p_part jsonb, p_all jsonb, p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $fn$
DECLARE v_sum numeric; v_out jsonb; k text; v numeric;
BEGIN
  v_sum := public.lwb_acc_shift_count(p_part);
  IF abs(v_sum - round(p_amount, 2)) >= 0.01 THEN
    RAISE EXCEPTION 'Admin (tijori) notes add up to Rs % but the part is Rs %', to_char(v_sum, 'FM99999999990.00'), to_char(p_amount, 'FM99999999990.00'); END IF;
  FOR k, v IN SELECT e.key, e.value::text::numeric FROM jsonb_each(p_part) e LOOP
    IF v > coalesce(nullif(p_all->>k, '')::numeric, 0) THEN
      RAISE EXCEPTION 'Admin (tijori) has more % notes than counted in all', CASE WHEN k = 'coins' THEN 'coins' ELSE 'Rs ' || k END; END IF;
  END LOOP;
  SELECT coalesce(jsonb_object_agg(e.key, CASE WHEN e.key = 'coins' THEN round(e.value::text::numeric, 2) ELSE floor(e.value::text::numeric) END), '{}'::jsonb)
    INTO v_out FROM jsonb_each(p_part) e WHERE e.value::text::numeric > 0;
  RETURN v_out;
END
$fn$;

-- give3 + the notes of Admin's part (parts: [{to, amount, notes?}])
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
    ELSE RAISE EXCEPTION 'Count the notes that go to Admin (tijori)'; END IF;
    UPDATE public.lwb_acc_shift_handovers SET part_notes = v_pn, recv_notes = v_pn WHERE batch_id = v_batch AND given_to = v_to;
  END LOOP;
  -- Admin's bell: no "press Received" any more
  UPDATE public.erp_notifications n SET title = '🔒 Tijori: Rs ' || to_char(h.counted, 'FM99999999990') || ' from ' || public.lwb_acc_shift_name(h.given_by),
         message = public.lwb_acc_shift_name(h.given_by) || ' put Rs ' || to_char(h.counted, 'FM99999999990.00') ||
                   ' in the tijori for you. No Received needed; the note count is on your WhatsApp.'
  FROM public.lwb_acc_shift_handovers h
  WHERE h.batch_id = v_batch AND h.auto_tijori AND n.user_id = h.given_to AND n.notification_type = 'ACC_SHIFT_HANDOVER'
    AND n.is_read = false AND n.created_at >= now() - interval '1 minute';
  RETURN r || jsonb_build_object('tijori', (SELECT count(*) FROM public.lwb_acc_shift_handovers h WHERE h.batch_id = v_batch AND h.auto_tijori));
END
$fn$;

-- 2. WhatsApp image: + the notes that went to Admin; Admin's copy goes before the other parts are received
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
        CASE WHEN p.auto_tijori AND p.status = 'RECEIVED' THEN 'Tijori' WHEN p.status = 'RECEIVED' THEN 'Received' WHEN p.status = 'CANCELLED' THEN 'Cancelled' ELSE 'Waiting' END),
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
    rows := rows || jsonb_build_array(jsonb_build_array('sec', 'Notes to ' || upper(public.lwb_acc_shift_name(p.given_to)) || ' (tijori)'),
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

CREATE OR REPLACE FUNCTION public.lwb_handover_wa_claim(p_batch bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE d jsonb; s jsonb; v_id bigint; out jsonb := '[]'::jsonb; v_date date; v_to jsonb;
BEGIN
  d := public.lwb_handover_wa_doc(p_batch);
  IF d IS NULL THEN RETURN jsonb_build_object('messages', '[]'::jsonb); END IF;
  -- every part done -> everyone; else only Admin (tijori) parts, at once
  v_to := CASE WHEN (d->>'done')::boolean THEN d->'people' ELSE coalesce(d->'tijori_people', '[]'::jsonb) END;
  IF jsonb_array_length(v_to) = 0 THEN RETURN jsonb_build_object('messages', '[]'::jsonb); END IF;
  v_date := (d->>'date')::date;
  FOR s IN SELECT x FROM jsonb_array_elements(v_to) x LOOP
    v_id := NULL;
    INSERT INTO public.lwb_daily_wa_log(report_date, kind, report_key, user_id, name, mobile)
    VALUES (v_date, 'HANDOVER', p_batch::text, (s->>'user_id')::uuid, (s->>'name') || ' (cash handover ' || p_batch || ')', right(s->>'mobile', 4))
    ON CONFLICT (report_date, kind, report_key, user_id) WHERE NOT test DO NOTHING RETURNING id INTO v_id;
    IF v_id IS NULL THEN    -- a FAILED one may be tried again
      UPDATE public.lwb_daily_wa_log l SET status = 'QUEUED', error = NULL, created_at = now()
      WHERE l.report_date = v_date AND l.kind = 'HANDOVER' AND l.report_key = p_batch::text AND l.user_id = (s->>'user_id')::uuid
        AND NOT l.test AND l.status = 'FAILED'
      RETURNING l.id INTO v_id;
    END IF;
    CONTINUE WHEN v_id IS NULL;
    out := out || jsonb_build_object('id', v_id, 'to', '91' || (s->>'mobile'), 'kind', 'HANDOVER', 'title', d->>'title', 'doc', d->'doc', 'pdf', false);
  END LOOP;
  RETURN jsonb_build_object('date', v_date, 'test', false,
    'template', (SELECT template FROM public.lwb_daily_wa_config WHERE id = 1),
    'template_doc', (SELECT template_doc FROM public.lwb_daily_wa_config WHERE id = 1),
    'lang', (SELECT lang FROM public.lwb_daily_wa_config WHERE id = 1), 'messages', out);
END;
$fn$;

-- 3. Substitute cashier (Admin): the cashier is on leave / late, someone else takes the cash box today
CREATE OR REPLACE FUNCTION public.lwb_acc_shift_assign(p_to uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_hb bigint; v_from uuid; v_book numeric := 0; v_batch bigint; v_id bigint; v_reason text := nullif(btrim(coalesce(p_reason,'')),'');
  v_me text := public.lwb_acc_shift_name(auth.uid());
BEGIN
  IF NOT public.lwb_acc_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'Write why (leave / late …)'; END IF;
  IF length(v_reason) > 200 THEN RAISE EXCEPTION 'Reason is too long'; END IF;
  IF p_to IS NULL OR NOT public.lwb_acc_shift_can_take(p_to) THEN
    RAISE EXCEPTION 'Cash can go only to the people Admin has chosen (% is not in the list)', coalesce(public.lwb_acc_shift_name(p_to), 'this person'); END IF;
  IF public.lwb_acc_is_admin_user(p_to) THEN RAISE EXCEPTION 'Choose the person who works as cashier today'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lwb_acc_shift_give'));
  IF EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers h WHERE h.status = 'PENDING') THEN
    RAISE EXCEPTION 'A handover is already waiting. It must be received or cancelled first.'; END IF;
  -- who has the cash now (the absent cashier); Admin when it is in the tijori or nobody has it
  SELECT h.batch_id INTO v_hb FROM public.lwb_acc_shift_handovers h WHERE h.status = 'RECEIVED'
  GROUP BY h.batch_id ORDER BY max(h.given_at) DESC, h.batch_id DESC LIMIT 1;
  SELECT h.given_to INTO v_from FROM public.lwb_acc_shift_handovers h
  WHERE h.batch_id = v_hb AND h.status = 'RECEIVED' AND NOT public.lwb_acc_is_admin_user(h.given_to) ORDER BY h.id LIMIT 1;
  IF EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers h WHERE h.batch_id = v_hb AND h.status = 'RECEIVED' AND h.given_to = p_to) THEN
    RAISE EXCEPTION '% already has the cash box', public.lwb_acc_shift_name(p_to); END IF;
  v_from := coalesce(v_from, auth.uid());
  SELECT coalesce(c.amount, 0) INTO v_book FROM public.lwb_acc_cash_at(public.lwb_acc_today() + 1) c;
  v_batch := nextval('public.lwb_acc_shift_handovers_id_seq');
  INSERT INTO public.lwb_acc_shift_handovers (batch_id, given_by, given_to, book_cash, counted, counted_notes, note)
  VALUES (v_batch, v_from, p_to, round(v_book, 2), round(greatest(v_book, 0), 2), NULL,
          left('SUBSTITUTE: ' || v_reason || ' · set by ' || v_me, 300)) RETURNING id INTO v_id;
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
  VALUES (p_to, 'You are today''s cashier (in place of ' || public.lwb_acc_shift_name(v_from) || ')',
          v_me || ' gave you the cash box: ' || v_reason || '. Count the cash (book Rs ' || to_char(v_book, 'FM99999999990') ||
          '), sign and press Received ✓.', 'ACC_SHIFT_HANDOVER');
  IF v_from <> auth.uid() THEN
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
    VALUES (v_from, 'Cash box given to ' || public.lwb_acc_shift_name(p_to),
            v_me || ' gave the cash box to ' || public.lwb_acc_shift_name(p_to) || ' (' || v_reason || '). When you come, take it back with a normal handover.',
            'ACC_SHIFT_HANDOVER');
  END IF;
  RETURN jsonb_build_object('id', v_id, 'batch', v_batch, 'from', v_from, 'from_name', public.lwb_acc_shift_name(v_from), 'book', round(v_book, 2));
END
$fn$;

REVOKE ALL ON FUNCTION public.lwb_acc_is_admin_user(uuid), public.lwb_acc_shift_part_notes_ok(jsonb,jsonb,numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_handover_wa_doc(bigint), public.lwb_handover_wa_claim(bigint) FROM PUBLIC, anon, authenticated;
DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.lwb_handover_wa_claim(bigint) TO service_role;
  END IF;
END $g$;
REVOKE ALL ON FUNCTION public.lwb_acc_shift_give4(jsonb,jsonb,text,jsonb), public.lwb_acc_shift_assign(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_acc_shift_give4(jsonb,jsonb,text,jsonb), public.lwb_acc_shift_assign(uuid,text) TO authenticated;

-- Waiting Admin parts from before: closed the same way (received with the giver's count)
UPDATE public.erp_notifications n SET is_read = true
FROM public.lwb_acc_shift_handovers h
WHERE h.status = 'PENDING' AND public.lwb_acc_is_admin_user(h.given_to) AND NOT public.lwb_acc_is_admin_user(h.given_by)
  AND n.user_id = h.given_to AND n.notification_type = 'ACC_SHIFT_HANDOVER' AND n.is_read = false;
UPDATE public.lwb_acc_shift_handovers h SET status = 'RECEIVED', received_amount = h.counted, received_by = h.given_by,
  received_at = now(), receive_note = 'Tijori · kept by Admin, no count', auto_tijori = true
WHERE h.status = 'PENDING' AND public.lwb_acc_is_admin_user(h.given_to) AND NOT public.lwb_acc_is_admin_user(h.given_by);

COMMIT;

NOTIFY pgrst, 'reload schema';

DO $r$ BEGIN
  RAISE NOTICE 'LWB-REPORT give4 %, assign %, tijori trigger %, admin parts auto %',
    to_regprocedure('public.lwb_acc_shift_give4(jsonb,jsonb,text,jsonb)') IS NOT NULL,
    to_regprocedure('public.lwb_acc_shift_assign(uuid,text)') IS NOT NULL,
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_lwb_shift_tijori_auto'),
    (SELECT count(*) FROM public.lwb_acc_shift_handovers WHERE auto_tijori);
END $r$;

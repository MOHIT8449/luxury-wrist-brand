-- LUXURY WRIST BRAND ERP — WHATSAPP AFTER THE CASH HANDOVER (Mohit, 1 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again. No cash book, ledger or handover row is changed.
--
-- Mohit: "when the night cash handover is done (e.g. Yogesh bhai gives the cash to Admin and to the
-- cashier Vishal), both should get a WhatsApp: how much cash, the notes."
--
-- When every part of one handover (cash box popup, split with @tags) is done (Received, or a part
-- cancelled but at least one received), one image goes on WhatsApp to the giver and to every receiver:
--   date / time, given by, total cash, book cash + difference, who got how much (received amount),
--   office / other lines, and the note count (500 x 40 ...).
-- Same image style, template and sender as the daily reports (lwb_daily_whatsapp_setup.sql,
-- Edge Function lwb-daily-whatsapp, template lwb_daily_report: body = "Cash handover", date).
-- A person with no Login Mobile (Manage Users) is skipped. Each person gets it once per handover
-- (lwb_daily_wa_log, kind HANDOVER, report_key = the handover slip no.).
-- Off switch: lwb_daily_wa_config.handover_on (default on). Not tied to "Send reports after Close Day".

BEGIN;

ALTER TABLE public.lwb_daily_wa_config ADD COLUMN IF NOT EXISTS handover_on boolean NOT NULL DEFAULT true;

-- Role name for the image
CREATE OR REPLACE FUNCTION public.lwb_hwa_role(p_role text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT CASE lower(btrim(coalesce(p_role,''))) WHEN 'admin' THEN 'Admin' WHEN 'cashier' THEN 'Cashier' WHEN 'accounts' THEN 'Accounts'
    WHEN 'manager' THEN 'Sales Head' WHEN 'sales' THEN 'Sales' WHEN 'salesman' THEN 'Sales' ELSE '' END
$fn$;

-- One handover (batch) -> {done, date, title, doc, people: [{user_id, name, mobile}]}
CREATE OR REPLACE FUNCTION public.lwb_handover_wa_doc(p_batch bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  h record; rows jsonb := '[]'::jsonb; v_total numeric; v_ex numeric := 0; v_diff numeric; v_pending int; v_recv int;
  v_notes jsonb; k text; n numeric; p record; v_people jsonb; v_who text; v_ncount numeric := 0;
BEGIN
  SELECT x.batch_id, x.given_by, x.given_at, x.book_cash, x.counted_notes, x.note, x.bag_no INTO h
  FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = p_batch ORDER BY x.id LIMIT 1;
  IF h.batch_id IS NULL THEN RETURN NULL; END IF;
  SELECT count(*) FILTER (WHERE x.status = 'PENDING'), count(*) FILTER (WHERE x.status = 'RECEIVED'),
         coalesce(sum(x.counted) FILTER (WHERE x.status <> 'CANCELLED'), 0)
    INTO v_pending, v_recv, v_total FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = p_batch;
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
  FOR p IN SELECT x.given_to, x.counted, x.status, x.received_amount, x.receive_note FROM public.lwb_acc_shift_handovers x
           WHERE x.batch_id = p_batch ORDER BY x.id LOOP
    rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array(
        upper(public.lwb_acc_shift_name(p.given_to)) || coalesce(' (' || nullif(public.lwb_hwa_role(public.lwb_acc_shift_role(p.given_to)), '') || ')', ''),
        public.lwb_wa_num(p.counted),
        CASE WHEN p.status = 'RECEIVED' THEN public.lwb_wa_num(p.received_amount) ELSE '—' END,
        CASE p.status WHEN 'RECEIVED' THEN 'Received' WHEN 'CANCELLED' THEN 'Cancelled' ELSE 'Waiting' END),
      false, CASE WHEN p.status = 'CANCELLED' THEN 'r' WHEN p.status = 'RECEIVED' AND abs(coalesce(p.received_amount, 0) - p.counted) >= 1 THEN 'r'
                  WHEN p.status = 'RECEIVED' THEN 'g' END));
  END LOOP;
  IF to_regclass('public.lwb_acc_shift_extra') IS NOT NULL THEN
    FOR p IN EXECUTE 'SELECT kind, name, amount FROM public.lwb_acc_shift_extra WHERE batch_id = $1 AND cancelled_at IS NULL ORDER BY id' USING p_batch LOOP
      rows := rows || jsonb_build_array(jsonb_build_array('tr', jsonb_build_array(
        CASE WHEN p.kind = 'OFFICE' THEN 'OFFICE / GODOWN' ELSE coalesce(p.name, 'OTHER') END, public.lwb_wa_num(p.amount), '—', 'Kept')));
    END LOOP;
  END IF;

  v_notes := h.counted_notes;
  IF v_notes IS NOT NULL AND jsonb_typeof(v_notes) = 'object' THEN
    rows := rows || jsonb_build_array(jsonb_build_array('sec', 'Notes counted by ' || v_who),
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

  RETURN jsonb_build_object('done', v_pending = 0 AND v_recv > 0, 'date', (h.given_at AT TIME ZONE 'Asia/Kolkata')::date,
    'title', 'Cash handover', 'doc', jsonb_build_object('who', 'CASH HANDOVER · SLIP ' || p_batch, 'rows', rows), 'people', v_people);
END;
$fn$;

-- Sender side (Edge Function, service role): queue one row per person, same shape as lwb_daily_wa_claim.
CREATE OR REPLACE FUNCTION public.lwb_handover_wa_claim(p_batch bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE d jsonb; s jsonb; v_id bigint; out jsonb := '[]'::jsonb; v_date date;
BEGIN
  d := public.lwb_handover_wa_doc(p_batch);
  IF d IS NULL OR NOT (d->>'done')::boolean THEN RETURN jsonb_build_object('messages', '[]'::jsonb); END IF;
  v_date := (d->>'date')::date;
  FOR s IN SELECT x FROM jsonb_array_elements(d->'people') x LOOP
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
REVOKE ALL ON FUNCTION public.lwb_hwa_role(text), public.lwb_handover_wa_doc(bigint), public.lwb_handover_wa_claim(bigint) FROM PUBLIC, anon, authenticated;
DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.lwb_handover_wa_claim(bigint) TO service_role;
  END IF;
END $g$;

-- Start the send (pg_net, after the transaction commits)
CREATE OR REPLACE FUNCTION public.lwb_handover_wa_call(p_batch bigint)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE c public.lwb_daily_wa_config;
BEGIN
  SELECT * INTO c FROM public.lwb_daily_wa_config WHERE id = 1;
  IF c.id IS NULL OR NOT c.handover_on THEN RETURN false; END IF;
  IF to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL THEN RETURN false; END IF;
  EXECUTE 'SELECT net.http_post(url := $1, body := $3, params := ''{}''::jsonb, headers := $2, timeout_milliseconds := 120000)'
    USING c.project_url || '/functions/v1/lwb-daily-whatsapp',
          jsonb_build_object('Content-Type', 'application/json', 'x-lwb-wa-secret', c.webhook_secret),
          jsonb_build_object('handover', p_batch);
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_handover_wa_call(bigint) FROM PUBLIC, anon, authenticated;

-- A part becomes Received / Cancelled; the last open part of the handover -> send.
CREATE OR REPLACE FUNCTION public.lwb_handover_wa_on_done()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF OLD.status = 'PENDING' AND NEW.status IN ('RECEIVED', 'CANCELLED') AND NEW.batch_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = NEW.batch_id AND x.status = 'PENDING' AND x.id <> NEW.id)
     AND EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = NEW.batch_id
                 AND (x.status = 'RECEIVED' OR (x.id = NEW.id AND NEW.status = 'RECEIVED'))) THEN
    PERFORM public.lwb_handover_wa_call(NEW.batch_id);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;      -- a WhatsApp problem must never stop the handover
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_handover_wa_on_done() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_handover_wa ON public.lwb_acc_shift_handovers;
CREATE TRIGGER trg_lwb_handover_wa AFTER UPDATE OF status ON public.lwb_acc_shift_handovers
  FOR EACH ROW EXECUTE FUNCTION public.lwb_handover_wa_on_done();

COMMIT;

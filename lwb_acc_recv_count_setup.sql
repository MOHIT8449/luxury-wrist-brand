-- LUXURY WRIST BRAND ERP — THE PERSON WHO TAKES THE CASH COUNTS THE NOTES TOO (Mohit, 28 Nov 2026)
--
-- Mohit: Yogesh bhai counts the notes (e.g. Rs 500 x 40) and hands the box to Vishal. Vishal counts again on his
-- own phone when he presses Received: the popup shows the giver's count next to each note and his own count.
-- Same for the morning, when Admin hands the tijori cash to the cashier. The A5 slip prints both counts.
-- Builds on lwb_acc_cash_split_handover_setup.sql + lwb_acc_handover_slip_setup.sql.
-- Money: same as Received before (the received amount = his count); no new cash book / ledger row.
--
--   lwb_acc_shift_handovers.recv_notes                 the notes the receiver counted
--   lwb_acc_shift_receive_count(id, notes, note)       Received with the receiver's own note count
--   lwb_acc_shift_slip(id)                             + parts[].recv_notes

BEGIN;

ALTER TABLE public.lwb_acc_shift_handovers ADD COLUMN IF NOT EXISTS recv_notes jsonb;

CREATE OR REPLACE FUNCTION public.lwb_acc_shift_receive_count(p_id bigint, p_notes jsonb, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_amt numeric; v_notes jsonb; r jsonb;
BEGIN
  v_amt := public.lwb_acc_shift_count(p_notes);   -- checks the note keys / counts
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Count the notes first'; END IF;
  SELECT coalesce(jsonb_object_agg(e.key, CASE WHEN e.key = 'coins' THEN round(e.value::text::numeric, 2) ELSE floor(e.value::text::numeric) END), '{}'::jsonb)
    INTO v_notes FROM jsonb_each(p_notes) e WHERE e.value::text::numeric > 0;
  r := public.lwb_acc_shift_receive(p_id, v_amt, p_note);
  UPDATE public.lwb_acc_shift_handovers SET recv_notes = v_notes WHERE id = p_id;
  RETURN r || jsonb_build_object('notes', v_notes);
END
$fn$;

-- The A5 slip (same as lwb_acc_handover_slip_setup.sql) + each part's recv_notes.
CREATE OR REPLACE FUNCTION public.lwb_acc_shift_slip(p_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE h public.lwb_acc_shift_handovers%ROWTYPE; v_last jsonb; v_close jsonb; v_prev jsonb;
BEGIN
  SELECT * INTO h FROM public.lwb_acc_shift_handovers WHERE id = p_id;
  IF h.id IS NULL THEN RAISE EXCEPTION 'Handover not found'; END IF;
  IF NOT public.lwb_acc_shift_ok(auth.uid()) AND NOT EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers x
       WHERE x.batch_id = h.batch_id AND (x.given_to = auth.uid() OR x.given_by = auth.uid())) THEN
    RAISE EXCEPTION 'Admin / Accounts / Cashier only'; END IF;
  SELECT jsonb_build_object('kind', 'CLOSE', 'at', c.closed_at, 'day', c.close_date, 'by_name', public.lwb_acc_shift_name(c.closed_by),
           'counted', c.counted, 'notes', c.counted_notes)
    INTO v_close FROM public.lwb_acc_day_close c
   WHERE c.closed_at < h.given_at AND c.counted_notes IS NOT NULL ORDER BY c.closed_at DESC, c.id DESC LIMIT 1;
  SELECT jsonb_build_object('kind', 'HANDOVER', 'at', x.given_at, 'day', (x.given_at AT TIME ZONE 'Asia/Kolkata')::date,
           'by_name', public.lwb_acc_shift_name(x.given_by), 'counted', sum(x.counted) OVER (PARTITION BY x.batch_id), 'notes', x.counted_notes)
    INTO v_prev FROM public.lwb_acc_shift_handovers x
   WHERE x.status <> 'CANCELLED' AND x.batch_id <> h.batch_id AND x.given_at < h.given_at AND x.counted_notes IS NOT NULL
   ORDER BY x.given_at DESC, x.id LIMIT 1;
  v_last := CASE WHEN v_prev IS NULL THEN v_close WHEN v_close IS NULL THEN v_prev
                 WHEN (v_prev->>'at')::timestamptz > (v_close->>'at')::timestamptz THEN v_prev ELSE v_close END;
  RETURN jsonb_build_object(
    'id', h.batch_id, 'slip_no', h.batch_id, 'at', h.given_at, 'day', (h.given_at AT TIME ZONE 'Asia/Kolkata')::date,
    'by_name', public.lwb_acc_shift_name(h.given_by), 'by_role', public.lwb_acc_shift_role(h.given_by),
    'book', h.book_cash, 'notes', h.counted_notes, 'note', h.note, 'bag_no', h.bag_no,
    'give_sign', h.give_sign, 'give_signed_at', h.give_signed_at,
    'parts', (SELECT jsonb_agg(jsonb_build_object('id', x.id, 'to_name', public.lwb_acc_shift_name(x.given_to), 'to_role', public.lwb_acc_shift_role(x.given_to),
                'amount', x.counted, 'status', x.status, 'received', x.received_amount, 'received_at', x.received_at, 'receive_note', x.receive_note,
                'recv_sign', x.recv_sign, 'recv_signed_at', x.recv_signed_at, 'recv_notes', x.recv_notes) ORDER BY x.id)
              FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = h.batch_id AND x.status <> 'CANCELLED'),
    'total', (SELECT sum(x.counted) FROM public.lwb_acc_shift_handovers x WHERE x.batch_id = h.batch_id AND x.status <> 'CANCELLED'),
    'extra', coalesce((SELECT jsonb_agg(jsonb_build_object('kind', e.kind, 'name', e.name, 'amount', e.amount) ORDER BY e.id)
              FROM public.lwb_acc_shift_extra e WHERE e.batch_id = h.batch_id AND e.cancelled_at IS NULL), '[]'::jsonb),
    'diff', (SELECT jsonb_build_object('kind', d.kind, 'amount', d.amount) FROM public.lwb_acc_cash_diff d
              WHERE d.batch_id = h.batch_id AND d.cancelled_at IS NULL ORDER BY d.id DESC LIMIT 1),
    'last', v_last,
    'printed_by', public.lwb_acc_shift_name(auth.uid()), 'printed_at', now());
END
$fn$;

REVOKE ALL ON FUNCTION public.lwb_acc_shift_receive_count(bigint,jsonb,text), public.lwb_acc_shift_slip(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_acc_shift_receive_count(bigint,jsonb,text), public.lwb_acc_shift_slip(bigint) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Result: every row should say true.
SELECT 'recv_notes column' AS item, EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
  AND table_name = 'lwb_acc_shift_handovers' AND column_name = 'recv_notes')::text AS ok
UNION ALL SELECT 'receive with count', (to_regprocedure('public.lwb_acc_shift_receive_count(bigint,jsonb,text)') IS NOT NULL)::text;

-- LUXURY WRIST BRAND ERP — SALES RETURN FOR THE CASHIER, ACCOUNTS VERIFIES (25 Dec 2026)
--
-- Mohit (25 Dec 2026): give the Cashier a Sales Return option.
-- The Cashier writes what a party gave back (against its Tally bill, or without a bill). Nothing changes in the party's
-- balance until Accounts / Admin press Verify; then the same return as in Accounts > Returns is saved (RET-xxxx, and a
-- credit note when it is on a bill). The right to make a credit note stays with Accounts / Admin. Stock does not change here.
--   * lwb_acc_ret_role()      'admin' / 'accounts' / 'cashier' (Cashier login, today's cash box holder, or a login with the
--                             Cashier page ticked) / NULL.
--   * lwb_acc_ret_bills()     Tally bills of the last 400 days to choose from.
--   * lwb_acc_ret_add(p)      send a return to Accounts (checked with the rules of lwb_party_return_save, nothing saved there).
--   * lwb_acc_ret_list()      waiting ones + the last 30 days (the Cashier: only his own).
--   * lwb_acc_ret_decide(id, act, note, cn)   VERIFY / REJECT = Accounts, Admin; CANCEL = the one who sent it.
-- lwb_party_return_form / lwb_party_return_save are changed in place (text replace); a line that is not found stops the file.
-- Run again after lwb_party_return_setup.sql. Nothing is deleted. Safe to run again.

BEGIN;

CREATE SEQUENCE IF NOT EXISTS public.lwb_acc_ret_no_seq;
CREATE TABLE IF NOT EXISTS public.lwb_acc_ret_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  req_no      text NOT NULL UNIQUE,
  order_id    uuid REFERENCES public.orders(id) ON DELETE CASCADE,
  party       text NOT NULL,
  return_date date NOT NULL,
  amount      numeric(14,2) NOT NULL CHECK (amount > 0),
  items       jsonb NOT NULL,          -- as typed, given to lwb_party_return_save on Verify
  lines       jsonb NOT NULL,          -- checked lines with rate and amount, for the screen
  note        text CHECK (note IS NULL OR length(note) <= 300),
  status      text NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','VERIFIED','REJECTED','CANCELLED')),
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  decided_by  uuid,
  decided_at  timestamptz,
  decide_note text,
  return_id   uuid,
  return_no   text,
  credit_note text
);
CREATE INDEX IF NOT EXISTS lwb_acc_ret_requests_status_idx ON public.lwb_acc_ret_requests(status, created_at DESC);
ALTER TABLE public.lwb_acc_ret_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_acc_ret_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_acc_ret_no_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_acc_ret_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN lower(btrim(p.role)) IN ('admin','accounts') THEN lower(btrim(p.role))
              WHEN public.lwb_acc_cashier()
                OR EXISTS (SELECT 1 FROM public.lwb_user_page_access a WHERE a.user_id = p.id
                           AND 'accounts-dashboard.html#cash' = ANY (a.extra)) THEN 'cashier' END
  FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
$fn$;

DO $do$
DECLARE d text; o text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'lwb_party_return_form';
  IF position('/*lwb_acc_ret*/' IN d) = 0 THEN
    o := 'IF NOT public.lwb_tally_staff() THEN';
    IF position(o IN d) = 0 THEN RAISE EXCEPTION 'lwb_party_return_form: role line not found'; END IF;
    EXECUTE replace(d, o, 'IF public.lwb_acc_ret_role() IS NULL /*lwb_acc_ret*/ THEN');
  END IF;

  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'lwb_party_return_save';
  IF position('/*lwb_acc_ret*/' IN d) = 0 THEN
    o := 'IF NOT public.lwb_tally_staff() THEN';
    IF position(o IN d) = 0 THEN RAISE EXCEPTION 'lwb_party_return_save: role line not found'; END IF;
    -- lwb.ret_check = 1 (set only inside lwb_acc_ret_add): check the lines and give the value back, save nothing
    d := replace(d, o, 'IF NOT public.lwb_tally_staff() AND coalesce(current_setting(''lwb.ret_check'', true),'''') <> ''1'' /*lwb_acc_ret*/ THEN');
    o := '  v_no := ''RET-''';
    IF position(o IN d) = 0 THEN RAISE EXCEPTION 'lwb_party_return_save: number line not found'; END IF;
    d := replace(d, o, '  IF coalesce(current_setting(''lwb.ret_check'', true),'''') = ''1'' THEN
    RETURN jsonb_build_object(''party'', v_party, ''order_no'', v_order_no, ''amount'', v_total, ''lines'', v_lines);
  END IF;
' || o);
    EXECUTE d;
  END IF;
END
$do$;

CREATE OR REPLACE FUNCTION public.lwb_acc_ret_bills()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF public.lwb_acc_ret_role() IS NULL THEN RAISE EXCEPTION 'Only the Cashier, Accounts or Admin can enter a sales return'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'party', o.party,
      'parent', public.lwb_party_parent(o.party), 'invoice_no', t.invoice_no, 'invoice_date', t.invoice_date, 'bill_amount', t.amount)
      ORDER BY t.invoice_date DESC, o.order_no DESC), '[]'::jsonb)
    FROM public.lwb_tally_invoices t
    JOIN (SELECT x.id, x.order_no::text AS order_no, x.created_by,
                 btrim(public.lwb_order_party(x.customer_name, x.cash_buyer_name, x.cash_buyer_mobile, x.billed_by)::text) AS party
          FROM public.orders x) o ON o.id = t.order_id
    WHERE t.invoice_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - 400
      AND (NOT (SELECT public.lwb_admin_po_blind()) OR o.created_by IS NULL
           OR NOT (o.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[]))));
END
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_acc_ret_add(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_order uuid := nullif(p->>'order_id','')::uuid;
  v_date date := nullif(p->>'date','')::date;
  v_note text := nullif(btrim(coalesce(p->>'note','')),'');
  c jsonb; v_no text; v_id uuid; v_dup text; v_by text;
BEGIN
  IF public.lwb_acc_ret_role() IS DISTINCT FROM 'cashier' THEN RAISE EXCEPTION 'Only the Cashier sends a sales return for verify. Accounts enter it in Returns.'; END IF;
  IF v_order IS NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_customer_master m WHERE upper(btrim(m.customer_name)) = upper(btrim(coalesce(p->>'party','')))) THEN
    RAISE EXCEPTION 'Choose the party from the list (Party Master).';
  END IF;
  PERFORM set_config('lwb.ret_check', '1', true);
  c := public.lwb_party_return_save(v_order, p->>'party', v_date, p->'items', v_note, NULL);
  PERFORM set_config('lwb.ret_check', '', true);

  -- the same goods sent twice (double tap, or two people)
  PERFORM pg_advisory_xact_lock(hashtext('lwb_acc_ret'));
  SELECT r.req_no INTO v_dup FROM public.lwb_acc_ret_requests r
  WHERE r.status = 'WAITING' AND r.order_id IS NOT DISTINCT FROM v_order AND upper(r.party) = upper(c->>'party')
    AND (v_order IS NOT NULL OR (r.return_date = v_date AND r.amount = (c->>'amount')::numeric)) LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION '% of this % is already waiting for Accounts. Cancel it first if it is wrong.', v_dup, CASE WHEN v_order IS NULL THEN 'party' ELSE 'bill' END; END IF;

  v_no := 'SR-' || lpad(nextval('public.lwb_acc_ret_no_seq')::text, 4, '0');
  INSERT INTO public.lwb_acc_ret_requests(req_no, order_id, party, return_date, amount, items, lines, note, created_by)
  VALUES (v_no, v_order, c->>'party', v_date, (c->>'amount')::numeric, p->'items', c->'lines', v_note, auth.uid()) RETURNING id INTO v_id;

  SELECT nullif(btrim(u.full_name),'') INTO v_by FROM public.user_profiles u WHERE u.id = auth.uid();
  INSERT INTO public.erp_notifications (user_id, title, message, notification_type, ref_type, ref_id)
  SELECT u.id, left('Verify sales return: ' || v_no || ' · ' || (c->>'party'), 150),
         left('₹' || (c->>'amount') || coalesce(' · ' || (c->>'order_no'), ' · no bill') || coalesce(' · by ' || v_by, '')
              || '. The party''s balance changes only after Verify.' || coalesce(' Note: ' || v_note, ''), 600),
         'SALES_RETURN_REQ', 'ACC_RET', v_id::text
  FROM public.user_profiles u WHERE u.active = true AND lower(btrim(u.role)) IN ('accounts','admin');
  RETURN jsonb_build_object('id', v_id, 'req_no', v_no, 'party', c->>'party', 'amount', (c->>'amount')::numeric);
END
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_acc_ret_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_acc_ret_role();
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Only the Cashier, Accounts or Admin can see sales returns'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'req_no', r.req_no, 'party', r.party, 'order_no', o.order_no,
      'invoice_no', t.invoice_no, 'return_date', r.return_date, 'amount', r.amount, 'lines', r.lines, 'note', r.note, 'status', r.status,
      'by', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = r.created_by), 'at', r.created_at,
      'decided_by', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = r.decided_by), 'decided_at', r.decided_at,
      'decide_note', r.decide_note, 'return_no', r.return_no, 'credit_note', r.credit_note,
      'can_verify', r.status = 'WAITING' AND v_role IN ('admin','accounts'),
      'can_cancel', r.status = 'WAITING' AND r.created_by = auth.uid())
      ORDER BY (r.status = 'WAITING') DESC, r.created_at DESC), '[]'::jsonb)
    FROM public.lwb_acc_ret_requests r
    LEFT JOIN public.orders o ON o.id = r.order_id
    LEFT JOIN public.lwb_tally_invoices t ON t.order_id = r.order_id
    WHERE (r.status = 'WAITING' OR r.created_at >= now() - interval '30 days')
      AND (v_role <> 'cashier' OR r.created_by = auth.uid()));
END
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_acc_ret_decide(p_id uuid, p_act text, p_note text DEFAULT NULL, p_cn text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_acc_ret_role(); r public.lwb_acc_ret_requests%ROWTYPE; s jsonb;
  v_note text := nullif(btrim(coalesce(p_note,'')),''); v_to text;
BEGIN
  SELECT * INTO r FROM public.lwb_acc_ret_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_role IS NULL THEN RAISE EXCEPTION 'Sales return not found'; END IF;
  IF p_act = 'CANCEL' THEN
    IF r.created_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Only the one who sent it can cancel it'; END IF;
  ELSIF p_act IN ('VERIFY','REJECT') THEN
    IF v_role NOT IN ('admin','accounts') THEN RAISE EXCEPTION 'Only Accounts or Admin can verify a sales return'; END IF;
  ELSE RAISE EXCEPTION 'Unknown action'; END IF;
  IF r.status <> 'WAITING' THEN RAISE EXCEPTION '% is already %.', r.req_no, lower(r.status); END IF;
  IF length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long'; END IF;
  IF p_act = 'REJECT' AND length(coalesce(v_note,'')) < 3 THEN RAISE EXCEPTION 'Write why it is sent back'; END IF;

  IF p_act = 'VERIFY' THEN
    s := public.lwb_party_return_save(r.order_id, r.party, r.return_date, r.items, r.note, p_cn);
    IF (s->>'amount')::numeric <> r.amount THEN
      RAISE EXCEPTION 'The PO rate changed after this was sent: % was ₹%, now ₹%. Send it back and let the Cashier enter it again.', r.req_no, r.amount, s->>'amount';
    END IF;
    -- "By" in Accounts > Returns = the Cashier who took the goods note; who verified stays on the request
    UPDATE public.lwb_party_returns SET created_by = r.created_by WHERE id = (s->>'id')::uuid;
  END IF;
  v_to := CASE p_act WHEN 'VERIFY' THEN 'VERIFIED' WHEN 'REJECT' THEN 'REJECTED' ELSE 'CANCELLED' END;
  UPDATE public.lwb_acc_ret_requests SET status = v_to, decided_by = auth.uid(), decided_at = now(), decide_note = v_note,
    return_id = (s->>'id')::uuid, return_no = s->>'return_no', credit_note = s->>'credit_note' WHERE id = p_id;
  UPDATE public.erp_notifications SET is_read = true
  WHERE notification_type = 'SALES_RETURN_REQ' AND ref_type = 'ACC_RET' AND ref_id = p_id::text AND is_read = false;
  IF p_act <> 'CANCEL' THEN
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type, ref_type, ref_id)
    VALUES (r.created_by, left('Sales return ' || CASE p_act WHEN 'VERIFY' THEN 'verified: ' ELSE 'sent back: ' END || r.req_no || ' · ' || r.party, 150),
      left('₹' || r.amount || CASE p_act WHEN 'VERIFY' THEN ' is taken off the party''s balance (' || (s->>'return_no') || ').' ELSE ' is not saved. Enter it again if needed.' END || coalesce(' Note: ' || v_note, ''), 600),
      'SALES_RETURN_DONE', 'ACC_RET', p_id::text);
  END IF;
  RETURN jsonb_build_object('status', v_to, 'req_no', r.req_no, 'return_no', s->>'return_no', 'credit_note', s->>'credit_note', 'amount', r.amount);
END
$fn$;

REVOKE ALL ON FUNCTION public.lwb_acc_ret_role(), public.lwb_acc_ret_bills(), public.lwb_acc_ret_add(jsonb), public.lwb_acc_ret_list(), public.lwb_acc_ret_decide(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_acc_ret_role(), public.lwb_acc_ret_bills(), public.lwb_acc_ret_add(jsonb), public.lwb_acc_ret_list(), public.lwb_acc_ret_decide(uuid, text, text, text) TO authenticated;

COMMIT;

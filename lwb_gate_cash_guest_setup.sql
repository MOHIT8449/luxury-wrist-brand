-- LUXURY WRIST BRAND ERP — GATE PASS: CASH SALE AT THE GATE + GUEST / VISITOR ENTRY (Mohit, 18 Dec 2026)
--
-- Mohit: the Gate Pass holder must also
--   1. write a CASH SALE at the gate (same CASH SALE party as PO Entry: buyer name + mobile, SKU, cases, cash);
--      it goes to the Sales Head for approval; only an approved sale may leave the gate. The Sales Head (or Admin)
--      can then make the CASH SALE PO from it (PO Entry ?gcash=<id> fills party, buyer and SKUs).
--   2. keep a GUEST entry: anyone who comes to the godown (guest, company person, service, interview, ...),
--      whom he meets, time in / time out. The person he comes to meet gets a bell.
--
--   lwb_gate_cash_sales          one row per cash sale at the gate: WAITING -> APPROVED | REJECTED -> OUT; CANCELLED
--   lwb_gate_visitors            one row per visitor: in_at, out_at (NULL = still inside)
--   lwb_gate_cash_add(p)         gate holder / Admin / Sales Head: {buyer_name, buyer_mobile, vehicle_no, pay_mode,
--                                amount, note, lines:[{sku, cs, pcs}]} -> bell GATE_CASH to Admin + Sales Head
--   lwb_gate_cash_decide(id, ok, note)   Sales Head / Admin: approve / reject (reject needs a note); bell back to the gate
--   lwb_gate_cash_out(id)        gate holder / Admin / Sales Head: approved goods handed over, buyer left (time)
--   lwb_gate_cash_cancel(id, note)       the writer / Admin / Sales Head, before it went out
--   lwb_gate_cash_po(id, order)  PO Entry links the CASH SALE PO made from it (Sales Head / Admin)
--   lwb_gate_cash_get(id)        one sale (for PO Entry)
--   lwb_gate_visit_in(p)         gate holder / Admin / Sales Head: {kind, name, mobile, company, meet_user, purpose,
--                                vehicle_no, persons, note} -> bell GATE_GUEST to the person met
--   lwb_gate_visit_out(id)       same people: visitor left
--   lwb_gate_extra(p_days)       what the Gate Pass page shows: cash sales (open + last days), visitors (today + inside),
--                                staff list for "meet whom", rights
-- Needs: lwb_gate_pass_setup.sql, lwb_cash_sale_party_setup.sql. Nothing is dropped or deleted. Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_gate_cash_sales (
  id           bigserial PRIMARY KEY,
  day          date NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  buyer_name   text NOT NULL CHECK (length(buyer_name) BETWEEN 2 AND 80),
  buyer_mobile text NOT NULL CHECK (buyer_mobile ~ '^[6-9][0-9]{9}$'),
  vehicle_no   text CHECK (vehicle_no IS NULL OR length(vehicle_no) <= 20),
  pay_mode     text NOT NULL DEFAULT 'CASH' CHECK (pay_mode IN ('CASH','UPI')),
  amount       numeric(12,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000),
  lines        jsonb NOT NULL,
  cases        numeric(12,2) NOT NULL DEFAULT 0,
  note         text CHECK (note IS NULL OR length(note) <= 300),
  status       text NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','APPROVED','REJECTED','OUT','CANCELLED')),
  by_user      uuid NOT NULL,
  by_name      text,
  dec_by       uuid,
  dec_name     text,
  dec_at       timestamptz,
  dec_note     text CHECK (dec_note IS NULL OR length(dec_note) <= 300),
  out_at       timestamptz,
  out_by       uuid,
  out_name     text,
  order_id     uuid,
  order_no     text
);
CREATE INDEX IF NOT EXISTS lwb_gate_cash_sales_day ON public.lwb_gate_cash_sales (day DESC, at DESC);
CREATE INDEX IF NOT EXISTS lwb_gate_cash_sales_open ON public.lwb_gate_cash_sales (status) WHERE status IN ('WAITING','APPROVED');
ALTER TABLE public.lwb_gate_cash_sales ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gate_cash_sales FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_gate_cash_sales_id_seq FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_gate_visitors (
  id          bigserial PRIMARY KEY,
  day         date NOT NULL,
  kind        text NOT NULL DEFAULT 'GUEST' CHECK (kind IN ('GUEST','COMPANY','SERVICE','INTERVIEW','DELIVERY','OTHER')),
  name        text NOT NULL CHECK (length(name) BETWEEN 2 AND 80),
  mobile      text CHECK (mobile IS NULL OR mobile ~ '^[6-9][0-9]{9}$'),
  company     text CHECK (company IS NULL OR length(company) <= 80),
  meet_user   uuid,
  meet_name   text CHECK (meet_name IS NULL OR length(meet_name) <= 80),
  purpose     text CHECK (purpose IS NULL OR length(purpose) <= 120),
  vehicle_no  text CHECK (vehicle_no IS NULL OR length(vehicle_no) <= 20),
  persons     integer NOT NULL DEFAULT 1 CHECK (persons BETWEEN 1 AND 50),
  note        text CHECK (note IS NULL OR length(note) <= 300),
  in_at       timestamptz NOT NULL DEFAULT now(),
  in_by       uuid NOT NULL,
  in_name     text,
  out_at      timestamptz,
  out_by      uuid,
  out_name    text
);
CREATE INDEX IF NOT EXISTS lwb_gate_visitors_day ON public.lwb_gate_visitors (day DESC, in_at DESC);
CREATE INDEX IF NOT EXISTS lwb_gate_visitors_inside ON public.lwb_gate_visitors (in_at) WHERE out_at IS NULL;
ALTER TABLE public.lwb_gate_visitors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gate_visitors FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_gate_visitors_id_seq FROM PUBLIC, anon, authenticated;

-- ---------- helpers ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_mobile(p text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $fn$
DECLARE v text := regexp_replace(coalesce(p,''), '\D', '', 'g');
BEGIN
  IF length(v) = 12 AND left(v,2) = '91' THEN v := substr(v,3); END IF;
  IF length(v) = 11 AND left(v,1) = '0' THEN v := substr(v,2); END IF;
  RETURN nullif(v,'');
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_cash_no(p_id bigint)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT 'GC-' || lpad(p_id::text, 4, '0') $fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_cash_json(c public.lwb_gate_cash_sales)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $fn$
  SELECT jsonb_build_object('id', c.id, 'no', public.lwb_gate_cash_no(c.id), 'day', c.day, 'at', c.at,
    'buyer_name', c.buyer_name, 'buyer_mobile', c.buyer_mobile, 'vehicle_no', c.vehicle_no, 'pay_mode', c.pay_mode,
    'amount', c.amount, 'cases', c.cases, 'lines', c.lines, 'note', c.note, 'status', c.status,
    'by_id', c.by_user, 'by', c.by_name, 'dec_by', c.dec_name, 'dec_at', c.dec_at, 'dec_note', c.dec_note,
    'out_at', c.out_at, 'out_by', c.out_name, 'order_id', c.order_id, 'order_no', c.order_no)
$fn$;

-- ---------- 1. cash sale ----------
-- p = {buyer_name, buyer_mobile, vehicle_no, pay_mode, amount, note, lines:[{sku, cs, pcs}]}
CREATE OR REPLACE FUNCTION public.lwb_gate_cash_add(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_name text := upper(regexp_replace(btrim(coalesce(p->>'buyer_name','')), '\s+', ' ', 'g'));
  v_mob text := public.lwb_gate_mobile(p->>'buyer_mobile');
  v_mode text := upper(coalesce(nullif(btrim(p->>'pay_mode'),''),'CASH'));
  v_amt numeric;
  v_lines jsonb := CASE WHEN jsonb_typeof(p->'lines') = 'array' THEN p->'lines' ELSE '[]'::jsonb END;
  v_clean jsonb; v_cases numeric; v_txt text;
  r public.lwb_gate_cash_sales%ROWTYPE;
BEGIN
  IF NOT public.lwb_gate_can(auth.uid()) THEN RAISE EXCEPTION 'Only today''s gate duty holder (or Admin / Sales Head) can write a cash sale.'; END IF;
  IF length(v_name) < 2 THEN RAISE EXCEPTION 'Enter the buyer name.'; END IF;
  IF coalesce(v_mob,'') !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Buyer mobile must be a 10-digit number.'; END IF;
  IF v_mode NOT IN ('CASH','UPI') THEN RAISE EXCEPTION 'Payment is Cash or UPI.'; END IF;
  IF coalesce(p->>'amount','') !~ '^\d{1,7}(\.\d{1,2})?$' THEN RAISE EXCEPTION 'Enter the amount taken from the buyer.'; END IF;
  v_amt := (p->>'amount')::numeric;
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Enter the amount taken from the buyer.'; END IF;
  IF length(coalesce(p->>'note','')) > 300 THEN RAISE EXCEPTION 'Note is too long.'; END IF;
  IF jsonb_array_length(v_lines) = 0 OR jsonb_array_length(v_lines) > 40 THEN RAISE EXCEPTION 'Add 1 to 40 SKU lines.'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_lines) x
             WHERE nullif(btrim(coalesce(x->>'sku','')),'') IS NULL OR length(x->>'sku') > 120
                OR coalesce(nullif(x->>'cs',''),'0') !~ '^\d{1,5}$' OR coalesce(nullif(x->>'pcs',''),'0') !~ '^\d{1,6}$'
                OR coalesce(nullif(x->>'cs',''),'0')::int + coalesce(nullif(x->>'pcs',''),'0')::int = 0) THEN
    RAISE EXCEPTION 'Each line needs the SKU and cases or pcs.';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('sku', upper(btrim(x->>'sku')), 'cs', coalesce(nullif(x->>'cs',''),'0')::int,
           'pcs', coalesce(nullif(x->>'pcs',''),'0')::int)),
         sum(coalesce(nullif(x->>'cs',''),'0')::int),
         string_agg(upper(btrim(x->>'sku')) || ' ' || concat_ws(' + ',
           CASE WHEN coalesce(nullif(x->>'cs',''),'0')::int > 0 THEN (x->>'cs') || ' cs' END,
           CASE WHEN coalesce(nullif(x->>'pcs',''),'0')::int > 0 THEN (x->>'pcs') || ' pcs' END), ', ')
  INTO v_clean, v_cases, v_txt FROM jsonb_array_elements(v_lines) x;

  INSERT INTO public.lwb_gate_cash_sales(day, buyer_name, buyer_mobile, vehicle_no, pay_mode, amount, lines, cases, note, by_user, by_name)
  VALUES (public.lwb_gate_today(), left(v_name,80), v_mob,
          nullif(upper(regexp_replace(coalesce(p->>'vehicle_no',''),'[^A-Za-z0-9]','','g')),''), v_mode, v_amt, v_clean, coalesce(v_cases,0),
          nullif(btrim(coalesce(p->>'note','')),''), auth.uid(), public.lwb_gate_name(auth.uid()))
  RETURNING * INTO r;

  PERFORM public.lwb_gate_bell(public.lwb_gate_heads(), 'GATE_CASH',
    'Cash sale at gate: ' || public.lwb_gate_cash_no(r.id) || ' · ₹' || to_char(v_amt, 'FM99,99,99,990'),
    r.buyer_name || ' (' || r.buyer_mobile || '): ' || v_txt || '. ' || v_mode || ' ₹' || to_char(v_amt, 'FM99,99,99,990')
      || coalesce('. Note: ' || r.note, '') || '. By ' || coalesce(r.by_name,'') || '. Approve before the goods go out.',
    'GATE_CASH', r.id::text);
  RETURN public.lwb_gate_cash_json(r);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_cash_decide(p_id bigint, p_ok boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_gate_cash_sales%ROWTYPE; v_note text := nullif(btrim(coalesce(p_note,'')),'');
BEGIN
  IF coalesce(public.lwb_gate_role(auth.uid()),'') NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Only the Sales Head or Admin approves a cash sale.'; END IF;
  IF length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long.'; END IF;
  IF NOT coalesce(p_ok,false) AND v_note IS NULL THEN RAISE EXCEPTION 'Write why it is not OK.'; END IF;
  SELECT * INTO r FROM public.lwb_gate_cash_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cash sale not found.'; END IF;
  IF r.status <> 'WAITING' THEN RAISE EXCEPTION 'This cash sale is already %.', lower(r.status); END IF;
  UPDATE public.lwb_gate_cash_sales SET status = CASE WHEN p_ok THEN 'APPROVED' ELSE 'REJECTED' END,
    dec_by = auth.uid(), dec_name = public.lwb_gate_name(auth.uid()), dec_at = now(), dec_note = v_note
  WHERE id = p_id RETURNING * INTO r;
  PERFORM public.lwb_gate_bell(ARRAY[r.by_user, public.lwb_gate_holder()], 'GATE_CASH_DONE',
    public.lwb_gate_cash_no(r.id) || CASE WHEN p_ok THEN ' approved: give the goods' ELSE ' NOT approved: do not give the goods' END,
    r.buyer_name || ' · ₹' || to_char(r.amount, 'FM99,99,99,990') || ' · by ' || coalesce(r.dec_name,'') || coalesce('. ' || v_note, ''),
    'GATE_CASH', r.id::text);
  RETURN public.lwb_gate_cash_json(r);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_cash_out(p_id bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_gate_cash_sales%ROWTYPE;
BEGIN
  IF NOT public.lwb_gate_can(auth.uid()) THEN RAISE EXCEPTION 'Only today''s gate duty holder (or Admin / Sales Head) can send it out.'; END IF;
  SELECT * INTO r FROM public.lwb_gate_cash_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cash sale not found.'; END IF;
  IF r.status = 'WAITING' THEN RAISE EXCEPTION 'Wait for the Sales Head approval before the goods go out.'; END IF;
  IF r.status <> 'APPROVED' THEN RAISE EXCEPTION 'This cash sale is %.', lower(r.status); END IF;
  UPDATE public.lwb_gate_cash_sales SET status = 'OUT', out_at = now(), out_by = auth.uid(), out_name = public.lwb_gate_name(auth.uid())
  WHERE id = p_id RETURNING * INTO r;
  RETURN public.lwb_gate_cash_json(r);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_cash_cancel(p_id bigint, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_gate_cash_sales%ROWTYPE; v_note text := nullif(btrim(coalesce(p_note,'')),'');
BEGIN
  SELECT * INTO r FROM public.lwb_gate_cash_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cash sale not found.'; END IF;
  IF NOT (r.by_user = auth.uid() OR coalesce(public.lwb_gate_role(auth.uid()),'') IN ('admin','manager')) THEN
    RAISE EXCEPTION 'Only the person who wrote it, the Sales Head or Admin can cancel it.';
  END IF;
  IF r.status NOT IN ('WAITING','APPROVED') THEN RAISE EXCEPTION 'This cash sale is already %.', lower(r.status); END IF;
  IF v_note IS NULL OR length(v_note) > 300 THEN RAISE EXCEPTION 'Write why it is cancelled.'; END IF;
  UPDATE public.lwb_gate_cash_sales SET status = 'CANCELLED', dec_by = auth.uid(), dec_name = public.lwb_gate_name(auth.uid()), dec_at = now(), dec_note = v_note
  WHERE id = p_id RETURNING * INTO r;
  RETURN public.lwb_gate_cash_json(r);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_cash_get(p_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_gate_cash_sales%ROWTYPE;
BEGIN
  IF NOT public.lwb_gate_can(auth.uid()) THEN RAISE EXCEPTION 'Not allowed.'; END IF;
  SELECT * INTO r FROM public.lwb_gate_cash_sales WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cash sale not found.'; END IF;
  RETURN public.lwb_gate_cash_json(r);
END;
$fn$;

-- PO Entry: the CASH SALE PO made from a gate cash sale
CREATE OR REPLACE FUNCTION public.lwb_gate_cash_po(p_id bigint, p_order uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_gate_cash_sales%ROWTYPE; v_no text; v_party text;
BEGIN
  IF coalesce(public.lwb_gate_role(auth.uid()),'') NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Only the Sales Head or Admin makes the PO.'; END IF;
  SELECT order_no, customer_name INTO v_no, v_party FROM public.orders WHERE id = p_order;
  IF NOT FOUND THEN RAISE EXCEPTION 'PO not found.'; END IF;
  IF NOT public.lwb_is_cash_sale_party(v_party) THEN RAISE EXCEPTION 'This PO is not a Cash Sale.'; END IF;
  SELECT * INTO r FROM public.lwb_gate_cash_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cash sale not found.'; END IF;
  IF r.status NOT IN ('APPROVED','OUT') THEN RAISE EXCEPTION 'Approve the cash sale first.'; END IF;
  IF r.order_id IS NOT NULL AND r.order_id <> p_order THEN RAISE EXCEPTION 'PO % is already made for it.', r.order_no; END IF;
  UPDATE public.lwb_gate_cash_sales SET order_id = p_order, order_no = v_no WHERE id = p_id RETURNING * INTO r;
  RETURN public.lwb_gate_cash_json(r);
END;
$fn$;

-- ---------- 2. guests / visitors ----------
-- p = {kind, name, mobile, company, meet_user, meet_name, purpose, vehicle_no, persons, note}
CREATE OR REPLACE FUNCTION public.lwb_gate_visit_in(p jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_kind text := upper(coalesce(nullif(btrim(p->>'kind'),''),'GUEST'));
  v_name text := upper(regexp_replace(btrim(coalesce(p->>'name','')), '\s+', ' ', 'g'));
  v_mob text := public.lwb_gate_mobile(p->>'mobile');
  v_meet uuid; v_meet_name text; v_pers int; v_id bigint; v_co text; v_pur text;
BEGIN
  IF NOT public.lwb_gate_can(auth.uid()) THEN RAISE EXCEPTION 'Only today''s gate duty holder (or Admin / Sales Head) can write a guest entry.'; END IF;
  IF v_kind NOT IN ('GUEST','COMPANY','SERVICE','INTERVIEW','DELIVERY','OTHER') THEN RAISE EXCEPTION 'Pick who came.'; END IF;
  IF length(v_name) < 2 OR length(v_name) > 80 THEN RAISE EXCEPTION 'Enter the visitor name.'; END IF;
  IF v_mob IS NOT NULL AND v_mob !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Mobile must be a 10-digit number.'; END IF;
  IF coalesce(nullif(p->>'persons',''),'1') !~ '^\d{1,2}$' THEN RAISE EXCEPTION 'Persons must be a number.'; END IF;
  v_pers := greatest(1, coalesce(nullif(p->>'persons',''),'1')::int);
  IF v_pers > 50 THEN RAISE EXCEPTION 'Persons must be 50 or less.'; END IF;
  v_co := nullif(upper(btrim(coalesce(p->>'company',''))),'');
  v_pur := nullif(btrim(coalesce(p->>'purpose','')),'');
  IF length(coalesce(v_co,'')) > 80 OR length(coalesce(v_pur,'')) > 120 OR length(coalesce(p->>'note','')) > 300 THEN RAISE EXCEPTION 'Text is too long.'; END IF;
  v_meet := nullif(p->>'meet_user','')::uuid;
  IF v_meet IS NOT NULL THEN
    SELECT public.lwb_gate_name(v_meet) INTO v_meet_name;
    IF NOT EXISTS (SELECT 1 FROM public.user_profiles u WHERE u.id = v_meet AND u.active) THEN RAISE EXCEPTION 'Pick an active staff member.'; END IF;
  ELSE
    v_meet_name := nullif(upper(btrim(coalesce(p->>'meet_name',''))),'');
  END IF;
  IF v_meet_name IS NULL THEN RAISE EXCEPTION 'Whom does the visitor meet?'; END IF;

  INSERT INTO public.lwb_gate_visitors(day, kind, name, mobile, company, meet_user, meet_name, purpose, vehicle_no, persons, note, in_by, in_name)
  VALUES (public.lwb_gate_today(), v_kind, v_name, v_mob, v_co, v_meet, left(v_meet_name,80), v_pur,
          nullif(upper(regexp_replace(coalesce(p->>'vehicle_no',''),'[^A-Za-z0-9]','','g')),''), v_pers,
          nullif(btrim(coalesce(p->>'note','')),''), auth.uid(), public.lwb_gate_name(auth.uid()))
  RETURNING id INTO v_id;
  IF v_meet IS NOT NULL THEN
    PERFORM public.lwb_gate_bell(ARRAY[v_meet], 'GATE_GUEST', 'Visitor at the gate for you: ' || v_name,
      concat_ws(' · ', v_co, v_pur, CASE WHEN v_pers > 1 THEN v_pers || ' persons' END, v_mob) || '. Entry by ' || public.lwb_gate_name(auth.uid()) || '.',
      'GATE_GUEST', v_id::text);
  END IF;
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_visit_out(p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_gate_can(auth.uid()) THEN RAISE EXCEPTION 'Only today''s gate duty holder (or Admin / Sales Head) can mark a visitor out.'; END IF;
  UPDATE public.lwb_gate_visitors SET out_at = now(), out_by = auth.uid(), out_name = public.lwb_gate_name(auth.uid())
  WHERE id = p_id AND out_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Visitor not found or already out.'; END IF;
END;
$fn$;

-- ---------- board ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_extra(p_days integer DEFAULT 7)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_gate_role(auth.uid());
  v_day date := public.lwb_gate_today();
  v_from date := public.lwb_gate_today() - greatest(0, least(coalesce(p_days,7), 60));
BEGIN
  IF coalesce(v_role,'') NOT IN ('admin','manager','warehouse') THEN RAISE EXCEPTION 'Not allowed.'; END IF;
  RETURN jsonb_build_object(
    'day', v_day, 'from', v_from,
    'can_act', public.lwb_gate_can(auth.uid()),
    'can_decide', v_role IN ('admin','manager'),
    'is_holder', public.lwb_gate_is_holder(auth.uid()),
    'me', auth.uid(),
    'cash', coalesce((SELECT jsonb_agg(public.lwb_gate_cash_json(c) ORDER BY (c.status IN ('WAITING','APPROVED')) DESC, c.at DESC)
              FROM public.lwb_gate_cash_sales c WHERE c.day >= v_from OR c.status IN ('WAITING','APPROVED')), '[]'::jsonb),
    'visitors', coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'day', v.day, 'kind', v.kind, 'name', v.name, 'mobile', v.mobile,
                 'company', v.company, 'meet', v.meet_name, 'purpose', v.purpose, 'vehicle_no', v.vehicle_no, 'persons', v.persons,
                 'note', v.note, 'in_at', v.in_at, 'in_by', v.in_name, 'out_at', v.out_at, 'out_by', v.out_name)
                 ORDER BY (v.out_at IS NULL) DESC, v.in_at DESC)
              FROM public.lwb_gate_visitors v WHERE v.day >= v_from OR v.out_at IS NULL), '[]'::jsonb),
    'staff', coalesce((SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(nullif(btrim(u.full_name),''),'User'), 'role', lower(btrim(u.role)))
                 ORDER BY u.full_name)
              FROM public.user_profiles u WHERE u.active = true AND lower(btrim(coalesce(u.role,''))) <> 'driver'), '[]'::jsonb));
END;
$fn$;

DO $do$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['lwb_gate_mobile(text)','lwb_gate_cash_no(bigint)','lwb_gate_cash_json(public.lwb_gate_cash_sales)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['lwb_gate_cash_add(jsonb)','lwb_gate_cash_decide(bigint, boolean, text)','lwb_gate_cash_out(bigint)',
    'lwb_gate_cash_cancel(bigint, text)','lwb_gate_cash_get(bigint)','lwb_gate_cash_po(bigint, uuid)',
    'lwb_gate_visit_in(jsonb)','lwb_gate_visit_out(bigint)','lwb_gate_extra(integer)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END;
$do$;

COMMIT;

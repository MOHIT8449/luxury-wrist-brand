-- LUXURY WRIST BRAND ERP — BANK PAYMENT ENTERED BY THE SALES HEAD, CHECKED BY ACCOUNTS / CASHIER (bank-payments.html)
--
-- Runs by itself when merged to main. Safe to run again. Nothing is dropped or deleted.
-- Needs lwb_brand_money_setup.sql (lwb_party_receive), lwb_acc_cashier_admin_safe_setup.sql (today's cashier),
-- lwb_bank_statement_setup.sql and lwb_task_auto_links_setup.sql (lwb_task_auto_put).
--
-- Mohit (22 Dec 2026, voice): a party pays by bank and sends the Sales Head a screenshot. He may enter that payment
-- (UPI / NEFT / RTGS only, never cash), but Accounts or the cashier checks it: it goes to their Tasks as pending,
-- "payment received, please check and confirm".
--
--   lwb_payment_claims            one row per payment told by a Sales Head: PENDING -> CONFIRMED / REJECTED (/ CANCELLED by him).
--   While PENDING nothing else in the ERP knows it: party ledger, outstanding, day book and bank match do not change.
--   Confirm = lwb_party_receive (the normal Party payment, oldest bill first), so the ledger, day book and the
--   daily bank statement match work exactly as for a payment Accounts typed.
--   Who enters: Sales Head, Admin. Who checks: Admin, Accounts, Cashier, today's cashier (Sales Head with the cash box).
--   Nobody checks his own entry. The screenshot is required. No UTR is asked (Mohit, 22 Dec 2026: often not on the
--   screenshot, and typed wrongly); if one is sent it can be used only once. Without it, the same party + amount within
--   a day is asked again before it is saved, and again before it is confirmed.
--   Task PAY_CLAIM for everybody who may check (Admin only when there is nobody else), closed by itself.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_payment_claims (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party       text NOT NULL CHECK (length(party) BETWEEN 1 AND 200),
  company_id  uuid,
  mode        text NOT NULL CHECK (mode IN ('UPI','BANK')),
  amount      numeric(14,2) NOT NULL CHECK (amount > 0 AND amount <= 100000000),
  pay_date    date NOT NULL,
  utr         text NOT NULL CHECK (utr ~ '^[A-Z0-9]{10,22}$'),
  shot_path   text NOT NULL,
  note        text CHECK (note IS NULL OR length(note) <= 200),
  status      text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CONFIRMED','REJECTED','CANCELLED')),
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  decided_by  uuid,
  decided_at  timestamptz,
  decide_note text CHECK (decide_note IS NULL OR length(decide_note) <= 200),
  bank_id     bigint,
  receipt_id  uuid
);
ALTER TABLE public.lwb_payment_claims ALTER COLUMN utr DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS lwb_payment_claims_utr_uidx ON public.lwb_payment_claims(utr) WHERE status IN ('PENDING','CONFIRMED');
CREATE INDEX IF NOT EXISTS lwb_payment_claims_status_idx ON public.lwb_payment_claims(status, created_at);
ALTER TABLE public.lwb_payment_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_payment_claims FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Who
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_can(p_what text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE p_what
    WHEN 'enter' THEN EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
                              AND lower(btrim(p.role)) IN ('manager','admin'))
    WHEN 'check' THEN coalesce(public.lwb_tally_staff() OR public.lwb_acc_cashier(), false)
    ELSE false END;
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Screenshots: private bucket, own folder; read by the one who sent it and those who check
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('lwb-pay-shots', 'lwb-pay-shots', false, 5242880, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
DROP POLICY IF EXISTS lwb_pay_shots_upload ON storage.objects;
CREATE POLICY lwb_pay_shots_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'lwb-pay-shots' AND (storage.foldername(name))[1] = auth.uid()::text AND public.lwb_payment_claim_can('enter'));
DROP POLICY IF EXISTS lwb_pay_shots_read ON storage.objects;
CREATE POLICY lwb_pay_shots_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'lwb-pay-shots' AND (public.lwb_payment_claim_can('check')
         OR ((storage.foldername(name))[1] = auth.uid()::text AND public.lwb_payment_claim_can('enter'))));

-- ---------------------------------------------------------------------------
-- 3. Task PAY_CLAIM (internal)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_task_sync()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_who uuid[]; v_adm uuid; u uuid; v_n int; v_amt numeric; v_steps jsonb; v_seen uuid[] := '{}'; v_open int := 0; v_left boolean;
BEGIN
  SELECT coalesce(array_agg(p.id), '{}') INTO v_who FROM public.user_profiles p
  WHERE p.active = true AND (lower(btrim(p.role)) IN ('accounts','cashier') OR public.lwb_acc_duty_cashier(p.id));
  -- an entry none of them may check (only its own maker is left) goes to Admin
  SELECT EXISTS (SELECT 1 FROM public.lwb_payment_claims c WHERE c.status = 'PENDING'
                 AND NOT EXISTS (SELECT 1 FROM unnest(v_who) w(id) WHERE w.id <> c.created_by)) INTO v_left;
  IF v_left THEN
    SELECT p.id INTO v_adm FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'admin'
    ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
    IF v_adm IS NOT NULL THEN v_who := v_who || v_adm; END IF;
  END IF;
  FOREACH u IN ARRAY v_who LOOP
    SELECT count(*), coalesce(sum(c.amount), 0),
           coalesce((SELECT jsonb_agg(jsonb_build_object('t', z.t, 'd', false) ORDER BY z.at) FROM (
             SELECT left(x.party || ' · ₹' || to_char(x.amount, 'FM99,99,99,990') || ' · ' || CASE x.mode WHEN 'UPI' THEN 'UPI' ELSE 'NEFT / RTGS' END
                    || ' · paid ' || to_char(x.pay_date, 'DD/MM') || coalesce(' · UTR ' || x.utr, ''), 150) AS t, x.created_at AS at
             FROM public.lwb_payment_claims x WHERE x.status = 'PENDING' AND x.created_by <> u ORDER BY x.created_at LIMIT 25) z), '[]'::jsonb)
      INTO v_n, v_amt, v_steps
    FROM public.lwb_payment_claims c WHERE c.status = 'PENDING' AND c.created_by <> u;
    IF v_n > 0 THEN
      v_seen := v_seen || u; v_open := v_open + 1;
      PERFORM public.lwb_task_auto_put('PAY_CLAIM', u,
        CASE WHEN v_n = 1 THEN '🏦 Bank payment to confirm: ' || (SELECT left(x.party, 80) FROM public.lwb_payment_claims x WHERE x.status = 'PENDING' AND x.created_by <> u LIMIT 1)
             ELSE '🏦 Bank payments to confirm: ' || v_n END || ' · ₹' || to_char(v_amt, 'FM99,99,99,990'),
        'Payment received, entered by a Sales Head. Please check the bank and confirm it, or reject it with the reason. It goes in the party ledger only after Confirm. The task closes by itself.',
        (SELECT min((x.created_at AT TIME ZONE 'Asia/Kolkata')::date) FROM public.lwb_payment_claims x WHERE x.status = 'PENDING' AND x.created_by <> u),
        'bank-payments.html', jsonb_build_object('n', v_n), v_steps, true);
    END IF;
  END LOOP;
  -- nothing left for this person, or no longer the cashier
  FOR u IN SELECT DISTINCT t.assigned_to FROM public.lwb_tasks t WHERE t.auto_key = 'PAY_CLAIM' AND t.status IN ('OPEN','IN_PROGRESS')
           AND NOT (t.assigned_to = ANY (v_seen)) LOOP
    PERFORM public.lwb_task_auto_put('PAY_CLAIM', u, NULL, NULL, NULL, NULL, NULL, '[]'::jsonb, false);
  END LOOP;
  RETURN jsonb_build_object('people', v_open);
END;
$fn$;

-- Payments already in the ERP that look like this one: same party, same amount, not cash, paid within a day.
-- A payment made by confirming another entry is a different one only when both have a UTR.
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_same(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('date', p.pay_date, 'mode', p.mode, 'by', u.full_name, 'at', p.created_at) ORDER BY p.created_at), '[]'::jsonb)
  FROM public.lwb_payment_claims c
  JOIN public.lwb_tally_payments p ON p.cancelled_at IS NULL AND p.mode <> 'CASH' AND p.amount = c.amount
       AND p.pay_date BETWEEN c.pay_date - 1 AND c.pay_date + 1
  LEFT JOIN public.orders o ON o.id = p.order_id
  LEFT JOIN public.user_profiles u ON u.id = p.created_by
  WHERE c.id = p_id
    AND public.lwb_party_key(public.lwb_party_parent(coalesce(p.party, o.customer_name::text))) = public.lwb_party_key(public.lwb_party_parent(c.party))
    AND NOT EXISTS (SELECT 1 FROM public.lwb_payment_claims z WHERE z.receipt_id = p.receipt_id AND z.utr IS NOT NULL AND c.utr IS NOT NULL);
$fn$;

-- Where this UTR is already used; NULL = not entered before. The form asks while typing; save asks again.
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_utr(p_utr text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_utr text := public.lwb_bank_norm(p_utr); r record;
BEGIN
  IF NOT public.lwb_payment_claim_can('enter') THEN RAISE EXCEPTION 'Only a Sales Head or Admin can enter a bank payment here'; END IF;
  IF length(v_utr) < 10 THEN RETURN NULL; END IF;
  SELECT c.party, c.status, u.full_name INTO r FROM public.lwb_payment_claims c LEFT JOIN public.user_profiles u ON u.id = c.created_by
  WHERE c.utr = v_utr AND c.status IN ('PENDING','CONFIRMED') LIMIT 1;
  IF FOUND THEN
    RETURN 'UTR ' || v_utr || ' is already entered for ' || r.party || ' by ' || coalesce(r.full_name,'staff')
      || CASE r.status WHEN 'PENDING' THEN ' (waiting)' ELSE ' (confirmed)' END;
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_tally_payments x WHERE x.cancelled_at IS NULL AND x.mode <> 'CASH'
             AND public.lwb_bank_norm(x.ref_no) = v_utr) THEN
    RETURN 'UTR ' || v_utr || ' is already entered by Accounts';
  END IF;
  RETURN NULL;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 4. Enter / cancel (Sales Head)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_save(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_party text := public.lwb_party_parent(p->>'party');
  v_mode text := upper(btrim(coalesce(p->>'mode','')));
  v_utr text := nullif(upper(regexp_replace(coalesce(p->>'utr',''), '[^A-Za-z0-9]', '', 'g')), '');
  v_path text := coalesce(p->>'shot_path','');
  v_note text := nullif(btrim(coalesce(p->>'note','')),'');
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_amt numeric; v_date date; v_co uuid; v_mine uuid[]; v_id uuid; v_by text; v_used text; v_same text;
BEGIN
  IF NOT public.lwb_payment_claim_can('enter') THEN RAISE EXCEPTION 'Only a Sales Head or Admin can enter a bank payment here'; END IF;
  IF v_party = '' THEN RAISE EXCEPTION 'Choose the party'; END IF;
  IF length(v_party) > 200 OR NOT public.lwb_party_known(v_party) THEN RAISE EXCEPTION 'This party is not in the Party Master'; END IF;
  IF v_mode NOT IN ('UPI','BANK') THEN RAISE EXCEPTION 'Only UPI or NEFT / RTGS. Cash and cheque go to the cashier.'; END IF;
  BEGIN
    v_amt := round((p->>'amount')::numeric, 2); v_date := (p->>'pay_date')::date; v_co := nullif(p->>'company_id','')::uuid;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Check the amount and the date';
  END;
  IF v_amt IS NULL OR v_amt <= 0 OR v_amt > 100000000 THEN RAISE EXCEPTION 'Enter the amount'; END IF;
  IF v_date IS NULL OR v_date > v_today THEN RAISE EXCEPTION 'The payment date cannot be after today'; END IF;
  IF v_date < v_today - 60 THEN RAISE EXCEPTION 'The payment date is more than 60 days old. Ask Accounts to enter it.'; END IF;
  IF v_mode = 'UPI' AND v_utr !~ '^[0-9]{12}$' THEN RAISE EXCEPTION 'The UPI UTR / reference number has 12 digits'; END IF;
  IF v_mode = 'BANK' AND v_utr !~ '^[A-Z0-9]{10,22}$' THEN RAISE EXCEPTION 'The bank UTR has 10 to 22 letters and digits'; END IF;
  IF length(coalesce(v_note,'')) > 200 THEN RAISE EXCEPTION 'The note is too long'; END IF;
  IF v_path !~ ('^' || auth.uid()::text || '/[a-z0-9-]{8,60}\.jpg$')
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'lwb-pay-shots' AND o.name = v_path) THEN
    RAISE EXCEPTION 'Add the payment screenshot';
  END IF;
  v_co := public.lwb_party_brand_check(v_party, v_co);
  IF v_co IS NULL THEN RAISE EXCEPTION 'Choose the brand of this payment'; END IF;
  v_mine := public.lwb_my_companies();
  IF v_mine IS NOT NULL AND NOT (v_co = ANY (v_mine)) THEN RAISE EXCEPTION 'This brand is not in your login'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('lwb_payment_claim|' || coalesce(v_utr, public.lwb_party_key(v_party))));
  v_used := public.lwb_payment_claim_utr(v_utr);
  IF v_used IS NOT NULL THEN RAISE EXCEPTION '%', v_used; END IF;
  -- no UTR to tell two payments apart: the same party + amount within a day is asked once
  IF v_utr IS NULL AND lower(coalesce(p->>'force','')) <> 'true' THEN
    SELECT coalesce(u.full_name,'staff') || ' on ' || to_char(c.created_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY') INTO v_same
    FROM public.lwb_payment_claims c LEFT JOIN public.user_profiles u ON u.id = c.created_by
    WHERE c.status IN ('PENDING','CONFIRMED') AND c.amount = v_amt AND c.pay_date BETWEEN v_date - 1 AND v_date + 1
      AND public.lwb_party_key(c.party) = public.lwb_party_key(v_party) ORDER BY c.created_at DESC LIMIT 1;
    IF v_same IS NOT NULL THEN
      RAISE EXCEPTION 'SAME_ENTRY: % of ₹% is already entered by %', v_party, to_char(v_amt, 'FM99,99,99,990'), v_same;
    END IF;
  END IF;

  INSERT INTO public.lwb_payment_claims(party, company_id, mode, amount, pay_date, utr, shot_path, note, created_by)
  VALUES (v_party, v_co, v_mode, v_amt, v_date, v_utr, v_path, v_note, auth.uid()) RETURNING id INTO v_id;
  PERFORM public.lwb_payment_claim_task_sync();

  SELECT coalesce(nullif(btrim(x.full_name),''),'Sales Head') INTO v_by FROM public.user_profiles x WHERE x.id = auth.uid();
  PERFORM public.lwb_task_notify(t.assigned_to, 'Payment received: check and confirm',
    v_party || ' · ₹' || to_char(v_amt, 'FM99,99,99,990') || ' · ' || CASE v_mode WHEN 'UPI' THEN 'UPI' ELSE 'NEFT / RTGS' END || coalesce(' · UTR ' || v_utr, '')
      || '. Entered by ' || v_by || '. Please check the bank and confirm.', 'PAYMENT_CLAIM_NEW')
  FROM public.lwb_tasks t WHERE t.auto_key = 'PAY_CLAIM' AND t.status IN ('OPEN','IN_PROGRESS') AND t.assigned_to <> auth.uid()
    AND t.created_at < now();   -- a task made just now has already rung the bell
  RETURN jsonb_build_object('id', v_id, 'party', v_party, 'amount', v_amt);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_payment_claim_cancel(p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  UPDATE public.lwb_payment_claims SET status = 'CANCELLED', decided_by = auth.uid(), decided_at = now()
  WHERE id = p_id AND status = 'PENDING' AND created_by = auth.uid() AND public.lwb_payment_claim_can('enter');
  IF NOT FOUND THEN RAISE EXCEPTION 'Only your own waiting entry can be cancelled'; END IF;
  PERFORM public.lwb_payment_claim_task_sync();
  RETURN 'CANCELLED';
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 5. Confirm / reject (Accounts, Cashier, today's cashier, Admin; never the one who entered it)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_decide(p_id uuid, p_ok boolean, p_bank_id bigint DEFAULT NULL,
                                                           p_note text DEFAULT NULL, p_force boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE c public.lwb_payment_claims%ROWTYPE; v_note text := nullif(btrim(coalesce(p_note,'')),''); v_bank text; v_by text; r jsonb;
BEGIN
  IF NOT public.lwb_payment_claim_can('check') THEN RAISE EXCEPTION 'Only Accounts or the cashier can check this payment'; END IF;
  SELECT * INTO c FROM public.lwb_payment_claims WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found'; END IF;
  IF c.status <> 'PENDING' THEN RAISE EXCEPTION 'Already checked: this entry is not waiting any more'; END IF;
  IF c.created_by = auth.uid() THEN RAISE EXCEPTION 'You entered this payment, so another person must check it'; END IF;
  IF length(coalesce(v_note,'')) > 200 THEN RAISE EXCEPTION 'The reason is too long'; END IF;

  IF coalesce(p_ok, false) THEN
    SELECT b.name INTO v_bank FROM public.lwb_acc_banks b WHERE b.id = p_bank_id AND b.active;
    IF v_bank IS NULL THEN RAISE EXCEPTION 'Choose the bank where this money came'; END IF;
    IF NOT coalesce(p_force, false) AND public.lwb_payment_claim_same(p_id) <> '[]'::jsonb THEN
      RAISE EXCEPTION 'SAME_PAYMENT: this party already has a bank payment of the same amount on this day';
    END IF;
    IF EXISTS (SELECT 1 FROM public.lwb_tally_payments x WHERE x.cancelled_at IS NULL AND x.mode <> 'CASH' AND public.lwb_bank_norm(x.ref_no) = c.utr) THEN   -- never true without a UTR
      RAISE EXCEPTION 'UTR % is already entered by Accounts. Reject this entry as a duplicate.', c.utr;
    END IF;
    SELECT coalesce(nullif(btrim(u.full_name),''),'Sales Head') INTO v_by FROM public.user_profiles u WHERE u.id = c.created_by;
    r := public.lwb_party_receive(c.party, c.pay_date,
           jsonb_build_array(jsonb_build_object('mode', c.mode, 'amount', c.amount, 'ref', c.utr)), NULL,
           left(concat_ws(' · ', 'Entered by ' || coalesce(v_by,'Sales Head'), v_bank, c.note), 300), c.company_id);
    UPDATE public.lwb_payment_claims SET status = 'CONFIRMED', decided_by = auth.uid(), decided_at = now(), decide_note = v_note,
           bank_id = p_bank_id, receipt_id = (r->>'receipt_id')::uuid WHERE id = p_id;
    PERFORM public.lwb_task_notify(c.created_by, 'Payment confirmed: ' || c.party,
      '₹' || to_char(c.amount, 'FM99,99,99,990') || coalesce(' · UTR ' || c.utr, '') || ' is in the bank and in the party ledger.', 'PAYMENT_CLAIM_OK');
  ELSE
    IF length(coalesce(v_note,'')) < 3 THEN RAISE EXCEPTION 'Write the reason'; END IF;
    UPDATE public.lwb_payment_claims SET status = 'REJECTED', decided_by = auth.uid(), decided_at = now(), decide_note = v_note WHERE id = p_id;
    PERFORM public.lwb_task_notify(c.created_by, 'Payment rejected: ' || c.party,
      '₹' || to_char(c.amount, 'FM99,99,99,990') || coalesce(' · UTR ' || c.utr, '') || '. Reason: ' || v_note, 'PAYMENT_CLAIM_NO');
  END IF;
  PERFORM public.lwb_payment_claim_task_sync();
  RETURN jsonb_build_object('status', CASE WHEN p_ok THEN 'CONFIRMED' ELSE 'REJECTED' END, 'party', c.party, 'amount', c.amount, 'receipt', r);
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 6. List: waiting ones + last 60 days. Sales Head sees his own; those who check see all.
--    'stmt' = uploaded bank statement line with this UTR; without a UTR an unmatched line of the same amount near the date
--    ('by' = AMOUNT, 'n' = how many such lines: a hint only); 'same' = possible double entry (only for those who check).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_payment_claim_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_check boolean := public.lwb_payment_claim_can('check'); v_enter boolean := public.lwb_payment_claim_can('enter');
BEGIN
  IF NOT v_check AND NOT v_enter THEN RAISE EXCEPTION 'Sales Head, Accounts, Cashier or Admin only'; END IF;
  RETURN jsonb_build_object('me', auth.uid(), 'can_check', v_check, 'can_enter', v_enter,
    'today', (now() AT TIME ZONE 'Asia/Kolkata')::date,
    'my_companies', to_jsonb(public.lwb_my_companies()),
    'companies', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) ORDER BY k.name), '[]'::jsonb) FROM public.lwb_companies k WHERE k.active),
    'banks', CASE WHEN v_check THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) ORDER BY b.id), '[]'::jsonb)
                                     FROM public.lwb_acc_banks b WHERE b.active) ELSE '[]'::jsonb END,
    'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'party', c.party, 'company_id', c.company_id, 'mode', c.mode, 'amount', c.amount,
        'pay_date', c.pay_date, 'utr', c.utr, 'shot', c.shot_path, 'note', c.note, 'status', c.status, 'at', c.created_at,
        'by', m.full_name, 'mine', c.created_by = auth.uid(), 'done_by', d.full_name, 'done_at', c.decided_at, 'reason', c.decide_note,
        'bank', (SELECT b.name FROM public.lwb_acc_banks b WHERE b.id = c.bank_id),
        'same', CASE WHEN v_check AND c.status = 'PENDING' THEN public.lwb_payment_claim_same(c.id) ELSE '[]'::jsonb END,
        'stmt', CASE WHEN v_check AND c.status = 'PENDING' THEN (
           SELECT jsonb_build_object('bank_id', s.bank_id, 'bank', b.name, 'date', s.txn_date, 'amount', s.credit,
                    'by', CASE WHEN c.utr IS NULL THEN 'AMOUNT' ELSE 'UTR' END, 'n', count(*) OVER (), 'text', left(s.narration, 90))
           FROM public.lwb_bank_stmt_lines s JOIN public.lwb_acc_banks b ON b.id = s.bank_id
           WHERE s.credit > 0 AND CASE WHEN c.utr IS NULL
             THEN s.status = 'OPEN' AND s.credit = c.amount AND s.txn_date BETWEEN c.pay_date - 1 AND c.pay_date + 3
             ELSE s.txn_date BETWEEN c.pay_date - 3 AND c.pay_date + 10
              AND position(c.utr IN public.lwb_bank_norm(coalesce(s.narration,'') || ' ' || coalesce(s.ref_no,''))) > 0 END
           ORDER BY (s.credit = c.amount) DESC, s.txn_date LIMIT 1) END)
        ORDER BY (c.status = 'PENDING') DESC, CASE WHEN c.status = 'PENDING' THEN c.created_at END, c.created_at DESC), '[]'::jsonb)
      FROM public.lwb_payment_claims c
      LEFT JOIN public.user_profiles m ON m.id = c.created_by LEFT JOIN public.user_profiles d ON d.id = c.decided_by
      WHERE (v_check OR c.created_by = auth.uid()) AND (c.status = 'PENDING' OR c.created_at > now() - interval '60 days')));
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_payment_claim_can(text), public.lwb_payment_claim_task_sync(), public.lwb_payment_claim_same(uuid),
  public.lwb_payment_claim_utr(text),
  public.lwb_payment_claim_save(jsonb), public.lwb_payment_claim_cancel(uuid),
  public.lwb_payment_claim_decide(uuid,boolean,bigint,text,boolean), public.lwb_payment_claim_list() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_payment_claim_can(text), public.lwb_payment_claim_utr(text),
  public.lwb_payment_claim_save(jsonb), public.lwb_payment_claim_cancel(uuid),
  public.lwb_payment_claim_decide(uuid,boolean,bigint,text,boolean), public.lwb_payment_claim_list() TO authenticated;

-- Every 10 minutes: the task follows the cash box when it moves to another Sales Head.
DO $$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'lwb_payment_claim_tasks';
    PERFORM cron.schedule('lwb_payment_claim_tasks', '4-59/10 * * * *', 'SELECT public.lwb_payment_claim_task_sync()');
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

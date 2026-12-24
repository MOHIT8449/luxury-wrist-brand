-- LUXURY WRIST BRAND ERP — AKHAND ANAND BANK RTGS / NEFT FORM (rtgs-form.html)
--
-- Runs by itself when merged to main. Safe to run again. Nothing is dropped or deleted.
--
-- Mohit asked (21 Dec 2026): the bank's RTGS form as a page; the fixed details are typed once,
-- then only the amount and cheque number each time, and Print gives the filled bank form.
--
--   lwb_rtgs_account   one row: our account (branch, account name, account no., phone)
--   lwb_rtgs_party     saved beneficiaries (name, account no., IFSC, bank, branch, address)
--   lwb_rtgs_print     one row per printed form (party, RTGS / NEFT, amount, charges, cheque, date,
--                      a copy of every printed detail so "print again" gives the same form)
--
-- Who: Admin, Accounts and, since 24 Dec 2026, Sales Head (+ logins Admin gave rtgs-form.html). Nothing here moves money or
-- changes ledgers, Tally, stock or orders: it only keeps what is printed on the paper form.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_rtgs_account (
  id          smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  data        jsonb NOT NULL DEFAULT '{}',
  updated_by  uuid DEFAULT auth.uid(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_rtgs_account ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_rtgs_account FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_rtgs_party (
  id          bigserial PRIMARY KEY,
  data        jsonb NOT NULL,
  created_by  uuid DEFAULT auth.uid(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  removed_at  timestamptz,
  removed_by  uuid
);
ALTER TABLE public.lwb_rtgs_party ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_rtgs_party FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_rtgs_party_id_seq FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lwb_rtgs_print (
  id          bigserial PRIMARY KEY,
  party_id    bigint REFERENCES public.lwb_rtgs_party(id),
  snap        jsonb NOT NULL,
  mode        text NOT NULL CHECK (mode IN ('RTGS','NEFT')),
  amount      numeric(14,2) NOT NULL CHECK (amount > 0),
  charges     numeric(12,2) CHECK (charges IS NULL OR charges >= 0),
  cheque      text NOT NULL CHECK (cheque ~ '^[0-9]{6}$'),
  pay_date    date NOT NULL,
  printed_by  uuid DEFAULT auth.uid(),
  printed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_rtgs_print_at_idx ON public.lwb_rtgs_print (printed_at DESC);
-- Mohit, 24 Dec 2026: amount, day of the date and last 2 cheque digits may be left blank (written by hand on the
-- paper). no_day = the day was blank; pay_date then holds the 1st of that month. Only changed when still needed.
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lwb_rtgs_print' AND column_name = 'no_day') THEN
    ALTER TABLE public.lwb_rtgs_print
      ADD COLUMN no_day boolean NOT NULL DEFAULT false,
      ALTER COLUMN amount DROP NOT NULL,
      DROP CONSTRAINT IF EXISTS lwb_rtgs_print_cheque_check,
      ADD CONSTRAINT lwb_rtgs_print_cheque_check CHECK (cheque ~ '^[0-9]{4}([0-9]{2})?$');
  END IF;
END $do$;
ALTER TABLE public.lwb_rtgs_print ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_rtgs_print FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_rtgs_print_id_seq FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_rtgs_can()
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role IS NULL OR v_role = 'driver' THEN RETURN false; END IF;
  RETURN v_role IN ('admin','accounts','manager') OR public.lwb_has_page('rtgs-form.html');
END;
$fn$;

-- Keep only the known text fields, trimmed and capped.
CREATE OR REPLACE FUNCTION public.lwb_rtgs_clean(p jsonb, p_keys text[])
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT coalesce(jsonb_object_agg(k, left(regexp_replace(btrim(coalesce(p->>k, '')), '\s+', ' ', 'g'), 160)), '{}')
  FROM unnest(p_keys) k;
$fn$;

-- ---------------------------------------------------------------------------
-- List: our account, saved parties, forms printed in the last 60 days.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_rtgs_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_from jsonb; v_to jsonb; v_log jsonb;
BEGIN
  IF NOT public.lwb_rtgs_can() THEN RAISE EXCEPTION 'The RTGS form is for Admin, Accounts and Sales Head only'; END IF;
  SELECT a.data INTO v_from FROM public.lwb_rtgs_account a WHERE a.id = 1;
  SELECT coalesce(jsonb_agg(p.data || jsonb_build_object('id', p.id, 'name', p.data->>'ben_name') ORDER BY p.data->>'ben_name'), '[]')
    INTO v_to FROM public.lwb_rtgs_party p WHERE p.removed_at IS NULL;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.printed_at DESC), '[]') INTO v_log FROM (
    SELECT r.id, r.party_id, r.mode, r.amount, r.charges, r.amount + coalesce(r.charges, 0) AS total, r.cheque,
           to_char(r.pay_date, CASE WHEN r.no_day THEN 'YYYY-MM' ELSE 'YYYY-MM-DD' END) AS pay_date,
           r.printed_at, r.snap, coalesce(r.snap->>'ben_name', '') AS party, coalesce(u.full_name, '') AS by_name
    FROM public.lwb_rtgs_print r LEFT JOIN public.user_profiles u ON u.id = r.printed_by
    WHERE r.printed_at > now() - interval '60 days'
    ORDER BY r.printed_at DESC LIMIT 200) x;
  RETURN jsonb_build_object('from', coalesce(v_from, '{}'), 'to', v_to, 'log', v_log);
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Save. p = {kind:'FROM', data:{branch, acc_name, acc_no, phone}}
--        or {kind:'TO', id?, data:{ben_name, ben_acc, ben_ifsc, ben_bank, ben_branch, ben_addr}}
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_rtgs_save(p jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v jsonb; v_id bigint;
BEGIN
  IF NOT public.lwb_rtgs_can() THEN RAISE EXCEPTION 'The RTGS form is for Admin, Accounts and Sales Head only'; END IF;
  IF p->>'kind' = 'FROM' THEN
    v := public.lwb_rtgs_clean(p->'data', ARRAY['branch','acc_name','acc_no','phone']);
    v := v || jsonb_build_object('acc_no', regexp_replace(v->>'acc_no', '\D', '', 'g'),
                                 'phone', right(regexp_replace(v->>'phone', '\D', '', 'g'), 10));
    IF length(v->>'acc_name') < 2 THEN RAISE EXCEPTION 'Enter our account name.'; END IF;
    IF (v->>'acc_no') !~ '^[0-9]{6,14}$' THEN RAISE EXCEPTION 'Our account number: 6 to 14 digits.'; END IF;
    IF (v->>'phone') !~ '^[0-9]{10}$' THEN RAISE EXCEPTION 'Phone number: 10 digits.'; END IF;
    IF (v->>'branch') = '' THEN RAISE EXCEPTION 'Branch is required.'; END IF;
    INSERT INTO public.lwb_rtgs_account(id, data, updated_by, updated_at) VALUES (1, v, auth.uid(), now())
    ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_by = auth.uid(), updated_at = now();
    RETURN 1;
  ELSIF p->>'kind' = 'TO' THEN
    v := public.lwb_rtgs_clean(p->'data', ARRAY['ben_name','ben_acc','ben_ifsc','ben_bank','ben_branch','ben_addr']);
    v := v || jsonb_build_object('ben_acc', upper(replace(v->>'ben_acc', ' ', '')), 'ben_ifsc', upper(replace(v->>'ben_ifsc', ' ', '')));
    IF length(v->>'ben_name') < 2 THEN RAISE EXCEPTION 'Enter the beneficiary account name.'; END IF;
    IF (v->>'ben_acc') !~ '^[A-Z0-9]{6,17}$' THEN RAISE EXCEPTION 'Beneficiary account number: 6 to 17 letters / digits.'; END IF;
    IF (v->>'ben_ifsc') !~ '^[A-Z]{4}0[A-Z0-9]{6}$' THEN RAISE EXCEPTION 'IFSC: 11 characters, e.g. HDFC0000123.'; END IF;
    IF length(v->>'ben_bank') < 2 THEN RAISE EXCEPTION 'Enter the beneficiary bank.'; END IF;
    IF (v->>'ben_branch') = '' THEN RAISE EXCEPTION 'Beneficiary branch is required.'; END IF;
    IF (v->>'ben_addr') = '' THEN RAISE EXCEPTION 'Beneficiary address is required.'; END IF;
    v_id := nullif(p->>'id', '')::bigint;
    IF v_id IS NULL THEN
      INSERT INTO public.lwb_rtgs_party(data) VALUES (v) RETURNING id INTO v_id;
    ELSE
      UPDATE public.lwb_rtgs_party SET data = v, updated_by = auth.uid(), updated_at = now()
      WHERE id = v_id AND removed_at IS NULL;
      IF NOT FOUND THEN RAISE EXCEPTION 'This party is not in the list any more.'; END IF;
    END IF;
    RETURN v_id;
  END IF;
  RAISE EXCEPTION 'Unknown kind';
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_rtgs_remove(p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rtgs_can() THEN RAISE EXCEPTION 'The RTGS form is for Admin, Accounts and Sales Head only'; END IF;
  UPDATE public.lwb_rtgs_party SET removed_at = now(), removed_by = auth.uid() WHERE id = p_id AND removed_at IS NULL;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Print: keeps one row with a copy of every detail on the form.
-- p = {to_id, mode, amount?, charges?, cheque (4 or 6 digits), pay_date (YYYY-MM-DD, or YYYY-MM = day blank)}
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_rtgs_print(p jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_from jsonb; v_to jsonb; v_id bigint; v_amt numeric; v_chg numeric; v_day text; v_no_day boolean;
BEGIN
  IF NOT public.lwb_rtgs_can() THEN RAISE EXCEPTION 'The RTGS form is for Admin, Accounts and Sales Head only'; END IF;
  SELECT a.data INTO v_from FROM public.lwb_rtgs_account a WHERE a.id = 1;
  IF coalesce(v_from->>'acc_no', '') = '' THEN RAISE EXCEPTION 'Fill our account first.'; END IF;
  SELECT r.data INTO v_to FROM public.lwb_rtgs_party r WHERE r.id = nullif(p->>'to_id', '')::bigint AND r.removed_at IS NULL;
  IF v_to IS NULL THEN RAISE EXCEPTION 'Choose the party to pay.'; END IF;
  v_amt := round(nullif(p->>'amount', '')::numeric, 2);
  v_chg := round(nullif(p->>'charges', '')::numeric, 2);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'The amount is not right. Correct it or leave it blank.'; END IF;
  IF coalesce(p->>'cheque', '') !~ '^[0-9]{4}([0-9]{2})?$' THEN RAISE EXCEPTION 'Cheque number: enter the first 4 digits, or all 6 digits.'; END IF;
  IF coalesce(p->>'mode', '') NOT IN ('RTGS','NEFT') THEN RAISE EXCEPTION 'Choose RTGS or NEFT.'; END IF;
  v_day := btrim(coalesce(p->>'pay_date', ''));
  IF v_day !~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$' THEN RAISE EXCEPTION 'Date: month and year are required.'; END IF;
  v_no_day := length(v_day) = 7;
  INSERT INTO public.lwb_rtgs_print(party_id, snap, mode, amount, charges, cheque, pay_date, no_day)
  VALUES (nullif(p->>'to_id', '')::bigint, v_from || v_to, p->>'mode', v_amt, v_chg, p->>'cheque',
          (CASE WHEN v_no_day THEN v_day || '-01' ELSE v_day END)::date, v_no_day)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_rtgs_can(), public.lwb_rtgs_clean(jsonb, text[]), public.lwb_rtgs_list(),
  public.lwb_rtgs_save(jsonb), public.lwb_rtgs_remove(bigint), public.lwb_rtgs_print(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rtgs_list(), public.lwb_rtgs_save(jsonb), public.lwb_rtgs_remove(bigint),
  public.lwb_rtgs_print(jsonb) TO authenticated;

COMMIT;

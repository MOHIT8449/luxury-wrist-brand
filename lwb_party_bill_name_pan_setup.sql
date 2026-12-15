-- LUXURY WRIST BRAND ERP — PAN OF EVERY OTHER BILL NAME OF A GROUP PARTY (15 Dec 2026, Mohit)
--
-- Mohit: "रोहित ट्रेडर्स, आरती ट्रेडर्स जो टेली के नाम हमने बनाते हैं ... कच्चे में माल ले उसका पान कार्ड तो हमको
--         मैंडेटरी चाहिए ... मेरे लिए लेजर में श्री जगदीश ट्रेडर्स ही होना चाहिए"
--   * A group party (lwb_party_group_billing_setup.sql) keeps ONE ledger on the main party (GST no. on the
--     main party, pakka bills). Its other bill names (lwb_tally_party_map: name -> main party) are used for
--     kachcha bills; each such name now keeps its own PAN (must).
--   * Only names that are not a Party Master party themselves count (a spelling link to another party
--     keeps that party's own PAN).
--   * lwb_party_bill_names(): names of the parties I can see (salesman: own main parties).
--   * lwb_party_bill_name_set(main id, name, pan): PAN must + format. A new name is linked under the main
--     party (Admin / Accounts only, same rule as Party Billing). The same PAN on another group is refused.
--
-- Only lwb_tally_party_map (new columns pan / pan_set_by / pan_set_at and new links) is written.
-- No order, stock, bill, ledger or Tally bill data. Runs by itself when merged to main. Safe to run again.

BEGIN;

ALTER TABLE public.lwb_tally_party_map
  ADD COLUMN IF NOT EXISTS pan text,
  ADD COLUMN IF NOT EXISTS pan_set_by uuid,
  ADD COLUMN IF NOT EXISTS pan_set_at timestamptz;

-- Other bill names under each main party (main = top of the group links, as the ledger uses it).
CREATE OR REPLACE FUNCTION public.lwb_party_bill_names_base()
RETURNS TABLE(customer_id uuid, tally_key text, bill_name text, pan text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT c.id, m.tally_key, m.tally_name, nullif(btrim(coalesce(m.pan,'')),'')
  FROM public.lwb_tally_party_map m
  JOIN public.lwb_customer_master c
    ON public.lwb_party_key(c.customer_name) = public.lwb_party_key(public.lwb_party_parent(m.customer_name))
   AND coalesce(c.is_active, true) AND (to_jsonb(c)->>'merged_into') IS NULL
  WHERE nullif(btrim(m.customer_name),'') IS NOT NULL
    AND m.tally_key <> public.lwb_party_key(c.customer_name)
    AND NOT EXISTS (SELECT 1 FROM public.lwb_customer_master o WHERE public.lwb_party_key(o.customer_name) = m.tally_key);
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_bill_names_base() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_bill_names()
RETURNS TABLE(customer_id uuid, tally_key text, bill_name text, pan text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_task_my_role();
BEGIN
  IF v_role NOT IN ('admin','manager','sales','salesman') THEN RAISE EXCEPTION 'Only Admin, Sales Head or Salesman can see this list'; END IF;
  RETURN QUERY
  SELECT b.* FROM public.lwb_party_bill_names_base() b
  WHERE v_role IN ('admin','manager')
     OR EXISTS (SELECT 1 FROM public.lwb_party_salesman a WHERE a.customer_id = b.customer_id AND a.salesman_id = auth.uid())
  ORDER BY b.customer_id, b.bill_name;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_party_bill_name_set(p_customer_id uuid, p_bill_name text, p_pan text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_name text := upper(regexp_replace(btrim(coalesce(p_bill_name,'')), '\s+', ' ', 'g'));
  v_key text := public.lwb_party_key(p_bill_name);
  v_pan text := upper(regexp_replace(coalesce(p_pan,''), '\s', '', 'g'));
  v_main text;
  v_other text;
  m record;
BEGIN
  IF v_role NOT IN ('admin','manager','sales','salesman') THEN RAISE EXCEPTION 'Only Admin, Sales Head or Salesman can save the PAN of a bill name'; END IF;
  IF v_key = '' THEN RAISE EXCEPTION 'Enter the bill name'; END IF;
  IF NOT public.lwb_pan_ok(v_pan) THEN RAISE EXCEPTION 'PAN is a must for every other bill name: 5 letters + 4 numbers + 1 letter, e.g. ABCDE1234F'; END IF;
  SELECT c.id, c.customer_name INTO m FROM public.lwb_customer_master c WHERE c.id = p_customer_id;
  IF m.id IS NULL THEN RAISE EXCEPTION 'Party not found'; END IF;
  IF v_role IN ('sales','salesman') AND NOT EXISTS (SELECT 1 FROM public.lwb_party_salesman a
       WHERE a.customer_id = m.id AND a.salesman_id = auth.uid()) THEN
    RAISE EXCEPTION 'Party not found in your list';
  END IF;
  v_main := public.lwb_party_parent(m.customer_name);
  IF public.lwb_party_key(v_main) <> public.lwb_party_key(m.customer_name) THEN
    RAISE EXCEPTION '% is a bill name of %. Open % to add names.', m.customer_name, v_main, v_main;
  END IF;
  IF v_key = public.lwb_party_key(m.customer_name) THEN RAISE EXCEPTION 'This is the main party itself. Its PAN / GST is on its own row.'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_customer_master o WHERE public.lwb_party_key(o.customer_name) = v_key) THEN
    RAISE EXCEPTION '% is a party in Party Master. Save its PAN on its own row.', v_name;
  END IF;

  -- Link a new name under the main party (Admin / Accounts, same rule and checks as Party Billing).
  IF NOT EXISTS (SELECT 1 FROM public.lwb_tally_party_map x WHERE x.tally_key = v_key
       AND nullif(btrim(x.customer_name),'') IS NOT NULL
       AND public.lwb_party_key(public.lwb_party_parent(x.customer_name)) = public.lwb_party_key(m.customer_name)) THEN
    IF EXISTS (SELECT 1 FROM public.lwb_tally_party_map x WHERE x.tally_key = v_key AND nullif(btrim(x.customer_name),'') IS NOT NULL) THEN
      SELECT x.customer_name INTO v_other FROM public.lwb_tally_party_map x WHERE x.tally_key = v_key;
      RAISE EXCEPTION '% is already a bill name of %.', v_name, v_other;
    END IF;
    IF v_role NOT IN ('admin') AND NOT coalesce(public.lwb_tally_check_user(), false) THEN
      RAISE EXCEPTION 'Only Admin can add a new bill name. Ask Admin to add %.', v_name;
    END IF;
    PERFORM public.lwb_party_group_set(v_name, m.customer_name);
  END IF;

  -- The same PAN on another group = probably a mistake (same PAN inside one group is fine).
  SELECT o.customer_name INTO v_other FROM public.lwb_customer_master o
  WHERE o.id <> m.id AND coalesce(o.is_active, true) AND (to_jsonb(o)->>'merged_into') IS NULL
    AND upper(btrim(coalesce(o.pan,''))) = v_pan LIMIT 1;
  IF v_other IS NULL THEN
    SELECT x.tally_name INTO v_other FROM public.lwb_tally_party_map x
    WHERE x.tally_key <> v_key AND upper(btrim(coalesce(x.pan,''))) = v_pan
      AND public.lwb_party_key(public.lwb_party_parent(x.customer_name)) <> public.lwb_party_key(m.customer_name) LIMIT 1;
  END IF;
  IF v_other IS NOT NULL THEN RAISE EXCEPTION 'PAN % is already saved on %. Check the number.', v_pan, v_other; END IF;

  UPDATE public.lwb_tally_party_map SET pan = v_pan, pan_set_by = auth.uid(), pan_set_at = now() WHERE tally_key = v_key;
  RETURN jsonb_build_object('customer_id', m.id, 'tally_key', v_key,
    'bill_name', (SELECT x.tally_name FROM public.lwb_tally_party_map x WHERE x.tally_key = v_key), 'pan', v_pan);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_party_bill_names(), public.lwb_party_bill_name_set(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_bill_names(), public.lwb_party_bill_name_set(uuid,text,text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

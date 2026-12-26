-- Money calls fast again (Mohit, 25 Dec 2026: "why does loading take so long now?").
-- Live timing: from 24 Dec evening PO credit went from 0.40 s to 0.72 s, Billing from 0.68 s to 1.28 s, party balance from
-- 0.43 s to 0.83 s. The Viha billing change looked up the Rs 5 gap for every PO, Viha or not, and the money party
-- through two function calls per PO; the bank statement change of 25 Dec put back an old slow piece.
-- Now: gap only for a Viha PO, money party without a function call for a normal PO, PO credit reads only the POs of that party,
-- Viha list compares each party name once, machine remainders read once per bank,
-- brands of all POs read once.
-- Same rows, amounts and rights (tests/speed-money-calls/speed-again.test.mjs). No table and no data is changed.
-- Safe to run again. A live function that is not the expected one stops the file and nothing is changed.
-- Later files that make these functions again: start from the live function, so the lwb_speed pieces stay.
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.lwb_patch(p_fn regprocedure, p_mark text, p_pairs text[]) RETURNS void
LANGUAGE plpgsql AS $patch$
DECLARE d text := replace(pg_get_functiondef(p_fn), E'\r\n', E'\n'); i int;
BEGIN
  IF position(p_mark IN d) > 0 THEN RETURN; END IF;
  FOR i IN 1..array_length(p_pairs, 1) LOOP
    IF position(p_pairs[i][1] IN d) = 0 THEN RAISE EXCEPTION 'lwb_speed2: % piece % not found', p_fn, i; END IF;
    d := replace(d, p_pairs[i][1], p_pairs[i][2]);
  END LOOP;
  EXECUTE d;
END $patch$;

-- 1. Money party of a PO. Only a Viha or cash sale PO needs a look-up, so a normal PO costs nothing.
--    Not SECURITY DEFINER and no SET: Postgres can then put it inside the query. Closed to the app as before; every
--    function that uses it runs as owner.
CREATE OR REPLACE FUNCTION public.lwb_viha_order_party(p_customer text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT coalesce((SELECT s.luxury_party FROM public.lwb_viha_settings s WHERE s.id = 1), p_customer);
$fn$;
REVOKE ALL ON FUNCTION public.lwb_viha_order_party(text) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.lwb_order_party(p_customer text, p_buyer text, p_mobile text, p_billed text) RETURNS text
LANGUAGE sql STABLE AS $fn$
  SELECT CASE WHEN p_billed = 'VIHA' THEN public.lwb_viha_order_party(p_customer)
              WHEN p_mobile IS NOT NULL THEN public.lwb_order_party(p_customer, p_buyer, p_mobile)
              ELSE p_customer END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_order_party(text, text, text, text) FROM PUBLIC, anon, authenticated;

-- 2. Bill amount of a PO: only a Viha PO looks up its gap. (Postgres prepares a function that is called inside another
--    function again on every call, so even "gap = 0" cost time on each of the 1,400 normal POs.)
SELECT pg_temp.lwb_patch('public.lwb_order_bill_numbers(uuid)', 'lwb_speed2', ARRAY[
  [$o$  WITH g AS ($o$, $n$  WITH v AS MATERIALIZED (  -- lwb_speed2
    SELECT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = p_order_id AND o.billed_by = 'VIHA') AS viha),
  gap AS MATERIALIZED (SELECT CASE WHEN v.viha THEN public.lwb_bill_gap(p_order_id) ELSE 0 END AS amt FROM v),
  g AS ($n$],
  [$o$ - public.lwb_bill_gap(p_order_id))$o$, $n$ - (SELECT gap.amt FROM gap))$n$],
  [$o$ - public.lwb_viha_return_gap(x.id))$o$, $n$ - CASE WHEN (SELECT v.viha FROM v) THEN public.lwb_viha_return_gap(x.id) ELSE 0 END)$n$]]);

-- 3. Bill rows of some parties only (NULL = all). The old name reads the same function, so there is one list.
DO $do$
DECLARE d text := replace(pg_get_functiondef('public.lwb_tally_bill_rows(integer)'::regprocedure), E'\r\n', E'\n');
  v_head text := 'FUNCTION public.lwb_tally_bill_rows(p_days integer)';
  v_days text := 'least(greatest(coalesce(p_days,120),1),400)';
BEGIN
  IF position('lwb_speed2' IN d) > 0 THEN RETURN; END IF;
  IF position(v_head IN d) = 0 OR position(v_days IN d) = 0 THEN RAISE EXCEPTION 'lwb_speed2: lwb_tally_bill_rows piece not found'; END IF;
  d := replace(d, v_head, 'FUNCTION public.lwb_tally_bill_rows(p_days integer, p_parties text[])');
  EXECUTE replace(d, v_days, v_days || '
      AND (p_parties IS NULL OR btrim(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)) = ANY (p_parties))');
  d := pg_get_functiondef('public.lwb_tally_bill_rows(integer)'::regprocedure);
  EXECUTE left(d, position('AS $function$' IN d) - 1) || 'AS $function$
  SELECT * FROM public.lwb_tally_bill_rows(p_days, NULL::text[]);  -- lwb_speed2: change the rows in the function with (integer, text[])
$function$';
END $do$;
REVOKE ALL ON FUNCTION public.lwb_tally_bill_rows(integer, text[]) FROM PUBLIC, anon, authenticated;

-- 4. Credit of one party (PO popup, New PO): only the POs of that party are added up
SELECT pg_temp.lwb_patch('public.lwb_party_credit(text,uuid)', 'lwb_speed2', ARRAY[
  [$o$  FROM public.lwb_tally_bill_rows(400) r
  WHERE public.lwb_party_key(public.lwb_party_parent(r.party)) = v_key
    AND ($o$, $n$  FROM public.lwb_tally_bill_rows(400, ARRAY(  -- lwb_speed2: every PO name under this main party
    SELECT x.k FROM (SELECT DISTINCT btrim(public.lwb_order_party(o.customer_name, o.cash_buyer_name, o.cash_buyer_mobile, o.billed_by)) AS k
                     FROM public.orders o OFFSET 0) x
    WHERE public.lwb_party_key(public.lwb_party_parent(x.k)) = v_key)) r
  WHERE ($n$]]);

-- 5. Brand of every PO in one read (rule as in lwb_order_company: change both together; the test compares them)
CREATE OR REPLACE FUNCTION public.lwb_order_companies() RETURNS TABLE(order_id uuid, company_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  WITH n AS MATERIALIZED (
    SELECT DISTINCT i.sku_name FROM public.order_items i WHERE nullif(btrim(coalesce(i.sku_name,'')),'') IS NOT NULL
  ), m AS MATERIALIZED (
    SELECT n.sku_name, coalesce(
             (SELECT s.company_id FROM public.sku_master s
              WHERE upper(btrim(s.sku_name)) = upper(btrim(n.sku_name)) AND s.company_id IS NOT NULL LIMIT 1),
             (SELECT s.company_id FROM public.lwb_sku_alias a JOIN public.sku_master s ON s.id = a.sku_id
              WHERE a.alias_key = upper(btrim(n.sku_name)) AND s.company_id IS NOT NULL LIMIT 1),
             (SELECT s.company_id FROM public.sku_master s
              WHERE public.lwb_sku_words(s.sku_name) = public.lwb_sku_words(n.sku_name) AND s.company_id IS NOT NULL LIMIT 1)) AS c
    FROM n)
  SELECT i.order_id, CASE WHEN count(DISTINCT m.c) = 1 THEN (array_agg(DISTINCT m.c) FILTER (WHERE m.c IS NOT NULL))[1] END
  FROM public.order_items i JOIN m ON m.sku_name = i.sku_name GROUP BY i.order_id;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_order_companies() FROM PUBLIC, anon, authenticated;

-- 5b. Outstanding for the Sales Head: main party once per name, office money once per PO
SELECT pg_temp.lwb_patch('public.lwb_sales_outstanding(integer)', 'lwb_speed2', ARRAY[
  [$o$  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'order_id', r.order_id, 'order_no', r.order_no, 'party', r.party,
           'parent', public.lwb_party_parent(r.party),$o$, $n$  WITH br AS MATERIALIZED (SELECT * FROM public.lwb_tally_bill_rows(v_days)),  -- lwb_speed2
  pn AS MATERIALIZED (
    SELECT x.k, public.lwb_party_parent(x.k) AS main FROM (SELECT DISTINCT coalesce(br.party,'') AS k FROM br) x)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'order_id', r.order_id, 'order_no', r.order_no, 'party', r.party,
           'parent', pn.main,$n$],
  [$o$           'driver', r.collected - public.lwb_order_office_paid(r.order_id),
           'office', public.lwb_order_office_paid(r.order_id),$o$, $n$           'driver', r.collected - op.amt,
           'office', op.amt,$n$],
  [$o$'company_id', public.lwb_order_company(r.order_id),$o$, $n$'company_id', oc.company_id,$n$],
  [$o$  FROM public.lwb_tally_bill_rows(v_days) r
$o$, $n$  FROM br r LEFT JOIN public.lwb_order_companies() oc ON oc.order_id = r.order_id
  JOIN pn ON pn.k = coalesce(r.party,'')
  CROSS JOIN LATERAL (SELECT public.lwb_order_office_paid(r.order_id) AS amt OFFSET 0) op
$n$]]);

-- 6. Viha list: each party name is compared once, not once per PO and per payment
SELECT pg_temp.lwb_patch('public.lwb_viha_split()', 'lwb_speed2', ARRAY[
  [$o$x WHERE x.billed_by = 'VIHA' OR public.lwb_party_key(x.customer_name) = public.lwb_party_key(v_party)$o$,
   $n$x WHERE x.billed_by = 'VIHA' OR coalesce(x.customer_name,'') IN (  -- lwb_speed2
      SELECT y.k FROM (SELECT DISTINCT coalesce(o2.customer_name,'') AS k FROM public.orders o2 OFFSET 0) y
      WHERE public.lwb_party_key(y.k) = public.lwb_party_key(v_party))$n$],
  [$o$AND public.lwb_viha_is(p.party) GROUP BY$o$,
   $n$AND coalesce(p.party,'') IN (
      SELECT y.k FROM (SELECT DISTINCT coalesce(p2.party,'') AS k FROM public.lwb_tally_payments p2 WHERE p2.order_id IS NULL OFFSET 0) y
      WHERE public.lwb_viha_is(y.k)) GROUP BY$n$]]);

-- 7. Bank statement match: machine remainders read once per bank (as on 23 Dec; the 25 Dec change had the old piece again)
SELECT pg_temp.lwb_patch('public.lwb_bank_reco_scan(bigint)', 'lwb_speed', ARRAY[
  [$o$v_out jsonb := '[]'::jsonb;$o$, $n$v_out jsonb := '[]'::jsonb; v_shorts jsonb;$n$],
  [$o$        SELECT jsonb_build_object('src', c2.src, 'id', c2.id, 'amount', c2.amount, 'date', c2.book_date) INTO v_also
        FROM public.lwb_bank_candidates(p_bank, r.book_date - 30) c2
        WHERE c2.kind = 'DEPOSIT' AND c2.need AND c2.ref = 'CDM-SHORT' AND c2.id <> r.id AND c2.book_date <= r.book_date
          AND c2.amount = g.amt - r.amount AND NOT ((c2.src || ':' || c2.id) = ANY(v_uc))
        ORDER BY c2.book_date LIMIT 1;$o$,
   $n$        IF v_shorts IS NULL THEN  -- lwb_speed: open remainders of this bank, read once (r.book_date is never before v_since)
          SELECT coalesce(jsonb_agg(jsonb_build_object('src', c2.src, 'id', c2.id, 'amount', c2.amount, 'date', c2.book_date)), '[]'::jsonb) INTO v_shorts
          FROM public.lwb_bank_candidates(p_bank, v_since - 30) c2
          WHERE c2.kind = 'DEPOSIT' AND c2.need AND c2.ref = 'CDM-SHORT';
        END IF;
        SELECT t.c2 INTO v_also FROM jsonb_array_elements(v_shorts) WITH ORDINALITY t(c2, n)
        WHERE (t.c2->>'id')::uuid <> r.id AND (t.c2->>'date')::date BETWEEN r.book_date - 30 AND r.book_date
          AND (t.c2->>'amount')::numeric = g.amt - r.amount AND NOT (((t.c2->>'src') || ':' || (t.c2->>'id')) = ANY(v_uc))
        ORDER BY (t.c2->>'date')::date, t.n LIMIT 1;$n$]]);

-- 8. Party ledger and Billing use the brands of step 5
SELECT pg_temp.lwb_patch('public.lwb_party_ledger_b()', 'lwb_speed2', ARRAY[
  [$o$public.lwb_order_company(po.id) AS c FROM po$o$,
   $n$oc.company_id AS c  -- lwb_speed2
    FROM po LEFT JOIN public.lwb_order_companies() oc ON oc.order_id = po.id$n$]]);
SELECT pg_temp.lwb_patch('public.lwb_party_billing(integer)', 'lwb_speed2', ARRAY[
  [$o$'company_id', public.lwb_order_company(r.order_id),$o$, $n$'company_id', oc.company_id,$n$],
  [$o$  LEFT JOIN public.lwb_tally_invoices t ON t.order_id = r.order_id;$o$,
   $n$  LEFT JOIN public.lwb_order_companies() oc ON oc.order_id = r.order_id  -- lwb_speed2
  LEFT JOIN public.lwb_tally_invoices t ON t.order_id = r.order_id;$n$]]);

DROP FUNCTION pg_temp.lwb_patch(regprocedure, text, text[]);
COMMIT;

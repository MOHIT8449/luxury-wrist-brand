-- Speed: the heavy money calls behind Dashboard, Accounts, Approvals and Billing (Mohit, 23 Dec 2026).
-- Same rows, same amounts, same rights. Only repeated work is removed:
--   lwb_acc_lines          the start date is looked up once, not once per row
--   lwb_acc_lines_all      the main party is looked up once per party name, not once per payment
--   lwb_acc_dashboard      the money lines are read once and used three times
--   lwb_bank_reco_scan     "machine took less" remainders are read once per bank, not once per deposit
--   lwb_party_ledger(_b)   main party once per name; brand of a PO once per PO
--   lwb_party_billing      main party once per name; receipts added up once
-- The long functions are patched from the live definition, so later fixes inside them stay. If a piece to
-- replace is not found the file stops and nothing is changed. Safe to run again. Test: tests/speed-money-calls.
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.lwb_patch(p_fn regprocedure, p_mark text, p_pairs text[]) RETURNS void LANGUAGE plpgsql AS $patch$
DECLARE d text := replace(pg_get_functiondef(p_fn), E'\r\n', E'\n'); i int;
BEGIN
  IF position(p_mark IN d) > 0 THEN RETURN; END IF;      -- already done
  FOR i IN 1 .. array_length(p_pairs, 1) LOOP
    IF position(p_pairs[i][1] IN d) = 0 THEN RAISE EXCEPTION 'lwb_speed: % piece % not found', p_fn, i; END IF;
    d := replace(d, p_pairs[i][1], p_pairs[i][2]);
  END LOOP;
  EXECUTE d;
END $patch$;

-- 1. Money lines
CREATE OR REPLACE FUNCTION public.lwb_acc_lines()
RETURNS TABLE(src text, id uuid, book_date date, at timestamptz, kind text, mode text, amount numeric, category text, party text,
              ref text, remark text, order_no text, bank_id bigint, cash_effect numeric, needs_verify boolean, created_by uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  WITH s AS MATERIALIZED (SELECT public.lwb_acc_start_date() AS d)
  SELECT l.* FROM public.lwb_acc_lines_all() l
  WHERE l.book_date >= (SELECT s.d FROM s)
     OR (l.src = 'PAYMENT' AND (l.at AT TIME ZONE 'Asia/Kolkata')::date >= (SELECT s.d FROM s));
$function$;

SELECT pg_temp.lwb_patch('public.lwb_acc_lines_all()', 'lwb_speed', ARRAY[
  [$o$  SELECT 'PAYMENT'::text, p.id,$o$,
   $n$  WITH pn AS MATERIALIZED (  -- lwb_speed: main party once per name
    SELECT x.k, public.lwb_party_parent(x.k) AS main
    FROM (SELECT DISTINCT coalesce(p0.party,'') AS k FROM public.lwb_tally_payments p0 WHERE p0.cancelled_at IS NULL) x)
  SELECT 'PAYMENT'::text, p.id,$n$],
  [$o$public.lwb_party_parent(p.party)$o$, $n$pn.main$n$],
  [$o$  FROM public.lwb_tally_payments p
$o$, $n$  FROM public.lwb_tally_payments p
  JOIN pn ON pn.k = coalesce(p.party,'')
$n$]]);

-- 2. Accounts summary (Dashboard, Finance, Approvals)
SELECT pg_temp.lwb_patch('public.lwb_acc_dashboard(date,date)', 'lwb_speed', ARRAY[
  [$o$  RETURN jsonb_build_object($o$,
   $n$  RETURN (WITH al AS MATERIALIZED (SELECT * FROM public.lwb_acc_lines())  -- lwb_speed: read once
  SELECT jsonb_build_object($n$],
  [$o$FROM public.lwb_acc_lines() l$o$, $n$FROM al l$n$],
  [$o$  );
END;$o$, $n$  ));
END;$n$]]);

-- 3. Bank statement match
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

-- 4. Party ledger
SELECT pg_temp.lwb_patch('public.lwb_party_ledger()', 'lwb_speed', ARRAY[
  [$o$    FROM public.lwb_tally_invoices t WHERE t.amount IS NOT NULL
  )$o$, $n$    FROM public.lwb_tally_invoices t WHERE t.amount IS NOT NULL
  ), raw AS MATERIALIZED (  -- lwb_speed: main party once per name$n$],
  [$o$  -- every row on the main party (group); a row of a name under it says that name
  SELECT e.entry_date, e.entry_kind, public.lwb_party_parent(e.customer_name), e.ref_no, e.order_no,
         e.debit, e.credit,
         CASE WHEN public.lwb_party_key(public.lwb_party_parent(e.customer_name)) <> public.lwb_party_key(e.customer_name)
              THEN concat_ws(' · ', e.note, 'PO party ' || e.customer_name) ELSE e.note END,
         e.created_at
  FROM ($o$, $n$  SELECT e.* FROM ($n$],
  [$o$  WHERE public.lwb_ledger_viewer();$o$, $n$  WHERE public.lwb_ledger_viewer()
  ), pn AS MATERIALIZED (
    SELECT y.k, y.main, public.lwb_party_key(y.main) <> public.lwb_party_key(y.k) AS moved
    FROM (SELECT x.k, public.lwb_party_parent(x.k) AS main
          FROM (SELECT DISTINCT coalesce(raw.customer_name,'') AS k FROM raw) x OFFSET 0) y)
  -- every row on the main party (group); a row of a name under it says that name
  SELECT e.entry_date, e.entry_kind, pn.main, e.ref_no, e.order_no, e.debit, e.credit,
         CASE WHEN pn.moved THEN concat_ws(' · ', e.note, 'PO party ' || e.customer_name) ELSE e.note END,
         e.created_at
  FROM raw e JOIN pn ON pn.k = coalesce(e.customer_name,'');$n$]]);

SELECT pg_temp.lwb_patch('public.lwb_party_ledger_b()', 'lwb_speed', ARRAY[
  [$o$  ), pp AS (
    SELECT public.lwb_party_parent(p.party) AS parent, p.pay_date, p.amount, p.created_at, p.company_id
    FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
  )$o$, $n$  ), pn AS MATERIALIZED (  -- lwb_speed: main party once per name, brand once per PO
    SELECT x.k, public.lwb_party_parent(x.k) AS parent
    FROM (SELECT DISTINCT coalesce(p.party,'') AS k FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL) x
  ), pq AS MATERIALIZED (
    SELECT p.party, p.pay_date, p.amount, p.created_at, p.company_id, row_number() OVER () AS n
    FROM public.lwb_tally_payments p WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
  ), pp AS MATERIALIZED (
    SELECT DISTINCT ON (pn.parent, pq.pay_date, pq.created_at, pq.amount) pn.parent, pq.pay_date, pq.amount, pq.created_at, pq.company_id
    FROM pq JOIN pn ON pn.k = coalesce(pq.party,'')
    ORDER BY pn.parent, pq.pay_date, pq.created_at, pq.amount, pq.n
  ), l AS MATERIALIZED (
    SELECT * FROM public.lwb_party_ledger()
  ), po AS MATERIALIZED (
    -- the PO of this party with this number (the one with the Tally bill first)
    SELECT DISTINCT ON (k.order_no, k.customer_name) k.order_no, k.customer_name, o.id
    FROM (SELECT DISTINCT l.order_no, l.customer_name FROM l WHERE nullif(btrim(l.order_no),'') IS NOT NULL) k
    JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o
      ON o.order_no::text = k.order_no
    ORDER BY k.order_no, k.customer_name,
             (public.lwb_party_key(public.lwb_party_parent(o.customer_name)) = public.lwb_party_key(k.customer_name)) DESC,
             EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id) DESC,
             o.order_date DESC NULLS LAST, o.id
  ), b AS MATERIALIZED (
    SELECT po.order_no, po.customer_name, public.lwb_order_company(po.id) AS c FROM po
  )$n$],
  [$o$  FROM public.lwb_party_ledger() l
  -- the PO of this party with this number (the one with the Tally bill first), then its brand
  LEFT JOIN LATERAL (
    SELECT public.lwb_order_company(o.id) AS c
    FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) o
    WHERE nullif(btrim(l.order_no),'') IS NOT NULL AND o.order_no::text = l.order_no
    ORDER BY (public.lwb_party_key(public.lwb_party_parent(o.customer_name)) = public.lwb_party_key(l.customer_name)) DESC,
             EXISTS (SELECT 1 FROM public.lwb_tally_invoices t WHERE t.order_id = o.id) DESC,
             o.order_date DESC NULLS LAST, o.id
    LIMIT 1) b ON true$o$, $n$  FROM l
  LEFT JOIN b ON b.order_no = l.order_no AND b.customer_name = l.customer_name$n$],
  [$o$  LEFT JOIN LATERAL (SELECT pp.company_id FROM pp WHERE l.entry_kind = 'PARTY_PAYMENT' AND pp.parent = l.customer_name
                       AND pp.pay_date = l.entry_date AND pp.created_at IS NOT DISTINCT FROM l.created_at
                       AND pp.amount = l.credit LIMIT 1) p1 ON true$o$,
   $n$  LEFT JOIN pp p1 ON l.entry_kind = 'PARTY_PAYMENT' AND p1.parent = l.customer_name AND p1.pay_date = l.entry_date
                  AND p1.created_at IS NOT DISTINCT FROM l.created_at AND p1.amount = l.credit$n$]]);

-- 5. Billing & Outstanding
SELECT pg_temp.lwb_patch('public.lwb_party_billing(integer)', 'lwb_speed', ARRAY[
  [$o$  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'order_id', r.order_id,$o$, $n$  WITH br AS MATERIALIZED (SELECT * FROM public.lwb_tally_bill_rows(v_days)),
  pn AS MATERIALIZED (  -- lwb_speed: main party once per name, office money once per PO
    SELECT x.k, public.lwb_party_parent(x.k) AS main FROM (SELECT DISTINCT coalesce(br.party,'') AS k FROM br) x)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'order_id', r.order_id,$n$],
  [$o$'parent', public.lwb_party_parent(r.party),$o$, $n$'parent', pn.main,$n$],
  [$o$r.collected - public.lwb_order_office_paid(r.order_id)$o$, $n$r.collected - op.amt$n$],
  [$o$'office', public.lwb_order_office_paid(r.order_id)$o$, $n$'office', op.amt$n$],
  [$o$  FROM public.lwb_tally_bill_rows(v_days) r
$o$, $n$  FROM br r JOIN pn ON pn.k = coalesce(r.party,'')
  CROSS JOIN LATERAL (SELECT public.lwb_order_office_paid(r.order_id) AS amt OFFSET 0) op
$n$],
  [$o$  RETURN jsonb_build_object(
    'today',$o$, $n$  RETURN (WITH pm AS MATERIALIZED (
    SELECT x.k, public.lwb_party_parent(x.k) AS main
    FROM (SELECT DISTINCT coalesce(p.party,'') AS k FROM public.lwb_tally_payments p WHERE p.order_id IS NULL) x),
  rc AS MATERIALIZED (  -- one row per live receipt with what is still free
    SELECT q.c, q.free, pm.main AS parent FROM (
      SELECT min(p.party) AS party, (array_agg(p.company_id))[1] AS c,
             sum(p.amount) - coalesce((SELECT sum(a.amount) FROM public.lwb_party_allocs a
                                       WHERE a.receipt_id = p.receipt_id AND a.cancelled_at IS NULL),0) AS free
      FROM public.lwb_tally_payments p
      WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
      GROUP BY p.receipt_id) q JOIN pm ON pm.k = coalesce(q.party,''))
  SELECT jsonb_build_object(
    'today',$n$],
  [$o$'party', public.lwb_party_parent(min(p.party)),$o$, $n$'party', (SELECT pm.main FROM pm WHERE pm.k = coalesce(min(p.party),'')),$n$],
  [$o$ FROM (
          SELECT public.lwb_party_parent(min(p.party)) AS parent,
                 sum(p.amount) - coalesce((SELECT sum(a.amount) FROM public.lwb_party_allocs a
                                           WHERE a.receipt_id = p.receipt_id AND a.cancelled_at IS NULL),0) AS free
          FROM public.lwb_tally_payments p
          WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
          GROUP BY p.receipt_id) r$o$, $n$ FROM rc r$n$],
  [$o$ FROM (
          SELECT public.lwb_party_parent(min(p.party)) AS parent, (array_agg(p.company_id))[1] AS c,
                 sum(p.amount) - coalesce((SELECT sum(a.amount) FROM public.lwb_party_allocs a
                                           WHERE a.receipt_id = p.receipt_id AND a.cancelled_at IS NULL),0) AS free
          FROM public.lwb_tally_payments p
          WHERE p.order_id IS NULL AND p.cancelled_at IS NULL
          GROUP BY p.receipt_id) r$o$, $n$ FROM rc r$n$],
  [$o$    'parties', v_parties
  );$o$, $n$    'parties', v_parties
  ));$n$]]);

DROP FUNCTION pg_temp.lwb_patch(regprocedure, text, text[]);
COMMIT;

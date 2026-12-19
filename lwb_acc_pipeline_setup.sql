-- Accounts > Stages tab (Mohit, 19 Dec 2026): every money entry in 3 steps
--   ① Entered -> ② Waiting (bank statement / day close) -> ③ Done, plus ✗ Not in bank and ⚠ Suspense
-- Read only. Adds what accounts-dashboard.html does not get from lwb_acc_dashboard:
--   links : entries of these dates that a bank statement line is matched / booked to (bank payments,
--           cash from bank and contra have no bank check of their own; a statement line = done)
--   banks : per active bank, statement from / up to and the OPEN lines (= suspense: in bank, no ERP entry)
-- Accounts Home (Mohit, 19 Dec 2026): banks also carry what came in / went out of the bank in the chosen days
--   per the statement: p_in / p_out (credit / debit sums) and p_nin / p_nout (line counts). No balance.
-- Safe to run again.

CREATE OR REPLACE FUNCTION public.lwb_acc_pipeline(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_from date := coalesce(p_from, public.lwb_acc_today());
  v_to date := coalesce(p_to, public.lwb_acc_today());
BEGIN
  IF NOT public.lwb_acc_user() THEN RAISE EXCEPTION 'Accounts stages are for active Accounts or Admin only'; END IF;
  IF v_to < v_from THEN v_to := v_from; END IF;
  IF v_to - v_from > 400 THEN RAISE EXCEPTION 'Choose 400 days or less'; END IF;
  RETURN jsonb_build_object(
    'links', coalesce((
      SELECT jsonb_agg(jsonb_build_object('src', x.link_src, 'id', x.link_id, 'date', x.d, 'bank_id', x.b))
      FROM (SELECT s.link_src, s.link_id, min(s.txn_date) AS d, min(s.bank_id) AS b
            FROM public.lwb_bank_stmt_lines s
            WHERE s.link_src IS NOT NULL AND s.status IN ('MATCHED','ASSIGNED')
              AND s.txn_date BETWEEN v_from - 45 AND v_to + 45
            GROUP BY s.link_src, s.link_id) x), '[]'::jsonb),
    'banks', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'account_no', k.account_no,
               'from', st.f, 'to', st.t, 'open', coalesce(st.o, 0), 'open_in', coalesce(st.oi, 0), 'open_out', coalesce(st.oo, 0),
               'p_in', coalesce(st.pi, 0), 'p_out', coalesce(st.po, 0), 'p_nin', coalesce(st.pni, 0), 'p_nout', coalesce(st.pno, 0))
             ORDER BY k.name)
      FROM public.lwb_acc_banks k
      LEFT JOIN LATERAL (
        SELECT min(s.txn_date) AS f, max(s.txn_date) AS t,
               count(*) FILTER (WHERE s.status = 'OPEN') AS o,
               sum(s.credit) FILTER (WHERE s.status = 'OPEN') AS oi,
               sum(s.debit) FILTER (WHERE s.status = 'OPEN') AS oo,
               sum(s.credit) FILTER (WHERE s.txn_date BETWEEN v_from AND v_to) AS pi,
               sum(s.debit) FILTER (WHERE s.txn_date BETWEEN v_from AND v_to) AS po,
               count(*) FILTER (WHERE s.txn_date BETWEEN v_from AND v_to AND coalesce(s.credit, 0) > 0) AS pni,
               count(*) FILTER (WHERE s.txn_date BETWEEN v_from AND v_to AND coalesce(s.debit, 0) > 0) AS pno
        FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = k.id) st ON true
      WHERE k.active), '[]'::jsonb)
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_acc_pipeline(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_acc_pipeline(date, date) TO authenticated;

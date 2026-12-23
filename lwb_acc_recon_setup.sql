-- LUXURY WRIST BRAND ERP — RECONCILIATION: every kind of entry checked in one place (Mohit, 23 Dec 2026, voice)
-- Page: reconciliation.html (Admin / Accounts).
--
-- Each section compares two records of the same thing and gives every row one state:
--   OK    both sides agree
--   WAIT  the other side is not due yet (bill of a PO loaded today, statement not uploaded up to that date)
--   OPEN  they do not agree, or one side is missing
-- Sections: bank, upi, neft, cheque, cdm, bankout, cash, driver, sale, purchase, ret, damage, load, delivery, stock.
-- (Pallets and sheets are compared in the browser by sp-match.js, the same rules as Sheet & Pallet > Company match.)
--
-- Read only, except lwb_acc_recon_marks: "Checked" with a reason on an OPEN row. The mark keeps a fingerprint of the
-- row (sig); when an amount or the problem changes, the row comes back by itself. No bill, payment or stock is changed.
-- The names start with lwb_acc_ like the other Accounts calls. Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_acc_recon_marks (
  id bigserial PRIMARY KEY,
  sec text NOT NULL,
  k text NOT NULL,
  sig text NOT NULL,
  note text NOT NULL,
  marked_by uuid,
  marked_at timestamptz NOT NULL DEFAULT now(),
  undone_by uuid,
  undone_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_acc_recon_marks_live ON public.lwb_acc_recon_marks(sec, k) WHERE undone_at IS NULL;
ALTER TABLE public.lwb_acc_recon_marks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_acc_recon_marks FROM PUBLIC, anon, authenticated;

-- One row per entry. a = first record, b = second record (page: column names per section). Internal, no login check.
CREATE OR REPLACE FUNCTION public.lwb_acc_recon_rows(p_from date, p_to date)
RETURNS TABLE(sec text, k text, d date, ref text, party text, a numeric, b numeric, st text, why text, act text, src text, sid text, link text, grp text, who uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
WITH t0 AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today, public.lwb_acc_start_date() AS start),
-- POs that left the godown, with the loaded value
o AS MATERIALIZED (
  SELECT x.*, coalesce((SELECT sum(round(i.loaded_qty::numeric * i.rate::numeric, 2)) FROM public.order_items i WHERE i.order_id = x.id AND i.loaded_qty > 0), 0) AS gross
  FROM (
    SELECT q.id, q.order_no::text AS order_no, btrim(q.customer_name::text) AS party, q.created_by, upper(btrim(coalesce(q.transportation::text, ''))) AS tr,
           coalesce((SELECT max(da.loading_completed_at) FROM public.dispatch_assignments da WHERE da.order_id = q.id), q.order_date::timestamptz) AT TIME ZONE 'Asia/Kolkata' AS at
    FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) q
    WHERE lower(btrim(coalesce(q.status::text, ''))) IN ('loaded','invoiced','dispatched','delivered')) x
  WHERE x.at::date BETWEEN p_from AND p_to
),
-- statement dates per bank; an entry is "not found" only when the statement covers its day + 3 (cheque + 10) days.
-- A payment without a bank needs every bank that has a statement to cover it.
bk AS MATERIALIZED (SELECT s.bank_id, min(s.txn_date) AS f, max(s.txn_date) AS t FROM public.lwb_bank_stmt_lines s GROUP BY s.bank_id),
al AS MATERIALIZED (SELECT * FROM public.lwb_acc_lines() l WHERE l.book_date BETWEEN p_from AND p_to),
lk AS MATERIALIZED (SELECT DISTINCT s.link_src, s.link_id FROM public.lwb_bank_stmt_lines s WHERE s.link_id IS NOT NULL AND s.status IN ('MATCHED','ASSIGNED')),
bl AS (
  SELECT l.*, v.status AS vst, v.note AS vnote, (lk.link_id IS NOT NULL) AS linked, q.deposited_on,
         coalesce(CASE WHEN l.bank_id IS NULL THEN (SELECT max(bk.f) <= l.book_date AND min(bk.t) >= l.book_date + CASE WHEN l.mode = 'CHEQUE' THEN 10 ELSE 3 END FROM bk)
              ELSE (SELECT bk.f <= l.book_date AND bk.t >= l.book_date + CASE WHEN l.mode = 'CHEQUE' THEN 10 ELSE 3 END FROM bk WHERE bk.bank_id = l.bank_id) END, false) AS cov,
         CASE WHEN l.kind = 'DEPOSIT' THEN 'cdm' WHEN l.kind = 'WITHDRAW' OR l.kind = 'OUT' THEN 'bankout'
              WHEN l.mode = 'UPI' THEN 'upi' WHEN l.mode = 'CHEQUE' THEN 'cheque' ELSE 'neft' END AS s
  FROM al l
  LEFT JOIN public.lwb_acc_verify v ON v.src = l.src AND v.src_id = l.id
  LEFT JOIN lk ON lk.link_src = l.src AND lk.link_id = l.id
  LEFT JOIN public.lwb_acc_cheques q ON q.src = l.src AND q.src_id = l.id
  WHERE l.needs_verify OR l.kind = 'WITHDRAW' OR (l.kind = 'OUT' AND l.mode <> 'CASH')
)
-- 1. bank statement lines -> ERP entry
SELECT 'bank'::text, s.id::text, s.txn_date, s.ref_no::text, left(s.narration, 120)::text,
       CASE WHEN coalesce(s.credit, 0) > 0 THEN s.credit ELSE -s.debit END, NULL::numeric,
       CASE WHEN s.status = 'OPEN' THEN 'OPEN' ELSE 'OK' END,
       CASE WHEN coalesce(s.credit, 0) > 0 THEN 'Money came in the bank, no ERP entry' ELSE 'Money went out of the bank, no ERP entry' END,
       NULL::text, NULL::text, NULL::text, 'bank-statement.html'::text, (SELECT n.name FROM public.lwb_acc_banks n WHERE n.id = s.bank_id)::text, NULL::uuid
FROM public.lwb_bank_stmt_lines s WHERE s.txn_date BETWEEN p_from AND p_to
UNION ALL
-- 2-6. ERP entries -> bank (UPI, NEFT / RTGS, cheque, cash deposit, money out of the bank)
SELECT bl.s, bl.src || ':' || bl.id, bl.book_date, bl.ref, coalesce(nullif(btrim(bl.party), ''), bl.category), bl.amount,
       CASE WHEN bl.vst = 'VERIFIED' OR bl.linked THEN bl.amount END,
       CASE WHEN bl.vst = 'VERIFIED' OR bl.linked THEN 'OK' WHEN bl.vst = 'REJECTED' THEN 'OPEN'
            WHEN bl.cov THEN 'OPEN' ELSE 'WAIT' END,
       CASE WHEN bl.vst = 'REJECTED' THEN CASE WHEN bl.s = 'cheque' THEN 'Cheque bounced' ELSE 'Checked: not in bank' END || coalesce(' · ' || bl.vnote, '')
            WHEN bl.cov THEN 'Not found in the bank statement'
            WHEN bl.s = 'cheque' AND bl.deposited_on IS NULL THEN 'Cheque in hand, not deposited'
            WHEN bl.s = 'cheque' THEN 'Deposited, not cleared yet'
            ELSE 'Bank statement of this date is not uploaded' END,
       CASE WHEN bl.needs_verify THEN 'BANK' END, bl.src, bl.id::text,
       CASE bl.s WHEN 'cheque' THEN 'accounts-dashboard.html?tab=cheques&m=cheques' WHEN 'bankout' THEN 'bank-statement.html' ELSE 'accounts-dashboard.html#verify' END,
       (SELECT n.name FROM public.lwb_acc_banks n WHERE n.id = bl.bank_id)::text, bl.created_by
FROM bl
UNION ALL
-- bank payment entered by the Sales Head, not confirmed yet (not in the party ledger until then)
SELECT CASE WHEN c.mode = 'UPI' THEN 'upi' ELSE 'neft' END, 'CLAIM:' || c.id, c.pay_date, c.utr, c.party, c.amount, NULL,
       CASE WHEN c.pay_date < t0.today - 2 THEN 'OPEN' ELSE 'WAIT' END, 'Entered by the Sales Head, Accounts has not confirmed it',
       NULL, NULL, NULL, 'bank-payments.html', NULL, c.created_by
FROM public.lwb_payment_claims c, t0 WHERE c.status = 'PENDING' AND c.pay_date BETWEEN p_from AND p_to
UNION ALL
-- 7. cash: book cash -> counted notes -> received by the next person
SELECT 'cash', 'H:' || h.batch_id, h.d, 'Handover', h.names, h.book, h.counted,
       CASE WHEN abs(h.counted - h.book) >= 1 OR h.rdiff THEN 'OPEN' WHEN h.waiting THEN 'WAIT' ELSE 'OK' END,
       CASE WHEN h.counted - h.book <= -1 THEN 'Counted cash is short of the cash book' WHEN h.counted - h.book >= 1 THEN 'Counted cash is more than the cash book'
            WHEN h.rdiff THEN 'Received cash is not the same as given' ELSE 'Handed over, not received yet' END,
       NULL, NULL, NULL, 'accounts-dashboard.html#cash', NULL, h.given_by
FROM (SELECT x.batch_id, min(x.given_at AT TIME ZONE 'Asia/Kolkata')::date AS d, min(x.book_cash) AS book,
             sum(x.counted) + coalesce((SELECT sum(e.amount) FROM public.lwb_acc_shift_extra e WHERE e.batch_id = x.batch_id AND e.cancelled_at IS NULL), 0) AS counted,
             bool_or(x.status = 'RECEIVED' AND abs(coalesce(x.received_amount, x.counted) - x.counted) >= 1) AS rdiff,
             bool_or(x.status NOT IN ('RECEIVED','CANCELLED')) AS waiting, (array_agg(x.given_by))[1] AS given_by,
             string_agg(DISTINCT (SELECT u.full_name FROM public.user_profiles u WHERE u.id = x.given_to), ', ') FILTER (WHERE x.status <> 'CANCELLED') AS names
      FROM public.lwb_acc_shift_handovers x GROUP BY x.batch_id HAVING bool_or(x.status <> 'CANCELLED')) h
WHERE h.d BETWEEN p_from AND p_to
UNION ALL
SELECT 'cash', 'DAY:' || y.book_date, y.book_date, 'Cash book', 'In ' || to_char(y.i, 'FM99,99,99,990') || ' · Out ' || to_char(y.u, 'FM99,99,99,990'), y.i - y.u, NULL,
       'OPEN', 'Cash moved this day, but it was not counted or handed over', NULL, NULL, NULL, 'accounts-dashboard.html#cash', NULL, NULL
FROM (SELECT al.book_date, coalesce(sum(al.cash_effect) FILTER (WHERE al.cash_effect > 0), 0) AS i, coalesce(-sum(al.cash_effect) FILTER (WHERE al.cash_effect < 0), 0) AS u
      FROM al WHERE al.cash_effect <> 0 GROUP BY al.book_date) y, t0
WHERE y.book_date < t0.today - 1
  AND y.book_date >= (SELECT min(x.given_at AT TIME ZONE 'Asia/Kolkata')::date FROM public.lwb_acc_shift_handovers x)
  AND NOT EXISTS (SELECT 1 FROM public.lwb_acc_shift_handovers x WHERE x.status <> 'CANCELLED' AND (x.given_at AT TIME ZONE 'Asia/Kolkata')::date IN (y.book_date, y.book_date + 1))
UNION ALL
-- 8. driver collection -> received in the office
SELECT 'driver', r.id::text, (coalesce(r.payment_saved_at, r.reported_at) AT TIME ZONE 'Asia/Kolkata')::date, q.order_no::text, btrim(q.customer_name::text), r.cash_reported,
       CASE WHEN r.payment_status = 'VERIFIED' THEN r.cash_reported END,
       CASE WHEN r.payment_status = 'VERIFIED' THEN 'OK' WHEN r.payment_status = 'REJECTED' OR coalesce(r.payment_saved_at, r.reported_at) < now() - interval '24 hours' THEN 'OPEN' ELSE 'WAIT' END,
       CASE WHEN r.payment_status = 'REJECTED' THEN 'Office rejected the driver''s amount' ELSE 'Driver collected it, the office has not received it' END,
       NULL, NULL, NULL, 'driver-collections.html', NULL, r.driver_user_id
FROM public.lwb_delivery_reports r
JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) q ON q.id = r.order_id
WHERE coalesce(r.cash_reported, 0) > 0 AND (coalesce(r.payment_saved_at, r.reported_at) AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
UNION ALL
-- 9. sale: loaded value -> Tally bill
SELECT 'sale', z.id::text, z.at::date, z.order_no || coalesce(' · Bill ' || nullif(z.invoice_no, ''), ''), z.party, z.gross - z.back, z.bill,
       z.s, CASE z.w WHEN 1 THEN 'No Tally bill' WHEN 2 THEN 'Bill amount is not written' WHEN 3 THEN 'PO change is waiting for approval'
              WHEN 4 THEN 'Made by the Cashier, Accounts to verify' WHEN 5 THEN 'Bill is less than the loaded value' WHEN 6 THEN 'Bill is more than the loaded value' ELSE '' END,
       CASE WHEN z.w = 4 THEN 'BILL' END, NULL, z.id::text,
       CASE WHEN z.w = 1 THEN 'party-billing.html?tab=make&m=bills' WHEN z.w = 3 THEN 'party-billing.html?tab=chg' ELSE 'party-billing.html?tab=made&m=bills' END, NULL, z.entered_by
FROM (SELECT y.*, CASE y.w WHEN 0 THEN 'OK' WHEN 1 THEN CASE WHEN y.at::date >= t0.today - 1 THEN 'WAIT' ELSE 'OPEN' END WHEN 3 THEN 'WAIT' WHEN 4 THEN 'WAIT' ELSE 'OPEN' END AS s
      FROM t0, (SELECT o.*, i.invoice_no, i.amount AS bill, i.entered_by, rt.back0,
              CASE WHEN i.amount IS NOT NULL AND abs(i.amount - o.gross) <= 1 THEN 0 ELSE rt.back0 END AS back,
              CASE WHEN i.order_id IS NULL THEN 1 WHEN i.amount IS NULL THEN 2
                   WHEN EXISTS (SELECT 1 FROM public.lwb_bill_changes c WHERE c.order_id = o.id AND c.status = 'WAITING') THEN 3
                   WHEN abs(i.amount - o.gross) <= 1 OR abs(i.amount - (o.gross - rt.back0)) <= 1 THEN CASE WHEN i.verify_needed AND i.verified_at IS NULL THEN 4 ELSE 0 END
                   WHEN i.amount < o.gross - rt.back0 THEN 5 ELSE 6 END AS w
            FROM o LEFT JOIN public.lwb_tally_invoices i ON i.order_id = o.id
            CROSS JOIN LATERAL (SELECT coalesce((SELECT sum(p.amount) FROM public.lwb_party_returns p WHERE p.order_id = o.id AND p.cancelled_at IS NULL), 0)
                + coalesce((SELECT sum(p.total_return_amount) FROM public.lwb_driver_delivery_returns p WHERE p.order_id = o.id AND p.status = 'APPROVED'), 0) AS back0) rt) y) z
UNION ALL
-- 10. purchase: company bill -> godown check -> Tally
SELECT 'purchase', g.id::text, g.received_date, g.invoice_no::text, g.supplier_name::text, g.amt, CASE WHEN g.tally_at IS NOT NULL THEN g.amt END,
       CASE WHEN g.bad THEN 'OPEN' WHEN g.chk AND g.tally_at IS NOT NULL THEN 'OK' WHEN g.received_date < t0.today - 3 THEN 'OPEN' ELSE 'WAIT' END,
       CASE WHEN g.bad THEN 'Wrong received date on the bill' ELSE concat_ws(' · ', CASE WHEN NOT g.chk THEN 'Godown has not checked the vehicle' END, CASE WHEN g.tally_at IS NULL THEN 'Not entered in Tally' END) END,
       NULL, NULL, g.id::text, 'purchase-register.html', NULL, g.created_by
FROM t0, LATERAL (SELECT w.id, w.received_date, w.invoice_no, w.supplier_name, w.created_by, s.tally_at, c.id IS NOT NULL AS chk, w.received_date < t0.start - 60 AS bad,
               (SELECT sum(it.total_amount) FROM public.lwb_goods_inward_items it WHERE it.inward_id = w.id) AS amt
      FROM public.lwb_goods_inward w LEFT JOIN public.lwb_purchase_checks c ON c.inward_id = w.id LEFT JOIN public.lwb_purchase_stage s ON s.inward_id = w.id) g
WHERE g.bad OR g.received_date BETWEEN p_from AND p_to
UNION ALL
SELECT 'purchase', 'MISS:' || m.inv_key, m.dt, m.invoice_no, 'Company bill list', m.amount, NULL, 'OPEN', 'In the company list, bill not entered in the ERP', NULL, NULL, NULL, 'purchase-register.html', NULL, m.submitted_by
FROM (SELECT x.*, CASE WHEN x.invoice_date ~ '^\d{2}/(0[1-9]|1[0-2])/20\d{2}$' THEN make_date(right(x.invoice_date, 4)::int, substr(x.invoice_date, 4, 2)::int, 1) + left(x.invoice_date, 2)::int - 1
             WHEN x.invoice_date ~ '^20\d{2}-(0[1-9]|1[0-2])-\d{2}' THEN make_date(left(x.invoice_date, 4)::int, substr(x.invoice_date, 6, 2)::int, 1) + substr(x.invoice_date, 9, 2)::int - 1
             ELSE (x.submitted_at AT TIME ZONE 'Asia/Kolkata')::date END AS dt FROM public.lwb_purchase_missing x WHERE x.removed_at IS NULL) m
WHERE m.dt BETWEEN p_from AND p_to AND NOT EXISTS (SELECT 1 FROM public.lwb_goods_inward w WHERE public.lwb_inv_key(w.invoice_no) = m.inv_key)
UNION ALL
-- 11. returns: counted -> verified; value -> credit note
SELECT 'ret', 'G:' || g.id, g.dt, g.return_no::text, g.party::text, NULL, NULL,
       CASE WHEN g.status = 'VERIFIED' THEN 'OK' WHEN g.dt < t0.today - 2 THEN 'OPEN' ELSE 'WAIT' END,
       CASE g.status WHEN 'DRIVER' THEN 'Entered by the driver, godown has not counted it' WHEN 'SENT_BACK' THEN 'Sent back, godown to count again' ELSE 'Counted by the godown, not verified by Sales' END,
       NULL, NULL, NULL, 'driver-returns.html', NULL, g.count_by
FROM t0, LATERAL (SELECT r.*, (coalesce(r.count_at, r.created_at) AT TIME ZONE 'Asia/Kolkata')::date AS dt FROM public.lwb_gate_returns r WHERE r.status IN ('DRIVER','WAITING','SENT_BACK','VERIFIED')
      AND (r.order_id IS NULL OR EXISTS (SELECT 1 FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) q WHERE q.id = r.order_id))) g
WHERE g.dt BETWEEN p_from AND p_to
UNION ALL
SELECT 'ret', 'D:' || r.id, (r.created_at AT TIME ZONE 'Asia/Kolkata')::date, q.order_no::text, btrim(q.customer_name::text), r.total_return_amount, CASE WHEN r.status = 'APPROVED' THEN r.total_return_amount END,
       CASE WHEN r.status = 'APPROVED' AND coalesce(r.count_status, 'VERIFIED') = 'VERIFIED' THEN 'OK' WHEN r.created_at < now() - interval '48 hours' THEN 'OPEN' ELSE 'WAIT' END,
       CASE WHEN r.status <> 'APPROVED' THEN 'Driver return is not approved' ELSE 'Return count is not verified' END, NULL, NULL, NULL, 'driver-returns.html', NULL, r.driver_user_id
FROM public.lwb_driver_delivery_returns r
JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) q ON q.id = r.order_id
WHERE r.status IN ('PENDING_OFFICE','APPROVED') AND (r.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
UNION ALL
SELECT 'ret', 'P:' || r.id, r.return_date, r.return_no::text, r.party::text, r.amount, n.amount,
       CASE WHEN n.id IS NOT NULL AND abs(n.amount - r.amount) > 1 THEN 'OPEN' WHEN n.id IS NOT NULL OR r.tally_cn IS NOT NULL THEN 'OK' WHEN r.return_date < t0.today - 2 THEN 'OPEN' ELSE 'WAIT' END,
       CASE WHEN n.id IS NOT NULL THEN 'Credit note is not the same as the return' ELSE 'No Tally credit note or refund' END,
       NULL, NULL, NULL, 'party-billing.html?tab=ret&m=bills', NULL, r.created_by
FROM t0, public.lwb_party_returns r LEFT JOIN public.lwb_tally_notes n ON n.id = r.note_id AND n.cancelled_at IS NULL
WHERE r.cancelled_at IS NULL AND r.return_date BETWEEN p_from AND p_to
  AND (r.order_id IS NULL OR EXISTS (SELECT 1 FROM (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) q WHERE q.id = r.order_id))
UNION ALL
-- 12. damage: godown entry -> approval; purchase damage -> company claim (pieces)
SELECT 'damage', 'M:' || m.id, m.move_date, initcap(replace(m.to_bucket, '_', ' ')), m.sku_name::text, m.qty_pcs, CASE WHEN m.status = 'APPROVED' THEN m.qty_pcs END,
       CASE WHEN m.status = 'APPROVED' THEN 'OK' WHEN m.move_date < t0.today - 1 THEN 'OPEN' ELSE 'WAIT' END, 'Damage entry is not approved', NULL, NULL, NULL, 'stock-transfer.html#approvals', NULL, m.requested_by
FROM public.lwb_stock_moves m, t0 WHERE m.kind = 'TRANSFER' AND m.status IN ('PENDING','APPROVED') AND m.move_date BETWEEN p_from AND p_to
UNION ALL
SELECT 'damage', 'C:' || c.id, c.verified_on, 'Bill ' || w.invoice_no, w.supplier_name::text, x.pcs, CASE WHEN c.claim_status NOT IN ('PENDING','SENT') THEN x.pcs END,
       CASE c.claim_status WHEN 'PENDING' THEN CASE WHEN c.verified_on < t0.today - 3 THEN 'OPEN' ELSE 'WAIT' END WHEN 'SENT' THEN 'WAIT' ELSE 'OK' END,
       CASE c.claim_status WHEN 'SENT' THEN 'Claim sent, company has not settled it' ELSE 'Claim not sent to the company' END, NULL, NULL, NULL, 'purchase-claims.html', NULL, c.created_by
FROM t0, public.lwb_purchase_checks c JOIN public.lwb_goods_inward w ON w.id = c.inward_id
CROSS JOIN LATERAL (SELECT sum(coalesce(i.cases, 0) * coalesce(i.pcs_per_case, 1) + coalesce(i.pcs, 0)) AS pcs FROM public.lwb_purchase_check_items i WHERE i.check_id = c.id) x
WHERE c.has_damage AND c.verified_on BETWEEN p_from AND p_to
UNION ALL
-- 13. loading: approved qty -> loaded qty (cases)
SELECT 'load', q.order_id::text, (q.loaded_at AT TIME ZONE 'Asia/Kolkata')::date, r.order_no::text, btrim(r.customer_name::text), q.approved_cs, q.loaded_cs,
       CASE WHEN q.status = 'APPROVED' THEN 'OK' ELSE 'OPEN' END, 'Loaded quantity differs from the PO, Sales Head has not approved', NULL, NULL, NULL, 'warehouse-orders.html?order=' || q.order_id, NULL, q.loaded_by
FROM public.lwb_loading_qty_checks q
JOIN (SELECT * FROM public.orders lwb_apo WHERE NOT (SELECT public.lwb_admin_po_blind()) OR lwb_apo.created_by IS NULL OR NOT (lwb_apo.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])) /*lwb_admin_po_filter*/) r ON r.id = q.order_id
WHERE (q.loaded_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
UNION ALL
-- 14. loaded -> delivered (same rule as lwb_po_delivered)
SELECT 'delivery', o.id::text, o.at::date, o.order_no, o.party, o.gross, CASE WHEN dl.ok THEN o.gross END,
       CASE WHEN dl.ok THEN 'OK' WHEN o.at::date < t0.today - 2 THEN 'OPEN' ELSE 'WAIT' END, 'Loaded, not marked as delivered', NULL, NULL, NULL, 'warehouse-orders.html?order=' || o.id, NULL, o.created_by
FROM t0, o CROSS JOIN LATERAL (SELECT o.tr LIKE 'SELF%' OR o.tr LIKE 'DIRECT%'
    OR EXISTS (SELECT 1 FROM public.lwb_delivery_reports r WHERE r.order_id = o.id AND r.delivery_status IN ('DELIVERED','PARTIAL'))
    OR EXISTS (SELECT 1 FROM public.lwb_admin_order_marks m WHERE m.order_id = o.id AND m.kind = 'DELIVERED')
    OR EXISTS (SELECT 1 FROM public.lwb_quick_slips s WHERE s.order_id = o.id) AS ok) dl
UNION ALL
-- 15. stock: ERP stock -> night count (pieces)
SELECT 'stock', l.id::text, u.audit_date, 'Night count', l.sku_name::text, l.system_pcs - coalesce(l.pending_pcs, 0), l.physical_pcs,
       CASE WHEN coalesce(l.diff_pcs, 0) = 0 OR l.status NOT IN ('OPEN','LOSS_PENDING') THEN 'OK' ELSE 'OPEN' END,
       CASE WHEN l.diff_pcs < 0 THEN 'Godown count is less than ERP stock' ELSE 'Godown count is more than ERP stock' END, NULL, NULL, NULL, 'stock-audit.html', NULL, u.submitted_by
FROM public.lwb_stock_audit_lines l JOIN public.lwb_stock_audits u ON u.id = l.audit_id
WHERE u.status = 'SUBMITTED' AND u.audit_date BETWEEN p_from AND p_to
$fn$;
REVOKE ALL ON FUNCTION public.lwb_acc_recon_rows(date, date) FROM PUBLIC, anon, authenticated;

-- What the page reads: counts per section + every row that is not OK (newest first, 500 per section) + the checked ones.
CREATE OR REPLACE FUNCTION public.lwb_acc_recon_board(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_from date := coalesce(p_from, public.lwb_acc_start_date()); v_to date := coalesce(p_to, public.lwb_acc_today()); v jsonb;
BEGIN
  IF NOT public.lwb_acc_tally_user() THEN RAISE EXCEPTION 'Reconciliation is for Accounts and Admin only'; END IF;
  IF v_to < v_from THEN RAISE EXCEPTION 'The From date is after the To date'; END IF;
  WITH r AS MATERIALIZED (
    SELECT x.*, md5(concat_ws('|', x.why, coalesce(x.a, 0)::numeric(16,2), coalesce(x.b, 0)::numeric(16,2))) AS sig FROM public.lwb_acc_recon_rows(v_from, v_to) x),
  m AS (SELECT r.*, k.id AS mid, k.note AS mnote, k.marked_at, k.marked_by,
               row_number() OVER (PARTITION BY r.sec, r.st, k.id IS NOT NULL ORDER BY r.d DESC, r.k) AS n
        FROM r LEFT JOIN public.lwb_acc_recon_marks k ON r.st = 'OPEN' AND k.sec = r.sec AND k.k = r.k AND k.sig = r.sig AND k.undone_at IS NULL)
  SELECT jsonb_build_object('from', v_from, 'to', v_to, 'start', public.lwb_acc_start_date(), 'today', public.lwb_acc_today(),
    'sections', coalesce((SELECT jsonb_object_agg(g.sec, g.j) FROM (
        SELECT m.sec, jsonb_build_object('ok', count(*) FILTER (WHERE m.st = 'OK'), 'wait', count(*) FILTER (WHERE m.st = 'WAIT'),
                 'open', count(*) FILTER (WHERE m.st = 'OPEN' AND m.mid IS NULL), 'checked', count(*) FILTER (WHERE m.mid IS NOT NULL),
                 'open_amt', coalesce(sum(CASE WHEN m.b IS NULL THEN abs(m.a) ELSE abs(m.a - m.b) END) FILTER (WHERE m.st = 'OPEN' AND m.mid IS NULL), 0),
                 'wait_amt', coalesce(sum(CASE WHEN m.b IS NULL THEN abs(m.a) ELSE abs(m.a - m.b) END) FILTER (WHERE m.st = 'WAIT'), 0)) AS j
        FROM m GROUP BY m.sec) g), '{}'::jsonb),
    'items', coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('sec', m.sec, 'k', m.k, 'd', m.d, 'ref', m.ref, 'party', m.party, 'a', m.a, 'b', m.b, 'st', m.st,
                 'why', m.why, 'act', m.act, 'src', m.src, 'sid', m.sid, 'link', m.link, 'grp', m.grp, 'sig', m.sig,
                 'by', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = m.who),
                 'note', m.mnote, 'cat', m.marked_at, 'cby', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = m.marked_by))) ORDER BY m.d DESC, m.k)
      FROM m WHERE m.st <> 'OK' AND m.n <= 500), '[]'::jsonb),
    'banks', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'to', (SELECT max(s.txn_date) FROM public.lwb_bank_stmt_lines s WHERE s.bank_id = b.id)) ORDER BY b.name)
                       FROM public.lwb_acc_banks b WHERE b.active), '[]'::jsonb),
    'last_count', (SELECT max(u.audit_date) FROM public.lwb_stock_audits u WHERE u.status = 'SUBMITTED'),
    'marks', coalesce((SELECT jsonb_agg(jsonb_build_object('k', k.k, 'sig', k.sig, 'note', k.note, 'cat', k.marked_at, 'cby', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = k.marked_by)))
                       FROM public.lwb_acc_recon_marks k WHERE k.sec = 'pallet' AND k.undone_at IS NULL), '[]'::jsonb))
  INTO v;
  RETURN v;
END;
$fn$;

-- "Checked" on rows that do not agree, with the reason. p_items = [{sec, k, sig}].
CREATE OR REPLACE FUNCTION public.lwb_acc_recon_mark(p_items jsonb, p_note text)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_note text := left(btrim(coalesce(p_note, '')), 300); v_n int;
BEGIN
  IF NOT public.lwb_acc_tally_user() THEN RAISE EXCEPTION 'Only Accounts or Admin can mark it checked'; END IF;
  IF length(v_note) < 3 THEN RAISE EXCEPTION 'Write what you found (at least 3 letters)'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Choose 1 to 500 rows'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) e WHERE coalesce(e->>'k', '') = '' OR coalesce(e->>'sig', '') = ''
             OR coalesce(e->>'sec', '') NOT IN ('bank','upi','neft','cheque','cdm','bankout','cash','driver','sale','purchase','ret','damage','load','delivery','stock','pallet')) THEN
    RAISE EXCEPTION 'This row cannot be marked. Refresh the page.'; END IF;
  UPDATE public.lwb_acc_recon_marks m SET undone_at = now(), undone_by = auth.uid()
  FROM jsonb_array_elements(p_items) e WHERE m.sec = e->>'sec' AND m.k = e->>'k' AND m.undone_at IS NULL;
  INSERT INTO public.lwb_acc_recon_marks(sec, k, sig, note, marked_by)
  SELECT DISTINCT ON (e->>'sec', e->>'k') e->>'sec', left(e->>'k', 200), left(e->>'sig', 200), v_note, auth.uid() FROM jsonb_array_elements(p_items) e;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_acc_recon_unmark(p_sec text, p_k text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_acc_tally_user() THEN RAISE EXCEPTION 'Only Accounts or Admin can undo it'; END IF;
  UPDATE public.lwb_acc_recon_marks SET undone_at = now(), undone_by = auth.uid() WHERE sec = p_sec AND k = p_k AND undone_at IS NULL;
  RETURN FOUND;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_acc_recon_board(date, date), public.lwb_acc_recon_mark(jsonb, text), public.lwb_acc_recon_unmark(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_acc_recon_board(date, date), public.lwb_acc_recon_mark(jsonb, text), public.lwb_acc_recon_unmark(text, text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

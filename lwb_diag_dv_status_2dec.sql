-- READ-ONLY diagnostic (2 Dec 2026), throwaway branch, never merged. Raises an error that carries counts only (no names).
DO $d$
DECLARE a text; b text; c text; e text;
BEGIN
  SELECT string_agg(st || ':' || n, ' ') INTO a FROM (
    SELECT lower(coalesce(o.status::text,'null')) st, count(*) n FROM public.orders o
    WHERE upper(btrim(split_part(coalesce(o.transportation,''),'|',1))) LIKE 'DIRECT%' GROUP BY 1 ORDER BY 1) x;
  SELECT 'dv_rows:' || (SELECT count(*) FROM public.lwb_direct_vehicle) || ' dv_pay:' || (SELECT count(*) FROM public.lwb_direct_vehicle_pay)
    || ' dv_bill:' || (SELECT count(*) FROM public.orders o JOIN public.lwb_tally_invoices t ON t.order_id=o.id WHERE upper(o.transportation) LIKE 'DIRECT%')
    || ' dv_disp:' || (SELECT count(DISTINCT d.order_id) FROM public.dispatch_assignments d JOIN public.orders o ON o.id=d.order_id WHERE upper(o.transportation) LIKE 'DIRECT%')
    || ' dv_rep:' || (SELECT count(*) FROM public.lwb_delivery_reports r JOIN public.orders o ON o.id=r.order_id WHERE upper(o.transportation) LIKE 'DIRECT%')
    || ' dv_mark:' || (SELECT count(*) FROM public.lwb_admin_order_marks m JOIN public.orders o ON o.id=m.order_id WHERE upper(o.transportation) LIKE 'DIRECT%')
    || ' dv_oldest:' || coalesce((SELECT min(o.order_date)::text FROM public.orders o WHERE upper(o.transportation) LIKE 'DIRECT%'),'-')
    INTO b;
  SELECT string_agg(st || ':' || n || '/out' || nout || '/bill' || nb || '/cash' || nc, ' ') INTO c FROM (
    SELECT lower(coalesce(o.status::text,'null')) st, count(*) n,
      count(od.order_id) nout, count(t.order_id) nb,
      count(*) FILTER (WHERE public.lwb_is_cash_sale_party(o.customer_name)) nc
    FROM public.orders o LEFT JOIN public.lwb_po_out_delivery od ON od.order_id=o.id
    LEFT JOIN public.lwb_tally_invoices t ON t.order_id=o.id
    WHERE upper(btrim(split_part(coalesce(o.transportation,''),'|',1))) LIKE 'SELF%' GROUP BY 1 ORDER BY 1) x;
  SELECT string_agg(st || ':' || n, ' ') INTO e FROM (
    SELECT lower(coalesce(o.status::text,'null')) st, count(*) n FROM public.orders o
    WHERE upper(btrim(split_part(coalesce(o.transportation,''),'|',1))) LIKE 'DIRECT%'
      AND o.order_date < (now() AT TIME ZONE 'Asia/Kolkata')::date - 2 GROUP BY 1 ORDER BY 1) x;
  RAISE EXCEPTION 'DIAG DV[%] %  OLD2D[%]  SELF[%]', a, b, e, c;
END
$d$;

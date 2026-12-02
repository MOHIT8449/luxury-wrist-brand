-- READ-ONLY diagnostic (2 Dec 2026), throwaway branch, never merged. Raises an error that carries counts only.
DO $d$
DECLARE a text; b text; c text; e text; f text;
BEGIN
  SELECT string_agg(st||':'||n,' ') INTO a FROM (SELECT lower(o.status) st, count(*) n FROM public.lwb_quick_slips s JOIN public.orders o ON o.id=s.order_id
    WHERE s.created_at > now()-interval '30 days' GROUP BY 1 ORDER BY 1) x;
  SELECT 'slip_drv_in_master:'||count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.lwb_acc_staff m WHERE m.active AND public.lwb_emp_role(m.designation)='driver'
           AND upper(btrim(m.name))=upper(btrim(s.driver_name))))||'/'||count(*)
      ||' slip_mob:'||count(s.driver_mobile)||' slip_disp:'||count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.dispatch_assignments d WHERE d.order_id=s.order_id))
      ||' slip_rep:'||count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.lwb_delivery_reports r WHERE r.order_id=s.order_id))
      ||' slip_out:'||count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.lwb_po_out_delivery r WHERE r.order_id=s.order_id))
      ||' slip_mark:'||count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.lwb_admin_order_marks r WHERE r.order_id=s.order_id AND r.kind='DELIVERED'))
      ||' distinct_drv:'||count(DISTINCT upper(btrim(s.driver_name)))
    INTO b FROM public.lwb_quick_slips s WHERE s.created_at > now()-interval '30 days';
  SELECT 'master_drivers:'||count(*)||' with_mob:'||count(*) FILTER (WHERE public.lwb_emp_phone(m.mobile)<>'')
      ||' with_login:'||count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role))='driver'
          AND public.lwb_emp_phone(to_jsonb(p)->>'mobile')=public.lwb_emp_phone(m.mobile) AND public.lwb_emp_phone(m.mobile)<>''))
    INTO c FROM public.lwb_acc_staff m WHERE m.active AND public.lwb_emp_role(m.designation)='driver';
  SELECT string_agg(lower(btrim(p.role))||(CASE WHEN p.active THEN '' ELSE '(off)' END),',') INTO e FROM public.user_profiles p WHERE p.full_name ILIKE '%harsh%';
  SELECT string_agg(lower(btrim(p.role))||':'||count,' ') INTO f FROM (SELECT p.role, count(*)::text count FROM public.user_profiles p WHERE p.active GROUP BY 1) p;
  RAISE EXCEPTION 'DIAG SLIP30[%] % | % | harsh_roles[%] | roles[%]', a, b, c, e, f;
END
$d$;

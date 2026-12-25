-- Vehicle Return access fix (Mohit, 25 Dec 2026): the page said "Only Admin or the Cashier can open Vehicle Return"
-- to the cashier. The page now asks the database who may open it (lwb_vret_staff), instead of the menu ticks the
-- browser had saved, and the Sales Head who holds the cash box today (Cash handover, Received) counts as the Cashier,
-- the same way the Cashier page already treats him (lwb_acc_duty_cashier, lwb_acc_cashier_admin_safe_setup.sql).
CREATE OR REPLACE FUNCTION public.lwb_vret_staff()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN lower(btrim(p.role)) = 'admin' THEN 'admin' ELSE 'cashier' END
  FROM public.user_profiles p
  WHERE p.id = auth.uid() AND p.active = true
    AND (lower(btrim(p.role)) IN ('admin','cashier')
         OR EXISTS (SELECT 1 FROM public.lwb_user_page_access a WHERE a.user_id = p.id
                    AND a.extra && ARRAY['accounts-dashboard.html#cash','vehicle-return.html']::text[])
         OR public.lwb_acc_duty_cashier(p.id))
$fn$;
REVOKE ALL ON FUNCTION public.lwb_vret_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_vret_staff() TO authenticated;

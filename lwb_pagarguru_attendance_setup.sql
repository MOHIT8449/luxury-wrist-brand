-- LUXURY WRIST BRAND ERP — PAGARGURU ATTENDANCE + SALARY FROM PRESENT DAYS
--
-- Mohit (11 Dec 2026): PagarGuru (attendance app, account LUXURY GROUP, Pro, free "API Core" plan)
-- connected to the ERP. Edge Function lwb-pagarguru-sync (secret PAGARGURU_API_KEY) pulls
--   * employees  -> lwb_pg_employee   (daily 10:45 AM IST, pg_cron lwb-pg-employees)
--   * attendance -> lwb_pg_attendance (yesterday + today, 11 AM / 3 PM / 9 PM IST, pg_cron lwb-pg-attendance)
-- New page attendance.html (Accounts / Admin): month of every staff (Present / Half / Absent / Off),
-- today's in / out, and "Fill salary from attendance" -> Staff ledger salary of the month.
--
-- Staff <-> PagarGuru employee: lwb_acc_staff.pg_code if set, else same 10-digit mobile, else same name.
-- Paid days = Present + Over Time + Weekly Off + Holiday + ½ Half Day.
-- Salary = monthly salary ÷ days in the month × paid days (current month: days till today).
-- Runs by itself when merged to main. Safe to run again. Nothing is dropped or deleted.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_pg_employee (
  employee_code text PRIMARY KEY,
  employee_name text, mobile text, designation text, branch text, department text,
  joining_date text, active text, raw jsonb, synced_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.lwb_pg_attendance (
  empl_code text NOT NULL, att_date date NOT NULL,
  day_type text, status text, status2 text,
  in_time timestamp, out_time timestamp, work_hours numeric,
  pg_added_at timestamp, raw jsonb, synced_at timestamptz DEFAULT now(),
  PRIMARY KEY (empl_code, att_date)
);
CREATE TABLE IF NOT EXISTS public.lwb_pg_sync_log (
  id bigserial PRIMARY KEY, ran_at timestamptz DEFAULT now(),
  action text, ok boolean, message text, rows_count int
);
ALTER TABLE public.lwb_pg_employee ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_pg_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lwb_pg_sync_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_pg_employee, public.lwb_pg_attendance, public.lwb_pg_sync_log FROM PUBLIC, anon, authenticated;

-- Manual link (when the mobile in PagarGuru is different)
ALTER TABLE public.lwb_acc_staff ADD COLUMN IF NOT EXISTS pg_code text;

-- PagarGuru employee code of a staff: manual link first, else an active PagarGuru employee with the
-- same mobile (last 10 digits), else one with the same name (spaces / case ignored).
CREATE OR REPLACE FUNCTION public.lwb_pg_code_of(p_staff bigint)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce(nullif(btrim(s.pg_code),''),
    (SELECT e.employee_code FROM public.lwb_pg_employee e
      WHERE e.active = 'Yes' AND length(regexp_replace(coalesce(s.mobile,''),'\D','','g')) >= 10
        AND right(regexp_replace(coalesce(e.mobile,''),'\D','','g'),10) = right(regexp_replace(s.mobile,'\D','','g'),10)
      ORDER BY e.employee_code LIMIT 1),
    (SELECT e.employee_code FROM public.lwb_pg_employee e
      WHERE e.active = 'Yes' AND lower(regexp_replace(coalesce(e.employee_name,''),'\s+','','g')) = lower(regexp_replace(s.name,'\s+','','g'))
      ORDER BY e.employee_code LIMIT 1))
  FROM public.lwb_acc_staff s WHERE s.id = p_staff;
$fn$;

-- Month view for attendance.html
CREATE OR REPLACE FUNCTION public.lwb_pg_month(p_month date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_today date := public.lwb_acc_today();
  v_m date := date_trunc('month', coalesce(p_month, v_today))::date;
  v_end date := (v_m + interval '1 month - 1 day')::date;
  v_dim int := extract(day FROM (v_m + interval '1 month - 1 day'))::int;
  v_upto date; v_cnt int;
BEGIN
  IF NOT public.lwb_acc_user() THEN RAISE EXCEPTION 'Accounts or Admin only'; END IF;
  v_upto := least(v_end, v_today);
  v_cnt := greatest(0, (v_upto - v_m) + 1);
  RETURN jsonb_build_object(
    'month', v_m, 'days_in_month', v_dim, 'upto', v_upto, 'days_counted', v_cnt, 'today', v_today,
    'last_sync', (SELECT max(l.ran_at) FROM public.lwb_pg_sync_log l WHERE l.action = 'attendance' AND l.ok),
    'last_error', (SELECT l.message FROM public.lwb_pg_sync_log l WHERE NOT l.ok ORDER BY l.id DESC LIMIT 1),
    'pg_count', (SELECT count(*) FROM public.lwb_pg_employee e WHERE e.active = 'Yes'),
    'rows', coalesce((
      SELECT jsonb_agg(r ORDER BY (r->>'code') IS NULL, r->>'emp_code', r->>'name') FROM (
        SELECT jsonb_build_object(
          'id', s.id, 'emp_code', s.emp_code, 'name', s.name, 'designation', s.designation, 'mobile', s.mobile,
          'monthly_salary', s.monthly_salary, 'code', c.code, 'manual', nullif(btrim(s.pg_code),'') IS NOT NULL,
          'pg_name', (SELECT e.employee_name FROM public.lwb_pg_employee e WHERE e.employee_code = c.code),
          'p', a.p, 'h', a.h, 'a', a.a, 'ot', a.ot, 'wo', a.wo, 'hol', a.hol, 'marked', a.n,
          'paid_days', a.p + a.ot + a.wo + a.hol + 0.5 * a.h,
          'calc_salary', CASE WHEN c.code IS NULL OR a.n = 0 THEN NULL
                              ELSE round(s.monthly_salary / v_dim * (a.p + a.ot + a.wo + a.hol + 0.5 * a.h)) END,
          'saved_salary', (SELECT x.amount FROM public.lwb_acc_staff_salary x WHERE x.staff_id = s.id AND x.month = v_m),
          'today', (SELECT jsonb_build_object('status', t.status, 'status2', t.status2, 'in', t.in_time, 'out', t.out_time, 'hours', t.work_hours)
                      FROM public.lwb_pg_attendance t WHERE t.empl_code = c.code AND t.att_date = v_upto),
          'days', coalesce((SELECT jsonb_object_agg(extract(day FROM t.att_date)::int,
                      CASE lower(t.status) WHEN 'present' THEN 'P' WHEN 'absent' THEN 'A' WHEN 'half day' THEN 'H'
                        WHEN 'over time' THEN 'OT' WHEN 'overtime' THEN 'OT' WHEN 'holiday' THEN 'HO'
                        ELSE CASE WHEN lower(t.status) LIKE 'weekly off%' THEN 'WO' ELSE left(coalesce(t.status,'?'),3) END END)
                    FROM public.lwb_pg_attendance t WHERE t.empl_code = c.code AND t.att_date BETWEEN v_m AND v_upto), '{}'::jsonb)
        ) r
        FROM public.lwb_acc_staff s
        CROSS JOIN LATERAL (SELECT public.lwb_pg_code_of(s.id) AS code) c
        CROSS JOIN LATERAL (
          SELECT count(*) FILTER (WHERE lower(t.status) = 'present') AS p,
                 count(*) FILTER (WHERE lower(t.status) = 'half day') AS h,
                 count(*) FILTER (WHERE lower(t.status) = 'absent') AS a,
                 count(*) FILTER (WHERE lower(t.status) IN ('over time','overtime')) AS ot,
                 count(*) FILTER (WHERE lower(t.status) LIKE 'weekly off%') AS wo,
                 count(*) FILTER (WHERE lower(t.status) = 'holiday') AS hol,
                 count(*) AS n
          FROM public.lwb_pg_attendance t WHERE t.empl_code = c.code AND t.att_date BETWEEN v_m AND v_upto) a
        WHERE s.active AND NOT coalesce(s.third_party, false)) q(r)), '[]'::jsonb),
    -- PagarGuru employees no staff is linked to
    'unlinked', coalesce((
      SELECT jsonb_agg(jsonb_build_object('code', e.employee_code, 'name', e.employee_name, 'mobile', e.mobile) ORDER BY e.employee_name)
      FROM public.lwb_pg_employee e
      WHERE e.active = 'Yes' AND NOT EXISTS (SELECT 1 FROM public.lwb_acc_staff s WHERE s.active AND public.lwb_pg_code_of(s.id) = e.employee_code)), '[]'::jsonb)
  );
END;
$fn$;

-- Link a staff to a PagarGuru employee code by hand (blank = back to "same mobile").
CREATE OR REPLACE FUNCTION public.lwb_pg_link(p_staff bigint, p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_code text := nullif(btrim(coalesce(p_code,'')),'');
BEGIN
  IF NOT public.lwb_acc_user() THEN RAISE EXCEPTION 'Accounts or Admin only'; END IF;
  IF v_code IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_pg_employee e WHERE e.employee_code = v_code) THEN
    RAISE EXCEPTION 'PagarGuru employee not found';
  END IF;
  UPDATE public.lwb_acc_staff SET pg_code = v_code WHERE id = p_staff;
  IF NOT FOUND THEN RAISE EXCEPTION 'Staff not found'; END IF;
  RETURN true;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_pg_code_of(bigint), public.lwb_pg_month(date), public.lwb_pg_link(bigint,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_pg_month(date), public.lwb_pg_link(bigint,text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'pagarguru month view' AS item, (to_regprocedure('public.lwb_pg_month(date)') IS NOT NULL)::text AS ok
UNION ALL SELECT 'staff pg_code', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'lwb_acc_staff' AND column_name = 'pg_code')::text;

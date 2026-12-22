-- LUXURY WRIST BRAND ERP — PAN IS A MUST, OR A REASON (22 Dec 2026, Mohit)
--
-- Mohit (voice): a party refuses to give its PAN card, but we still want to work with it. PAN stays
-- mandatory; there must be a temporary way: write the reason ("party is not giving PAN card") and go on.
--   * Party Owner + GST / PAN: a party is done when the owner name is checked AND it has a GSTIN / PAN,
--     or a reason why there is none. Until 22 Dec the task closed with the owner name only (PAN optional).
--   * The reason is kept with who and when. It ends by itself when the PAN / GSTIN is saved anywhere.
--   * Admin / Sales Head can ask again: the reason ends, the party is pending again, its salesman gets a bell.
--   * Other bill names (kachcha) of a group party: PAN or a reason, same as above.
--   * The cash sale party needs no PAN here.
-- PO entry was never stopped by a missing PAN and is not changed.
--
-- Written: lwb_party_pan_reasons (new), lwb_tally_party_map.pan_reason*, lwb_party_owner_fills,
-- lwb_customer_master.contact_person, lwb_tasks, lwb_task_updates, erp_notifications.
-- No order, stock, bill, ledger or Tally data. Runs by itself when merged to main. Safe to run again.
-- Run it again after a re-run of lwb_party_owner_pan_task_setup.sql.

BEGIN;
SET LOCAL lock_timeout = '20s';

CREATE TABLE IF NOT EXISTS public.lwb_party_pan_reasons (
  id bigserial PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES public.lwb_customer_master(id) ON DELETE CASCADE,
  reason text NOT NULL,
  by_user uuid DEFAULT auth.uid(),
  by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_by uuid,
  ended_why text   -- GIVEN = PAN / GSTIN saved, ASKED = asked again, CHANGED = new reason
);
CREATE UNIQUE INDEX IF NOT EXISTS lwb_party_pan_reasons_open_uq ON public.lwb_party_pan_reasons(customer_id) WHERE ended_at IS NULL;
ALTER TABLE public.lwb_party_pan_reasons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_party_pan_reasons FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_party_pan_reasons_id_seq FROM PUBLIC, anon, authenticated;

DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
       AND table_name = 'lwb_tally_party_map' AND column_name = 'pan_reason') THEN
    ALTER TABLE public.lwb_tally_party_map ADD COLUMN pan_reason text, ADD COLUMN pan_reason_by uuid,
      ADD COLUMN pan_reason_by_name text, ADD COLUMN pan_reason_at timestamptz;
  END IF;
END $do$;

-- Pending = owner name not checked, or no GST / PAN and no reason. (Same columns as before.)
CREATE OR REPLACE FUNCTION public.lwb_party_owner_base()
RETURNS TABLE(customer_id uuid, customer_code text, customer_name text, city text, contact_person text,
  pan text, gstin text, mobile text, owner_id uuid, owner_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT m.id, m.customer_code::text, m.customer_name::text, m.city::text, m.contact_person::text,
    m.pan::text, m.gstin::text, m.mobile::text,
    CASE WHEN p.id IS NOT NULL THEN a.salesman_id END,
    CASE WHEN p.id IS NOT NULL THEN coalesce(nullif(btrim(p.full_name),''), 'Salesman') END
  FROM public.lwb_customer_master m
  LEFT JOIN public.lwb_party_salesman a ON a.customer_id = m.id
  LEFT JOIN public.user_profiles p ON p.id = a.salesman_id AND p.active = true
    AND lower(btrim(p.role)) IN ('sales','salesman')
  WHERE coalesce(m.is_active, true) AND (to_jsonb(m)->>'merged_into') IS NULL
    AND (NOT EXISTS (SELECT 1 FROM public.lwb_party_owner_fills f WHERE f.customer_id = m.id)
      OR (m.tax_reg IS NULL AND coalesce((to_jsonb(m)->>'is_cash_sale')::boolean, false) = false
        AND NOT EXISTS (SELECT 1 FROM public.lwb_party_pan_reasons r WHERE r.customer_id = m.id AND r.ended_at IS NULL)));
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_owner_base() FROM PUBLIC, anon, authenticated;

-- Owner name only: allowed when the party already has a GST / PAN or a reason.
CREATE OR REPLACE FUNCTION public.lwb_party_owner_set(p_customer_id uuid, p_name text, p_pan text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_name text := upper(regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g'));
  v_pan text := nullif(upper(regexp_replace(coalesce(p_pan,''), '\s', '', 'g')), '');
  v_by text;
  m record;
BEGIN
  IF v_role NOT IN ('admin','manager','sales','salesman') THEN RAISE EXCEPTION 'Only Admin, Sales Head or Salesman can fill party owner name'; END IF;
  IF length(v_name) < 2 OR v_name !~ '[A-Z]' OR length(v_name) > 100 THEN RAISE EXCEPTION 'Enter the owner name (at least 2 letters)'; END IF;
  IF v_pan IS NOT NULL AND v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' THEN RAISE EXCEPTION 'PAN format must be 5 letters + 4 numbers + 1 letter (e.g. ABCDE1234F)'; END IF;
  SELECT c.id, c.customer_name, c.contact_person, c.pan, c.tax_reg INTO m FROM public.lwb_customer_master c WHERE c.id = p_customer_id FOR UPDATE;
  IF m.id IS NULL THEN RAISE EXCEPTION 'Party not found'; END IF;
  IF v_role IN ('sales','salesman') AND NOT EXISTS (SELECT 1 FROM public.lwb_party_salesman a
       WHERE a.customer_id = m.id AND a.salesman_id = auth.uid()) THEN
    RAISE EXCEPTION 'Party not found in your list';
  END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_party_owner_fills f WHERE f.customer_id = m.id) THEN
    RAISE EXCEPTION 'Owner name of % is already saved. Change it in Party Master.', m.customer_name;
  END IF;
  -- PAN / GST is a must; a party that does not give it is saved with a reason (lwb_party_pan_reason_set).
  IF v_pan IS NULL AND m.tax_reg IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.lwb_party_pan_reasons r WHERE r.customer_id = m.id AND r.ended_at IS NULL) THEN
    RAISE EXCEPTION 'GST or PAN is a must. If the party is not giving it, press No PAN and choose the reason. (Refresh the page if you do not see No PAN.)';
  END IF;
  SELECT coalesce(nullif(btrim(x.full_name),''), 'Staff') INTO v_by FROM public.user_profiles x WHERE x.id = auth.uid();
  UPDATE public.lwb_customer_master SET contact_person = v_name, pan = coalesce(v_pan, pan) WHERE id = m.id;
  INSERT INTO public.lwb_party_owner_fills(customer_id, old_name, owner_name, old_pan, pan, filled_by, filled_by_name)
  VALUES (m.id, nullif(btrim(coalesce(m.contact_person,'')),''), v_name, nullif(btrim(coalesce(m.pan,'')),''), v_pan, auth.uid(), v_by);
  BEGIN
    PERFORM public.lwb_party_owner_tasks_close();
  EXCEPTION WHEN others THEN NULL;  -- never stop a save because of a task
  END;
  RETURN jsonb_build_object('customer_id', m.id, 'name', v_name, 'pan', coalesce(v_pan, m.pan),
    'pending', public.lwb_party_owner_pending_for(auth.uid()));
END;
$fn$;

-- Progress: a party still pending is not counted as done.
CREATE OR REPLACE FUNCTION public.lwb_party_owner_progress()
RETURNS TABLE(person_id uuid, person_name text, role_label text, pending integer, filled integer,
  filled_today integer, task_id bigint, task_status text, task_due date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_today date := public.lwb_task_today();
BEGIN
  IF public.lwb_task_my_role() NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Admin or Sales Head required'; END IF;
  RETURN QUERY
  WITH b AS (SELECT * FROM public.lwb_party_owner_base()),
  ppl AS (
    SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'Staff') AS name, lower(btrim(p.role)) AS role
    FROM public.user_profiles p
    WHERE p.active = true AND (lower(btrim(p.role)) = 'manager'
      OR EXISTS (SELECT 1 FROM b WHERE b.owner_id = p.id)
      OR EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.auto_key = 'PARTY_OWNER_PAN' AND t.assigned_to = p.id)
      OR EXISTS (SELECT 1 FROM public.lwb_party_owner_fills f WHERE f.filled_by = p.id))
  ), tk AS (
    SELECT DISTINCT ON (t.assigned_to) t.assigned_to, t.id, t.status, t.due_date FROM public.lwb_tasks t
    WHERE t.auto_key = 'PARTY_OWNER_PAN' ORDER BY t.assigned_to, (t.status IN ('OPEN','IN_PROGRESS')) DESC, t.id DESC
  )
  SELECT x.id, x.name, public.lwb_task_role_label(x.role),
    CASE WHEN x.role = 'manager' THEN (SELECT count(*)::int FROM b WHERE b.owner_id IS NULL)
      ELSE (SELECT count(*)::int FROM b WHERE b.owner_id = x.id) END,
    (SELECT count(*)::int FROM public.lwb_party_owner_fills f WHERE f.filled_by = x.id
       AND NOT EXISTS (SELECT 1 FROM b WHERE b.customer_id = f.customer_id)),
    (SELECT count(*)::int FROM public.lwb_party_owner_fills f WHERE f.filled_by = x.id
       AND NOT EXISTS (SELECT 1 FROM b WHERE b.customer_id = f.customer_id)
       AND (f.filled_at AT TIME ZONE 'Asia/Kolkata')::date = v_today),
    tk.id, tk.status, tk.due_date
  FROM ppl x LEFT JOIN tk ON tk.assigned_to = x.id
  ORDER BY public.lwb_task_rank(x.role), 4 DESC, 2;
END;
$fn$;

-- PAN / GSTIN saved on any page: the reason ends, and the tasks whose list is empty close.
CREATE OR REPLACE FUNCTION public.lwb_party_pan_given()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.tax_reg IS NOT NULL AND OLD.tax_reg IS NULL THEN
    UPDATE public.lwb_party_pan_reasons SET ended_at = now(), ended_by = auth.uid(), ended_why = 'GIVEN'
    WHERE customer_id = NEW.id AND ended_at IS NULL;
    BEGIN
      PERFORM public.lwb_party_owner_tasks_close();
    EXCEPTION WHEN others THEN NULL;  -- never stop a save because of a task
    END;
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_pan_given() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_lwb_party_pan_given ON public.lwb_customer_master;
CREATE TRIGGER trg_lwb_party_pan_given AFTER UPDATE OF gstin, pan, tax_reg ON public.lwb_customer_master
  FOR EACH ROW EXECUTE FUNCTION public.lwb_party_pan_given();

-- Reasons in force that I can see (tally_key NULL = the party itself, else its other bill name).
CREATE OR REPLACE FUNCTION public.lwb_party_pan_reasons_list()
RETURNS TABLE(customer_id uuid, tally_key text, reason text, by_name text, given_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_task_my_role();
BEGIN
  IF v_role NOT IN ('admin','manager','sales','salesman') THEN RAISE EXCEPTION 'Only Admin, Sales Head or Salesman can see this list'; END IF;
  RETURN QUERY
  SELECT x.* FROM (
    SELECT r.customer_id AS cid, NULL::text, r.reason, r.by_name, r.created_at
    FROM public.lwb_party_pan_reasons r WHERE r.ended_at IS NULL
    UNION ALL
    SELECT b.customer_id, b.tally_key, t.pan_reason, t.pan_reason_by_name, t.pan_reason_at
    FROM public.lwb_party_bill_names_base() b JOIN public.lwb_tally_party_map t ON t.tally_key = b.tally_key
    WHERE b.pan IS NULL AND t.pan_reason IS NOT NULL
  ) x
  WHERE v_role IN ('admin','manager')
     OR EXISTS (SELECT 1 FROM public.lwb_party_salesman a WHERE a.customer_id = x.cid AND a.salesman_id = auth.uid());
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Save the reason. p_name = owner name (a must while it is pending). p_bill_name = other bill name
-- of a group party. Salesman: only his own parties. No approval; Admin / Sales Head see the list.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_party_pan_reason_set(p_customer_id uuid, p_reason text, p_name text DEFAULT NULL, p_bill_name text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_reason text := regexp_replace(btrim(coalesce(p_reason,'')), '\s+', ' ', 'g');
  v_name text := nullif(upper(regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g')), '');
  v_key text;
  v_by text;
  v_new boolean;
  m record;
BEGIN
  IF v_role NOT IN ('admin','manager','sales','salesman') THEN RAISE EXCEPTION 'Only Admin, Sales Head or Salesman can save the reason'; END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 200 THEN RAISE EXCEPTION 'Write why there is no PAN (5 to 200 letters)'; END IF;
  SELECT c.id, c.customer_name, c.contact_person, c.pan, c.tax_reg INTO m
  FROM public.lwb_customer_master c WHERE c.id = p_customer_id FOR UPDATE;
  IF m.id IS NULL THEN RAISE EXCEPTION 'Party not found'; END IF;
  IF v_role IN ('sales','salesman') AND NOT EXISTS (SELECT 1 FROM public.lwb_party_salesman a
       WHERE a.customer_id = m.id AND a.salesman_id = auth.uid()) THEN
    RAISE EXCEPTION 'Party not found in your list';
  END IF;
  SELECT coalesce(nullif(btrim(x.full_name),''), 'Staff') INTO v_by FROM public.user_profiles x WHERE x.id = auth.uid();

  IF nullif(btrim(coalesce(p_bill_name,'')),'') IS NOT NULL THEN
    SELECT b.tally_key INTO v_key FROM public.lwb_party_bill_names_base() b
    WHERE b.customer_id = m.id AND b.tally_key = public.lwb_party_key(p_bill_name) AND b.pan IS NULL;
    IF v_key IS NULL THEN RAISE EXCEPTION '% is not a bill name of % without PAN', p_bill_name, m.customer_name; END IF;
    UPDATE public.lwb_tally_party_map SET pan_reason = v_reason, pan_reason_by = auth.uid(), pan_reason_by_name = v_by,
      pan_reason_at = now() WHERE tally_key = v_key;
    RETURN jsonb_build_object('customer_id', m.id, 'tally_key', v_key, 'reason', v_reason, 'by_name', v_by, 'given_at', now());
  END IF;

  IF m.tax_reg IS NOT NULL THEN RAISE EXCEPTION '% already has its % saved. No reason is needed.', m.customer_name, m.tax_reg; END IF;
  v_new := NOT EXISTS (SELECT 1 FROM public.lwb_party_owner_fills f WHERE f.customer_id = m.id);
  IF v_new AND (v_name IS NULL OR length(v_name) < 2 OR v_name !~ '[A-Z]' OR length(v_name) > 100) THEN
    RAISE EXCEPTION 'Enter the owner name (at least 2 letters)';
  END IF;
  UPDATE public.lwb_party_pan_reasons SET ended_at = now(), ended_by = auth.uid(), ended_why = 'CHANGED'
  WHERE customer_id = m.id AND ended_at IS NULL;
  INSERT INTO public.lwb_party_pan_reasons(customer_id, reason, by_user, by_name) VALUES (m.id, v_reason, auth.uid(), v_by);
  IF v_new THEN
    UPDATE public.lwb_customer_master SET contact_person = v_name WHERE id = m.id;
    INSERT INTO public.lwb_party_owner_fills(customer_id, old_name, owner_name, old_pan, pan, filled_by, filled_by_name)
    VALUES (m.id, nullif(btrim(coalesce(m.contact_person,'')),''), v_name, nullif(btrim(coalesce(m.pan,'')),''), NULL, auth.uid(), v_by);
  END IF;
  BEGIN
    PERFORM public.lwb_party_owner_tasks_close();
  EXCEPTION WHEN others THEN NULL;  -- never stop a save because of a task
  END;
  RETURN jsonb_build_object('customer_id', m.id, 'reason', v_reason, 'by_name', v_by, 'given_at', now());
END;
$fn$;

-- Ask again (Admin / Sales Head): the reason ends, the PAN is pending again, the salesman gets a bell.
CREATE OR REPLACE FUNCTION public.lwb_party_pan_ask_again(p_customer_id uuid, p_bill_name text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_party text; v_n integer;
BEGIN
  IF public.lwb_task_my_role() NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Admin or Sales Head required'; END IF;
  SELECT c.customer_name INTO v_party FROM public.lwb_customer_master c WHERE c.id = p_customer_id;
  IF nullif(btrim(coalesce(p_bill_name,'')),'') IS NOT NULL THEN
    UPDATE public.lwb_tally_party_map t SET pan_reason = NULL, pan_reason_by = NULL, pan_reason_by_name = NULL, pan_reason_at = NULL
    FROM public.lwb_party_bill_names_base() b
    WHERE b.customer_id = p_customer_id AND b.tally_key = public.lwb_party_key(p_bill_name)
      AND t.tally_key = b.tally_key AND t.pan_reason IS NOT NULL;
    v_party := btrim(p_bill_name) || ' (bill name of ' || v_party || ')';
  ELSE
    UPDATE public.lwb_party_pan_reasons SET ended_at = now(), ended_by = auth.uid(), ended_why = 'ASKED'
    WHERE customer_id = p_customer_id AND ended_at IS NULL;
  END IF;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RAISE EXCEPTION 'No reason is saved now. Press Refresh.'; END IF;
  PERFORM public.lwb_task_notify((SELECT a.salesman_id FROM public.lwb_party_salesman a WHERE a.customer_id = p_customer_id),
    'Ask for the PAN card again: ' || v_party,
    v_party || ' · Ask the party for its PAN / GST number again and save it in Party Owner + GST / PAN.', 'PARTY_PAN_ASK');
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_party_pan_reasons_list(), public.lwb_party_pan_reason_set(uuid,text,text,text),
  public.lwb_party_pan_ask_again(uuid,text), public.lwb_party_owner_set(uuid,text,text), public.lwb_party_owner_progress() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_pan_reasons_list(), public.lwb_party_pan_reason_set(uuid,text,text,text),
  public.lwb_party_pan_ask_again(uuid,text), public.lwb_party_owner_set(uuid,text,text), public.lwb_party_owner_progress() TO authenticated;

-- Wording of the task: PAN is no longer optional (new tasks and the ones open now).
DO $do$
DECLARE d text := pg_get_functiondef('public.lwb_party_owner_tasks_give(date)'::regprocedure);
BEGIN
  d := replace(d, 'PAN if you have it (optional), press Save.', 'GST or PAN (must), press Save. Party not giving PAN: press No PAN and choose the reason.');
  d := replace(d, 'PAN card no. is optional.', 'GST / PAN (or a reason) is a must.');
  EXECUTE d;
END $do$;
UPDATE public.lwb_tasks SET details = replace(replace(details,
  'PAN if you have it (optional), press Save.', 'GST or PAN (must), press Save. Party not giving PAN: press No PAN and choose the reason.'),
  'PAN card no. is optional.', 'GST / PAN (or a reason) is a must.')
WHERE auto_key = 'PARTY_OWNER_PAN' AND status IN ('OPEN','IN_PROGRESS') AND details LIKE '%optional%';

COMMIT;

NOTIFY pgrst, 'reload schema';

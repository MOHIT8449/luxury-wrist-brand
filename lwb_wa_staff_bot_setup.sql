-- LUXURY WRIST BRAND ERP — STAFF WHATSAPP MENU (SBI-style) on 99926 99905 (Mohit, 16 Dec 2026)
--
-- Staff send "Hi" to the business WhatsApp number. The Edge Function lwb-wa-order sees that the
-- sender's number is an ERP Login Mobile and runs the staff menu instead of the customer order chat.
--   * First time: a 6-digit code is sent with the approved lwb_login_otp template; the staff member
--     types it back. Only then is the number "verified" (lwb_wa_staff).
--   * Every message checks again that the ERP user is active and the Login Mobile is still this
--     number, so a changed mobile / blocked user stops at once.
--   * Reports run AS that ERP user (auth.uid() = the user), with the same scope as the website:
--     Admin / Sales Head / Accounts see their normal data, a Salesman only his own orders / parties.
-- Only the Edge Function (service_role) can call these functions. Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_wa_staff (
  mobile       text PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  verified_at  timestamptz,
  code_hash    text,
  code_sent_at timestamptz,
  code_tries   int NOT NULL DEFAULT 0,
  send_window  timestamptz,
  send_count   int NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_wa_staff ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_wa_staff FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.lwb_wa_staff TO service_role;

-- Admin can see who linked WhatsApp (read only).
DROP POLICY IF EXISTS lwb_wa_staff_admin_read ON public.lwb_wa_staff;
CREATE POLICY lwb_wa_staff_admin_read ON public.lwb_wa_staff FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active AND lower(btrim(p.role)) = 'admin'));
GRANT SELECT ON public.lwb_wa_staff TO authenticated;

-- ---------------------------------------------------------------------------
-- Who is this WhatsApp number? (exactly one active ERP user with this Login Mobile)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_wa_staff_who(p_mobile text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  m text := right(regexp_replace(coalesce(p_mobile,''), '\D', '', 'g'), 10);
  n int; u record; s record;
BEGIN
  IF m !~ '^[6-9][0-9]{9}$' THEN RETURN jsonb_build_object('staff', false); END IF;
  SELECT count(*) INTO n FROM public.user_profiles p
   WHERE p.active IS TRUE AND right(regexp_replace(coalesce(p.mobile,''), '\D', '', 'g'), 10) = m;
  IF n <> 1 THEN RETURN jsonb_build_object('staff', false, 'many', n > 1); END IF;
  SELECT p.id, p.full_name, lower(btrim(p.role)) AS role INTO u FROM public.user_profiles p
   WHERE p.active IS TRUE AND right(regexp_replace(coalesce(p.mobile,''), '\D', '', 'g'), 10) = m;
  SELECT * INTO s FROM public.lwb_wa_staff w WHERE w.mobile = m;
  RETURN jsonb_build_object('staff', true, 'user_id', u.id, 'name', coalesce(nullif(btrim(u.full_name),''), 'Staff'),
    'role', u.role,
    -- verified only for the same user (a number moved to another person must verify again)
    'verified', s.mobile IS NOT NULL AND s.user_id = u.id AND s.verified_at IS NOT NULL);
END;
$fn$;

-- New 6-digit code for the first-time check. Returns {code} or {error}. Max 5 codes / hour.
CREATE OR REPLACE FUNCTION public.lwb_wa_staff_new_code(p_mobile text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  w jsonb := public.lwb_wa_staff_who(p_mobile);
  m text := right(regexp_replace(coalesce(p_mobile,''), '\D', '', 'g'), 10);
  code text := lpad((floor(random() * 1000000))::int::text, 6, '0');
  s record;
BEGIN
  IF NOT coalesce((w->>'staff')::boolean, false) THEN RETURN jsonb_build_object('error', 'not_staff'); END IF;
  SELECT * INTO s FROM public.lwb_wa_staff x WHERE x.mobile = m;
  IF s.mobile IS NOT NULL AND s.send_window > now() - interval '1 hour' AND s.send_count >= 5 THEN
    RETURN jsonb_build_object('error', 'too_many');
  END IF;
  INSERT INTO public.lwb_wa_staff AS t (mobile, user_id, verified_at, code_hash, code_sent_at, code_tries, send_window, send_count)
  VALUES (m, (w->>'user_id')::uuid, NULL, encode(extensions.digest('wa:' || m || ':' || code, 'sha256'), 'hex'), now(), 0, now(), 1)
  ON CONFLICT (mobile) DO UPDATE SET
    user_id = EXCLUDED.user_id, verified_at = NULL, code_hash = EXCLUDED.code_hash, code_sent_at = now(), code_tries = 0,
    send_window = CASE WHEN t.send_window > now() - interval '1 hour' THEN t.send_window ELSE now() END,
    send_count = CASE WHEN t.send_window > now() - interval '1 hour' THEN t.send_count + 1 ELSE 1 END;
  RETURN jsonb_build_object('code', code);
END;
$fn$;

-- Check the typed code: 10 minutes, 5 tries. Returns {ok} or {error}.
CREATE OR REPLACE FUNCTION public.lwb_wa_staff_check_code(p_mobile text, p_code text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  m text := right(regexp_replace(coalesce(p_mobile,''), '\D', '', 'g'), 10);
  c text := regexp_replace(coalesce(p_code,''), '\D', '', 'g');
  s record;
BEGIN
  SELECT * INTO s FROM public.lwb_wa_staff x WHERE x.mobile = m FOR UPDATE;
  IF s.mobile IS NULL OR s.code_hash IS NULL THEN RETURN jsonb_build_object('error', 'no_code'); END IF;
  IF s.code_sent_at < now() - interval '10 minutes' OR s.code_tries >= 5 THEN RETURN jsonb_build_object('error', 'expired'); END IF;
  IF encode(extensions.digest('wa:' || m || ':' || c, 'sha256'), 'hex') <> s.code_hash THEN
    UPDATE public.lwb_wa_staff SET code_tries = code_tries + 1 WHERE mobile = m;
    RETURN jsonb_build_object('error', 'wrong', 'left', greatest(0, 4 - s.code_tries));
  END IF;
  UPDATE public.lwb_wa_staff SET verified_at = now(), code_hash = NULL, code_tries = 0, last_used_at = now() WHERE mobile = m;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- "Logout" from the WhatsApp menu.
CREATE OR REPLACE FUNCTION public.lwb_wa_staff_logout(p_mobile text)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
  DELETE FROM public.lwb_wa_staff WHERE mobile = right(regexp_replace(coalesce(p_mobile,''), '\D', '', 'g'), 10);
$fn$;

-- ---------------------------------------------------------------------------
-- Orders this user may see (run while acting as the user).
-- Website rules (brand scope, Admin-private POs); a Salesman only his own orders and parties.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_wa_my_orders()
RETURNS SETOF public.orders LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  uid uuid := auth.uid();
  r text; nm text;
BEGIN
  SELECT lower(btrim(p.role)), upper(btrim(coalesce(p.full_name,''))) INTO r, nm
    FROM public.user_profiles p WHERE p.id = uid AND p.active IS TRUE;
  IF r IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT o.* FROM public.orders o
  WHERE (NOT (SELECT public.lwb_admin_po_blind()) OR o.created_by IS NULL
         OR NOT (o.created_by = ANY ((SELECT public.lwb_admin_po_makers())::uuid[])))
    AND ((SELECT public.lwb_my_companies()) IS NULL OR public.lwb_order_company_ok(o.id, o.created_by))
    AND (r NOT IN ('sales','salesman')
         OR o.created_by = uid
         OR (nm <> '' AND upper(btrim(coalesce(o.sales_person,''))) = nm)
         OR ((SELECT public.lwb_is_field_salesman()) AND public.lwb_party_name_visible(o.customer_name)));
END;
$fn$;

-- ---------------------------------------------------------------------------
-- One report for the WhatsApp menu, run as the ERP user.
--   p_kind: summary | orders | pending | delivered | outstanding | payments | cash
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_wa_staff_report(p_user uuid, p_kind text, p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  today date := timezone('Asia/Kolkata', now())::date;
  d1 date := coalesce(p_from, today);
  d2 date := coalesce(p_to, p_from, today);
  k text := lower(btrim(coalesce(p_kind,'')));
  r text; nm text; is_sales boolean;
  out jsonb := '{}'::jsonb;
  a jsonb;
BEGIN
  SELECT lower(btrim(p.role)), p.full_name INTO r, nm FROM public.user_profiles p WHERE p.id = p_user AND p.active IS TRUE;
  IF r IS NULL THEN RAISE EXCEPTION 'ERP user is not active'; END IF;
  IF r NOT IN ('admin','manager','accounts','cashier','sales','salesman','warehouse') THEN
    RETURN jsonb_build_object('error', 'role');
  END IF;
  IF d2 < d1 THEN d2 := d1; END IF;
  IF d2 - d1 > 400 THEN d1 := d2 - 400; END IF;
  is_sales := r IN ('sales','salesman');

  -- act as this user for this one call (auth.uid() inside every ERP rule)
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  UPDATE public.lwb_wa_staff SET last_used_at = now() WHERE user_id = p_user;

  out := jsonb_build_object('kind', k, 'from', d1, 'to', d2, 'today', today, 'role', r, 'name', nm);

  IF k IN ('summary','orders') THEN
    WITH o AS (SELECT * FROM public.lwb_wa_my_orders() x
               WHERE timezone('Asia/Kolkata', x.order_date::timestamptz)::date BETWEEN d1 AND d2)
    SELECT jsonb_build_object(
      'count', count(*) FILTER (WHERE lower(status) <> 'cancelled'),
      'amount', round(coalesce(sum(total_amount) FILTER (WHERE lower(status) <> 'cancelled'),0),0),
      'cases', round(coalesce(sum(total_qty) FILTER (WHERE lower(status) <> 'cancelled'),0),0),
      'cancelled', count(*) FILTER (WHERE lower(status) = 'cancelled'),
      'by_status', (SELECT coalesce(jsonb_object_agg(s, n), '{}') FROM (SELECT lower(status) s, count(*) n FROM o GROUP BY 1) z),
      'by_sales', CASE WHEN is_sales THEN '[]'::jsonb ELSE (SELECT coalesce(jsonb_agg(z ORDER BY z.amount DESC), '[]') FROM (
         SELECT coalesce(nullif(btrim(sales_person),''),'-') AS name, count(*) AS count, round(coalesce(sum(total_amount),0),0) AS amount
         FROM o WHERE lower(status) <> 'cancelled' GROUP BY 1 ORDER BY 3 DESC LIMIT 8) z) END,
      'list', (SELECT coalesce(jsonb_agg(z), '[]') FROM (
         SELECT order_no AS no, customer_name AS party, round(coalesce(total_amount,0),0) AS amount, lower(status) AS status
         FROM o WHERE lower(status) <> 'cancelled' ORDER BY total_amount DESC NULLS LAST LIMIT 10) z))
    INTO a FROM o;
    out := out || jsonb_build_object('orders', a);
  END IF;

  IF k IN ('summary','delivered') THEN
    WITH done AS (
      SELECT dr.order_id, max(timezone('Asia/Kolkata', dr.reported_at)::date) AS d FROM public.lwb_delivery_reports dr
       WHERE dr.delivery_status IN ('DELIVERED','PARTIAL') GROUP BY 1
      UNION ALL
      SELECT m.order_id, max(m.mark_date) FROM public.lwb_admin_order_marks m WHERE m.kind = 'DELIVERED' GROUP BY 1),
    dd AS (SELECT order_id, max(d) AS d FROM done GROUP BY 1),
    o AS (SELECT x.* FROM public.lwb_wa_my_orders() x JOIN dd ON dd.order_id = x.id WHERE dd.d BETWEEN d1 AND d2)
    SELECT jsonb_build_object('count', count(*), 'amount', round(coalesce(sum(total_amount),0),0),
      'list', (SELECT coalesce(jsonb_agg(z), '[]') FROM (
         SELECT order_no AS no, customer_name AS party, round(coalesce(total_amount,0),0) AS amount FROM o
         ORDER BY total_amount DESC NULLS LAST LIMIT 10) z))
    INTO a FROM o;
    out := out || jsonb_build_object('delivered', a);
  END IF;

  IF k IN ('summary','pending') THEN
    WITH done AS (
      SELECT dr.order_id FROM public.lwb_delivery_reports dr WHERE dr.delivery_status IN ('DELIVERED','PARTIAL')
      UNION SELECT m.order_id FROM public.lwb_admin_order_marks m WHERE m.kind = 'DELIVERED'),
    o AS (SELECT x.* FROM public.lwb_wa_my_orders() x
          WHERE lower(x.status) <> 'cancelled' AND NOT EXISTS (SELECT 1 FROM done WHERE done.order_id = x.id))
    SELECT jsonb_build_object('count', count(*), 'amount', round(coalesce(sum(total_amount),0),0),
      'by_status', (SELECT coalesce(jsonb_object_agg(s, n), '{}') FROM (SELECT lower(status) s, count(*) n FROM o GROUP BY 1) z),
      'list', (SELECT coalesce(jsonb_agg(z), '[]') FROM (
         SELECT order_no AS no, customer_name AS party, round(coalesce(total_amount,0),0) AS amount, lower(status) AS status,
                timezone('Asia/Kolkata', order_date::timestamptz)::date AS date
         FROM o ORDER BY order_date, order_no LIMIT 15) z))
    INTO a FROM o;
    out := out || jsonb_build_object('pending', a);
  END IF;

  IF k IN ('summary','outstanding') AND r IN ('admin','manager','accounts','sales','salesman') THEN
    WITH led AS (
      SELECT btrim(l.customer_name) AS party, sum(coalesce(l.debit,0) - coalesce(l.credit,0)) AS bal
      FROM public.lwb_party_ledger() l GROUP BY 1),
    mine AS (
      SELECT DISTINCT upper(btrim(public.lwb_party_parent(o.customer_name))) AS p FROM public.lwb_wa_my_orders() o
      UNION SELECT upper(btrim(public.lwb_party_parent(n))) FROM public.lwb_my_party_names() n WHERE is_sales),
    b AS (SELECT * FROM led WHERE bal > 0.5 AND (NOT is_sales OR upper(party) IN (SELECT p FROM mine)))
    SELECT jsonb_build_object('total', round(coalesce(sum(bal),0),0), 'parties', count(*),
      'list', (SELECT coalesce(jsonb_agg(z), '[]') FROM (SELECT party, round(bal,0) AS amount FROM b ORDER BY bal DESC LIMIT 15) z))
    INTO a FROM b;
    out := out || jsonb_build_object('outstanding', a);
  END IF;

  IF k IN ('summary','payments') AND r IN ('admin','manager','accounts','cashier') THEN
    WITH c AS (SELECT * FROM public.lwb_payment_collections x WHERE x.collection_date BETWEEN d1 AND d2 AND x.status <> 'REJECTED')
    SELECT jsonb_build_object('count', count(*), 'amount', round(coalesce(sum(amount),0),0),
      'verified', round(coalesce(sum(amount) FILTER (WHERE status = 'POSTED'),0),0),
      'pending', round(coalesce(sum(amount) FILTER (WHERE status <> 'POSTED'),0),0),
      'by_mode', (SELECT coalesce(jsonb_object_agg(md, amt), '{}') FROM (
         SELECT coalesce(nullif(upper(btrim(payment_mode)),''),'OTHER') md, round(sum(amount),0) amt FROM c GROUP BY 1) z))
    INTO a FROM c;
    out := out || jsonb_build_object('payments', a);
  END IF;

  IF k IN ('summary','cash') AND public.lwb_acc_user() THEN
    BEGIN
      a := public.lwb_acc_dashboard(d1, d2);
      out := out || jsonb_build_object('cash', jsonb_build_object(
        'opening', a->'opening', 'closing', a->'closing', 'last_close', a->'last_close',
        'cash_in', (SELECT round(coalesce(sum((l->>'cash')::numeric) FILTER (WHERE (l->>'cash')::numeric > 0),0),0) FROM jsonb_array_elements(coalesce(a->'lines','[]')) l),
        'cash_out', (SELECT round(coalesce(sum(-(l->>'cash')::numeric) FILTER (WHERE (l->>'cash')::numeric < 0),0),0) FROM jsonb_array_elements(coalesce(a->'lines','[]')) l)));
    EXCEPTION WHEN OTHERS THEN
      out := out || jsonb_build_object('cash', jsonb_build_object('error', left(SQLERRM, 120)));
    END;
  END IF;

  RETURN out;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_wa_staff_who(text), public.lwb_wa_staff_new_code(text), public.lwb_wa_staff_check_code(text, text),
  public.lwb_wa_staff_logout(text), public.lwb_wa_my_orders(), public.lwb_wa_staff_report(uuid, text, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_wa_staff_who(text), public.lwb_wa_staff_new_code(text), public.lwb_wa_staff_check_code(text, text),
  public.lwb_wa_staff_logout(text), public.lwb_wa_my_orders(), public.lwb_wa_staff_report(uuid, text, date, date) TO service_role;

COMMIT;

-- LUXURY WRIST BRAND ERP — LOWER RATE ASK GOES ONLY TO THE SALESMAN'S OWN SALES HEAD (Mohit, 9 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_party_grade_setup.sql and lwb_sales_targets_plan_setup.sql).
-- Safe to run again. Nothing is dropped.
--
-- Mohit (9 Dec 2026): "jiske under jo salesman hai, usi Sales Head ko dikhana chahiye, baaki ko nahi. Admin ko
-- siren nahi, khali report: approval aaya hai, dena ho to de dijiye."
--   * A salesman's "Lower rate asked" bell + URGENT task (siren) now go ONLY to his own Sales Head
--     (lwb_salesmen.head_id, set on the Sales Targets team page). Not to other Sales Heads, not to Admin.
--     If the asker has no head set, the Sales Head of the party's salesman is used.
--   * Admin gets one quiet bell (RATE_ASK_INFO): "Approval came, approve if you want". No task, no siren.
--     Admin can still approve / reject from Party Rate Offer > Lower rate asks.
--   * Nobody to send it to (no head found, or a Sales Head asked himself): Admin gets a NORMAL task (no siren)
--     so the ask is not lost.
--   * Lower rate asks list / approve: a Sales Head sees and decides only his own team's asks
--     (asks of salesmen with no head stay visible to every Sales Head, as before). Admin sees all.
--   * Clean-up: open "Lower rate asked" sirens sitting with Admin or another Sales Head are closed (CANCELLED)
--     when the right Sales Head has the task; their unread bells are removed.
-- Only task and bell rows are written. No order, rate, stock, bill, ledger or Tally change.

BEGIN;

-- Sales Head of a person: his own head (lwb_salesmen.head_id), else the head of the party's salesman.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_head(p_by uuid, p_party text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v uuid;
BEGIN
  IF to_regclass('public.lwb_salesmen') IS NULL THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_by AND lower(btrim(p.role)) = 'manager') THEN RETURN NULL; END IF;
  SELECT s.head_id INTO v FROM public.lwb_salesmen s JOIN public.user_profiles h ON h.id = s.head_id
   WHERE s.user_id = p_by AND h.active = true AND lower(btrim(h.role)) = 'manager';
  IF v IS NULL AND to_regclass('public.lwb_party_salesman') IS NOT NULL THEN
    SELECT s.head_id INTO v FROM public.lwb_customer_master m
      JOIN public.lwb_party_salesman a ON a.customer_id = m.id
      JOIN public.lwb_salesmen s ON s.user_id = a.salesman_id
      JOIN public.user_profiles h ON h.id = s.head_id
     WHERE upper(btrim(m.customer_name)) = upper(btrim(coalesce(p_party,''))) AND h.active = true AND lower(btrim(h.role)) = 'manager'
     LIMIT 1;
  END IF;
  RETURN v;
END;
$fn$;

-- May the logged-in user see / decide this ask? Admin: all. Sales Head: his own asks, his team's, and asks with no head.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_mine(p_by uuid, p_party text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text; v_head uuid;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role = 'admin' THEN RETURN true; END IF;
  IF v_role IS DISTINCT FROM 'manager' THEN RETURN false; END IF;
  IF p_by = auth.uid() THEN RETURN true; END IF;
  v_head := public.lwb_rate_ask_head(p_by, p_party);
  RETURN v_head IS NULL OR v_head = auth.uid();
END;
$fn$;

-- One bell + one URGENT task per PO for the asker's own Sales Head; Admin only a quiet bell.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_tell()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_o public.orders%ROWTYPE; v_lines text; v_title text; v_det text; v_by text; u record; v_id bigint;
        v_head uuid; v_head_name text;
BEGIN
  IF NEW.ask_status IS DISTINCT FROM 'PENDING' THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND OLD.ask_status IS NOT DISTINCT FROM 'PENDING' AND OLD.asked_rate IS NOT DISTINCT FROM NEW.asked_rate THEN RETURN NULL; END IF;
  BEGIN
    SELECT * INTO v_o FROM public.orders WHERE id = NEW.order_id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT string_agg(upper(btrim(i.sku_name)) || ' ₹' || to_char(i.rate,'FM9999990.##') || ' → asked ₹' || to_char(i.asked_rate,'FM9999990.##')
                      || ' (' || i.ask_note || ')', ' | ' ORDER BY i.sku_name)
      INTO v_lines FROM public.order_items i WHERE i.order_id = v_o.id AND i.ask_status = 'PENDING';
    SELECT full_name INTO v_by FROM public.user_profiles WHERE id = NEW.ask_by;
    v_head := public.lwb_rate_ask_head(NEW.ask_by, v_o.customer_name);
    SELECT coalesce(nullif(btrim(full_name),''), 'Sales Head') INTO v_head_name FROM public.user_profiles WHERE id = v_head;
    v_title := left('Lower rate asked: ' || btrim(coalesce(v_o.customer_name,'')) || ' · ' || coalesce(v_o.order_no,''), 150);
    v_det := left(concat_ws(' · ', v_o.order_no, btrim(v_o.customer_name), coalesce(v_by, v_o.sales_person)) || ' — ' || v_lines ||
                  '. Open Party Rate Offer > Lower rate asks to Approve or Reject.', 2000);
    DELETE FROM public.erp_notifications WHERE order_id = v_o.id AND notification_type IN ('RATE_ASK','RATE_ASK_INFO') AND is_read = false;
    FOR u IN SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'Admin') AS name, lower(btrim(p.role)) AS role FROM public.user_profiles p
             WHERE p.active = true AND p.id IS DISTINCT FROM NEW.ask_by
               AND (p.id = v_head OR lower(btrim(p.role)) = 'admin') LOOP
      IF u.id = v_head THEN
        INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
        VALUES (u.id, v_title, left(v_det, 600), 'RATE_ASK', v_o.id);
      ELSE  -- Admin: quiet info only
        INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
        VALUES (u.id, left('Approval aaya: ' || v_title, 150),
                left(CASE WHEN v_head IS NULL THEN 'No Sales Head set for this salesman. ' ELSE 'Sent to ' || v_head_name || ' (Sales Head). ' END
                     || 'Approve if you want: Party Rate Offer > Lower rate asks. ' || v_det, 600), 'RATE_ASK_INFO', v_o.id);
        IF v_head IS NOT NULL THEN CONTINUE; END IF;  -- the Sales Head has the task; Admin gets no task
      END IF;
      IF to_regclass('public.lwb_tasks') IS NOT NULL THEN
        BEGIN
          v_id := NULL;
          SELECT t.id INTO v_id FROM public.lwb_tasks t
           WHERE t.assigned_to = u.id AND t.status IN ('OPEN','IN_PROGRESS') AND t.title = v_title LIMIT 1;
          IF v_id IS NULL THEN
            INSERT INTO public.lwb_tasks(title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
                                         assigned_by, assigned_by_name, assigned_by_role)
            VALUES (v_title, v_det, (now() AT TIME ZONE 'Asia/Kolkata')::date, CASE WHEN u.id = v_head THEN 'URGENT' ELSE 'NORMAL' END,
                    u.id, u.name, u.role, coalesce(NEW.ask_by, u.id), coalesce(v_by, 'Salesman'), 'sales');
          ELSE
            UPDATE public.lwb_tasks SET details = v_det, last_activity_at = now() WHERE id = v_id;
          END IF;
        EXCEPTION WHEN others THEN NULL;  -- task table differs: the bell still went
        END;
      END IF;
    END LOOP;
  EXCEPTION WHEN others THEN NULL;  -- a bell never stops the PO
  END;
  RETURN NULL;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_rate_ask_list(p_days integer DEFAULT 15)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can see rate asks.'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', i.id, 'order_id', o.id, 'order_no', o.order_no, 'order_status', o.status, 'party', btrim(o.customer_name),
             'sku', upper(btrim(i.sku_name)), 'qty', i.ordered_qty, 'rate', i.rate, 'fixed', coalesce(i.ask_fixed_rate, i.rate),
             'asked', i.asked_rate, 'note', i.ask_note, 'status', i.ask_status, 'at', i.ask_at,
             'by', coalesce((SELECT u.full_name FROM public.user_profiles u WHERE u.id = i.ask_by), o.sales_person),
             'decided_by', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = i.ask_decided_by), 'decided_at', i.ask_decided_at,
             'can_change', lower(btrim(coalesce(o.status,''))) IN ('pending_approval','pending','approved'))
           ORDER BY i.ask_status <> 'PENDING', i.ask_at DESC)
    FROM public.order_items i JOIN public.orders o ON o.id = i.order_id
    WHERE i.asked_rate IS NOT NULL AND public.lwb_rate_ask_mine(i.ask_by, o.customer_name)
      AND (i.ask_status = 'PENDING' OR i.ask_at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 15), 90))))
  ), '[]'::jsonb);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_rate_ask_decide(p_item uuid, p_ok boolean, p_keep boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE i public.order_items%ROWTYPE; o public.orders%ROWTYPE; v_pack text; v_offer jsonb; v_left integer;
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can approve a lower rate.'; END IF;
  SELECT * INTO i FROM public.order_items WHERE id = p_item FOR UPDATE;
  IF NOT FOUND OR i.asked_rate IS NULL THEN RAISE EXCEPTION 'This rate ask is not found.'; END IF;
  IF NOT public.lwb_rate_ask_mine(i.ask_by, (SELECT x.customer_name FROM public.orders x WHERE x.id = i.order_id)) THEN
    RAISE EXCEPTION 'This rate ask is for another Sales Head''s team.';
  END IF;
  IF i.ask_status IS DISTINCT FROM 'PENDING' THEN RAISE EXCEPTION 'This rate ask is already %.', lower(coalesce(i.ask_status,'closed')); END IF;
  SELECT * INTO o FROM public.orders WHERE id = i.order_id;
  IF p_ok AND lower(btrim(coalesce(o.status,''))) NOT IN ('pending_approval','pending','approved') THEN
    RAISE EXCEPTION 'PO % has moved ahead (%). Change the rate in Order Review instead.', o.order_no, o.status;
  END IF;
  PERFORM set_config('lwb.rate_ask_decide', '1', true);
  IF p_ok THEN
    UPDATE public.order_items SET rate = i.asked_rate, amount = round(coalesce(ordered_qty,0) * i.asked_rate, 2),
           ask_status = 'APPROVED', ask_decided_by = auth.uid(), ask_decided_at = now()
     WHERE id = i.id;
    UPDATE public.orders SET total_amount = (SELECT round(sum(coalesce(x.amount,0)), 2) FROM public.order_items x WHERE x.order_id = o.id)
     WHERE id = o.id;
  ELSE
    UPDATE public.order_items SET ask_status = 'REJECTED', ask_decided_by = auth.uid(), ask_decided_at = now() WHERE id = i.id;
  END IF;
  PERFORM set_config('lwb.rate_ask_decide', '', true);
  IF p_ok AND p_keep THEN
    SELECT p.pack_name INTO v_pack FROM public.lwb_rate_pack_skus k JOIN public.lwb_rate_packs p ON p.id = k.pack_id
     WHERE k.sku_key = upper(btrim(i.sku_name)) LIMIT 1;
    v_offer := public.lwb_party_rate_offer_save(jsonb_build_object('party_name', btrim(o.customer_name), 'offer_type', 'CONTINUOUS',
      'note', 'Lower rate approved on ' || coalesce(o.order_no, 'PO'),
      'lines', jsonb_build_array(jsonb_build_object('item', coalesce(v_pack, upper(btrim(i.sku_name))), 'rate', i.asked_rate))));
  END IF;
  SELECT count(*) INTO v_left FROM public.order_items x WHERE x.order_id = o.id AND x.ask_status = 'PENDING';
  IF v_left = 0 THEN
    DELETE FROM public.erp_notifications WHERE order_id = o.id AND notification_type IN ('RATE_ASK','RATE_ASK_INFO') AND is_read = false;
    IF to_regclass('public.lwb_tasks') IS NOT NULL THEN
      UPDATE public.lwb_tasks SET status = 'DONE', done_at = now(), closed_by = auth.uid(), last_activity_at = now()
       WHERE status IN ('OPEN','IN_PROGRESS') AND title = left('Lower rate asked: ' || btrim(coalesce(o.customer_name,'')) || ' · ' || coalesce(o.order_no,''), 150);
    END IF;
  END IF;
  IF i.ask_by IS NOT NULL AND i.ask_by IS DISTINCT FROM auth.uid() THEN
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
    VALUES (i.ask_by, CASE WHEN p_ok THEN 'Lower rate approved' ELSE 'Lower rate not approved' END,
            left(concat_ws(' · ', o.order_no, btrim(o.customer_name), upper(btrim(i.sku_name))) || ': ' ||
                 CASE WHEN p_ok THEN 'rate ₹' || to_char(i.asked_rate,'FM9999990.##') ELSE 'rate stays ₹' || to_char(i.rate,'FM9999990.##') END, 600),
            'RATE_ASK_DONE', o.id);
  END IF;
  RETURN jsonb_build_object('status', CASE WHEN p_ok THEN 'APPROVED' ELSE 'REJECTED' END, 'pending_left', v_left, 'offer', v_offer);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_rate_ask_head(uuid, text), public.lwb_rate_ask_mine(uuid, text), public.lwb_rate_ask_tell(),
  public.lwb_rate_ask_list(integer), public.lwb_rate_ask_decide(uuid, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_ask_mine(uuid, text), public.lwb_rate_ask_list(integer),
  public.lwb_rate_ask_decide(uuid, boolean, boolean) TO authenticated;

-- ---------- Clean-up: open sirens with the wrong person ----------
DO $c$
DECLARE v_n integer := 0; v_b integer := 0; v_nohead integer := 0;
BEGIN
  IF to_regclass('public.lwb_tasks') IS NOT NULL THEN
    WITH w AS (
      SELECT t.id FROM public.lwb_tasks t
        LEFT JOIN public.orders o ON t.title = left('Lower rate asked: ' || btrim(coalesce(o.customer_name,'')) || ' · ' || coalesce(o.order_no,''), 150)
       WHERE t.status IN ('OPEN','IN_PROGRESS') AND t.title LIKE 'Lower rate asked: %'
         AND public.lwb_rate_ask_head(t.assigned_by, o.customer_name) IS NOT NULL
         AND t.assigned_to IS DISTINCT FROM public.lwb_rate_ask_head(t.assigned_by, o.customer_name))
    UPDATE public.lwb_tasks t SET status = 'CANCELLED', last_activity_at = now() FROM w WHERE t.id = w.id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
  END IF;
  DELETE FROM public.erp_notifications n USING public.order_items i, public.orders o
   WHERE n.notification_type = 'RATE_ASK' AND n.is_read = false AND n.order_id = o.id AND i.order_id = o.id
     AND i.ask_status = 'PENDING' AND public.lwb_rate_ask_head(i.ask_by, o.customer_name) IS NOT NULL
     AND n.user_id IS DISTINCT FROM public.lwb_rate_ask_head(i.ask_by, o.customer_name);
  GET DIAGNOSTICS v_b = ROW_COUNT;
  SELECT count(*) INTO v_nohead FROM public.user_profiles p LEFT JOIN public.lwb_salesmen s ON s.user_id = p.id
   WHERE p.active = true AND lower(btrim(p.role)) = 'sales' AND s.head_id IS NULL;
  RAISE NOTICE 'LWB-REPORT rate-ask sirens moved off wrong people: % tasks cancelled, % bells removed, % active salesmen without a Sales Head', v_n, v_b, v_nohead;
END $c$;

COMMIT;

NOTIFY pgrst, 'reload schema';

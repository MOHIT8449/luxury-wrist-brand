-- LUXURY WRIST BRAND ERP — a new party made from a website / WhatsApp order gets grade C (26 Dec 2026, Mohit)
--
-- Before: a new number saw grade C rates, but the party added for it at Make PO had no grade, so its next order
-- showed only last PO rates and "Rate on call".
-- After: lwb_web_order_done (PO made from the order) sets grade C on that party, when it was added after the order,
-- has the same mobile and has no grade. A grade already set is never changed. It can be changed later as usual.
--
-- Run after lwb_wa_customer_details_setup.sql, never before it (that file has the older lwb_web_order_done).
-- Safe to run again. No party is changed when this file runs.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_web_order_done(p_id bigint, p_order_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_o public.orders%ROWTYPE; w public.lwb_web_orders%ROWTYPE; v_c record; v_code text;
BEGIN
  IF NOT public.lwb_web_order_staff() THEN RAISE EXCEPTION 'Admin or Sales Head required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_o FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PO not found'; END IF;
  UPDATE public.lwb_web_orders SET status = 'PO_MADE', order_id = v_o.id, order_no = v_o.order_no,
    customer_name = v_o.customer_name, handled_by = auth.uid(), handled_at = now(),
    handled_by_name = (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  WHERE id = p_id AND status = 'WAITING' RETURNING * INTO w;
  -- New customer, now a party with this same mobile: keep its name and area there (empty boxes only).
  IF w.wait_reason = 'NEW_CUSTOMER' THEN
    UPDATE public.lwb_customer_master c
       SET contact_person = coalesce(nullif(btrim(c.contact_person), ''), w.contact_name),
           area = coalesce(nullif(btrim(c.area), ''), w.city)
     WHERE upper(btrim(c.customer_name)) = upper(btrim(v_o.customer_name)) AND c.is_active = true
       AND right(regexp_replace(coalesce(c.mobile, ''), '[^0-9]', '', 'g'), 10) = w.mobile
       AND (nullif(btrim(c.contact_person), '') IS NULL OR nullif(btrim(c.area), '') IS NULL);
    -- A party added after this order, still without a grade: grade C, with a line in the grade log.
    v_code := public.lwb_new_customer_grade();
    IF v_code IS NOT NULL THEN
      FOR v_c IN SELECT c.id, c.customer_name FROM public.lwb_customer_master c
        WHERE upper(btrim(c.customer_name)) = upper(btrim(v_o.customer_name)) AND c.is_active = true
          AND c.rate_slab_code IS NULL AND c.created_at >= w.created_at
          AND right(regexp_replace(coalesce(c.mobile, ''), '[^0-9]', '', 'g'), 10) = w.mobile LOOP
        PERFORM set_config('lwb.party_slab_set', '1', true);
        UPDATE public.lwb_customer_master SET rate_slab_code = v_code, rate_slab_by = auth.uid(), rate_slab_at = now() WHERE id = v_c.id;
        PERFORM set_config('lwb.party_slab_set', '', true);
        INSERT INTO public.lwb_party_slab_log (customer_id, customer_name, old_code, new_code, changed_by)
        VALUES (v_c.id, v_c.customer_name, NULL, v_code, auth.uid());
      END LOOP;
    END IF;
  END IF;
  DELETE FROM public.erp_notifications WHERE notification_type = 'WEB_ORDER' AND is_read = false
    AND message LIKE 'W-' || p_id || ' ·%';
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_done(bigint, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_web_order_done(bigint, uuid) TO authenticated;

COMMIT;

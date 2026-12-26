-- LUXURY WRIST BRAND ERP — WhatsApp order page: details of a new number, asked once (26 Dec 2026, Mohit)
--
-- Before: a new number was asked only for "shop name and area" in the chat, after Confirm order.
-- After: the order page asks firm, name, area and full address at the top, all needed, on the first order only.
-- The mobile is the WhatsApp number itself, so it is shown there and never typed.
--
--   * lwb_wa_customers: the details per mobile. Edge Function lwb-wa-order only (service role).
--   * lwb_web_orders.address: filled on a new customer's WhatsApp order; Website Orders and + New Party show it.
--   * lwb_web_order_done: when the PO is made for a party with the same mobile, the customer's name and area go to that
--     party in Party Master, only where they are empty. From then on the number is a known party and is not asked again.
--
-- Run after lwb_web_order_setup.sql and lwb_wa_order_page_setup.sql, never before them. Safe to run again.
-- No order, bill, stock or ledger data is changed.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_wa_customers (
  mobile text PRIMARY KEY CHECK (mobile ~ '^[6-9][0-9]{9}$'),
  firm text NOT NULL CHECK (length(firm) BETWEEN 2 AND 100),
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 60),
  area text NOT NULL CHECK (length(area) BETWEEN 2 AND 60),
  address text NOT NULL CHECK (length(address) BETWEEN 5 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_wa_customers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_wa_customers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.lwb_wa_customers TO service_role;

ALTER TABLE public.lwb_web_orders ADD COLUMN IF NOT EXISTS address text;

-- A new customer's order keeps the rates it was shown, and on WhatsApp its address.
CREATE OR REPLACE FUNCTION public.lwb_web_order_keep_quote()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.wait_reason = 'NEW_CUSTOMER' THEN
    IF NEW.quote IS NULL THEN NEW.quote := public.lwb_new_customer_quote(NEW.items); END IF;
    IF NEW.channel = 'WHATSAPP' AND NEW.address IS NULL THEN
      NEW.address := (SELECT c.address FROM public.lwb_wa_customers c WHERE c.mobile = NEW.mobile);
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_keep_quote() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_web_order_done(p_id bigint, p_order_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_o public.orders%ROWTYPE; w public.lwb_web_orders%ROWTYPE;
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
  END IF;
  DELETE FROM public.erp_notifications WHERE notification_type = 'WEB_ORDER' AND is_read = false
    AND message LIKE 'W-' || p_id || ' ·%';
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_done(bigint, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_web_order_done(bigint, uuid) TO authenticated;

COMMIT;

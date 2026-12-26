-- LUXURY WRIST BRAND ERP — WhatsApp order page: all products on one page, new customer = grade C (26 Dec 2026, Mohit)
--
-- Before: the WhatsApp chat asked brand > category > product > cases, one product at a time, and a new number saw no rate.
-- After: "Hi" gives one button that opens wa-order.html with every product and its rate; the cases go back as one bill
-- in the same chat, and "Confirm order" there makes the order.
--
-- Rate rule (Mohit, 26 Dec 2026): the number decides. One active party has it = that party's own grade, picked like
-- New PO. No party has it = new customer = grade C, whatever the weight. On 2+ parties = no rate, the team confirms.
--
--   * lwb_wa_order_links: one row per button sent. Only the hash of the link key is kept. The first phone that opens
--     the link is the only one that can use it, for 3 hours. The bill always goes to the number that asked for the link.
--   * lwb_wa_link_new / lwb_wa_link_use / lwb_wa_page_sheet: Edge Function lwb-wa-order only (service role).
--   * lwb_wa_order_quote, lwb_web_order_quote_web: now also give a new number its grade C rate
--     (the website still needs the WhatsApp code first).
--   * lwb_web_orders.quote: the rates a new customer was shown; New PO fills them (Website Orders > Make PO).
--
-- Run lwb_web_order_grade_rate_setup.sql before this file, never after it. Safe to run again.
-- No order, bill, stock or ledger data is changed.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_wa_order_links (
  token_hash text PRIMARY KEY,
  mobile text NOT NULL CHECK (mobile ~ '^[6-9][0-9]{9}$'),
  device_hash text,
  sends integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS lwb_wa_order_links_expires_idx ON public.lwb_wa_order_links(expires_at);
ALTER TABLE public.lwb_wa_order_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_wa_order_links FROM PUBLIC, anon, authenticated;

ALTER TABLE public.lwb_web_orders ADD COLUMN IF NOT EXISTS quote jsonb;

-- A new link key for this number. The key itself is never stored.
CREATE OR REPLACE FUNCTION public.lwb_wa_link_new(p_mobile text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  DELETE FROM public.lwb_wa_order_links WHERE expires_at < now() - interval '1 day';
  INSERT INTO public.lwb_wa_order_links(token_hash, mobile, expires_at)
  VALUES (encode(sha256(convert_to('wa:' || v_token, 'UTF8')), 'hex'), p_mobile, now() + interval '3 hours');
  RETURN v_token;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_wa_link_new(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_wa_link_new(text) TO service_role;

-- {mobile} for a good link on its own phone, else {error}. p_send counts the bills sent from it (10 at most).
CREATE OR REPLACE FUNCTION public.lwb_wa_link_use(p_token text, p_device text, p_send boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v public.lwb_wa_order_links%ROWTYPE;
  v_dev text := encode(sha256(convert_to('dev:' || coalesce(p_device, ''), 'UTF8')), 'hex');
BEGIN
  IF coalesce(p_token, '') !~ '^[0-9a-f]{64}$' OR length(coalesce(p_device, '')) NOT BETWEEN 32 AND 100 THEN
    RETURN jsonb_build_object('error', 'expired');
  END IF;
  SELECT * INTO v FROM public.lwb_wa_order_links
    WHERE token_hash = encode(sha256(convert_to('wa:' || p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND OR v.expires_at < now() THEN RETURN jsonb_build_object('error', 'expired'); END IF;
  IF v.device_hash IS NOT NULL AND v.device_hash <> v_dev THEN RETURN jsonb_build_object('error', 'other_phone'); END IF;
  IF p_send AND v.sends >= 10 THEN RETURN jsonb_build_object('error', 'expired'); END IF;
  UPDATE public.lwb_wa_order_links SET device_hash = v_dev, sends = sends + CASE WHEN p_send THEN 1 ELSE 0 END
    WHERE token_hash = v.token_hash;
  RETURN jsonb_build_object('mobile', v.mobile);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_wa_link_use(text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_wa_link_use(text, text, boolean) TO service_role;

-- How many active parties have this mobile (0 = new customer).
CREATE OR REPLACE FUNCTION public.lwb_web_order_party_count(p_mobile text)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT count(*)::integer FROM public.lwb_customer_master c
  WHERE c.is_active = true
    AND right(regexp_replace(coalesce(c.mobile, ''), '[^0-9]', '', 'g'), 10) = right(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g'), 10);
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_party_count(text) FROM PUBLIC, anon, authenticated;

-- The grade of a new customer: C.
CREATE OR REPLACE FUNCTION public.lwb_new_customer_grade()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT s.code FROM public.lwb_rate_slabs s WHERE s.kind = 'grade' AND s.active AND upper(btrim(s.name)) = 'C' ORDER BY s.sort_no LIMIT 1;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_new_customer_grade() FROM PUBLIC, anon, authenticated;

-- Rate of every active product: the grade's rate of the pack, else this party's last PO rate (same rule as lwb_web_order_quote).
CREATE OR REPLACE FUNCTION public.lwb_web_order_rates(p_code text, p_party text)
RETURNS TABLE(sku text, rate numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH grade AS (
    SELECT DISTINCT ON (l.sku_key) l.sku_key, sr.rate FROM public.lwb_rate_pack_skus l
      JOIN public.lwb_rate_slab_rates sr ON sr.pack_id = l.pack_id AND sr.code = p_code
      WHERE sr.rate > 0 ORDER BY l.sku_key),
  last AS (
    SELECT DISTINCT ON (upper(btrim(i.sku_name))) upper(btrim(i.sku_name)) AS sku_key, i.rate
      FROM public.orders o JOIN public.order_items i ON i.order_id = o.id
      WHERE coalesce(p_party, '') <> '' AND upper(btrim(o.customer_name)) = upper(btrim(p_party))
        AND lower(btrim(coalesce(o.status, ''))) NOT IN ('cancelled', 'canceled', 'rejected') AND i.rate > 0
      ORDER BY upper(btrim(i.sku_name)), o.order_date DESC NULLS LAST, o.created_at DESC NULLS LAST)
  SELECT s.sku_name, coalesce(g.rate, l.rate) FROM public.sku_master s
    LEFT JOIN grade g ON g.sku_key = upper(btrim(s.sku_name))
    LEFT JOIN last l ON l.sku_key = upper(btrim(s.sku_name))
    WHERE s.is_active = true;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_rates(text, text) FROM PUBLIC, anon, authenticated;

-- A new customer's bill: grade C rates on the usual weight / pallet sums.
CREATE OR REPLACE FUNCTION public.lwb_new_customer_quote(p_items jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH q AS (SELECT public.lwb_web_order_quote(NULL, p_items, 'DELIVERY') AS q),
  r AS (SELECT * FROM public.lwb_web_order_rates(public.lwb_new_customer_grade(), NULL)),
  l AS (SELECT x.ordinality AS n, x.value AS v, r.rate, (x.value->>'qty')::numeric AS qty
        FROM q, jsonb_array_elements(q.q->'lines') WITH ORDINALITY x LEFT JOIN r ON r.sku = x.value->>'sku')
  SELECT q.q || jsonb_build_object(
    'lines', coalesce((SELECT jsonb_agg(l.v || jsonb_build_object('rate', l.rate, 'amount', round(l.qty * l.rate, 2),
                         'from', CASE WHEN l.rate IS NOT NULL THEN 'new' END) ORDER BY l.n) FROM l), '[]'::jsonb),
    'amount', (SELECT round(sum(l.qty * l.rate), 2) FROM l), 'rated', (SELECT count(l.rate) FROM l),
    'grade', 'C', 'more', NULL)
  FROM q WHERE q.q IS NOT NULL;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_new_customer_quote(jsonb) FROM PUBLIC, anon, authenticated;

-- WhatsApp proves the number, so the number alone decides the rate.
CREATE OR REPLACE FUNCTION public.lwb_wa_order_quote(p_mobile text, p_items jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN public.lwb_web_order_party_count(p_mobile) = 0 THEN public.lwb_new_customer_quote(p_items)
              ELSE public.lwb_web_order_quote(public.lwb_web_order_party_of(p_mobile), p_items, 'DELIVERY') END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_wa_order_quote(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_wa_order_quote(text, jsonb) TO service_role;

-- The order page: every product's rate at the grade this cart gets today.
CREATE OR REPLACE FUNCTION public.lwb_wa_page_sheet(p_mobile text, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_count integer := public.lwb_web_order_party_count(p_mobile);
  v_party text := public.lwb_web_order_party_of(p_mobile);
  v_q jsonb := public.lwb_wa_order_quote(p_mobile, coalesce(p_items, '[]'::jsonb));
  v_code text;
BEGIN
  IF v_count = 0 THEN v_code := public.lwb_new_customer_grade();
  ELSIF v_count = 1 THEN
    v_code := (public.lwb_rate_grade_pick(v_party, 'DELIVERY', (v_q->>'kg')::numeric, (v_q->>'pallets')::numeric)).code;
  END IF;
  RETURN jsonb_build_object('party', v_party, 'is_new', v_count = 0, 'more', v_q->'more',
    'rates', CASE WHEN v_count > 1 THEN '{}'::jsonb ELSE coalesce((SELECT jsonb_object_agg(r.sku, r.rate)
        FROM public.lwb_web_order_rates(v_code, v_party) r WHERE r.rate IS NOT NULL), '{}'::jsonb) END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_wa_page_sheet(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_wa_page_sheet(text, jsonb) TO service_role;

-- Website order page (no login): rates only with the token from lwb_web_otp_verify for this mobile, as before.
CREATE OR REPLACE FUNCTION public.lwb_web_order_quote_web(p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_mobile text := right(regexp_replace(coalesce(p->>'mobile', ''), '[^0-9]', '', 'g'), 10);
  v_token text := coalesce(p->>'token', '');
  v_ok boolean := false;
  v_q jsonb;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR jsonb_typeof(p->'items') IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  IF v_mobile ~ '^[6-9][0-9]{9}$' AND v_token <> '' THEN
    SELECT EXISTS (SELECT 1 FROM public.lwb_web_order_otp o WHERE o.mobile = v_mobile AND o.token_hash IS NOT NULL
                     AND o.token_expires > now() AND o.token_hash = encode(sha256(convert_to('tok:' || v_token, 'UTF8')), 'hex'))
      INTO v_ok;
  END IF;
  IF v_ok THEN RETURN public.lwb_wa_order_quote(v_mobile, p->'items'); END IF;
  v_q := public.lwb_web_order_quote(NULL, p->'items', 'DELIVERY');
  RETURN jsonb_build_object('lines', '[]'::jsonb, 'cases', v_q->'cases', 'kg', v_q->'kg', 'pallets', v_q->'pallets');
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_quote_web(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lwb_web_order_quote_web(jsonb) TO anon, authenticated;

-- Keep the rates a new customer was shown, so the PO is made at the same rates.
CREATE OR REPLACE FUNCTION public.lwb_web_order_keep_quote()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NEW.wait_reason = 'NEW_CUSTOMER' AND NEW.quote IS NULL THEN NEW.quote := public.lwb_new_customer_quote(NEW.items); END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_web_order_keep_quote() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS lwb_web_order_keep_quote ON public.lwb_web_orders;
CREATE TRIGGER lwb_web_order_keep_quote BEFORE INSERT ON public.lwb_web_orders
  FOR EACH ROW EXECUTE FUNCTION public.lwb_web_order_keep_quote();

COMMIT;

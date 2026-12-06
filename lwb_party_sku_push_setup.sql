-- LUXURY WRIST BRAND ERP — PUSH ITEMS A PARTY DOES NOT BUY + PARTY ASKED RATE (6 Dec 2026)
--
-- Applied automatically when the PR is merged. Safe to run again. No order, bill, stock or rate is changed.
--
-- Mohit: while taking an order, show which items this party has never bought from us / stopped buying,
-- push them before the PO is saved, and let the party "ask a rate" from the Rate card.
--
-- 1. lwb_party_sku_last(party)   per SKU: last PO date, cases on that day, POs in total. Same rule as
--                                lwb_sku_last_sale(): qty = loaded, else approved, else ordered; cancelled /
--                                rejected / draft / deleted POs do not count. Admin, Sales Head, Salesman
--                                (only his own party).
-- 2. lwb_sku_party_count()        per SKU: how many parties bought it in the last 90 days (count only).
-- 3. lwb_party_rate_asks          "Party asks ₹" from the Rate card / save popup. Salesman / Sales Head / Admin
--                                send; Sales Head / Admin Give (= Party Rate Offer from today, same as the
--                                Rate card), Counter (Party Rate Offer at the counter rate) or Reject.
-- 4. lwb_order_push_notes         what the save popup showed for a PO: item, never / stopped, added or not,
--                                why not. Sales Head / Admin see it in the Approve popup.

BEGIN;

-- ---------------------------------------------------------------------------
-- helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_push_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT CASE WHEN lower(btrim(p.role)) IN ('sales','salesman') THEN 'sales' ELSE lower(btrim(p.role)) END
  FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
$fn$;
REVOKE ALL ON FUNCTION public.lwb_push_role() FROM PUBLIC, anon, authenticated;

-- Admin / Sales Head: every party. Salesman: only a party he can see (lwb_party_name_visible when it exists).
CREATE OR REPLACE FUNCTION public.lwb_push_party_ok(p_party text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_push_role(); v_ok boolean;
BEGIN
  IF v_role IN ('admin','manager') THEN RETURN true; END IF;
  IF v_role IS DISTINCT FROM 'sales' THEN RETURN false; END IF;
  IF to_regprocedure('public.lwb_party_name_visible(text)') IS NULL THEN RETURN true; END IF;
  EXECUTE 'SELECT public.lwb_party_name_visible($1)' INTO v_ok USING p_party;
  RETURN coalesce(v_ok, false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_push_party_ok(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. last bought per SKU for one party
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_party_sku_last(p_party text)
RETURNS TABLE(sku_key text, last_date date, last_qty numeric, po_count integer, first_date date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF btrim(coalesce(p_party,'')) = '' OR NOT public.lwb_push_party_ok(p_party) THEN RETURN; END IF;
  RETURN QUERY
  WITH l AS (
    SELECT upper(btrim(j->>'sku_name')) AS k, o.id AS oid,
           coalesce(nullif(oj->>'order_date','')::timestamptz AT TIME ZONE 'Asia/Kolkata',
                    nullif(oj->>'created_at','')::timestamptz AT TIME ZONE 'Asia/Kolkata')::date AS d,
           greatest(coalesce(nullif(j->>'loaded_qty','')::numeric, nullif(j->>'approved_qty','')::numeric,
                             nullif(j->>'ordered_qty','')::numeric, 0), 0) AS q
    FROM public.orders o
    JOIN public.order_items i ON i.order_id = o.id
    CROSS JOIN LATERAL to_jsonb(o) oj
    CROSS JOIN LATERAL to_jsonb(i) j
    WHERE upper(btrim(coalesce(o.customer_name,''))) = upper(btrim(p_party))
      AND lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','canceled','rejected','draft','deleted')
      AND btrim(coalesce(j->>'sku_name','')) <> ''
  ), g AS (
    SELECT l.k, max(l.d) AS ld, min(l.d) AS fd, count(DISTINCT l.oid)::integer AS n FROM l WHERE l.q > 0 GROUP BY l.k
  )
  SELECT g.k, g.ld, coalesce((SELECT sum(l2.q) FROM l l2 WHERE l2.k = g.k AND l2.d = g.ld), 0), g.n, g.fd FROM g;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_sku_last(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_sku_last(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. how many parties bought each SKU in the last 90 days (count only, no names)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_sku_party_count()
RETURNS TABLE(sku_key text, parties integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF public.lwb_push_role() NOT IN ('admin','manager','sales') THEN RETURN; END IF;
  RETURN QUERY
  SELECT upper(btrim(i.sku_name)), count(DISTINCT upper(btrim(o.customer_name)))::integer
  FROM public.orders o JOIN public.order_items i ON i.order_id = o.id
  WHERE lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','canceled','rejected','draft','deleted')
    AND coalesce(o.order_date, o.created_at) > now() - interval '90 days'
    AND btrim(coalesce(i.sku_name,'')) <> '' AND btrim(coalesce(o.customer_name,'')) <> ''
  GROUP BY 1;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_sku_party_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_sku_party_count() TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Party asked rate
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lwb_party_rate_asks (
  id bigserial PRIMARY KEY,
  party_name text NOT NULL,
  party_key text NOT NULL,
  item text NOT NULL,
  item_key text NOT NULL,
  asked_rate numeric(12,2) NOT NULL CHECK (asked_rate > 0),
  our_rate numeric(12,2),
  reason text,
  order_id uuid,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','GIVEN','COUNTER','REJECTED')),
  final_rate numeric(12,2),
  offer_no text,
  decided_by uuid,
  decided_at timestamptz,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_party_rate_asks_party ON public.lwb_party_rate_asks(party_key, created_at DESC);
ALTER TABLE public.lwb_party_rate_asks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_party_rate_asks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_party_rate_asks_id_seq FROM PUBLIC, anon, authenticated;

-- p = {party_name, order_id?, lines:[{item, asked, our_rate?, reason?}]}. One open ask per party + item: a new ask replaces it.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_add(p jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_party text := btrim(coalesce(p->>'party_name',''));
  v_order uuid; v_l jsonb; v_item text; v_rate numeric; v_our numeric; v_n integer := 0;
BEGIN
  IF public.lwb_push_role() NOT IN ('admin','manager','sales') THEN RAISE EXCEPTION 'You cannot send a rate ask.'; END IF;
  IF v_party = '' THEN RAISE EXCEPTION 'Pick the party.'; END IF;
  IF NOT public.lwb_push_party_ok(v_party) THEN RAISE EXCEPTION 'This party is not yours.'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION 'Type the rate the party asks.'; END IF;
  IF jsonb_array_length(p->'lines') > 60 THEN RAISE EXCEPTION 'At most 60 rates at once.'; END IF;
  BEGIN v_order := nullif(p->>'order_id','')::uuid; EXCEPTION WHEN others THEN v_order := NULL; END;
  FOR v_l IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    v_item := left(upper(regexp_replace(btrim(coalesce(v_l->>'item','')), '\s+', ' ', 'g')), 120);
    IF v_item = '' THEN CONTINUE; END IF;
    BEGIN v_rate := (v_l->>'asked')::numeric; EXCEPTION WHEN others THEN v_rate := NULL; END;
    IF v_rate IS NULL OR v_rate <= 0 THEN RAISE EXCEPTION 'Enter the asked rate for %.', v_item; END IF;
    BEGIN v_our := nullif(v_l->>'our_rate','')::numeric; EXCEPTION WHEN others THEN v_our := NULL; END;
    DELETE FROM public.lwb_party_rate_asks
     WHERE party_key = upper(btrim(v_party)) AND item_key = upper(regexp_replace(btrim(v_item), '\s+', ' ', 'g')) AND status = 'PENDING';
    INSERT INTO public.lwb_party_rate_asks(party_name, party_key, item, item_key, asked_rate, our_rate, reason, order_id)
    VALUES (v_party, upper(btrim(v_party)), v_item, upper(regexp_replace(btrim(v_item), '\s+', ' ', 'g')), round(v_rate, 2),
            round(v_our, 2), left(nullif(btrim(coalesce(v_l->>'reason','')), ''), 200), v_order);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_ask_add(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_ask_add(jsonb) TO authenticated;

-- Asks of one party: every PENDING one + decided ones of the last 60 days, newest first.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_list(p_party text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF btrim(coalesce(p_party,'')) = '' OR NOT public.lwb_push_party_ok(p_party) THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', a.id, 'item', a.item, 'item_key', a.item_key, 'asked', a.asked_rate, 'our_rate', a.our_rate,
             'reason', a.reason, 'status', a.status, 'final_rate', a.final_rate, 'offer_no', a.offer_no, 'order_id', a.order_id,
             'at', a.created_at, 'decided_at', a.decided_at,
             'by', (SELECT coalesce(nullif(btrim(u.full_name),''), u.role) FROM public.user_profiles u WHERE u.id = a.created_by))
           ORDER BY a.created_at DESC)
    FROM public.lwb_party_rate_asks a
    WHERE a.party_key = upper(btrim(p_party)) AND (a.status = 'PENDING' OR a.decided_at > now() - interval '60 days')), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_ask_list(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_ask_list(text) TO authenticated;

-- Sales Head / Admin: GIVE (asked rate) / COUNTER (p_rate) -> Party Rate Offer from today, continuous; REJECT -> closed.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_decide(p_id bigint, p_action text, p_rate numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  a public.lwb_party_rate_asks%ROWTYPE; v_act text := upper(btrim(coalesce(p_action,'')));
  v_rate numeric; v_date date; v_id bigint; v_no text; v_n integer;
BEGIN
  IF public.lwb_push_role() NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Only Sales Head / Admin can decide a rate ask.'; END IF;
  SELECT * INTO a FROM public.lwb_party_rate_asks WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rate ask not found.'; END IF;
  IF a.status <> 'PENDING' THEN RAISE EXCEPTION 'This rate ask is already decided.'; END IF;
  IF v_act = 'REJECT' THEN
    UPDATE public.lwb_party_rate_asks SET status = 'REJECTED', decided_by = auth.uid(), decided_at = now() WHERE id = p_id;
    RETURN jsonb_build_object('status', 'REJECTED');
  END IF;
  IF v_act NOT IN ('GIVE','COUNTER') THEN RAISE EXCEPTION 'Pick Give, Counter or Reject.'; END IF;
  v_rate := CASE WHEN v_act = 'GIVE' THEN a.asked_rate ELSE p_rate END;
  IF v_rate IS NULL OR v_rate <= 0 THEN RAISE EXCEPTION 'Enter the counter rate.'; END IF;

  -- Party Rate Offer from today (same numbering as the Rate card save)
  v_date := public.lwb_party_rate_today();
  PERFORM pg_advisory_xact_lock(hashtext('lwb_party_rate_offer_no'));
  SELECT count(*) + 1 INTO v_n FROM public.lwb_party_rate_offers WHERE offer_no LIKE 'RO-' || to_char(v_date, 'DDMM') || '-%'
     AND extract(year FROM offer_date) = extract(year FROM v_date);
  LOOP
    v_no := 'RO-' || to_char(v_date, 'DDMM') || '-' || lpad(v_n::text, 2, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.lwb_party_rate_offers WHERE offer_no = v_no);
    v_n := v_n + 1;
  END LOOP;
  INSERT INTO public.lwb_party_rate_offers(offer_no, party_name, party_key, party_code, offer_date, note, created_by, offer_type, valid_from, valid_to)
  VALUES (v_no, a.party_name, public.lwb_party_rate_key(a.party_name), NULL, v_date,
          'Party asked rate (' || CASE WHEN v_act = 'GIVE' THEN 'given' ELSE 'counter' END || ')', auth.uid(), 'CONTINUOUS', v_date, NULL)
  RETURNING id INTO v_id;
  INSERT INTO public.lwb_party_rate_offer_lines(offer_id, line_no, item, item_key, rate, note, landing)
  VALUES (v_id, 1, a.item, public.lwb_party_rate_key(a.item), round(v_rate, 2), 'Party asked ₹' || a.asked_rate, NULL);

  UPDATE public.lwb_party_rate_asks SET status = CASE WHEN v_act = 'GIVE' THEN 'GIVEN' ELSE 'COUNTER' END,
         final_rate = round(v_rate, 2), offer_no = v_no, decided_by = auth.uid(), decided_at = now() WHERE id = p_id;
  RETURN jsonb_build_object('status', CASE WHEN v_act = 'GIVE' THEN 'GIVEN' ELSE 'COUNTER' END, 'offer_no', v_no, 'rate', round(v_rate, 2));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_ask_decide(bigint, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_ask_decide(bigint, text, numeric) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. What the save popup showed for a PO
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lwb_order_push_notes (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL,
  sku_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('NEVER','STOPPED')),
  last_date date,
  added boolean NOT NULL DEFAULT false,
  qty numeric(12,2),
  reason text,
  asked_rate numeric(12,2),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lwb_order_push_notes_order ON public.lwb_order_push_notes(order_id);
ALTER TABLE public.lwb_order_push_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_order_push_notes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_order_push_notes_id_seq FROM PUBLIC, anon, authenticated;

-- Only the login that made the PO (or Sales Head / Admin), once per PO.
CREATE OR REPLACE FUNCTION public.lwb_order_push_save(p_order_id uuid, p_rows jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_r jsonb; v_n integer := 0; v_by uuid;
BEGIN
  IF public.lwb_push_role() NOT IN ('admin','manager','sales') THEN RAISE EXCEPTION 'Not allowed.'; END IF;
  SELECT o.created_by INTO v_by FROM public.orders o WHERE o.id = p_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PO not found.'; END IF;
  IF public.lwb_push_role() = 'sales' AND v_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Not your PO.'; END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_order_push_notes WHERE order_id = p_order_id) THEN RETURN 0; END IF;
  FOR v_r IN SELECT * FROM jsonb_array_elements(p_rows) LIMIT 40 LOOP
    IF btrim(coalesce(v_r->>'sku','')) = '' OR upper(coalesce(v_r->>'kind','')) NOT IN ('NEVER','STOPPED') THEN CONTINUE; END IF;
    INSERT INTO public.lwb_order_push_notes(order_id, sku_name, kind, last_date, added, qty, reason, asked_rate)
    VALUES (p_order_id, left(btrim(v_r->>'sku'), 200), upper(v_r->>'kind'),
            CASE WHEN coalesce(v_r->>'last','') ~ '^\d{4}-\d{2}-\d{2}$' THEN (v_r->>'last')::date END,
            coalesce((v_r->>'added')::boolean, false),
            CASE WHEN coalesce(v_r->>'qty','') ~ '^\d+(\.\d+)?$' THEN (v_r->>'qty')::numeric END,
            left(nullif(btrim(coalesce(v_r->>'reason','')), ''), 200),
            CASE WHEN coalesce(v_r->>'asked','') ~ '^\d+(\.\d+)?$' AND (v_r->>'asked')::numeric > 0 THEN (v_r->>'asked')::numeric END);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_order_push_save(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_order_push_save(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_order_push_get(p_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_by uuid;
BEGIN
  SELECT o.created_by INTO v_by FROM public.orders o WHERE o.id = p_order_id;
  IF public.lwb_push_role() NOT IN ('admin','manager') AND (v_by IS NULL OR v_by IS DISTINCT FROM auth.uid()) THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('sku', n.sku_name, 'kind', n.kind, 'last', n.last_date, 'added', n.added,
                    'qty', n.qty, 'reason', n.reason, 'asked', n.asked_rate) ORDER BY n.added DESC, n.kind, n.sku_name)
                   FROM public.lwb_order_push_notes n WHERE n.order_id = p_order_id), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_order_push_get(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_order_push_get(uuid) TO authenticated;

COMMIT;

-- LUXURY WRIST BRAND ERP — RATES BY PARTY GRADE ONLY (Mohit, 31 Dec 2026; new rates in the market from 1 Jan 2027)
--
-- Runs by itself when merged to main. Safe to run again. No row, rate or old bill is deleted.
--   1. Old rate rules by party / transport / weight are switched off: Shree Jagdish Traders, Self pickup, Below 3 ton
--      (11 Pallet vehicle and Direct vehicle were off already). The base row is the List rate, for any weight.
--   2. A graded party gets the rate of its own grade on every order: the weight / transport / pallet conditions of the
--      grades are removed (before: a B party with an order below 3,000 kg got the rate of C+, C or Case sale).
--   3. No grade = no Coca-Cola rate. Admin and every Sales Head get one task with the parties that need a grade (Coca-Cola
--      brand, a Coca-Cola order in the last 60 days, or asked from New PO) and pick it there; the task closes by itself. The website / WhatsApp order page follows: no last PO rate for them.
--   4. A grade rate changes = the older own rate of a party of that grade ends for that pack, so everybody gets the new
--      rate. An own rate given after the change is used as before.
--   5. On the 1st of every month Admin gets the task "New grade-wise rate list", with a link to All Listings.
-- To undo 1 and 2: active = true on s1, s2, s4; base row '3 & 4 TON', min_kg 3000; A+ DIRECT VEHICLE and 1 pallet, A 1 pallet,
--   B+ SELF PICKUP 3000 kg, B 3000 kg, C+ SELF PICKUP 1500 kg, C 1500 kg.

BEGIN;

-- ---------- 1. old rules off ----------
UPDATE public.lwb_rate_slabs SET active = false, updated_at = now()
 WHERE kind = 'rule' AND NOT is_base AND active;
UPDATE public.lwb_rate_slabs SET name = 'LIST RATE', party = NULL, transport = NULL, min_kg = NULL, below_kg = NULL, min_pallets = NULL, updated_at = now()
 WHERE is_base AND (name <> 'LIST RATE' OR party IS NOT NULL OR transport IS NOT NULL OR min_kg IS NOT NULL OR below_kg IS NOT NULL OR min_pallets IS NOT NULL);

-- ---------- 2. own grade on every order ----------
UPDATE public.lwb_rate_slabs
   SET transport = NULL, min_kg = NULL, below_kg = NULL, min_pallets = NULL, updated_at = now(),
       note = CASE WHEN note IN ('Best grade: direct vehicle, pallet order', 'Pallet order', 'Self pickup, 3 ton and more', '3 ton and more',
                                 'Self pickup, 1.5 ton and more', '1.5 ton and more') THEN NULL ELSE note END
 WHERE kind = 'grade' AND (transport IS NOT NULL OR min_kg IS NOT NULL OR below_kg IS NOT NULL OR min_pallets IS NOT NULL);

-- The List rate is on no page any more. It stays only as the rate the free bottles of a pack are counted at (our margin on them
-- comes off the landing) and follows grade C when that is changed in All Listings. A pack without one takes its grade C rate.
UPDATE public.lwb_rate_packs k SET slab3_rate = r.rate, updated_at = now()
  FROM public.lwb_rate_slab_rates r JOIN public.lwb_rate_slabs s ON s.code = r.code AND s.kind = 'grade' AND s.name = 'C'
 WHERE r.pack_id = k.id AND r.rate > 0 AND coalesce(k.slab3_rate, 0) <= 0;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.lwb_rate_slabs WHERE kind = 'rule' AND active AND NOT is_base) THEN RAISE EXCEPTION 'An old rate rule is still on.'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_rate_slabs) AND (SELECT count(*) FROM public.lwb_rate_slabs WHERE is_base AND active) <> 1 THEN RAISE EXCEPTION 'The List rate row is missing.'; END IF;
END $$;

-- ---------- 3. party without a grade: task for Admin and Sales Head ----------
CREATE TABLE IF NOT EXISTS public.lwb_party_grade_asks (
  customer_id uuid PRIMARY KEY, asked_by uuid, asked_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.lwb_party_grade_asks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_party_grade_asks FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_party_grade_need_rows()
RETURNS TABLE(id uuid, name text, city text, last_order date) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT c.id, c.customer_name, c.city, o.d
    FROM public.lwb_customer_master c
    LEFT JOIN (SELECT upper(btrim(x.customer_name)) AS k, max((x.order_date AT TIME ZONE 'Asia/Kolkata')::date) AS d
                 FROM public.orders x
                WHERE x.order_date > now() - interval '60 days' AND lower(coalesce(x.status, '')) NOT IN ('cancelled', 'canceled', 'rejected')
                  AND EXISTS (SELECT 1 FROM public.order_items i JOIN public.lwb_rate_pack_skus s ON s.sku_key = upper(btrim(i.sku_name)) WHERE i.order_id = x.id)
                GROUP BY 1) o ON o.k = upper(btrim(c.customer_name))
   WHERE c.is_active AND NOT coalesce(c.is_cash_sale, false) AND nullif(to_jsonb(c)->>'merged_into', '') IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.lwb_rate_slabs g WHERE g.code = c.rate_slab_code AND g.kind = 'grade')
     AND ((public.lwb_party_brand_ids()->>'coke')::uuid = ANY(coalesce(c.brand_ids, '{}')) OR o.d IS NOT NULL
          OR EXISTS (SELECT 1 FROM public.lwb_party_grade_asks a WHERE a.customer_id = c.id))
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_grade_need_rows() FROM PUBLIC, anon, authenticated;

-- One open task for Admin and each Sales Head while a party needs a grade; closed when none is left.
CREATE OR REPLACE FUNCTION public.lwb_party_grade_task_sync()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE a record; v_n integer; v_names text; v_ids jsonb; v_due date;
BEGIN
  SELECT count(*), string_agg('• ' || n.name, E'\n' ORDER BY n.name) FILTER (WHERE n.rn <= 25), coalesce(jsonb_agg(n.id ORDER BY n.name), '[]'::jsonb)
    INTO v_n, v_names, v_ids
    FROM (SELECT r.id, r.name, row_number() OVER (ORDER BY r.name) AS rn FROM public.lwb_party_grade_need_rows() r) n;
  FOR a IN SELECT p.id FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) IN ('admin', 'manager') LOOP
    SELECT t.due_date INTO v_due FROM public.lwb_tasks t WHERE t.auto_key = 'PARTY_GRADE_NEED' AND t.assigned_to = a.id AND t.status IN ('OPEN', 'IN_PROGRESS') ORDER BY t.id DESC LIMIT 1;
    PERFORM public.lwb_task_auto_put('PARTY_GRADE_NEED', a.id,
      'Set the grade of ' || v_n || CASE WHEN v_n = 1 THEN ' party' ELSE ' parties' END,
      'A party without a grade gets no Coca-Cola rate in New PO. Pick the grade below; the rate of that grade is used at once. This task closes by itself when every party has a grade.' || E'\n\n' || coalesce(v_names, '')
        || CASE WHEN v_n > 25 THEN E'\n+ ' || (v_n - 25) || ' more' ELSE '' END,
      coalesce(v_due, (now() AT TIME ZONE 'Asia/Kolkata')::date), 'tasks.html', jsonb_build_object('parties', v_ids), NULL, v_n > 0);
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_grade_task_sync() FROM PUBLIC, anon, authenticated;

-- The list inside the task.
CREATE OR REPLACE FUNCTION public.lwb_party_grade_need()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_party_slab_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can set the grade.'; END IF;
  RETURN jsonb_build_object(
    'grades', coalesce((SELECT jsonb_agg(jsonb_build_object('code', s.code, 'name', s.name) ORDER BY s.sort_no, s.code) FROM public.lwb_rate_slabs s WHERE s.kind = 'grade' AND s.active), '[]'::jsonb),
    'parties', coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.name) FROM public.lwb_party_grade_need_rows() r), '[]'::jsonb));
END;
$fn$;

-- New PO: a Coca-Cola line for a party without a grade puts the party in the task at once.
CREATE OR REPLACE FUNCTION public.lwb_party_grade_ask(p_customer uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active) THEN RAISE EXCEPTION 'Login needed.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lwb_customer_master c WHERE c.id = p_customer AND c.is_active AND c.rate_slab_code IS NULL AND NOT coalesce(c.is_cash_sale, false)) THEN RETURN false; END IF;
  INSERT INTO public.lwb_party_grade_asks(customer_id, asked_by) VALUES (p_customer, auth.uid()) ON CONFLICT (customer_id) DO NOTHING;
  PERFORM public.lwb_party_grade_task_sync();
  RETURN true;
END;
$fn$;

-- Grade picked in the task or in New PO: saved with the Coca-Cola brand (any other brand stays), task updated.
CREATE OR REPLACE FUNCTION public.lwb_party_grade_give(p_customer uuid, p_grade text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_raj boolean;
BEGIN
  SELECT (public.lwb_party_brand_ids()->>'raj')::uuid = ANY(coalesce(c.brand_ids, '{}')) INTO v_raj FROM public.lwb_customer_master c WHERE c.id = p_customer;
  PERFORM public.lwb_party_brand_grade_save(p_customer, CASE WHEN v_raj THEN 'BOTH' ELSE 'COKE' END, p_grade);   -- checks Admin / Sales Head and the grade
  RETURN public.lwb_party_grade_task_sync();
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_grade_need(), public.lwb_party_grade_ask(uuid), public.lwb_party_grade_give(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_grade_need(), public.lwb_party_grade_ask(uuid), public.lwb_party_grade_give(uuid, text) TO authenticated;

-- Website / WhatsApp orders: a party without a grade gets no Coca-Cola rate there either (before: its last PO rate).
DO $web$
DECLARE r record; v text; v_new text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.lwb_web_order_quote(text,jsonb,text)', $q$IF v_rate IS NULL AND v_party <> '' THEN$q$,
       $q$IF v_rate IS NULL AND v_party <> '' AND (v_g.code IS NOT NULL OR NOT EXISTS (SELECT 1 FROM public.lwb_rate_pack_skus ng WHERE ng.sku_key = upper(btrim(r->>'sku')))) THEN$q$),
      ('public.lwb_web_order_rates(text,text)', $q$LEFT JOIN last l ON l.sku_key = upper(btrim(s.sku_name))$q$,
       $q$LEFT JOIN last l ON l.sku_key = upper(btrim(s.sku_name)) AND (p_code IS NOT NULL OR NOT EXISTS (SELECT 1 FROM public.lwb_rate_pack_skus ng WHERE ng.sku_key = upper(btrim(s.sku_name))))$q$)
    ) AS t(fn, old, new) LOOP
    CONTINUE WHEN to_regprocedure(r.fn) IS NULL;
    v := pg_get_functiondef(r.fn::regprocedure);
    CONTINUE WHEN position('lwb_rate_pack_skus ng' IN v) > 0;
    v_new := replace(v, r.old, r.new);
    IF v_new = v THEN RAISE EXCEPTION '% is not as expected.', r.fn; END IF;
    EXECUTE v_new;
  END LOOP;
END $web$;

-- ---------- 4. new grade rate = older own rate of that pack ends ----------
ALTER TABLE public.lwb_party_rate_offer_lines ADD COLUMN IF NOT EXISTS ended_at timestamptz;

-- Readers leave ended lines out. They carry a filter added by other files, so only the join is changed here.
DO $do$
DECLARE r record; v text; v_new text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.lwb_party_offer_rate_rows(text,uuid,text)', 'JOIN public.lwb_party_rate_offer_lines l ON l.offer_id = o.id', 'JOIN public.lwb_party_rate_offer_lines l ON l.offer_id = o.id AND l.ended_at IS NULL'),
      ('public.lwb_pack_party_rates(uuid[])', 'JOIN public.lwb_party_rate_offers o ON o.id = l.offer_id', 'JOIN public.lwb_party_rate_offers o ON o.id = l.offer_id AND l.ended_at IS NULL'),
      ('public.lwb_party_rate_last(text)', 'JOIN public.lwb_party_rate_offers o ON o.id = l.offer_id', 'JOIN public.lwb_party_rate_offers o ON o.id = l.offer_id AND l.ended_at IS NULL'),
      ('public.lwb_party_rate_offer_list(integer,text)', $q$'rate', l.rate, 'note'$q$, $q$'rate', l.rate, 'ended_at', l.ended_at, 'note'$q$)
    ) AS t(fn, old, new) LOOP
    v := pg_get_functiondef(r.fn::regprocedure);
    IF position('ended_at' IN v) > 0 THEN CONTINUE; END IF;
    v_new := replace(v, r.old, r.new);
    IF v_new = v THEN RAISE EXCEPTION '% is not as expected.', r.fn; END IF;
    EXECUTE v_new;
  END LOOP;
END $do$;

CREATE OR REPLACE FUNCTION public.lwb_party_offer_follow_grade()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_keys text[]; v_key text; v_ids bigint[];
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.rate IS NOT DISTINCT FROM OLD.rate THEN RETURN NEW; END IF;
  SELECT public.lwb_party_rate_key(pk.pack_name) INTO v_key FROM public.lwb_rate_packs pk WHERE pk.id = NEW.pack_id;
  IF v_key IS NULL OR NEW.rate IS NULL THEN RETURN NEW; END IF;
  -- Own rates of the parties of this grade end for this pack (Mohit, 31 Dec 2026): all of them get the new grade rate.
  SELECT array_agg(DISTINCT k) INTO v_keys FROM (SELECT v_key AS k UNION SELECT public.lwb_party_rate_key(s.sku_key) FROM public.lwb_rate_pack_skus s WHERE s.pack_id = NEW.pack_id) x;
  WITH e AS (
    UPDATE public.lwb_party_rate_offer_lines l SET ended_at = now()
      FROM public.lwb_party_rate_offers o
     WHERE o.id = l.offer_id AND l.ended_at IS NULL AND l.item_key = ANY(v_keys)
       AND o.status = 'ACTIVE' AND public.lwb_party_rate_state(o) = 'RUNNING'
       AND (SELECT c.rate_slab_code FROM public.lwb_customer_master c WHERE c.rate_slab_code IS NOT NULL
             AND public.lwb_party_rate_key(c.customer_name) = o.party_key ORDER BY c.rate_slab_at DESC NULLS LAST LIMIT 1) = NEW.code
    RETURNING l.offer_id)
  SELECT array_agg(DISTINCT offer_id) INTO v_ids FROM e;
  -- Nothing left in it: the whole party rate is closed, with the reason.
  UPDATE public.lwb_party_rate_offers o SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_note = 'Ended: new grade rate'
   WHERE o.id = ANY(v_ids) AND NOT EXISTS (SELECT 1 FROM public.lwb_party_rate_offer_lines l WHERE l.offer_id = o.id AND l.ended_at IS NULL);
  -- A line that follows another grade (± difference), or starts later, moves with that grade as before.
  UPDATE public.lwb_party_rate_offer_lines l SET rate = greatest(round(NEW.rate + coalesce(l.diff, 0), 2), 0)
    FROM public.lwb_party_rate_offers o
   WHERE o.id = l.offer_id AND l.grade_code = NEW.code AND l.item_key = v_key AND l.ended_at IS NULL
     AND l.rate IS DISTINCT FROM greatest(round(NEW.rate + coalesce(l.diff, 0), 2), 0)
     AND o.status = 'ACTIVE' AND public.lwb_party_rate_state(o) IN ('RUNNING','UPCOMING');
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_party_offer_follow_grade() FROM PUBLIC, anon, authenticated;

-- ---------- 5. monthly task for Admin ----------
CREATE OR REPLACE FUNCTION public.lwb_rate_month_task()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE a record; v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_key text; v_n integer := 0;
BEGIN
  IF extract(day FROM v_today) > 3 THEN RETURN 0; END IF;   -- the 1st; the 2nd and 3rd only when the 1st was missed
  v_key := 'RATE_LIST_' || to_char(v_today, 'YYYY_MM');
  FOR a IN SELECT p.id FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'admin' LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.auto_key = v_key AND t.assigned_to = a.id);
    PERFORM public.lwb_task_auto_put(v_key, a.id, 'New grade-wise rate list: ' || to_char(v_today, 'FMMonth YYYY'),
      E'1. Open All Listings and check the landing of each pack in the calculator.\n2. Change the grade rates with the A / B button of each pack.\n3. Mark this task done.\n\nAs soon as you save, every party gets the new rate of its grade in New PO. An older own rate of a party ends for that pack.',
      v_today, 'listings.html', NULL, NULL, true);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_month_task() FROM PUBLIC, anon, authenticated;

COMMIT;

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('lwb_rate_month_task', '30 2 1-3 * *', 'SELECT public.lwb_rate_month_task()');   -- 8:00 AM IST
    PERFORM cron.schedule('lwb_party_grade_task_sync', '9-59/10 * * * *', 'SELECT public.lwb_party_grade_task_sync()');
  END IF;
END $do$;
SELECT public.lwb_party_grade_task_sync();
SELECT public.lwb_rate_month_task();   -- when this file runs on the 1st to 3rd, this month's task is made now

NOTIFY pgrst, 'reload schema';

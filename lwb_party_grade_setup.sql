-- LUXURY WRIST BRAND ERP — PARTY GRADE (A+ … CASE SALE) = FIXED RATE, LOWER RATE ASK, LANDING CHANGE TASK (4 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_rate_slabs_setup.sql, lwb_party_slab_setup.sql and
-- lwb_task_management_setup.sql). Safe to run again. Nothing is dropped.
--
-- Mohit asked (4 Dec 2026, chose "Grade ladder + weight"):
--   * Every party gets a grade: A+, A, B+, B, C+, C, CASE SALE. Each grade is a slab (lwb_rate_slabs.kind = 'grade')
--     with one rate per pack (Slab Rate page). A grade can have a condition (KG from / Pallets from / Transport):
--     when the order does not meet it, the next grade down is used (ladder, top = best). Party's grade is the
--     existing fixed slab of the party (lwb_customer_master.rate_slab_code); Sales Head may now set it too.
--   * Focus parties (Team Target, lwb_target_focus, today) get the FOCUS PARTY rate (kind = 'focus') when it is set.
--   * PO Entry fills the rate by itself for a graded party; a salesman may go higher, never lower. Lower = "Ask lower
--     rate": the line keeps the fixed rate, the asked rate + reason wait for Admin / Sales Head (bell + task).
--     lwb_rate_ask_list() / lwb_rate_ask_decide(item, ok, keep): Approve puts the asked rate on the line (PO not yet
--     approved) and can keep it as a Party Rate Offer for next time.
--   * A Rate Ledger entry that changes a landing gives Admin + Sales Head one task "Verify rates: landing changed"
--     (packs, grade rates now below min margin); rate-recheck.js shows it as a popup until marked done.
-- Only slab, party grade, order line ask, task and bell rows are written. No stock, bill, ledger or Tally change.

BEGIN;

ALTER TABLE public.lwb_rate_slabs ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'rule';
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lwb_rate_slabs_kind_chk') THEN
    ALTER TABLE public.lwb_rate_slabs ADD CONSTRAINT lwb_rate_slabs_kind_chk CHECK (kind IN ('rule','grade','focus'));
  END IF;
END $c$;

ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS asked_rate numeric(12,2);
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS ask_note text;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS ask_status text;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS ask_by uuid;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS ask_at timestamptz;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS ask_decided_by uuid;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS ask_decided_at timestamptz;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS ask_fixed_rate numeric(12,2);

-- One-time seed: the grades and the focus slab. Slabs already named A+ … C / CASE SALE become grades (their
-- conditions stay); missing ones are added at the bottom, ON, with no rate typed yet.
DO $seed$
DECLARE v_n integer; r record; v_sort integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.lwb_rate_slabs WHERE kind IN ('grade','focus')) THEN RETURN; END IF;
  SELECT coalesce(max(substring(code from 2)::integer), 0), coalesce(max(sort_no), 0) INTO v_n, v_sort FROM public.lwb_rate_slabs;
  FOR r IN SELECT * FROM (VALUES
      (1, 'A+', 'Best grade: direct vehicle, pallet order', 'DIRECT VEHICLE', NULL::numeric, 1::numeric),
      (2, 'A', 'Pallet order', NULL, NULL, 1),
      (3, 'B+', 'Self pickup, 3 ton and more', 'SELF PICKUP', 3000, NULL),
      (4, 'B', '3 ton and more', NULL, 3000, NULL),
      (5, 'C+', 'Self pickup, 1.5 ton and more', 'SELF PICKUP', 1500, NULL),
      (6, 'C', '1.5 ton and more', NULL, 1500, NULL),
      (7, 'CASE SALE', 'Small orders (a few cases)', NULL, NULL, NULL)) g(no, name, note, tp, kg, pal)
  LOOP
    IF EXISTS (SELECT 1 FROM public.lwb_rate_slabs s WHERE upper(btrim(s.name)) = r.name OR (r.name = 'CASE SALE' AND upper(btrim(s.name)) = 'CASH SALE')) THEN
      UPDATE public.lwb_rate_slabs s SET kind = 'grade', is_base = false, party = NULL
       WHERE (upper(btrim(s.name)) = r.name OR (r.name = 'CASE SALE' AND upper(btrim(s.name)) = 'CASH SALE')) AND NOT s.is_base;
    ELSE
      v_n := v_n + 1; v_sort := v_sort + 1;
      INSERT INTO public.lwb_rate_slabs (code, sort_no, name, note, transport, min_kg, min_pallets, diff, is_base, in_image, active, kind)
      VALUES ('s' || v_n, v_sort, r.name, r.note, r.tp, r.kg, r.pal, 0, false, false, true, 'grade');
    END IF;
  END LOOP;
  v_n := v_n + 1; v_sort := v_sort + 1;
  INSERT INTO public.lwb_rate_slabs (code, sort_no, name, note, diff, is_base, in_image, active, kind)
  VALUES ('s' || v_n, v_sort, 'FOCUS PARTY', 'Team Target focus parties: one rate for all of them while they are in focus', 0, false, false, true, 'focus');
END $seed$;

-- Admin and Sales Head may set a party's grade (Mohit, 4 Dec 2026), plus anyone Admin ticked before.
CREATE OR REPLACE FUNCTION public.lwb_party_slab_editor()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
    AND (lower(btrim(p.role)) IN ('admin','manager')
         OR p.id = ANY(coalesce((SELECT s.party_slab_editors FROM public.lwb_rate_settings s WHERE s.id = 1), '{}'))));
$fn$;

-- Slab List save: same as before, plus the kind (rule / grade / focus); a slab sent without kind keeps its kind.
CREATE OR REPLACE FUNCTION public.lwb_rate_slabs_save(p_slabs jsonb, p_rates jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v jsonb; i integer := 0; v_codes text[] := '{}'; v_tr text; v_kind text;
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can change the slab list.'; END IF;
  IF jsonb_typeof(p_slabs) <> 'array' OR jsonb_array_length(p_slabs) = 0 THEN RAISE EXCEPTION 'Slab list is empty.'; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(p_slabs) x WHERE (x->>'is_base')::boolean AND coalesce((x->>'active')::boolean, true)) <> 1 THEN
    RAISE EXCEPTION 'Mark exactly one slab (ON) as Base.';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(p_slabs) x WHERE x->>'kind' = 'focus') > 1 THEN RAISE EXCEPTION 'Only one Focus party slab.'; END IF;
  FOR v IN SELECT x FROM jsonb_array_elements(p_slabs) x LOOP
    i := i + 1;
    IF coalesce(v->>'code','') !~ '^s[0-9]+$' THEN RAISE EXCEPTION 'Wrong slab code %.', v->>'code'; END IF;
    IF btrim(coalesce(v->>'name','')) = '' THEN RAISE EXCEPTION 'Slab % has no name.', i; END IF;
    IF (v->>'code') = ANY(v_codes) THEN RAISE EXCEPTION 'Slab % is twice in the list.', v->>'code'; END IF;
    v_tr := nullif(upper(btrim(coalesce(v->>'transport',''))), '');
    IF v_tr IS NOT NULL AND v_tr NOT IN ('SELF PICKUP','DELIVERY','DIRECT VEHICLE') THEN RAISE EXCEPTION 'Wrong transport %.', v_tr; END IF;
    v_kind := nullif(v->>'kind', '');
    IF v_kind IS NOT NULL AND v_kind NOT IN ('rule','grade','focus') THEN RAISE EXCEPTION 'Wrong slab kind %.', v_kind; END IF;
    IF v_kind IN ('grade','focus') AND coalesce((v->>'is_base')::boolean, false) THEN RAISE EXCEPTION 'A grade can not be the Base slab.'; END IF;
    v_codes := v_codes || (v->>'code');
    INSERT INTO public.lwb_rate_slabs AS s (code, sort_no, name, party, transport, min_kg, below_kg, min_pallets, diff, is_base, in_image, active, note, kind, updated_at, updated_by)
    VALUES (v->>'code', i, upper(btrim(v->>'name')),
      CASE WHEN coalesce(v_kind, 'rule') = 'rule' THEN nullif(upper(btrim(coalesce(v->>'party',''))), '') END, v_tr,
      nullif(v->>'min_kg','')::numeric, nullif(v->>'below_kg','')::numeric, nullif(v->>'min_pallets','')::numeric,
      CASE WHEN (v->>'is_base')::boolean THEN 0 ELSE coalesce(nullif(v->>'diff','')::numeric, 0) END,
      coalesce((v->>'is_base')::boolean, false), coalesce((v->>'in_image')::boolean, true), coalesce((v->>'active')::boolean, true),
      nullif(left(btrim(coalesce(v->>'note','')), 200), ''), coalesce(v_kind, 'rule'), now(), auth.uid())
    ON CONFLICT (code) DO UPDATE SET sort_no = EXCLUDED.sort_no, name = EXCLUDED.name, party = EXCLUDED.party, transport = EXCLUDED.transport,
      min_kg = EXCLUDED.min_kg, below_kg = EXCLUDED.below_kg, min_pallets = EXCLUDED.min_pallets, diff = EXCLUDED.diff,
      is_base = EXCLUDED.is_base, in_image = EXCLUDED.in_image, active = EXCLUDED.active,
      note = CASE WHEN v ? 'note' THEN EXCLUDED.note ELSE s.note END,
      kind = CASE WHEN v_kind IS NOT NULL THEN v_kind ELSE s.kind END, updated_at = now(), updated_by = auth.uid();
  END LOOP;
  PERFORM set_config('lwb.party_slab_set', '1', true);
  UPDATE public.lwb_customer_master SET rate_slab_code = NULL, rate_slab_by = auth.uid(), rate_slab_at = now()
   WHERE rate_slab_code IS NOT NULL AND NOT (rate_slab_code = ANY(v_codes));
  PERFORM set_config('lwb.party_slab_set', '', true);
  DELETE FROM public.lwb_rate_slabs WHERE NOT (code = ANY(v_codes));
  DELETE FROM public.lwb_rate_slab_rates;
  INSERT INTO public.lwb_rate_slab_rates (pack_id, code, rate)
  SELECT DISTINCT ON ((x->>'pack_id')::uuid, x->>'code') (x->>'pack_id')::uuid, x->>'code', (x->>'rate')::numeric
  FROM jsonb_array_elements(coalesce(p_rates, '[]'::jsonb)) x
  WHERE nullif(x->>'rate','')::numeric > 0 AND (x->>'code') = ANY(v_codes)
    AND EXISTS (SELECT 1 FROM public.lwb_rate_packs p WHERE p.id = (x->>'pack_id')::uuid);
END;
$fn$;

-- Grade ladder: from the party's grade down, the first ON grade whose condition the order meets; none = the last grade.
CREATE OR REPLACE FUNCTION public.lwb_rate_grade_pick(p_party text, p_transport text, p_kg numeric, p_pallets numeric)
RETURNS public.lwb_rate_slabs LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_start public.lwb_rate_slabs%ROWTYPE; v public.lwb_rate_slabs%ROWTYPE; v_tp text := upper(btrim(split_part(coalesce(p_transport,''), '|', 1)));
BEGIN
  SELECT s.* INTO v_start FROM public.lwb_rate_slabs s
  WHERE s.kind = 'grade' AND s.code = (SELECT c.rate_slab_code FROM public.lwb_customer_master c
                                       WHERE c.rate_slab_code IS NOT NULL AND upper(btrim(c.customer_name)) = upper(btrim(coalesce(p_party,'')))
                                       ORDER BY c.rate_slab_at DESC NULLS LAST LIMIT 1);
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT s.* INTO v FROM public.lwb_rate_slabs s
  WHERE s.kind = 'grade' AND s.active AND (s.sort_no, s.code) >= (v_start.sort_no, v_start.code)
    AND (s.transport IS NULL OR v_tp = s.transport)
    AND (s.min_kg IS NULL OR coalesce(p_kg,0) >= s.min_kg)
    AND (s.below_kg IS NULL OR coalesce(p_kg,0) < s.below_kg)
    AND (s.min_pallets IS NULL OR coalesce(p_pallets,0) >= s.min_pallets)
  ORDER BY s.sort_no, s.code LIMIT 1;
  IF FOUND THEN RETURN v; END IF;
  SELECT s.* INTO v FROM public.lwb_rate_slabs s
  WHERE s.kind = 'grade' AND s.active AND (s.sort_no, s.code) >= (v_start.sort_no, v_start.code)
  ORDER BY s.sort_no DESC, s.code DESC LIMIT 1;
  RETURN v;
END;
$fn$;

-- The slab of an order: party's grade (ladder), else the party's fixed slab (when ON), else the first ON rule slab.
CREATE OR REPLACE FUNCTION public.lwb_rate_slab_pick(p_party text, p_transport text, p_kg numeric, p_pallets numeric)
RETURNS public.lwb_rate_slabs LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v public.lwb_rate_slabs%ROWTYPE;
BEGIN
  v := public.lwb_rate_grade_pick(p_party, p_transport, p_kg, p_pallets);
  IF v.code IS NOT NULL THEN RETURN v; END IF;
  SELECT s.* INTO v FROM public.lwb_rate_slabs s
  WHERE s.active AND s.kind = 'rule' AND s.code = (SELECT c.rate_slab_code FROM public.lwb_customer_master c
                               WHERE c.rate_slab_code IS NOT NULL AND upper(btrim(c.customer_name)) = upper(btrim(coalesce(p_party,'')))
                               ORDER BY c.rate_slab_at DESC NULLS LAST LIMIT 1);
  IF FOUND THEN RETURN v; END IF;
  SELECT s.* INTO v FROM public.lwb_rate_slabs s
  WHERE s.active AND s.kind = 'rule'
    AND (s.party IS NULL OR upper(coalesce(p_party,'')) LIKE '%' || s.party || '%')
    AND (s.transport IS NULL OR upper(btrim(split_part(coalesce(p_transport,''), '|', 1))) = s.transport)
    AND (s.min_kg IS NULL OR coalesce(p_kg,0) >= s.min_kg)
    AND (s.below_kg IS NULL OR (coalesce(p_kg,0) > 0 AND p_kg < s.below_kg))
    AND (s.min_pallets IS NULL OR coalesce(p_pallets,0) >= s.min_pallets)
    AND (s.party IS NOT NULL OR s.transport IS NOT NULL OR s.min_pallets IS NOT NULL OR coalesce(p_kg,0) > 0)
  ORDER BY s.sort_no, s.code LIMIT 1;
  RETURN v;
END;
$fn$;

-- Is this party a focus party today (Team Target)? Any PO Entry login may ask.
CREATE OR REPLACE FUNCTION public.lwb_party_focus_today(p_party text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v boolean := false;
BEGIN
  IF auth.uid() IS NULL OR to_regclass('public.lwb_target_focus') IS NULL THEN RETURN false; END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.lwb_target_focus f WHERE f.focus_date = (now() AT TIME ZONE ''Asia/Kolkata'')::date
             AND upper(btrim(f.party_name)) = upper(btrim($1)))' INTO v USING coalesce(p_party, '');
  RETURN coalesce(v, false);
END;
$fn$;

-- ---------- Lower rate ask (salesman) ----------
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $fn$
DECLARE v_deciding boolean := coalesce(current_setting('lwb.rate_ask_decide', true), '') = '1';
BEGIN
  IF v_deciding THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN  -- decision columns only through lwb_rate_ask_decide
    NEW.ask_decided_by := OLD.ask_decided_by; NEW.ask_decided_at := OLD.ask_decided_at;
    IF NEW.asked_rate IS NOT DISTINCT FROM OLD.asked_rate AND NEW.ask_note IS NOT DISTINCT FROM OLD.ask_note THEN
      NEW.ask_status := OLD.ask_status; NEW.ask_by := OLD.ask_by; NEW.ask_at := OLD.ask_at; NEW.ask_fixed_rate := OLD.ask_fixed_rate;
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.asked_rate IS NULL THEN
    NEW.ask_note := NULL; NEW.ask_status := NULL; NEW.ask_by := NULL; NEW.ask_at := NULL; NEW.ask_fixed_rate := NULL;
    NEW.ask_decided_by := NULL; NEW.ask_decided_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.asked_rate <= 0 THEN RAISE EXCEPTION 'Asked rate must be more than 0.'; END IF;
  IF NEW.rate IS NOT NULL AND NEW.asked_rate >= NEW.rate THEN RAISE EXCEPTION 'Asked rate must be lower than the fixed rate ₹%.', NEW.rate; END IF;
  IF length(btrim(coalesce(NEW.ask_note,''))) < 3 THEN RAISE EXCEPTION 'Write why the party needs a lower rate.'; END IF;
  NEW.ask_note := left(btrim(NEW.ask_note), 300);
  NEW.ask_status := 'PENDING'; NEW.ask_by := auth.uid(); NEW.ask_at := now(); NEW.ask_fixed_rate := NEW.rate;
  NEW.ask_decided_by := NULL; NEW.ask_decided_at := NULL;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_rate_ask_guard ON public.order_items;
CREATE TRIGGER lwb_rate_ask_guard BEFORE INSERT OR UPDATE ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.lwb_rate_ask_guard();

-- One bell + one task per PO for Admin and Sales Head (not the asker), listing every pending ask of that PO.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_tell()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_o public.orders%ROWTYPE; v_lines text; v_title text; v_det text; v_by text; u record; v_id bigint;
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
    v_title := left('Lower rate asked: ' || btrim(coalesce(v_o.customer_name,'')) || ' · ' || coalesce(v_o.order_no,''), 150);
    v_det := left(concat_ws(' · ', v_o.order_no, btrim(v_o.customer_name), coalesce(v_by, v_o.sales_person)) || ' — ' || v_lines ||
                  '. Open Party Rate Offer > Lower rate asks to Approve or Reject.', 2000);
    DELETE FROM public.erp_notifications WHERE order_id = v_o.id AND notification_type = 'RATE_ASK' AND is_read = false;
    FOR u IN SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'Admin') AS name, lower(btrim(p.role)) AS role FROM public.user_profiles p
             WHERE p.active = true AND p.id IS DISTINCT FROM NEW.ask_by AND lower(btrim(p.role)) IN ('admin','manager') LOOP
      INSERT INTO public.erp_notifications (user_id, title, message, notification_type, order_id)
      VALUES (u.id, v_title, left(v_det, 600), 'RATE_ASK', v_o.id);
      IF to_regclass('public.lwb_tasks') IS NOT NULL THEN
        BEGIN
          v_id := NULL;
          SELECT t.id INTO v_id FROM public.lwb_tasks t
           WHERE t.assigned_to = u.id AND t.status IN ('OPEN','IN_PROGRESS') AND t.title = v_title LIMIT 1;
          IF v_id IS NULL THEN
            INSERT INTO public.lwb_tasks(title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
                                         assigned_by, assigned_by_name, assigned_by_role)
            VALUES (v_title, v_det, (now() AT TIME ZONE 'Asia/Kolkata')::date, 'URGENT', u.id, u.name, u.role,
                    coalesce(NEW.ask_by, u.id), coalesce(v_by, 'Salesman'), 'sales');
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
DROP TRIGGER IF EXISTS lwb_rate_ask_tell ON public.order_items;
CREATE CONSTRAINT TRIGGER lwb_rate_ask_tell AFTER INSERT OR UPDATE OF asked_rate, ask_note ON public.order_items
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.lwb_rate_ask_tell();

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
    WHERE i.asked_rate IS NOT NULL
      AND (i.ask_status = 'PENDING' OR i.ask_at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 15), 90))))
  ), '[]'::jsonb);
END;
$fn$;

-- Approve: the asked rate goes on the line (and the PO total) while the PO is not further than approved; "keep" also
-- saves it as a Party Rate Offer (Continuous) for that party's pack. Reject: the line keeps the fixed rate.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_decide(p_item uuid, p_ok boolean, p_keep boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE i public.order_items%ROWTYPE; o public.orders%ROWTYPE; v_pack text; v_offer jsonb; v_left integer;
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can approve a lower rate.'; END IF;
  SELECT * INTO i FROM public.order_items WHERE id = p_item FOR UPDATE;
  IF NOT FOUND OR i.asked_rate IS NULL THEN RAISE EXCEPTION 'This rate ask is not found.'; END IF;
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
    DELETE FROM public.erp_notifications WHERE order_id = o.id AND notification_type = 'RATE_ASK' AND is_read = false;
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

-- ---------- Landing changed -> bell (as before) + one "Verify rates" task for Admin and Sales Head ----------
CREATE OR REPLACE FUNCTION public.lwb_rate_change_bell()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_prev jsonb; v_msg text; v_n integer; v_by text; v_land text; v_low text; v_det text; u record; v_id bigint;
        v_title text := 'Verify rates: landing changed';
BEGIN
  BEGIN
    SELECT h.rows INTO v_prev FROM public.lwb_rate_history h WHERE h.id < NEW.id ORDER BY h.id DESC LIMIT 1;
    WITH n AS (SELECT r->>'name' AS name, r FROM jsonb_array_elements(coalesce(NEW.rows, '[]'::jsonb)) r),
         o AS (SELECT r->>'name' AS name, r FROM jsonb_array_elements(coalesce(v_prev, '[]'::jsonb)) r),
         k AS (SELECT n.name, key, (n.r->>key) AS nv, (o.r->>key) AS ov
               FROM n LEFT JOIN o ON o.name = n.name
               CROSS JOIN LATERAL jsonb_object_keys(n.r) key
               WHERE (key IN ('land','oms','mepd') OR key ~ '^s[0-9]+$') AND (n.r->>key) IS DISTINCT FROM (o.r->>key)),
         p AS (SELECT k.name, string_agg(
                 CASE k.key WHEN 'land' THEN 'Landing' WHEN 'oms' THEN 'OMS' WHEN 'mepd' THEN 'MEPD'
                   ELSE coalesce((SELECT s.name FROM public.lwb_rate_slabs s WHERE s.code = k.key), k.key) END
                 || ' ' || coalesce(to_char(k.ov::numeric, 'FM9999990.##'), '—') || '→' || coalesce(to_char(k.nv::numeric, 'FM9999990.##'), '—'),
                 ', ' ORDER BY k.key = 'land' DESC, k.key) AS t
               FROM k GROUP BY k.name)
    SELECT count(*), string_agg(p.name || ': ' || p.t, ' | ' ORDER BY p.name) INTO v_n, v_msg FROM (SELECT * FROM p ORDER BY name LIMIT 6) p;
    IF coalesce(v_n, 0) = 0 THEN RETURN NULL; END IF;
    SELECT u2.full_name INTO v_by FROM public.user_profiles u2 WHERE u2.id = coalesce(NEW.created_by, auth.uid());
    v_msg := concat_ws(' · ', nullif(btrim(coalesce(NEW.note, '')), ''), v_by) || ' — ' || v_msg;
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
    SELECT p.id, 'Rate changed', left(v_msg, 900), 'RATE_CHANGE'
    FROM public.user_profiles p
    WHERE p.active = true AND p.id IS DISTINCT FROM coalesce(NEW.created_by, auth.uid()) AND lower(btrim(p.role)) IN ('admin','manager');

    -- landing of a pack changed: task for every Admin / Sales Head (the saver too: the popup reminds to check the rates)
    SELECT string_agg(n.r->>'name' || ' ' || coalesce(to_char((o.r->>'land')::numeric,'FM9999990.00'),'—') || '→' ||
                      to_char((n.r->>'land')::numeric,'FM9999990.00'), ', ' ORDER BY n.r->>'name')
      INTO v_land
      FROM jsonb_array_elements(coalesce(NEW.rows, '[]'::jsonb)) n(r)
      LEFT JOIN jsonb_array_elements(coalesce(v_prev, '[]'::jsonb)) o(r) ON o.r->>'name' = n.r->>'name'
     WHERE o.r IS NOT NULL AND (n.r->>'land') IS DISTINCT FROM (o.r->>'land') AND (n.r->>'land') IS NOT NULL;
    IF v_land IS NULL THEN RETURN NULL; END IF;
    SELECT string_agg(x.t, ', ') INTO v_low FROM (
      SELECT p.pack_name || ' ' || s.name || ' ₹' || to_char(r.rate,'FM9999990.##') || ' (margin ₹' ||
             to_char(r.rate - (n.r->>'land')::numeric,'FM9999990.00') || ')' AS t
        FROM jsonb_array_elements(coalesce(NEW.rows, '[]'::jsonb)) n(r)
        JOIN public.lwb_rate_packs p ON upper(btrim(p.pack_name)) = upper(btrim(n.r->>'name'))
        JOIN public.lwb_rate_slab_rates r ON r.pack_id = p.id
        JOIN public.lwb_rate_slabs s ON s.code = r.code AND s.active
       WHERE (n.r->>'land') IS NOT NULL AND r.rate - (n.r->>'land')::numeric < coalesce(p.min_margin, 0)
       ORDER BY p.pack_name, s.sort_no LIMIT 12) x;
    v_det := left('Landing changed (' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'DD Mon HH24:MI') || coalesce(', ' || v_by, '') || '): ' || v_land || '.' ||
                  coalesce(' Rates now below min margin: ' || v_low || '.', '') ||
                  ' Check Slab Rate (grade rates) and Party Rate Offer (Recheck), update or keep, then mark this task Done.', 2000);
    IF to_regclass('public.lwb_tasks') IS NOT NULL THEN
      FOR u IN SELECT p.id, coalesce(nullif(btrim(p.full_name),''), 'Admin') AS name, lower(btrim(p.role)) AS role FROM public.user_profiles p
               WHERE p.active = true AND lower(btrim(p.role)) IN ('admin','manager') LOOP
        BEGIN
          v_id := NULL;
          SELECT t.id INTO v_id FROM public.lwb_tasks t WHERE t.assigned_to = u.id AND t.status IN ('OPEN','IN_PROGRESS') AND t.title = v_title LIMIT 1;
          IF v_id IS NULL THEN
            INSERT INTO public.lwb_tasks(title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
                                         assigned_by, assigned_by_name, assigned_by_role)
            VALUES (v_title, v_det, (now() AT TIME ZONE 'Asia/Kolkata')::date, CASE WHEN v_low IS NULL THEN 'NORMAL' ELSE 'URGENT' END,
                    u.id, u.name, u.role, coalesce(NEW.created_by, u.id), coalesce(v_by, 'Rate & Scheme'), 'admin');
          ELSE
            UPDATE public.lwb_tasks SET details = left(v_det || ' | Earlier: ' || details, 2000), last_activity_at = now(),
                   priority = CASE WHEN v_low IS NULL THEN priority ELSE 'URGENT' END
             WHERE id = v_id;
          END IF;
        EXCEPTION WHEN others THEN NULL;
        END;
      END LOOP;
    END IF;
  EXCEPTION WHEN others THEN NULL;  -- a bell never stops a rate save
  END;
  RETURN NULL;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_rate_change_bell ON public.lwb_rate_history;
CREATE TRIGGER lwb_rate_change_bell AFTER INSERT ON public.lwb_rate_history
  FOR EACH ROW EXECUTE FUNCTION public.lwb_rate_change_bell();

REVOKE ALL ON FUNCTION public.lwb_rate_ask_guard(), public.lwb_rate_ask_tell(), public.lwb_rate_change_bell(),
  public.lwb_rate_grade_pick(text, text, numeric, numeric), public.lwb_rate_slab_pick(text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_party_focus_today(text), public.lwb_rate_ask_list(integer), public.lwb_rate_ask_decide(uuid, boolean, boolean),
  public.lwb_party_slab_editor(), public.lwb_rate_slabs_save(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_focus_today(text), public.lwb_rate_ask_list(integer), public.lwb_rate_ask_decide(uuid, boolean, boolean),
  public.lwb_party_slab_editor(), public.lwb_rate_slabs_save(jsonb, jsonb) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

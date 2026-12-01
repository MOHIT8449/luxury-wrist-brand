-- LUXURY WRIST BRAND ERP — SLAB MEANING (ⓘ), FIXED SLAB PER PARTY, RATE CHANGE BELL (1 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_rate_slabs_setup.sql). Safe to run again. Nothing is dropped.
--
-- Mohit asked (1 Dec 2026), Flipkart-style price update on one page:
--   * Every slab gets a meaning shown under an ⓘ (A+ = Direct vehicle, A = Pallet order, B+ = Self pickup + pallet ...):
--     lwb_rate_slabs.note, saved by lwb_rate_slabs_save (now also takes "note").
--   * A party can be put on one fixed slab ("this party is always A+"). Blank = Auto (the Slab List rule, as today).
--     lwb_customer_master.rate_slab_code / rate_slab_by / rate_slab_at, every change kept in lwb_party_slab_log.
--     Only Admin, or a person Admin ticked (lwb_rate_settings.party_slab_editors), can change it:
--       lwb_party_slab_set(customer, code)   code NULL = Auto
--       lwb_party_slab_info()                -> {can_edit, is_admin, editors[] (Admin only), parties[] (fixed ones)}
--       lwb_party_slab_editors_save(users[]) -> Admin only
--     The column can not be changed by a direct table update (trigger), only through lwb_party_slab_set.
--     lwb_rate_slab_pick (PO Entry check) uses the party's fixed slab first when that slab is ON.
--   * Slab rules typed in the wrong box: "PALLET ORDER" / "3000KG" in "Party has" (party NAME contains) never matched
--     any order. They are moved to "Pallets from 1" / "KG from 3000" (only when that box is empty).
--   * Every new Rate Ledger entry (rate / OMS / MEPD change) rings Admin and Sales Head (not the person who saved it):
--     RATE_CHANGE bell / phone push with the packs whose landing or rate changed.
-- No order, bill, stock, payment, ledger or Tally data is changed.

BEGIN;

ALTER TABLE public.lwb_rate_slabs ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE public.lwb_rate_settings ADD COLUMN IF NOT EXISTS party_slab_editors uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS rate_slab_code text;
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS rate_slab_by uuid;
ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS rate_slab_at timestamptz;

CREATE TABLE IF NOT EXISTS public.lwb_party_slab_log (
  id bigserial PRIMARY KEY,
  customer_id uuid NOT NULL,
  customer_name text,
  old_code text,
  new_code text,
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_party_slab_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_party_slab_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_party_slab_log_id_seq FROM PUBLIC, anon, authenticated;

-- Wrong-box rules: "PALLET ORDER" -> Pallets from 1, "3000KG" -> KG from 3000 (party name rule removed).
UPDATE public.lwb_rate_slabs SET min_pallets = 1, party = NULL, updated_at = now()
 WHERE party ~* '^\s*PALLETS?(\s+ORDER)?\s*$' AND min_pallets IS NULL;
UPDATE public.lwb_rate_slabs SET min_kg = substring(party from '([0-9]+(\.[0-9]+)?)')::numeric, party = NULL, updated_at = now()
 WHERE party ~* '^\s*[0-9]+(\.[0-9]+)?\s*KGS?\s*$' AND min_kg IS NULL AND below_kg IS NULL;

-- Admin, or a person Admin ticked.
CREATE OR REPLACE FUNCTION public.lwb_party_slab_editor()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true
    AND (lower(btrim(p.role)) = 'admin'
         OR p.id = ANY(coalesce((SELECT s.party_slab_editors FROM public.lwb_rate_settings s WHERE s.id = 1), '{}'))));
$fn$;

-- The fixed slab can only be changed through lwb_party_slab_set.
CREATE OR REPLACE FUNCTION public.lwb_party_slab_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $fn$
BEGIN
  IF (NEW.rate_slab_code IS DISTINCT FROM OLD.rate_slab_code OR NEW.rate_slab_by IS DISTINCT FROM OLD.rate_slab_by
      OR NEW.rate_slab_at IS DISTINCT FROM OLD.rate_slab_at)
     AND coalesce(current_setting('lwb.party_slab_set', true), '') <> '1' THEN
    NEW.rate_slab_code := OLD.rate_slab_code; NEW.rate_slab_by := OLD.rate_slab_by; NEW.rate_slab_at := OLD.rate_slab_at;
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_party_slab_guard ON public.lwb_customer_master;
CREATE TRIGGER lwb_party_slab_guard BEFORE UPDATE ON public.lwb_customer_master
  FOR EACH ROW EXECUTE FUNCTION public.lwb_party_slab_guard();

CREATE OR REPLACE FUNCTION public.lwb_party_slab_set(p_customer uuid, p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_code text := nullif(btrim(coalesce(p_code, '')), ''); v_old text; v_name text;
BEGIN
  IF NOT public.lwb_party_slab_editor() THEN RAISE EXCEPTION 'Only Admin, or a person Admin allowed, can change the party slab.'; END IF;
  SELECT c.rate_slab_code, c.customer_name INTO v_old, v_name FROM public.lwb_customer_master c WHERE c.id = p_customer;
  IF NOT FOUND THEN RAISE EXCEPTION 'Party not found.'; END IF;
  IF v_code IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_rate_slabs s WHERE s.code = v_code) THEN
    RAISE EXCEPTION 'Slab % is not in the Slab List.', v_code;
  END IF;
  IF v_old IS NOT DISTINCT FROM v_code THEN RETURN jsonb_build_object('code', v_code, 'changed', false); END IF;
  PERFORM set_config('lwb.party_slab_set', '1', true);
  UPDATE public.lwb_customer_master SET rate_slab_code = v_code, rate_slab_by = auth.uid(), rate_slab_at = now() WHERE id = p_customer;
  PERFORM set_config('lwb.party_slab_set', '', true);
  INSERT INTO public.lwb_party_slab_log (customer_id, customer_name, old_code, new_code, changed_by)
  VALUES (p_customer, v_name, v_old, v_code, auth.uid());
  RETURN jsonb_build_object('code', v_code, 'changed', true);
END;
$fn$;

-- What the Slab Rate page / Party Master need: may I change it, the fixed parties, and (Admin) who is allowed.
CREATE OR REPLACE FUNCTION public.lwb_party_slab_info()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_admin boolean := public.lwb_price_admin(); v_ed uuid[];
BEGIN
  IF NOT (public.lwb_rate_editor() OR public.lwb_party_slab_editor()) THEN RAISE EXCEPTION 'Only Admin or Sales Head can see party slabs.'; END IF;
  SELECT coalesce(s.party_slab_editors, '{}') INTO v_ed FROM public.lwb_rate_settings s WHERE s.id = 1;
  RETURN jsonb_build_object(
    'can_edit', public.lwb_party_slab_editor(),
    'is_admin', v_admin,
    'editors', CASE WHEN v_admin THEN coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role, 'on', p.id = ANY(coalesce(v_ed, '{}')))
                         ORDER BY lower(btrim(p.role)) <> 'admin', lower(btrim(p.role)) <> 'manager', p.full_name)
        FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) IN ('admin','manager','sales','salesman')
      ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'parties', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.customer_name, 'code', c.rate_slab_code,
                 'by', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = c.rate_slab_by), 'at', c.rate_slab_at)
               ORDER BY c.customer_name)
        FROM public.lwb_customer_master c WHERE c.rate_slab_code IS NOT NULL
      ), '[]'::jsonb));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_party_slab_editors_save(p_users uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_price_admin() THEN RAISE EXCEPTION 'Only Admin can choose who changes the party slab.'; END IF;
  UPDATE public.lwb_rate_settings SET party_slab_editors = (
    SELECT coalesce(array_agg(DISTINCT u), '{}') FROM unnest(coalesce(p_users, '{}')) u
    WHERE EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = u AND p.active = true)) WHERE id = 1;
END;
$fn$;

-- Slab List save: same as lwb_rate_slabs_setup.sql, plus the meaning (note) of each slab.
CREATE OR REPLACE FUNCTION public.lwb_rate_slabs_save(p_slabs jsonb, p_rates jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v jsonb; i integer := 0; v_codes text[] := '{}'; v_tr text;
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can change the slab list.'; END IF;
  IF jsonb_typeof(p_slabs) <> 'array' OR jsonb_array_length(p_slabs) = 0 THEN RAISE EXCEPTION 'Slab list is empty.'; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(p_slabs) x WHERE (x->>'is_base')::boolean AND coalesce((x->>'active')::boolean, true)) <> 1 THEN
    RAISE EXCEPTION 'Mark exactly one slab (ON) as Base.';
  END IF;
  FOR v IN SELECT x FROM jsonb_array_elements(p_slabs) x LOOP
    i := i + 1;
    IF coalesce(v->>'code','') !~ '^s[0-9]+$' THEN RAISE EXCEPTION 'Wrong slab code %.', v->>'code'; END IF;
    IF btrim(coalesce(v->>'name','')) = '' THEN RAISE EXCEPTION 'Slab % has no name.', i; END IF;
    IF (v->>'code') = ANY(v_codes) THEN RAISE EXCEPTION 'Slab % is twice in the list.', v->>'code'; END IF;
    v_tr := nullif(upper(btrim(coalesce(v->>'transport',''))), '');
    IF v_tr IS NOT NULL AND v_tr NOT IN ('SELF PICKUP','DELIVERY','DIRECT VEHICLE') THEN RAISE EXCEPTION 'Wrong transport %.', v_tr; END IF;
    v_codes := v_codes || (v->>'code');
    INSERT INTO public.lwb_rate_slabs AS s (code, sort_no, name, party, transport, min_kg, below_kg, min_pallets, diff, is_base, in_image, active, note, updated_at, updated_by)
    VALUES (v->>'code', i, upper(btrim(v->>'name')), nullif(upper(btrim(coalesce(v->>'party',''))), ''), v_tr,
      nullif(v->>'min_kg','')::numeric, nullif(v->>'below_kg','')::numeric, nullif(v->>'min_pallets','')::numeric,
      CASE WHEN (v->>'is_base')::boolean THEN 0 ELSE coalesce(nullif(v->>'diff','')::numeric, 0) END,
      coalesce((v->>'is_base')::boolean, false), coalesce((v->>'in_image')::boolean, true), coalesce((v->>'active')::boolean, true),
      nullif(left(btrim(coalesce(v->>'note','')), 200), ''), now(), auth.uid())
    ON CONFLICT (code) DO UPDATE SET sort_no = EXCLUDED.sort_no, name = EXCLUDED.name, party = EXCLUDED.party, transport = EXCLUDED.transport,
      min_kg = EXCLUDED.min_kg, below_kg = EXCLUDED.below_kg, min_pallets = EXCLUDED.min_pallets, diff = EXCLUDED.diff,
      is_base = EXCLUDED.is_base, in_image = EXCLUDED.in_image, active = EXCLUDED.active,
      note = CASE WHEN v ? 'note' THEN EXCLUDED.note ELSE s.note END, updated_at = now(), updated_by = auth.uid();
  END LOOP;
  -- a slab that is removed: parties fixed on it go back to Auto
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

-- The slab of an order: the party's fixed slab (when ON), else the first ON slab whose rule matches.
CREATE OR REPLACE FUNCTION public.lwb_rate_slab_pick(p_party text, p_transport text, p_kg numeric, p_pallets numeric)
RETURNS public.lwb_rate_slabs LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v public.lwb_rate_slabs%ROWTYPE;
BEGIN
  SELECT s.* INTO v FROM public.lwb_rate_slabs s
  WHERE s.active AND s.code = (SELECT c.rate_slab_code FROM public.lwb_customer_master c
                               WHERE c.rate_slab_code IS NOT NULL AND upper(btrim(c.customer_name)) = upper(btrim(coalesce(p_party,'')))
                               ORDER BY c.rate_slab_at DESC NULLS LAST LIMIT 1);
  IF FOUND THEN RETURN v; END IF;
  SELECT s.* INTO v FROM public.lwb_rate_slabs s
  WHERE s.active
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

-- Rate Ledger entry -> bell for Admin + Sales Head: which packs changed (landing / slab rates) against the entry before.
CREATE OR REPLACE FUNCTION public.lwb_rate_change_bell()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_prev jsonb; v_msg text; v_n integer; v_by text;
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
    SELECT u.full_name INTO v_by FROM public.user_profiles u WHERE u.id = coalesce(NEW.created_by, auth.uid());
    v_msg := concat_ws(' · ', nullif(btrim(coalesce(NEW.note, '')), ''), v_by) || ' — ' || v_msg;
    INSERT INTO public.erp_notifications (user_id, title, message, notification_type)
    SELECT p.id, 'Rate changed', left(v_msg, 900), 'RATE_CHANGE'
    FROM public.user_profiles p
    WHERE p.active = true AND p.id IS DISTINCT FROM coalesce(NEW.created_by, auth.uid()) AND lower(btrim(p.role)) IN ('admin','manager');
  EXCEPTION WHEN others THEN NULL;  -- a bell never stops a rate save
  END;
  RETURN NULL;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_rate_change_bell ON public.lwb_rate_history;
CREATE TRIGGER lwb_rate_change_bell AFTER INSERT ON public.lwb_rate_history
  FOR EACH ROW EXECUTE FUNCTION public.lwb_rate_change_bell();

REVOKE ALL ON FUNCTION public.lwb_party_slab_guard(), public.lwb_rate_change_bell(),
  public.lwb_rate_slab_pick(text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_party_slab_editor(), public.lwb_party_slab_set(uuid, text), public.lwb_party_slab_info(),
  public.lwb_party_slab_editors_save(uuid[]), public.lwb_rate_slabs_save(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_slab_editor(), public.lwb_party_slab_set(uuid, text), public.lwb_party_slab_info(),
  public.lwb_party_slab_editors_save(uuid[]), public.lwb_rate_slabs_save(jsonb, jsonb) TO authenticated;

-- 1 Dec 2026 (Mohit): no more "Base ± ₹ difference". Every slab rate is typed per pack on the Slab Rate page,
-- and a rate not typed shows "Set rate". So nothing changes on the day this goes live, today's Base ± difference
-- is written once as each pack's typed rate (only where none is typed yet). Runs only once (slab_rates_typed).
ALTER TABLE public.lwb_rate_settings ADD COLUMN IF NOT EXISTS slab_rates_typed boolean NOT NULL DEFAULT false;
DO $seed$
BEGIN
  IF EXISTS (SELECT 1 FROM public.lwb_rate_settings WHERE slab_rates_typed) THEN RETURN; END IF;
  INSERT INTO public.lwb_rate_slab_rates (pack_id, code, rate)
  SELECT p.id, s.code, p.slab3_rate + s.diff
    FROM public.lwb_rate_packs p
    CROSS JOIN public.lwb_rate_slabs s
   WHERE p.active IS DISTINCT FROM false AND coalesce(p.slab3_rate, 0) > 0
     AND NOT s.is_base AND p.slab3_rate + s.diff > 0
  ON CONFLICT (pack_id, code) DO NOTHING;
  UPDATE public.lwb_rate_settings SET slab_rates_typed = true;
END
$seed$;

COMMIT;

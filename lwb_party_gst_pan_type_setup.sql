-- LUXURY WRIST BRAND ERP — PARTY GST / PAN-ONLY SPLIT (15 Dec 2026, Mohit)
--
-- Mohit: "काफ़ी सारी पार्टी जीएसटी में भी है और पान कार्ड वाली भी है। तो हमको जीएसटी और पान कार्ड का
--         दोनों को बाइफरकेशन अलग-अलग करना है"
--   * lwb_customer_master.tax_reg: 'GST' (GST registered, GSTIN must) / 'PAN' (PAN card only) / NULL (not given).
--   * GST: 15-letter GSTIN, format checked; PAN is taken from GSTIN letters 3-12.
--   * PAN only: 10-letter PAN (5 letters + 4 numbers + 1 letter); GSTIN is cleared.
--   * Existing parties are sorted once: valid GSTIN -> GST, else valid PAN -> PAN, else not given.
--   * Trigger keeps it right when Party Master / other pages save a GSTIN or PAN.
--   * Page party-owner.html: chips (Owner pending · GST · PAN only · Not given) and per party a
--     GST / PAN toggle + number + Save. Salesman: own parties. Admin / Sales Head: all parties.
--
-- Only lwb_customer_master.tax_reg / gstin / pan / contact_person and lwb_party_owner_fills are written.
-- No order, stock, bill, ledger or Tally data. Every change is in Change History (zz_lwb_change_log).
-- Runs by itself when merged to main. Safe to run again.

BEGIN;

ALTER TABLE public.lwb_customer_master ADD COLUMN IF NOT EXISTS tax_reg text;
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lwb_customer_tax_reg_chk') THEN
    ALTER TABLE public.lwb_customer_master ADD CONSTRAINT lwb_customer_tax_reg_chk CHECK (tax_reg IS NULL OR tax_reg IN ('GST','PAN'));
  END IF;
END $do$;

CREATE OR REPLACE FUNCTION public.lwb_gstin_ok(p text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT coalesce(p, '') ~ '^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'; $fn$;

CREATE OR REPLACE FUNCTION public.lwb_pan_ok(p text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT coalesce(p, '') ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'; $fn$;

GRANT EXECUTE ON FUNCTION public.lwb_gstin_ok(text), public.lwb_pan_ok(text) TO authenticated;

-- Keep tax_reg right when any page saves a GSTIN / PAN (Party Master, PO Entry new party, KYC ...).
CREATE OR REPLACE FUNCTION public.lwb_customer_tax_reg_sync()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $fn$
DECLARE g text := upper(regexp_replace(coalesce(NEW.gstin,''), '\s', '', 'g'));
        p text := upper(regexp_replace(coalesce(NEW.pan,''), '\s', '', 'g'));
BEGIN
  IF public.lwb_gstin_ok(g) THEN
    NEW.tax_reg := 'GST';
    IF p = '' THEN NEW.pan := substr(g, 3, 10); END IF;
  ELSIF NEW.tax_reg = 'GST' AND g = '' THEN
    NEW.tax_reg := CASE WHEN public.lwb_pan_ok(p) THEN 'PAN' END;   -- GSTIN removed
  ELSIF NEW.tax_reg IS NULL AND public.lwb_pan_ok(p) THEN
    NEW.tax_reg := 'PAN';
  ELSIF NEW.tax_reg = 'PAN' AND p = '' THEN
    NEW.tax_reg := NULL;                                               -- PAN removed
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_customer_tax_reg_sync ON public.lwb_customer_master;
CREATE TRIGGER lwb_customer_tax_reg_sync BEFORE INSERT OR UPDATE OF gstin, pan, tax_reg ON public.lwb_customer_master
  FOR EACH ROW EXECUTE FUNCTION public.lwb_customer_tax_reg_sync();

-- Sort existing parties once (only those not decided yet).
UPDATE public.lwb_customer_master
SET tax_reg = CASE WHEN public.lwb_gstin_ok(upper(btrim(coalesce(gstin,'')))) THEN 'GST'
                   WHEN public.lwb_pan_ok(upper(btrim(coalesce(pan,'')))) THEN 'PAN' END
WHERE tax_reg IS NULL
  AND (public.lwb_gstin_ok(upper(btrim(coalesce(gstin,'')))) OR public.lwb_pan_ok(upper(btrim(coalesce(pan,'')))));

-- ---------------------------------------------------------------------------
-- All active parties (salesman: own parties) with type, GSTIN, PAN, owner and salesman.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_party_tax_list()
RETURNS TABLE(customer_id uuid, customer_code text, customer_name text, city text, mobile text,
  contact_person text, tax_reg text, gstin text, pan text, owner_id uuid, owner_name text, owner_pending boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_task_my_role();
BEGIN
  IF v_role NOT IN ('admin','manager','sales','salesman') THEN RAISE EXCEPTION 'Only Admin, Sales Head or Salesman can see this list'; END IF;
  RETURN QUERY
  SELECT m.id, m.customer_code::text, m.customer_name::text, m.city::text, m.mobile::text, m.contact_person::text,
    m.tax_reg, nullif(btrim(coalesce(m.gstin,'')),''), nullif(btrim(coalesce(m.pan,'')),''),
    CASE WHEN p.id IS NOT NULL THEN a.salesman_id END,
    CASE WHEN p.id IS NOT NULL THEN coalesce(nullif(btrim(p.full_name),''), 'Salesman') END,
    NOT EXISTS (SELECT 1 FROM public.lwb_party_owner_fills f WHERE f.customer_id = m.id)
  FROM public.lwb_customer_master m
  LEFT JOIN public.lwb_party_salesman a ON a.customer_id = m.id
  LEFT JOIN public.user_profiles p ON p.id = a.salesman_id AND p.active = true
    AND lower(btrim(p.role)) IN ('sales','salesman')
  WHERE coalesce(m.is_active, true) AND (to_jsonb(m)->>'merged_into') IS NULL
    AND (v_role IN ('admin','manager') OR a.salesman_id = auth.uid())
  ORDER BY 11 NULLS FIRST, 3;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Save GST / PAN of one party. p_name given = also saves the owner name (owner task, same rules
-- as lwb_party_owner_set). Salesman: only his own parties.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lwb_party_tax_set(p_customer_id uuid, p_type text, p_number text, p_name text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_task_my_role();
  v_type text := upper(btrim(coalesce(p_type,'')));
  v_no text := upper(regexp_replace(coalesce(p_number,''), '\s', '', 'g'));
  v_name text := nullif(upper(regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g')), '');
  v_gstin text; v_pan text; v_by text;
  m record;
BEGIN
  IF v_role NOT IN ('admin','manager','sales','salesman') THEN RAISE EXCEPTION 'Only Admin, Sales Head or Salesman can save GST / PAN'; END IF;
  IF v_type = 'GST' THEN
    IF NOT public.lwb_gstin_ok(v_no) THEN RAISE EXCEPTION 'GSTIN must be 15 letters, e.g. 24ABCDE1234F1Z5'; END IF;
    v_gstin := v_no; v_pan := substr(v_no, 3, 10);
  ELSIF v_type = 'PAN' THEN
    IF NOT public.lwb_pan_ok(v_no) THEN RAISE EXCEPTION 'PAN must be 5 letters + 4 numbers + 1 letter, e.g. ABCDE1234F'; END IF;
    v_gstin := NULL; v_pan := v_no;
  ELSE
    RAISE EXCEPTION 'Choose GST or PAN';
  END IF;
  IF v_name IS NOT NULL AND (length(v_name) < 2 OR v_name !~ '[A-Z]' OR length(v_name) > 100) THEN
    RAISE EXCEPTION 'Enter the owner name (at least 2 letters)';
  END IF;
  SELECT c.id, c.customer_name, c.contact_person, c.pan, c.gstin, c.tax_reg INTO m
  FROM public.lwb_customer_master c WHERE c.id = p_customer_id FOR UPDATE;
  IF m.id IS NULL THEN RAISE EXCEPTION 'Party not found'; END IF;
  IF v_role IN ('sales','salesman') AND NOT EXISTS (SELECT 1 FROM public.lwb_party_salesman a
       WHERE a.customer_id = m.id AND a.salesman_id = auth.uid()) THEN
    RAISE EXCEPTION 'Party not found in your list';
  END IF;
  -- The same GST / PAN number on another active party = probably a mistake.
  IF EXISTS (SELECT 1 FROM public.lwb_customer_master o WHERE o.id <> m.id AND coalesce(o.is_active, true)
       AND (to_jsonb(o)->>'merged_into') IS NULL
       AND ((v_gstin IS NOT NULL AND upper(btrim(coalesce(o.gstin,''))) = v_gstin)
         OR (v_type = 'PAN' AND o.tax_reg = 'PAN' AND upper(btrim(coalesce(o.pan,''))) = v_pan))) THEN
    RAISE EXCEPTION '% is already saved on another party. Check the number.', v_no;
  END IF;

  UPDATE public.lwb_customer_master SET tax_reg = v_type, gstin = v_gstin, pan = v_pan,
    contact_person = coalesce(v_name, contact_person) WHERE id = m.id;

  IF v_name IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.lwb_party_owner_fills f WHERE f.customer_id = m.id) THEN
    SELECT coalesce(nullif(btrim(x.full_name),''), 'Staff') INTO v_by FROM public.user_profiles x WHERE x.id = auth.uid();
    INSERT INTO public.lwb_party_owner_fills(customer_id, old_name, owner_name, old_pan, pan, filled_by, filled_by_name)
    VALUES (m.id, nullif(btrim(coalesce(m.contact_person,'')),''), v_name, nullif(btrim(coalesce(m.pan,'')),''), v_pan, auth.uid(), v_by);
    BEGIN
      PERFORM public.lwb_party_owner_tasks_close();
    EXCEPTION WHEN others THEN NULL;  -- never stop a save because of a task
    END;
  END IF;
  RETURN jsonb_build_object('customer_id', m.id, 'tax_reg', v_type, 'gstin', v_gstin, 'pan', v_pan,
    'name', coalesce(v_name, m.contact_person));
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_party_tax_list(), public.lwb_party_tax_set(uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_party_tax_list(), public.lwb_party_tax_set(uuid,text,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.lwb_customer_tax_reg_sync() FROM PUBLIC, anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- LUXURY WRIST BRAND ERP — DIAL BOOK: EMAIL FOR COMPANY / SERVICE NUMBERS (28 Nov 2026)
--
-- Mohit asked (28 Nov 2026): Gmail contacts (drivers, transporters, company people) shown in the Dial Book; tag one with
-- a company + post (GSM, ZVP, MGR ...) and it becomes an ERP Company number. Also an Email box, so a mail can be sent
-- straight from the Dial Book.
--
--   lwb_dial_services.email        + optional email (lower case)
--   lwb_dial_service_save(...)     + p_email (NULL = keep the saved email, '' = clear). The old 9-argument version is
--                                    dropped so the page call is not ambiguous. If lwb_dial_company_setup.sql is run
--                                    again, run this file after it.
--   lwb_dial_services_list()       + email
--   lwb_gsync_contacts()           + email (the Gmail copy gets the email too). Contacts without an email keep the same
--                                    hash, so nothing is made again in Gmail.
--
-- Safe to run again. Nothing is deleted.

BEGIN;

ALTER TABLE public.lwb_dial_services ADD COLUMN IF NOT EXISTS email text;

DROP FUNCTION IF EXISTS public.lwb_dial_service_save(bigint, text, text, text, text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.lwb_dial_service_save(p_id bigint, p_grp text, p_category text, p_name text, p_firm text,
  p_area text, p_mobile text, p_note text DEFAULT NULL, p_source text DEFAULT 'Dial Book', p_email text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_mob text := public.lwb_dial_mob(p_mobile); v_own jsonb; v_id bigint; v_me text;
        v_grp text := upper(btrim(coalesce(p_grp, ''))); v_cat text := upper(regexp_replace(btrim(coalesce(p_category, '')), '\s+', ' ', 'g'));
        v_name text := upper(nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), ''));
        v_firm text := upper(nullif(regexp_replace(btrim(coalesce(p_firm, '')), '\s+', ' ', 'g'), ''));
        v_area text := upper(nullif(btrim(coalesce(p_area, '')), ''));
        v_mail text := lower(nullif(btrim(coalesce(p_email, '')), ''));
BEGIN
  IF coalesce(public.lwb_dial_role(), '') NOT IN ('admin','manager','accounts','cashier') THEN
    RAISE EXCEPTION 'Only Admin, Sales Head, Accounts or Cashier can save a service number';
  END IF;
  IF v_grp NOT IN ('VENDOR','SERVICE','COMPLAINT','COMPANY') THEN RAISE EXCEPTION 'Choose Vendor, Service or Complaint'; END IF;
  IF v_grp = 'COMPANY' THEN
    IF v_firm IS NULL THEN RAISE EXCEPTION 'Company: choose the company (like COCA-COLA)'; END IF;
    IF length(v_cat) < 2 THEN RAISE EXCEPTION 'Company: enter the post (like GSM, RTM, ASM)'; END IF;
    IF v_name IS NULL THEN RAISE EXCEPTION 'Company: enter the person name'; END IF;
  END IF;
  IF length(v_cat) < 2 THEN RAISE EXCEPTION 'Enter the category (like TYRE, ELECTRICIAN)'; END IF;
  IF v_name IS NULL AND v_firm IS NULL THEN RAISE EXCEPTION 'Enter the name or the firm'; END IF;
  -- Edit with the mobile box left empty keeps the saved number (the page only shows it masked).
  IF v_mob IS NULL AND p_id IS NOT NULL AND nullif(btrim(coalesce(p_mobile, '')), '') IS NULL THEN
    SELECT v.mobile INTO v_mob FROM public.lwb_dial_services v WHERE v.id = p_id AND v.active;
  END IF;
  IF v_mob IS NULL THEN RAISE EXCEPTION 'Mobile: enter a 10-digit mobile'; END IF;
  IF v_mail IS NOT NULL AND (length(v_mail) > 120 OR v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
    RAISE EXCEPTION 'Email: enter a correct email (like name@gmail.com)';
  END IF;
  v_own := public.lwb_dial_owner(v_mob);
  IF v_own IS NOT NULL AND (v_own->>'kind' <> 'SERVICE' OR (v_own->>'ref') IS DISTINCT FROM p_id::text) THEN
    RETURN jsonb_build_object('saved', false, 'same', true, 'owner', v_own->>'name', 'owner_kind', v_own->>'kind');
  END IF;
  SELECT p.full_name INTO v_me FROM public.user_profiles p WHERE p.id = auth.uid();
  IF p_id IS NOT NULL THEN
    UPDATE public.lwb_dial_services SET grp = v_grp, category = left(v_cat, 40), name = left(v_name, 80), firm = left(v_firm, 120),
           area = left(v_area, 60), mobile = v_mob, note = left(nullif(btrim(coalesce(p_note, '')), ''), 200),
           email = CASE WHEN p_email IS NULL THEN email ELSE v_mail END,
           updated_by = auth.uid(), updated_at = now()
     WHERE id = p_id AND active RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Service number not found'; END IF;
  ELSE
    INSERT INTO public.lwb_dial_services(grp, category, name, firm, area, mobile, email, note, source, created_by, created_by_name, updated_by)
    VALUES (v_grp, left(v_cat, 40), left(v_name, 80), left(v_firm, 120), left(v_area, 60), v_mob, v_mail,
            left(nullif(btrim(coalesce(p_note, '')), ''), 200), CASE WHEN p_source = 'Expense' THEN 'Expense' ELSE 'Dial Book' END,
            auth.uid(), v_me, auth.uid())
    RETURNING id INTO v_id;
  END IF;
  RETURN jsonb_build_object('saved', true, 'id', v_id, 'masked', public.lwb_dial_mask(v_mob));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dial_service_save(bigint, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dial_service_save(bigint, text, text, text, text, text, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_dial_services_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE r text := public.lwb_dial_role();
BEGIN
  IF r IS NULL OR r NOT IN ('admin','manager','accounts','sales','warehouse','cashier','transport') THEN
    RAISE EXCEPTION 'Dial Book: not allowed for this login';
  END IF;
  RETURN jsonb_build_object('can_edit', r IN ('admin','manager','accounts','cashier'), 'can_remove', r IN ('admin','manager','accounts'),
    'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'grp', v.grp, 'category', v.category, 'name', v.name, 'firm', v.firm,
               'area', v.area, 'note', v.note, 'email', v.email, 'source', v.source, 'masked', public.lwb_dial_mask(v.mobile), 'last4', right(v.mobile, 4),
               'by', v.created_by_name, 'at', v.created_at) ORDER BY v.grp, v.category, coalesce(v.name, v.firm)), '[]'::jsonb)
             FROM public.lwb_dial_services v WHERE v.active));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dial_services_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dial_services_list() TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_gsync_contacts()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE u uuid; v jsonb;
BEGIN
  SELECT c.connected_by INTO u FROM public.lwb_gsync_config c WHERE c.id = 1;
  IF u IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = u AND p.active = true AND lower(btrim(p.role)) = 'admin') THEN
    RAISE EXCEPTION 'Gmail sync: the Admin who connected Gmail is not an active Admin any more. Connect again.';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', u::text, true);
  WITH a AS (SELECT x.*, CASE x.kind WHEN 'PARTY' THEN 1 WHEN 'TEAM' THEN 2 WHEN 'STAFF' THEN 3 WHEN 'DRIVER' THEN 4 ELSE 5 END AS o FROM public.lwb_dial_all() x),
       nums AS (
         SELECT a.kind, a.ref, a.o, a.name, a.mobile, 0::bigint AS k, 'Primary'::text AS label FROM a
         UNION ALL
         SELECT a.kind, a.ref, a.o, a.name, n.mobile, n.id, coalesce(n.label, 'Extra') FROM a JOIN public.lwb_contact_numbers n ON n.kind = a.kind AND n.ref = a.ref),
       firsts AS (SELECT DISTINCT ON (mobile) * FROM nums WHERE mobile IS NOT NULL ORDER BY mobile, o, name, k),
       c AS (SELECT a.kind, a.ref, a.o, a.save_as, a.sub,
               (SELECT s.email FROM public.lwb_dial_services s WHERE a.kind IN ('SERVICE','COMPANY') AND s.id::text = a.ref) AS email,
               (SELECT jsonb_agg(jsonb_build_object('mobile', f.mobile, 'label', f.label) ORDER BY f.k) FROM firsts f WHERE f.kind = a.kind AND f.ref = a.ref) AS numbers
             FROM a)
  SELECT coalesce(jsonb_agg(jsonb_build_object('key', c.kind || '|' || c.ref, 'kind', c.kind, 'name', c.save_as, 'sub', c.sub,
           'numbers', c.numbers, 'email', c.email, 'hash', md5(concat_ws('|', c.save_as, c.sub, c.numbers::text, c.email))) ORDER BY c.o, c.save_as), '[]'::jsonb)
    INTO v FROM c WHERE c.numbers IS NOT NULL;
  RETURN v;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_gsync_contacts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_gsync_contacts() TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

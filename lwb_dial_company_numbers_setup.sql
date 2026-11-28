-- LUXURY WRIST BRAND ERP — DIAL BOOK: 2ND NUMBER FOR COMPANY / SERVICE PEOPLE (28 Nov 2026)
--
-- Mohit asked (28 Nov 2026): one company person with 2 numbers (Primary + Secondary) stays ONE contact, not two.
--
--   lwb_contact_numbers.kind      + COMPANY, SERVICE (ref = lwb_dial_services.id)
--   lwb_dial_owner(mobile)        extra numbers of company / service people show their name
--   lwb_dial_number_add(...)      + COMPANY / SERVICE (Admin, Sales Head, Accounts, Cashier: same as who saves them)
--   one-time merge                active COMPANY rows with the same name + company: the oldest stays, the other
--                                 numbers become its "Secondary" numbers (max 3), the copies are switched off
--                                 (active = false, nothing deleted; call history stays).
--
-- lwb_dial_book, lwb_dial_call, lwb_gsync_contacts already read lwb_contact_numbers by kind + ref, so the Call
-- button asks which number and Gmail gets one contact with both numbers.
-- If lwb_dial_services_setup.sql or lwb_dial_book_numbers_setup.sql is run again, run this file after it.
-- Safe to run again.

BEGIN;

DO $$ DECLARE c text; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.lwb_contact_numbers'::regclass AND contype = 'c'
             AND pg_get_constraintdef(oid) LIKE '%STAFF%' AND pg_get_constraintdef(oid) NOT LIKE '%COMPANY%' LOOP
    EXECUTE format('ALTER TABLE public.lwb_contact_numbers DROP CONSTRAINT %I', c);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lwb_contact_numbers_kind_chk2') THEN
    ALTER TABLE public.lwb_contact_numbers ADD CONSTRAINT lwb_contact_numbers_kind_chk2 CHECK (kind IN ('PARTY','TEAM','STAFF','COMPANY','SERVICE'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.lwb_dial_owner(p_mobile text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH m AS (SELECT public.lwb_dial_mob(p_mobile) AS v)
  SELECT x FROM (
    SELECT jsonb_build_object('kind', 'PARTY', 'ref', c.id::text, 'name', btrim(c.customer_name), 'extra', false) AS x, 1 AS o
      FROM public.lwb_customer_master c, m WHERE m.v IS NOT NULL AND coalesce(c.is_active, true) AND public.lwb_dial_mob(c.mobile) = m.v
    UNION ALL
    SELECT jsonb_build_object('kind', n.kind, 'ref', n.ref, 'name',
             coalesce((SELECT btrim(c.customer_name) FROM public.lwb_customer_master c WHERE n.kind = 'PARTY' AND c.id::text = n.ref),
                      (SELECT btrim(p.full_name) FROM public.user_profiles p WHERE n.kind = 'TEAM' AND p.id::text = n.ref),
                      (SELECT btrim(s.name) FROM public.lwb_acc_staff s WHERE n.kind = 'STAFF' AND s.id::text = n.ref),
                      (SELECT coalesce(nullif(btrim(coalesce(v.name, '')), ''), v.firm) FROM public.lwb_dial_services v WHERE n.kind IN ('SERVICE','COMPANY') AND v.id::text = n.ref), '?'),
             'extra', true, 'id', n.id), 2
      FROM public.lwb_contact_numbers n, m WHERE n.mobile = m.v
    UNION ALL
    SELECT jsonb_build_object('kind', CASE WHEN lower(btrim(coalesce(p.role, ''))) = 'driver' THEN 'DRIVER' ELSE 'TEAM' END,
             'ref', p.id::text, 'name', btrim(p.full_name), 'extra', false), 3
      FROM public.user_profiles p, m WHERE m.v IS NOT NULL AND p.active = true AND public.lwb_dial_mob(p.mobile) = m.v
    UNION ALL
    SELECT jsonb_build_object('kind', 'STAFF', 'ref', s.id::text, 'name', btrim(s.name), 'extra', false), 4
      FROM public.lwb_acc_staff s, m WHERE m.v IS NOT NULL AND s.active AND public.lwb_dial_mob(s.mobile) = m.v
    UNION ALL
    SELECT jsonb_build_object('kind', 'SERVICE', 'ref', v.id::text, 'name', coalesce(nullif(btrim(coalesce(v.name, '')), ''), v.firm), 'extra', false), 5
      FROM public.lwb_dial_services v, m WHERE m.v IS NOT NULL AND v.active AND v.mobile = m.v
  ) q ORDER BY o LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.lwb_dial_owner(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_dial_number_add(p_kind text, p_ref text, p_mobile text, p_label text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE r text := public.lwb_dial_role(); v_kind text := upper(btrim(coalesce(p_kind, ''))); v_ref text := btrim(coalesce(p_ref, ''));
        v_mob text := public.lwb_dial_mob(p_mobile); v_own jsonb; v_id bigint; v_name text;
BEGIN
  IF v_kind NOT IN ('PARTY','TEAM','STAFF','COMPANY','SERVICE') THEN RAISE EXCEPTION 'Extra number only for a party, team member, company or service number'; END IF;
  IF coalesce(r, '') NOT IN ('admin','manager','accounts') AND NOT (r = 'sales' AND v_kind = 'PARTY')
     AND NOT (r = 'cashier' AND v_kind IN ('COMPANY','SERVICE')) THEN
    RAISE EXCEPTION 'Only Admin, Sales Head, Accounts (or the salesman for his party) can add a number';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lwb_dial_all() a WHERE a.kind = v_kind AND a.ref = v_ref)
     AND NOT (v_kind = 'TEAM' AND v_ref = auth.uid()::text) THEN
    RAISE EXCEPTION 'This contact is not in your Dial Book';
  END IF;
  IF v_mob IS NULL THEN RAISE EXCEPTION 'Enter a 10-digit mobile'; END IF;
  v_own := public.lwb_dial_owner(v_mob);
  IF v_own IS NOT NULL THEN
    RETURN jsonb_build_object('saved', false, 'same', v_own->>'kind' = v_kind AND v_own->>'ref' = v_ref, 'owner', v_own->>'name', 'owner_kind', v_own->>'kind');
  END IF;
  IF (SELECT count(*) FROM public.lwb_contact_numbers n WHERE n.kind = v_kind AND n.ref = v_ref) >= 3 THEN
    RAISE EXCEPTION 'Max 3 extra numbers per contact';
  END IF;
  SELECT p.full_name INTO v_name FROM public.user_profiles p WHERE p.id = auth.uid();
  INSERT INTO public.lwb_contact_numbers(kind, ref, mobile, label, created_by, created_by_name)
  VALUES (v_kind, v_ref, v_mob, left(nullif(btrim(coalesce(p_label, '')), ''), 30), auth.uid(), v_name)
  ON CONFLICT (mobile) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN jsonb_build_object('saved', false, 'owner', '?'); END IF;
  RETURN jsonb_build_object('saved', true, 'id', v_id, 'masked', public.lwb_dial_mask(v_mob));
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_dial_number_add(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_dial_number_add(text, text, text, text) TO authenticated;


-- One-time merge: same person (name + company) saved twice as COMPANY.
WITH d AS (
  SELECT v.id, v.mobile, v.email, first_value(v.id) OVER w AS keep, row_number() OVER w AS rn
  FROM public.lwb_dial_services v
  WHERE v.active AND v.grp = 'COMPANY' AND v.name IS NOT NULL
  WINDOW w AS (PARTITION BY upper(btrim(v.name)), upper(btrim(coalesce(v.firm, ''))) ORDER BY v.id)
), moved AS (
  INSERT INTO public.lwb_contact_numbers(kind, ref, mobile, label, created_by_name)
  SELECT 'COMPANY', d.keep::text, d.mobile, 'Secondary', 'Merge'
  FROM d WHERE d.rn BETWEEN 2 AND 4
    AND NOT EXISTS (SELECT 1 FROM public.lwb_contact_numbers n WHERE n.mobile = d.mobile)
  ON CONFLICT (mobile) DO NOTHING
  RETURNING ref, mobile
)
UPDATE public.lwb_dial_services v SET active = false, updated_at = now(),
       note = left(concat_ws(' · ', nullif(v.note, ''), 'Merged into #' || d.keep), 200)
  FROM d, moved m WHERE v.id = d.id AND d.rn > 1 AND m.mobile = d.mobile;

-- keep the email of a copy when the one that stays has none
UPDATE public.lwb_dial_services k SET email = c.email
  FROM public.lwb_dial_services c
 WHERE k.active AND k.grp = 'COMPANY' AND k.email IS NULL AND NOT c.active AND c.email IS NOT NULL
   AND c.note ~ ('Merged into #' || k.id || '($|[^0-9])');

COMMIT;

NOTIFY pgrst, 'reload schema';

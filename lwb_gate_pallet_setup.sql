-- LUXURY WRIST BRAND ERP — PALLET RETURN CHECK AT THE GATE (Mohit, 16 Dec 2026)
--
-- RUN ONCE in Supabase SQL Editor, after lwb_gate_pass_setup.sql, lwb_sheet_pallet_setup.sql,
-- lwb_order_sheet_pallet_setup.sql and lwb_order_sp_return_setup.sql. Safe to run again.
--
-- Mohit: a vehicle takes e.g. 20 pallets to KHANA ENTERPRISE; when it comes back with 11-12 pallets, today's
-- Gate Pass holder must count them and approve it right there, so every party and every vehicle / driver has
-- a pallet account.
--   Trip              = POs that went "Out for delivery" on the same IST day on the same vehicle
--                       (vehicle = latest dispatch_assignments row of the PO).
--   Given             = orders.sp_pallets / sp_sheets (already on the PO, ledger PARTY_OUT).
--   Back (gate count) = orders.sp_ret_pallets / sp_ret_sheets (same columns as the PO "Pallet" popup,
--                       ledger PARTY_IN, source ORDER_RETURN). The gate count may be more than given
--                       (party gives old pallets back).
--   lwb_gate_pallet_checks       one row per checked trip (who, when, given, back, lines).
--   lwb_gate_pallet_board(days)  trips with pallets (checked or not), vehicle / driver totals, party balances,
--                                pallets on POs waiting at the gate. Admin / Sales Head / Godown / Accounts.
--   lwb_gate_pallet_check(p)     today's gate holder (or Admin) saves the count of one trip.
--                                Re-count: holder on the same day, Admin any time.
--                                Back < given: bell GATE_PALLET to Admin + Sales Head.
--   lwb_gate_log.kind            + 'PALLET_IN' (gate register line).
-- Party's own vehicle (Mohit, same day): a party (e.g. 50 pending) sends 30 pallets + 20 sheets back with its own
-- vehicle. The gate holder writes party, pallets, sheets, vehicle and 1-6 photos and submits; it goes to the
-- Sales Head (or Admin) to verify; only then the party balance goes down (ledger PARTY_IN, source GATE_IN).
--   lwb_gate_pallet_ins           PENDING -> VERIFIED / REJECTED, photos in private bucket lwb-gate-pallet-photos
--   lwb_gate_pallet_in_add(p)     gate holder / Admin / Sales Head; bell GATE_PALLET_IN to Admin + Sales Head
--   lwb_gate_pallet_in_verify(id, ok, note)  Sales Head / Admin; reject = gate holder gets a bell
-- Count only: no money, stock, bill, payment or Tally data is changed. Nothing is dropped.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_gate_pallet_checks (
  id              bigserial PRIMARY KEY,
  out_day         date NOT NULL,
  vehicle_no      text NOT NULL DEFAULT '' CHECK (length(vehicle_no) <= 20),
  driver_name     text,
  driver_mobile   text,
  order_ids       uuid[] NOT NULL,
  given_pallets   integer NOT NULL DEFAULT 0,
  given_sheets    integer NOT NULL DEFAULT 0,
  back_pallets    integer NOT NULL DEFAULT 0,
  back_sheets     integer NOT NULL DEFAULT 0,
  lines           jsonb NOT NULL DEFAULT '[]',
  note            text CHECK (note IS NULL OR length(note) <= 300),
  checked_by      uuid NOT NULL,
  checked_by_name text,
  checked_at      timestamptz NOT NULL DEFAULT now(),
  check_day       date NOT NULL,
  updated_at      timestamptz,
  UNIQUE (out_day, vehicle_no)
);
CREATE INDEX IF NOT EXISTS lwb_gate_pallet_checks_at ON public.lwb_gate_pallet_checks (checked_at DESC);
ALTER TABLE public.lwb_gate_pallet_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gate_pallet_checks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_gate_pallet_checks_id_seq FROM PUBLIC, anon, authenticated;

-- gate register: new kind PALLET_IN
DO $do$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.lwb_gate_log'::regclass AND contype = 'c'
             AND pg_get_constraintdef(oid) LIKE '%kind%' AND pg_get_constraintdef(oid) NOT LIKE '%PALLET_IN%'
  LOOP
    EXECUTE format('ALTER TABLE public.lwb_gate_log DROP CONSTRAINT %I', c);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.lwb_gate_log'::regclass AND conname = 'lwb_gate_log_kind_check2') THEN
    ALTER TABLE public.lwb_gate_log ADD CONSTRAINT lwb_gate_log_kind_check2
      CHECK (kind IN ('OUT','UNDO_OUT','MISMATCH','OTHER_IN','OTHER_OUT','DUTY','PALLET_IN'));
  END IF;
END;
$do$;

-- vehicle no. of a PO as the Gate Pass shows it ('' = none)
CREATE OR REPLACE FUNCTION public.lwb_gate_po_vehicle(p_order uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce((SELECT upper(regexp_replace(coalesce(to_jsonb(x)->>'vehicle_no',''),'[^A-Za-z0-9]','','g'))
                   FROM public.dispatch_assignments x WHERE x.order_id = p_order
                   ORDER BY (to_jsonb(x)->>'assigned_at') DESC NULLS LAST LIMIT 1), '')
$fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_po_vehicle(uuid) FROM PUBLIC, anon, authenticated;


-- ---------- party's own vehicle brings pallets back ----------
CREATE TABLE IF NOT EXISTS public.lwb_gate_pallet_ins (
  id            bigserial PRIMARY KEY,
  day           date NOT NULL,
  party_name    text NOT NULL CHECK (length(btrim(party_name)) BETWEEN 1 AND 200),
  vehicle_no    text CHECK (vehicle_no IS NULL OR length(vehicle_no) <= 20),
  pallets       integer NOT NULL DEFAULT 0 CHECK (pallets BETWEEN 0 AND 999),
  sheets        integer NOT NULL DEFAULT 0 CHECK (sheets BETWEEN 0 AND 9999),
  photo_paths   text[] NOT NULL DEFAULT '{}',
  note          text CHECK (note IS NULL OR length(note) <= 300),
  status        text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VERIFIED','REJECTED')),
  created_by    uuid NOT NULL,
  created_by_name text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  verified_by   uuid,
  verified_by_name text,
  verified_at   timestamptz,
  verify_note   text CHECK (verify_note IS NULL OR length(verify_note) <= 300),
  sp_entry_id   uuid,
  CHECK (pallets + sheets > 0)
);
CREATE INDEX IF NOT EXISTS lwb_gate_pallet_ins_st ON public.lwb_gate_pallet_ins (status, created_at DESC);
ALTER TABLE public.lwb_gate_pallet_ins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_gate_pallet_ins FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.lwb_gate_pallet_ins_id_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lwb_gate_pallet_photo_ok(p_read boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT coalesce(public.lwb_gate_role(auth.uid()) IN ('admin','manager','warehouse')
                        OR (p_read AND public.lwb_gate_role(auth.uid()) = 'accounts'), false) $fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_pallet_photo_ok(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_pallet_photo_ok(boolean) TO authenticated;

DO $do$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('lwb-gate-pallet-photos', 'lwb-gate-pallet-photos', false, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
    ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    DROP POLICY IF EXISTS lwb_gate_pallet_photo_upload ON storage.objects;
    CREATE POLICY lwb_gate_pallet_photo_upload ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'lwb-gate-pallet-photos' AND (storage.foldername(name))[1] = auth.uid()::text AND public.lwb_gate_pallet_photo_ok(false));
    DROP POLICY IF EXISTS lwb_gate_pallet_photo_read ON storage.objects;
    CREATE POLICY lwb_gate_pallet_photo_read ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'lwb-gate-pallet-photos' AND public.lwb_gate_pallet_photo_ok(true));
  END IF;
END;
$do$;

-- p = {party, vehicle, pallets, sheets, photos: [storage paths], note}
CREATE OR REPLACE FUNCTION public.lwb_gate_pallet_in_add(p jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_party text := btrim(coalesce(p->>'party',''));
  v_veh text := nullif(upper(regexp_replace(coalesce(p->>'vehicle',''),'[^A-Za-z0-9]','','g')),'');
  v_p int; v_s int; v_photos text[]; v_note text := nullif(btrim(coalesce(p->>'note','')),'');
  v_id bigint; v_by text := public.lwb_gate_name(auth.uid()); v_path text; v_ok boolean;
BEGIN
  IF NOT public.lwb_gate_can(auth.uid()) THEN
    RAISE EXCEPTION 'Only today''s gate duty holder (or Admin / Sales Head) can write a pallet return.';
  END IF;
  IF v_party = '' THEN RAISE EXCEPTION 'Pick the party.'; END IF;
  BEGIN v_p := coalesce(nullif(p->>'pallets','')::int,0); v_s := coalesce(nullif(p->>'sheets','')::int,0);
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Pallet and Sheet must be whole numbers.'; END;
  IF v_p NOT BETWEEN 0 AND 999 OR v_s NOT BETWEEN 0 AND 9999 THEN RAISE EXCEPTION 'Pallet must be 0 to 999 and Sheet 0 to 9999.'; END IF;
  IF v_p + v_s = 0 THEN RAISE EXCEPTION 'Write the pallets or sheets that came back.'; END IF;
  IF length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long.'; END IF;
  SELECT coalesce(array_agg(x), '{}') INTO v_photos FROM jsonb_array_elements_text(coalesce(p->'photos','[]')) x WHERE btrim(x) <> '';
  IF cardinality(v_photos) = 0 THEN RAISE EXCEPTION 'Take at least one photo of the pallets.'; END IF;
  IF cardinality(v_photos) > 6 THEN RAISE EXCEPTION 'Max 6 photos.'; END IF;
  FOREACH v_path IN ARRAY v_photos LOOP
    IF split_part(v_path, '/', 1) <> auth.uid()::text THEN RAISE EXCEPTION 'Photo upload is not valid. Take the photo again.'; END IF;
    IF to_regclass('storage.objects') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = ''lwb-gate-pallet-photos'' AND o.name = $1)'
        INTO v_ok USING v_path;
      IF NOT v_ok THEN RAISE EXCEPTION 'Photo not found. Take the photo again.'; END IF;
    END IF;
  END LOOP;

  INSERT INTO public.lwb_gate_pallet_ins (day, party_name, vehicle_no, pallets, sheets, photo_paths, note, created_by, created_by_name)
  VALUES (public.lwb_gate_today(), v_party, v_veh, v_p, v_s, v_photos, v_note, auth.uid(), v_by)
  RETURNING id INTO v_id;
  PERFORM public.lwb_gate_add_log('PALLET_IN', 'Party pallets in (Sales verify): ' || v_party || ' · ' || v_p || ' P' ||
    CASE WHEN v_s > 0 THEN ', ' || v_s || ' S' ELSE '' END, v_veh, NULL, NULL, jsonb_build_object('in_id', v_id), v_note);
  PERFORM public.lwb_gate_bell(public.lwb_gate_heads(), 'GATE_PALLET_IN', 'Verify pallets: ' || v_party,
    v_by || ' took ' || v_p || ' pallets' || CASE WHEN v_s > 0 THEN ' + ' || v_s || ' sheets' ELSE '' END || ' back from ' || v_party
      || coalesce(' (' || v_veh || ')','') || ' at the gate. Please verify.', 'GATE', v_id::text);
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_pallet_in_verify(p_id bigint, p_ok boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE r public.lwb_gate_pallet_ins%ROWTYPE; v_e uuid; v_by text := public.lwb_gate_name(auth.uid());
  v_note text := nullif(btrim(coalesce(p_note,'')),'');
BEGIN
  IF coalesce(public.lwb_gate_role(auth.uid()) NOT IN ('admin','manager'), true) THEN
    RAISE EXCEPTION 'Only the Sales Head or Admin can verify a pallet return.';
  END IF;
  IF length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long.'; END IF;
  SELECT * INTO r FROM public.lwb_gate_pallet_ins WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pallet return not found.'; END IF;
  IF r.status <> 'PENDING' THEN RAISE EXCEPTION 'Already %.', lower(r.status); END IF;
  IF NOT coalesce(p_ok, false) AND v_note IS NULL THEN RAISE EXCEPTION 'Write why it is wrong.'; END IF;
  IF p_ok THEN
    INSERT INTO public.lwb_sp_entries (entry_date, entry_type, party_name, pallets, sheets, ref_no, vehicle_no, note, source, verified_at, verified_by)
    VALUES (r.day, 'PARTY_IN', r.party_name, r.pallets, r.sheets, 'GATE-' || r.id, r.vehicle_no,
            left('Returned · party vehicle · gate ' || coalesce(r.created_by_name,'') || coalesce(' · ' || r.note,''), 300), 'GATE_IN', now(), auth.uid())
    RETURNING id INTO v_e;
  END IF;
  UPDATE public.lwb_gate_pallet_ins SET status = CASE WHEN p_ok THEN 'VERIFIED' ELSE 'REJECTED' END,
    verified_by = auth.uid(), verified_by_name = v_by, verified_at = now(), verify_note = v_note, sp_entry_id = v_e
  WHERE id = r.id;
  IF NOT p_ok THEN
    PERFORM public.lwb_gate_bell(ARRAY[r.created_by, public.lwb_gate_holder()], 'GATE_PALLET_IN', 'Pallet return not OK: ' || r.party_name,
      v_by || ': ' || v_note || '. Count again and write it again.', 'GATE', r.id::text);
  END IF;
  RETURN jsonb_build_object('id', r.id, 'status', CASE WHEN p_ok THEN 'VERIFIED' ELSE 'REJECTED' END);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_gate_pallet_in_add(jsonb), public.lwb_gate_pallet_in_verify(bigint, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_pallet_in_add(jsonb), public.lwb_gate_pallet_in_verify(bigint, boolean, text) TO authenticated;

-- POs that went out from p_from on: trip day + vehicle + pallet counts (internal)
CREATE OR REPLACE FUNCTION public.lwb_gate_pallet_pos(p_from timestamptz)
RETURNS TABLE (order_id uuid, order_no text, party text, out_at timestamptz, out_day date, vehicle_no text, driver text,
  driver_mobile text, gp integer, gs integer, rp integer, rs integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT o.id, o.order_no, btrim(o.customer_name), d.out_at, (d.out_at AT TIME ZONE 'Asia/Kolkata')::date,
         upper(regexp_replace(coalesce(da.j->>'vehicle_no',''),'[^A-Za-z0-9]','','g')),
         coalesce(nullif(da.j->>'driver_name',''), nullif(da.j->>'transporter_name','')), nullif(da.j->>'driver_mobile',''),
         coalesce(o.sp_pallets,0), coalesce(o.sp_sheets,0), coalesce(o.sp_ret_pallets,0), coalesce(o.sp_ret_sheets,0)
  FROM public.lwb_po_out_delivery d
  JOIN public.orders o ON o.id = d.order_id
  LEFT JOIN LATERAL (SELECT to_jsonb(x) AS j FROM public.dispatch_assignments x WHERE x.order_id = o.id
                     ORDER BY (to_jsonb(x)->>'assigned_at') DESC NULLS LAST LIMIT 1) da ON true
  WHERE d.out_at >= p_from AND lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','canceled')
$fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_pallet_pos(timestamptz) FROM PUBLIC, anon, authenticated;

-- ---------- board ----------
CREATE OR REPLACE FUNCTION public.lwb_gate_pallet_board(p_days integer DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_gate_role(auth.uid());
  v_day date := public.lwb_gate_today();
  -- Gate Pass went live on 1 Dec 2026
  v_from timestamptz := greatest((v_day - least(greatest(coalesce(p_days,30),1),120))::timestamp AT TIME ZONE 'Asia/Kolkata',
                                 timestamptz '2026-12-01 00:00+05:30');
  v_trips jsonb; v_wait jsonb; v_parties jsonb; v_veh jsonb; v_ins jsonb; v_names jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin','manager','warehouse','accounts') THEN
    RAISE EXCEPTION 'Godown Manager / Sales Head / Accounts / Admin only.';
  END IF;

  -- trips that took pallets / sheets (or were already checked)
  WITH t AS (
    SELECT p.out_day, p.vehicle_no, min(p.out_at) AS out_at,
           (array_agg(p.driver ORDER BY p.out_at) FILTER (WHERE p.driver IS NOT NULL))[1] AS driver,
           (array_agg(p.driver_mobile ORDER BY p.out_at) FILTER (WHERE p.driver_mobile IS NOT NULL))[1] AS mobile,
           sum(p.gp)::int AS gp, sum(p.gs)::int AS gs, sum(p.rp)::int AS rp, sum(p.rs)::int AS rs,
           jsonb_agg(jsonb_build_object('order_id', p.order_id, 'order_no', p.order_no, 'party', p.party,
             'gp', p.gp, 'gs', p.gs, 'rp', p.rp, 'rs', p.rs) ORDER BY p.party, p.order_no) AS pos
    FROM public.lwb_gate_pallet_pos(v_from) p GROUP BY p.out_day, p.vehicle_no
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('day', t.out_day, 'vehicle_no', t.vehicle_no, 'out_at', t.out_at,
           'driver', coalesce(c.driver_name, t.driver), 'driver_mobile', coalesce(c.driver_mobile, t.mobile),
           'gp', t.gp, 'gs', t.gs, 'rp', t.rp, 'rs', t.rs, 'pos', t.pos,
           'check', CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object('id', c.id, 'at', coalesce(c.updated_at, c.checked_at),
             'by', c.checked_by_name, 'note', c.note, 'bp', c.back_pallets, 'bs', c.back_sheets, 'day', c.check_day) END)
         ORDER BY (c.id IS NOT NULL), t.out_at DESC), '[]')
  INTO v_trips
  FROM t LEFT JOIN public.lwb_gate_pallet_checks c ON c.out_day = t.out_day AND c.vehicle_no = t.vehicle_no
  WHERE t.gp + t.gs + t.rp + t.rs > 0 OR c.id IS NOT NULL;

  -- vehicle / driver account
  WITH t AS (
    SELECT p.out_day, p.vehicle_no, sum(p.gp)::int gp, sum(p.gs)::int gs, sum(p.rp)::int rp, sum(p.rs)::int rs,
           (array_agg(p.driver ORDER BY p.out_at DESC) FILTER (WHERE p.driver IS NOT NULL))[1] AS driver,
           max(p.out_at) AS last_out
    FROM public.lwb_gate_pallet_pos(v_from) p GROUP BY p.out_day, p.vehicle_no
  ), tc AS (
    SELECT t.*, EXISTS (SELECT 1 FROM public.lwb_gate_pallet_checks c WHERE c.out_day = t.out_day AND c.vehicle_no = t.vehicle_no) AS ok
    FROM t WHERE t.gp + t.gs + t.rp + t.rs > 0
  )
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'open_p')::int DESC, x->>'last_out' DESC), '[]') INTO v_veh FROM (
    SELECT jsonb_build_object('vehicle_no', tc.vehicle_no,
             'driver', (array_agg(tc.driver ORDER BY tc.last_out DESC) FILTER (WHERE tc.driver IS NOT NULL))[1],
             'trips', count(*), 'open', count(*) FILTER (WHERE NOT tc.ok),
             'gp', sum(tc.gp), 'gs', sum(tc.gs),
             'bp', sum(tc.rp) FILTER (WHERE tc.ok), 'bs', sum(tc.rs) FILTER (WHERE tc.ok),
             'open_p', coalesce(sum(tc.gp) FILTER (WHERE NOT tc.ok),0), 'open_s', coalesce(sum(tc.gs) FILTER (WHERE NOT tc.ok),0),
             'last_out', max(tc.last_out)) AS x
    FROM tc GROUP BY tc.vehicle_no
  ) s;

  -- party balance (whole Sheet & Pallet Ledger, not only the period)
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'p')::int DESC, (x->>'s')::int DESC, x->>'party'), '[]') INTO v_parties FROM (
    SELECT jsonb_build_object('party', max(btrim(e.party_name)),
             'p', sum(CASE e.entry_type WHEN 'PARTY_OUT' THEN e.pallets ELSE -e.pallets END)::int,
             's', sum(CASE e.entry_type WHEN 'PARTY_OUT' THEN e.sheets ELSE -e.sheets END)::int,
             'given', sum(e.pallets) FILTER (WHERE e.entry_type = 'PARTY_OUT')::int,
             'back', coalesce(sum(e.pallets) FILTER (WHERE e.entry_type = 'PARTY_IN'),0)::int,
             'last', max(e.entry_date)) AS x
    FROM public.lwb_sp_entries e
    WHERE e.entry_type IN ('PARTY_OUT','PARTY_IN') AND length(btrim(coalesce(e.party_name,''))) > 0
    GROUP BY upper(regexp_replace(btrim(e.party_name),'\s+',' ','g'))
    HAVING sum(CASE e.entry_type WHEN 'PARTY_OUT' THEN e.pallets ELSE -e.pallets END) <> 0
        OR sum(CASE e.entry_type WHEN 'PARTY_OUT' THEN e.sheets ELSE -e.sheets END) <> 0
  ) s;

  -- pallets on POs waiting at the gate (loaded, not out yet)
  SELECT coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'p', coalesce(o.sp_pallets,0), 's', coalesce(o.sp_sheets,0))), '[]')
  INTO v_wait FROM public.orders o
  WHERE lower(btrim(coalesce(o.status::text,''))) IN ('loaded','invoiced','dispatched')
    AND coalesce(o.sp_pallets,0) + coalesce(o.sp_sheets,0) > 0
    AND NOT EXISTS (SELECT 1 FROM public.lwb_po_out_delivery d WHERE d.order_id = o.id);

  -- party-vehicle returns: waiting for Sales verify + last 15 days
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'day', i.day, 'party', i.party_name, 'vehicle_no', i.vehicle_no,
           'p', i.pallets, 's', i.sheets, 'photos', i.photo_paths, 'note', i.note, 'status', i.status, 'by', i.created_by_name,
           'at', i.created_at, 'vby', i.verified_by_name, 'vat', i.verified_at, 'vnote', i.verify_note)
         ORDER BY (i.status <> 'PENDING'), i.created_at DESC), '[]')
  INTO v_ins FROM public.lwb_gate_pallet_ins i WHERE i.status = 'PENDING' OR i.created_at >= now() - interval '15 days';

  SELECT coalesce(jsonb_agg(DISTINCT btrim(c.customer_name)), '[]') INTO v_names
  FROM public.lwb_customer_master c WHERE coalesce((to_jsonb(c)->>'is_active')::boolean, true) AND length(btrim(coalesce(c.customer_name,''))) > 0;

  RETURN jsonb_build_object('day', v_day, 'from', (v_from AT TIME ZONE 'Asia/Kolkata')::date,
    'can_check', public.lwb_gate_is_holder(auth.uid()) OR v_role = 'admin', 'is_admin', v_role = 'admin',
    'can_add', public.lwb_gate_can(auth.uid()), 'can_verify', v_role IN ('admin','manager'),
    'trips', v_trips, 'vehicles', v_veh, 'parties', v_parties, 'wait', v_wait, 'ins', v_ins, 'names', v_names);
END;
$fn$;

-- ---------- save the gate count of one trip ----------
-- p = {day: 'YYYY-MM-DD', vehicle: 'GJ05AB1234' | '', lines: [{order_id, p, s}], note}
CREATE OR REPLACE FUNCTION public.lwb_gate_pallet_check(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  v_role text := public.lwb_gate_role(auth.uid());
  v_admin boolean := v_role IS NOT DISTINCT FROM 'admin';
  v_day date;
  v_veh text := upper(regexp_replace(coalesce(p->>'vehicle',''),'[^A-Za-z0-9]','','g'));
  v_note text := nullif(btrim(coalesce(p->>'note','')),'');
  v_old public.lwb_gate_pallet_checks%ROWTYPE;
  v_ids uuid[]; v_trip uuid[]; v_bad text; l jsonb;
  v_gp int; v_gs int; v_bp int := 0; v_bs int := 0; v_n int; v_lines jsonb := '[]';
  v_drv text; v_mob text; v_by text := public.lwb_gate_name(auth.uid()); v_title text;
BEGIN
  IF NOT (public.lwb_gate_is_holder(auth.uid()) OR v_admin) THEN
    RAISE EXCEPTION 'Only today''s gate duty holder (or Admin) can approve pallets.';
  END IF;
  BEGIN v_day := (p->>'day')::date; EXCEPTION WHEN others THEN v_day := NULL; END;
  IF v_day IS NULL THEN RAISE EXCEPTION 'Trip day is missing.'; END IF;
  IF length(coalesce(v_note,'')) > 300 THEN RAISE EXCEPTION 'Note is too long.'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN
    RAISE EXCEPTION 'No PO in this trip.';
  END IF;

  -- POs of that trip (out that IST day on that vehicle)
  SELECT array_agg(d.order_id) INTO v_trip
  FROM public.lwb_po_out_delivery d JOIN public.orders o ON o.id = d.order_id
  WHERE (d.out_at AT TIME ZONE 'Asia/Kolkata')::date = v_day AND public.lwb_gate_po_vehicle(d.order_id) = v_veh
    AND lower(btrim(coalesce(o.status::text,''))) NOT IN ('cancelled','canceled');
  IF v_trip IS NULL THEN RAISE EXCEPTION 'No vehicle % went out on %.', coalesce(nullif(v_veh,''),'(no number)'), v_day; END IF;

  SELECT array_agg((x->>'order_id')::uuid) INTO v_ids FROM jsonb_array_elements(p->'lines') x;
  IF EXISTS (SELECT 1 FROM unnest(v_ids) i WHERE NOT (i = ANY(v_trip))) THEN
    RAISE EXCEPTION 'A PO is not on this vehicle trip. Refresh and try again.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p->'lines') x
             WHERE coalesce((x->>'p')::int,0) NOT BETWEEN 0 AND 999 OR coalesce((x->>'s')::int,0) NOT BETWEEN 0 AND 9999) THEN
    RAISE EXCEPTION 'Pallet must be 0 to 999 and Sheet 0 to 9999.';
  END IF;

  SELECT * INTO v_old FROM public.lwb_gate_pallet_checks WHERE out_day = v_day AND vehicle_no = v_veh FOR UPDATE;
  IF FOUND AND NOT v_admin AND v_old.check_day <> public.lwb_gate_today() THEN
    RAISE EXCEPTION 'Checked on %. Only Admin can change an older pallet check.', to_char(v_old.check_day, 'DD-MM-YYYY');
  END IF;

  -- write the count on each PO (same columns as the PO "Pallet" popup) and its ledger row
  FOR l IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    UPDATE public.orders SET sp_ret_pallets = nullif(coalesce((l->>'p')::int,0),0), sp_ret_sheets = nullif(coalesce((l->>'s')::int,0),0)
      WHERE id = (l->>'order_id')::uuid
        AND (sp_ret_pallets, sp_ret_sheets) IS DISTINCT FROM (nullif(coalesce((l->>'p')::int,0),0), nullif(coalesce((l->>'s')::int,0),0));
    PERFORM public.lwb_sp_sync_order_return((l->>'order_id')::uuid);
    UPDATE public.lwb_sp_entries SET vehicle_no = nullif(v_veh,''), note = 'Returned · gate check'
      WHERE order_id = (l->>'order_id')::uuid AND source = 'ORDER_RETURN'
        AND (vehicle_no, note) IS DISTINCT FROM (nullif(v_veh,''), 'Returned · gate check');
  END LOOP;

  SELECT coalesce(sum(coalesce(o.sp_pallets,0)),0), coalesce(sum(coalesce(o.sp_sheets,0)),0),
         coalesce(sum(coalesce(o.sp_ret_pallets,0)),0), coalesce(sum(coalesce(o.sp_ret_sheets,0)),0), count(*),
         jsonb_agg(jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'party', o.customer_name,
           'gp', coalesce(o.sp_pallets,0), 'gs', coalesce(o.sp_sheets,0), 'bp', coalesce(o.sp_ret_pallets,0), 'bs', coalesce(o.sp_ret_sheets,0)) ORDER BY o.order_no)
  INTO v_gp, v_gs, v_bp, v_bs, v_n, v_lines
  FROM public.orders o WHERE o.id = ANY(v_trip);

  SELECT coalesce(nullif(to_jsonb(x)->>'driver_name',''), nullif(to_jsonb(x)->>'transporter_name','')), nullif(to_jsonb(x)->>'driver_mobile','')
  INTO v_drv, v_mob FROM public.dispatch_assignments x WHERE x.order_id = ANY(v_trip)
  ORDER BY (to_jsonb(x)->>'assigned_at') DESC NULLS LAST LIMIT 1;

  INSERT INTO public.lwb_gate_pallet_checks AS c (out_day, vehicle_no, driver_name, driver_mobile, order_ids, given_pallets, given_sheets,
      back_pallets, back_sheets, lines, note, checked_by, checked_by_name, checked_at, check_day)
  VALUES (v_day, v_veh, v_drv, v_mob, v_trip, v_gp, v_gs, v_bp, v_bs, v_lines, v_note, auth.uid(), v_by, now(), public.lwb_gate_today())
  ON CONFLICT (out_day, vehicle_no) DO UPDATE SET driver_name = EXCLUDED.driver_name, driver_mobile = EXCLUDED.driver_mobile,
      order_ids = EXCLUDED.order_ids, given_pallets = EXCLUDED.given_pallets, given_sheets = EXCLUDED.given_sheets,
      back_pallets = EXCLUDED.back_pallets, back_sheets = EXCLUDED.back_sheets, lines = EXCLUDED.lines, note = EXCLUDED.note,
      checked_by = EXCLUDED.checked_by, checked_by_name = EXCLUDED.checked_by_name, updated_at = now();

  v_title := 'Pallets back' || CASE WHEN v_old.id IS NOT NULL THEN ' (re-count)' ELSE '' END || ': ' || v_bp || ' of ' || v_gp || ' P'
    || CASE WHEN v_gs + v_bs > 0 THEN ', ' || v_bs || ' of ' || v_gs || ' S' ELSE '' END
    || CASE WHEN v_gp - v_bp > 0 THEN ' · ' || (v_gp - v_bp) || ' P left with parties' ELSE '' END
    || ' · trip ' || to_char(v_day, 'DD-MM');
  PERFORM public.lwb_gate_add_log('PALLET_IN', v_title, v_veh, v_trip, NULL,
    jsonb_build_object('gp', v_gp, 'gs', v_gs, 'bp', v_bp, 'bs', v_bs, 'day', v_day), v_note);
  IF v_bp < v_gp THEN
    PERFORM public.lwb_gate_bell(public.lwb_gate_heads(), 'GATE_PALLET',
      'Pallets: ' || (v_gp - v_bp) || ' left with parties · ' || coalesce(nullif(v_veh,''),'vehicle'),
      v_by || ' counted ' || v_bp || ' of ' || v_gp || ' pallets back on ' || coalesce(nullif(v_veh,''),'the vehicle')
        || coalesce(' (' || v_drv || ')','') || '.' || coalesce(' Note: ' || v_note, ''), 'GATE', v_day::text);
  END IF;
  RETURN jsonb_build_object('pos', v_n, 'gp', v_gp, 'gs', v_gs, 'bp', v_bp, 'bs', v_bs, 'recount', v_old.id IS NOT NULL);
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_gate_pallet_board(integer), public.lwb_gate_pallet_check(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_pallet_board(integer), public.lwb_gate_pallet_check(jsonb) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

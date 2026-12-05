-- LUXURY WRIST BRAND ERP — SLAB / GRADE RATES WERE NOT SAVING (5 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_party_grade_setup.sql). Safe to run again. Nothing is dropped.
--
-- Mohit (5 Dec 2026): set 150ML MZ grade rates in Update rate; the Rate Ledger shows them but the Slab Rate list
-- still says "Set rate". Cause: lwb_rate_slabs_save started with a bare "DELETE FROM lwb_rate_slab_rates", which
-- Supabase safeupdate refuses ("DELETE requires a WHERE clause"), so the whole slab save failed every time while the
-- Rate Ledger entry was already written. Fix:
--   * lwb_rate_slabs_save: delete only the rows no longer sent, upsert the rest (only changed rates are written).
--   * Once: grade / focus rates typed since 4 Dec are put back from the Rate Ledger (latest typed value per pack and
--     grade), only where the pack has no rate for that grade. Nothing typed is overwritten.
-- Only slab rate rows are written. No order, bill, stock, ledger or Tally change.

BEGIN;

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
  -- Grade / slab rates of every pack: keep the rows still sent, write new / changed ones. (Was a bare
  -- "DELETE FROM lwb_rate_slab_rates", which Supabase safeupdate refuses, so no typed slab rate was ever saved.)
  DELETE FROM public.lwb_rate_slab_rates r
   WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_rates, '[]'::jsonb)) x
                      WHERE x->>'pack_id' = r.pack_id::text AND x->>'code' = r.code
                        AND nullif(x->>'rate','')::numeric > 0 AND (x->>'code') = ANY(v_codes));
  INSERT INTO public.lwb_rate_slab_rates AS t (pack_id, code, rate)
  SELECT DISTINCT ON ((x->>'pack_id')::uuid, x->>'code') (x->>'pack_id')::uuid, x->>'code', (x->>'rate')::numeric
  FROM jsonb_array_elements(coalesce(p_rates, '[]'::jsonb)) x
  WHERE nullif(x->>'rate','')::numeric > 0 AND (x->>'code') = ANY(v_codes)
    AND EXISTS (SELECT 1 FROM public.lwb_rate_packs p WHERE p.id = (x->>'pack_id')::uuid)
  ON CONFLICT (pack_id, code) DO UPDATE SET rate = EXCLUDED.rate WHERE t.rate IS DISTINCT FROM EXCLUDED.rate;
END;
$fn$;

-- Put back the grade rates that the Rate Ledger has but the list lost.
DO $fix$
DECLARE v_n integer;
BEGIN
  INSERT INTO public.lwb_rate_slab_rates (pack_id, code, rate)
  SELECT DISTINCT ON (p.id, kv.key) p.id, kv.key, (kv.value #>> '{}')::numeric
    FROM public.lwb_rate_history h
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(h.rows) = 'array' THEN h.rows ELSE '[]'::jsonb END) r
    JOIN public.lwb_rate_packs p ON upper(btrim(p.pack_name)) = upper(btrim(r->>'name'))
    CROSS JOIN LATERAL jsonb_each(r) kv
    JOIN public.lwb_rate_slabs s ON s.code = kv.key AND NOT s.is_base AND s.kind IN ('grade','focus')
   WHERE h.created_at >= '2026-12-04' AND kv.key ~ '^s[0-9]+$' AND jsonb_typeof(kv.value) = 'number' AND (kv.value #>> '{}')::numeric > 0
   ORDER BY p.id, kv.key, h.created_at DESC, h.id DESC
  ON CONFLICT (pack_id, code) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'Grade rates put back from the Rate Ledger: %', v_n;
END
$fix$;

COMMIT;

NOTIFY pgrst, 'reload schema';

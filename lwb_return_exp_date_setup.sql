-- LUXURY WRIST BRAND ERP — EXPIRY DATE ON A PARTY'S RETURN (Mohit, 1 Jan 2027)
--
-- Mohit wants Date, Party, Item, Quantity, Reason and Expiry Date of every return. The expiry date was never asked.
-- lwb_gate_return_add takes an optional "dates" list in each item line: [{"k":"exp","cs":1,"pcs":0,"on":"2026-12-31"}]
-- (k = good / dmg / gas / leak / exp). It is kept in that line of lwb_gate_returns.lines as
-- "dates": [{"k":"expiry","pcs":24,"on":"2026-12-31"}]. No date = the line is as before.
-- Only that function is patched (live text, one place); quantities, stock, bells and rights stay as they are.
-- Run after: lwb_return_edit_setup.sql. Old returns are not touched. Safe to run again.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_return_dates(p_dates jsonb, p_sku text, p_per integer, p_qty jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $fn$
DECLARE x jsonb; k text; n bigint; d date; v jsonb := '[]'::jsonb; used jsonb := '{}'::jsonb;
BEGIN
  IF p_dates IS NULL OR jsonb_typeof(p_dates) = 'null' THEN RETURN '{}'::jsonb; END IF;
  IF jsonb_typeof(p_dates) <> 'array' OR jsonb_array_length(p_dates) > 20 THEN RAISE EXCEPTION 'Check the expiry date of %', p_sku; END IF;
  FOR x IN SELECT * FROM jsonb_array_elements(p_dates) LOOP
    k := CASE x->>'k' WHEN 'good' THEN 'good' WHEN 'dmg' THEN 'damage' WHEN 'gas' THEN 'gasless' WHEN 'leak' THEN 'leak' WHEN 'exp' THEN 'expiry' END;
    IF k IS NULL OR coalesce(x->>'on','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
       OR coalesce(nullif(x->>'cs',''),'0') !~ '^[0-9]{1,6}$' OR coalesce(nullif(x->>'pcs',''),'0') !~ '^[0-9]{1,6}$' THEN
      RAISE EXCEPTION 'Check the expiry date of %', p_sku;
    END IF;
    BEGIN d := (x->>'on')::date; EXCEPTION WHEN others THEN RAISE EXCEPTION 'Check the expiry date of %', p_sku; END;
    n := coalesce(nullif(x->>'cs',''),'0')::bigint * p_per + coalesce(nullif(x->>'pcs',''),'0')::bigint;
    used := used || jsonb_build_object(k, coalesce((used->>k)::bigint, 0) + n);
    IF n = 0 OR (used->>k)::bigint > coalesce((p_qty->>k)::bigint, 0) THEN RAISE EXCEPTION 'The quantity with an expiry date is more than the return of %', p_sku; END IF;
    v := v || jsonb_build_object('k', k, 'pcs', n, 'on', d);
  END LOOP;
  RETURN CASE WHEN jsonb_array_length(v) > 0 THEN jsonb_build_object('dates', v) ELSE '{}'::jsonb END;
END $fn$;
REVOKE ALL ON FUNCTION public.lwb_return_dates(jsonb, text, integer, jsonb) FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE
  d text := pg_get_functiondef('public.lwb_gate_return_add(jsonb)'::regprocedure);
  a CONSTANT text := 'v_out := v_out || jsonb_build_object(''sku_id'', s.id,';
  b CONSTANT text := '''short'', 0, ''in_master'', true);';
BEGIN
  IF strpos(d, 'lwb_return_dates') > 0 THEN RETURN; END IF;
  IF (length(d) - length(replace(d, a, ''))) <> length(a) OR (length(d) - length(replace(d, b, ''))) <> length(b) THEN
    RAISE EXCEPTION 'lwb_gate_return_add has changed: the expiry date patch does not fit';
  END IF;
  d := replace(d, a, 'v_out := v_out || (jsonb_build_object(''sku_id'', s.id,');
  d := replace(d, b, '''short'', 0, ''in_master'', true)
      || public.lwb_return_dates(e->''dates'', s.sku_name, s.per, jsonb_build_object(''good'', v_g, ''damage'', v_d, ''gasless'', v_s, ''leak'', v_k, ''expiry'', v_x)));');
  EXECUTE d;
END $do$;

COMMIT;

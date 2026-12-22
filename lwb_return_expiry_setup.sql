-- LUXURY WRIST BRAND ERP — EXPIRY ON THE RETURN COUNT (Mohit, 22 Dec 2026)
--
-- Mohit: the return forms had Good / Damage / Gasless / Leakage-Breakage but no Expiry. Expiry is now a fifth
-- count, on a bill return (lwb_return_count) and on a return without a bill (lwb_gate_return_add).
--   * Lines sent by the page may carry exp_cs / exp_pcs; saved lines carry "expiry" (pcs). Old lines have none = 0.
--   * Verify puts it in the EXPIRY stock place (already in Stock Transfer, Inventory and Damage Register), never in
--     saleable. Like market damage, the Damage Register then lists it under Destroy (lwb_dmg_route).
--   * Both save functions also return expiry_pcs, so the page can tell when this file has not run yet.
-- Party money is not changed: the count never touched it.
-- The four live functions are changed in place (text replace); a line that is not found stops the file, so
-- nothing is half changed. Run it again after lwb_return_verify_setup.sql or lwb_return_no_bill_setup.sql.
-- Needs: both of those files. Nothing is dropped or deleted. Safe to run again.

BEGIN;

DO $do$
DECLARE
  f text; d text; r text[]; per text;
  save_fns CONSTANT text[] := ARRAY['public.lwb_return_count(uuid,jsonb,text)','public.lwb_gate_return_add(jsonb)'];
  verify_fns CONSTANT text[] := ARRAY['public.lwb_return_verify(uuid,boolean,text)','public.lwb_gate_return_verify(uuid,boolean,text)'];
  reps text[][];
BEGIN
  -- ---------- count / add ----------
  FOREACH f IN ARRAY save_fns LOOP
    d := pg_get_functiondef(f::regprocedure);
    IF position('exp_cs' IN d) > 0 THEN CONTINUE; END IF;
    per := CASE WHEN f LIKE '%lwb_return_count%' THEN 'l.pcs_per_case' ELSE 's.per' END;
    reps := ARRAY[
      ['v_k bigint;', 'v_k bigint; v_x bigint; v_tx bigint := 0;'],
      [$s$'leak_cs','leak_pcs'];$s$, $s$'leak_cs','leak_pcs','exp_cs','exp_pcs'];$s$],
      [$s$coalesce(nullif(btrim(e->>'leak_pcs'),''),'0')::bigint;$s$,
       $s$coalesce(nullif(btrim(e->>'leak_pcs'),''),'0')::bigint;
    v_x := coalesce(nullif(btrim(e->>'exp_cs'),''),'0')::bigint * $s$ || per || $s$ + coalesce(nullif(btrim(e->>'exp_pcs'),''),'0')::bigint;
    v_tx := v_tx + v_x;$s$],
      ['v_d + v_s + v_k', 'v_d + v_s + v_k + v_x'],
      [$s$'leak', v_k,$s$, $s$'leak', v_k, 'expiry', v_x,$s$],
      [$s$'leak/break ' || public.lwb_rc_qty(v_k, $s$ || per || ') END',
       $s$'leak/break ' || public.lwb_rc_qty(v_k, $s$ || per || $s$) END,
      CASE WHEN v_x > 0 THEN 'expiry ' || public.lwb_rc_qty(v_x, $s$ || per || ') END'],
      ['RETURN jsonb_build_object(', $s$RETURN jsonb_build_object('expiry_pcs', v_tx, $s$]];
    IF f LIKE '%lwb_return_count%' THEN
      reps := reps || ARRAY[['l.qty_pcs - v_g - v_d - v_s - v_k', 'l.qty_pcs - v_g - v_d - v_s - v_k - v_x']];
    END IF;
    FOREACH r SLICE 1 IN ARRAY reps LOOP
      IF position(r[1] IN d) = 0 THEN RAISE EXCEPTION '%: line not found: %', f, r[1]; END IF;
      d := replace(d, r[1], r[2]);
    END LOOP;
    EXECUTE d;
  END LOOP;

  -- ---------- verify: into stock ----------
  FOREACH f IN ARRAY verify_fns LOOP
    d := pg_get_functiondef(f::regprocedure);
    IF position('EXPIRY' IN d) > 0 THEN CONTINUE; END IF;
    IF position($s$('LEAKAGE','leak',4))$s$ IN d) = 0 THEN RAISE EXCEPTION '%: stock place line not found', f; END IF;
    EXECUTE replace(d, $s$('LEAKAGE','leak',4))$s$, $s$('LEAKAGE','leak',4), ('EXPIRY','expiry',5))$s$);
  END LOOP;
END $do$;

COMMIT;
NOTIFY pgrst, 'reload schema';

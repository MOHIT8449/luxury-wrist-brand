-- Viha billing: margin of a PO paid before loading (Mohit, 28 Dec 2026).
-- The margin is counted on loaded cases. Money received before loading closed Luxury's bill, but the margin was 0 then and stayed in the
-- party's advance after loading. Now, when the PO is loaded, the party's free money goes to its margin (lwb_viha_apply).
-- Changes the live function in place. Run again after lwb_viha_billing_setup.sql. Safe to run again.

DO $p$ DECLARE v text := pg_get_functiondef('public.lwb_viha_sync_trg()'::regprocedure);
  a text := 'IF public.lwb_viha_margin_fit(v_id) THEN'; b text := 'IF public.lwb_viha_margin_fit(v_id) OR public.lwb_viha_margin_left(v_id) > 0 THEN';
BEGIN
  IF position(b IN v) > 0 THEN RETURN; END IF;
  IF position(a IN v) = 0 THEN RAISE EXCEPTION 'lwb_viha_sync_trg is not as expected'; END IF;
  EXECUTE replace(v, a, b);
END $p$;

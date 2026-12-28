-- LUXURY WRIST BRAND ERP — HEAD SALES HEAD IN THE TEAM TREE (Mohit, voice, 28 Dec 2026)
--
-- Mohit: Admin > HARSH GOLAKIYA > the other two Sales Heads (VISHAL PATEL, VINAS ZALAVADIYA) and all salesmen.
-- Saved where Admin edits it: Tasks > Team tree > "Reports to" (lwb_task_boss). The salesmen are under him already
-- (lwb_salesmen.head_id). Read it with lwb_task_under(user, boss); it goes down all levels.
-- A "Reports to" that Admin has set himself is never changed. Safe to run again. Run after lwb_task_team_scope_setup.sql.
BEGIN;
DO $do$
DECLARE v_head uuid; n integer;
BEGIN
  SELECT p.id INTO STRICT v_head FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'manager' AND upper(btrim(p.full_name)) = 'HARSH GOLAKIYA';
  SELECT count(*) INTO n FROM public.user_profiles p WHERE p.active AND lower(btrim(p.role)) = 'manager' AND upper(btrim(p.full_name)) IN ('VISHAL PATEL', 'VINAS ZALAVADIYA');
  IF n <> 2 THEN RAISE EXCEPTION 'Expected 2 Sales Heads, found %', n; END IF;
  INSERT INTO public.lwb_task_boss(user_id, boss_id, set_by_name)
  SELECT p.id, v_head, 'Admin' FROM public.user_profiles p
  WHERE p.active AND lower(btrim(p.role)) = 'manager' AND upper(btrim(p.full_name)) IN ('VISHAL PATEL', 'VINAS ZALAVADIYA')
    AND NOT public.lwb_task_under(v_head, p.id)
  ON CONFLICT (user_id) DO NOTHING;
END $do$;
COMMIT;

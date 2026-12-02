-- LUXURY WRIST BRAND ERP — "WHAT'S NEW" POPUP: WHO HAS SEEN WHICH UPDATE
--
-- Auto-applied on merge (Supabase apply workflow). Safe to run again.
--
-- The list of updates lives in the code: whats-new.json (every PR adds its own entry,
-- see CLAUDE.md). The database only keeps, per login, the newest update number he
-- pressed "OK, seen" on, so the popup does not open again on his other phone / PC.
--
-- Only the new table lwb_whats_new_seen is written. No order, stock, bill, payment or
-- ledger data is changed.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_whats_new_seen(
  user_id uuid PRIMARY KEY,
  last_id integer NOT NULL DEFAULT 0 CHECK (last_id >= 0),
  seen_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lwb_whats_new_seen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lwb_whats_new_seen FROM anon, authenticated;
DROP POLICY IF EXISTS lwb_whats_new_seen_own ON public.lwb_whats_new_seen;
CREATE POLICY lwb_whats_new_seen_own ON public.lwb_whats_new_seen
  FOR SELECT TO authenticated USING (user_id = auth.uid());
GRANT SELECT ON public.lwb_whats_new_seen TO authenticated;

-- Newest update number this login has seen (0 = never pressed OK).
CREATE OR REPLACE FUNCTION public.lwb_whats_new_last()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT coalesce((SELECT s.last_id FROM public.lwb_whats_new_seen s WHERE s.user_id = auth.uid()), 0);
$fn$;

-- "OK, seen": keep the higher number (an old tab can never move it back).
CREATE OR REPLACE FUNCTION public.lwb_whats_new_mark(p_id integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Login needed'; END IF;
  IF p_id IS NULL OR p_id < 0 OR p_id > 1000000 THEN RAISE EXCEPTION 'Invalid update number'; END IF;
  INSERT INTO public.lwb_whats_new_seen(user_id, last_id, seen_at) VALUES (auth.uid(), p_id, now())
  ON CONFLICT (user_id) DO UPDATE
    SET last_id = greatest(public.lwb_whats_new_seen.last_id, excluded.last_id), seen_at = now()
  RETURNING last_id INTO v;
  RETURN v;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_whats_new_last() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.lwb_whats_new_mark(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_whats_new_last() TO authenticated;
GRANT EXECUTE ON FUNCTION public.lwb_whats_new_mark(integer) TO authenticated;

COMMIT;

-- LUXURY WRIST BRAND ERP — ROI ON A GRADE RATE, PACK (CATEGORY) WISE (4 Dec 2026)
--
-- Runs by itself when merged to main (after lwb_party_rate_roi_setup.sql and lwb_party_grade_setup.sql).
-- Safe to run again. Nothing is dropped.
--
-- Mohit asked (4 Dec 2026): in Slab Rate → Update rate, an ROI option on each grade (A+, B+, C+, focus party ...),
-- pack wise, like the ROI option of Party Rate Offer. ROI on = that grade's rate on that pack uses the company ROI
-- of the month (ROI ₹ / case of the ROI setting), so its landing is landing − ROI and its margin is shown on that.
-- Only the ROI marks are written. No rate, order, stock, bill, ledger or Tally change.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lwb_rate_slab_roi (
  pack_id uuid NOT NULL REFERENCES public.lwb_rate_packs(id) ON DELETE CASCADE,
  code text NOT NULL,
  marked_at timestamptz NOT NULL DEFAULT now(),
  marked_by uuid,
  PRIMARY KEY (pack_id, code)
);
ALTER TABLE public.lwb_rate_slab_roi ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lwb_rate_slab_roi FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS lwb_rate_slab_roi_read ON public.lwb_rate_slab_roi;
CREATE POLICY lwb_rate_slab_roi_read ON public.lwb_rate_slab_roi FOR SELECT TO authenticated USING (true);
GRANT SELECT ON TABLE public.lwb_rate_slab_roi TO authenticated;

-- The grades of one pack that use ROI (replaces the pack's list). Admin / Sales Head.
CREATE OR REPLACE FUNCTION public.lwb_rate_slab_roi_set(p_pack uuid, p_codes text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF NOT public.lwb_rate_editor() THEN RAISE EXCEPTION 'Only Admin or Sales Head can change ROI.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lwb_rate_packs p WHERE p.id = p_pack) THEN RAISE EXCEPTION 'Pack not found.'; END IF;
  DELETE FROM public.lwb_rate_slab_roi r WHERE r.pack_id = p_pack AND NOT (r.code = ANY(coalesce(p_codes, '{}')));
  INSERT INTO public.lwb_rate_slab_roi(pack_id, code, marked_by)
  SELECT p_pack, s.code, auth.uid() FROM public.lwb_rate_slabs s
   WHERE s.code = ANY(coalesce(p_codes, '{}')) AND s.kind IN ('grade','focus')
  ON CONFLICT (pack_id, code) DO NOTHING;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_rate_slab_roi_set(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_slab_roi_set(uuid, text[]) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

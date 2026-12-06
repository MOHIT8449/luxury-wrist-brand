-- LUXURY WRIST BRAND ERP — WhatsApp Share: godown location card + sender details (Mohit, 6 Dec 2026)
-- The top bar Share button (wa-share.js) has "Godown location": it puts the Google Maps PLACE link first
-- (WhatsApp then shows the photo card with name and stars, like a location shared from Google Maps),
-- then the address and the sender's name + mobile. The link is the one set in Live Tracking > Settings.
-- Any active ERP login may read it. Read only, nothing is changed. Safe to run again.

CREATE OR REPLACE FUNCTION public.lwb_share_info()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_me record; v_url text;
BEGIN
  SELECT p.full_name, p.mobile, p.active INTO v_me FROM public.user_profiles p WHERE p.id = auth.uid();
  IF v_me.active IS NOT TRUE THEN RAISE EXCEPTION 'Login required'; END IF;
  SELECT s.godown_map_url INTO v_url FROM public.lwb_tracking_settings s WHERE s.id = 1;
  RETURN jsonb_build_object('godown_map_url', coalesce(v_url, 'https://maps.app.goo.gl/ymaoBJxw1BLY1hnu8'),
                            'my_name', v_me.full_name, 'my_mobile', public.lwb_mobile10(v_me.mobile));
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_share_info() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_share_info() TO authenticated;

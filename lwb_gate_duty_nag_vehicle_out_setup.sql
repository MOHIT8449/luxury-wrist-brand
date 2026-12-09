-- LUXURY WRIST BRAND ERP — GATE DUTY REMINDER + PURCHASE VEHICLE IN / EMPTY (Mohit, 9 Dec 2026)
--
-- 1. Nobody has today's Gate Pass duty -> Admin and Sales Head get a popup every 5 minutes till one of them
--    assigns a Godown Manager (gate-duty-nag.js). lwb_gate_nag() gives what the popup needs:
--    holder of today (NULL = nobody), a handover waiting, and the active Godown Managers to pick from.
--    Assign itself is the old lwb_gate_assign(user, note).
-- 2. Purchase vehicle time: Time In and Time Out are no longer typed together in the check popup.
--    lwb_purchase_vehicle_mark(bill, 'IN')  -> Time In  = now (vehicle came in)
--    lwb_purchase_vehicle_mark(bill, 'OUT') -> Time Out = now (vehicle is empty / leaves); needs Time In first.
--    Same people as lwb_purchase_vehicle_time (Admin, Sales Head, Godown Manager, Accounts).
-- New functions only. No bill, stock, claim or Tally data is changed. Safe to run again.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_gate_nag()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_role text := public.lwb_gate_role(auth.uid()); v_h uuid := public.lwb_gate_holder(); v_gms jsonb; v_p jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin','manager') THEN RETURN NULL; END IF;
  IF v_h IS NOT NULL THEN RETURN jsonb_build_object('holder', public.lwb_gate_name(v_h), 'holder_id', v_h); END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name),''),'User')) ORDER BY p.full_name), '[]')
  INTO v_gms FROM public.user_profiles p WHERE p.active = true AND lower(btrim(p.role)) = 'warehouse';
  SELECT jsonb_build_object('id', d.id, 'to', public.lwb_gate_name(d.holder)) INTO v_p
  FROM public.lwb_gate_duty d WHERE d.day = public.lwb_gate_today() AND d.status = 'PENDING' LIMIT 1;
  RETURN jsonb_build_object('holder', NULL, 'gms', v_gms, 'pending', v_p, 'day', public.lwb_gate_today());
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_gate_nag() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_nag() TO authenticated;

CREATE OR REPLACE FUNCTION public.lwb_purchase_vehicle_mark(p_inward uuid, p_kind text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE g record;
BEGIN
  IF NOT public.lwb_pc_checker() THEN RAISE EXCEPTION 'Only Admin, Sales Head or Godown Manager can enter vehicle time'; END IF;
  SELECT id, time_in, time_out INTO g FROM public.lwb_goods_inward WHERE id = p_inward FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase bill not found'; END IF;
  IF upper(coalesce(p_kind,'')) = 'IN' THEN
    IF g.time_in IS NOT NULL THEN RAISE EXCEPTION 'Vehicle is already in since %', to_char(g.time_in AT TIME ZONE 'Asia/Kolkata','HH24:MI'); END IF;
    UPDATE public.lwb_goods_inward SET time_in = now(), time_out = NULL WHERE id = p_inward;
  ELSIF upper(coalesce(p_kind,'')) = 'OUT' THEN
    IF g.time_in IS NULL THEN RAISE EXCEPTION 'Mark Vehicle In first'; END IF;
    IF g.time_out IS NOT NULL THEN RAISE EXCEPTION 'Vehicle already out at %', to_char(g.time_out AT TIME ZONE 'Asia/Kolkata','HH24:MI'); END IF;
    IF now() - g.time_in > interval '3 days' THEN RAISE EXCEPTION 'Time In is more than 3 days old. Change it in the vehicle check.'; END IF;
    UPDATE public.lwb_goods_inward SET time_out = now() WHERE id = p_inward;
  ELSE
    RAISE EXCEPTION 'Use IN or OUT';
  END IF;
  RETURN (SELECT jsonb_build_object('time_in', x.time_in, 'time_out', x.time_out) FROM public.lwb_goods_inward x WHERE x.id = p_inward);
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_purchase_vehicle_mark(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_purchase_vehicle_mark(uuid, text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

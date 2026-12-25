-- LUXURY WRIST BRAND ERP — EDIT A RETURN BEFORE IT IS VERIFIED (Mohit, 25 Dec 2026)
--
-- Mohit: a return entered with a mistake could not be corrected. The Godown Manager may change or cancel it until the
-- Sales Head / salesman verifies; after Verify nobody can change it.
--   * lwb_gate_return_add (no bill, with its id) and lwb_return_count (bill return) also accept a return that is
--     WAITING: Godown Manager, Admin or the one who entered it. For a bill return the vehicle's own Godown Manager /
--     gate pass holder rule stays as it was.
--   * The first entry (count_by / count_at) stays; edit_by, edit_at and edit_prev (figures before the last change) are
--     new. Every change is also in lwb_change_log.
--   * The verifiers' old bell is closed and a new one says it was changed.
--   * lwb_gate_return_cancel: any Godown Manager, with a reason, before Verify.
--   * lwb_return_verify_seen(kind, id, ok, note, seen): Verify only the figures that are on the screen. A return changed
--     after the page was opened is refused, so changed goods never go into stock unseen.
--   * Both lists also return can_edit, seen, edit_by, edit_at, edit_prev.
-- Live functions are changed in place (text replace); a line that is not found stops the file and nothing is changed.
-- Run again after lwb_return_verify_setup.sql, lwb_return_no_bill_setup.sql, lwb_return_expiry_setup.sql or
-- lwb_driver_party_return_setup.sql. Needs all four. Nothing is deleted. Safe to run again.

BEGIN;

ALTER TABLE public.lwb_gate_returns ADD COLUMN IF NOT EXISTS edit_by uuid, ADD COLUMN IF NOT EXISTS edit_at timestamptz, ADD COLUMN IF NOT EXISTS edit_prev jsonb;
ALTER TABLE public.lwb_driver_delivery_returns ADD COLUMN IF NOT EXISTS edit_by uuid, ADD COLUMN IF NOT EXISTS edit_at timestamptz, ADD COLUMN IF NOT EXISTS edit_prev jsonb;

-- May this login change the waiting count of a bill return? (Same Godown Manager rule as lwb_return_count.)
CREATE OR REPLACE FUNCTION public.lwb_return_can_edit(p_order uuid, p_count_by uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_role text; v_gm uuid;
BEGIN
  SELECT lower(btrim(p.role)) INTO v_role FROM public.user_profiles p WHERE p.id = auth.uid() AND p.active = true;
  IF v_role = 'admin' THEN RETURN true; END IF;
  IF v_role = 'manager' THEN RETURN coalesce(p_count_by = auth.uid(), false); END IF;
  IF v_role IS DISTINCT FROM 'warehouse' THEN RETURN false; END IF;
  v_gm := public.lwb_return_gm(p_order);
  RETURN v_gm IS NULL OR v_gm = auth.uid() OR public.lwb_gate_is_holder(auth.uid());
END $function$;
REVOKE ALL ON FUNCTION public.lwb_return_can_edit(uuid, uuid) FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE
  f text; d text; r text[]; reps text[][];
BEGIN
  FOREACH f IN ARRAY ARRAY['public.lwb_gate_return_add(jsonb)', 'public.lwb_return_count(uuid,jsonb,text)',
                           'public.lwb_gate_return_cancel(uuid,text)', 'public.lwb_gate_return_list()', 'public.lwb_return_verify_list()'] LOOP
    d := pg_get_functiondef(f::regprocedure);
    IF position('/*lwb_return_edit*/' IN d) > 0 THEN CONTINUE; END IF;
    reps := CASE f
      WHEN 'public.lwb_gate_return_add(jsonb)' THEN ARRAY[
        [$s$IF v_old.status NOT IN ('SENT_BACK', 'DRIVER') THEN RAISE EXCEPTION 'Only a sent back return can be counted again'; END IF;$s$,
         $s$/*lwb_return_edit*/ IF v_old.status NOT IN ('SENT_BACK', 'DRIVER', 'WAITING') THEN RAISE EXCEPTION 'This return is already verified or cancelled. It cannot be changed now.'; END IF;
    IF v_old.status = 'WAITING' THEN
      IF v_role = 'manager' AND v_old.count_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Only the Godown Manager, Admin or the one who added it can change it. You can send it back.'; END IF;
      IF nullif(p->>'seen','') IS NOT NULL AND (p->>'seen')::timestamptz IS DISTINCT FROM coalesce(v_old.edit_at, v_old.count_at) THEN
        RAISE EXCEPTION 'This return was changed by someone else. Press Refresh and check it again.'; END IF;
    END IF;$s$],
        ['count_by = auth.uid(), count_at = now()',
         $s$count_by = CASE WHEN v_old.status = 'WAITING' THEN v_old.count_by ELSE auth.uid() END,
      count_at = CASE WHEN v_old.status = 'WAITING' THEN v_old.count_at ELSE now() END,
      edit_by = CASE WHEN v_old.status = 'WAITING' THEN auth.uid() END, edit_at = CASE WHEN v_old.status = 'WAITING' THEN clock_timestamp() END,
      edit_prev = CASE WHEN v_old.status = 'WAITING' THEN v_old.lines END,
      order_id = CASE WHEN v_old.party = v_party OR v_old.driver_by IS NOT NULL THEN v_old.order_id END$s$],
        [$s$notification_type IN ('GATE_RETURN_BACK', 'DRIVER_RETURN_ENTRY')$s$, $s$notification_type IN ('GATE_RETURN_BACK', 'DRIVER_RETURN_ENTRY', 'RETURN_VERIFY')$s$],
        [$s$left('Verify return (no bill): '$s$, $s$left(CASE WHEN v_old.status = 'WAITING' THEN 'Return changed, verify again: ' ELSE 'Verify return (no bill): ' END$s$],
        [$s$' Added by ' || v_by$s$, $s$CASE WHEN v_old.status = 'WAITING' THEN ' Changed by ' ELSE ' Added by ' END || v_by$s$]]
      WHEN 'public.lwb_return_count(uuid,jsonb,text)' THEN ARRAY[
        [$s$IF v_r.count_status = 'WAITING' THEN RAISE EXCEPTION 'Already sent for verify. Sales Head / salesman has to verify or send it back.'; END IF;$s$,
         $s$/*lwb_return_edit*/ IF v_r.count_status = 'WAITING' AND v_role = 'manager' AND v_r.count_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Already sent for verify. Verify it or send it back.'; END IF;$s$],
        ['count_by = auth.uid(), count_at = now()',
         $s$count_by = CASE WHEN v_r.count_status = 'WAITING' THEN v_r.count_by ELSE auth.uid() END,
      count_at = CASE WHEN v_r.count_status = 'WAITING' THEN v_r.count_at ELSE now() END,
      edit_by = CASE WHEN v_r.count_status = 'WAITING' THEN auth.uid() END, edit_at = CASE WHEN v_r.count_status = 'WAITING' THEN clock_timestamp() END,
      edit_prev = CASE WHEN v_r.count_status = 'WAITING' THEN v_r.count_lines END$s$],
        [$s$notification_type IN ('DELIVERY_RETURN_RECEIVE','GATE_RETURN','GATE_RETURN_BACK')$s$,
         $s$notification_type IN ('DELIVERY_RETURN_RECEIVE','GATE_RETURN','GATE_RETURN_BACK','RETURN_VERIFY')$s$],
        [$s$left('Verify return: '$s$, $s$left(CASE WHEN v_r.count_status = 'WAITING' THEN 'Return changed, verify again: ' ELSE 'Verify return: ' END$s$],
        [$s$' Counted by ' || v_by$s$, $s$CASE WHEN v_r.count_status = 'WAITING' THEN ' Changed by ' ELSE ' Counted by ' END || v_by$s$]]
      WHEN 'public.lwb_gate_return_cancel(uuid,text)' THEN ARRAY[
        [$s$OR (v_role = 'warehouse' AND v_r.status = 'DRIVER')) THEN RAISE EXCEPTION 'Only the one who added it, Sales Head or Admin can cancel'$s$,
         $s$OR v_role = 'warehouse') THEN /*lwb_return_edit*/ RAISE EXCEPTION 'Only the Godown Manager, Sales Head or Admin can cancel'$s$]]
      WHEN 'public.lwb_gate_return_list()' THEN ARRAY[
        [$s$'mine', r.count_by = auth.uid(),$s$,
         $s$'mine', r.count_by = auth.uid(), /*lwb_return_edit*/
      'can_edit', r.status = 'WAITING' AND (v_role IN ('admin','warehouse') OR (v_role = 'manager' AND r.count_by = auth.uid())),
      'seen', coalesce(r.edit_at, r.count_at), 'edit_at', r.edit_at, 'edit_prev', r.edit_prev,
      'edit_by', (SELECT nullif(btrim(u.full_name),'') FROM public.user_profiles u WHERE u.id = r.edit_by),$s$],
        [$s$(v_role IN ('admin','manager') OR r.count_by = auth.uid())) OR (r.status = 'DRIVER' AND v_role = 'warehouse')$s$,
         $s$(v_role IN ('admin','manager','warehouse') OR r.count_by = auth.uid()))$s$]]
      ELSE ARRAY[
        [$s$'count_note', r.count_note,$s$,
         $s$'count_note', r.count_note, /*lwb_return_edit*/
      'can_edit', r.count_status = 'WAITING' AND public.lwb_return_can_edit(r.order_id, r.count_by),
      'seen', coalesce(r.edit_at, r.count_at), 'edit_at', r.edit_at, 'edit_prev', r.edit_prev, 'edit_by', public.lwb_rv_name(r.edit_by),$s$]]
    END;
    FOREACH r SLICE 1 IN ARRAY reps LOOP
      IF position(r[1] IN d) = 0 THEN RAISE EXCEPTION '%: line not found: %', f, r[1]; END IF;
      d := replace(d, r[1], r[2]);
    END LOOP;
    EXECUTE d;
  END LOOP;
END $do$;

-- Verify / send back exactly what the screen showed. All role checks are in the two verify functions it calls.
CREATE OR REPLACE FUNCTION public.lwb_return_verify_seen(p_kind text, p_id uuid, p_ok boolean, p_note text, p_seen timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_at timestamptz; v_st text;
BEGIN
  IF p_kind = 'NB' THEN
    SELECT coalesce(r.edit_at, r.count_at), r.status INTO v_at, v_st FROM public.lwb_gate_returns r WHERE r.id = p_id FOR UPDATE;
  ELSE
    SELECT coalesce(r.edit_at, r.count_at), r.count_status INTO v_at, v_st FROM public.lwb_driver_delivery_returns r WHERE r.id = p_id FOR UPDATE;
  END IF;
  IF v_st = 'WAITING' AND v_at IS DISTINCT FROM p_seen THEN
    RAISE EXCEPTION 'The godown changed this return after you opened it. Check the new figures, then verify.';
  END IF;
  IF p_kind = 'NB' THEN RETURN public.lwb_gate_return_verify(p_id, p_ok, p_note); END IF;
  RETURN public.lwb_return_verify(p_id, p_ok, p_note);
END $function$;
REVOKE ALL ON FUNCTION public.lwb_return_verify_seen(text, uuid, boolean, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_return_verify_seen(text, uuid, boolean, text, timestamptz) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

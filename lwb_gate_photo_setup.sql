-- LUXURY WRIST BRAND ERP — PHOTOS OF DAMAGED GOODS TAKEN AT THE GATE (Mohit, 29 Dec 2026)
--
-- Mohit: the photo of the damaged goods is taken right there with the camera, at unloading and at a return, also on the
-- shared gate tablet. The person who verifies a return sees the photos.
--   lwb_gate_photo_add(kind, id, path, size)   GATE_RETURN (a return without a bill, until it is verified) or PURCHASE_BILL (damage)
--   lwb_gate_photo_list(kind, ids)             [{id, path}]; a salesman gets only the returns of his own parties
-- Files: private bucket lwb-documents, table lwb_documents, type DAMAGE. New record type GATE_RETURN.
-- lwb_doc_types / lwb_doc_access and the gate tablet list are patched in place: after re-running lwb_documents_setup.sql or
-- lwb_gate_tablet_setup.sql, run this file again.
-- Needs: lwb_documents_setup.sql, lwb_return_no_bill_setup.sql, lwb_gate_tablet_setup.sql. Safe to run again. No stock, no money.

BEGIN;

DO $patch$
DECLARE d text; a text;
BEGIN
  SELECT pg_get_functiondef('public.lwb_doc_types(text)'::regprocedure) INTO d;
  IF position('''GATE_RETURN''' IN d) = 0 THEN
    a := '    ELSE NULL END';
    IF position(a IN d) = 0 THEN RAISE EXCEPTION 'lwb_gate_photo: expected line not found in lwb_doc_types'; END IF;
    EXECUTE replace(d, a, '    WHEN ''GATE_RETURN'' THEN ARRAY[''DAMAGE'']' || chr(10) || a);
  END IF;
  SELECT pg_get_functiondef('public.lwb_doc_access(text,text,text)'::regprocedure) INTO d;
  IF position('''GATE_RETURN''' IN d) = 0 THEN
    a := '  END CASE;';
    IF position(a IN d) = 0 THEN RAISE EXCEPTION 'lwb_gate_photo: expected line not found in lwb_doc_access'; END IF;
    EXECUTE replace(d, a, '    WHEN ''GATE_RETURN'' THEN v_edit := ARRAY[''admin'',''manager'',''warehouse'']; v_view := ARRAY[''admin'',''manager'',''warehouse'',''accounts'',''sales'']; v_page := ''driver-returns.html'';' || chr(10) || a);
  END IF;
  SELECT pg_get_functiondef('public.lwb_gate_tablet_gate(text)'::regprocedure) INTO d;
  IF position('lwb_gate_photo_add' IN d) = 0 THEN
    a := '''lwb_gate_return_add'',';
    IF position(a IN d) = 0 THEN RAISE EXCEPTION 'lwb_gate_photo: expected line not found in lwb_gate_tablet_gate'; END IF;
    EXECUTE replace(d, a, a || '''lwb_gate_photo_add'',''lwb_gate_photo_list'',');
  END IF;
END $patch$;

CREATE OR REPLACE FUNCTION public.lwb_gate_photo_add(p_kind text, p_id text, p_path text, p_size integer DEFAULT 0)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF p_kind = 'GATE_RETURN' THEN
    IF NOT EXISTS (SELECT 1 FROM public.lwb_gate_returns r WHERE r.id::text = p_id AND r.status IN ('WAITING','SENT_BACK')) THEN
      RAISE EXCEPTION 'This return is already verified or cancelled. No photo can be added now.'; END IF;
  ELSIF p_kind = 'PURCHASE_BILL' THEN
    IF NOT EXISTS (SELECT 1 FROM public.lwb_goods_inward g WHERE g.id::text = p_id) THEN RAISE EXCEPTION 'Purchase bill not found.'; END IF;
  ELSE RAISE EXCEPTION 'Unknown record.'; END IF;
  RETURN public.lwb_doc_add(p_kind, p_id, 'DAMAGE', p_path, NULL, 'image/jpeg', p_size, NULL); -- checks the role, the path and the file
END;
$fn$;

CREATE OR REPLACE FUNCTION public.lwb_gate_photo_list(p_kind text, p_ids text[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_sales boolean := EXISTS (SELECT 1 FROM public.user_profiles u WHERE u.id = auth.uid() AND lower(btrim(u.role)) = 'sales');
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('GATE_RETURN','PURCHASE_BILL') OR NOT coalesce(public.lwb_doc_access(p_kind, 'DAMAGE', 'view'), false) THEN
    RAISE EXCEPTION 'You can not view these photos.'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.entity_id, 'path', d.path) ORDER BY d.created_at, d.id), '[]'::jsonb)
    FROM public.lwb_documents d WHERE d.entity_type = p_kind AND d.doc_type = 'DAMAGE' AND d.removed_at IS NULL
      AND coalesce(d.mime, '') LIKE 'image/%' AND d.entity_id = ANY(coalesce(p_ids, '{}'))
      AND (NOT v_sales OR p_kind <> 'GATE_RETURN' OR EXISTS (SELECT 1 FROM public.lwb_gate_returns r WHERE r.id::text = d.entity_id AND r.salesman = auth.uid())));
END;
$fn$;

REVOKE ALL ON FUNCTION public.lwb_gate_photo_add(text, text, text, integer), public.lwb_gate_photo_list(text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_gate_photo_add(text, text, text, integer), public.lwb_gate_photo_list(text, text[]) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

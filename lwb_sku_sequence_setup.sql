-- LUXURY WRIST BRAND ERP — SKU SEQUENCE (Mohit, 6 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again.
--
-- Mohit: "In SKU Master add a sequence number. Wherever SKUs are shown they come in this
-- sequence: e.g. Thums Up 1, Sprite 2, 250 ml, then 250 ml Maaza Tetra... Give me the data of
-- which SKU sells the most so I can set it. Make a task for me."
--
-- 1. sku_master.seq_no (1 = shown first). Blank = after the numbered SKUs, most sold first.
--    Each brand has its own 1, 2, 3... (lists are already split by brand).
-- 2. lwb_set_sku_seq(p_rows) — Admin / Sales Head save many numbers at once:
--    p_rows = [{"id":"<sku uuid>","seq":1}, {"id":"...","seq":null}, ...]
-- 3. One task for Admin (Mohit): fill the sequence in SKU Master (key SKU_SEQUENCE_SETUP).
-- No order, bill, stock, rate, payment or ledger row is changed.

ALTER TABLE public.sku_master ADD COLUMN IF NOT EXISTS seq_no integer;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sku_master_seq_no_ok') THEN
    ALTER TABLE public.sku_master ADD CONSTRAINT sku_master_seq_no_ok CHECK (seq_no IS NULL OR seq_no BETWEEN 1 AND 9999);
  END IF;
END
$do$;
COMMENT ON COLUMN public.sku_master.seq_no IS 'Display sequence (1 = first) in every SKU list; blank = after numbered SKUs, most sold first.';

CREATE OR REPLACE FUNCTION public.lwb_set_sku_seq(p_rows jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_n integer;
BEGIN
  IF coalesce(public.lwb_company_user_role(),'') NOT IN ('admin','manager') THEN RAISE EXCEPTION 'Admin or Sales Head required'; END IF;
  IF jsonb_typeof(coalesce(p_rows,'[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'List of SKUs required'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) r
              WHERE nullif(r->>'seq','') IS NOT NULL
                AND (r->>'seq' !~ '^\d{1,4}$' OR (r->>'seq')::int < 1)) THEN
    RAISE EXCEPTION 'Sequence must be a whole number from 1 to 9999';
  END IF;
  UPDATE public.sku_master s SET seq_no = nullif(r->>'seq','')::int
    FROM jsonb_array_elements(p_rows) r
   WHERE s.id = (r->>'id')::uuid
     AND s.seq_no IS DISTINCT FROM nullif(r->>'seq','')::int
     AND public.lwb_company_ok(s.company_id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.lwb_set_sku_seq(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_set_sku_seq(jsonb) TO authenticated;

-- Task for Admin (Mohit): set the sequence. One task only.
DO $do$
DECLARE
  v_to uuid; v_name text; v_id bigint;
  v_due date := (now() AT TIME ZONE 'Asia/Kolkata')::date + 1;
  v_title text := 'SKU Master: set SKU sequence (1, 2, 3...) for each brand';
BEGIN
  SELECT p.id, coalesce(nullif(btrim(p.full_name),''),'Admin') INTO v_to, v_name FROM public.user_profiles p
   WHERE p.active AND lower(btrim(p.role)) = 'admin'
   ORDER BY (p.full_name ILIKE '%mohit%') DESC, p.full_name LIMIT 1;
  IF v_to IS NULL THEN RAISE EXCEPTION 'No active Admin login found'; END IF;
  IF EXISTS (SELECT 1 FROM public.lwb_tasks t WHERE t.auto_key = 'SKU_SEQUENCE_SETUP') THEN RETURN; END IF;

  INSERT INTO public.lwb_tasks(batch_id, title, details, due_date, priority, assigned_to, assigned_to_name, assigned_to_role,
    assigned_by, assigned_by_name, assigned_by_role, auto_key)
  VALUES (nextval('public.lwb_task_batch_seq'), v_title,
    'SKU Master खोलें → ऊपर से ब्रांड चुनें → "Sequence" बटन दबाएँ। हर SKU के आगे सीक्वेंस नंबर डालें '
    || '(जैसे थम्स अप 1, स्प्राइट 2, फिर 250ml, फिर 250ml माज़ा टेट्रा...)। "Sold 90 days" कॉलम में दिखता है कौन सा SKU '
    || 'सबसे ज़्यादा बिकता है। "Fill by sales" दबाने से खाली नंबर बिक्री के हिसाब से भर जाते हैं, फिर Save sequence दबाएँ। '
    || 'यही क्रम ऑर्डर एंट्री, रेट कार्ड, PO, बिल और रिपोर्ट में दिखेगा। '
    || 'लिंक: https://luxurywristbrand.com/sku-master.html' || chr(10) || chr(10)
    || 'Open SKU Master → pick the brand at the top → "Sequence". Put 1, 2, 3... against each SKU '
    || '(e.g. Thums Up 1, Sprite 2, then 250ml, then 250ml Maaza Tetra). "Sold 90 days" shows the best sellers; '
    || '"Fill by sales" fills blank numbers by sales. Then Save sequence. https://luxurywristbrand.com/sku-master.html',
    v_due, 'NORMAL', v_to, v_name, 'admin', v_to, v_name, 'admin', 'SKU_SEQUENCE_SETUP')
  RETURNING id INTO v_id;

  INSERT INTO public.erp_notifications(user_id, title, message, notification_type)
  VALUES (v_to, left('New task: ' || v_title, 150),
    left('TSK-' || v_id || ' · ' || v_title || ' · Due ' || to_char(v_due,'DD Mon YYYY')
      || '. Open SKU Master → Sequence.', 600), 'TASK_NEW');
END
$do$;

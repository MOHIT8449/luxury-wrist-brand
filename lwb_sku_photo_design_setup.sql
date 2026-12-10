-- LUXURY WRIST BRAND ERP — one design for every SKU photo (Mohit 10 Dec 2026). Safe to run again.
-- SKU Master makes each photo in one style (brand colour band, brand name, size box; sku-frame.js).
--   sku_master.image_url      photo WITH the design (shown everywhere, as before)
--   sku_master.image_raw_url  the plain photo it was made from, kept so the design can be made again
--                             (NULL = photo not in the new design yet). Same bucket lwb-sku-photos.
-- Who can change it: same as image_url (Admin, Sales Head — sku_master write rules).

ALTER TABLE public.sku_master ADD COLUMN IF NOT EXISTS image_raw_url text;

DO $c$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sku_master_image_raw_url_ok') THEN
    ALTER TABLE public.sku_master ADD CONSTRAINT sku_master_image_raw_url_ok
      CHECK (image_raw_url IS NULL OR (length(image_raw_url) <= 500 AND image_raw_url ~ '^https://[^\s"''<>]+$'));
  END IF;
END $c$;

NOTIFY pgrst, 'reload schema';

-- Check
SELECT 'image_raw_url column' AS item, EXISTS (SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'sku_master' AND column_name = 'image_raw_url') AS ok;

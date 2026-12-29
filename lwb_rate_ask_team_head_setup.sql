-- LUXURY WRIST BRAND ERP — RAJNIGANDHA: A RATE BELOW MIN GOES TO THE HEAD SALES HEAD (Mohit, 29 Dec 2026)
--
-- Runs by itself when merged to main, after lwb_rate_ask_siren_setup.sql. Safe to run again. No old PO is changed.
--
-- Mohit: Vinas (Sales Head, Rajnigandha) sends a lower rate on his PO, Harsh gets it, and it counts when Harsh approves.
-- This is an exception to lwb_rate_highlight_only_setup.sql (28 Dec 2026: a low rate is only highlighted, no PO waits),
-- which stays for everybody else.
--   * Who asks whom: Tasks > Team tree > "Reports to" (lwb_task_boss), when both are Sales Heads.
--   * Which SKUs: a Min rate in the Rajnigandha rate list and not on a Coca-Cola rate pack.
--   * He cannot put a NEW rate below min himself; he sends it as a rate request (order_items.asked_rate). Rates already on a PO stay.
--   * He cannot decide his own request, and cannot approve the PO while it waits.
--   * Approved = the party's rate for that SKU, until Admin changes the SKU's landing / Min rate.

BEGIN;

CREATE OR REPLACE FUNCTION public.lwb_rate_ask_boss(p_user uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT b.boss_id FROM public.lwb_task_boss b
    JOIN public.user_profiles u ON u.id = b.user_id AND lower(btrim(u.role)) = 'manager'
    JOIN public.user_profiles h ON h.id = b.boss_id AND h.active = true AND lower(btrim(h.role)) = 'manager'
   WHERE b.user_id = p_user AND b.boss_id <> b.user_id;
$fn$;

-- Min rate of a SKU under this rule, else null.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_min(p_sku text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT l.min_rate FROM public.lwb_sku_price_limits l
   WHERE l.sku_key = upper(btrim(coalesce(p_sku, ''))) AND l.min_rate > 0
     AND NOT EXISTS (SELECT 1 FROM public.lwb_rate_pack_skus k WHERE k.sku_key = l.sku_key);
$fn$;

-- For the pages: null when this login is not under the rule.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_rule()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT jsonb_build_object('boss', coalesce(nullif(btrim(h.full_name), ''), 'Sales Head'),
           'min', coalesce((SELECT jsonb_object_agg(l.sku_key, public.lwb_rate_ask_min(l.sku_key)) FROM public.lwb_sku_price_limits l
                             WHERE public.lwb_rate_ask_min(l.sku_key) IS NOT NULL), '{}'::jsonb))
    FROM public.user_profiles h WHERE h.id = public.lwb_rate_ask_boss(auth.uid());
$fn$;

-- The person who decides an ask: a Sales Head's own ask goes to the Sales Head he reports to (it went to nobody).
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_head(p_by uuid, p_party text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = p_by AND lower(btrim(p.role)) = 'manager') THEN RETURN public.lwb_rate_ask_boss(p_by); END IF;
  IF to_regclass('public.lwb_salesmen') IS NULL THEN RETURN NULL; END IF;
  SELECT s.head_id INTO v FROM public.lwb_salesmen s JOIN public.user_profiles h ON h.id = s.head_id
   WHERE s.user_id = p_by AND h.active = true AND lower(btrim(h.role)) = 'manager';
  IF v IS NULL AND to_regclass('public.lwb_party_salesman') IS NOT NULL THEN
    SELECT s.head_id INTO v FROM public.lwb_customer_master m
      JOIN public.lwb_party_salesman a ON a.customer_id = m.id
      JOIN public.lwb_salesmen s ON s.user_id = a.salesman_id
      JOIN public.user_profiles h ON h.id = s.head_id
     WHERE upper(btrim(m.customer_name)) = upper(btrim(coalesce(p_party,''))) AND h.active = true AND lower(btrim(h.role)) = 'manager'
     LIMIT 1;
  END IF;
  RETURN v;
END;
$fn$;

-- Lines: no new rate below min, and no deciding of an own request.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_boss_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_boss uuid; v_name text; v_min numeric; v_party text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  v_boss := public.lwb_rate_ask_boss(auth.uid());
  IF v_boss IS NULL THEN RETURN NEW; END IF;
  SELECT coalesce(nullif(btrim(h.full_name), ''), 'Sales Head') INTO v_name FROM public.user_profiles h WHERE h.id = v_boss;
  IF TG_OP = 'UPDATE' AND OLD.ask_status = 'PENDING' AND NEW.ask_status IN ('APPROVED','REJECTED') AND OLD.ask_by = auth.uid() THEN
    RAISE EXCEPTION '% decides this rate request.', v_name;
  END IF;
  IF TG_OP = 'UPDATE' AND upper(btrim(NEW.sku_name)) = upper(btrim(OLD.sku_name)) AND coalesce(NEW.rate, 0) >= coalesce(OLD.rate, 0) THEN RETURN NEW; END IF;
  v_min := public.lwb_rate_ask_min(NEW.sku_name);
  IF v_min IS NULL OR coalesce(NEW.rate, 0) >= v_min THEN RETURN NEW; END IF;
  -- approved for this line, or already this party's rate (given by somebody else)
  IF TG_OP = 'UPDATE' AND OLD.ask_status = 'APPROVED' AND upper(btrim(NEW.sku_name)) = upper(btrim(OLD.sku_name)) AND NEW.rate >= OLD.asked_rate THEN RETURN NEW; END IF;
  SELECT o.customer_name INTO v_party FROM public.orders o WHERE o.id = NEW.order_id;
  IF EXISTS (SELECT 1 FROM public.lwb_party_offer_rate_rows(v_party, NEW.order_id) r JOIN public.lwb_party_rate_offers f ON f.id = r.offer_id
              WHERE r.sku_key = upper(btrim(NEW.sku_name)) AND r.rate <= NEW.rate AND f.created_by IS DISTINCT FROM auth.uid()) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'RATE_BELOW_MIN: % ₹% is below the Min rate ₹%. Send it to % as a rate request.', upper(btrim(NEW.sku_name)), rtrim(to_char(coalesce(NEW.rate, 0), 'FM9999990.99'), '.'),
    rtrim(to_char(v_min, 'FM9999990.99'), '.'), v_name;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_rate_ask_z_boss ON public.order_items;
CREATE TRIGGER lwb_rate_ask_z_boss BEFORE INSERT OR UPDATE OF rate, sku_name, ask_status ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.lwb_rate_ask_boss_guard();

-- The PO waits: the asker cannot approve it before the decision. Admin and the head who decides are not stopped.
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_po_wait()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  IF auth.uid() IS NOT NULL AND public.lwb_rate_ask_boss(auth.uid()) IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.order_items i WHERE i.order_id = NEW.id AND i.ask_status = 'PENDING' AND i.ask_by = auth.uid()) THEN
    RAISE EXCEPTION 'The rate request of this PO is waiting for %. Approve the PO after that.',
      (SELECT coalesce(nullif(btrim(h.full_name), ''), 'Sales Head') FROM public.user_profiles h WHERE h.id = public.lwb_rate_ask_boss(auth.uid()));
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_rate_ask_po_wait ON public.orders;
CREATE TRIGGER lwb_rate_ask_po_wait BEFORE UPDATE OF status ON public.orders FOR EACH ROW
  WHEN (lower(btrim(coalesce(NEW.status, ''))) = 'approved' AND lower(btrim(coalesce(OLD.status, ''))) IN ('pending_approval','pending'))
  EXECUTE FUNCTION public.lwb_rate_ask_po_wait();

-- A new landing / Min rate of the SKU ends the approved rates of that SKU (as a new scheme does for a Coca-Cola pack).
CREATE OR REPLACE FUNCTION public.lwb_rate_ask_min_end()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
BEGIN
  UPDATE public.lwb_party_rate_offers o SET status = 'CANCELLED', cancel_note = 'Ended: company rate changed', cancelled_at = now(), cancelled_by = auth.uid()
   WHERE o.status = 'ACTIVE' AND o.ask_item IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.lwb_party_rate_offer_lines l WHERE l.offer_id = o.id AND l.item_key = public.lwb_party_rate_key(NEW.sku_key));
  RETURN NULL;
END;
$fn$;
DROP TRIGGER IF EXISTS lwb_rate_ask_min_end ON public.lwb_sku_price_limits;
CREATE TRIGGER lwb_rate_ask_min_end AFTER UPDATE ON public.lwb_sku_price_limits FOR EACH ROW
  WHEN (NEW.min_rate IS DISTINCT FROM OLD.min_rate OR NEW.landing IS DISTINCT FROM OLD.landing) EXECUTE FUNCTION public.lwb_rate_ask_min_end();

-- The list tells the asker who decides, so the page shows no buttons on an own request.
DO $do$
DECLARE d text := pg_get_functiondef('public.lwb_rate_ask_list(integer)'::regprocedure);
BEGIN
  IF position('''waits_for''' IN d) = 0 THEN
    IF position('''can_change'', ' IN d) = 0 THEN RAISE EXCEPTION 'lwb_rate_ask_list changed: waits_for not added'; END IF;
    EXECUTE replace(d, '''can_change'', ', '''waits_for'', CASE WHEN i.ask_by = auth.uid() THEN (SELECT h.full_name FROM public.user_profiles h WHERE h.id = public.lwb_rate_ask_boss(i.ask_by)) END, ''can_change'', ');
  END IF;
END;
$do$;

REVOKE ALL ON FUNCTION public.lwb_rate_ask_boss(uuid), public.lwb_rate_ask_min(text), public.lwb_rate_ask_head(uuid, text), public.lwb_rate_ask_boss_guard(),
  public.lwb_rate_ask_po_wait(), public.lwb_rate_ask_min_end() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lwb_rate_ask_rule() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lwb_rate_ask_rule() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

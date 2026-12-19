-- ONE Accounts (Mohit, 19 Dec 2026): money from a party is always 💰 Party payment (party ledger + its bills).
-- The Cash In head "Party payment" is switched off so it cannot be picked again. Nothing is deleted:
-- old entries keep their head and amounts. Safe to run again.
UPDATE public.lwb_acc_categories SET active = false
WHERE kind = 'IN' AND lower(btrim(name)) = 'party payment' AND active IS DISTINCT FROM false;

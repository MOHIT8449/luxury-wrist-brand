-- LUXURY WRIST BRAND ERP — DASHBOARD ALWAYS ON FOR EVERY LOGIN (Mohit, 7 Dec 2026)
--
-- Runs by itself when merged to main. Safe to run again.
-- Godown Manager Harsh Gajera had no Dashboard in his side menu: an old untick in Manage Users > Pages
-- had put dashboard.html in his hidden pages. The Dashboard is now always open (erp-shell.js, users.html);
-- this takes dashboard.html out of every saved hidden list. Only page ticks change: no order, bill,
-- stock, payment or ledger row is touched.

UPDATE public.lwb_user_page_access
   SET hidden = array_remove(hidden, 'dashboard.html'), updated_at = now()
 WHERE 'dashboard.html' = ANY(hidden);

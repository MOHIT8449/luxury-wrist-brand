\pset format unaligned
\pset fieldsep '|'
\echo ===VIEWS
select c.relname, c.relkind, pg_get_viewdef(c.oid,true) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('lwb_live_stock','lwb_live_stock_base');
\echo ===FUNCS
select p.oid::regprocedure, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('lwb_add_opening_stock','lwb_stx_adjust');
\echo ===MOVCOLS
select table_name,column_name,data_type from information_schema.columns where table_schema='public' and table_name in ('lwb_inventory_movements','sku_master','orders','order_items','lwb_stock_moves') order by table_name,ordinal_position;
\echo ===MOVTYPES
select movement_type, count(*), min(created_at), max(created_at), sum(quantity) from lwb_inventory_movements group by 1 order by 1;
\echo ===TRIGGERS
select event_object_table, trigger_name, action_timing, event_manipulation, action_statement from information_schema.triggers where trigger_schema='public' and event_object_table in ('orders','order_items','lwb_inventory_movements','lwb_stock_moves','lwb_loading_dispatch') order by 1,2;
\echo ===COMPANIES
select company, count(*) from sku_master group by 1 order by 1;
\echo ===ORDERSTATUS
select status, count(*), max(created_at) from orders group by 1 order by 1;

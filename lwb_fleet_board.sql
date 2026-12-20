BEGIN;
-- Read-only operational snapshot. Never return customer, driver, order or location details.
create or replace function public.lwb_fleet_board()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  midnight timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  rows_json jsonb;
begin
  if not exists (select 1 from public.user_profiles p where p.id=auth.uid() and p.active
     and lower(trim(p.role)) in ('admin','manager','warehouse','transport')) then
    raise exception 'Access denied';
  end if;
  with latest as (
    select distinct on (a.order_id) a.order_id,a.assigned_at,a.loading_started_at,a.loading_completed_at,a.loaded_from,
      a.vehicle_no,a.trip_id,lower(o.status::text) as status, o.total_weight
    from public.dispatch_assignments a join public.orders o on o.id=a.order_id
    where lower(o.status::text) in ('allocated','transport_allocated','loading','loaded','invoiced','dispatched','completed','closed','delivered')
    order by a.order_id,a.assigned_at desc nulls last,a.id desc
  ), moves as (
    select a.*, od.out_at, coalesce(d.reported_at,m.mark_date::timestamp at time zone 'Asia/Kolkata',
      case when a.status in ('completed','closed','delivered') then coalesce(a.loading_completed_at,a.assigned_at) end) finished
    from latest a left join public.lwb_po_out_delivery od on od.order_id=a.order_id
    left join lateral (select max(r.reported_at) reported_at from public.lwb_delivery_reports r
      where r.order_id=a.order_id and r.delivery_status in ('DELIVERED','PARTIAL')) d on true
    left join public.lwb_admin_order_marks m on m.order_id=a.order_id and m.kind='DELIVERED'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'plate',vehicle_no,'trip',trip_id,'kg',total_weight,'bay',loaded_from,'at',assigned_at,
    'previous',coalesce(greatest(finished,out_at,loading_completed_at,loading_started_at,assigned_at)<midnight,true),
    'state',case when finished is not null then 'Completed'
      when out_at is not null then 'On road' when status='loading' then 'Loading'
      when status in ('loaded','invoiced','dispatched') then 'Ready' else 'Waiting' end
  ) order by assigned_at),'[]'::jsonb) into rows_json from moves
  where finished is null or finished>=midnight and finished<midnight+interval '1 day';
  return jsonb_build_object('moves',rows_json,'fleet',(select coalesce(jsonb_agg(jsonb_build_object(
    'plate',vehicle_no,'kg',capacity_kg) order by vehicle_no),'[]'::jsonb)
    from public.lwb_vehicles where is_active));
end;
$$;
revoke all on function public.lwb_fleet_board() from public,anon;
grant execute on function public.lwb_fleet_board() to authenticated;
COMMIT;

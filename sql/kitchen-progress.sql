-- Independent cooking workflow. Apply only to the approved environment.
-- The existing order, payment, notification and loyalty records are not updated.
begin;
create table public.rtk_order_kitchen_progress (
  order_id uuid primary key references public.orders(id) on delete cascade,
  cooked_at timestamptz,
  snapshot_token text not null,
  revision integer not null check (revision > 0),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by text not null
);
alter table public.rtk_order_kitchen_progress enable row level security;
revoke all on public.rtk_order_kitchen_progress from public, anon, authenticated;
grant select, insert, update on public.rtk_order_kitchen_progress to service_role;

-- Return only kitchen fields; no address, contact, prices or payment details.
-- The token is an optimistic-concurrency fingerprint, not an authentication credential.
create function public.rtk_kitchen_snapshot(target_order uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with candidate as (
    select o.id, o.status, case when o.status='customer_accepted_time' then coalesce(o.confirmed_time,o.proposed_time)
         else coalesce(o.confirmed_time,o.preferred_time) end as agreed_time,
         to_jsonb(o)->>'notes' as notes
    from public.orders o
    where o.id=target_order and o.is_test is false
      and o.status in ('accepted','confirmed','customer_accepted_time','preparing','ready','out_for_delivery')
  ), kitchen as (
    select c.id, c.status, c.agreed_time, c.notes,
      coalesce((select jsonb_agg(jsonb_build_object(
        'name',to_jsonb(i)->>'name','qty',to_jsonb(i)->'qty',
        'modifiers',to_jsonb(i)->'modifiers','spice',to_jsonb(i)->'spice',
        'item_note',to_jsonb(i)->>'item_note','item_id',to_jsonb(i)->>'item_id'
      ) order by i.id) from public.order_items i where i.order_id=c.id),'[]'::jsonb) as items
    from candidate c where (c.agreed_time at time zone 'Europe/London')::date=(statement_timestamp() at time zone 'Europe/London')::date
  ), content as (
    select jsonb_build_object('order_id',id,'status',status,'agreed_time',agreed_time,'notes',notes,'items',items) as data
    from kitchen
  )
  select data || jsonb_build_object('token',md5(data::text)) from content;
$$;
revoke all on function public.rtk_kitchen_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.rtk_kitchen_snapshot(uuid) to service_role;

create function public.rtk_kitchen_progress_list(target_orders uuid[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(s.snapshot || jsonb_build_object(
    'revision',coalesce(p.revision,0),
    'cooked_at',case when p.snapshot_token=s.snapshot->>'token' then p.cooked_at end,
    'review_required',coalesce(p.cooked_at is not null and p.snapshot_token<>s.snapshot->>'token',false)
  )), '[]'::jsonb)
  from unnest(case when cardinality(target_orders) between 1 and 80 then target_orders else array[]::uuid[] end) as ids(id)
  cross join lateral (select public.rtk_kitchen_snapshot(ids.id) as snapshot) s
  left join public.rtk_order_kitchen_progress p on p.order_id=ids.id
  where s.snapshot is not null;
$$;
revoke all on function public.rtk_kitchen_progress_list(uuid[]) from public, anon, authenticated;
grant execute on function public.rtk_kitchen_progress_list(uuid[]) to service_role;

create function public.rtk_kitchen_progress_write(
  target_order uuid, operation text, expected_revision integer, expected_token text, staff_actor text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  s jsonb;
  p public.rtk_order_kitchen_progress%rowtype;
begin
  if operation is null or operation not in ('mark_cooked','undo_cooked') or expected_revision is null or expected_revision<0
     or expected_token is null or expected_token !~ '^[a-f0-9]{32}$'
     or staff_actor is null or length(staff_actor) not between 1 and 320 or position('@' in staff_actor)=0 then
    return jsonb_build_object('result','ineligible');
  end if;
  -- Serialize changes for one order with existing order-lifecycle writes.
  perform 1 from public.orders where id=target_order for update;
  if not found then return jsonb_build_object('result','ineligible'); end if;
  s := public.rtk_kitchen_snapshot(target_order);
  if s is null or jsonb_array_length(s->'items')=0 then return jsonb_build_object('result','ineligible'); end if;
  select * into p from public.rtk_order_kitchen_progress where order_id=target_order for update;
  if s->>'token' is distinct from expected_token or coalesce(p.revision,0)<>expected_revision then
    return jsonb_build_object('result','conflict');
  end if;
  if operation='mark_cooked' and p.cooked_at is not null and p.snapshot_token=expected_token then
    -- An already-confirmed same-state action does not change the original timestamp.
    return jsonb_build_object('result','ok','order',public.rtk_kitchen_progress_list(array[target_order])->0);
  end if;
  if operation='undo_cooked' and (p.cooked_at is null or p.snapshot_token is distinct from expected_token) then
    return jsonb_build_object('result','conflict');
  end if;
  insert into public.rtk_order_kitchen_progress(order_id,cooked_at,snapshot_token,revision,updated_by)
    values(target_order,case when operation='mark_cooked' then clock_timestamp() end,expected_token,1,staff_actor)
  on conflict(order_id) do update set cooked_at=excluded.cooked_at,
    snapshot_token=excluded.snapshot_token, revision=rtk_order_kitchen_progress.revision+1,
    updated_at=clock_timestamp(),updated_by=excluded.updated_by;
  return jsonb_build_object('result','ok','order',public.rtk_kitchen_progress_list(array[target_order])->0);
end;
$$;
revoke all on function public.rtk_kitchen_progress_write(uuid,text,integer,text,text) from public, anon, authenticated;
grant execute on function public.rtk_kitchen_progress_write(uuid,text,integer,text,text) to service_role;
commit;

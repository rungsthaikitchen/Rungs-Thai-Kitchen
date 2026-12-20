-- Add staff-only authorisation to proceed without customer acknowledgement.
-- Additive upgrade: run after the two original kitchen progress migrations.
begin;
alter table public.rtk_order_kitchen_progress
  add column proceed_state text check (proceed_state in ('authorised','accepted','declined','revoked')),
  add column proceed_time timestamptz,
  add column proceed_at timestamptz,
  add column proceed_by text,
  add column decline_at timestamptz,
  add column decline_alert_status text check (decline_alert_status in ('pending','sent','failed'));

create or replace function public.rtk_kitchen_snapshot(target_order uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with candidate as (
    select o.id, o.status, case when o.status in ('proposed','customer_declined_time') then o.proposed_time when o.status='customer_accepted_time' then coalesce(o.confirmed_time,o.proposed_time)
         else coalesce(o.confirmed_time,o.preferred_time) end as agreed_time,
         to_jsonb(o)->>'notes' as notes
    from public.orders o
    where o.id=target_order and o.is_test is false
      and (o.status in ('accepted','confirmed','customer_accepted_time','preparing','ready','out_for_delivery')
      or (o.status='proposed' and coalesce(to_jsonb(o)->>'capacity_scheduler','LEGACY')='LEGACY')
      or (o.status='customer_declined_time' and exists(
        select 1 from public.rtk_order_kitchen_progress p
        where p.order_id=o.id and p.proceed_state='declined' and p.proceed_time=o.proposed_time)))
  ), kitchen as (
    select c.id, c.status, c.agreed_time, c.notes,
      coalesce((select jsonb_agg(jsonb_build_object(
        'name',to_jsonb(i)->>'name','qty',to_jsonb(i)->'qty',
        'modifiers',to_jsonb(i)->'modifiers','spice',to_jsonb(i)->'spice',
        'item_note',to_jsonb(i)->>'item_note','item_id',to_jsonb(i)->>'item_id'
      ) order by i.id) from public.order_items i where i.order_id=c.id),'[]'::jsonb) as items
    from candidate c where c.agreed_time is not null and (c.status='customer_declined_time' or (c.agreed_time at time zone 'Europe/London')::date=(statement_timestamp() at time zone 'Europe/London')::date)
  ), content as (
    select jsonb_build_object('order_id',id,'status',status,'agreed_time',agreed_time,'notes',notes,'items',items) as data
    from kitchen
  )
  select data || jsonb_build_object('token',md5(data::text)) from content;
$$;
revoke all on function public.rtk_kitchen_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.rtk_kitchen_snapshot(uuid) to service_role;

create or replace function public.rtk_kitchen_progress_list(target_orders uuid[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(s.snapshot || jsonb_build_object(
    'revision',coalesce(p.revision,0),
    'cooked_at',case when p.snapshot_token=s.snapshot->>'token' then p.cooked_at end,
    'review_required',coalesce(p.cooked_at is not null and p.snapshot_token<>s.snapshot->>'token',false),
    'proceed_authorised',coalesce(p.proceed_state='authorised' and s.snapshot->>'status'='proposed' and p.proceed_time=(s.snapshot->>'agreed_time')::timestamptz,false),
    'decline_exception',coalesce(p.proceed_state='declined' and s.snapshot->>'status'='customer_declined_time',false),
    'had_cooked',coalesce(p.cooked_at is not null,false),
    'decline_alert_status',p.decline_alert_status
  )), '[]'::jsonb)
  from unnest(case when cardinality(target_orders) between 1 and 80 then target_orders else array[]::uuid[] end) as ids(id)
  cross join lateral (select public.rtk_kitchen_snapshot(ids.id) as snapshot) s
  left join public.rtk_order_kitchen_progress p on p.order_id=ids.id
  where s.snapshot is not null;
$$;
revoke all on function public.rtk_kitchen_progress_list(uuid[]) from public, anon, authenticated;
grant execute on function public.rtk_kitchen_progress_list(uuid[]) to service_role;

create or replace function public.rtk_kitchen_progress_write(
  target_order uuid, operation text, expected_revision integer, expected_token text, staff_actor text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  s jsonb;
  p public.rtk_order_kitchen_progress%rowtype;
begin
  if operation is null or operation not in ('mark_cooked','undo_cooked','proceed','withdraw_proceed') or expected_revision is null or expected_revision<0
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
  if operation='proceed' then
    if s->>'status'<>'proposed' then return jsonb_build_object('result','ineligible'); end if;
    if p.proceed_state='authorised' then return jsonb_build_object('result','ok','order',public.rtk_kitchen_progress_list(array[target_order])->0); end if;
    insert into public.rtk_order_kitchen_progress(order_id,snapshot_token,revision,updated_by,
        proceed_state,proceed_time,proceed_at,proceed_by)
      values(target_order,expected_token,1,staff_actor,'authorised',(s->>'agreed_time')::timestamptz,clock_timestamp(),staff_actor)
    on conflict(order_id) do update set
      snapshot_token=case when rtk_order_kitchen_progress.cooked_at is not null then 'invalidated' else excluded.snapshot_token end,
      revision=rtk_order_kitchen_progress.revision+1,updated_at=clock_timestamp(),updated_by=excluded.updated_by,
      proceed_state='authorised',proceed_time=excluded.proceed_time,proceed_at=excluded.proceed_at,proceed_by=excluded.proceed_by,
      decline_at=null,decline_alert_status=null;
    return jsonb_build_object('result','ok','order',public.rtk_kitchen_progress_list(array[target_order])->0);
  end if;
  if operation='withdraw_proceed' then
    if s->>'status'<>'proposed' or p.proceed_state is distinct from 'authorised' or p.cooked_at is not null then
      return jsonb_build_object('result','ineligible'); end if;
    update public.rtk_order_kitchen_progress set proceed_state='revoked',revision=revision+1,
      updated_at=clock_timestamp(),updated_by=staff_actor where order_id=target_order;
    return jsonb_build_object('result','ok','order',public.rtk_kitchen_progress_list(array[target_order])->0);
  end if;
  if s->>'status'='customer_declined_time' or (s->>'status'='proposed' and
      (p.proceed_state is distinct from 'authorised' or p.proceed_time is distinct from (s->>'agreed_time')::timestamptz)) then
    return jsonb_build_object('result','ineligible');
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
-- Replace the existing trigger function; existing triggers remain installed.
create or replace function rtk_kitchen_internal.invalidate_cooking()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  before_order uuid;
  after_order uuid;
  marker public.rtk_order_kitchen_progress%rowtype;
  s jsonb;
  prior_token text;
begin
  if TG_TABLE_SCHEMA <> 'public' then raise exception 'Unexpected trigger table'; end if;
  if TG_TABLE_NAME = 'orders' and TG_OP = 'UPDATE' then
    if row(old.status,old.is_test,old.preferred_time,old.proposed_time,old.confirmed_time,to_jsonb(old)->>'notes',to_jsonb(old)->>'confirm_token')
       is not distinct from
       row(new.status,new.is_test,new.preferred_time,new.proposed_time,new.confirmed_time,to_jsonb(new)->>'notes',to_jsonb(new)->>'confirm_token') then
      return null;
    end if;
    before_order := old.id;
    after_order := new.id;
    select * into marker from public.rtk_order_kitchen_progress where order_id=old.id for update;
    if marker.proceed_state='authorised' and old.status='proposed' and old.proposed_time=marker.proceed_time
        and new.proposed_time=old.proposed_time and new.is_test is false and old.id=new.id then
      if new.status='customer_accepted_time' and new.confirmed_time=old.proposed_time then
        -- Exact acceptance is a lifecycle acknowledgement, not a recipe/time change.
        -- Preserve a valid cooked marker only when the entire old fingerprint agrees.
        s:=public.rtk_kitchen_snapshot(new.id);
        prior_token:=md5(((s-'token')||jsonb_build_object('status','proposed'))::text);
        update public.rtk_order_kitchen_progress set proceed_state='accepted',
          snapshot_token=case when marker.snapshot_token=prior_token and s is not null then s->>'token' else 'invalidated' end,
          revision=revision+1,updated_at=clock_timestamp(),updated_by='system:customer-accepted'
        where order_id=old.id;
        return null;
      elsif new.status='customer_declined_time' then
        update public.rtk_order_kitchen_progress set proceed_state='declined',decline_at=clock_timestamp(),
          decline_alert_status='pending',snapshot_token='invalidated',revision=revision+1,
          updated_at=clock_timestamp(),updated_by='system:customer-declined'
        where order_id=old.id;
        return null;
      end if;
    end if;
    -- A different proposal, lifecycle transition or replacement token revokes
    -- the approval; merely changing food notes does not revoke a time decision.
    if marker.proceed_state in ('authorised','declined') and
      (old.status is distinct from new.status or old.proposed_time is distinct from new.proposed_time
        or old.is_test is distinct from new.is_test or old.id is distinct from new.id
        or to_jsonb(old)->>'confirm_token' is distinct from to_jsonb(new)->>'confirm_token') then
      update public.rtk_order_kitchen_progress set proceed_state='revoked',
        snapshot_token='invalidated',revision=revision+1,updated_at=clock_timestamp(),updated_by='system:proposal-changed'
      where order_id=old.id;
      return null;
    end if;
  elsif TG_TABLE_NAME = 'order_items' then
    if TG_OP = 'UPDATE' then
      if row(old.order_id,old.id,old.item_id,old.qty,old.modifiers,to_jsonb(old)->>'name',to_jsonb(old)->>'spice',to_jsonb(old)->>'item_note')
         is not distinct from
         row(new.order_id,new.id,new.item_id,new.qty,new.modifiers,to_jsonb(new)->>'name',to_jsonb(new)->>'spice',to_jsonb(new)->>'item_note') then
        return null;
      end if;
    end if;
    if TG_OP <> 'INSERT' then before_order := old.order_id; end if;
    if TG_OP <> 'DELETE' then after_order := new.order_id; end if;
  else
    raise exception 'Unexpected kitchen invalidation trigger';
  end if;
  update public.rtk_order_kitchen_progress
    set snapshot_token='invalidated',revision=revision+1,updated_at=clock_timestamp(),updated_by='system:order-change'
    where order_id in (before_order,after_order) and cooked_at is not null and snapshot_token <> 'invalidated';
  return null;
end;
$$;
revoke all on function rtk_kitchen_internal.invalidate_cooking() from public, anon, authenticated, service_role;
commit;

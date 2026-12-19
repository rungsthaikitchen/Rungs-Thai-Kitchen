-- Apply after kitchen-progress.sql. A prior cooked marker must not reappear
-- after an order or dish is changed and later returned to its exact old state.
begin;
create schema rtk_kitchen_internal;
revoke all on schema rtk_kitchen_internal from public, anon, authenticated, service_role;

-- Trigger-only privilege boundary: ordinary order writers do not receive
-- permission to change cooking progress. The definer can only invalidate an
-- existing marker for the row being changed; no client-callable RPC is added.
create function rtk_kitchen_internal.invalidate_cooking()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  before_order uuid;
  after_order uuid;
begin
  if TG_TABLE_SCHEMA <> 'public' then raise exception 'Unexpected trigger table'; end if;
  if TG_TABLE_NAME = 'orders' and TG_OP = 'UPDATE' then
    if row(old.status,old.is_test,old.preferred_time,old.proposed_time,old.confirmed_time,to_jsonb(old)->>'notes')
       is not distinct from
       row(new.status,new.is_test,new.preferred_time,new.proposed_time,new.confirmed_time,to_jsonb(new)->>'notes') then
      return null;
    end if;
    before_order := old.id;
    after_order := new.id;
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
  -- Preserve the prior mark for review, but permanently invalidate its token.
  -- Repeated changes while invalidated are no-ops. The next explicit cook mark
  -- records the fresh fingerprint and a new revision.
  update public.rtk_order_kitchen_progress
     set snapshot_token='invalidated', revision=revision+1,
         updated_at=clock_timestamp(), updated_by='system:order-change'
   where order_id in (before_order,after_order)
     and cooked_at is not null and snapshot_token <> 'invalidated';
  return null;
end;
$$;
revoke all on function rtk_kitchen_internal.invalidate_cooking() from public, anon, authenticated, service_role;
create trigger rtk_invalidate_cooked_order
  after update on public.orders for each row
  when (old is distinct from new)
  execute function rtk_kitchen_internal.invalidate_cooking();
create trigger rtk_invalidate_cooked_items
  after insert or update or delete on public.order_items for each row
  execute function rtk_kitchen_internal.invalidate_cooking();
commit;

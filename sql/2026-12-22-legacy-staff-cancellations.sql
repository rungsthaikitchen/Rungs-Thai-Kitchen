-- Apply independently before deploying the LEGACY staff cancellation flow.
-- Private operational record. No changes to existing order policies or payment data.
begin;
create table public.rtk_staff_order_cancellations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  prior_status text not null check (prior_status in ('pending','proposed','confirmed','accepted','customer_accepted_time','customer_declined_time')),
  internal_reason text not null check (length(internal_reason)<=300),
  customer_message text not null check (length(customer_message)<=300),
  staff_actor text not null check (length(staff_actor) between 1 and 320 and position('@' in staff_actor)>0),
  cancelled_at timestamptz not null default now()
);
create index rtk_staff_order_cancellations_order on public.rtk_staff_order_cancellations(order_id,cancelled_at desc);
alter table public.rtk_staff_order_cancellations enable row level security;
revoke all on public.rtk_staff_order_cancellations from public,anon,authenticated,service_role;
grant select,insert on public.rtk_staff_order_cancellations to service_role;

create function public.rtk_cancel_legacy_order(p_order_id uuid,p_expected_status text,p_internal_reason text,p_customer_message text,p_staff_actor text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 o public.orders%rowtype;
 contact_data jsonb;
 audit_id uuid;
 launch_mode text;
begin
 if p_order_id is null or p_expected_status is null
    or p_expected_status not in ('pending','proposed','confirmed','accepted','customer_accepted_time','customer_declined_time')
    or p_internal_reason is null or length(p_internal_reason)>300
    or p_customer_message is null or length(p_customer_message)>300
    or p_staff_actor is null or length(p_staff_actor) not between 1 and 320 or position('@' in p_staff_actor)=0
 then return jsonb_build_object('result','ineligible'); end if;
 -- Match the existing booking fence's lock order, before locking the order.
 perform pg_advisory_xact_lock(hashtextextended('rtk-authoritative-booking',47824));
 select mode into launch_mode from public.master_wok_launch_control where id=1;
 if launch_mode is distinct from 'LEGACY' then return jsonb_build_object('result','ineligible'); end if;
 select * into o from public.orders where id=p_order_id for update;
 if not found or o.capacity_scheduler is distinct from 'LEGACY' or o.is_test is distinct from false
    or o.paid is distinct from false or o.loyalty_settled is distinct from false
    or o.order_type is null or o.order_type not in ('delivery','collection') then
    return jsonb_build_object('result','ineligible');
 end if;
 if o.status is distinct from p_expected_status then return jsonb_build_object('result','conflict'); end if;
 if o.has_order_contact is true then
   select jsonb_build_object('phone',c.phone,'email',c.email) into contact_data from public.order_contacts c where c.order_id=o.id;
 elsif o.customer_id is not null then
   select jsonb_build_object('phone',c.phone,'email',c.email) into contact_data from public.customers c where c.id=o.customer_id;
 end if;
 -- Same status/token transition as the existing legacy order action.
 update public.orders set status='cancelled',confirm_token=null where id=o.id;
 insert into public.rtk_staff_order_cancellations(order_id,prior_status,internal_reason,customer_message,staff_actor)
   values(o.id,o.status,p_internal_reason,p_customer_message,p_staff_actor) returning id into audit_id;
 return jsonb_build_object('result','ok','order_id',o.id,'status','cancelled','cancellation_id',audit_id,
   'order_ref',o.order_ref,'order_type',o.order_type,'communication_preference',o.communication_preference,'contact',contact_data);
end $$;
revoke all on function public.rtk_cancel_legacy_order(uuid,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.rtk_cancel_legacy_order(uuid,text,text,text,text) to service_role;
commit;

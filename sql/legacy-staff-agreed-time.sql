-- Staff-recorded verbal delivery agreement. Independent audit; no payment,
-- loyalty, customer identity or originally requested/proposed time mutations.
begin;
create table public.rtk_staff_time_confirmations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  prior_status text not null,
  requested_time timestamptz,
  declined_or_proposed_time timestamptz not null,
  prior_confirmed_time timestamptz,
  agreed_time timestamptz not null,
  reason text not null check(reason in ('customer_changed_time','accidental_decline','confirmed_by_phone')),
  staff_actor text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  notification_status text not null default 'pending' check(notification_status in ('pending','sms','email','failed')),
  notification_at timestamptz
);
create index rtk_staff_time_confirmations_order on public.rtk_staff_time_confirmations(order_id,recorded_at desc);
alter table public.rtk_staff_time_confirmations enable row level security;
-- Supabase may grant ALL to API roles through default privileges; reset first.
revoke all on public.rtk_staff_time_confirmations from public,anon,authenticated,service_role;
grant select,insert on public.rtk_staff_time_confirmations to service_role;
grant update(notification_status,notification_at) on public.rtk_staff_time_confirmations to service_role;

create function public.rtk_confirm_legacy_agreed_time(
  p_order_id uuid,p_expected_status text,p_expected_proposed_time timestamptz,
  p_agreed_date date,p_agreed_time time without time zone,p_reason text,
  p_capacity_checked boolean,p_staff_actor text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  o public.orders%rowtype;
  slot timestamptz;
  audit_id uuid;
  contact_data jsonb;
  mode text;
begin
  if p_order_id is null or p_expected_status is null
     or p_expected_status not in ('proposed','customer_declined_time')
     or p_expected_proposed_time is null or p_agreed_date is null or p_agreed_time is null
     or p_capacity_checked is distinct from true
     or p_reason is null or p_reason not in ('customer_changed_time','accidental_decline','confirmed_by_phone')
     or p_staff_actor is null or length(p_staff_actor) not between 1 and 320 or position('@' in p_staff_actor)=0 then
    return jsonb_build_object('result','ineligible');
  end if;
  -- Same lock as the existing before-statement booking fence: take it before
  -- the order row lock so legacy and authoritative scheduler writes serialize.
  perform pg_advisory_xact_lock(hashtextextended('rtk-authoritative-booking',47824));
  select m.mode into mode from public.master_wok_launch_control m where m.id=1;
  if mode is distinct from 'LEGACY' then return jsonb_build_object('result','ineligible'); end if;
  slot:=(p_agreed_date+p_agreed_time) at time zone 'Europe/London';
  -- Existing time triggers also enforce these rules. Check explicitly because
  -- an old confirmed_time might already equal the requested replacement.
  if slot<=clock_timestamp() or extract(isodow from p_agreed_date) not between 3 and 6
     or p_agreed_time<time '17:00' or p_agreed_time>time '21:00'
     or extract(second from p_agreed_time)<>0
     or exists(select 1 from public.rtk_service_date_rules r where r.service_date=p_agreed_date
         and (r.closed or p_agreed_time>r.closing_time)) then
    return jsonb_build_object('result','invalid_time');
  end if;
  select * into o from public.orders where id=p_order_id for update;
  if not found or o.is_test is distinct from false or o.capacity_scheduler is distinct from 'LEGACY'
     or o.order_type is distinct from 'delivery' or o.loyalty_settled is true then
    return jsonb_build_object('result','ineligible');
  end if;
  if o.status is distinct from p_expected_status or o.proposed_time is distinct from p_expected_proposed_time then
    return jsonb_build_object('result','conflict');
  end if;
  -- A captured order contact always takes precedence. Never fall back to a
  -- possibly different customer profile for an order with a captured contact.
  if o.has_order_contact is true then
    select jsonb_build_object('phone',c.phone,'email',c.email) into contact_data
      from public.order_contacts c where c.order_id=o.id;
  elsif o.customer_id is not null then
    select jsonb_build_object('phone',c.phone,'email',c.email) into contact_data
      from public.customers c where c.id=o.customer_id;
  end if;
  -- A deliberate staff agreement is 'confirmed', not 'customer_accepted_time'.
  -- The earlier proposal remains for audit; old response links are held by
  -- the existing proposed-only response guard, and the token is invalidated.
  update public.orders set status='confirmed',confirmed_time=slot,confirm_token=null where id=o.id;
  insert into public.rtk_staff_time_confirmations(order_id,prior_status,requested_time,
      declined_or_proposed_time,prior_confirmed_time,agreed_time,reason,staff_actor)
    values(o.id,o.status,o.preferred_time,o.proposed_time,o.confirmed_time,slot,p_reason,p_staff_actor)
    returning id into audit_id;
  return jsonb_build_object('result','ok','order_id',o.id,'confirmation_id',audit_id,
    'confirmed_time',slot,'order_ref',o.order_ref,'communication_preference',o.communication_preference,
    'contact',contact_data);
exception when check_violation then
  -- An order constraint or a newly changed trading rule rejected the update;
  -- the PL/pgSQL subtransaction also rolls back the audit and all other writes.
  return jsonb_build_object('result','invalid_time');
end;
$$;
revoke all on function public.rtk_confirm_legacy_agreed_time(uuid,text,timestamptz,date,time,text,boolean,text) from public,anon,authenticated;
grant execute on function public.rtk_confirm_legacy_agreed_time(uuid,text,timestamptz,date,time,text,boolean,text) to service_role;
commit;

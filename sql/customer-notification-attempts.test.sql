\set ON_ERROR_STOP on
-- Disposable PostgreSQL fixture only. Never run this test against production.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create table public.orders (id uuid primary key);
insert into public.orders values ('00000000-0000-4000-8000-000000000001');
\ir 2026-12-21-customer-notification-attempts.sql
do $$
begin
  if has_table_privilege('anon','public.rtk_customer_notification_attempts','SELECT')
     or has_table_privilege('authenticated','public.rtk_customer_notification_attempts','INSERT')
     or has_function_privilege('anon','public.rtk_customer_notification_latest(uuid[])','EXECUTE')
     or has_function_privilege('authenticated','public.rtk_customer_notification_latest(uuid[])','EXECUTE')
  then raise exception 'Private audit access leaked'; end if;
end $$;
set role service_role;
insert into public.rtk_customer_notification_attempts(id,order_id,event,state,preferred_channel,started_at)
  values ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','order_created','pending','email','2026-12-21T12:00:00Z'),
         ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001','time_suggested','pending','email','2026-12-21T12:05:00Z');
update public.rtk_customer_notification_attempts
  set state='accepted',channel='sms',finished_at=now()
  where id='00000000-0000-4000-8000-000000000012' and state='pending';
do $$
declare result record;
begin
  select * into strict result from public.rtk_customer_notification_latest(array['00000000-0000-4000-8000-000000000001'::uuid]);
  if result.event <> 'time_suggested' or result.state <> 'accepted' or result.channel <> 'sms' then
    raise exception 'Latest attempt incorrect';
  end if;
  if exists(select 1 from public.rtk_customer_notification_latest(array_fill('00000000-0000-4000-8000-000000000001'::uuid,array[76]))) then
    raise exception 'Request bound not enforced';
  end if;
  begin
    update public.rtk_customer_notification_attempts set state='accepted' where id='00000000-0000-4000-8000-000000000011';
    raise exception 'Invalid journal state allowed';
  exception when check_violation then null;
  end;
end $$;
reset role;

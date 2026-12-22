-- Apply independently before the backend release; new table only, no existing
-- order schema or policy changes. No recipient/message/credential stored.
begin;
create table public.rtk_customer_notification_attempts (
  id uuid primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  event text not null check (event in ('order_created','time_suggested','time_confirmed','time_declined','agreed_time')),
  state text not null check (state in ('pending','accepted','rejected','unverified')),
  preferred_channel text not null check (preferred_channel in ('email','sms')),
  channel text check (channel in ('email','sms')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  check ((state='pending' and finished_at is null and channel is null) or
         (state<>'pending' and finished_at is not null)),
  check (state<>'accepted' or channel is not null)
);
create index rtk_customer_notification_attempts_latest
  on public.rtk_customer_notification_attempts(order_id, started_at desc, id desc);
alter table public.rtk_customer_notification_attempts enable row level security;
revoke all on public.rtk_customer_notification_attempts from public, anon, authenticated;
grant select,insert,update on public.rtk_customer_notification_attempts to service_role;
create function public.rtk_customer_notification_latest(order_ids uuid[])
returns table(order_id uuid,event text,state text,preferred_channel text,channel text,started_at timestamptz)
language sql stable security invoker set search_path=pg_catalog,public
as $$
 select distinct on (a.order_id) a.order_id,a.event,a.state,a.preferred_channel,a.channel,a.started_at
 from public.rtk_customer_notification_attempts a
 where a.order_id=any(order_ids) and cardinality(order_ids)<=75
 order by a.order_id,a.started_at desc,a.id desc
$$;
revoke all on function public.rtk_customer_notification_latest(uuid[]) from public, anon, authenticated;
grant execute on function public.rtk_customer_notification_latest(uuid[]) to service_role;
commit;

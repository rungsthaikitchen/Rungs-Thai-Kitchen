-- Reviewable deployment SQL. Apply before the customer and Admin releases.
-- No date rules are seeded here. The separate festive seed activates them.
begin;

create table public.rtk_service_date_rules (
  service_date date primary key,
  closed boolean not null default false,
  closing_time time without time zone not null default time '21:00',
  cutoff_at timestamptz,
  customer_message text,
  constraint rtk_date_rule_hours check (closing_time between time '17:00' and time '21:00'),
  constraint rtk_date_rule_cutoff check (
    cutoff_at is null or (
      not closed and cutoff_at <= ((service_date + closing_time) at time zone 'Europe/London')
    )
  ),
  constraint rtk_date_rule_message check (customer_message is null or char_length(customer_message) <= 300)
);
alter table public.rtk_service_date_rules enable row level security;
revoke all on public.rtk_service_date_rules from public, anon, authenticated;
grant select on public.rtk_service_date_rules to anon, authenticated;
grant select, insert, update, delete on public.rtk_service_date_rules to service_role;
create policy rtk_service_date_rules_public_read
  on public.rtk_service_date_rules for select to anon, authenticated using (true);

-- Run as the existing order writer. All rules are public read-only information,
-- so this function needs no elevated privileges. The server clock is authoritative.
create function public.rtk_check_service_date_rules()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  candidate timestamptz;
  candidates timestamptz[];
  local_slot timestamp;
  rule public.rtk_service_date_rules%rowtype;
  requested_at timestamptz := clock_timestamp();
begin
  if tg_op = 'INSERT' then
    candidates := array[new.preferred_time,new.proposed_time,new.confirmed_time];
    if new.preferred_time is null and new.proposed_time is null and new.confirmed_time is null then
      -- No preferred time can only represent a same-day request.
      candidates := array[requested_at];
    end if;
  else
    -- Existing bookings may still be confirmed, paid or completed after their
    -- deadline. Check only newly changed fulfilment times for holiday hours.
    candidates := array[
      case when new.preferred_time is distinct from old.preferred_time then new.preferred_time end,
      case when new.proposed_time is distinct from old.proposed_time then new.proposed_time end,
      case when new.confirmed_time is distinct from old.confirmed_time then new.confirmed_time end
    ];
  end if;
  foreach candidate in array candidates loop
    if candidate is null then continue; end if;
    local_slot := candidate at time zone 'Europe/London';
    select * into rule from public.rtk_service_date_rules
      where service_date = local_slot::date;
    if not found then continue; end if;
    if rule.closed or local_slot::time > rule.closing_time then
      raise exception using errcode = '23514', message = 'RTK_SERVICE_DATE_CLOSED: Please choose an available delivery date or time.';
    end if;
    if tg_op = 'INSERT' and rule.cutoff_at is not null and requested_at >= rule.cutoff_at then
      raise exception using errcode = '23514', message = 'RTK_PREORDER_CUTOFF: Pre-ordering has closed for this date. Please choose another delivery date.';
    end if;
  end loop;
  return new;
end;
$$;
revoke execute on function public.rtk_check_service_date_rules() from public, anon, authenticated;
create trigger rtk_check_service_date_rules
  before insert or update of preferred_time, proposed_time, confirmed_time on public.orders
  for each row execute function public.rtk_check_service_date_rules();

commit;

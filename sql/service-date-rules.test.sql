-- Run only against a disposable fixture with the new migration installed.
-- New orders are checked against a clock-relative test date so CI is deterministic.
insert into public.rtk_service_date_rules(service_date,closing_time,cutoff_at)
values ((clock_timestamp() at time zone 'Europe/London')::date + 60,'20:00',clock_timestamp()+interval '2 minutes');
insert into public.rtk_service_date_rules(service_date,closed)
values ((clock_timestamp() at time zone 'Europe/London')::date + 61,true);
insert into public.rtk_service_date_rules(service_date,closing_time,cutoff_at)
values ((clock_timestamp() at time zone 'Europe/London')::date + 62,'20:00',clock_timestamp()-interval '2 minutes');

set role anon;
do $$
declare
  d date := (clock_timestamp() at time zone 'Europe/London')::date;
  target timestamptz := ((d+60)+time '19:00') at time zone 'Europe/London';
begin
  insert into public.orders(preferred_time,status) values(target,'accepted');
  -- Normal service unaffected and positive rules don't permit late slots.
  insert into public.orders(preferred_time,status) values(((d+63)+time '21:00') at time zone 'Europe/London','pending');
  begin
    insert into public.orders(preferred_time,status) values(((d+60)+time '20:05') at time zone 'Europe/London','pending');
    raise exception 'late delivery wrongly accepted';
  exception when check_violation then
    if sqlerrm not like 'RTK_SERVICE_DATE_CLOSED:%' then raise; end if;
  end;
  begin
    insert into public.orders(preferred_time,status) values(((d+61)+time '17:00') at time zone 'Europe/London','pending');
    raise exception 'closed date wrongly accepted';
  exception when check_violation then
    if sqlerrm not like 'RTK_SERVICE_DATE_CLOSED:%' then raise; end if;
  end;
  begin
    insert into public.orders(preferred_time,status) values(((d+62)+time '17:00') at time zone 'Europe/London','pending');
    raise exception 'past cutoff wrongly accepted';
  exception when check_violation then
    if sqlerrm not like 'RTK_PREORDER_CUTOFF:%' then raise; end if;
  end;
  begin
    update public.rtk_service_date_rules set cutoff_at=null where service_date=d+62;
    raise exception 'anonymous rule update wrongly permitted';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

update public.rtk_service_date_rules set cutoff_at=clock_timestamp()-interval '1 second'
where service_date=(clock_timestamp() at time zone 'Europe/London')::date+60;
-- Manual reopening does not remove shortened hours.
update public.rtk_service_date_rules set cutoff_at=null
where service_date=(clock_timestamp() at time zone 'Europe/London')::date+62;
set role anon;
do $$
declare
 d date := (clock_timestamp() at time zone 'Europe/London')::date;
begin
 update public.orders set confirmed_time=preferred_time,status='completed'
 where preferred_time=((d+60)+time '19:00') at time zone 'Europe/London';
 if not found then raise exception 'existing booking missing'; end if;
 insert into public.orders(preferred_time,status) values(((d+62)+time '20:00') at time zone 'Europe/London','pending');
 begin
   insert into public.orders(preferred_time,status) values(((d+62)+time '20:05') at time zone 'Europe/London','pending');
   raise exception 'manual override bypassed shortened hours';
 exception when check_violation then
   if sqlerrm not like 'RTK_SERVICE_DATE_CLOSED:%' then raise; end if;
 end;
end;
$$;
reset role;

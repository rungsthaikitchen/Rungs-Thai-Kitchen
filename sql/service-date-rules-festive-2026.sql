-- Apply only after checking the migration and confirming live release.
-- Abort instead of overwriting an existing date rule or leaving a pre-existing
-- booking outside the newly agreed festive hours.
begin;
do $$
begin
  if exists (
    select 1 from public.orders o
    cross join lateral (values (o.preferred_time),(o.proposed_time),(o.confirmed_time)) as t(slot)
    where coalesce(o.status,'') not in ('cancelled','declined','rejected','canceled')
      and (
        (t.slot at time zone 'Europe/London')::date in
          (date '2026-12-25',date '2026-12-26',date '2027-01-01',date '2027-01-02')
        or ((t.slot at time zone 'Europe/London')::date in (date '2026-12-24',date '2026-12-31')
          and (t.slot at time zone 'Europe/London')::time > time '20:00')
      )
  ) then
    raise exception 'Existing orders conflict with the festive hours; review before activating.';
  end if;
end;
$$;
insert into public.rtk_service_date_rules(service_date,closed,closing_time,cutoff_at)
values
  ('2026-12-24',false,'20:00','2026-12-24 15:00:00+00'),
  ('2026-12-25',true,'21:00',null),
  ('2026-12-26',true,'21:00',null),
  ('2026-12-31',false,'20:00','2026-12-31 15:00:00+00'),
  ('2027-01-01',true,'21:00',null),
  ('2027-01-02',true,'21:00',null);
commit;

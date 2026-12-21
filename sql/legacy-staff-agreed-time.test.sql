-- Run only in disposable CI after kitchen-progress-proceed.test.sql.
alter table public.orders add column capacity_scheduler text default 'LEGACY',
 add column order_type text default 'delivery', add column loyalty_settled boolean default false,
 add column customer_id uuid, add column has_order_contact boolean default false,
 add column order_ref text, add column communication_preference text default 'email';
create table public.customers(id uuid primary key,phone text,email text);
create table public.order_contacts(order_id uuid primary key,phone text,email text);
create table public.master_wok_launch_control(id integer primary key,mode text);
insert into public.master_wok_launch_control values (1,'LEGACY');
grant select(id,mode) on public.master_wok_launch_control to service_role;
grant select on public.customers,public.order_contacts to service_role;
\ir service-date-rules.sql
-- Reproduce Supabase's production defaults for newly created public tables.
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
\ir legacy-staff-agreed-time.sql
alter default privileges in schema public revoke all on tables from anon,authenticated,service_role;
do $$begin
 if has_function_privilege('anon','public.rtk_confirm_legacy_agreed_time(uuid,text,timestamptz,date,time,text,boolean,text)','EXECUTE')
 or has_function_privilege('authenticated','public.rtk_confirm_legacy_agreed_time(uuid,text,timestamptz,date,time,text,boolean,text)','EXECUTE')
 or has_table_privilege('authenticated','public.rtk_staff_time_confirmations','SELECT')
 or has_table_privilege('anon','public.rtk_staff_time_confirmations','SELECT')
 or has_table_privilege('service_role','public.rtk_staff_time_confirmations','DELETE')
 or has_table_privilege('service_role','public.rtk_staff_time_confirmations','TRUNCATE')
 or not has_column_privilege('service_role','public.rtk_staff_time_confirmations','notification_status','UPDATE')
 or has_column_privilege('service_role','public.rtk_staff_time_confirmations','reason','UPDATE')
 then raise exception 'staff audit ACL unsafe'; end if;
end$$;
-- Next permitted weekday, independent of CI clock/timezone.
insert into public.customers values ('00000000-0000-4000-8000-000000000091','+440000000001','profile@example.invalid');
insert into public.orders(id,status,preferred_time,proposed_time,confirm_token,order_ref,customer_id,has_order_contact,paid,loyalty_settled,capacity_scheduler,is_test)
select id::uuid,status,slot,slot+interval '15 minutes','old-response-link','RTK-900001','00000000-0000-4000-8000-000000000091',true,true,settled,scheduler,is_test
from (values
 ('00000000-0000-4000-8000-000000000021','customer_declined_time',false,'LEGACY',false),
 ('00000000-0000-4000-8000-000000000022','proposed',false,'LEGACY',false),
 ('00000000-0000-4000-8000-000000000023','customer_declined_time',true,'LEGACY',false),
 ('00000000-0000-4000-8000-000000000024','completed',false,'LEGACY',false),
 ('00000000-0000-4000-8000-000000000025','proposed',false,'MASTER_WOK',false),
 ('00000000-0000-4000-8000-000000000026','proposed',false,'LEGACY',true)
) a(id,status,settled,scheduler,is_test)
cross join lateral (
 select (min(d::date)+time '18:00') at time zone 'Europe/London' as slot
 from generate_series((now() at time zone 'Europe/London')::date+1,(now() at time zone 'Europe/London')::date+7,interval '1 day') d
 where extract(isodow from d) between 3 and 6
) b;
insert into public.order_contacts values ('00000000-0000-4000-8000-000000000021','+440000000002','captured@example.invalid');
set role service_role;
do $$
declare
 a uuid:='00000000-0000-4000-8000-000000000021';
 b uuid:='00000000-0000-4000-8000-000000000022';
 i uuid; slot timestamptz; original timestamptz; d date; r jsonb; actor text:='chef@example.invalid'; reason text:='customer_changed_time';
begin
 select proposed_time,preferred_time into slot,original from public.orders where id=a;
 d:=(slot at time zone 'Europe/London')::date;
 r:=public.rtk_confirm_legacy_agreed_time(a,'customer_declined_time',slot,d,'20:00',reason,false,actor);
 if r->>'result'<>'ineligible' then raise exception 'missing manual checks accepted'; end if;
 r:=public.rtk_confirm_legacy_agreed_time(a,'customer_declined_time',slot+interval '1 minute',d,'20:00',reason,true,actor);
 if r->>'result'<>'conflict' then raise exception 'stale proposal accepted'; end if;
 r:=public.rtk_confirm_legacy_agreed_time(a,'customer_declined_time',slot,d,'21:01',reason,true,actor);
 if r->>'result'<>'invalid_time' then raise exception 'late slot accepted'; end if;
 insert into public.rtk_service_date_rules(service_date,closing_time) values (d,'19:00');
 r:=public.rtk_confirm_legacy_agreed_time(a,'customer_declined_time',slot,d,'20:00',reason,true,actor);
 if r->>'result'<>'invalid_time' then raise exception 'early closure ignored'; end if;
 update public.rtk_service_date_rules set closed=true where service_date=d;
 r:=public.rtk_confirm_legacy_agreed_time(a,'customer_declined_time',slot,d,'18:00',reason,true,actor);
 if r->>'result'<>'invalid_time' then raise exception 'closure ignored'; end if;
 delete from public.rtk_service_date_rules where service_date=d;
 r:=public.rtk_confirm_legacy_agreed_time(a,'customer_declined_time',slot,d,'20:00',reason,true,actor);
 if r->>'result'<>'ok' or r->'contact'->>'email'<>'captured@example.invalid' then raise exception 'confirmation/contact wrong %',r; end if;
 if not exists(select 1 from public.orders where id=a and status='confirmed' and confirmed_time=(d+time '20:00') at time zone 'Europe/London' and preferred_time=original and proposed_time=slot and confirm_token is null and paid and not loyalty_settled)
 then raise exception 'order fields wrong'; end if;
 if not exists(select 1 from public.rtk_staff_time_confirmations where order_id=a and staff_actor=actor and prior_status='customer_declined_time' and requested_time=original and declined_or_proposed_time=slot and notification_status='pending')
 then raise exception 'audit missing'; end if;
 r:=public.rtk_confirm_legacy_agreed_time(a,'customer_declined_time',slot,d,'20:00',reason,true,actor);
 if r->>'result'<>'conflict' or (select count(*) from public.rtk_staff_time_confirmations where order_id=a)<>1 then raise exception 'replay accepted'; end if;
 r:=public.rtk_confirm_legacy_agreed_time(b,'proposed',slot,d,'18:15','accidental_decline',true,actor);
 if r->>'result'<>'ok' or r->'contact' is distinct from 'null'::jsonb then raise exception 'missing captured contact fell back to profile'; end if;
 foreach i in array array['00000000-0000-4000-8000-000000000023'::uuid,'00000000-0000-4000-8000-000000000024'::uuid,'00000000-0000-4000-8000-000000000025'::uuid,'00000000-0000-4000-8000-000000000026'::uuid] loop
  r:=public.rtk_confirm_legacy_agreed_time(i,'customer_declined_time',slot,d,'20:00',reason,true,actor);
  if r->>'result' not in ('conflict','ineligible') then raise exception 'ineligible order reopened %',r; end if;
 end loop;
end$$;
reset role;
-- A previously cooked and declined order cannot regain its marker.
-- Existing fixture b was cooked, declined, and reproposed; force its decline.
update public.orders set status='customer_declined_time' where id='00000000-0000-4000-8000-000000000012';
set role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000012'; d date; slot timestamptz; r jsonb;
begin
 select proposed_time into slot from public.orders where id=a;
 select min(x::date) into d from generate_series((now() at time zone 'Europe/London')::date+1,(now() at time zone 'Europe/London')::date+7,interval '1 day') x where extract(isodow from x) between 3 and 6;
 r:=public.rtk_confirm_legacy_agreed_time(a,'customer_declined_time',slot,d,'18:30','confirmed_by_phone',true,'chef@example.invalid');
 if r->>'result'<>'ok' then raise exception 'previously cooked reopening failed %',r; end if;
 if not exists(select 1 from public.rtk_order_kitchen_progress where order_id=a and snapshot_token='invalidated' and proceed_state='revoked') then raise exception 'old cooking approval revived'; end if;
end$$;
reset role;

\set ON_ERROR_STOP on
-- Disposable fixture, after customer-notification-attempts.test.sql.
alter table public.orders add column status text not null default 'pending',
 add column capacity_scheduler text not null default 'LEGACY',add column is_test boolean not null default false,
 add column paid boolean default false,add column loyalty_settled boolean not null default false,
 add column order_type text not null default 'delivery',add column order_ref text,
 add column communication_preference text not null default 'email',add column confirm_token text,
 add column has_order_contact boolean not null default false,add column customer_id uuid;
create table public.master_wok_launch_control(id integer primary key,mode text);
insert into public.master_wok_launch_control values(1,'LEGACY');
create table public.customers(id uuid primary key,email text,phone text);
create table public.order_contacts(order_id uuid primary key,email text,phone text);
grant select,update on public.orders to service_role;
grant select on public.master_wok_launch_control,public.customers,public.order_contacts to service_role;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
\ir 2026-12-22-legacy-staff-cancellations.sql
alter default privileges in schema public revoke all on tables from anon,authenticated,service_role;
do $$begin
 if has_table_privilege('anon','public.rtk_staff_order_cancellations','SELECT')
 or has_table_privilege('authenticated','public.rtk_staff_order_cancellations','SELECT')
 or has_table_privilege('service_role','public.rtk_staff_order_cancellations','UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.rtk_cancel_legacy_order(uuid,text,text,text,text)','EXECUTE')
 or has_function_privilege('authenticated','public.rtk_cancel_legacy_order(uuid,text,text,text,text)','EXECUTE')
 then raise exception 'Cancellation audit ACL unsafe';end if;
end$$;
insert into public.customers values('00000000-0000-4000-8000-000000000091','profile@example.invalid','+440000000001');
insert into public.orders(id,status,order_ref,paid,is_test,capacity_scheduler,has_order_contact,customer_id,confirm_token,loyalty_settled)
 select oid::uuid,status,'RTK-900002',paid,is_test,scheduler,true,'00000000-0000-4000-8000-000000000091','old-token',settled
 from (values
 ('00000000-0000-4000-8000-000000000021','confirmed',false,false,'LEGACY',false),
 ('00000000-0000-4000-8000-000000000022','pending',false,false,'LEGACY',false),
 ('00000000-0000-4000-8000-000000000023','pending',true,false,'LEGACY',false),
 ('00000000-0000-4000-8000-000000000024','pending',false,true,'LEGACY',false),
 ('00000000-0000-4000-8000-000000000025','pending',false,false,'MASTER_WOK',false),
 ('00000000-0000-4000-8000-000000000026','completed',false,false,'LEGACY',false),
 ('00000000-0000-4000-8000-000000000027','confirmed',false,false,'LEGACY',true)
 ) as a(oid,status,paid,is_test,scheduler,settled);
insert into public.order_contacts values('00000000-0000-4000-8000-000000000021','captured@example.invalid','+440000000002');
set role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000021'; b uuid:='00000000-0000-4000-8000-000000000022'; i uuid; r jsonb;
begin
 r:=public.rtk_cancel_legacy_order(a,'pending','private','public message','chef@example.invalid');
 if r->>'result'<>'conflict' then raise exception 'stale order accepted';end if;
 r:=public.rtk_cancel_legacy_order(a,'confirmed','private','public message','chef@example.invalid');
 if r->>'result'<>'ok' or r->'contact'->>'email'<>'captured@example.invalid' or r ? 'internal_reason' then raise exception 'wrong result';end if;
 if not exists(select 1 from public.orders where id=a and status='cancelled' and confirm_token is null and paid=false and loyalty_settled=false) then raise exception 'state wrong';end if;
 if not exists(select 1 from public.rtk_staff_order_cancellations where order_id=a and prior_status='confirmed' and internal_reason='private' and customer_message='public message' and staff_actor='chef@example.invalid') then raise exception 'audit missing';end if;
 r:=public.rtk_cancel_legacy_order(a,'confirmed','again','','chef@example.invalid');
 if r->>'result'<>'conflict' or (select count(*) from public.rtk_staff_order_cancellations where order_id=a)<>1 then raise exception 'duplicate cancellation';end if;
 r:=public.rtk_cancel_legacy_order(b,'pending','','','chef@example.invalid');
 if r->>'result'<>'ok' or r->'contact' is distinct from 'null'::jsonb then raise exception 'missing snapshot fell back';end if;
 foreach i in array array['00000000-0000-4000-8000-000000000023'::uuid,'00000000-0000-4000-8000-000000000024'::uuid,'00000000-0000-4000-8000-000000000025'::uuid,'00000000-0000-4000-8000-000000000026'::uuid,'00000000-0000-4000-8000-000000000027'::uuid] loop
  r:=public.rtk_cancel_legacy_order(i,'pending','','','chef@example.invalid');
  if r->>'result' not in ('ineligible','conflict') then raise exception 'ineligible cancellation succeeded';end if;
 end loop;
end $$;
reset role;

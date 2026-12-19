-- Disposable PostgreSQL fixture only. Use the actual contact checkout RPC.
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.orders (
  id uuid primary key default gen_random_uuid(), discount_amount numeric,
  subtotal numeric, loyalty_settled boolean, loyalty_discount numeric,
  loyalty_points_redeem_pending integer, loyalty_points_earned_pending integer,
  loyalty_reward_applied boolean, loyalty_expected_balance integer,
  delivery_straight_line_miles numeric, delivery_route_miles numeric, customer_id uuid,
  delivery_fee numeric, preferred_time timestamptz, asap_requested boolean,
  discount numeric, total numeric, notes text, order_type text,
  delivery_distance_source text, order_ref text, discount_code text,
  payment_preference text, communication_preference text, discount_label text,
  idempotency_key text, status text, is_test boolean default false
);
grant select,insert,update on public.orders to anon;
alter table public.orders enable row level security;
create policy fixture_select on public.orders for select to anon using (true);
create policy fixture_insert on public.orders for insert to anon with check (true);
create policy fixture_update on public.orders for update to anon using (true) with check (true);
\ir legacy-order-contact.sql
-- Historical rows must remain untouched and updateable.
insert into public.orders(order_ref, order_type, preferred_time, has_order_contact)
values ('historical', 'delivery', null, true);
\ir checkout-preferred-time-guard.sql
set role anon;
do $$
declare
  contact jsonb := '{"fullName":"Synthetic Customer","matchMethod":"new","contactConflict":false}';
  payload jsonb := '{"order_type":"delivery","idempotency_key":"fixture-null","order_ref":"fixture-null","asap_requested":false}';
  request_id uuid := gen_random_uuid();
  caught boolean := false;
  saved uuid;
begin
  begin
    perform public.submit_legacy_order_with_contact(payload, contact, request_id);
  exception when check_violation then
    if sqlerrm not like 'RTK_PREFERRED_TIME_REQUIRED:%' then raise; end if;
    caught := true;
  end;
  if not caught then raise exception 'Null preferred time unexpectedly accepted'; end if;
  if exists (select 1 from public.orders where order_ref='fixture-null') then
    raise exception 'Failed checkout left an order';
  end if;
  caught := false;
  begin
    perform public.submit_legacy_order_with_contact(payload || '{"asap_requested":true}', contact, request_id);
  exception when check_violation then
    if sqlerrm not like 'RTK_PREFERRED_TIME_REQUIRED:%' then raise; end if;
    caught := true;
  end;
  if not caught then raise exception 'ASAP null preferred time unexpectedly accepted'; end if;
  saved := public.submit_legacy_order_with_contact(
    payload || '{"preferred_time":"2026-12-23T18:30:00Z","idempotency_key":"fixture-ok","order_ref":"fixture-ok"}',
    contact, gen_random_uuid());
  if not exists (select 1 from public.orders where id=saved and preferred_time='2026-12-23T18:30:00Z') then
    raise exception 'Valid checkout did not retain selected time';
  end if;
  update public.orders set status='completed' where order_ref='historical';
  if not exists (select 1 from public.orders where order_ref='historical' and status='completed' and preferred_time is null) then
    raise exception 'Historical row could not be completed';
  end if;
  insert into public.orders(order_ref,order_type,preferred_time,is_test)
    values ('manual-test','delivery',null,true);
end;
$$;
reset role;
do $$
begin
  if (select count(*) from public.order_contacts) <> 1 then
    raise exception 'Expected only the successful checkout contact';
  end if;
end;
$$;

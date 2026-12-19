-- Apply after the website regression tests and production release approval.
-- Protect new customer checkout inserts without rewriting historical orders
-- or imposing a blanket NOT NULL constraint on manual/test/legacy records.
begin;
create function public.rtk_require_checkout_preferred_time()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  raise exception using errcode = '23514',
    message = 'RTK_PREFERRED_TIME_REQUIRED: Please select an available delivery date and time.';
end;
$$;
revoke execute on function public.rtk_require_checkout_preferred_time() from public, anon, authenticated;
-- The LEGACY checkout RPC sets has_order_contact=true for both its atomic
-- and compatibility forms. Do not permit an ASAP flag to bypass this guard.
create trigger rtk_require_checkout_preferred_time
  before insert on public.orders
  for each row
  when (new.has_order_contact is true and new.order_type = 'delivery' and new.preferred_time is null)
  execute function public.rtk_require_checkout_preferred_time();
commit;

-- Disposable PostgreSQL database; synthetic IDs and no real order data.
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.orders (
 id uuid primary key, status text not null, is_test boolean not null default false,
 preferred_time timestamptz, proposed_time timestamptz, confirmed_time timestamptz,
 notes text, paid boolean default false
);
create table public.order_items (
 id uuid primary key, order_id uuid references public.orders(id), name text,
 qty integer, modifiers jsonb, spice int, item_note text, item_id text
);
grant select,update on public.orders to service_role;
grant select on public.order_items to service_role;
\ir kitchen-progress.sql
\ir kitchen-progress-invalidation.sql
insert into public.orders(id,status,preferred_time,proposed_time,confirmed_time,is_test)
select id::uuid,status,
	case when status='customer_accepted_time' then null else slot end,
	case when status='customer_accepted_time' then slot else null end,
	null, is_test
from (values
 ('00000000-0000-4000-8000-000000000001','accepted',false,0),
 ('00000000-0000-4000-8000-000000000002','customer_accepted_time',false,0),
 ('00000000-0000-4000-8000-000000000003','customer_declined_time',false,0),
 ('00000000-0000-4000-8000-000000000004','pending',false,0),
 ('00000000-0000-4000-8000-000000000005','accepted',true,0),
 ('00000000-0000-4000-8000-000000000006','accepted',false,1)
) as a(id,status,is_test,day_offset)
cross join lateral (select ((date_trunc('day',now() at time zone 'Europe/London') + interval '18 hours' + day_offset * interval '1 day') at time zone 'Europe/London') as slot) b;
insert into public.order_items(id,order_id,name,qty,modifiers,spice,item_note,item_id)
select gen_random_uuid(),id,'Synthetic curry',2,'[{"name":"Chicken"}]',1,'No onion','fixture' from public.orders;
do $$begin
 if has_table_privilege('anon','public.rtk_order_kitchen_progress','SELECT')
 or has_table_privilege('authenticated','public.rtk_order_kitchen_progress','UPDATE')
 or has_function_privilege('anon','public.rtk_kitchen_progress_list(uuid[])','EXECUTE')
 or has_function_privilege('authenticated','public.rtk_kitchen_progress_write(uuid,text,integer,text,text)','EXECUTE')
 or has_function_privilege('anon','public.rtk_kitchen_snapshot(uuid)','EXECUTE')
 then raise exception 'unsafe privilege'; end if;
 if not (select relrowsecurity from pg_class where oid='public.rtk_order_kitchen_progress'::regclass)
 then raise exception 'RLS missing'; end if;
end$$;
set role service_role;
do $$
declare
  a uuid:='00000000-0000-4000-8000-000000000001';
  b uuid:='00000000-0000-4000-8000-000000000002';
  token text;
  result jsonb;
  original text;
  snapshot jsonb;
begin
  result:=public.rtk_kitchen_progress_list(array(select id from public.orders));
  if jsonb_array_length(result)<>2 then raise exception 'eligibility failed: %',result; end if;
  snapshot:=public.rtk_kitchen_progress_list(array[a])->0;
  token:=snapshot->>'token';
  if (snapshot->>'revision')::int<>0 or snapshot->>'cooked_at' is not null or snapshot->'items'->0->>'name'<>'Synthetic curry'
     then raise exception 'bad initial snapshot: %',snapshot; end if;
  result:=public.rtk_kitchen_progress_write(a,'mark_cooked',0,token,'fixture@example.invalid');
  if result->>'result'<>'ok' or result->'order'->>'cooked_at' is null or (result->'order'->>'revision')::int<>1
     then raise exception 'mark did not persist: %',result; end if;
  original:=result->'order'->>'cooked_at';
  if (public.rtk_kitchen_progress_list(array[a])->0->>'cooked_at') is distinct from original then raise exception 'readback mismatch'; end if;
  if (public.rtk_kitchen_progress_write(a,'mark_cooked',0,token,'fixture@example.invalid')->>'result')<>'conflict'
     then raise exception 'stale duplicate accepted'; end if;
  result:=public.rtk_kitchen_progress_write(a,'mark_cooked',1,token,'fixture@example.invalid');
  if result->'order'->>'cooked_at' is distinct from original then raise exception 'duplicate changed cooking timestamp'; end if;
  if (public.rtk_kitchen_progress_write(a,'undo_cooked',0,token,'fixture@example.invalid')->>'result')<>'conflict'
     then raise exception 'stale undo accepted'; end if;
  result:=public.rtk_kitchen_progress_write(a,'undo_cooked',1,token,'fixture@example.invalid');
  if result->>'result'<>'ok' or result->'order'->>'cooked_at' is not null or (result->'order'->>'revision')::int<>2
     then raise exception 'undo not persisted: %',result; end if;
  snapshot:=public.rtk_kitchen_progress_list(array[b])->0;
  result:=public.rtk_kitchen_progress_write(b,'mark_cooked',0,snapshot->>'token','fixture@example.invalid');
  if result->>'result'<>'ok' then raise exception 'accepted proposed time rejected'; end if;
  if (public.rtk_kitchen_progress_write('00000000-0000-4000-8000-000000000003','mark_cooked',0,token,'fixture@example.invalid')->>'result')<>'ineligible'
     then raise exception 'declined order accepted'; end if;
  if exists(select 1 from public.orders where paid or (id=a and status<>'accepted') or (id=b and status<>'customer_accepted_time'))
     then raise exception 'order or payment mutated'; end if;
end$$;
reset role;
-- An amended dish invalidates the marker, rather than leaving the amended meal visibly ready.
update public.order_items set qty=3 where order_id='00000000-0000-4000-8000-000000000002';
set role service_role;
do $$
declare b uuid:='00000000-0000-4000-8000-000000000002'; s jsonb;
begin
 s:=public.rtk_kitchen_progress_list(array[b])->0;
 if s->>'cooked_at' is not null or s->>'review_required'<>'true' then raise exception 'amended dish still marked cooked: %',s; end if;
end$$;
reset role;

-- Reverting an amendment cannot resurrect the old cooking marker.
update public.order_items set qty=2 where order_id='00000000-0000-4000-8000-000000000002';
set role service_role;
do $$
declare b uuid:='00000000-0000-4000-8000-000000000002'; s jsonb; r jsonb;
begin
 s:=public.rtk_kitchen_progress_list(array[b])->0;
 if s->>'cooked_at' is not null or s->>'review_required'<>'true' then raise exception 'reverted amendment revived mark'; end if;
 r:=public.rtk_kitchen_progress_write(b,'mark_cooked',(s->>'revision')::int,s->>'token','fixture@example.invalid');
 if r->>'result'<>'ok' or r->'order'->>'cooked_at' is null then raise exception 'reconfirmation failed'; end if;
end$$;
reset role;
-- A payment-only update must not invalidate a cooked order.
update public.orders set paid=true where id='00000000-0000-4000-8000-000000000002';
do $$begin
 if public.rtk_kitchen_progress_list(array['00000000-0000-4000-8000-000000000002'::uuid])->0->>'cooked_at' is null then
  raise exception 'unrelated payment field invalidated mark'; end if;
end$$;
-- Reopened orders return to Ready to cook, even if every field is identical.
grant select, update on public.orders to authenticated;
set role authenticated;
update public.orders set status='completed' where id='00000000-0000-4000-8000-000000000002';
update public.orders set status='customer_accepted_time' where id='00000000-0000-4000-8000-000000000002';
reset role;
set role service_role;
do $$
declare b uuid:='00000000-0000-4000-8000-000000000002'; s jsonb;
begin
 s:=public.rtk_kitchen_progress_list(array[b])->0;
 if s->>'cooked_at' is not null or s->>'review_required'<>'true' then raise exception 'reopened order revived mark'; end if;
end$$;
reset role;
do $$begin
 if has_schema_privilege('authenticated','rtk_kitchen_internal','USAGE') or
    has_function_privilege('authenticated','rtk_kitchen_internal.invalidate_cooking()','EXECUTE')
 then raise exception 'trigger privilege exposed'; end if;
end$$;

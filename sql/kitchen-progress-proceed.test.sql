-- Run after kitchen-progress.test.sql in the disposable database.
\ir kitchen-progress-proceed.sql
alter table public.orders add column confirm_token text;
insert into public.orders(id,status,preferred_time,proposed_time,confirmed_time,is_test,confirm_token)
select id::uuid,'proposed',slot,slot+interval '10 minutes',null,false,'fixture-token'
from (values
 ('00000000-0000-4000-8000-000000000011'),
 ('00000000-0000-4000-8000-000000000012'),
 ('00000000-0000-4000-8000-000000000013'),
 ('00000000-0000-4000-8000-000000000014'),
 ('00000000-0000-4000-8000-000000000015')
) as a(id)
cross join lateral (select (date_trunc('day',now() at time zone 'Europe/London')+interval '18 hours') at time zone 'Europe/London' as slot) b;
insert into public.order_items(id,order_id,name,qty,modifiers,spice,item_note,item_id)
select gen_random_uuid(),id,'Synthetic curry',1,'[]',1,null,'fixture' from public.orders where id::text like '%00000000001_';
set role service_role;
do $$
declare
 a uuid:='00000000-0000-4000-8000-000000000011';
 b uuid:='00000000-0000-4000-8000-000000000012';
 c uuid:='00000000-0000-4000-8000-000000000013';
 d uuid:='00000000-0000-4000-8000-000000000014';
 e uuid:='00000000-0000-4000-8000-000000000015';
 i uuid; s jsonb; r jsonb; original text; old_revision integer; old_token text;
begin
 foreach i in array array[a,b,c,d] loop
  s:=public.rtk_kitchen_progress_list(array[i])->0;
  if s is null or s->>'proceed_authorised'<>'false' then raise exception 'initial proposal wrong: %',s; end if;
  old_revision:=(s->>'revision')::int; old_token:=s->>'token';
  r:=public.rtk_kitchen_progress_write(i,'mark_cooked',old_revision,old_token,'fixture@example.invalid');
  if r->>'result'<>'ineligible' then raise exception 'cooked without authority'; end if;
  r:=public.rtk_kitchen_progress_write(i,'proceed',old_revision,old_token,'fixture@example.invalid');
  if r->>'result'<>'ok' or r->'order'->>'proceed_authorised'<>'true' then raise exception 'proceed failed: %',r; end if;
  s:=r->'order';
  if (select status from public.orders where id=i)<>'proposed' then raise exception 'customer state changed'; end if;
  r:=public.rtk_kitchen_progress_write(i,'mark_cooked',old_revision,old_token,'fixture@example.invalid');
  if r->>'result'<>'conflict' then raise exception 'stale approval allowed cooking'; end if;
  if i in (a,b) then
   r:=public.rtk_kitchen_progress_write(i,'mark_cooked',(s->>'revision')::int,s->>'token','fixture@example.invalid');
   if r->>'result'<>'ok' or r->'order'->>'cooked_at' is null then raise exception 'mark failed: %',r; end if;
  end if;
 end loop;
 original:=public.rtk_kitchen_progress_list(array[a])->0->>'cooked_at';
 update public.orders set status='customer_accepted_time',confirmed_time=proposed_time where id=a;
 s:=public.rtk_kitchen_progress_list(array[a])->0;
 if s->>'cooked_at' is distinct from original or s->>'proceed_authorised'<>'false' or s->>'review_required'<>'false' then raise exception 'same-time acceptance lost cooking marker: %',s; end if;
 update public.orders set status='customer_declined_time' where id=b;
 s:=public.rtk_kitchen_progress_list(array[b])->0;
 if s->>'decline_exception'<>'true' or s->>'had_cooked'<>'true' or s->>'cooked_at' is not null or s->>'decline_alert_status'<>'pending' then raise exception 'decline not held: %',s; end if;
 r:=public.rtk_kitchen_progress_write(b,'mark_cooked',(s->>'revision')::int,s->>'token','fixture@example.invalid');
 if r->>'result'<>'ineligible' then raise exception 'decline managed to cook'; end if;
 update public.orders set status='proposed',proposed_time=proposed_time+interval '10 minutes' where id=b;
 s:=public.rtk_kitchen_progress_list(array[b])->0;
 if s->>'proceed_authorised'<>'false' or s->>'decline_exception'<>'false' or s->>'cooked_at' is not null then raise exception 'old approval reused: %',s; end if;
 update public.orders set status='customer_declined_time' where id=c;
 s:=public.rtk_kitchen_progress_list(array[c])->0;
 if s->>'decline_exception'<>'true' or s->>'had_cooked'<>'false' then raise exception 'uncooked decline not held: %',s; end if;
 s:=public.rtk_kitchen_progress_list(array[d])->0;
 r:=public.rtk_kitchen_progress_write(d,'withdraw_proceed',(s->>'revision')::int,s->>'token','fixture@example.invalid');
 if r->>'result'<>'ok' or r->'order'->>'proceed_authorised'<>'false' then raise exception 'withdraw failed: %',r; end if;
 update public.orders set status='customer_declined_time' where id=d;
 if public.rtk_kitchen_progress_list(array[d])<>'[]'::jsonb then raise exception 'withdrawn approval created hold'; end if;
 s:=public.rtk_kitchen_progress_list(array[e])->0;
 r:=public.rtk_kitchen_progress_write(e,'proceed',(s->>'revision')::int,s->>'token','fixture@example.invalid');
 update public.orders set confirm_token='replacement' where id=e;
 s:=public.rtk_kitchen_progress_list(array[e])->0;
 if s->>'proceed_authorised'<>'false' then raise exception 'replacement proposal reused approval'; end if;
 update public.orders set status='customer_declined_time' where id=e;
 if public.rtk_kitchen_progress_list(array[e])<>'[]'::jsonb then raise exception 'ordinary decline became urgent'; end if;
end$$;
reset role;
-- Ensure status/payment edits remain separate from kitchen grants.
do $$begin
 if has_table_privilege('authenticated','public.rtk_order_kitchen_progress','UPDATE')
    or has_function_privilege('anon','public.rtk_kitchen_progress_write(uuid,text,integer,text,text)','EXECUTE')
 then raise exception 'staff approval exposed'; end if;
end$$;

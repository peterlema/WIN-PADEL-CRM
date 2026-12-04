-- Classify compensating Bar entries for reporting, keeping their signed amount,
-- method and date. Never remove the original or its reversal from the ledger.
create or replace function public.win_admin_bar_kind_(kind_ text,order_ uuid,original_kind_ text)
returns text language sql immutable security invoker set search_path='' as $$
 select case
  when kind_ in ('CORRECTION','REVERSAL') and order_ is not null then 'SALE'
  when kind_='REVERSAL' then coalesce(original_kind_,kind_)
  else kind_ end
$$;
revoke all on function public.win_admin_bar_kind_(text,uuid,text) from public,anon,authenticated;
grant execute on function public.win_admin_bar_kind_(text,uuid,text) to service_role;

-- ADM-00: upgrade only the existing consolidated read model.
-- Apply together with Bar b4cf565 in an isolated release rehearsal first.
-- Does not require re-running reports.sql or manual-mode.sql on an existing DB.
do $consolidation$
declare definition text;
begin
 select pg_get_viewdef('public.win_admin_ledger'::regclass,true) into definition;
 if position('win_admin_bar_kind_' in definition)>0 then return;end if;
 if position('LIVE_BAR_NATIVE' in definition)=0 then raise exception 'ADMIN_BAR_LEDGER_REQUIRED';end if;
 definition=regexp_replace(definition,';[[:space:]]*$','');
 execute format($ddl$
  create or replace view public.win_admin_ledger with(security_invoker=true) as
  select l.id,l.shift_id,l.recorded_by,l.occurred_at,
   case when m.id is not null then k.kind else l.kind end kind,
   l.business_unit,l.payment_method,l.amount_signed,l.note,l.business_date,
   case when m.id is not null then
    case k.kind when 'SALE' then 'CAFE_BAR' when 'EXPENSE' then 'GASTO' when 'WITHDRAWAL' then 'RETIRO' else k.kind end
    else l.operation_type end operation_type,
   l.author,l.source,l.origin_id,l.teacher_id,l.activity_date
  from (%s) l
  left join public.win_bar_cash_movements m on l.source='LIVE_BAR_NATIVE' and l.id='bar-native:'||m.id::text
  left join public.win_bar_cash_movements original on original.id=(to_jsonb(m)->>'reverses_id')::uuid
  cross join lateral(select public.win_admin_bar_kind_(m.kind,m.order_id,original.kind) kind) k
 $ddl$,definition);
end $consolidation$;

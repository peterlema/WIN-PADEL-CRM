-- Guard the read model verified against production and the isolated demo.
do $$ begin
 if md5(pg_get_functiondef('public.win_ops_history(text,jsonb)'::regprocedure))<>'97d093b653f98bc017889fc5ff7ac732' then
  raise exception 'RECEIPT_HISTORY_BASE_CHANGED: coordinate the concurrent history change before applying';
 end if;
end $$;
create or replace function public.win_reception_history_context(mid uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('client',coalesce(nullif(b.customer_name,''),nullif(b.holder,''),nullif(shop.customer_name,''),coach.name,''),
 'activity',case when b.id is not null then case when b.source_abono_id is not null then 'Abono' when b.kind='CLASE' then 'Clase' else 'Reserva' end
  when shop.id is not null then 'Venta Shop' when o.type='RENDICION' then 'Rendición de profesor' else initcap(coalesce(o.type,m.kind)) end,
 'date',coalesce(b.business_date,o.activity_date),'start',coalesce(b.start_time,o.start_time),'duration',coalesce(b.duration_min,o.duration_min),
 'courts',case when b.court is not null then array[b.court] else coalesce(o.courts,'{}') end,
 'amount',coalesce(c.proposed_amount,m.amount_signed),'method',coalesce(c.proposed_method,m.payment_method),'registeredAt',m.occurred_at,'author',u.display_name,
 'mixed',case when o.id is not null then o.cash<>0 and o.transfer<>0 else exists(
  select 1 from public.win_court_payments sibling join public.win_cash_movements sm on sm.reference_type='COURT_PAYMENT' and sm.reference_id=sibling.id::text
  left join lateral(select proposed_method,proposed_amount from public.win_ops_corrections cc where cc.movement_id=sm.id and cc.status='APPROVED' order by cc.decided_at desc,cc.created_at desc,cc.id desc limit 1)sc on true
  where sibling.booking_id=cp.booking_id and sibling.paid_at=cp.paid_at and sibling.id<>cp.id
   and coalesce(sc.proposed_method,sm.payment_method)<>coalesce(c.proposed_method,m.payment_method)
   and coalesce(sc.proposed_amount,sm.amount_signed)>0 and sm.reversal_of is null
   and not exists(select 1 from public.win_cash_movements rev where rev.reversal_of=sm.id)
 ) end)
 from public.win_cash_movements m
 left join public.win_court_payments cp on m.reference_type='COURT_PAYMENT' and cp.id::text=m.reference_id
 left join public.win_ops_records o on m.reference_type='OPERATION' and o.id::text=m.reference_id
 left join public.win_court_bookings b on b.id=coalesce(cp.booking_id,o.booking_id)
 left join public.win_shop_sales shop on shop.cash_movement_id=m.id
 left join public.win_coaches coach on coach.id=o.teacher_id
 left join win_auth.login_accounts u on u.id=m.recorded_by
 left join lateral(select proposed_method,proposed_amount from public.win_ops_corrections cc where cc.movement_id=m.id and cc.status='APPROVED' order by cc.decided_at desc,cc.created_at desc,cc.id desc limit 1)c on true
 where m.id=mid
$$;


-- Extend the single shared writer/synchronizer from PR #44. An existing correction
-- to cash/void makes a transfer notice inapplicable; no financial row is changed.
do $$ declare d text;begin
 if to_regprocedure('public.win_receipt_sync_notice(uuid,uuid)') is null then raise exception 'RECEIPT_NOTICES_DEPENDENCY_REQUIRED';end if;
 select pg_get_functiondef('public.win_receipt_sync_notice(uuid,uuid)'::regprocedure) into d;
 if position('if state_ is null then return;end if;' in d)=0 then raise exception 'RECEIPT_SYNC_BASE_CHANGED';end if;
 d=replace(d,'if state_ is null then return;end if;','');
 d=replace(d,'if (state_->>''sent'')::boolean then','if state_ is null or (state_->>''sent'')::boolean then');
 d=replace(d,'''Comprobante marcado como enviado''','case when state_ is null then ''El movimiento ya no requiere comprobante de transferencia'' else ''Comprobante marcado como enviado'' end');
 execute d;
 select pg_get_functiondef('public.win_ops_overview(text)'::regprocedure) into d;
 if position('win_receipt_notice_context' in d)=0 then raise exception 'RECEIPT_OVERVIEW_DEPENDENCY_REQUIRED';end if;
 d=replace(d,'''resolution'',n.resolution,','''resolution'',n.resolution,''receipt'',case when n.source_type=''RECEIPT'' then public.win_receipt_state(n.source_id::uuid) end,''movement'',case when n.source_type=''RECEIPT'' then public.win_reception_history_context(n.source_id::uuid) end,');
 execute d;
end $$;
create or replace function public.win_receipt_correction_trigger() returns trigger language plpgsql set search_path='' as $$
begin if new.status='APPROVED' then perform public.win_receipt_sync_notice(new.movement_id,new.decided_by);end if;return new;end $$;
create trigger win_receipt_correction_sync after insert or update on public.win_ops_corrections
 for each row execute function public.win_receipt_correction_trigger();
revoke all on function public.win_reception_history_context(uuid),public.win_receipt_correction_trigger() from public,anon,authenticated;
grant execute on function public.win_reception_history_context(uuid),public.win_receipt_correction_trigger() to service_role;
-- Reception history displays the approved adjustment while keeping the original movement ID.
CREATE OR REPLACE FUNCTION public.win_ops_history(p_token text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare a uuid; start_day date; end_day date; offset_rows int; data jsonb;
begin
 a=public.win_ops_actor(p_token);start_day=coalesce(nullif(p->>'start','')::date,public.win_config_today_());end_day=coalesce(nullif(p->>'end','')::date,start_day);
 offset_rows=coalesce((p->>'offset')::int,0);
 if end_day<start_day or end_day>start_day+366 or offset_rows<0 or offset_rows>100000 then raise exception 'PERIOD_INVALID';end if;
 with adjustments as (
  select distinct on (c.movement_id) c.movement_id,c.proposed_amount,c.proposed_method
  from public.win_ops_corrections c where c.status='APPROVED'
  order by c.movement_id,c.decided_at desc,c.created_at desc,c.id desc
 ), reception_refunds as (
  select refund.id,operation.category
  from public.win_payment_events e
  join public.win_cash_movements refund on refund.id=e.refund_movement_id and refund.reference_type='MOVEMENT_REFUND'
  join public.win_cash_movements original on original.id=e.movement_id and original.reference_type='OPERATION'
  join public.win_ops_records operation on operation.id::text=original.reference_id and operation.type<>'TIENDA'
  where e.action='REFUND' and original.business_unit not in('CAFE_BAR','SHOP') and refund.business_unit not in('CAFE_BAR','SHOP')
 ), rows as (
  select 'op:'||o.id id,o.created_at registered_at,o.type,o.status,o.note,o.cash,o.transfer,o.refund_cash,o.activity_date,o.start_time,o.duration_min,o.courts,o.participants,
   coalesce(c.name,'') teacher,a.display_name author,owner.display_name responsible,o.shift_id,sh.status shift_status,o.actor_id,
   o.updated_at is not null modified,o.review_note,
   case when o.type in ('GASTO','RETIRO') then -o.cash else o.cash+o.transfer-o.refund_cash end amount,
   (select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'amount',coalesce(adjustment.proposed_amount,m.amount_signed),
    'method',coalesce(adjustment.proposed_method,m.payment_method),'receipt',public.win_receipt_state(m.id))), '[]')
    from public.win_cash_movements m
    left join adjustments adjustment on adjustment.movement_id=m.id and o.type<>'TIENDA' and m.business_unit not in('CAFE_BAR','SHOP')
    where m.reference_type='OPERATION' and m.reference_id=o.id::text and m.reversal_of is null) payments
  from public.win_ops_records o left join public.win_cash_shifts sh on sh.id=o.shift_id join win_auth.login_accounts a on a.id=o.actor_id left join win_auth.login_accounts owner on owner.id=sh.opened_by left join public.win_coaches c on c.id=o.teacher_id
  where (o.created_at at time zone 'America/Argentina/Buenos_Aires')::date between start_day and end_day
  union all
  select 'calendar:'||au.id,au.occurred_at,'ACTIVITY_EVENT','ACTIVE',coalesce(au.detail->>'note',''),0,0,0,b.business_date,b.start_time,b.duration_min,
   case when b.court is null then '{}'::text[] else array[b.court] end,null,'',u.display_name,'Actividad sin movimiento de caja',null::uuid,'ACTIVITY',au.actor_id,false,'',0,'[]'::jsonb
  from public.win_cash_audit au join win_auth.login_accounts u on u.id=au.actor_id left join public.win_court_bookings b on b.id::text=au.entity_id
  where au.entity_type='CALENDAR' and (au.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date between start_day and end_day
  union all
  select 'cash:'||m.id,m.occurred_at,case when m.business_unit='SHOP' and m.kind='SALE' then 'TIENDA' else m.kind end,
   case when adjustment.proposed_amount=0 or exists(select 1 from public.win_cash_movements rev where rev.reversal_of=m.id) then 'VOID' else 'ACTIVE' end,m.note,
   case when payment.method='CASH' then payment.amount else 0 end,
   case when payment.method='TRANSFER' then payment.amount else 0 end,0,null,null,null,'{}',null,'',a.display_name,owner.display_name,m.shift_id,sh.status,m.recorded_by,
   adjustment.proposed_amount is not null,'',payment.amount,
   jsonb_build_array(jsonb_build_object('id',m.id,'amount',payment.amount,'method',payment.method,'receipt',public.win_receipt_state(m.id)))
  from public.win_cash_movements m join public.win_cash_shifts sh on sh.id=m.shift_id join win_auth.login_accounts a on a.id=m.recorded_by join win_auth.login_accounts owner on owner.id=sh.opened_by
  left join reception_refunds own_refund on own_refund.id=m.id
  left join adjustments adjustment on adjustment.movement_id=m.id and m.business_unit not in('CAFE_BAR','SHOP')
   and (m.reference_type in('COURT_PAYMENT','COURT_REFUND') or own_refund.id is not null)
  cross join lateral(
   select coalesce(adjustment.proposed_amount,m.amount_signed) amount,
          coalesce(adjustment.proposed_method,m.payment_method) method
  )payment
  where m.reference_type is distinct from 'OPERATION' and m.reversal_of is null and (m.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date between start_day and end_day
 ), enriched as(
 select rows.*,case when rows.cash<>0 and rows.transfer<>0 then true when rows.id like 'cash:%' then coalesce((public.win_reception_history_context(substr(rows.id,6)::uuid)->>'mixed')::boolean,false) else false end mixed_payment,coalesce(nullif(op.category,''),nullif(own_refund.category,''),case when origin.kind='CLASE' or rows.type in('CLASE','RENDICION') then 'Academia' when origin.id is not null or rows.type in('RESERVA','ABONO') then 'Canchas' when rows.type='TIENDA' then 'Shop' when rows.type='GASTO' then 'Gastos' when rows.type='RETIRO' then 'Retiros' when rows.type='ACTIVITY_EVENT' then 'Agenda' else 'Otros ingresos' end) category_label,
 origin.id calendar_origin,origin.business_date calendar_date,coalesce(nullif(origin.customer_name,''),nullif(origin.holder,''),case when rows.id like 'cash:%' then public.win_reception_history_context(substr(rows.id,6)::uuid)->>'client' end,'') customer_name,
 coalesce(rows.activity_date,origin.business_date) activity_day,coalesce(rows.start_time,origin.start_time) activity_start,
 case when rows.type='SALE' and origin.id is not null then case when origin.source_abono_id is not null then 'Cobro de abono' else 'Cobro de reserva' end
 when rows.type='REFUND' and origin.id is not null then case when origin.source_abono_id is not null then 'Devolución de abono' else 'Devolución de reserva' end
 when own_refund.id is not null then 'Devolución de ingreso'
 when rows.type='ACTIVITY_EVENT' then 'Cambio de agenda' when rows.type='CLASE' then 'Clase dictada' when rows.type='RENDICION' then 'Rendición de profesor'
 when rows.type='RESERVA' then 'Partido jugado' when rows.type='ABONO' then 'Abono jugado' when rows.type='GASTO' then 'Gasto' when rows.type='RETIRO' then 'Retiro' when rows.type='TIENDA' then 'Venta Shop' when rows.type='OTRO' then 'Otro ingreso' else initcap(replace(rows.type,'_',' ')) end movement_label,
 case when rows.cash<>0 and rows.transfer<>0 then 'Mixto' when rows.cash<>0 then 'Efectivo' when rows.transfer<>0 then 'Transferencia' else 'Sin movimiento de dinero' end method_label
 from rows
 left join public.win_ops_records op on rows.id='op:'||op.id::text
 left join reception_refunds own_refund on rows.id='cash:'||own_refund.id::text
 left join lateral(
  select cb.* from public.win_court_bookings cb where cb.id::text=case
   when rows.id like 'op:%' then op.booking_id::text
   when rows.id like 'cash:%' then (
    select coalesce(refund.booking_id,cp.booking_id)::text
    from public.win_cash_movements mm
    left join public.win_court_payments cp on mm.reference_type='COURT_PAYMENT' and cp.id::text=mm.reference_id
    left join public.win_payment_events refund on mm.reference_type='COURT_REFUND' and refund.refund_movement_id=mm.id
    where mm.id=substr(rows.id,6)::uuid
   )
   when rows.id like 'calendar:%' then (select au.entity_id from public.win_cash_audit au where au.id::text=substr(rows.id,10)) end
 )origin on true
 ), filtered as (
 select * from enriched where (coalesce(p->>'type','ALL')='ALL' or type=p->>'type')
  and (coalesce(p->>'method','ALL')='ALL' or (p->>'method'='CASH' and cash<>0) or (p->>'method'='TRANSFER' and transfer<>0) or (p->>'method'='MIXED' and mixed_payment))
  and (coalesce(p->>'receiptStatus','ALL')='ALL' or exists(select 1 from jsonb_array_elements(payments) item where item->'receipt' is not null and item->'receipt'<>'null'::jsonb and not (item->'receipt'->>'sent')::boolean))
  and (coalesce(p->>'search','')='' or concat_ws(' ',note,teacher,author,responsible,type,category_label,customer_name,movement_label) ilike '%'||(p->>'search')||'%')
  and (coalesce(p->>'shiftId','')='' or shift_id::text=p->>'shiftId')
  and (coalesce(p->>'category','ALL')='ALL' or category_label=p->>'category')
  and (coalesce(p->>'responsible','ALL')='ALL' or actor_id::text=p->>'responsible')
  and (coalesce((p->>'includeActivity')::boolean,true) or type<>'ACTIVITY_EVENT')
 ), paged as(select * from filtered order by registered_at desc,id desc limit 100 offset offset_rows)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('calendarId',x.calendar_origin,'calendarDate',x.calendar_date,'activityDuration',coalesce(x.duration_min,origin.duration_min),'activityCourts',case when cardinality(x.courts)>0 then x.courts when origin.court is not null then array[origin.court] else '{}'::text[] end) order by registered_at desc,x.id desc)
  from paged x left join public.win_court_bookings origin on origin.id=x.calendar_origin),'[]'), 'total',(select count(*) from filtered),'offset',offset_rows,'limit',100,'categories',(select coalesce(jsonb_agg(c),'[]') from(select distinct category_label c from enriched order by c)x),'responsibles',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from(select distinct actor_id id,author name from enriched order by author)x)) into data;
 return data;
end
$function$;

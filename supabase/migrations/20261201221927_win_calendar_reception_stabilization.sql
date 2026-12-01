-- Stabilization of existing calendar payments and Reception; no synthetic money.
alter table public.win_court_abonos add column if not exists pricing jsonb not null default '{}';

create or replace function public.win_calendar_price_seed(b public.win_court_bookings) returns jsonb language plpgsql stable set search_path='' as $$
declare seed jsonb:=b.lesson->'pricing'; series_ public.win_court_abonos; base_ numeric;cash_ numeric;special_ boolean;
begin
 if seed ? 'base' then return seed;end if;
 if b.source_abono_id is not null then
  select * into series_ from public.win_court_abonos where id=b.source_abono_id;
  if series_.pricing->>'mode'='SPECIAL' then return series_.pricing;end if;
 end if;
 base_=public.win_court_price_(b.business_date,'TRANSFER',b.duration_min);
 cash_=public.win_court_price_(b.business_date,'CASH',b.duration_min);
 if series_.pricing->>'mode'='STANDARD' then return jsonb_build_object('version',1,'mode','STANDARD','base',base_,'cash',coalesce(cash_,base_));end if;
 special_=exists(select 1 from public.win_cash_audit au where au.entity_type='CALENDAR' and au.entity_id=b.id::text and length(btrim(coalesce(au.detail->>'priceReason','')))>0);
 if special_ or base_ is null or b.expected_amount is null or (b.expected_amount<>base_ and b.expected_amount is distinct from cash_) then
  return jsonb_build_object('version',1,'mode','SPECIAL','base',b.expected_amount,'cash',b.expected_amount);
 end if;
 return jsonb_build_object('version',1,'mode','STANDARD','base',base_,'cash',coalesce(cash_,base_));
end $$;

create or replace function public.win_calendar_price_state(b public.win_court_bookings,extra_cash numeric default 0,extra_transfer numeric default 0) returns jsonb language plpgsql stable set search_path='' as $$
declare seed jsonb;cash_ numeric:=0;transfer_ numeric:=0;base_ numeric;cash_tariff numeric;discount_ numeric:=0;final_ numeric;paid_ numeric;balance_ numeric;
begin
 seed=public.win_calendar_price_seed(b);base_=nullif(seed->>'base','')::numeric;cash_tariff=nullif(seed->>'cash','')::numeric;
 select coalesce(sum(al.amount) filter(where p.method='CASH'),0),coalesce(sum(al.amount) filter(where p.method='TRANSFER'),0)
 into cash_,transfer_ from public.win_calendar_allocations al join public.win_court_payments p on p.id=al.payment_id where al.booking_id=b.id;
 select cash_+coalesce(sum(o.cash),0),transfer_+coalesce(sum(o.transfer),0) into cash_,transfer_ from public.win_ops_records o
 where o.status='ACTIVE' and (o.booking_id=b.id or (o.abono_id=b.source_abono_id and o.payment_date=coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date)));
 cash_=cash_+coalesce(extra_cash,0);transfer_=transfer_+coalesce(extra_transfer,0);paid_=cash_+transfer_;
 if seed->>'mode'='STANDARD' and cash_tariff>0 and cash_tariff<base_ then discount_=round(cash_*(base_/cash_tariff-1),2);end if;
 final_=base_-discount_;balance_=final_-paid_;
 return seed||jsonb_build_object('base',base_,'cash',cash_tariff,'cashReceived',cash_,'transferReceived',transfer_,'discount',discount_,'final',final_,'paid',paid_,'balance',balance_,
 'cashRemaining',case when seed->>'mode'='STANDARD' and base_>0 and cash_tariff>0 and cash_tariff<base_ then greatest(round(balance_*cash_tariff/base_,2),0) else greatest(balance_,0) end,
 'transferRemaining',greatest(balance_,0));
end $$;

-- Read model exposes the actual applied tariff without rewriting any payment.
do $json$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_json(public.win_court_bookings)'::regprocedure) into d;
 if position('win_calendar_price_state' in d)=0 then
  d=replace(d,'''price'',b.expected_amount','''pricing'',case when b.kind=''RESERVA'' then public.win_calendar_price_state(b) end,''price'',case when b.kind=''RESERVA'' then (public.win_calendar_price_state(b)->>''final'')::numeric else b.expected_amount end');
  d=replace(d,'greatest(coalesce(b.expected_amount,0)-public.win_calendar_paid(b.id),0)','case when b.kind=''RESERVA'' then greatest((public.win_calendar_price_state(b)->>''balance'')::numeric,0) else greatest(coalesce(b.expected_amount,0)-public.win_calendar_paid(b.id),0) end');
  d=replace(d,'public.win_calendar_paid(b.id)>=b.expected_amount','public.win_calendar_paid(b.id)>=case when b.kind=''RESERVA'' then (public.win_calendar_price_state(b)->>''final'')::numeric else b.expected_amount end');
  execute d;
 end if;
end $json$;

-- Preserve native routing, financial inserts, audit, locks and request recovery.
do $base$ begin
 if to_regprocedure('public.win_calendar_before_stabilization(text,text,jsonb)') is null then
  alter function public.win_calendar_api(text,text,jsonb) rename to win_calendar_before_stabilization;
 end if;
end $base$;
revoke all on function public.win_calendar_before_stabilization(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.win_calendar_before_stabilization(text,text,jsonb) to service_role;

-- Editing an in-progress performed activity is not a new confirmation.
do $edit$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_before_stabilization(text,text,jsonb)'::regprocedure) into d;
 d=replace(d,'if b.performed_at is not null and public.win_courts_starts_at_(dt,st)+make_interval(mins=>dur)>now() then raise exception ''ACTIVITY_NOT_FINISHED'';end if;',
 'if b.performed_at is not null and public.win_courts_starts_at_(dt,st)>now() and (dt<>b.business_date or st<>b.start_time) then raise exception ''PERFORMED_FUTURE_SCHEDULE'';end if;');
 d=replace(d,'p_action=''create'' and kind_ in(''RESERVA'',''CLASE'')','p_action in(''create'',''abono.create'') and kind_ in(''RESERVA'',''CLASE'')');
 d=replace(d,'if b.source_abono_id is not null and (dt<>b.business_date or st<>b.start_time or dur<>b.duration_min or p->>''court''<>b.court) then raise exception ''ABONO_SLOT_FIXED'';end if;','');
 d=replace(d,'room=target.expected_amount-public.win_calendar_paid(target.id);',
 'room=(public.win_calendar_price_state(target)->>case when (select method from public.win_court_payments where id=allocation.payment_id)=''CASH'' then ''cashRemaining'' else ''transferRemaining'' end)::numeric;');
 execute d;
end $edit$;

create or replace function public.win_calendar_api(p_token text,p_action text,p jsonb default '{}') returns jsonb language plpgsql set search_path='' as $$
declare actor uuid;role_ text;req uuid;prior public.win_calendar_requests;b public.win_court_bookings;original_ public.win_court_bookings;
 normalized jsonb:=p;seed jsonb;state_ jsonb;result_ jsonb;base_ numeric;cash_ numeric;input_price numeric;special_ boolean:=false;reason_ text;shift_ public.win_cash_shifts;move_ jsonb;
begin
 actor=public.win_calendar_actor(p_token);select role into role_ from public.win_pin_session(p_token);
 if p_action='collection.context' then
  if public.win_can_access(actor,'CASH','VIEW') then select * into shift_ from public.win_cash_shifts where status='OPEN' order by opened_at desc limit 1;end if;
  return jsonb_build_object('canCollect',public.win_can_access(actor,'CASH','CREATE') and public.win_can_access(actor,'COURTS','CREATE'),
   'shift',case when shift_.id is not null then jsonb_build_object('id',shift_.id,'business_date',shift_.business_date) end);
 end if;
 if p_action='payment.quote' then
  if left(p->>'id',2)='a:' then
   select * into b from public.win_court_bookings where source_abono_id=split_part(p->>'id',':',2)::uuid and coalesce((lesson->>'abonoOccurrenceDate')::date,business_date)=split_part(p->>'id',':',3)::date;
   if b.id is null then
    select * into original_ from public.win_court_bookings where false;
    select agreed_amount,duration_min,id into b.expected_amount,b.duration_min,b.source_abono_id from public.win_court_abonos where id=split_part(p->>'id',':',2)::uuid;
    b.business_date=split_part(p->>'id',':',3)::date;b.kind='RESERVA';b.lesson='{}';
   end if;
  else select * into b from public.win_court_bookings where id=(p->>'id')::uuid;end if;
  if (b.id is null and b.source_abono_id is null) or b.kind<>'RESERVA' then raise exception 'BOOKING_NOT_FOUND';end if;
  return public.win_calendar_price_state(b,public.win_ops_money(p,'cash'),public.win_ops_money(p,'transfer'));
 end if;
 if p_action not in('create','update','abono.create','pay','pricing.reconcile') then return public.win_calendar_before_stabilization(p_token,p_action,p);end if;
 actor=public.win_calendar_actor(p_token,'CREATE');req=nullif(p->>'requestId','')::uuid;
 if req is null then raise exception 'REQUEST_REQUIRED';end if;
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 select * into prior from public.win_calendar_requests where request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>p_action or (prior.payload->'_clientPayload' is distinct from p and prior.payload is distinct from p) then raise exception 'REQUEST_ID_REUSED';end if;
  return prior.result;
 end if;
 normalized=p||jsonb_build_object('_clientPayload',p);
 if p_action='pricing.reconcile' then
  if role_<>'ADMIN' then raise exception 'NOT_AUTHORIZED';end if;
  b=public.win_calendar_resolve(actor,p->>'id');original_=b;state_=public.win_calendar_price_state(b);seed=public.win_calendar_price_seed(b);
  if seed->>'mode'<>'STANDARD' or nullif(state_->>'final','') is null or (state_->>'final')::numeric<public.win_calendar_paid(b.id) then raise exception 'TARIFF_REVIEW_REQUIRED';end if;
  update public.win_court_bookings set expected_amount=(state_->>'final')::numeric,lesson=lesson||jsonb_build_object('pricing',seed),revision=revision+1 where id=b.id returning * into b;
  result_=public.win_calendar_json(b);
  update public.win_ops_records set win_net=(state_->>'final')::numeric,updated_at=now() where booking_id=b.id and status='ACTIVE' and played and type in('RESERVA','ABONO') and cash=0 and transfer=0;
  insert into public.win_calendar_requests values(req,actor,p_action,normalized,result_,now());
  insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)values(actor,'CALENDAR_TARIFF_ALIGNMENT','CALENDAR',b.id::text,jsonb_build_object('before',to_jsonb(original_),'after',result_,'reason',coalesce(p->>'reason','Conciliación de tarifa según cobros reales'),'financialWrites',false));
  return result_;
 end if;
 if p_action='pay' then
  if not public.win_can_access(actor,'CASH','CREATE') then raise exception 'NOT_AUTHORIZED';end if;
  select * into shift_ from public.win_cash_shifts where id=nullif(p->>'shiftId','')::uuid and status='OPEN' for update;
  if shift_.id is null then raise exception 'SHIFT_NOT_OPEN';end if;
  b=public.win_calendar_resolve(actor,p->>'id');
  if b.kind<>'RESERVA' or b.status<>'CONFIRMED' then raise exception 'BOOKING_NOT_FOUND';end if;
  state_=public.win_calendar_price_state(b);
  if nullif(state_->>'base','') is null then raise exception 'PRICE_MISSING';end if;
  if (state_->>'balance')::numeric<=0 then raise exception 'ALREADY_PAID';end if;
  cash_=public.win_ops_money(p,'cash');base_=public.win_ops_money(p,'transfer');
  state_=public.win_calendar_price_state(b,cash_,base_);
  if (state_->>'balance')::numeric<0 then raise exception 'PAYMENT_EXCEEDS_BALANCE';end if;
  original_=b;
  seed=public.win_calendar_price_seed(b);
  update public.win_court_bookings set expected_amount=(state_->>'final')::numeric,lesson=lesson||jsonb_build_object('pricing',seed) where id=b.id returning * into b;
  result_=public.win_calendar_before_stabilization(p_token,'pay',normalized);
  update public.win_ops_records set win_net=(state_->>'final')::numeric,updated_at=now() where booking_id=b.id and status='ACTIVE' and played and type in('RESERVA','ABONO') and cash=0 and transfer=0;
  insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)values(actor,'CALENDAR_PAYMENT_TARIFF','CALENDAR',b.id::text,jsonb_build_object('before',to_jsonb(original_),'after',result_,'pricing',state_,'financialAdjustment',false));
  return result_;
 end if;
 if coalesce(p->>'kind','RESERVA')<>'RESERVA' then
  if p_action='update' then
   b=public.win_calendar_resolve(actor,p->>'id');
   if b.performed_at is not null and role_<>'ADMIN' and
    ((p->>'date')::date<>b.business_date or (p->>'start')::time<>b.start_time or (p->>'duration')::int<>b.duration_min or p->>'court'<>b.court or (p->>'teacherId')::uuid is distinct from b.teacher_id or (p->'lesson'->>'participants') is distinct from (b.lesson->>'participants') or coalesce(p->'lesson'->>'classKind','TRADICIONAL') is distinct from coalesce(b.lesson->>'classKind','TRADICIONAL') or nullif(p->'lesson'->>'gross','') is distinct from nullif(b.lesson->>'gross','') or nullif(p->'lesson'->>'teacherPay','') is distinct from nullif(b.lesson->>'teacherPay','') or nullif(p->'lesson'->>'winAmount','') is distinct from nullif(b.lesson->>'winAmount','')) then raise exception 'ADMIN_ACTIVITY_CORRECTION_REQUIRED';end if;
  end if;
  return public.win_calendar_before_stabilization(p_token,p_action,normalized);
 end if;
 if p_action='update' then
  b=public.win_calendar_resolve(actor,p->>'id');original_=b;seed=public.win_calendar_price_seed(b);
  if b.customer_id is not null and nullif(p->>'customerId','') is null and length(btrim(coalesce(p->>'customerName','')))>=3 and
   (public.win_calendar_phone(p->>'phone')=public.win_calendar_phone(b.customer_whatsapp) or btrim(p->>'customerName')=b.customer_name) then
   perform public.win_calendar_before_stabilization(p_token,'customer.save',jsonb_build_object('requestId',gen_random_uuid(),'customerId',b.customer_id,'customerName',p->>'customerName','phone',p->>'phone','note','Corrección operativa de contacto'));
   normalized=normalized||jsonb_build_object('customerId',b.customer_id);
  end if;
 end if;
 input_price=nullif(p->>'price','')::numeric;reason_=btrim(coalesce(p->>'priceReason',''));
 if p_action='update' and role_<>'ADMIN' and b.performed_at is not null and
  ((p->>'date')::date<>b.business_date or (p->>'start')::time<>b.start_time or p->>'court'<>b.court or (p->>'duration')::int<>b.duration_min) then raise exception 'ADMIN_ACTIVITY_CORRECTION_REQUIRED';end if;
 if p_action<>'update' then
  base_=public.win_court_price_((p->>'date')::date,'TRANSFER',(p->>'duration')::int);
  cash_=public.win_court_price_((p->>'date')::date,'CASH',(p->>'duration')::int);
  if base_ is null then raise exception 'PRICE_MISSING';end if;
  special_=p->>'pricePolicy'='SPECIAL' or (p->>'pricePolicy' is null and input_price is not null and input_price<>base_ and input_price is distinct from cash_);
  seed=jsonb_build_object('version',1,'mode','STANDARD','base',base_,'cash',coalesce(cash_,base_));
 else
  if p->>'pricePolicy'='STANDARD' and seed->>'mode'='SPECIAL' then
   if role_<>'ADMIN' then raise exception 'ADMIN_PRICE_REQUIRED';end if;
   if length(reason_)<5 then raise exception 'PRICE_REASON_REQUIRED';end if;
   base_=public.win_court_price_((p->>'date')::date,'TRANSFER',(p->>'duration')::int);
   cash_=public.win_court_price_((p->>'date')::date,'CASH',(p->>'duration')::int);
   if base_ is null then raise exception 'PRICE_MISSING';end if;
   seed=jsonb_build_object('version',1,'mode','STANDARD','base',base_,'cash',coalesce(cash_,base_));
  end if;
  special_=p->>'pricePolicy'='SPECIAL' and (input_price is distinct from (seed->>'base')::numeric or length(reason_)>0);
  if input_price is not null and input_price is distinct from (seed->>'base')::numeric and input_price is distinct from b.expected_amount and not special_ then raise exception 'ADMIN_PRICE_REQUIRED';end if;
 end if;
 if special_ then
  if role_<>'ADMIN' then raise exception 'ADMIN_PRICE_REQUIRED';end if;
  if length(reason_)<5 or input_price is null then raise exception 'PRICE_REASON_REQUIRED';end if;
  seed=jsonb_build_object('version',1,'mode','SPECIAL','base',input_price,'cash',input_price,'reason',reason_);
 end if;
 if p_action='update' and b.source_abono_id is not null and
  ((p->>'date')::date<>b.business_date or (p->>'start')::time<>b.start_time or p->>'court'<>b.court) then
  move_=public.win_calendar_move(p_token,jsonb_build_object('requestId',gen_random_uuid(),'id',b.id,'revision',b.revision,'scope','occurrence','date',p->>'date','start',p->>'start','court',p->>'court','from',jsonb_build_object('date',b.business_date,'start',to_char(b.start_time,'HH24:MI'),'court',b.court)));
  b=public.win_calendar_resolve(actor,b.id::text);normalized=normalized||jsonb_build_object('revision',b.revision);
 end if;
 if p_action='update' then
  b.lesson=b.lesson||jsonb_build_object('pricing',seed);state_=public.win_calendar_price_state(b);
  base_=(state_->>'final')::numeric;
  if base_<public.win_calendar_paid(b.id) then raise exception 'PRICE_BELOW_PAID';end if;
  -- Ordinary operational edits preserve payment pricing and recurring origin metadata.
  if seed->>'mode'='STANDARD' and base_ is distinct from b.expected_amount and length(reason_)<5 then normalized=normalized||jsonb_build_object('priceReason','Ajuste automático de tarifa sobre cobros reales');end if;
  normalized=normalized||jsonb_build_object('lesson',(coalesce(p->'lesson',b.lesson)-'pricing')||jsonb_build_object('pricing',seed)||case when b.lesson ? 'abonoOccurrenceDate' then jsonb_build_object('abonoOccurrenceDate',b.lesson->>'abonoOccurrenceDate') else '{}'::jsonb end,'price',base_);
  if length(btrim(coalesce(p->>'correctionReason',p->>'note','')))<5 then normalized=normalized||jsonb_build_object('correctionReason','Corrección operativa de datos de la actividad');end if;
 else normalized=normalized||jsonb_build_object('price',(seed->>'base')::numeric,'priceMethod','TRANSFER','lesson',(coalesce(p->'lesson','{}')-'pricing')||jsonb_build_object('pricing',seed));end if;
 result_=public.win_calendar_before_stabilization(p_token,p_action,normalized);
 if p_action='abono.create' then
  update public.win_court_abonos set pricing=jsonb_build_object('mode',seed->>'mode')||case when seed->>'mode'='SPECIAL' then seed else '{}'::jsonb end where id=(result_->>'abonoId')::uuid;
  update public.win_court_bookings set lesson=lesson||jsonb_build_object('pricing',seed) where id=(result_->>'id')::uuid returning * into b;
  result_=public.win_calendar_json(b);
  update public.win_calendar_requests set result=result_ where request_id=req;
 end if;
 return result_;
end $$;
revoke all on function public.win_calendar_api(text,text,jsonb),public.win_calendar_price_seed(public.win_court_bookings),public.win_calendar_price_state(public.win_court_bookings,numeric,numeric) from public,anon,authenticated;
grant execute on function public.win_calendar_api(text,text,jsonb),public.win_calendar_price_seed(public.win_court_bookings),public.win_calendar_price_state(public.win_court_bookings,numeric,numeric) to service_role;

-- New occurrences use their own activity-date tariff; series overrides remain authorized.
do $resolve$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_resolve(uuid,text)'::regprocedure) into d;
 if position('series_.pricing' in d)=0 then
  d=replace(d,'dt date;cid uuid;begin','dt date;cid uuid;series_ public.win_court_abonos;seed_ jsonb;begin');
  d=replace(d,'return b;'||E'\nend', 'if b.source_abono_id is not null then
   select * into series_ from public.win_court_abonos where id=b.source_abono_id;
   if series_.pricing ? ''mode'' then
    seed_=case when series_.pricing->>''mode''=''SPECIAL'' then series_.pricing else jsonb_build_object(''version'',1,''mode'',''STANDARD'',''base'',public.win_court_price_(b.business_date,''TRANSFER'',b.duration_min),''cash'',public.win_court_price_(b.business_date,''CASH'',b.duration_min)) end;
    update public.win_court_bookings set lesson=lesson||jsonb_build_object(''pricing'',seed_),expected_amount=(seed_->>''base'')::numeric where id=b.id returning * into b;
   end if;
  end if;return b;'||E'\nend');
  execute d;
 end if;
end $resolve$;

-- Planned occurrences display their own base price, without selecting a payment method.
do $rows$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_rows(date,date)'::regprocedure) into d;
 d=replace(d,'''price'',coalesce(a.agreed_amount,public.win_court_price_(d::date,a.expected_method,a.duration_min))',
 '''price'',case when a.pricing->>''mode''=''STANDARD'' then public.win_court_price_(d::date,''TRANSFER'',a.duration_min) else coalesce(a.agreed_amount,public.win_court_price_(d::date,a.expected_method,a.duration_min)) end');
 execute d;
end $rows$;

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
 with rows as (
  select 'op:'||o.id id,o.created_at registered_at,o.type,o.status,o.note,o.cash,o.transfer,o.refund_cash,o.activity_date,o.start_time,o.duration_min,o.courts,o.participants,
   coalesce(c.name,'') teacher,a.display_name author,owner.display_name responsible,o.shift_id,sh.status shift_status,o.actor_id,
   o.updated_at is not null modified,o.review_note,
   case when o.type in ('GASTO','RETIRO') then -o.cash else o.cash+o.transfer-o.refund_cash end amount,
   (select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'amount',m.amount_signed,'method',m.payment_method)), '[]') from public.win_cash_movements m where m.reference_type='OPERATION' and m.reference_id=o.id::text and m.reversal_of is null) payments
  from public.win_ops_records o left join public.win_cash_shifts sh on sh.id=o.shift_id join win_auth.login_accounts a on a.id=o.actor_id left join win_auth.login_accounts owner on owner.id=sh.opened_by left join public.win_coaches c on c.id=o.teacher_id
  where (o.created_at at time zone 'America/Argentina/Buenos_Aires')::date between start_day and end_day
  union all
  select 'calendar:'||au.id,au.occurred_at,'ACTIVITY_EVENT','ACTIVE',coalesce(au.detail->>'note',''),0,0,0,b.business_date,b.start_time,b.duration_min,
   case when b.court is null then '{}'::text[] else array[b.court] end,null,'',u.display_name,'Actividad sin movimiento de caja',null::uuid,'ACTIVITY',au.actor_id,false,'',0,'[]'::jsonb
  from public.win_cash_audit au join win_auth.login_accounts u on u.id=au.actor_id left join public.win_court_bookings b on b.id::text=au.entity_id
  where au.entity_type='CALENDAR' and (au.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date between start_day and end_day
  union all
  select 'cash:'||m.id,m.occurred_at,m.kind,case when exists(select 1 from public.win_cash_movements rev where rev.reversal_of=m.id) then 'VOID' else 'ACTIVE' end,m.note,
   case when m.payment_method='CASH' then m.amount_signed else 0 end,
   case when m.payment_method='TRANSFER' then m.amount_signed else 0 end,0,null,null,null,'{}',null,'',a.display_name,owner.display_name,m.shift_id,sh.status,m.recorded_by,false,'',m.amount_signed,
   jsonb_build_array(jsonb_build_object('id',m.id,'amount',m.amount_signed,'method',m.payment_method))
  from public.win_cash_movements m join public.win_cash_shifts sh on sh.id=m.shift_id join win_auth.login_accounts a on a.id=m.recorded_by join win_auth.login_accounts owner on owner.id=sh.opened_by
  where m.reference_type is distinct from 'OPERATION' and m.reversal_of is null and (m.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date between start_day and end_day
 ), enriched as(
 select rows.*,coalesce(nullif(op.category,''),case when origin.kind='CLASE' or rows.type in('CLASE','RENDICION') then 'Academia' when origin.id is not null or rows.type in('RESERVA','ABONO') then 'Canchas' when rows.type='TIENDA' then 'Tienda' when rows.type='GASTO' then 'Gastos' when rows.type='RETIRO' then 'Retiros' when rows.type='ACTIVITY_EVENT' then 'Agenda' else 'Otros ingresos' end) category_label,
 origin.id calendar_origin,origin.business_date calendar_date,coalesce(origin.customer_name,origin.holder,'') customer_name,
 coalesce(rows.activity_date,origin.business_date) activity_day,coalesce(rows.start_time,origin.start_time) activity_start,
 case when rows.type='SALE' and origin.id is not null then case when origin.source_abono_id is not null then 'Cobro de abono' else 'Cobro de reserva' end
 when rows.type='ACTIVITY_EVENT' then 'Cambio de agenda' when rows.type='CLASE' then 'Clase dictada' when rows.type='RENDICION' then 'Rendición de profesor'
 when rows.type='RESERVA' then 'Partido jugado' when rows.type='ABONO' then 'Abono jugado' when rows.type='GASTO' then 'Gasto' when rows.type='RETIRO' then 'Retiro' when rows.type='TIENDA' then 'Venta de tienda' when rows.type='OTRO' then 'Otro ingreso' else initcap(replace(rows.type,'_',' ')) end movement_label,
 case when rows.cash<>0 and rows.transfer<>0 then 'Mixto' when rows.cash<>0 then 'Efectivo' when rows.transfer<>0 then 'Transferencia' else 'Sin movimiento de dinero' end method_label
 from rows
 left join public.win_ops_records op on rows.id='op:'||op.id::text
 left join lateral(
  select cb.* from public.win_court_bookings cb where cb.id::text=case
   when rows.id like 'op:%' then op.booking_id::text
   when rows.id like 'cash:%' then (select cp.booking_id::text from public.win_cash_movements mm join public.win_court_payments cp on cp.id::text=mm.reference_id where mm.id::text=substr(rows.id,6) and mm.reference_type='COURT_PAYMENT')
   when rows.id like 'calendar:%' then (select au.entity_id from public.win_cash_audit au where au.id::text=substr(rows.id,10)) end
 )origin on true
 ), filtered as (
 select * from enriched where (coalesce(p->>'type','ALL')='ALL' or type=p->>'type')
  and (coalesce(p->>'method','ALL')='ALL' or (p->>'method'='CASH' and cash<>0) or (p->>'method'='TRANSFER' and transfer<>0))
  and (coalesce(p->>'search','')='' or concat_ws(' ',note,teacher,author,responsible,type,category_label,customer_name,movement_label) ilike '%'||(p->>'search')||'%')
  and (coalesce(p->>'shiftId','')='' or shift_id::text=p->>'shiftId')
  and (coalesce(p->>'category','ALL')='ALL' or category_label=p->>'category')
  and (coalesce(p->>'responsible','ALL')='ALL' or actor_id::text=p->>'responsible')
  and (coalesce((p->>'includeActivity')::boolean,true) or type<>'ACTIVITY_EVENT')
 ), paged as(select * from filtered order by registered_at desc,id desc limit 100 offset offset_rows)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('calendarId',origin.id,'calendarDate',origin.business_date) order by registered_at desc,x.id desc)
  from paged x left join lateral(select cb.id,cb.business_date from public.win_court_bookings cb where cb.id::text=case
   when x.id like 'op:%' then (select oo.booking_id::text from public.win_ops_records oo where oo.id::text=substr(x.id,4))
   when x.id like 'cash:%' then (select cp.booking_id::text from public.win_cash_movements mm join public.win_court_payments cp on cp.id::text=mm.reference_id where mm.id::text=substr(x.id,6) and mm.reference_type='COURT_PAYMENT')
   when x.id like 'calendar:%' then (select aa.entity_id from public.win_cash_audit aa where aa.id::text=substr(x.id,10)) end) origin on true),'[]'), 'total',(select count(*) from filtered),'offset',offset_rows,'limit',100,'categories',(select coalesce(jsonb_agg(c),'[]') from(select distinct category_label c from enriched order by c)x),'responsibles',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from(select distinct actor_id id,author name from enriched order by author)x)) into data;
 return data;
end $function$
;

-- Only Administration changes scheduling of activity already recorded as performed.
do $move_permission$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_move(text,jsonb)'::regprocedure) into d;
 if position('ADMIN_ACTIVITY_CORRECTION_REQUIRED' in d)=0 then
  d=replace(d,'b=public.win_calendar_resolve(actor,p->>''id'');before_=public.win_calendar_json(b);',
  'b=public.win_calendar_resolve(actor,p->>''id'');before_=public.win_calendar_json(b);
   if b.performed_at is not null and not exists(select 1 from public.win_pin_session(p_token) where role=''ADMIN'') then raise exception ''ADMIN_ACTIVITY_CORRECTION_REQUIRED'';end if;');
  execute d;
 end if;
end $move_permission$;

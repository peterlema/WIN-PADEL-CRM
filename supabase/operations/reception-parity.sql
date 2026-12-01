-- Native WIN data only. Requests never create money; class approvals reuse existing rules.
create table if not exists public.win_reception_requests(
 id uuid primary key default gen_random_uuid(),request_id uuid not null unique,
 actor_id uuid not null references win_auth.login_accounts(id),
 kind text not null check(kind in('CLASS_CORRECTION','OMITTED_RECEIPT')),
 booking_id uuid references public.win_court_bookings(id),operation_id uuid references public.win_ops_records(id),
 snapshot jsonb,payload jsonb not null,reason text not null check(length(btrim(reason)) between 5 and 400),
 created_at timestamptz not null default now(),status text not null default 'PENDING' check(status in('PENDING','APPROVED','REJECTED')),
 decided_by uuid references win_auth.login_accounts(id),decided_at timestamptz,decision_note text,
 linked_movement_id uuid references public.win_cash_movements(id)
);
create index if not exists win_reception_requests_status_idx on public.win_reception_requests(status,created_at desc);
create unique index if not exists win_reception_class_pending_uq on public.win_reception_requests(coalesce(booking_id,operation_id)) where kind='CLASS_CORRECTION' and status='PENDING';
create unique index if not exists win_reception_omitted_link_uq on public.win_reception_requests(linked_movement_id) where linked_movement_id is not null and status='APPROVED';
alter table public.win_reception_requests enable row level security;
revoke all on public.win_reception_requests from public,anon,authenticated;
grant select,insert,update on public.win_reception_requests to service_role;

create or replace function public.win_reception_api(p_token text,p_action text,p jsonb default '{}') returns jsonb language plpgsql set search_path='' as $$
#variable_conflict use_column
declare actor uuid;role_ text;req uuid;cached public.win_ops_requests;request_ public.win_reception_requests;
 b public.win_court_bookings;o public.win_ops_records;m public.win_cash_movements;teacher uuid;d1 date;d2 date;
 result jsonb;classes_ jsonb;receipts_ jsonb;before_ jsonb;lesson_ jsonb;economics jsonb;patch jsonb;reason text;kind_ text;new_id uuid;paid numeric;
begin
 actor=public.win_ops_actor(p_token);select role into role_ from public.win_pin_session(p_token);
 if p_action='teacher.history' then
  perform public.win_calendar_actor(p_token);
  teacher=nullif(p->>'teacherId','')::uuid;d1=(p->>'start')::date;d2=(p->>'end')::date;
  if teacher is null or not exists(select 1 from public.win_coaches where id=teacher) then raise exception 'COACH_INVALID';end if;
  if d1 is null or d2 is null or d2<d1 or d2>d1+366 then raise exception 'PERIOD_INVALID';end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'bookingId',o.booking_id,'date',o.activity_date,'start',o.start_time,'duration',o.duration_min,'courts',o.courts,'participants',o.participants,'classKind',o.class_kind,'gross',o.gross,'teacherPay',o.teacher_pay,'winNet',o.win_net,'note',o.note,'registeredAt',o.created_at,'author',a.display_name,'lesson',coalesce(b.lesson,jsonb_build_object('classKind',o.class_kind,'participants',o.participants))) order by o.activity_date,o.start_time,o.id),'[]') into classes_
  from public.win_ops_records o join win_auth.login_accounts a on a.id=o.actor_id left join public.win_court_bookings b on b.id=o.booking_id
  where o.teacher_id=teacher and o.type='CLASE' and o.status='ACTIVE' and o.activity_date between d1 and d2;
  select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'activityDate',a.activity_date,'receivedAt',o.created_at,'paymentDate',(o.created_at at time zone 'America/Argentina/Buenos_Aires')::date,'allocated',a.amount,'cash',o.cash,'transfer',o.transfer,'author',u.display_name) order by a.activity_date,o.created_at,o.id),'[]') into receipts_
  from public.win_ops_allocations a join public.win_ops_records o on o.id=a.settlement_id join win_auth.login_accounts u on u.id=o.actor_id
  where a.teacher_id=teacher and o.status='ACTIVE' and a.activity_date between d1 and d2;
  return jsonb_build_object('classes',classes_,'receipts',receipts_,'balance',public.win_ops_balance(teacher));
 elsif p_action='requests' then
  return jsonb_build_object('rows',coalesce((select jsonb_agg((to_jsonb(r)-'snapshot')||jsonb_build_object('author',a.display_name,'decidedBy',d.display_name) order by r.created_at desc)
   from public.win_reception_requests r join win_auth.login_accounts a on a.id=r.actor_id left join win_auth.login_accounts d on d.id=r.decided_by
   where (r.kind<>'CLASS_CORRECTION' or public.win_can_access(actor,'COURTS','VIEW')) and (coalesce(p->>'status','PENDING')='ALL' or r.status=coalesce(p->>'status','PENDING'))),'[]'));
 elsif p_action='request.candidates' then
  if role_<>'ADMIN' then raise exception 'NOT_AUTHORIZED';end if;
  select * into request_ from public.win_reception_requests where id=(p->>'id')::uuid;
  if not found or request_.kind<>'OMITTED_RECEIPT' then raise exception 'RECEPTION_REQUEST_INVALID';end if;
  return jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(x)) from(
   select m.id,m.occurred_at,m.payment_method,m.amount_signed,m.note from public.win_cash_movements m
   where m.amount_signed>0 and (m.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date=(request_.payload->>'receivedDate')::date
    and m.amount_signed=(request_.payload->>'amount')::numeric and m.payment_method=request_.payload->>'method'
    and not exists(select 1 from public.win_cash_movements rev where rev.reversal_of=m.id)
    and not exists(select 1 from public.win_reception_requests r where r.linked_movement_id=m.id and r.status='APPROVED')
   order by m.occurred_at desc limit 100)x),'[]'));
 end if;
 if not public.win_can_access(actor,'CASH','CREATE') then raise exception 'NOT_AUTHORIZED';end if;
 if length(p::text)>32768 then raise exception 'RECEPTION_REQUEST_INVALID';end if;
 req=nullif(p->>'requestId','')::uuid;if req is null then raise exception 'REQUEST_REQUIRED';end if;
 reason=btrim(coalesce(p->>'reason',''));if length(reason) not between 5 and 400 then raise exception 'REASON_REQUIRED';end if;
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 select * into cached from public.win_ops_requests where request_id=req;
 if found then if cached.actor_id<>actor or cached.action<>p_action or cached.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;return cached.result;end if;
 if p_action='request.create' then
  kind_=p->>'kind';patch=coalesce(p->'payload','{}');before_=null;
  if kind_='CLASS_CORRECTION' then
   perform public.win_calendar_actor(p_token);
   if nullif(p->>'bookingId','') is not null then
    select * into b from public.win_court_bookings where id=(p->>'bookingId')::uuid and kind='CLASE' and status='CONFIRMED' for update;
    if not found then raise exception 'BOOKING_NOT_FOUND';end if;before_=to_jsonb(b);
   else
    select * into o from public.win_ops_records where id=(p->>'operationId')::uuid and type='CLASE' and status='ACTIVE' and booking_id is null for update;
    if not found then raise exception 'OPERATION_NOT_FOUND';end if;before_=to_jsonb(o);
    b.business_date=o.activity_date;b.duration_min=o.duration_min;b.teacher_id=o.teacher_id;b.lesson=jsonb_build_object('configuredPct',o.configured_win_pct);
   end if;
   lesson_=coalesce(patch->'lesson','{}');
   lesson_=lesson_||jsonb_build_object('classKind',coalesce(lesson_->>'classKind','TRADICIONAL'));
   if lesson_->>'classKind' is distinct from coalesce(b.lesson->>'classKind',o.class_kind,'TRADICIONAL') then raise exception 'RECEPTION_REQUEST_INVALID';end if;
   lesson_=jsonb_build_object('participants',lesson_->'participants','classKind',lesson_->>'classKind','exception',true,'exceptionReason',reason,
    'gross',case when lesson_->>'classKind'<>'PARTIDO' then public.win_ops_money(lesson_,'gross') end,
    'teacherPay',case when lesson_->>'classKind'<>'PARTIDO' then public.win_ops_money(lesson_,'teacherPay') end,
    'winAmount',case when lesson_->>'classKind'='PARTIDO' then public.win_ops_money(lesson_,'winAmount') end);
   patch=jsonb_build_object('lesson',lesson_);
   if coalesce((lesson_->>'participants')::int,0) not between 1 and 4 then raise exception 'COACH_INVALID';end if;
   b.lesson=b.lesson||lesson_;
   economics=public.win_calendar_economics(b); -- validate before creating the proposal
  elsif kind_='OMITTED_RECEIPT' then
   d1=nullif(patch->>'receivedDate','')::date;paid=public.win_ops_money(patch,'amount');
   if d1 is null or d1>public.win_config_today_() or paid<=0 or coalesce(patch->>'method','') not in('CASH','TRANSFER','CARD') then raise exception 'RECEPTION_REQUEST_INVALID';end if;
   patch=jsonb_build_object('receivedDate',d1,'amount',paid,'method',patch->>'method');
  else raise exception 'RECEPTION_REQUEST_INVALID';end if;
  insert into public.win_reception_requests(request_id,actor_id,kind,booking_id,operation_id,snapshot,payload,reason)
  values(req,actor,kind_,b.id,o.id,before_,patch,reason) returning id into new_id;
  result=jsonb_build_object('id',new_id,'status','PENDING','financialWrites',false);
 elsif p_action='request.decide' then
  if role_<>'ADMIN' then raise exception 'NOT_AUTHORIZED';end if;
  select * into request_ from public.win_reception_requests where id=(p->>'id')::uuid for update;
  if not found or request_.status<>'PENDING' then raise exception 'CORRECTION_NOT_PENDING';end if;
  if coalesce((p->>'approve')::boolean,false) then
   if request_.kind='CLASS_CORRECTION' then
    if request_.booking_id is not null then
     select * into b from public.win_court_bookings where id=request_.booking_id for update;
     if to_jsonb(b) is distinct from request_.snapshot then raise exception 'STALE_REVISION';end if;
     lesson_=b.lesson||(request_.payload->'lesson');
     patch=jsonb_build_object('requestId',req,'id',b.id,'revision',b.revision,'kind','CLASE','date',b.business_date,'court',b.court,'start',b.start_time,'duration',b.duration_min,'name',b.holder,'teacherId',b.teacher_id,'lesson',lesson_,'correctionReason',request_.reason,'note',b.note,'participants',coalesce((select jsonb_agg(jsonb_build_object('customerId',x.customer_id)) from public.win_calendar_participants x where x.booking_id=b.id),'[]'));
     result=public.win_calendar_api(p_token,'update',patch);
    else
     select * into o from public.win_ops_records where id=request_.operation_id for update;
     if to_jsonb(o) is distinct from request_.snapshot then raise exception 'STALE_REVISION';end if;
     b.business_date=o.activity_date;b.duration_min=o.duration_min;b.teacher_id=o.teacher_id;
     b.lesson=(request_.payload->'lesson')||jsonb_build_object('configuredPct',o.configured_win_pct);
     economics=public.win_calendar_economics(b);
     update public.win_ops_records set participants=(b.lesson->>'participants')::int,gross=(economics->>'gross')::numeric,teacher_pay=(economics->>'teacherPay')::numeric,win_net=(economics->>'winNet')::numeric,win_pct=(economics->>'winPct')::numeric,exception_reason=coalesce(b.lesson->>'exceptionReason',''),updated_at=now() where id=o.id;
    end if;
   else
    select * into m from public.win_cash_movements where id=nullif(p->>'movementId','')::uuid and amount_signed>0;
    if not found or m.amount_signed<>(request_.payload->>'amount')::numeric or m.payment_method<>request_.payload->>'method' or (m.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date<>(request_.payload->>'receivedDate')::date or exists(select 1 from public.win_cash_movements rev where rev.reversal_of=m.id) then raise exception 'REAL_RECEIPT_REQUIRED';end if;
   end if;
  end if;
  update public.win_reception_requests set status=case when coalesce((p->>'approve')::boolean,false) then 'APPROVED' else 'REJECTED' end,decided_by=actor,decided_at=now(),decision_note=reason,linked_movement_id=m.id where id=request_.id;
  result=jsonb_build_object('id',request_.id,'status',case when coalesce((p->>'approve')::boolean,false) then 'APPROVED' else 'REJECTED' end,'financialWrites',false);
 else raise exception 'ACTION_INVALID';end if;
 insert into public.win_ops_requests(request_id,actor_id,action,payload,result)values(req,actor,p_action,p,result);
 insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)values(actor,upper(replace(p_action,'.','_')),'RECEPTION_REQUEST',coalesce(new_id,request_.id)::text,p||jsonb_build_object('result',result,'financialWrites',false));
 return result;
end $$;
revoke all on function public.win_reception_api(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.win_reception_api(text,text,jsonb) to service_role;
do $dispatch$declare definition text;begin
 select pg_get_functiondef('public.win_ops_api(text,text,jsonb)'::regprocedure) into definition;
 if position('public.win_reception_api' in definition)=0 then
  definition=replace(definition,E'begin\n',E'begin\n if p_action in(''teacher.history'',''requests'',''request.candidates'',''request.create'',''request.decide'') then return public.win_reception_api(p_token,p_action,p_data);end if;\n');
  if position('public.win_reception_api' in definition)=0 then raise exception 'RECEPTION_DISPATCH_NOT_FOUND';end if;
  execute definition;
 end if;
end $dispatch$;

-- Direct corrections to class activity. Receipts, shifts and allocations stay immutable.
create or replace function public.win_class_correction(p_token text,p_action text,p jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid; req uuid; cached public.win_ops_requests; o public.win_ops_records;
 b public.win_court_bookings; before_ jsonb; lesson_ jsonb; economics jsonb; result_ jsonb;
 revision_ text; reason_ text; balance_ jsonb;
begin
 actor=public.win_ops_actor(p_token);perform public.win_calendar_actor(p_token,'CREATE');
 if not exists(select 1 from public.win_pin_session(p_token) where role in('ADMIN','MANAGER','RECEPTION')) then raise exception 'NOT_AUTHORIZED';end if;
 if p_action not in('class.get','class.quote','class.correct') then raise exception 'ACTION_INVALID';end if;
 if p_action='class.correct' then
  req=nullif(p->>'requestId','')::uuid;if req is null then raise exception 'REQUEST_REQUIRED';end if;
  perform pg_catalog.pg_advisory_xact_lock(438011,2);
  select * into cached from public.win_ops_requests where request_id=req;
  if found then
   if cached.actor_id<>actor or cached.action<>p_action or cached.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;
   return cached.result;
  end if;
 end if;
 select * into o from public.win_ops_records where id=nullif(p->>'operationId','')::uuid and type='CLASE' and status='ACTIVE' for update;
 if not found then raise exception 'OPERATION_NOT_FOUND';end if;
 if o.booking_id is not null then
  select * into b from public.win_court_bookings where id=o.booking_id and kind='CLASE' and status='CONFIRMED' for update;
  if not found then raise exception 'BOOKING_NOT_FOUND';end if;
 else
  b.business_date=o.activity_date;b.duration_min=o.duration_min;b.teacher_id=o.teacher_id;
  b.lesson=jsonb_build_object('participants',o.participants,'classKind',o.class_kind,'configuredPct',o.configured_win_pct,
   'exception',true,'exceptionReason',coalesce(nullif(o.exception_reason,''),'Importes conservados del registro original'),
   'gross',o.gross,'teacherPay',o.teacher_pay,'winAmount',o.win_net);
 end if;
 before_=to_jsonb(o);revision_=md5(jsonb_build_array(before_,case when b.id is not null then to_jsonb(b) end)::text);
 if p_action='class.get' then
  return jsonb_build_object('operationId',o.id,'bookingId',o.booking_id,'revision',revision_,'teacherId',o.teacher_id,
   'teacher',(select name from public.win_coaches where id=o.teacher_id),'date',o.activity_date,'start',o.start_time,
   'duration',o.duration_min,'courts',o.courts,'lesson',b.lesson,'economics',jsonb_build_object('gross',o.gross,'teacherPay',o.teacher_pay,'winNet',o.win_net));
 end if;
 if p->>'revision' is distinct from revision_ then raise exception 'STALE_REVISION';end if;
 reason_=btrim(coalesce(p->>'reason',''));
 if p_action='class.correct' and length(reason_) not between 5 and 400 then raise exception 'REASON_REQUIRED';end if;
 if p_action='class.quote' and length(reason_)<5 then reason_='Vista previa de corrección de clase';end if;
 lesson_=b.lesson||coalesce(p->'lesson','{}');
 -- Correct only attendance count and economics here; schedule edits use Calendar.
 lesson_=b.lesson||jsonb_build_object('participants',lesson_->'participants','exception',coalesce((lesson_->>'exception')::boolean,false),
  'exceptionReason',reason_,'gross',lesson_->'gross','teacherPay',lesson_->'teacherPay','winAmount',lesson_->'winAmount');
 if coalesce((lesson_->>'participants')::int,0) not between 1 and 4 then raise exception 'PARTICIPANTS_REQUIRED';end if;
 if coalesce((lesson_->>'exception')::boolean,false) then
  perform public.win_ops_money(lesson_,'gross');perform public.win_ops_money(lesson_,'teacherPay');
 end if;
 if lesson_->>'classKind'='PARTIDO' then perform public.win_ops_money(lesson_,'winAmount');end if;
 b.lesson=lesson_;economics=public.win_calendar_economics(b);
 if economics ? 'error' or economics->>'winNet' is null then raise exception 'CLASS_PRICE_MISSING';end if;
 if p_action='class.quote' then return economics;end if;
 balance_=public.win_ops_balance(o.teacher_id);
 if b.id is not null then
  perform public.win_calendar_api(p_token,'update',jsonb_build_object('requestId',req,'id',b.id,'revision',b.revision,
   'kind','CLASE','date',b.business_date,'start',b.start_time,'duration',b.duration_min,'court',b.court,
   'teacherId',b.teacher_id,'name',b.holder,'note',b.note,'lesson',lesson_,'correctionReason',reason_,
   'participants',coalesce((select jsonb_agg(jsonb_build_object('customerId',customer_id)) from public.win_calendar_participants where booking_id=b.id),'[]')));
 else
  update public.win_ops_records set participants=(lesson_->>'participants')::int,gross=(economics->>'gross')::numeric,
   teacher_pay=(economics->>'teacherPay')::numeric,win_net=(economics->>'winNet')::numeric,win_pct=(economics->>'winPct')::numeric,
   exception_reason=reason_,updated_at=clock_timestamp() where id=o.id;
 end if;
 result_=jsonb_build_object('saved',true,'operationId',o.id,'balance',public.win_ops_balance(o.teacher_id),'financialWrites',false);
 insert into public.win_ops_requests(request_id,actor_id,action,payload,result)values(req,actor,p_action,p,result_);
 insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)
 values(actor,'CLASS_CORRECTION','OPERATION',o.id::text,jsonb_build_object('before',before_,
  'after',(select to_jsonb(x) from public.win_ops_records x where id=o.id),'reason',reason_,
  'balanceBefore',balance_,'balanceAfter',result_->'balance','financialWrites',false));
 return result_;
end $$;
revoke all on function public.win_class_correction(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.win_class_correction(text,text,jsonb) to service_role;
do $dispatch$ declare d text;begin
 select pg_get_functiondef('public.win_ops_api(text,text,jsonb)'::regprocedure) into d;
 if position('public.win_class_correction' in d)=0 then
  if position(E'begin\n' in d)=0 then raise exception 'CLASS_CORRECTION_DISPATCH_CHANGED';end if;
  d=replace(d,E'begin\n',E'begin\n if p_action in(''class.get'',''class.quote'',''class.correct'') then return public.win_class_correction(p_token,p_action,p_data);end if;\n');
  execute d;
 end if;
end $dispatch$;

-- Correct activity metadata only; payment dates, cash shifts and receipts are immutable here.
do $patch$
declare d text;
begin
 select pg_get_functiondef('public.win_calendar_api(text,text,jsonb)'::regprocedure) into d;
 if position('correctionReason' in d)=0 then
  if position('if p_action<>''update'' and public.win_courts_starts_at_(dt,st)+make_interval(mins=>dur)<now() and role_<>''ADMIN'' then raise exception ''BOOKING_IN_PAST'';end if;' in d)=0 or position('if b.performed_at is not null and (dt<>b.business_date or st<>b.start_time or dur<>b.duration_min or p->>''court''<>b.court or teacher is distinct from b.teacher_id) then raise exception ''PERFORMED_SLOT_FIXED'';end if;' in d)=0 then raise exception 'PAST_API_BASE_CHANGED';end if;
  d=replace(d,'if p_action<>''update'' and public.win_courts_starts_at_(dt,st)+make_interval(mins=>dur)<now() and role_<>''ADMIN'' then raise exception ''BOOKING_IN_PAST'';end if;','if p_action<>''update'' and public.win_courts_starts_at_(dt,st)+make_interval(mins=>dur)<now() and role_<>''ADMIN'' and not (p_action=''create'' and kind_ in(''RESERVA'',''CLASE'') and role_ in(''RECEPTION'',''MANAGER'')) then raise exception ''BOOKING_IN_PAST'';end if;
  if public.win_courts_starts_at_(dt,st)+make_interval(mins=>dur)<now() and length(btrim(coalesce(p->>''correctionReason'',p->>''note'','''')))<5 then raise exception ''REASON_REQUIRED'';end if;');
  d=replace(d,'if b.performed_at is not null and (dt<>b.business_date or st<>b.start_time or dur<>b.duration_min or p->>''court''<>b.court or teacher is distinct from b.teacher_id) then raise exception ''PERFORMED_SLOT_FIXED'';end if;','if b.performed_at is not null and public.win_courts_starts_at_(dt,st)+make_interval(mins=>dur)>now() then raise exception ''ACTIVITY_NOT_FINISHED'';end if;
   if b.performed_at is not null and length(btrim(coalesce(p->>''correctionReason'',p->>''note'','''')))<5 then raise exception ''REASON_REQUIRED'';end if;');
  d=replace(d,'''priceReason'',p->>''priceReason''','''priceReason'',p->>''priceReason'',''correctionReason'',p->>''correctionReason''');
  execute d;
 end if;
 select pg_get_functiondef('public.win_calendar_perform(uuid,public.win_court_bookings)'::regprocedure) into d;
 if position('activity_date=b.business_date,start_time=b.start_time' in d)=0 then
  if position('update public.win_ops_records set booking_id=b.id,participants=' in d)=0 then raise exception 'PAST_PERFORM_BASE_CHANGED';end if;
  d=replace(d,'update public.win_ops_records set booking_id=b.id,participants=','update public.win_ops_records set activity_date=b.business_date,start_time=b.start_time,duration_min=b.duration_min,courts=array[b.court],teacher_id=b.teacher_id,class_kind=b.lesson->>''classKind'',booking_id=b.id,participants=');
  d=replace(d,'where id=op.id;', 'where id=op.id;
  update public.win_ops_resources set court=b.court,starts_at=b.starts_at,ends_at=b.ends_at where operation_id=op.id and active;');
  execute d;
 end if;
end $patch$;

-- Reception attests that an already-started class was taught, independently of cash.
do $confirm$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_api(text,text,jsonb)'::regprocedure) into d;
 d=replace(d,'if b.kind not in(''RESERVA'',''CLASE'') or b.ends_at>now() then raise exception ''ACTIVITY_NOT_FINISHED'';end if;',
 'if b.kind not in(''RESERVA'',''CLASE'') or (case when b.kind=''CLASE'' then b.starts_at else b.ends_at end)>now() then raise exception ''ACTIVITY_NOT_FINISHED'';end if;');
 execute d;
end $confirm$;

-- Preserve the mandatory correction reason when an existing review is approved.
do $review$ declare d text;begin
 select pg_get_functiondef('public.win_reception_api(text,text,jsonb)'::regprocedure) into d;
 d=replace(d,'''lesson'',lesson_,''note'',b.note,''participants''','''lesson'',lesson_,''correctionReason'',request_.reason,''note'',b.note,''participants''');
 execute d;
end $review$;

-- A confirmation records actual activity once its scheduled start has been reached.
do $start$ declare d text;old_ text:='(case when b.kind=''CLASE'' then b.starts_at else b.ends_at end)>now()';begin
 select pg_get_functiondef('public.win_calendar_api(text,text,jsonb)'::regprocedure) into d;
 if position(old_ in d)>0 then
  d=replace(d,old_,'b.starts_at>now()');execute d;
 elsif position('if b.kind not in(''RESERVA'',''CLASE'') or b.starts_at>now()' in d)=0 then
  raise exception 'CONFIRM_START_BASE_CHANGED';
 end if;
end $start$;

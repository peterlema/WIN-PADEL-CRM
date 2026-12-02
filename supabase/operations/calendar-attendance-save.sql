-- Attendance changes are explicit, revision-checked and audited. No cash writes.
create or replace function public.win_calendar_attendance_save(p_token text,p jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid; req uuid; prior public.win_calendar_requests; b public.win_court_bookings;
 before_ jsonb; result_ jsonb; desired text; op public.win_ops_records; operations_ jsonb:='[]';
begin
 actor=public.win_calendar_actor(p_token,'CREATE');req=nullif(p->>'requestId','')::uuid;
 if req is null then raise exception 'REQUEST_REQUIRED';end if;
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 select * into prior from public.win_calendar_requests where request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>'attendance.save' or prior.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;
  return prior.result;
 end if;
 desired=p->>'status';
 if desired is null or desired not in('SCHEDULED','PERFORMED') then raise exception 'ATTENDANCE_INVALID';end if;
 b=public.win_calendar_resolve(actor,p->>'id');
 if b.status<>'CONFIRMED' or b.kind not in('CLASE','RESERVA') then raise exception 'BOOKING_NOT_FOUND';end if;
 if coalesce((p->>'revision')::int,-1)<>b.revision then raise exception 'STALE_REVISION';end if;
 before_=public.win_calendar_json(b);
 if desired is distinct from before_->>'status' then
  if desired='PERFORMED' then
   -- Reuse tariff, actual-start, resource and activity accounting rules.
   result_=public.win_calendar_api(p_token,'confirm',jsonb_build_object('requestId',gen_random_uuid(),'id',b.id));
   select * into b from public.win_court_bookings where id=b.id;
  else
   for op in select * from public.win_ops_records where status='ACTIVE' and played and
    (booking_id=b.id or (abono_id=b.source_abono_id and activity_date=coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date))) for update loop
    -- Legacy combined money/activity records need their existing financial workflow.
    -- Pure activity records can be corrected even after the reception shift closed.
    if op.cash<>0 or op.transfer<>0 or op.refund_cash<>0 or exists(select 1 from public.win_cash_movements m where m.reference_type='OPERATION' and m.reference_id=op.id::text) then
     raise exception 'ACTIVITY_FINANCIAL_REVIEW';
    end if;
    operations_=operations_||jsonb_build_array(to_jsonb(op));
    update public.win_ops_records set status='VOID',review_note='Marca de realizada corregida desde Calendario',updated_at=now() where id=op.id;
    update public.win_ops_resources set active=false where operation_id=op.id;
   end loop;
   update public.win_court_bookings set performed_at=null,performed_by=null,revision=revision+1 where id=b.id returning * into b;
  end if;
 end if;
 result_=public.win_calendar_json(b);
 insert into public.win_calendar_requests values(req,actor,'attendance.save',p,result_,now());
 insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)
 values(actor,'CALENDAR_ATTENDANCE_SAVE','CALENDAR',b.id::text,jsonb_build_object('before',before_,'after',result_,'previousOperations',operations_,'reason',case when desired='PERFORMED' then 'Actividad marcada como realizada al guardar' else 'Corrección de marca de realizada al guardar' end,'financialWrites',false));
 return result_;
end $$;
revoke all on function public.win_calendar_attendance_save(text,jsonb) from public,anon,authenticated;
grant execute on function public.win_calendar_attendance_save(text,jsonb) to service_role;

do $dispatch$ declare d text; anchor_ text;begin
 select pg_get_functiondef('public.win_calendar_api(text,text,jsonb)'::regprocedure) into d;
 if position('public.win_calendar_attendance_save' in d)=0 then
  anchor_='actor=public.win_calendar_actor(p_token);';
  if position(anchor_ in d)=0 then raise exception 'ATTENDANCE_API_BASE_CHANGED';end if;
  d=replace(d,anchor_,'if p_action=''attendance.save'' then return public.win_calendar_attendance_save(p_token,p);end if; '||anchor_);
  execute d;
 end if;
end $dispatch$;

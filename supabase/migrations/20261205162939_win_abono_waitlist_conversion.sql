-- La conversión vincula una ficha de interés con la reserva que efectivamente generó.
-- Los registros anteriores conservan sus campos y estados.
alter table public.win_calendar_waitlist
 add column converted_booking_id uuid references public.win_court_bookings(id),
 add column converted_at timestamptz,
 add column converted_by uuid references win_auth.login_accounts(id),
 add constraint win_waitlist_conversion_complete check (
  (converted_booking_id is null and converted_at is null and converted_by is null)
  or (converted_booking_id is not null and converted_at is not null and converted_by is not null
   and ((status='CLOSED' and abono_id is null) or (status='AGREED' and abono_id is not null)))
 );

create index win_waitlist_converted_booking_idx on public.win_calendar_waitlist(converted_booking_id)
 where converted_booking_id is not null;
create index win_waitlist_converted_actor_idx on public.win_calendar_waitlist(converted_by)
 where converted_by is not null;

-- Keep the existing per-slot uniqueness. General interests can have different
-- preferences, but the same customer cannot register the same active request twice.
create function public.win_waitlist_general_duplicate_guard() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.slot_weekday is not null or new.status not in('PENDING','CONTACTED','OFFERED','ACCEPTED') then return new;end if;
 if tg_op='UPDATE' then
  if old.slot_weekday is null and old.status in('PENDING','CONTACTED','OFFERED','ACCEPTED')
   and old.customer_id=new.customer_id and old.weekdays=new.weekdays and old.windows=new.windows
   and old.duration_min=new.duration_min and old.court is not distinct from new.court then return new;end if;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 if exists(select 1 from public.win_calendar_waitlist w
  where w.id<>new.id and w.slot_weekday is null and w.status in('PENDING','CONTACTED','OFFERED','ACCEPTED')
   and w.customer_id=new.customer_id and w.duration_min=new.duration_min and w.court is not distinct from new.court
   and w.weekdays @> new.weekdays and new.weekdays @> w.weekdays
   and w.windows @> new.windows and new.windows @> w.windows) then
  raise exception 'WAITLIST_DUPLICATE';
 end if;
 return new;
end $$;
revoke execute on function public.win_waitlist_general_duplicate_guard() from public,anon,authenticated;
grant execute on function public.win_waitlist_general_duplicate_guard() to service_role;
create trigger win_waitlist_general_duplicate_guard before insert or update on public.win_calendar_waitlist
 for each row execute function public.win_waitlist_general_duplicate_guard();

create or replace function public.win_abono_slot_interests_(wd int,ct text,st time,dur int)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(w)||jsonb_build_object(
  'name',c.name,'phone',c.phone,'author',creator.display_name,'convertedByName',converter.display_name
 ) order by w.queue_order,w.id),'[]')
 from public.win_calendar_waitlist w
 join public.win_customers c on c.id=w.customer_id
 join win_auth.login_accounts creator on creator.id=w.created_by
 left join win_auth.login_accounts converter on converter.id=w.converted_by
 where w.slot_weekday=wd and w.court=ct and w.slot_start=st and w.duration_min=dur
$$;

create function public.win_abono_waitlist_match_(w public.win_calendar_waitlist,s public.win_court_abonos)
returns boolean language sql stable security invoker set search_path='' as $$
 select s.weekday=any(w.weekdays) and (w.court is null or w.court=s.court) and w.duration_min<=s.duration_min
  and exists(select 1 from jsonb_array_elements(w.windows) x
   where public.win_abono_minutes_((x->>'from')::time)<=public.win_abono_minutes_(s.start_time)
    and public.win_abono_minutes_((x->>'to')::time)>=public.win_abono_minutes_(s.start_time)+w.duration_min)
$$;

alter function public.win_abono_desk_api(text,text,jsonb) rename to win_abono_desk_before_waitlist_conversion;
create function public.win_abono_desk_api(p_token text,p_action text,p jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 actor_ uuid;
 request_ uuid;
 date_ date;
 court_ text;
 start_ time;
 weekday_ integer;
 kind_ text;
 note_ text;
 prior_ public.win_calendar_requests;
 waiting_ public.win_calendar_waitlist;
 converted_ public.win_calendar_waitlist;
 opportunity_ public.win_calendar_opportunities;
 released_ public.win_court_abonos;
 booking_ jsonb;
 result_ jsonb;
begin
 if p_action is null or p_action not in('interest.general','interest.convert') then
  return public.win_abono_desk_before_waitlist_conversion(p_token,p_action,p);
 end if;

 perform public.win_calendar_actor(p_token);
 if not exists(select 1 from public.win_pin_session(p_token) where role in('ADMIN','MANAGER','RECEPTION')) then
  raise exception 'NOT_AUTHORIZED';
 end if;
 if p_action='interest.general' then
  result_=public.win_calendar_api(p_token,'waitlist','{}');
  return result_||jsonb_build_object('opportunities',coalesce((select jsonb_agg(to_jsonb(o)||jsonb_build_object(
   'name',c.name,'phone',c.phone,'court',s.court,'weekday',s.weekday,'start',s.start_time,'duration',w.duration_min
  ) order by o.available_from,o.created_at,o.id)
   from public.win_calendar_opportunities o
   join public.win_calendar_waitlist w on w.id=o.waitlist_id and w.slot_weekday is null
   join public.win_customers c on c.id=w.customer_id
   join public.win_court_abonos s on s.id=o.abono_id
   where w.status in('PENDING','CONTACTED','OFFERED','ACCEPTED') and public.win_abono_waitlist_match_(w,s)
  ),'[]'));
 end if;

 actor_=public.win_calendar_actor(p_token,'CREATE');
 request_=nullif(p->>'requestId','')::uuid;
 if request_ is null then raise exception 'REQUEST_REQUIRED';end if;

 -- La API de Calendario y los cambios de seguimiento usan el mismo bloqueo.
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 select * into prior_ from public.win_calendar_requests where request_id=request_;
 if found then
  if prior_.actor_id<>actor_ or prior_.action<>'abonoDesk.interest.convert' or prior_.payload is distinct from p then
   raise exception 'REQUEST_ID_REUSED';
  end if;
  return prior_.result;
 end if;

 select * into waiting_ from public.win_calendar_waitlist
 where id=nullif(p->>'id','')::uuid for update;
 if not found or waiting_.status<>'ACCEPTED' or waiting_.converted_booking_id is not null then
  raise exception 'WAITLIST_INVALID';
 end if;

 date_=nullif(p->>'date','')::date;
 kind_=p->>'kind';
 note_=btrim(coalesce(p->>'note',''));
 if date_ is null or kind_ is null or kind_ not in('RESERVA','ABONO') then
  raise exception 'WAITLIST_INVALID';
 end if;
 if length(note_)>400 then raise exception 'NOTE_TOO_LONG';end if;

 if waiting_.slot_weekday is null then
  select * into opportunity_ from public.win_calendar_opportunities
  where id=nullif(p->>'opportunityId','')::uuid and waitlist_id=waiting_.id;
  if not found or date_<opportunity_.available_from then raise exception 'WAITLIST_INVALID';end if;
  select * into released_ from public.win_court_abonos where id=opportunity_.abono_id;
  if not found or not public.win_abono_waitlist_match_(waiting_,released_) then raise exception 'WAITLIST_INVALID';end if;
  court_=released_.court;start_=released_.start_time;weekday_=released_.weekday;
 else
  court_=waiting_.court;start_=waiting_.slot_start;weekday_=waiting_.slot_weekday;
 end if;
 if extract(isodow from date_)::int<>weekday_ or public.win_courts_starts_at_(date_,start_)<=now() then
  raise exception 'WAITLIST_INVALID';
 end if;

 -- Calendario vuelve a comprobar el hueco y, para abonos, las fechas futuras.
 -- El cliente y el turno salen de la ficha aceptada. La conversión no cobra.
 booking_=public.win_calendar_api(p_token,case when kind_='ABONO' then 'abono.create' else 'create' end,
  jsonb_build_object('requestId',gen_random_uuid(),'kind','RESERVA','date',date_,'court',court_,
   'start',to_char(start_,'HH24:MI'),'duration',waiting_.duration_min,
   'customerId',waiting_.customer_id,'pricePolicy','STANDARD','note',note_));

 update public.win_calendar_waitlist set
  status=case when kind_='ABONO' then 'AGREED' else 'CLOSED' end,
  abono_id=nullif(booking_->>'abonoId','')::uuid,
  converted_booking_id=(booking_->>'id')::uuid,converted_at=clock_timestamp(),converted_by=actor_,updated_at=clock_timestamp()
 where id=waiting_.id returning * into converted_;

 result_=jsonb_build_object('booking',booking_,'interestId',converted_.id,'status',converted_.status);
 insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)
 values(actor_,'CALENDAR_ABONO_DESK_INTEREST_CONVERT','CALENDAR',converted_.converted_booking_id::text,
  jsonb_build_object('abonoId',coalesce(waiting_.slot_abono_id,opportunity_.abono_id),'bookingId',converted_.converted_booking_id,
   'opportunityId',opportunity_.id,'kind',kind_,'before',to_jsonb(waiting_),'after',to_jsonb(converted_),'note',note_));
 insert into public.win_calendar_requests(request_id,actor_id,action,payload,result)
 values(request_,actor_,'abonoDesk.interest.convert',p,result_);
 return result_;
end $$;

revoke execute on function public.win_abono_desk_api(text,text,jsonb),
 public.win_abono_desk_before_waitlist_conversion(text,text,jsonb),
 public.win_abono_slot_interests_(int,text,time,int),
 public.win_abono_waitlist_match_(public.win_calendar_waitlist,public.win_court_abonos) from public,anon,authenticated;
grant execute on function public.win_abono_desk_api(text,text,jsonb),
 public.win_abono_desk_before_waitlist_conversion(text,text,jsonb),
 public.win_abono_slot_interests_(int,text,time,int),
 public.win_abono_waitlist_match_(public.win_calendar_waitlist,public.win_court_abonos) to service_role;

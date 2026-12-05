-- Effective weekly occupancy, without deleting or repairing historical series.
-- NULL last day means indefinite; search is bounded by stored exceptions, not a horizon.
create or replace function public.win_calendar_slot_conflict_(
 court_ text, first_ date, last_ date, weekday_ integer, start_ time, duration_ integer,
 own_series_ uuid default null, own_booking_ uuid default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare s public.win_court_abonos; b public.win_court_bookings; f public.win_fixed_classes; dt date; until_ date;
 best_ jsonb; best_date_ date; tm integer:=public.win_abono_minutes_(start_);
begin
 if last_ is not null and last_<first_ then return null;end if;
 for b in select * from public.win_court_bookings x
  where x.status='CONFIRMED' and x.id is distinct from own_booking_
   and (own_series_ is null or own_booking_ is not null or x.source_abono_id is distinct from own_series_)
   and x.court=court_ and x.business_date>=first_ and (last_ is null or x.business_date<=last_)
   and extract(isodow from x.business_date)::int=weekday_
   and public.win_abono_minutes_(x.start_time)<tm+duration_
   and tm<public.win_abono_minutes_(x.start_time)+x.duration_min
   and not exists(select 1 from public.win_court_abono_skips sk where sk.abono_id=own_series_ and sk.skip_date=x.business_date)
  order by x.business_date,x.start_time,x.id limit 1 loop
  best_date_=b.business_date;
  best_=jsonb_build_object('source','BOOKING','id',b.id,'kind',case when b.source_abono_id is not null then 'ABONO' else b.kind end,
   'name',b.holder,'date',b.business_date,'court',b.court,'start',to_char(b.start_time,'HH24:MI'),
   'end',to_char(b.start_time+make_interval(mins=>b.duration_min),'HH24:MI'));
 end loop;
 for s in select * from public.win_court_abonos x
  where x.id is distinct from own_series_ and x.court=court_ and x.weekday=weekday_
   and (x.ends_on is null or x.ends_on>=x.starts_on)
   and (x.ends_on is null or x.ends_on>=first_) and (last_ is null or x.starts_on<=last_)
   and public.win_abono_minutes_(x.start_time)<tm+duration_
   and tm<public.win_abono_minutes_(x.start_time)+x.duration_min order by x.id loop
  dt=greatest(first_,s.starts_on);
  dt=dt+(weekday_-extract(isodow from dt)::int+7)%7;
  until_=least(coalesce(last_,'infinity'::date),coalesce(s.ends_on,'infinity'::date));
  while dt<=until_ and (best_date_ is null or dt<best_date_) loop
   if not exists(select 1 from public.win_court_abono_skips sk where sk.abono_id in(s.id,own_series_) and sk.skip_date=dt)
    -- A materialized occurrence replaces the virtual slot, including cancellation,
    -- moves, duration changes and the original date retained by drag and drop.
    and not exists(select 1 from public.win_court_bookings x where x.source_abono_id=s.id
     and coalesce((x.lesson->>'abonoOccurrenceDate')::date,x.business_date)=dt) then
    best_date_=dt;
    best_=jsonb_build_object('source','SERIES','id',s.id,'kind','ABONO','name',s.customer_name,'date',dt,'court',s.court,
     'start',to_char(s.start_time,'HH24:MI'),'end',to_char(s.start_time+make_interval(mins=>s.duration_min),'HH24:MI'));
    exit;
   end if;
   dt=dt+7;
  end loop;
 end loop;
 -- Read fixed classes only to describe court occupancy; their own validation,
 -- teachers, rosters, billing and guard functions remain unchanged.
 for f in select * from public.win_fixed_classes x
  where x.template->>'court'=court_ and extract(isodow from x.starts_on)::int=weekday_
   and (x.ends_on is null or x.ends_on>=x.starts_on)
   and (x.ends_on is null or x.ends_on>=first_) and (last_ is null or x.starts_on<=last_)
   and public.win_abono_minutes_((x.template->>'start')::time)<tm+duration_
   and tm<public.win_abono_minutes_((x.template->>'start')::time)+(x.template->>'duration')::int order by x.id loop
  dt=greatest(first_,f.starts_on);
  dt=dt+(weekday_-extract(isodow from dt)::int+7)%7;
  until_=least(coalesce(last_,'infinity'::date),coalesce(f.ends_on,'infinity'::date));
  while dt<=until_ and (best_date_ is null or dt<best_date_) loop
   if not exists(select 1 from public.win_court_abono_skips sk where sk.abono_id=own_series_ and sk.skip_date=dt)
    and not exists(select 1 from public.win_court_bookings x where x.lesson->>'fixedSeriesId'=f.id::text
     and coalesce(x.lesson->>'fixedSeriesDate',x.business_date::text)=dt::text) then
    best_date_=dt;
    best_=jsonb_build_object('source','FIXED_CLASS','id',f.id,'kind','CLASE','name',coalesce(nullif(f.template->>'name',''),'Clase fija'),
     'date',dt,'court',court_,'start',to_char((f.template->>'start')::time,'HH24:MI'),
     'end',to_char((f.template->>'start')::time+make_interval(mins=>(f.template->>'duration')::int),'HH24:MI'));
    exit;
   end if;
   dt=dt+7;
  end loop;
 end loop;
 return best_;
end $$;
revoke all on function public.win_calendar_slot_conflict_(text,date,date,integer,time,integer,uuid,uuid) from public,anon,authenticated;
grant execute on function public.win_calendar_slot_conflict_(text,date,date,integer,time,integer,uuid,uuid) to service_role;

create or replace function public.win_calendar_series_guard() returns trigger language plpgsql set search_path='' as $$
declare conflict_ jsonb;
begin
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 if new.ends_on is not null and new.ends_on<new.starts_on then return new;end if;
 conflict_=public.win_calendar_slot_conflict_(new.court,new.starts_on,new.ends_on,new.weekday,new.start_time,new.duration_min,new.id);
 if conflict_ is not null then raise exception 'ABONO_CONFLICT' using detail=conflict_::text;end if;
 return new;
end $$;

-- Keep the existing dispatcher, permissions, idempotency and financial operations.
-- Remove ONLY its obsolete abono precheck: the insert's guard is authoritative
-- and shares the same transaction lock with all calendar writers.
do $patch$
declare d text; before_ text; start_ integer; finish_ integer;
begin
 select pg_get_functiondef('public.win_calendar_before_stabilization(text,text,jsonb)'::regprocedure) into d;
 if position('-- Effective abono conflicts are checked by win_calendar_series_guard.' in d)>0 then return;end if;
 start_=strpos(d,'   -- La misma cancha queda reservada todas las semanas, sin inventar una fecha de fin.');
 finish_=strpos(d,'   insert into public.win_court_abonos(request_id,court,weekday,start_time,duration_min,customer_name,customer_whatsapp,expected_method,starts_on,note,created_by,customer_id,agreed_amount,calendar_managed)');
 if start_=0 or finish_<=start_ then raise exception 'ABONO_CONFLICT_PATCH_MISMATCH';end if;
 before_=substring(d from start_ for finish_-start_);
 if strpos(before_,'ABONO_CONFLICT')=0 then raise exception 'ABONO_CONFLICT_PATCH_MISMATCH';end if;
 execute replace(d,before_,'   -- Effective abono conflicts are checked by win_calendar_series_guard.'||chr(10));
end $patch$;

-- Reservations get a concrete conflict before the exclusion constraint fires.
-- Other activity types retain their existing guards unchanged.
do $patch$
declare d text; marker_ text:=' if new.status<>''CONFIRMED'' then return new;end if;';
begin
 select pg_get_functiondef('public.win_calendar_booking_guard()'::regprocedure) into d;
 if strpos(d,'-- Reservation conflict detail.')>0 then return;end if;
 if strpos(d,marker_)=0 then raise exception 'BOOKING_CONFLICT_PATCH_MISMATCH';end if;
 if strpos(d,'if exists(select 1 from public.win_court_abonos a where')=0 then raise exception 'BOOKING_CONFLICT_PATCH_MISMATCH';end if;
 d=replace(d,'if exists(select 1 from public.win_court_abonos a where','if new.kind<>''RESERVA'' and exists(select 1 from public.win_court_abonos a where');
 execute replace(d,marker_,marker_||$body$
 -- Reservation conflict detail.
 if new.kind='RESERVA' then
  declare conflict_ jsonb;begin
   conflict_=public.win_calendar_slot_conflict_(new.court,new.business_date,new.business_date,extract(isodow from new.business_date)::int,new.start_time,new.duration_min,new.source_abono_id,new.id);
   if conflict_ is not null then
    if conflict_->>'source'='SERIES' then raise exception 'ABONO_CONFLICT' using detail=conflict_::text;
    else raise exception 'COURT_TAKEN' using detail=conflict_::text;end if;
   end if;
  end;
 end if;
 $body$);
end $patch$;

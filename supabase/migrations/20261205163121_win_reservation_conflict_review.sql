-- A cancelled fixed-class occurrence is already handled by the effective
-- Calendar guard from PR #43. The old abono trigger only compared date ranges.
drop trigger if exists win_fixed_class_guard on public.win_court_abonos;

-- A skip removes a virtual occurrence. It must not hide a confirmed activity
-- when the operation is changing an individual booking.
do $availability$
declare
 definition_ text:=pg_get_functiondef('public.win_calendar_slot_conflict_(text,date,date,integer,time,integer,uuid,uuid)'::regprocedure);
 check_ text:='and not exists(select 1 from public.win_court_abono_skips sk where sk.abono_id=own_series_ and sk.skip_date=x.business_date)';
 weekly_ text:='sk.abono_id in(s.id,own_series_)';
 class_ text:='if not exists(select 1 from public.win_court_abono_skips sk where sk.abono_id=own_series_ and sk.skip_date=dt)';
begin
 if strpos(definition_,check_)=0 or strpos(definition_,weekly_)=0 or strpos(definition_,class_)=0 then
  raise exception 'RESERVATION_AVAILABILITY_BASE_CHANGED';
 end if;
 definition_=replace(definition_,check_,'and (own_booking_ is not null or not exists(select 1 from public.win_court_abono_skips sk where sk.abono_id=own_series_ and sk.skip_date=x.business_date))');
 definition_=replace(definition_,weekly_,'(sk.abono_id=s.id or (own_booking_ is null and sk.abono_id=own_series_))');
 execute replace(definition_,class_,'if (own_booking_ is not null or not exists(select 1 from public.win_court_abono_skips sk where sk.abono_id=own_series_ and sk.skip_date=dt))');
end $availability$;

-- Moving an occurrence onto a different week of its own abono has a separate
-- check. Keep that check and return the same conflict detail as the main guard.
do $move$
declare
 definition_ text:=pg_get_functiondef('public.win_calendar_move(text,jsonb)'::regprocedure);
 before_ text:=$old$
 -- Preserve the commercial occurrence identity even when its actual date changes.
 if b.source_abono_id is not null then
  select * into candidate from public.win_court_bookings where source_abono_id=b.source_abono_id and id<>b.id and business_date=dt and status='CONFIRMED' and tstzrange(starts_at,ends_at,'[)')&&tstzrange(at_,finish_,'[)') limit 1;
  if found then raise exception 'ABONO_CONFLICT';end if;
  if exists(select 1 from public.win_court_abonos a where a.id=b.source_abono_id and dt<>coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date) and a.weekday=extract(isodow from dt) and dt>=a.starts_on and (a.ends_on is null or dt<=a.ends_on) and not exists(select 1 from public.win_court_abono_skips sk where sk.abono_id=a.id and sk.skip_date=dt) and not exists(select 1 from public.win_court_bookings x where x.source_abono_id=a.id and coalesce((x.lesson->>'abonoOccurrenceDate')::date,x.business_date)=dt) and tstzrange(public.win_courts_starts_at_(dt,a.start_time),public.win_courts_starts_at_(dt,a.start_time)+make_interval(mins=>a.duration_min),'[)')&&tstzrange(at_,finish_,'[)')) then raise exception 'ABONO_CONFLICT';end if;
 end if;
$old$;
 after_ text:=$new$
 -- Preserve the commercial occurrence identity even when its actual date changes.
 if b.source_abono_id is not null then
  declare conflict_ jsonb;clash_ boolean;begin
   select * into candidate from public.win_court_bookings
   where source_abono_id=b.source_abono_id and id<>b.id and business_date=dt
   order by starts_at,id limit 1;
   if found then
    clash_=candidate.status='CONFIRMED' and candidate.court=court_
     and tstzrange(candidate.starts_at,candidate.ends_at,'[)')&&tstzrange(at_,finish_,'[)');
    raise exception using message=case when clash_ then 'ABONO_CONFLICT' else 'ABONO_OCCURRENCE_EXISTS' end, detail=jsonb_build_object(
     'source','BOOKING','id',candidate.id,'kind','ABONO','name',candidate.holder,'date',candidate.business_date,
     'court',candidate.court,'start',to_char(candidate.start_time,'HH24:MI'),
     'end',to_char(candidate.start_time+make_interval(mins=>candidate.duration_min),'HH24:MI'))::text;
   end if;
   select jsonb_build_object('source','SERIES','id',a.id,'kind','ABONO','name',a.customer_name,'date',dt,
    'court',a.court,'start',to_char(a.start_time,'HH24:MI'),
    'end',to_char(a.start_time+make_interval(mins=>a.duration_min),'HH24:MI')),
    a.court=court_ and tstzrange(public.win_courts_starts_at_(dt,a.start_time),public.win_courts_starts_at_(dt,a.start_time)+make_interval(mins=>a.duration_min),'[)')&&tstzrange(at_,finish_,'[)')
   into conflict_,clash_ from public.win_court_abonos a
   where a.id=b.source_abono_id and dt<>coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date)
     and a.weekday=extract(isodow from dt) and dt>=a.starts_on and (a.ends_on is null or dt<=a.ends_on)
     and not exists(select 1 from public.win_court_abono_skips sk where sk.abono_id=a.id and sk.skip_date=dt)
     and not exists(select 1 from public.win_court_bookings x where x.source_abono_id=a.id and coalesce((x.lesson->>'abonoOccurrenceDate')::date,x.business_date)=dt);
   if conflict_ is not null then
    raise exception using message=case when clash_ then 'ABONO_CONFLICT' else 'ABONO_OCCURRENCE_EXISTS' end, detail=conflict_::text;
   end if;
  end;
 end if;
$new$;
begin
 if strpos(definition_,before_)=0 then raise exception 'RESERVATION_MOVE_BASE_CHANGED';end if;
 execute replace(definition_,before_,after_);
end $move$;

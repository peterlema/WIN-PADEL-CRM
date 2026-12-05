-- EVT-02: timestamp occupancy; business dates, editions and financial ownership stay unchanged.
-- The only retired validation is the prohibition on ending after midnight.
do $validate$ declare d text;anchor_ text:='or public.win_abono_minutes_((p->>''start'')::time)+(p->>''duration'')::int>1440';begin
 select pg_get_functiondef('public.win_events_validate(jsonb)'::regprocedure) into d;
 if position(anchor_ in d)>0 then execute replace(d,anchor_,'');
 elsif position('>1440' in d)>0 then raise exception 'EVENT_OVERNIGHT_VALIDATE_CHANGED';end if;
end $validate$;

-- Compare two weekly rules without a materialization horizon. Exceptions are finite;
-- each rejected candidate advances one week. Other rule dates may be a neighbour day.
create or replace function public.win_events_rule_overlap(
 first_ date,last_ date,weekday_ int,start_ time,duration_ int,
 other_first date,other_last date,other_weekday int,other_start time,other_duration int,
 other_kind text default null,other_id uuid default null
) returns boolean language plpgsql stable security invoker set search_path='' as $$
declare offset_ int; candidate date; until_ date; other_day date; suppressed boolean;
 left_ int:=public.win_abono_minutes_(start_);right_ int:=public.win_abono_minutes_(other_start);
begin
 if last_<first_ or other_last<other_first then return false;end if;
 for offset_ in -2..2 loop
  if (weekday_-1+offset_+7)%7+1<>other_weekday
   or left_>=right_+offset_*1440+other_duration or right_+offset_*1440>=left_+duration_ then continue;end if;
  candidate=greatest(first_,other_first-offset_);until_=least(last_,other_last-offset_);
  candidate=candidate+(weekday_-extract(isodow from candidate)::int+7)%7;
  while candidate<=until_ loop
   other_day=candidate+offset_;suppressed=false;
   if other_kind='EVENT' then
    suppressed=exists(select 1 from public.win_event_editions where series_id=other_id and source_date=other_day);
   elsif other_kind='ABONO' then
    suppressed=exists(select 1 from public.win_court_abono_skips where abono_id=other_id and skip_date=other_day)
     or exists(select 1 from public.win_court_bookings where source_abono_id=other_id and coalesce((lesson->>'abonoOccurrenceDate')::date,business_date)=other_day);
   elsif other_kind='CLASS' then
    suppressed=exists(select 1 from public.win_court_bookings where lesson->>'fixedSeriesId'=other_id::text and coalesce((lesson->>'fixedSeriesDate')::date,business_date)=other_day);
   end if;
   if not suppressed then return true;end if;
   candidate=candidate+7;
  end loop;
 end loop;
 return false;
end $$;

create or replace function public.win_events_check(p jsonb,dt date,sid uuid default null,source_ date default null,weekly_ boolean default false,until_ date default null)
returns void language plpgsql security invoker set search_path='' as $$
declare st time:=(p->>'start')::time;dur int:=(p->>'duration')::int;
 ct text[]:=array(select jsonb_array_elements_text(p->'courts'));last_ date:=case when weekly_ then coalesce(until_,'infinity'::date) else dt end;
 weekday_ int:=extract(isodow from dt);r record;origin_ date;
begin
 perform public.win_events_validate(p);
 if dt is null or not isfinite(dt) or last_<dt then raise exception 'EVENT_DATA_INVALID';end if;
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 for r in select business_date,start_time,duration_min from public.win_court_bookings where status='CONFIRMED' and court=any(ct) loop
  if public.win_events_rule_overlap(dt,last_,weekday_,st,dur,r.business_date,r.business_date,extract(isodow from r.business_date)::int,r.start_time,r.duration_min) then raise exception 'EVENT_CONFLICT';end if;
 end loop;
 for r in select * from public.win_court_abonos where court=any(ct) and coalesce(ends_on,'infinity'::date)>=starts_on loop
  if public.win_events_rule_overlap(dt,last_,weekday_,st,dur,r.starts_on,coalesce(r.ends_on,'infinity'::date),r.weekday,r.start_time,r.duration_min,'ABONO',r.id) then raise exception 'EVENT_CONFLICT';end if;
 end loop;
 for r in select * from public.win_fixed_classes where template->>'court'=any(ct) and coalesce(ends_on,'infinity'::date)>=starts_on loop
  if public.win_events_rule_overlap(dt,last_,weekday_,st,dur,r.starts_on,coalesce(r.ends_on,'infinity'::date),extract(isodow from r.starts_on)::int,(r.template->>'start')::time,(r.template->>'duration')::int,'CLASS',r.id) then raise exception 'EVENT_CONFLICT';end if;
 end loop;
 for r in select * from public.win_ops_resources where active and court=any(ct) loop
  origin_=(r.starts_at at time zone 'America/Argentina/Buenos_Aires')::date-case when (r.starts_at at time zone 'America/Argentina/Buenos_Aires')::time<time '06:00' then 1 else 0 end;
  if public.win_events_rule_overlap(dt,last_,weekday_,st,dur,origin_,origin_,extract(isodow from origin_)::int,(r.starts_at at time zone 'America/Argentina/Buenos_Aires')::time,(extract(epoch from(r.ends_at-r.starts_at))/60)::int) then raise exception 'EVENT_CONFLICT';end if;
 end loop;
 for r in select * from public.win_event_series where state='ACTIVE' and id is distinct from sid loop
  if array(select jsonb_array_elements_text(r.template->'courts'))&&ct
   and public.win_events_rule_overlap(dt,last_,weekday_,st,dur,r.starts_on,case when r.weekly then coalesce(r.ends_on,'infinity'::date) else r.starts_on end,extract(isodow from r.starts_on)::int,(r.template->>'start')::time,(r.template->>'duration')::int,'EVENT',r.id) then raise exception 'EVENT_CONFLICT';end if;
 end loop;
 for r in select * from public.win_event_editions where state not in('CANCELLED','PAUSED')
  and not(series_id is not distinct from sid and source_date is not distinct from source_)
  and not(weekly_ and series_id is not distinct from sid and date=source_date and extract(isodow from source_date)=weekday_) loop
  if array(select jsonb_array_elements_text(r.data->'courts'))&&ct
   and public.win_events_rule_overlap(dt,last_,weekday_,st,dur,r.date,r.date,extract(isodow from r.date)::int,(r.data->>'start')::time,(r.data->>'duration')::int) then raise exception 'EVENT_CONFLICT';end if;
 end loop;
 -- Existing opening restrictions belong to the commercial origin day.
 if exists(select 1 from public.win_ops_availability a where a.business_date between dt and last_ and (not weekly_ or extract(isodow from a.business_date)=weekday_) and a.court=any(ct)
  and (public.win_courts_starts_at_(a.business_date,st)<a.starts_at or public.win_courts_starts_at_(a.business_date,st)+make_interval(mins=>dur)>a.ends_at)) then raise exception 'OUTSIDE_HOURS';end if;
end $$;

create or replace function public.win_events_external_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare first_ date;last_ date;st time;dur int;ct text;weekday_ int;r record;
begin
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 if tg_table_name='win_court_bookings' then
  if new.status<>'CONFIRMED' then return new;end if;
  first_=new.business_date;last_=first_;st=new.start_time;dur=new.duration_min;ct=new.court;weekday_=extract(isodow from first_);
 elsif tg_table_name='win_court_abonos' then
  first_=new.starts_on;last_=coalesce(new.ends_on,'infinity'::date);st=new.start_time;dur=new.duration_min;ct=new.court;weekday_=new.weekday;
 elsif tg_table_name='win_fixed_classes' then
  first_=new.starts_on;last_=coalesce(new.ends_on,'infinity'::date);st=(new.template->>'start')::time;dur=(new.template->>'duration')::int;ct=new.template->>'court';weekday_=extract(isodow from first_);
 else
  if not new.active or exists(select 1 from public.win_event_editions where operation_id=new.operation_id) then return new;end if;
  st=(new.starts_at at time zone 'America/Argentina/Buenos_Aires')::time;
  first_=(new.starts_at at time zone 'America/Argentina/Buenos_Aires')::date-case when st<time '06:00' then 1 else 0 end;
  last_=first_;weekday_=extract(isodow from first_);dur=(extract(epoch from(new.ends_at-new.starts_at))/60)::int;ct=new.court;
 end if;
 if last_<first_ then return new;end if;
 for r in select * from public.win_event_series where state='ACTIVE' loop
  if ct=any(array(select jsonb_array_elements_text(r.template->'courts')))
   and public.win_events_rule_overlap(first_,last_,weekday_,st,dur,r.starts_on,case when r.weekly then coalesce(r.ends_on,'infinity'::date) else r.starts_on end,extract(isodow from r.starts_on)::int,(r.template->>'start')::time,(r.template->>'duration')::int,'EVENT',r.id) then raise exception 'EVENT_CONFLICT';end if;
 end loop;
 for r in select * from public.win_event_editions where state not in('CANCELLED','PAUSED') loop
  if ct=any(array(select jsonb_array_elements_text(r.data->'courts')))
   and public.win_events_rule_overlap(first_,last_,weekday_,st,dur,r.date,r.date,extract(isodow from r.date)::int,(r.data->>'start')::time,(r.data->>'duration')::int) then raise exception 'EVENT_CONFLICT';end if;
 end loop;
 return new;
end $$;

-- Two display segments are projections of one edition, never new economic records.
create or replace function public.win_events_calendar_rows(d1 date,d2 date) returns jsonb
language sql stable security invoker set search_path='' as $$
 with occurrences as(
  select e.*,public.win_courts_starts_at_(e.date,(e.data->>'start')::time) begins,
   public.win_courts_starts_at_(e.date,(e.data->>'start')::time)+make_interval(mins=>(e.data->>'duration')::int) finishes
  from public.win_events_slots(d1-1,d2)e
 ), segments as(
  select e.*,d::date display_date,greatest(begins,d::date::timestamp at time zone 'America/Argentina/Buenos_Aires') segment_start,
   least(finishes,(d::date+1)::timestamp at time zone 'America/Argentina/Buenos_Aires') segment_end
  from occurrences e cross join lateral generate_series(greatest(d1,e.date),least(d2,(e.finishes at time zone 'America/Argentina/Buenos_Aires')::date),interval '1 day') d
  where begins<(d::date+1)::timestamp at time zone 'America/Argentina/Buenos_Aires' and finishes>d::date::timestamp at time zone 'America/Argentina/Buenos_Aires'
 )
 select coalesce(jsonb_agg(jsonb_build_object('id','event:'||e.series_id||':'||e.source_date||':'||c.court||':'||e.display_date,
  'seriesId',e.series_id,'sourceDate',e.source_date,'event',true,'date',e.display_date,'businessDate',e.date,'originDate',e.date,
  'court',c.court,'start',to_char(e.segment_start at time zone 'America/Argentina/Buenos_Aires','HH24:MI'),
  'end',case when e.segment_end=(e.display_date+1)::timestamp at time zone 'America/Argentina/Buenos_Aires' then '24:00' else to_char(e.segment_end at time zone 'America/Argentina/Buenos_Aires','HH24:MI') end,
  'gridStartMinute',(extract(epoch from(e.segment_start-(e.display_date::timestamp at time zone 'America/Argentina/Buenos_Aires')))/60)::int,
  'gridEndMinute',(extract(epoch from(e.segment_end-(e.display_date::timestamp at time zone 'America/Argentina/Buenos_Aires')))/60)::int,
  'startsAt',e.segment_start,'endsAt',e.segment_end,'eventStartsAt',e.begins,'eventEndsAt',e.finishes,'eventDuration',(e.data->>'duration')::int,
  'continuation',e.display_date>e.date,'duration',(extract(epoch from(e.segment_end-e.segment_start))/60)::int,
  'kind','EVENTO','name',e.data->>'name','status',case when e.state='DONE' then 'PERFORMED' else 'CONFIRMED' end,
  'readOnly',true,'price',null,'paid',0,'payments','[]'::jsonb) order by e.display_date,e.segment_start,c.court),'[]'::jsonb)
 from segments e cross join lateral jsonb_array_elements_text(e.data->'courts')c(court)
$$;

create or replace function public.win_calendar_rows(d1 date,d2 date) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce((select jsonb_agg(x) from jsonb_array_elements(public.win_events_calendar_base_rows(d1,d2))x
  where not exists(select 1 from public.win_event_editions e where e.operation_id is not null and x->>'id' like 'op:'||e.operation_id||':%')),'[]'::jsonb)
 ||public.win_events_calendar_rows(d1,d2)
$$;
revoke all on function public.win_events_rule_overlap(date,date,integer,time,integer,date,date,integer,time,integer,text,uuid),public.win_events_calendar_rows(date,date) from public,anon,authenticated;
grant execute on function public.win_events_rule_overlap(date,date,integer,time,integer,date,date,integer,time,integer,text,uuid),public.win_events_calendar_rows(date,date) to service_role;

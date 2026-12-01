-- Weekly fixed classes; materialized on demand, without financial writes.
create table if not exists public.win_fixed_classes(
 id uuid primary key, starts_on date not null, ends_on date, template jsonb not null,
 revision integer not null default 1, created_by uuid not null references win_auth.login_accounts(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(ends_on is null or ends_on>=starts_on-1)
);
create unique index if not exists win_fixed_class_occurrence on public.win_court_bookings ((lesson->>'fixedSeriesId'),(lesson->>'fixedSeriesDate')) where lesson ? 'fixedSeriesId';
alter table public.win_fixed_classes enable row level security;
revoke all on public.win_fixed_classes from public,anon,authenticated;
grant all on public.win_fixed_classes to service_role;

create or replace function public.win_fixed_class_guard() returns trigger language plpgsql set search_path='' as $$
declare s public.win_fixed_classes;first_ date;last_ date;tm integer;dur integer;day_ integer;sid text;
begin
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 if tg_table_name='win_court_bookings' then
  if tg_op='UPDATE' then
   if old.lesson ? 'fixedSeriesId' and (new.business_date<>old.business_date or new.start_time<>old.start_time or new.duration_min<>old.duration_min or new.court<>old.court or new.teacher_id is distinct from old.teacher_id) then
    new.lesson=new.lesson||jsonb_build_object('fixedSeriesOverride',true);
   end if;
  end if;
  if new.status<>'CONFIRMED' then return new;end if;
  first_=new.business_date;last_=first_;tm=public.win_abono_minutes_(new.start_time);dur=new.duration_min;day_=extract(isodow from first_);sid=new.lesson->>'fixedSeriesId';
 else
  first_=new.starts_on;last_=coalesce(new.ends_on,'infinity'::date);tm=public.win_abono_minutes_(new.start_time);dur=new.duration_min;day_=new.weekday;sid=null;
 end if;
 for s in select * from public.win_fixed_classes where starts_on<=last_ and (ends_on is null or ends_on>=first_) loop
  if s.id::text is not distinct from sid then continue;end if;
  if tg_table_name='win_court_bookings' and exists(select 1 from public.win_court_bookings x where x.lesson->>'fixedSeriesId'=s.id::text and x.lesson->>'fixedSeriesDate'=first_::text and (x.status='CANCELLED' or x.business_date<>first_ or x.court<>s.template->>'court' or x.start_time<>(s.template->>'start')::time)) then continue;end if;
  if extract(isodow from s.starts_on)::integer<>day_ then continue;end if;
  if public.win_abono_minutes_((s.template->>'start')::time)<tm+dur and tm<public.win_abono_minutes_((s.template->>'start')::time)+(s.template->>'duration')::integer then
   if s.template->>'court'=new.court then raise exception 'COURT_TAKEN';end if;
   if tg_table_name='win_court_bookings' then
    if new.teacher_id is not null and s.template->>'teacherId'=new.teacher_id::text then raise exception 'COACH_OVERLAP';end if;
   end if;
  end if;
 end loop;return new;
end $$;
drop trigger if exists win_fixed_class_guard on public.win_court_bookings;
create trigger win_fixed_class_guard before insert or update on public.win_court_bookings for each row execute function public.win_fixed_class_guard();
drop trigger if exists win_fixed_class_guard on public.win_court_abonos;
create trigger win_fixed_class_guard before insert or update on public.win_court_abonos for each row execute function public.win_fixed_class_guard();

create or replace function public.win_fixed_classes_expand(p_token text,d1 date,d2 date) returns void language plpgsql set search_path='' as $$
declare s public.win_fixed_classes;dt date;child jsonb;
begin
 perform public.win_calendar_actor(p_token,'CREATE');
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 for s in select * from public.win_fixed_classes where starts_on<=d2 and (ends_on is null or ends_on>=d1) loop
  dt=s.starts_on+greatest(0,ceil((d1-s.starts_on)::numeric/7)::integer)*7;
  while dt<=least(d2,coalesce(s.ends_on,d2)) loop
   -- Includes cancelled/edited dates: never regenerate an individually changed occurrence.
   if not exists(select 1 from public.win_court_bookings b where b.lesson->>'fixedSeriesId'=s.id::text and b.lesson->>'fixedSeriesDate'=dt::text) then
    child=public.win_calendar_api(p_token,'create',s.template||jsonb_build_object('requestId',gen_random_uuid(),'date',dt,'correctionReason','Ocurrencia de clase fija semanal','lesson',(s.template->'lesson')||jsonb_build_object('fixedSeriesId',s.id,'fixedSeriesDate',dt,'fixedSeriesRevision',s.revision),'fixedSeriesInternal',true));
   end if;dt=dt+7;
  end loop;
 end loop;
end $$;

create or replace function public.win_fixed_classes_api(p_token text,action_ text,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare a uuid;req uuid;prior public.win_calendar_requests;s public.win_fixed_classes;b public.win_court_bookings;child jsonb;result jsonb;dt date;last_ date;tm integer;dur integer;target_ date;before_ jsonb;
begin
 a=public.win_calendar_actor(p_token,'CREATE');req=nullif(p->>'requestId','')::uuid;
 if req is null then raise exception 'REQUEST_REQUIRED';end if;
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 select * into prior from public.win_calendar_requests where request_id=req;
 if found then if prior.actor_id<>a or prior.action<>action_ or prior.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;return prior.result;end if;
 if action_='class.series.create' then
  dt=(p->>'date')::date;last_=nullif(p->>'classUntil','')::date;tm=public.win_abono_minutes_((p->>'start')::time);dur=(p->>'duration')::integer;
  if dt is null or dt<public.win_config_today_() or (last_ is not null and last_<dt) or p->>'kind' is distinct from 'CLASE' then raise exception 'CLASS_SERIES_INVALID';end if;
  if exists(select 1 from public.win_court_bookings x where x.status='CONFIRMED' and x.business_date>=dt and (last_ is null or x.business_date<=last_) and extract(isodow from x.business_date)=extract(isodow from dt) and (x.court=p->>'court' or x.teacher_id::text=p->>'teacherId') and public.win_abono_minutes_(x.start_time)<tm+dur and tm<public.win_abono_minutes_(x.start_time)+x.duration_min)
   or exists(select 1 from public.win_court_abonos x where x.court=p->>'court' and x.weekday=extract(isodow from dt) and (last_ is null or x.starts_on<=last_) and (x.ends_on is null or x.ends_on>=dt) and public.win_abono_minutes_(x.start_time)<tm+dur and tm<public.win_abono_minutes_(x.start_time)+x.duration_min)
   or exists(select 1 from public.win_fixed_classes x where extract(isodow from x.starts_on)=extract(isodow from dt) and (last_ is null or x.starts_on<=last_) and (x.ends_on is null or x.ends_on>=dt) and (x.template->>'court'=p->>'court' or x.template->>'teacherId'=p->>'teacherId') and public.win_abono_minutes_((x.template->>'start')::time)<tm+dur and tm<public.win_abono_minutes_((x.template->>'start')::time)+(x.template->>'duration')::integer) then raise exception 'ABONO_CONFLICT';end if;
  insert into public.win_fixed_classes(id,starts_on,ends_on,template,created_by) values(req,dt,last_,p-'requestId'-'classUntil'-'repeatClass'-'id'-'revision',a) returning * into s;
  perform public.win_fixed_classes_expand(p_token,dt,least(dt+84,coalesce(last_,dt+84)));
  result=jsonb_build_object('id',s.id,'date',dt,'kind','CLASS_SERIES','indefinite',last_ is null);
 elsif action_='class.series.update' then
  select * into b from public.win_court_bookings where id=(p->>'id')::uuid for update;
  select * into s from public.win_fixed_classes where id=(b.lesson->>'fixedSeriesId')::uuid for update;
  if s.id is null or b.performed_at is not null or b.starts_at<=now() or b.status<>'CONFIRMED' then raise exception 'MOVE_NOT_ALLOWED';end if;
  if b.revision<>(p->>'revision')::integer then raise exception 'STALE_REVISION';end if;
  before_=to_jsonb(s);target_=b.business_date;
  -- A roster change applies to future dates; schedule changes remain individual.
  if p->>'date'<>b.business_date::text or (p->>'start')::time<>b.start_time or p->>'court'<>b.court or (p->>'duration')::integer<>b.duration_min or p->>'teacherId'<>b.teacher_id::text then raise exception 'BOOKING_INVALID';end if;
  update public.win_fixed_classes set template=template||jsonb_build_object('participants',coalesce(p->'participants','[]'),'lesson',(p->'lesson')-'fixedSeriesId'-'fixedSeriesDate'-'fixedSeriesRevision'-'configuredPct','note',coalesce(p->'note','""'::jsonb)),revision=revision+1,updated_at=now() where id=s.id returning * into s;
  for b in select * from public.win_court_bookings where lesson->>'fixedSeriesId'=s.id::text and business_date>=target_ and starts_at>now() and performed_at is null and status='CONFIRMED' and not coalesce((lesson->>'fixedSeriesOverride')::boolean,false) order by business_date loop
   child=public.win_calendar_api(p_token,'update',s.template||jsonb_build_object('requestId',gen_random_uuid(),'id',b.id,'revision',b.revision,'date',b.business_date,'start',b.start_time,'duration',b.duration_min,'court',b.court,'teacherId',b.teacher_id,'lesson',(s.template->'lesson')||jsonb_build_object('fixedSeriesId',s.id,'fixedSeriesDate',b.lesson->>'fixedSeriesDate','fixedSeriesRevision',s.revision),'fixedSeriesInternal',true));
   if b.id=(p->>'id')::uuid then result=child;end if;
  end loop;
 elsif action_='class.series.end' then
  select * into b from public.win_court_bookings where id=(p->>'id')::uuid for update;
  select * into s from public.win_fixed_classes where id=(b.lesson->>'fixedSeriesId')::uuid for update;
  if s.id is null or b.starts_at<=now() or length(btrim(coalesce(p->>'note','')))<5 then raise exception 'REASON_REQUIRED';end if;
  before_=to_jsonb(s);
  update public.win_fixed_classes set ends_on=b.business_date-1,revision=revision+1,updated_at=now() where id=s.id;
  for b in select * from public.win_court_bookings where lesson->>'fixedSeriesId'=s.id::text and business_date>=(select business_date from public.win_court_bookings where id=(p->>'id')::uuid) and starts_at>now() and performed_at is null and status='CONFIRMED' loop
   perform public.win_calendar_api(p_token,'cancel',jsonb_build_object('requestId',gen_random_uuid(),'id',b.id,'note',p->>'note'));
  end loop;
  result=jsonb_build_object('id',s.id,'saved',true);
 else raise exception 'ACTION_INVALID';end if;
 insert into public.win_calendar_requests values(req,a,action_,p,result,now());
 insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail) values(a,upper(replace(action_,'.','_')),'CALENDAR',s.id::text,jsonb_build_object('before',before_,'after',to_jsonb(s),'note',p->>'note','financialWrites',false));
 return result;
end $$;
revoke all on function public.win_fixed_classes_api(text,text,jsonb),public.win_fixed_classes_expand(text,date,date),public.win_fixed_class_guard() from public,anon,authenticated;
grant execute on function public.win_fixed_classes_api(text,text,jsonb),public.win_fixed_classes_expand(text,date,date) to service_role;
do $dispatch$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_api(text,text,jsonb)'::regprocedure) into d;
 if position('public.win_fixed_classes_api' in d)=0 then
  d=replace(d,'if p_action=''class.series.create'' then return public.win_calendar_class_series(p_token,p);end if;',
   'if p_action in(''class.series.create'',''class.series.update'',''class.series.end'') then return public.win_fixed_classes_api(p_token,p_action,p);end if;
    if p_action=''range'' and public.win_can_access(public.win_calendar_actor(p_token),''COURTS'',''CREATE'') then
     if (p->>''end'')::date<(p->>''start'')::date or (p->>''end'')::date>(p->>''start'')::date+31 then raise exception ''PERIOD_INVALID'';end if;
     perform public.win_fixed_classes_expand(p_token,(p->>''start'')::date,coalesce((p->>''end'')::date,(p->>''start'')::date));
    end if;');
  if position('public.win_fixed_classes_api' in d)=0 then raise exception 'FIXED_CLASS_DISPATCH_MISSING';end if;
  d=replace(d,'if b.lesson ? ''configuredPct'' then', 'if b.lesson ? ''fixedSeriesId'' then
    lesson_=lesson_||jsonb_build_object(''fixedSeriesId'',b.lesson->>''fixedSeriesId'',''fixedSeriesDate'',b.lesson->>''fixedSeriesDate'',''fixedSeriesOverride'',not coalesce((p->>''fixedSeriesInternal'')::boolean,false));
   end if;
   if b.lesson ? ''configuredPct'' then');
  execute d;
 end if;
end $dispatch$;

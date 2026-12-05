-- Eventos: una serie, una edición económica, varias ocupaciones. Sin semillas reales.
-- Aplicar sobre la disponibilidad, cobros y respaldos de v0.26.6.
create table if not exists public.win_event_series (
 id uuid primary key default gen_random_uuid(), starts_on date not null, ends_on date,
 weekly boolean not null default true, state text not null default 'ACTIVE' check(state in('ACTIVE','PAUSED','ENDED')),
 template jsonb not null, revision int not null default 1,
 created_by uuid not null references win_auth.login_accounts(id), created_at timestamptz not null default now()
);
create table if not exists public.win_event_editions (
 id uuid primary key default gen_random_uuid(), series_id uuid not null references public.win_event_series(id),
 source_date date not null, date date not null, data jsonb not null,
 state text not null default 'SCHEDULED' check(state in('SCHEDULED','RESCHEDULED','DONE','CANCELLED','PAUSED')),
 revision int not null default 1, operation_id uuid unique references public.win_ops_records(id),
 unique(series_id,source_date)
);
create table if not exists public.win_event_registrations (
 id uuid primary key default gen_random_uuid(), edition_id uuid not null references public.win_event_editions(id),
 customer_id uuid not null references public.win_customers(id),
 state text not null default 'REGISTERED' check(state in('REGISTERED','CONFIRMED','ABSENT','CANCELLED')),
 amount numeric(14,2) not null check(amount between 0 and 1000000000), note text not null default '' check(length(note)<=400),
 unique(edition_id,customer_id)
);
create table if not exists public.win_event_payments (
 id uuid primary key references public.win_cash_movements(id), registration_id uuid not null references public.win_event_registrations(id),
 payment_group uuid not null
);
create index if not exists win_event_payments_registration on public.win_event_payments(registration_id);
create index if not exists win_event_payments_group on public.win_event_payments(payment_group);
create table if not exists public.win_event_requests (
 request_id uuid primary key, actor_id uuid not null references win_auth.login_accounts(id),
 action text not null, payload jsonb not null, result jsonb not null
);
do $$declare t text;begin
 foreach t in array array['win_event_series','win_event_editions','win_event_registrations','win_event_payments','win_event_requests'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;

create or replace function public.win_events_validate(p jsonb) returns void language plpgsql set search_path='' as $$
declare c text; n int; x text;
begin
 if jsonb_typeof(p)<>'object' or length(btrim(coalesce(p->>'name',''))) not between 3 and 120
  or p->>'type' is null or p->>'type' not in('OPEN_COURT','SPECIAL','TOURNAMENT')
  or length(btrim(coalesce(p->>'organizer',''))) not between 2 and 120
  or coalesce(jsonb_typeof(p->'courts'),'')<>'array' or jsonb_array_length(p->'courts') not between 1 and 4
  or coalesce((p->>'duration')::int,0) not between 15 and 720 or (p->>'duration')::int%15<>0
  or coalesce((p->>'capacity')::int,0) not between 1 and 1000
  or nullif(p->>'start','') is null or extract(second from (p->>'start')::time)<>0
  or extract(minute from (p->>'start')::time)::int%15<>0
  or (p->>'start')::time<time '06:00'
  or public.win_abono_minutes_((p->>'start')::time)+(p->>'duration')::int>1440
  or length(coalesce(p->>'note',''))>400 then raise exception 'EVENT_DATA_INVALID';end if;
 select count(distinct value) into n from jsonb_array_elements_text(p->'courts');
 if n<>jsonb_array_length(p->'courts') then raise exception 'EVENT_DATA_INVALID';end if;
 for c in select jsonb_array_elements_text(p->'courts') loop
  if c not in('C1','C2','C3','C4') then raise exception 'EVENT_DATA_INVALID';end if;
 end loop;
 foreach x in array array['price','teacherPay','organizerPay','otherCosts'] loop
  if not p ? x or p->>x is null then raise exception 'EVENT_AGREEMENT_REQUIRED';end if;
  perform public.win_ops_money(p,x);
 end loop;
 if coalesce(jsonb_typeof(p->'teachers'),'')<>'array' then raise exception 'EVENT_DATA_INVALID';end if;
 for c in select jsonb_array_elements_text(p->'teachers') loop
  if not exists(select 1 from public.win_coaches where id=c::uuid and active) then raise exception 'COACH_INVALID';end if;
 end loop;
end $$;

-- Generación virtual limitada al intervalo consultado. Una excepción suprime su fecha original.
create or replace function public.win_events_slots(d1 date,d2 date)
returns table(series_id uuid,source_date date,edition_id uuid,date date,data jsonb,state text)
language sql stable set search_path='' as $$
 select s.id,dt::date,null::uuid,dt::date,s.template,'SCHEDULED'::text
 from public.win_event_series s cross join generate_series(d1,d2,interval '1 day')dt
 where s.state='ACTIVE' and dt::date>=s.starts_on and (s.ends_on is null or dt::date<=s.ends_on)
 and (dt::date=s.starts_on or (s.weekly and extract(isodow from dt)=extract(isodow from s.starts_on)))
 and not exists(select 1 from public.win_event_editions e where e.series_id=s.id and e.source_date=dt::date)
 union all
 select e.series_id,e.source_date,e.id,e.date,e.data,e.state from public.win_event_editions e
 where e.date between d1 and d2 and e.state not in('CANCELLED','PAUSED')
$$;

create or replace function public.win_events_virtual_overlap(sid uuid,even_first date,even_last date,weekday_ integer)
returns boolean language plpgsql stable set search_path='' as $$
declare s public.win_event_series; occurrence date; final_date date;
begin
 select * into s from public.win_event_series where id=sid and state='ACTIVE';
 if not found or extract(isodow from s.starts_on)::integer<>weekday_ then return false;end if;
 occurrence=greatest(even_first,s.starts_on);
 occurrence=occurrence+(weekday_-extract(isodow from occurrence)::integer+7)%7;
 final_date=least(coalesce(even_last,'infinity'::date),coalesce(s.ends_on,'infinity'::date));
 if not s.weekly then final_date=least(final_date,s.starts_on);end if;
 while occurrence<=final_date loop
  if not exists(select 1 from public.win_event_editions e where e.series_id=sid and e.source_date=occurrence) then return true;end if;
  occurrence=occurrence+7;
 end loop;
 return false;
end $$;

create or replace function public.win_events_check(p jsonb,dt date,sid uuid default null,source_ date default null,weekly_ boolean default false,until_ date default null)
returns void language plpgsql set search_path='' as $$
declare st time:=(p->>'start')::time; dur int:=(p->>'duration')::int;
 tm int:=extract(hour from st)::int*60+extract(minute from st)::int;
 ct text[]:=array(select jsonb_array_elements_text(p->'courts')); last_ date:=case when weekly_ then coalesce(until_,'infinity'::date) else dt end;
 s public.win_event_series; first_ date; row_ record;
begin
 perform public.win_events_validate(p);
 if dt is null or last_<dt then raise exception 'EVENT_DATA_INVALID';end if;
 -- Mismo bloqueo que reservas, recurrencias y caja: evita la carrera comprobar/insertar.
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 if exists(select 1 from public.win_court_bookings b cross join lateral generate_series(b.business_date-1,b.business_date+1,interval '1 day')candidate
  where b.status='CONFIRMED' and b.court=any(ct) and candidate::date between dt and last_
  and (not weekly_ or extract(isodow from candidate)=extract(isodow from dt))
  and tstzrange(b.starts_at,b.ends_at,'[)')&&tstzrange(public.win_courts_starts_at_(candidate::date,st),public.win_courts_starts_at_(candidate::date,st)+make_interval(mins=>dur),'[)'))
 or exists(select 1 from unnest(ct) court where public.win_calendar_slot_conflict_(court,dt,nullif(last_,'infinity'::date),extract(isodow from dt)::int,st,dur) is not null)
 or exists(select 1 from public.win_ops_resources r where r.active and r.court=any(ct)
  and (r.starts_at at time zone 'America/Argentina/Buenos_Aires')::date between dt and last_
  and (not weekly_ or extract(isodow from r.starts_at at time zone 'America/Argentina/Buenos_Aires')=extract(isodow from dt))
  and (r.starts_at at time zone 'America/Argentina/Buenos_Aires')::time<st+make_interval(mins=>dur)
  and st<(r.ends_at at time zone 'America/Argentina/Buenos_Aires')::time) then raise exception 'EVENT_CONFLICT';end if;
 if not weekly_ then
  if exists(select 1 from public.win_events_slots(dt,dt) e where not(e.series_id is not distinct from sid and e.source_date is not distinct from source_)
   and array(select jsonb_array_elements_text(e.data->'courts'))&&ct
   and public.win_abono_minutes_((e.data->>'start')::time)<tm+dur and tm<public.win_abono_minutes_((e.data->>'start')::time)+(e.data->>'duration')::int) then raise exception 'EVENT_CONFLICT';end if;
 else
  for s in select * from public.win_event_series where state='ACTIVE' and id is distinct from sid and starts_on<=last_ and coalesce(ends_on,'infinity'::date)>=dt loop
   if extract(isodow from s.starts_on)<>extract(isodow from dt) then continue;end if;
   if not s.weekly and s.starts_on<dt then continue;end if;
   if array(select jsonb_array_elements_text(s.template->'courts'))&&ct and public.win_abono_minutes_((s.template->>'start')::time)<tm+dur
    and tm<public.win_abono_minutes_((s.template->>'start')::time)+(s.template->>'duration')::int
    and public.win_events_virtual_overlap(s.id,dt,last_,extract(isodow from dt)::int) then raise exception 'EVENT_CONFLICT';end if;
  end loop;
  if exists(select 1 from public.win_event_editions e where e.state not in('CANCELLED','PAUSED') and (e.series_id is distinct from sid or e.source_date<>e.date or extract(isodow from e.source_date)<>extract(isodow from dt)) and e.date between dt and last_
   and extract(isodow from e.date)=extract(isodow from dt) and array(select jsonb_array_elements_text(e.data->'courts'))&&ct
   and public.win_abono_minutes_((e.data->>'start')::time)<tm+dur and tm<public.win_abono_minutes_((e.data->>'start')::time)+(e.data->>'duration')::int) then raise exception 'EVENT_CONFLICT';end if;
 end if;
 if exists(select 1 from public.win_ops_availability a where a.business_date between dt and last_ and (not weekly_ or extract(isodow from a.business_date)=extract(isodow from dt)) and a.court=any(ct)
  and (public.win_courts_starts_at_(a.business_date,st)<a.starts_at or public.win_courts_starts_at_(a.business_date,st)+make_interval(mins=>dur)>a.ends_at)) then raise exception 'OUTSIDE_HOURS';end if;
end $$;

-- La protección también se aplica a escrituras provenientes de otros módulos.
create or replace function public.win_events_external_guard() returns trigger language plpgsql set search_path='' as $$
declare dt date; last_ date; st time; dur int; ct text; e record; begins_ timestamptz;finishes_ timestamptz; weekday_ int; series_ boolean:=false;
begin
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 if tg_table_name='win_court_bookings' then
  if new.status<>'CONFIRMED' then return new;end if;
  dt=new.business_date;last_=new.business_date+1;st=new.start_time;dur=new.duration_min;ct=new.court;begins_=new.starts_at;finishes_=new.ends_at;
 elsif tg_table_name='win_court_abonos' then
  dt=new.starts_on;last_=coalesce(new.ends_on,'infinity'::date);st=new.start_time;dur=new.duration_min;ct=new.court;weekday_=new.weekday;series_=true;
 elsif tg_table_name='win_fixed_classes' then
  dt=new.starts_on;last_=coalesce(new.ends_on,'infinity'::date);st=(new.template->>'start')::time;dur=(new.template->>'duration')::int;ct=new.template->>'court';weekday_=extract(isodow from dt);series_=true;
 else
  if not new.active then return new;end if;
  -- Las ocupaciones de una edición realizada ya fueron comprobadas al programarla.
  if exists(select 1 from public.win_event_editions where operation_id=new.operation_id) then return new;end if;
  dt=(new.starts_at at time zone 'America/Argentina/Buenos_Aires')::date;last_=(new.ends_at at time zone 'America/Argentina/Buenos_Aires')::date;begins_=new.starts_at;finishes_=new.ends_at;
  st=(new.starts_at at time zone 'America/Argentina/Buenos_Aires')::time;dur=extract(epoch from(new.ends_at-new.starts_at))/60;ct=new.court;
 end if;
 if last_<dt then return new;end if;
 if series_ then
  for e in select id,starts_on,template data from public.win_event_series where state='ACTIVE' and starts_on<=last_ and coalesce(ends_on,'infinity'::date)>=dt and (weekly or starts_on>=dt) loop
   if ct=any(array(select jsonb_array_elements_text(e.data->'courts'))) and extract(isodow from e.starts_on)=weekday_
    and public.win_abono_minutes_((e.data->>'start')::time)<public.win_abono_minutes_(st)+dur and public.win_abono_minutes_(st)<public.win_abono_minutes_((e.data->>'start')::time)+(e.data->>'duration')::int
    and public.win_events_virtual_overlap(e.id,dt,last_,weekday_) then raise exception 'EVENT_CONFLICT';end if;
  end loop;
  -- Las ediciones reprogramadas también bloquean la nueva recurrencia.
  for e in select date,data from public.win_event_editions where state not in('CANCELLED','PAUSED') and date between dt and last_ loop
   if ct=any(array(select jsonb_array_elements_text(e.data->'courts'))) and extract(isodow from e.date)=weekday_
    and public.win_abono_minutes_((e.data->>'start')::time)<public.win_abono_minutes_(st)+dur and public.win_abono_minutes_(st)<public.win_abono_minutes_((e.data->>'start')::time)+(e.data->>'duration')::int then raise exception 'EVENT_CONFLICT';end if;
  end loop;
 else
  if exists(select 1 from public.win_events_slots(dt,last_) x where ct=any(array(select jsonb_array_elements_text(x.data->'courts')))
   and tstzrange(begins_,finishes_,'[)')&&tstzrange(public.win_courts_starts_at_(x.date,(x.data->>'start')::time),public.win_courts_starts_at_(x.date,(x.data->>'start')::time)+make_interval(mins=>(x.data->>'duration')::int),'[)')) then raise exception 'EVENT_CONFLICT';end if;
 end if;return new;
end $$;
do $$declare t text;begin
 foreach t in array array['win_court_bookings','win_court_abonos','win_fixed_classes','win_ops_resources'] loop
  execute format('drop trigger if exists win_events_guard on public.%I',t);
  execute format('create trigger win_events_guard before insert or update on public.%I for each row execute function public.win_events_external_guard()',t);
 end loop;
end $$;

create or replace function public.win_events_edition(sid uuid,dt date) returns public.win_event_editions language plpgsql set search_path='' as $$
declare e public.win_event_editions;s public.win_event_series;begin
 select * into e from public.win_event_editions where series_id=sid and source_date=dt;
 if found then return e;end if;
 select * into s from public.win_event_series where id=sid;
 if s.id is null or s.state<>'ACTIVE' or dt<s.starts_on or (s.ends_on is not null and dt>s.ends_on)
  or (dt<>s.starts_on and (not s.weekly or extract(isodow from dt)<>extract(isodow from s.starts_on))) then raise exception 'EVENT_NOT_FOUND';end if;
 insert into public.win_event_editions(series_id,source_date,date,data) values(sid,dt,dt,s.template) returning * into e;
 return e;
end $$;

create or replace function public.win_events_json(e public.win_event_editions) returns jsonb language sql stable set search_path='' as $$
 with r as(select r.*,c.name,c.phone,coalesce((select sum(l.amount_signed) from public.win_event_payments p join public.win_ops_ledger l on l.id=p.id where p.registration_id=r.id),0) paid
  from public.win_event_registrations r join public.win_customers c on c.id=r.customer_id where r.edition_id=e.id),
 totals as(select coalesce(sum(amount) filter(where state<>'CANCELLED' and e.state<>'CANCELLED'),0) gross,coalesce(sum(paid),0) paid,count(*) filter(where state<>'CANCELLED') enrolled,
  coalesce(sum(greatest((case when state='CANCELLED' or e.state='CANCELLED' then 0 else amount end)-paid,0)),0) pending,
  coalesce(sum(greatest(paid-(case when state='CANCELLED' or e.state='CANCELLED' then 0 else amount end),0)),0) credit from r)
 select to_jsonb(e)||jsonb_build_object('registrations',coalesce((select jsonb_agg(to_jsonb(r) order by name) from r),'[]'),
  'gross',gross,'paid',paid,'pending',pending,'credit',credit,'enrolled',enrolled,
  'costs',(e.data->>'teacherPay')::numeric+(e.data->>'organizerPay')::numeric+(e.data->>'otherCosts')::numeric,
  'net',gross-(e.data->>'teacherPay')::numeric-(e.data->>'organizerPay')::numeric-(e.data->>'otherCosts')::numeric) from totals
$$;

create or replace function public.win_events_api(p_token text,p_action text,p jsonb default '{}') returns jsonb language plpgsql set search_path='' as $$
declare a uuid;req uuid;prior public.win_event_requests;s public.win_event_series;e public.win_event_editions;
 r public.win_event_registrations;sh public.win_cash_shifts;sid uuid;dt date;d1 date;d2 date;data_ jsonb;result jsonb;
 cash numeric;tr numeric;paid numeric;v numeric;method_ text;mid uuid;cid uuid;op uuid;ct text;before_ jsonb;
begin
 a=public.win_calendar_actor(p_token);
 if p_action='list' then
  d1=coalesce((p->>'start')::date,public.win_config_today_());d2=coalesce((p->>'end')::date,d1+28);
  if d2<d1 or d2>d1+93 then raise exception 'PERIOD_INVALID';end if;
  return jsonb_build_object('series',coalesce((select jsonb_agg(to_jsonb(x) order by starts_on) from public.win_event_series x),'[]'),
   'editions',coalesce((select jsonb_agg(to_jsonb(x)||case when x.edition_id is not null then public.win_events_json(ee) else jsonb_build_object('enrolled',0,'gross',0,'paid',0) end order by x.date,x.data->>'start')
    from (select * from public.win_events_slots(d1,d2) union all select series_id,source_date,id,date,data,state from public.win_event_editions where state='CANCELLED' and date between d1 and d2)x
    left join public.win_event_editions ee on ee.id=x.edition_id),'[]'));
 end if;
 if p_action='request' then return coalesce((select jsonb_build_object('found',true,'result',result_) from(select result result_ from public.win_event_requests where request_id=(p->>'requestId')::uuid and actor_id=a)x),'{"found":false}'::jsonb);end if;
 a=public.win_calendar_actor(p_token,'CREATE');req=(p->>'requestId')::uuid;
 if req is null then raise exception 'REQUEST_REQUIRED';end if;
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 select * into prior from public.win_event_requests where request_id=req;
 if found then if prior.actor_id<>a or prior.action<>p_action or prior.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;return prior.result;end if;
 sid=(p->>'seriesId')::uuid;dt=(p->>'sourceDate')::date;
 if p_action='create' then
  data_=p->'data';dt=(p->>'date')::date;
  if dt<public.win_config_today_() then raise exception 'EVENT_DATA_INVALID';end if;
  perform public.win_events_check(data_,dt,null,null,coalesce((p->>'weekly')::boolean,false));
  insert into public.win_event_series(starts_on,weekly,template,created_by) values(dt,coalesce((p->>'weekly')::boolean,false),data_,a) returning * into s;
  result=to_jsonb(s);
 elsif p_action in('series.pause','series.resume','series.end','series.update') then
  select * into s from public.win_event_series where id=sid for update;
  if s.id is null then raise exception 'EVENT_NOT_FOUND';end if;
  if s.revision is distinct from (p->>'revision')::int then raise exception 'STALE_REVISION';end if;
  if s.state='ENDED' then raise exception 'EVENT_SERIES_ENDED';end if;
  before_=to_jsonb(s);
  dt=coalesce((p->>'effectiveDate')::date,public.win_config_today_());
  if dt<public.win_config_today_() then raise exception 'EVENT_DATA_INVALID';end if;
  -- Congelar fechas anteriores al corte; nunca crear registros futuros ilimitados.
  for dt in select d::date from generate_series(s.starts_on,dt-1,interval '7 days')d
   where (d::date=s.starts_on or s.weekly and extract(isodow from d)=extract(isodow from s.starts_on)) and (s.ends_on is null or d::date<=s.ends_on) loop
   if s.state='ACTIVE' then perform public.win_events_edition(s.id,dt);end if;
  end loop;
  dt=coalesce((p->>'effectiveDate')::date,public.win_config_today_());
  if dt<public.win_config_today_() then raise exception 'EVENT_DATA_INVALID';end if;
  if p_action='series.update' then
   -- Ediciones ya abiertas/inscriptas no cambian silenciosamente; son excepciones históricas.
   data_=p->'data';perform public.win_events_check(data_,dt,s.id,null,s.weekly);
   update public.win_event_series set template=data_,starts_on=dt,revision=revision+1 where id=s.id returning * into s;
  elsif p_action='series.resume' then
   perform public.win_events_check(s.template,dt,s.id,null,s.weekly);
   update public.win_event_series set state='ACTIVE',starts_on=dt,revision=revision+1 where id=s.id returning * into s;
   update public.win_event_editions set state=case when date<>source_date then 'RESCHEDULED' else 'SCHEDULED' end,revision=revision+1 where series_id=s.id and state='PAUSED' and date>=dt;
  else
   update public.win_event_series set state=case when p_action='series.end' then 'ENDED' else 'PAUSED' end,revision=revision+1 where id=s.id returning * into s;
   -- No se borran inscripciones ni pagos. Las fechas abiertas se conservan como canceladas.
   update public.win_event_editions set state=case when p_action='series.end' then 'CANCELLED' else 'PAUSED' end,revision=revision+1 where series_id=s.id and date>=dt and state in('SCHEDULED','RESCHEDULED','PAUSED');
  end if;result=to_jsonb(s);
 else
  e=public.win_events_edition(sid,dt);
  if p_action='open' then result=public.win_events_json(e);
  else
   if e.revision is distinct from (p->>'revision')::int then raise exception 'STALE_REVISION';end if;
   before_=to_jsonb(e);
   if p_action='edition.update' then
    if e.state in('CANCELLED','DONE','PAUSED') then raise exception 'EVENT_LOCKED';end if;
    data_=p->'data';dt=(p->>'date')::date;
    if (data_->>'capacity')::int<(select count(*) from public.win_event_registrations where edition_id=e.id and state<>'CANCELLED') then raise exception 'EVENT_CAPACITY';end if;
    perform public.win_events_check(data_,dt,e.series_id,e.source_date);
    update public.win_event_editions set date=dt,data=data_,state=case when dt<>source_date then 'RESCHEDULED' else 'SCHEDULED' end,revision=revision+1 where id=e.id returning * into e;
   elsif p_action='edition.cancel' then
    if e.state='DONE' then raise exception 'EVENT_LOCKED';end if;
    update public.win_event_editions set state='CANCELLED',revision=revision+1 where id=e.id returning * into e;
   elsif p_action='register' then
    if e.state in('CANCELLED','DONE','PAUSED') then raise exception 'EVENT_LOCKED';end if;
    if not p ? 'amount' or p->>'amount' is null then raise exception 'AMOUNT_INVALID';end if;
    cid=public.win_calendar_customer(a,p,true);
    if coalesce(p->>'state','REGISTERED')<>'CANCELLED' and (select count(*) from public.win_event_registrations where edition_id=e.id and state<>'CANCELLED' and customer_id<>cid)>=(e.data->>'capacity')::int then raise exception 'EVENT_CAPACITY';end if;
    insert into public.win_event_registrations(edition_id,customer_id,state,amount,note)
     values(e.id,cid,coalesce(p->>'state','REGISTERED'),public.win_ops_money(p,'amount'),coalesce(p->>'note',''))
     on conflict(edition_id,customer_id) do update set state=excluded.state,amount=excluded.amount,note=excluded.note;
   elsif p_action in('pay','refund') then
    if not public.win_can_access(a,'CASH','CREATE') then raise exception 'NOT_AUTHORIZED';end if;
    select * into sh from public.win_cash_shifts where id=(p->>'shiftId')::uuid and status='OPEN' for update;
    if sh.id is null then raise exception 'SHIFT_NOT_OPEN';end if;
    select * into r from public.win_event_registrations where id=(p->>'registrationId')::uuid and edition_id=e.id;
    if r.id is null then raise exception 'EVENT_NOT_FOUND';end if;
    cash=public.win_ops_money(p,'cash');tr=public.win_ops_money(p,'transfer');
    if cash+tr<=0 then raise exception 'AMOUNT_INVALID';end if;
    select coalesce(sum(l.amount_signed),0) into paid from public.win_event_payments ep join public.win_ops_ledger l on l.id=ep.id where ep.registration_id=r.id;
    if p_action='pay' and (r.state='CANCELLED' or e.state in('CANCELLED','PAUSED') or cash+tr>r.amount-paid) then raise exception 'PAYMENT_EXCEEDS_BALANCE';end if;
    if p_action='refund' and cash>sh.opening_cash+coalesce((select sum(amount_signed) from public.win_ops_ledger where shift_id=sh.id and payment_method='CASH'),0) then raise exception 'INSUFFICIENT_CASH';end if;
    if p_action='refund' and (cash+tr>paid or length(btrim(coalesce(p->>'note','')))<5) then raise exception 'EVENT_REFUND_INVALID';end if;
    foreach method_ in array array['CASH','TRANSFER'] loop
     v=case when method_='CASH' then cash else tr end;
     if v>0 then
      insert into public.win_cash_movements(request_id,shift_id,recorded_by,kind,business_unit,payment_method,amount_signed,reference_type,reference_id,note)
       values(gen_random_uuid(),sh.id,a,case when p_action='refund' then 'REFUND' else 'SALE' end,'EVENTS',method_,case when p_action='refund' then -v else v end,'EVENT_REGISTRATION',r.id::text,coalesce(p->>'note','')) returning id into mid;
      insert into public.win_event_payments(id,registration_id,payment_group) values(mid,r.id,req);
      if p_action='pay' and method_='TRANSFER' then perform public.win_receipt_sync_notice(mid,a);end if;
     end if;
    end loop;
   elsif p_action='complete' then
    if e.state not in('SCHEDULED','RESCHEDULED') or public.win_courts_starts_at_(e.date,(e.data->>'start')::time)+make_interval(mins=>(e.data->>'duration')::int)>now() then raise exception 'ACTIVITY_NOT_FINISHED';end if;
    result=public.win_events_json(e);
    insert into public.win_ops_records(request_id,actor_id,type,activity_date,start_time,duration_min,courts,played,participants,gross,teacher_pay,win_net,note)
     values(gen_random_uuid(),a,'EVENTO',e.date,(e.data->>'start')::time,(e.data->>'duration')::int,array(select jsonb_array_elements_text(e.data->'courts')),true,(result->>'enrolled')::int,(result->>'gross')::numeric,(e.data->>'teacherPay')::numeric,(result->>'net')::numeric,e.data->>'name') returning id into op;
    update public.win_event_editions set operation_id=op,state='DONE',revision=revision+1 where id=e.id returning * into e;
    for ct in select jsonb_array_elements_text(e.data->'courts') loop
     insert into public.win_ops_resources(operation_id,court,starts_at,ends_at) values(op,ct,public.win_courts_starts_at_(e.date,(e.data->>'start')::time),public.win_courts_starts_at_(e.date,(e.data->>'start')::time)+make_interval(mins=>(e.data->>'duration')::int));
    end loop;
   else raise exception 'EVENT_ACTION_INVALID';end if;
   if p_action in('register','pay','refund') then update public.win_event_editions set revision=revision+1 where id=e.id returning * into e;end if;
   result=public.win_events_json(e);
  end if;
 end if;
 if p_action<>'open' then
  insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail) values(a,'EVENT_'||p_action,'EVENT',coalesce(e.id,s.id)::text,jsonb_build_object('before',before_,'request',p,'result',result));
 end if;
 insert into public.win_event_requests values(req,a,p_action,p,result);
 return result;
end $$;

-- Integración acotada: contrato de Calendario conservado; eventos se abren en su gestor.
do $$begin
 if to_regprocedure('public.win_events_calendar_base_rows(date,date)') is null then alter function public.win_calendar_rows(date,date) rename to win_events_calendar_base_rows;end if;
end $$;
create or replace function public.win_calendar_rows(d1 date,d2 date) returns jsonb language sql stable set search_path='' as $$
 select coalesce((select jsonb_agg(x) from jsonb_array_elements(public.win_events_calendar_base_rows(d1,d2))x
  where not exists(select 1 from public.win_event_editions e where e.operation_id is not null and x->>'id' like 'op:'||e.operation_id||':%')),'[]'::jsonb)
 ||coalesce((select jsonb_agg(jsonb_build_object('id','event:'||e.series_id||':'||e.source_date||':'||c.court,
 'seriesId',e.series_id,'sourceDate',e.source_date,'event',true,'date',e.date,'court',c.court,'start',e.data->>'start',
 'end',to_char((e.data->>'start')::time+make_interval(mins=>(e.data->>'duration')::int),'HH24:MI'),
 'duration',(e.data->>'duration')::int,'kind','EVENTO','name',e.data->>'name','status',case when e.state='DONE' then 'PERFORMED' else 'CONFIRMED' end,'readOnly',true,'price',null,'paid',0,'payments','[]'::jsonb))
 from public.win_events_slots(d1,d2)e cross join lateral jsonb_array_elements_text(e.data->'courts')c(court)),'[]'::jsonb)
$$;
-- Devengar actividad sin caja no equivale a cobrarla.
alter table public.win_ops_records drop constraint if exists win_calendar_activity_without_shift;
alter table public.win_ops_records add constraint win_calendar_activity_without_shift check(shift_id is not null or(type in('RESERVA','ABONO','CLASE','EVENTO') and played and cash=0 and transfer=0 and refund_cash=0));

-- The event registration owns its payment balance. Keep generic cash adjustments
-- available for historical manual entries, and keep transfer receipt marking shared.
do $payment_owner$
declare d text; anchor text:=$old$m.reference_type is distinct from 'SHOP_ORDER'$old$;
begin
 select pg_get_functiondef('public.win_payment_state(uuid)'::regprocedure) into d;
 if position('EVENT_REGISTRATION' in d)>0 then return;end if;
 if position(anchor in d)=0 then raise exception 'EVENT_PAYMENT_BASE_CHANGED';end if;
 execute replace(d,anchor,anchor||$new$ and m.reference_type is distinct from 'EVENT_REGISTRATION'$new$);
end $payment_owner$;

do $cash_control$
declare d text;
 void_anchor text:=$old$m.reference_type in ('OPERATION','BAR_ORDER','COURT_PAYMENT')$old$;
 correction_anchor text:=$old$select * into m from public.win_cash_movements where id=(p->>'id')::uuid;
  if not found then raise exception 'OPERATION_NOT_FOUND';end if;$old$;
begin
 select pg_get_functiondef('public.win_ops_control(text,jsonb)'::regprocedure) into d;
 if position('EVENT_REGISTRATION' in d)>0 then return;end if;
 if position(void_anchor in d)=0 or position(correction_anchor in d)=0 then raise exception 'EVENT_CASH_BASE_CHANGED';end if;
 d=replace(d,void_anchor,$new$m.reference_type in ('OPERATION','BAR_ORDER','COURT_PAYMENT','EVENT_REGISTRATION')$new$);
 execute replace(d,correction_anchor,correction_anchor||$new$
  if m.reference_type='EVENT_REGISTRATION' then raise exception 'EDIT_AT_ORIGIN';end if;$new$);
end $cash_control$;

do $$begin
 if to_regprocedure('public.win_events_history_base_context(uuid)') is null then
  alter function public.win_reception_history_context(uuid) rename to win_events_history_base_context;
 end if;
end $$;
create or replace function public.win_reception_history_context(mid uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce((select jsonb_build_object('client',c.name,'activity',e.data->>'name','date',e.date,
  'start',e.data->>'start','duration',e.data->'duration','courts',e.data->'courts',
  'amount',m.amount_signed,'method',m.payment_method,'registeredAt',m.occurred_at,'author',u.display_name,
  'mixed',exists(select 1 from public.win_event_payments sibling join public.win_cash_movements sm on sm.id=sibling.id
    where sibling.payment_group=p.payment_group and sm.payment_method<>m.payment_method))
  from public.win_event_payments p join public.win_cash_movements m on m.id=p.id
  join public.win_event_registrations r on r.id=p.registration_id join public.win_event_editions e on e.id=r.edition_id
  join public.win_customers c on c.id=r.customer_id left join win_auth.login_accounts u on u.id=m.recorded_by
  where p.id=mid),public.win_events_history_base_context(mid))
$$;

do $history$
declare d text; anchor text:=$old$case when m.business_unit='SHOP' and m.kind='SALE' then 'TIENDA' else m.kind end$old$;
begin
 select pg_get_functiondef('public.win_ops_history(text,jsonb)'::regprocedure) into d;
 if position('EVENT_REGISTRATION' in d)>0 then return;end if;
 if position(anchor in d)=0 then raise exception 'EVENT_HISTORY_BASE_CHANGED';end if;
 d=replace(d,anchor,$new$case when m.reference_type='EVENT_REGISTRATION' then 'EVENTO' when m.business_unit='SHOP' and m.kind='SALE' then 'TIENDA' else m.kind end$new$);
 d=replace(d,$old$when rows.type='TIENDA' then 'Shop'$old$,$new$when rows.type='TIENDA' then 'Shop' when rows.type='EVENTO' then 'Eventos'$new$);
 d=replace(d,$old$when own_refund.id is not null then 'Devolución de ingreso'$old$,$new$when own_refund.id is not null then 'Devolución de ingreso'
  when rows.type='EVENTO' and rows.id like 'cash:%' then case when rows.amount<0 then 'Devolución de evento' else 'Cobro de evento' end$new$);
 execute d;
end $history$;

-- Decorate the current read model, preserving its existing Bar and Shop branches.
do $admin_events$
declare d text;
begin
 select pg_get_viewdef('public.win_admin_ledger'::regclass,true) into d;
 if position('win_event_payments' in d)>0 then return;end if;
 if position('LIVE_BAR_NATIVE' in d)=0 or position('win_admin_bar_kind_' in d)=0 then raise exception 'EVENT_ADMIN_BASE_CHANGED';end if;
 execute format($ddl$create or replace view public.win_admin_ledger with(security_invoker=true) as
 select l.id,l.shift_id,l.recorded_by,l.occurred_at,l.kind,l.business_unit,l.payment_method,l.amount_signed,l.note,l.business_date,
  case when e.id is not null then 'EVENTO' else l.operation_type end operation_type,
  l.author,l.source,l.origin_id,l.teacher_id,coalesce(e.date,l.activity_date) activity_date
 from (%s) l
 left join public.win_event_payments p on p.id::text=l.id and l.source='LIVE' and l.business_unit='EVENTS'
 left join public.win_event_registrations r on r.id=p.registration_id
 left join public.win_event_editions e on e.id=r.edition_id$ddl$,regexp_replace(d,';[[:space:]]*$',''));
end $admin_events$;

revoke all on function public.win_reception_history_context(uuid) from public,anon,authenticated;
grant execute on function public.win_reception_history_context(uuid) to service_role;

do $$declare f record;begin
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and (proname like 'win_events_%' or proname='win_calendar_rows') loop
  execute format('revoke all on function %s from public,anon,authenticated',f.signature);
  execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end $$;

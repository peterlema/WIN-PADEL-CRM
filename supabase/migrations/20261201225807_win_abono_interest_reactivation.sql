-- Evitar reactivar dos entradas activas de un mismo cliente/turno con un mensaje de validación.
create or replace function public.win_abono_desk_api(p_token text,p_action text,p jsonb default '{}') returns jsonb language plpgsql set search_path='' as $$
#variable_conflict use_variable
declare actor uuid;role_ text;s public.win_court_abonos;w public.win_calendar_waitlist;req uuid;prior public.win_calendar_requests;before_ jsonb;result_ jsonb;
 sid uuid;cid uuid;wid uuid;wd int;ct text;st time;dur int;dt date;txt text;state_ text;items jsonb;upcoming jsonb;vacancies jsonb;
begin
 actor=public.win_calendar_actor(p_token);
 select role into role_ from public.win_pin_session(p_token);
 if role_ not in('ADMIN','MANAGER','RECEPTION') then raise exception 'NOT_AUTHORIZED';end if;
 if p_action='list' then
  return jsonb_build_object('rows',coalesce((select jsonb_agg(public.win_abono_desk_row_(a) order by a.weekday,public.win_abono_minutes_(a.start_time),a.court,a.id) from public.win_court_abonos a),'[]'));
 end if;
 sid=nullif(p->>'abonoId','')::uuid;
 if sid is not null then
  select * into s from public.win_court_abonos where id=sid;
  if not found then raise exception 'ABONO_REQUIRED';end if;
  wd=s.weekday;ct=s.court;st=s.start_time;dur=s.duration_min;
 else
  wd=(p->>'weekday')::int;ct=p->>'court';st=nullif(p->>'start','')::time;dur=(p->>'duration')::int;
 end if;
 if p_action in('slot','interest.add') and (wd is null or wd not between 1 and 7 or ct is null or ct not in('C1','C2','C3','C4') or st is null or extract(second from st)<>0 or extract(minute from st)::int%15<>0 or dur is null or dur not between 15 and 720 or dur%15<>0
  or public.win_abono_minutes_(st)<coalesce((select value from public.win_settings where key='GRID_OPEN_MIN'),480) or public.win_abono_minutes_(st)+dur>coalesce((select value from public.win_settings where key='GRID_CLOSE_MIN'),1500)) then raise exception 'WAITLIST_INVALID';end if;
 if p_action='slot' then return jsonb_build_object('rows',public.win_abono_slot_interests_(wd,ct,st,dur));end if;
 if p_action='detail' then
  if sid is null then raise exception 'ABONO_REQUIRED';end if;
  -- Consultar próximas fechas no materializa ocurrencias ni toma reservas.
  select coalesce(jsonb_agg(x order by x->>'date',x->>'start'),'[]') into upcoming from jsonb_array_elements(public.win_calendar_rows(public.win_config_today_(),public.win_config_today_()+84)) x where x->>'abonoId'=sid::text;
  select coalesce(jsonb_agg(jsonb_build_object('date',sk.skip_date,'reason',sk.reason,'createdAt',sk.created_at,'author',u.display_name,
   'free',not exists(select 1 from jsonb_array_elements(public.win_calendar_rows(sk.skip_date,sk.skip_date)) x where x->>'status'<>'CANCELLED' and x->>'court'=s.court
    and (x->>'startsAt')::timestamptz<public.win_courts_starts_at_(sk.skip_date,s.start_time)+make_interval(mins=>s.duration_min)
    and (x->>'endsAt')::timestamptz>public.win_courts_starts_at_(sk.skip_date,s.start_time))) order by sk.skip_date),'[]') into vacancies
  from public.win_court_abono_skips sk join win_auth.login_accounts u on u.id=sk.created_by where sk.abono_id=sid and sk.skip_date between public.win_config_today_() and public.win_config_today_()+84;
  return jsonb_build_object('series',public.win_abono_desk_row_(s),'occurrences',upcoming,'vacancies',vacancies,
   'notes',coalesce((select jsonb_agg(to_jsonb(n)||jsonb_build_object('author',u.display_name) order by n.created_at desc,n.id) from public.win_abono_notes n join win_auth.login_accounts u on u.id=n.created_by where n.abono_id=sid),'[]'),
   'absences',coalesce((select jsonb_agg(to_jsonb(sk)||jsonb_build_object('author',u.display_name) order by sk.skip_date desc) from public.win_court_abono_skips sk join win_auth.login_accounts u on u.id=sk.created_by where sk.abono_id=sid),'[]'),
   'interests',public.win_abono_slot_interests_(s.weekday,s.court,s.start_time,s.duration_min),
   'payments',coalesce((select jsonb_agg(x order by x->>'paidAt' desc) from(select jsonb_build_object('date',coalesce(cp.occurrence_date,b.business_date),'paidAt',cp.paid_at,'amount',cp.amount,'method',cp.method,'author',u.display_name) x from public.win_court_payments cp left join public.win_court_bookings b on b.id=cp.booking_id join win_auth.login_accounts u on u.id=cp.recorded_by where cp.abono_id=sid or b.source_abono_id=sid order by cp.paid_at desc limit 100)pays),'[]'),
   'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.occurred_at desc) from(select au.action,au.occurred_at,u.display_name author,au.detail from public.win_cash_audit au join win_auth.login_accounts u on u.id=au.actor_id
    where au.entity_type='CALENDAR' and (au.entity_id=sid::text or (au.detail->'after'->>'slot_weekday'=s.weekday::text and au.detail->'after'->>'slot_start'=s.start_time::text and au.detail->'after'->>'court'=s.court and au.detail->'after'->>'duration_min'=s.duration_min::text) or au.detail->>'abonoId'=sid::text or au.detail->'after'->>'abonoId'=sid::text or au.entity_id in(select b.id::text from public.win_court_bookings b where b.source_abono_id=sid)) order by au.occurred_at desc limit 100)h),'[]'));
 end if;
 if p_action not in('note.add','interest.add','interest.status') then raise exception 'ACTION_INVALID';end if;
 actor=public.win_calendar_actor(p_token,'CREATE');req=nullif(p->>'requestId','')::uuid;
 if req is null then raise exception 'REQUEST_REQUIRED';end if;
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 select * into prior from public.win_calendar_requests where request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>'abonoDesk.'||p_action or prior.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;
  return prior.result;
 end if;
 txt=btrim(coalesce(p->>'text',p->>'note',''));
 if p_action='note.add' then
  if sid is null then raise exception 'ABONO_REQUIRED';end if;
  if length(txt) not between 1 and 1000 then raise exception 'ABONO_NOTE_REQUIRED';end if;
  dt=nullif(p->>'date','')::date;
  if dt is not null and (dt<s.starts_on or (s.ends_on is not null and dt>s.ends_on) or extract(isodow from dt)::int<>s.weekday) then raise exception 'ABONO_NOTE_DATE_INVALID';end if;
  insert into public.win_abono_notes(abono_id,occurrence_date,text,created_by) values(sid,dt,txt,actor) returning to_jsonb(win_abono_notes.*) into result_;
 elsif p_action='interest.add' then
  cid=nullif(p->>'customerId','')::uuid;
  if cid is null or not exists(select 1 from public.win_customers where id=cid) then raise exception 'ABONO_EXISTING_CUSTOMER_REQUIRED';end if;
  if length(txt)>400 then raise exception 'NOTE_TOO_LONG';end if;
  select * into w from public.win_calendar_waitlist where customer_id=cid and slot_weekday=wd and court=ct and slot_start=st and duration_min=dur and status in('PENDING','CONTACTED','OFFERED','ACCEPTED');
  if found then raise exception 'ABONO_INTEREST_EXISTS';end if;
  insert into public.win_calendar_waitlist(customer_id,weekdays,windows,duration_min,court,note,status,slot_weekday,slot_start,slot_abono_id,created_by)
  values(cid,array[wd],jsonb_build_array(jsonb_build_object('from',to_char(st,'HH24:MI'),'to',to_char(st+make_interval(mins=>dur),'HH24:MI'))),dur,ct,txt,'PENDING',wd,st,sid,actor) returning * into w;
  result_=to_jsonb(w);
 else
  wid=nullif(p->>'id','')::uuid;state_=p->>'status';
  if state_ is null or state_ not in('PENDING','CONTACTED','OFFERED','ACCEPTED','REJECTED','WITHDRAWN') or length(txt)>400 then raise exception 'WAITLIST_INVALID';end if;
  select * into w from public.win_calendar_waitlist where id=wid and slot_weekday is not null for update;
  if not found then raise exception 'WAITLIST_INVALID';end if;
  if sid is not null and (w.slot_weekday<>s.weekday or w.slot_start<>s.start_time or w.court<>s.court or w.duration_min<>s.duration_min) then raise exception 'WAITLIST_INVALID';end if;
  if state_ in('PENDING','CONTACTED','OFFERED','ACCEPTED') and exists(select 1 from public.win_calendar_waitlist other where other.id<>w.id and other.customer_id=w.customer_id and other.slot_weekday=w.slot_weekday and other.court=w.court and other.slot_start=w.slot_start and other.duration_min=w.duration_min and other.status in('PENDING','CONTACTED','OFFERED','ACCEPTED')) then raise exception 'ABONO_INTEREST_EXISTS';end if;
  sid=coalesce(sid,w.slot_abono_id);before_=to_jsonb(w);
  update public.win_calendar_waitlist set status=state_,updated_at=now() where id=wid returning to_jsonb(win_calendar_waitlist.*) into result_;
 end if;
 insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail) values(actor,'CALENDAR_ABONO_DESK_'||upper(replace(p_action,'.','_')),'CALENDAR',coalesce(sid::text,result_->>'id'),jsonb_build_object('abonoId',sid,'before',before_,'after',result_,'note',txt));
 insert into public.win_calendar_requests(request_id,actor_id,action,payload,result) values(req,actor,'abonoDesk.'||p_action,p,result_);
 return result_;
end$$;

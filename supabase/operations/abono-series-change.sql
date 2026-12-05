-- Each schedule change starts a new segment. The customer, prior segments, and financial records keep their IDs.
alter table public.win_court_abonos add column previous_abono_id uuid references public.win_court_abonos(id);
create unique index win_abono_successor_uq on public.win_court_abonos(previous_abono_id) where previous_abono_id is not null;

create function public.win_abono_schedule_(s public.win_court_abonos) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',s.id,'court',s.court,'weekday',s.weekday,'start',to_char(s.start_time,'HH24:MI'),
  'duration',s.duration_min,'startsOn',s.starts_on,'endsOn',s.ends_on)
$$;

create function public.win_abono_series_preview_(s public.win_court_abonos,p jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare cut date; old_first date; first_ date; court_ text; start_ time; duration_ integer; day_ integer;
 mode_ text:=coalesce(p->>'mode','CHANGE'); reason_ text:=btrim(coalesce(p->>'reason',''));
 before_ jsonb; after_ jsonb; review_ jsonb; conflict_ jsonb; retained_conflict jsonb; affected_ jsonb; preview_ jsonb;
begin
 if mode_ not in('CHANGE','END') or length(reason_)>400 or coalesce(p->>'effectiveDate','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'ABONO_SERIES_DATE_INVALID';end if;
 cut=(p->>'effectiveDate')::date;
 if cut<greatest(s.starts_on,public.win_config_today_()) or (s.ends_on is not null and cut>s.ends_on) then raise exception 'ABONO_SERIES_DATE_INVALID';end if;
 old_first=cut+(s.weekday-extract(isodow from cut)::int+7)%7;
 if (s.ends_on is not null and old_first>s.ends_on) or public.win_courts_starts_at_(old_first,s.start_time)<=now() then raise exception 'ABONO_SERIES_DATE_INVALID';end if;
 before_=public.win_abono_schedule_(s);
 if mode_='CHANGE' then
  court_=p->>'court';
  if court_ is null or court_ not in('C1','C2','C3','C4') or coalesce(p->>'firstDate','')!~'^\d{4}-\d{2}-\d{2}$'
   or coalesce(p->>'start','')!~'^([01][0-9]|2[0-3]):(00|15|30|45)$' or coalesce(p->>'duration','')!~'^\d{1,3}$' then raise exception 'BOOKING_INVALID';end if;
  first_=(p->>'firstDate')::date;start_=(p->>'start')::time;duration_=(p->>'duration')::int;day_=extract(isodow from first_)::int;
  if first_<cut or (s.ends_on is not null and first_>s.ends_on) or public.win_courts_starts_at_(first_,start_)<=now() then raise exception 'ABONO_SERIES_DATE_INVALID';end if;
  if duration_ not between 15 and 720 or duration_%15<>0 then raise exception 'BOOKING_INVALID';end if;
  if public.win_abono_minutes_(start_)<coalesce((select value from public.win_settings where key='GRID_OPEN_MIN'),480)
   or public.win_abono_minutes_(start_)+duration_>coalesce((select value from public.win_settings where key='GRID_CLOSE_MIN'),1500) then raise exception 'OUTSIDE_HOURS';end if;
  if first_=old_first and court_=s.court and start_=s.start_time and duration_=s.duration_min then raise exception 'ABONO_SERIES_UNCHANGED';end if;
  after_=jsonb_build_object('id',null,'court',court_,'weekday',day_,'start',to_char(start_,'HH24:MI'),'duration',duration_,'startsOn',first_,'endsOn',s.ends_on);
 else
  after_=before_||jsonb_build_object('endsOn',cut-1);
 end if;

 -- Existing future exceptions and financial references need an explicit review before changing their schedule.
 with protected as (
  select coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date) date,b.business_date actual_date,b.id,b.court,b.start_time,b.duration_min,
   case when exists(select 1 from public.win_court_payments cp where cp.booking_id=b.id)
         or exists(select 1 from public.win_calendar_allocations al where al.booking_id=b.id)
         or exists(select 1 from public.win_calendar_prior_payments pp where pp.booking_id=b.id) then 'PAYMENT'
        when b.status<>'CONFIRMED' then 'CANCELLED'
        when b.performed_at is not null or b.starts_at<=now() then 'PERFORMED'
        when b.lesson ? 'abonoOccurrenceDate' or b.court<>s.court or b.start_time<>s.start_time or b.duration_min<>s.duration_min then 'OVERRIDE'
        when exists(select 1 from public.win_ops_records o where o.booking_id=b.id) then 'OPERATION'
        when exists(select 1 from public.win_bar_orders bo where bo.status='OPEN' and bo.destination='COURT'
          and (bo.booking_id=b.id or (bo.booking_id is null and bo.court=b.court and bo.court_date=b.business_date and bo.court_start=b.start_time))) then 'LINKED_ACCOUNT'
        when mode_='CHANGE' and s.ends_on is not null and first_+(b.business_date-old_first)>s.ends_on then 'END_LIMIT' end source
  from public.win_court_bookings b where b.source_abono_id=s.id and coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date)>=cut
   and (s.ends_on is null or coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date)<=s.ends_on)
  union all select sk.skip_date,sk.skip_date,null,s.court,s.start_time,s.duration_min,'SKIP'
  from public.win_court_abono_skips sk where sk.abono_id=s.id and sk.skip_date>=cut and (s.ends_on is null or sk.skip_date<=s.ends_on)
  union all select cp.occurrence_date,cp.occurrence_date,null,s.court,s.start_time,s.duration_min,'PAYMENT'
  from public.win_court_payments cp where cp.abono_id=s.id and cp.occurrence_date>=cut and (s.ends_on is null or cp.occurrence_date<=s.ends_on)
  union all select greatest(o.payment_date,o.activity_date),greatest(o.payment_date,o.activity_date),o.booking_id,s.court,s.start_time,s.duration_min,'OPERATION'
  from public.win_ops_records o where o.abono_id=s.id and greatest(o.payment_date,o.activity_date)>=cut
   and (s.ends_on is null or greatest(o.payment_date,o.activity_date)<=s.ends_on) and o.status='ACTIVE'
  union all select sy.starts_on,sy.starts_on,sy.id,sy.court,sy.start_time,sy.duration_min,'SUCCESSOR'
  from public.win_court_abonos sy where sy.previous_abono_id=s.id
 )
 select jsonb_build_object('source',x.source,'id',coalesce(x.id,s.id),'kind','ABONO','name',s.customer_name,
  'date',x.date,'actualDate',x.actual_date,'court',x.court,'start',to_char(x.start_time,'HH24:MI'),'end',to_char(x.start_time+make_interval(mins=>x.duration_min),'HH24:MI'))
 into review_ from protected x where x.source is not null order by x.date,case when x.source='PAYMENT' then 0 else 1 end,x.source,x.id limit 1;

 if review_ is null and mode_='CHANGE' then
  conflict_=public.win_calendar_slot_conflict_(court_,first_,s.ends_on,day_,start_,duration_,s.id);
  -- A prior occurrence moved into the new period still occupies its actual slot.
  select jsonb_build_object('source','BOOKING','id',b.id,'kind','ABONO','name',b.holder,'date',b.business_date,'court',b.court,
   'start',to_char(b.start_time,'HH24:MI'),'end',to_char(b.start_time+make_interval(mins=>b.duration_min),'HH24:MI'))
  into retained_conflict from public.win_court_bookings b
  where b.source_abono_id=s.id and b.status='CONFIRMED' and coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date)<cut
   and b.court=court_ and b.business_date>=first_ and (s.ends_on is null or b.business_date<=s.ends_on)
   and extract(isodow from b.business_date)::int=day_
   and public.win_abono_minutes_(b.start_time)<public.win_abono_minutes_(start_)+duration_
   and public.win_abono_minutes_(start_)<public.win_abono_minutes_(b.start_time)+b.duration_min
  order by b.business_date,b.start_time,b.id limit 1;
  if retained_conflict is not null and (conflict_ is null or retained_conflict->>'date'<conflict_->>'date') then conflict_=retained_conflict;end if;
  if conflict_ is null then
   select jsonb_build_object('source','AVAILABILITY','id','availability:'||v.business_date||':'||v.court,'kind','DISPONIBILIDAD','name','Horario especial de cancha',
    'date',v.business_date,'court',v.court,'start',to_char(start_,'HH24:MI'),'end',to_char(start_+make_interval(mins=>duration_),'HH24:MI'))
   into conflict_ from public.win_ops_availability v
   where v.court=court_ and v.business_date>=first_ and (s.ends_on is null or v.business_date<=s.ends_on)
    and extract(isodow from v.business_date)::int=day_
    and (public.win_courts_starts_at_(v.business_date,start_)<v.starts_at or public.win_courts_starts_at_(v.business_date,start_)+make_interval(mins=>duration_)>v.ends_at)
   order by v.business_date limit 1;
  end if;
 end if;

 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'date',b.business_date,'revision',b.revision,
  'targetDate',case when mode_='CHANGE' then first_+(b.business_date-old_first) end) order by b.business_date,b.id),'[]')
 into affected_ from public.win_court_bookings b
 where b.source_abono_id=s.id and coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date)>=cut
  and (s.ends_on is null or coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date)<=s.ends_on);
 preview_=jsonb_build_object('mode',mode_,'effectiveDate',cut,'before',before_,'after',after_,'conflict',conflict_,'review',review_,
  'canSave',conflict_ is null and review_ is null,'affected',affected_);
 return preview_||jsonb_build_object('previewToken',md5((preview_||jsonb_build_object('reason',reason_))::text));
end $$;

create function public.win_abono_series_change_(p_token text,p_action text,p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare actor uuid; role_ text; s public.win_court_abonos; successor public.win_court_abonos; prior public.win_calendar_requests;
 sid uuid; req uuid; preview_ jsonb; next_ jsonb; result_ jsonb; item jsonb; cut date; dst date; reason_ text;
 mode_ text:=coalesce(p->>'mode','CHANGE');
begin
 if p_action is null or p_action not in('series.preview','series.change') then raise exception 'ACTION_INVALID';end if;
 actor=public.win_calendar_actor(p_token,case when mode_='END' then 'CANCEL' else 'CREATE' end);
 select role into role_ from public.win_pin_session(p_token);
 if role_ not in('ADMIN','MANAGER','RECEPTION') then raise exception 'NOT_AUTHORIZED';end if;
 sid=nullif(p->>'abonoId','')::uuid;
 if p_action='series.change' then
  req=nullif(p->>'requestId','')::uuid;if req is null then raise exception 'REQUEST_REQUIRED';end if;
  perform pg_catalog.pg_advisory_xact_lock(438011,2);
  select * into prior from public.win_calendar_requests where request_id=req;
  if found then
   if prior.actor_id<>actor or prior.action<>'abonoDesk.series.change' or prior.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;
   return prior.result;
  end if;
  select * into s from public.win_court_abonos where id=sid for update;
 else
  select * into s from public.win_court_abonos where id=sid;
 end if;
 if not found then raise exception 'ABONO_REQUIRED';end if;
 preview_=public.win_abono_series_preview_(s,p);
 if p_action='series.preview' then return preview_;end if;
 if preview_->'review'<>'null'::jsonb then raise exception 'ABONO_SERIES_REVIEW' using detail=(preview_->'review')::text;end if;
 if preview_->'conflict'<>'null'::jsonb then raise exception 'ABONO_CONFLICT' using detail=(preview_->'conflict')::text;end if;
 if p->>'previewToken' is distinct from preview_->>'previewToken' then raise exception 'ABONO_SERIES_PREVIEW_CHANGED';end if;

 cut=(preview_->>'effectiveDate')::date;next_=preview_->'after';reason_=nullif(btrim(p->>'reason'),'');
 reason_=coalesce(reason_,case when mode_='END' then 'Finalización desde la ficha del abono' else 'Cambio de horario desde la ficha del abono' end);
 update public.win_court_abonos set ends_on=cut-1,ended_by=actor,ended_at=now(),end_reason=reason_ where id=s.id;
 if mode_='END' then
  update public.win_court_bookings set status='CANCELLED',cancelled_by=actor,cancelled_at=now(),cancel_reason=reason_,revision=revision+1
  where id in(select (x->>'id')::uuid from jsonb_array_elements(preview_->'affected') x);
  insert into public.win_calendar_opportunities(waitlist_id,abono_id,available_from)
  select w.id,s.id,cut from public.win_calendar_waitlist w where w.status in('PENDING','CONTACTED') and s.weekday=any(w.weekdays)
   and (w.court is null or w.court=s.court) and w.duration_min<=s.duration_min
   and exists(select 1 from jsonb_array_elements(w.windows) x
    where public.win_abono_minutes_((x->>'from')::time)<=public.win_abono_minutes_(s.start_time)
     and public.win_abono_minutes_((x->>'to')::time)>=public.win_abono_minutes_(s.start_time)+w.duration_min)
  on conflict do nothing;
 else
  -- Create a non-occupying segment while moving unencumbered, future booking IDs; the guard validates its full interval on activation.
  insert into public.win_court_abonos(request_id,court,weekday,start_time,duration_min,customer_name,customer_whatsapp,expected_method,
   starts_on,ends_on,note,created_by,customer_id,agreed_amount,calendar_managed,pricing,previous_abono_id)
  values(req,next_->>'court',(next_->>'weekday')::int,(next_->>'start')::time,(next_->>'duration')::int,s.customer_name,s.customer_whatsapp,s.expected_method,
   (next_->>'startsOn')::date,(next_->>'startsOn')::date-1,s.note,actor,s.customer_id,s.agreed_amount,s.calendar_managed,s.pricing,s.id)
  returning * into successor;
  for item in select x from jsonb_array_elements(preview_->'affected') x loop
   dst=(item->>'targetDate')::date;
   update public.win_court_bookings set source_abono_id=successor.id,business_date=dst,court=successor.court,start_time=successor.start_time,
    duration_min=successor.duration_min,starts_at=public.win_courts_starts_at_(dst,successor.start_time),
    ends_at=public.win_courts_starts_at_(dst,successor.start_time)+make_interval(mins=>successor.duration_min),revision=revision+1
   where id=(item->>'id')::uuid;
  end loop;
  update public.win_court_abonos set ends_on=s.ends_on where id=successor.id returning * into successor;
  next_=public.win_abono_schedule_(successor);
 end if;
 result_=jsonb_build_object('saved',true,'abonoId',coalesce(successor.id,s.id),'previousAbonoId',case when mode_='CHANGE' then s.id else s.previous_abono_id end,
  'before',preview_->'before','after',next_,'effectiveDate',cut,'mode',mode_);
 insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)
 values(actor,case when mode_='END' then 'CALENDAR_ABONO_SERIES_END' else 'CALENDAR_ABONO_SERIES_CHANGE' end,'CALENDAR',s.id::text,
  result_||jsonb_build_object('note',reason_,'occurrences',preview_->'affected'));
 insert into public.win_calendar_requests(request_id,actor_id,action,payload,result) values(req,actor,'abonoDesk.series.change',p,result_);
 return result_;
end $$;

create function public.win_abono_series_detail_(sid uuid, baseline jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$
 with recursive ancestors as (
  select id,previous_abono_id from public.win_court_abonos where id=sid
  union all select a.id,a.previous_abono_id from public.win_court_abonos a join ancestors x on a.id=x.previous_abono_id
 ), lineage as (
  select id from ancestors where previous_abono_id is null
  union all select a.id from public.win_court_abonos a join lineage x on a.previous_abono_id=x.id
 ), ids as (
  select array_agg(id) all_ from lineage
 ), history as (
  select e.item from jsonb_array_elements(coalesce(baseline->'history','[]')) e(item)
  union
  select jsonb_build_object('action',au.action,'occurred_at',au.occurred_at,'author',u.display_name,'detail',au.detail)
  from public.win_cash_audit au join win_auth.login_accounts u on u.id=au.actor_id cross join ids
  where au.entity_type='CALENDAR' and (au.entity_id in(select l.id::text from lineage l) or au.detail->>'abonoId' in(select l.id::text from lineage l)
   or au.detail->'after'->>'abonoId' in(select l.id::text from lineage l) or au.entity_id in(select b.id::text from public.win_court_bookings b where b.source_abono_id=any(ids.all_)))
 ), extra as (
  select jsonb_build_object(
   'seriesHistory',(select coalesce(jsonb_agg(public.win_abono_schedule_(a) order by a.starts_on,a.id),'[]') from public.win_court_abonos a where a.id=any(ids.all_)),
   'history',(select coalesce(jsonb_agg(x.item order by x.item->>'occurred_at' desc),'[]') from (select item from history order by item->>'occurred_at' desc limit 100)x),
   'notes',(select coalesce(jsonb_agg(to_jsonb(n)||jsonb_build_object('author',u.display_name) order by n.created_at desc,n.id),'[]')
    from public.win_abono_notes n join win_auth.login_accounts u on u.id=n.created_by where n.abono_id=any(ids.all_)),
   'absences',(select coalesce(jsonb_agg(to_jsonb(sk)||jsonb_build_object('author',u.display_name) order by sk.skip_date desc),'[]')
    from public.win_court_abono_skips sk join win_auth.login_accounts u on u.id=sk.created_by where sk.abono_id=any(ids.all_)),
   'payments',(select coalesce(jsonb_agg(p.item order by p.paid_at desc,p.id),'[]') from(
    select cp.id,cp.paid_at,jsonb_build_object('date',coalesce(cp.occurrence_date,b.business_date),'paidAt',cp.paid_at,
     'amount',cp.amount,'method',cp.method,'author',u.display_name) item
    from public.win_court_payments cp left join public.win_court_bookings b on b.id=cp.booking_id
    join win_auth.login_accounts u on u.id=cp.recorded_by
    where cp.abono_id=any(ids.all_) or b.source_abono_id=any(ids.all_) order by cp.paid_at desc,cp.id limit 100)p),
   'historicalBookings',(select coalesce(jsonb_agg(public.win_calendar_json(x.booking) order by x.business_date desc,x.id),'[]') from(
    select b booking,b.business_date,b.id from public.win_court_bookings b
    where b.source_abono_id=any(ids.all_) and (b.business_date<public.win_config_today_() or b.status<>'CONFIRMED' or b.performed_at is not null)
    order by b.business_date desc,b.id limit 100)x)
  ) detail from ids
 )
 select baseline||extra.detail from extra
$$;

alter function public.win_abono_desk_api(text,text,jsonb) rename to win_abono_desk_before_series_change;
create function public.win_abono_desk_api(p_token text,p_action text,p jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result_ jsonb;
begin
 if p_action in('series.preview','series.change') then return public.win_abono_series_change_(p_token,p_action,p);end if;
 result_=public.win_abono_desk_before_series_change(p_token,p_action,p);
 if p_action='detail' then result_=public.win_abono_series_detail_((p->>'abonoId')::uuid,result_);end if;
 return result_;
end $$;

revoke all on function public.win_abono_schedule_(public.win_court_abonos),public.win_abono_series_preview_(public.win_court_abonos,jsonb),
 public.win_abono_series_change_(text,text,jsonb),public.win_abono_series_detail_(uuid,jsonb),public.win_abono_desk_api(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.win_abono_schedule_(public.win_court_abonos),public.win_abono_series_preview_(public.win_court_abonos,jsonb),
 public.win_abono_series_change_(text,text,jsonb),public.win_abono_series_detail_(uuid,jsonb),public.win_abono_desk_api(text,text,jsonb) to service_role;

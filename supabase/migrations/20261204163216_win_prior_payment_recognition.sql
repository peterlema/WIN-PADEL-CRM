-- El reconocimiento salda una ocurrencia y no genera dinero en la caja de WIN.
create function public.win_prior_payment_cutover_() returns date
language sql immutable set search_path='' as $$
 select date '2026-12-03'
$$;

create table public.win_prior_payment_settings (
 singleton boolean primary key default true check (singleton),
 enabled boolean not null,
 updated_by uuid references win_auth.login_accounts(id),
 updated_at timestamptz not null default now()
);
insert into public.win_prior_payment_settings (enabled) values (true);

create table public.win_calendar_prior_payments (
 booking_id uuid primary key references public.win_court_bookings(id),
 amount numeric(12,2) not null check (amount>0 and amount<=1000000000),
 paid_date date not null check (paid_date<=public.win_prior_payment_cutover_()),
 observation text not null default '' check (length(observation)<=400),
 recognized_by uuid not null references win_auth.login_accounts(id),
 recognized_at timestamptz not null default now()
);

alter table public.win_prior_payment_settings enable row level security;
alter table public.win_calendar_prior_payments enable row level security;
revoke all on public.win_prior_payment_settings, public.win_calendar_prior_payments from public, anon, authenticated;
grant select, update on public.win_prior_payment_settings to service_role;
grant select, insert on public.win_calendar_prior_payments to service_role;

create function public.win_calendar_prior_payment_amount_(booking_ uuid) returns numeric
language sql stable set search_path='' as $$
 select coalesce((select p.amount from public.win_calendar_prior_payments p where p.booking_id=booking_),0)
$$;

create function public.win_calendar_prior_payment_json_(p public.win_calendar_prior_payments) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('amount',p.amount,'paidDate',p.paid_date,'reason',p.observation,
  'source','Pago anterior a WIN','recognizedAt',p.recognized_at,
  'recognizedBy',(select a.display_name from win_auth.login_accounts a where a.id=p.recognized_by))
$$;

create function public.win_calendar_prior_payment_fields_(booking_ uuid,item jsonb) returns jsonb
language sql stable set search_path='' as $$
 select item||jsonb_build_object(
  'paidInWin',coalesce((item->>'paid')::numeric,0)-coalesce(p.amount,0),
  'priorPayment',case when p.booking_id is not null then public.win_calendar_prior_payment_json_(p) end,
  'priorPaymentCutoverDate',public.win_prior_payment_cutover_(),
  'canRecognizePriorPayment',coalesce(
   p.booking_id is null and item->>'status' in ('SCHEDULED','PERFORMED')
   and (item->>'balance')::numeric>0 and item->>'price' is not null
   and (select s.enabled from public.win_prior_payment_settings s where s.singleton),false))
 from (select 1) as row_ left join public.win_calendar_prior_payments p on p.booking_id=booking_
$$;

-- Preserve the existing calculation for WIN collections, discounts and projections.
do $payment_models$
declare
 definition_ text;
 amount_assignment constant text:='paid_=cash_+transfer_;';
begin
 select pg_get_functiondef('public.win_calendar_paid(uuid)'::regprocedure) into definition_;
 execute replace(definition_,'FUNCTION public.win_calendar_paid(','FUNCTION public.win_calendar_paid_in_win_(');
 select pg_get_functiondef('public.win_calendar_price_state(public.win_court_bookings,numeric,numeric)'::regprocedure) into definition_;
 if length(definition_)-length(replace(definition_,amount_assignment,''))<>length(amount_assignment) then
  raise exception 'PRIOR_PAYMENT_PRICE_DEFINITION_CHANGED';
 end if;
 execute replace(definition_,amount_assignment,'paid_=cash_+transfer_+public.win_calendar_prior_payment_amount_(b.id);');
 select pg_get_functiondef('public.win_calendar_json(public.win_court_bookings)'::regprocedure) into definition_;
 execute replace(definition_,'FUNCTION public.win_calendar_json(','FUNCTION public.win_calendar_prior_payment_base_json_(');
 select pg_get_functiondef('public.win_calendar_rows(date,date)'::regprocedure) into definition_;
 execute replace(definition_,'FUNCTION public.win_calendar_rows(','FUNCTION public.win_calendar_prior_payment_base_rows_(');
end
$payment_models$;

create or replace function public.win_calendar_paid(id_ uuid) returns numeric
language sql stable set search_path='' as $$
 select public.win_calendar_paid_in_win_(id_)+public.win_calendar_prior_payment_amount_(id_)
$$;

create or replace function public.win_calendar_json(b public.win_court_bookings) returns jsonb
language sql stable set search_path='' as $$
 select case when b.kind='RESERVA' then public.win_calendar_prior_payment_fields_(b.id,item) else item end
 from (select public.win_calendar_prior_payment_base_json_(b) as item) as base
$$;

create or replace function public.win_calendar_rows(d1 date,d2 date) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(case when left(item->>'id',2)='a:'
  then public.win_calendar_prior_payment_fields_(null,item) else item end order by ord),'[]'::jsonb)
 from jsonb_array_elements(public.win_calendar_prior_payment_base_rows_(d1,d2))
 with ordinality as source(item,ord)
$$;

create function public.win_calendar_prior_payment_api_(p_token text,p_action text,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
 actor uuid;
 role_ text;
 req uuid;
 prior public.win_calendar_requests;
 config_ public.win_prior_payment_settings;
 previous_config public.win_prior_payment_settings;
 booking_ public.win_court_bookings;
 date_ date;
 observation_ text;
 id_ text;
 virtual_ boolean:=false;
 amount_ numeric;
 balance_ numeric;
 before_ jsonb;
 result_ jsonb;
begin
 select s.account_id,s.role into actor,role_ from public.win_pin_session(p_token) s;
 if actor is null then raise exception 'SESSION_INVALID';end if;
 if role_ not in ('ADMIN','RECEPTION') or (p_action='prior-payment.configure' and role_<>'ADMIN') then
  raise exception 'NOT_AUTHORIZED';
 end if;
 if p_action='prior-payment.settings' then
  return jsonb_build_object('enabled',(select enabled from public.win_prior_payment_settings where singleton),
   'cutoverDate',public.win_prior_payment_cutover_());
 end if;
 if p_action not in ('prior-payment.configure','prior-payment.mark') then raise exception 'ACTION_INVALID';end if;
 if p_action='prior-payment.mark' then perform public.win_calendar_actor(p_token,'CREATE');end if;
 req=nullif(p->>'requestId','')::uuid;
 if req is null then raise exception 'REQUEST_REQUIRED';end if;

 -- Serialize with collection, payment adjustments, transfers and settings changes.
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 select * into prior from public.win_calendar_requests where request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>p_action or prior.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;
  return prior.result;
 end if;
 select * into config_ from public.win_prior_payment_settings where singleton;
 if p_action='prior-payment.configure' then
  if jsonb_typeof(p->'enabled') is distinct from 'boolean' then raise exception 'PRIOR_PAYMENT_SETTINGS_INVALID';end if;
  if config_.enabled is distinct from (p->>'enabled')::boolean then
   previous_config=config_;
   update public.win_prior_payment_settings set enabled=(p->>'enabled')::boolean,updated_by=actor,updated_at=now()
    where singleton returning * into config_;
   insert into public.win_config_audit (actor_id,action,entity_type,entity_id,before,after)
   values (actor,'UPDATE','SETTING','PRIOR_PAYMENT_ENABLED',to_jsonb(previous_config),to_jsonb(config_));
  end if;
  result_=jsonb_build_object('enabled',config_.enabled,'cutoverDate',public.win_prior_payment_cutover_());
 else
  if config_.enabled is distinct from true then raise exception 'PRIOR_PAYMENT_DISABLED';end if;
  if p->'confirmed' is distinct from 'true'::jsonb then raise exception 'PRIOR_PAYMENT_CONFIRMATION_REQUIRED';end if;
  if coalesce(p->>'paidDate','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'PRIOR_PAYMENT_DATE_INVALID';end if;
  begin
   date_=(p->>'paidDate')::date;
  exception when invalid_datetime_format or datetime_field_overflow then
   raise exception 'PRIOR_PAYMENT_DATE_INVALID';
  end;
  if date_>least(public.win_prior_payment_cutover_(),public.win_config_today_()) then
   raise exception 'PRIOR_PAYMENT_DATE_INVALID';
  end if;
  observation_=btrim(coalesce(p->>'reason',''));
  if length(observation_)>400 then raise exception 'NOTE_TOO_LONG';end if;
  id_=nullif(p->>'id','');
  if id_ is null or left(id_,3)='op:' then raise exception 'PRIOR_PAYMENT_NOT_ELIGIBLE';end if;
  if left(id_,2)='a:' then
   virtual_=not exists(select 1 from public.win_court_bookings b where b.source_abono_id=split_part(id_,':',2)::uuid
    and coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date)=split_part(id_,':',3)::date);
  end if;
  booking_=public.win_calendar_resolve(actor,id_);
  select * into booking_ from public.win_court_bookings b where b.id=booking_.id for update;
  if booking_.kind<>'RESERVA' or booking_.status<>'CONFIRMED' then raise exception 'PRIOR_PAYMENT_NOT_ELIGIBLE';end if;
  if public.win_calendar_prior_payment_amount_(booking_.id)>0 then raise exception 'PRIOR_PAYMENT_ALREADY_RECOGNIZED';end if;
  if p ? 'revision' and (p->>'revision')::int is distinct from
    (case when virtual_ then 0 else booking_.revision end) then
   raise exception 'STALE_REVISION';
  end if;
  before_=public.win_calendar_json(booking_);
  balance_=(before_->>'balance')::numeric;
  if before_->>'price' is null or balance_ is null or balance_<=0 then raise exception 'PRIOR_PAYMENT_NOT_ELIGIBLE';end if;
  if jsonb_typeof(p->'amount') is distinct from 'number' then raise exception 'PRIOR_PAYMENT_BALANCE_CHANGED';end if;
  amount_=(p->>'amount')::numeric;
  if amount_<=0 or amount_>least(balance_,1000000000) or amount_<>round(amount_,2)
   or (p ? 'expectedBalance' and (p->>'expectedBalance')::numeric is distinct from balance_) then
   raise exception 'PRIOR_PAYMENT_BALANCE_CHANGED';
  end if;
  insert into public.win_calendar_prior_payments (booking_id,amount,paid_date,observation,recognized_by)
   values (booking_.id,amount_,date_,observation_,actor);
  update public.win_court_bookings set revision=revision+1 where id=booking_.id returning * into booking_;
  result_=jsonb_build_object('booking',public.win_calendar_json(booking_));
  insert into public.win_cash_audit (actor_id,action,entity_type,entity_id,detail)
   values (actor,'CALENDAR_PRIOR_PAYMENT_RECOGNIZED','CALENDAR',booking_.id::text,
    jsonb_build_object('bookingId',booking_.id,'abonoId',booking_.source_abono_id,
     'before',before_,'after',result_->'booking','note',observation_,'financialWrites',false));
 end if;
 insert into public.win_calendar_requests (request_id,actor_id,action,payload,result) values (req,actor,p_action,p,result_);
 return result_;
exception when exclusion_violation then
 raise exception 'COURT_TAKEN';
end
$$;

-- A cancellation preserves the evidence. A skip or date transfer must be reviewed.
create function public.win_calendar_prior_payment_date_guard_() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.business_date is distinct from old.business_date and public.win_calendar_prior_payment_amount_(old.id)>0 then
  raise exception 'PRIOR_PAYMENT_TRANSFER_REVIEW';
 end if;
 return new;
end
$$;
create trigger win_calendar_prior_payment_date_guard before update of business_date on public.win_court_bookings
for each row execute function public.win_calendar_prior_payment_date_guard_();

create function public.win_calendar_prior_payment_skip_guard_() returns trigger
language plpgsql set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 if exists(select 1 from public.win_calendar_prior_payments p join public.win_court_bookings b on b.id=p.booking_id
  where b.source_abono_id=new.abono_id and coalesce((b.lesson->>'abonoOccurrenceDate')::date,b.business_date)=new.skip_date) then
  raise exception 'PRIOR_PAYMENT_TRANSFER_REVIEW';
 end if;
 return new;
end
$$;
create trigger win_calendar_prior_payment_skip_guard before insert or update on public.win_court_abono_skips
for each row execute function public.win_calendar_prior_payment_skip_guard_();

do $routes$
declare
 definition_ text;
 marker_ text;
begin
 select pg_get_functiondef('public.win_calendar_api(text,text,jsonb)'::regprocedure) into definition_;
 marker_=E'\nbegin\n';
 if strpos(definition_,marker_)=0 then raise exception 'PRIOR_PAYMENT_CALENDAR_DEFINITION_CHANGED';end if;
 execute overlay(definition_ placing
  E' if p_action in (''prior-payment.settings'',''prior-payment.configure'',''prior-payment.mark'') then\n  return public.win_calendar_prior_payment_api_(p_token,p_action,p);\n end if;\n'
  from strpos(definition_,marker_)+length(marker_) for 0);

 select pg_get_functiondef('public.win_abono_desk_api(text,text,jsonb)'::regprocedure) into definition_;
 marker_=E'\nbegin\n';
 if strpos(definition_,marker_)=0 then raise exception 'PRIOR_PAYMENT_ABONO_DEFINITION_CHANGED';end if;
 definition_=overlay(definition_ placing E' if p_action=''prior-payment.mark'' then\n  return public.win_calendar_prior_payment_api_(p_token,p_action,p);\n end if;\n'
  from strpos(definition_,marker_)+length(marker_) for 0);
 marker_='''occurrences'',upcoming,''vacancies'',vacancies,';
 if strpos(definition_,marker_)=0 then raise exception 'PRIOR_PAYMENT_ABONO_DEFINITION_CHANGED';end if;
 execute replace(definition_,marker_,marker_||
  '''priorPayments'',coalesce((select jsonb_agg(public.win_calendar_prior_payment_json_(recognition)||
    jsonb_build_object(''bookingId'',b.id,''date'',b.business_date) order by b.business_date desc,b.id)
    from public.win_calendar_prior_payments recognition join public.win_court_bookings b on b.id=recognition.booking_id
    where b.source_abono_id=sid),''[]''::jsonb),');

 select pg_get_functiondef('public.win_calendar_before_stabilization(text,text,jsonb)'::regprocedure) into definition_;
 marker_=E'if p_action=''skip'' then\n';
 if strpos(definition_,marker_)=0 then raise exception 'PRIOR_PAYMENT_SKIP_DEFINITION_CHANGED';end if;
 execute overlay(definition_ placing
  E'    if public.win_calendar_prior_payment_amount_(b.id)>0 then raise exception ''PRIOR_PAYMENT_TRANSFER_REVIEW'';end if;\n'
  from strpos(definition_,marker_)+length(marker_) for 0);

 select pg_get_functiondef('public.win_calendar_move(text,jsonb)'::regprocedure) into definition_;
 marker_='b=public.win_calendar_resolve(actor,p->>''id'');before_=public.win_calendar_json(b);';
 if strpos(definition_,marker_)=0 then raise exception 'PRIOR_PAYMENT_MOVE_DEFINITION_CHANGED';end if;
 execute replace(definition_,marker_,marker_||E'\n if dt<>b.business_date and public.win_calendar_prior_payment_amount_(b.id)>0 then\n  raise exception ''PRIOR_PAYMENT_TRANSFER_REVIEW'';\n end if;');

 -- Old collection clients still pass through the same booking/payment trigger.
 select pg_get_functiondef('public.win_calendar_payment_guard()'::regprocedure) into definition_;
 marker_='if b.calendar_managed then';
 if strpos(definition_,marker_)=0 then raise exception 'PRIOR_PAYMENT_GUARD_DEFINITION_CHANGED';end if;
 execute replace(definition_,marker_,E'if public.win_calendar_prior_payment_amount_(b.id)>0 and (public.win_calendar_price_state(b)->>''balance'')::numeric<=0 then\n  raise exception ''ALREADY_PAID'';\n end if;\n if b.calendar_managed or public.win_calendar_prior_payment_amount_(b.id)>0 then');

 select pg_get_functiondef('public.win_courts_pay(text,uuid,uuid,uuid,date,text,uuid,text)'::regprocedure) into definition_;
 marker_='select * into v_existing from public.win_court_payments';
 -- Some legacy versions omit the unused v_existing read. Lock before either target row.
 if strpos(definition_,marker_)=0 then marker_:='if p_booking_id is not null then';end if;
 if strpos(definition_,marker_)=0 then raise exception 'PRIOR_PAYMENT_LEGACY_DEFINITION_CHANGED';end if;
 execute overlay(definition_ placing E'perform pg_catalog.pg_advisory_xact_lock(438011,2);\n  '
  from strpos(definition_,marker_) for 0);

 select pg_get_functiondef('public.win_courts_day(text,date)'::regprocedure) into definition_;
 marker_='case when (x->>''paid'')::numeric>0 then jsonb_build_object(''monto'',x->''paid'',''metodo'',''MIXTO'') end';
 if strpos(definition_,marker_)=0 then raise exception 'PRIOR_PAYMENT_LEGACY_DEFINITION_CHANGED';end if;
 execute replace(definition_,marker_,'case when coalesce(x->>''paidInWin'',x->>''paid'')::numeric>0
  then jsonb_build_object(''monto'',coalesce(x->''paidInWin'',x->''paid''),''metodo'',''MIXTO'') end');
end
$routes$;

revoke all on function public.win_prior_payment_cutover_(),public.win_calendar_paid_in_win_(uuid),
 public.win_calendar_prior_payment_amount_(uuid),public.win_calendar_prior_payment_json_(public.win_calendar_prior_payments),
 public.win_calendar_prior_payment_fields_(uuid,jsonb),public.win_calendar_prior_payment_base_json_(public.win_court_bookings),
 public.win_calendar_prior_payment_base_rows_(date,date),public.win_calendar_prior_payment_api_(text,text,jsonb),
 public.win_calendar_prior_payment_date_guard_(),public.win_calendar_prior_payment_skip_guard_() from public,anon,authenticated;
grant execute on function public.win_prior_payment_cutover_(),public.win_calendar_paid_in_win_(uuid),
 public.win_calendar_prior_payment_amount_(uuid),public.win_calendar_prior_payment_json_(public.win_calendar_prior_payments),
 public.win_calendar_prior_payment_fields_(uuid,jsonb),public.win_calendar_prior_payment_base_json_(public.win_court_bookings),
 public.win_calendar_prior_payment_base_rows_(date,date),public.win_calendar_prior_payment_api_(text,text,jsonb),
 public.win_calendar_prior_payment_date_guard_(),public.win_calendar_prior_payment_skip_guard_() to service_role;

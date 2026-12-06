-- ADM-02 exclusively owns these tables/functions. No DDL, triggers or writes on source tables.
create table public.win_daily_control_reviews (
 business_date date primary key,
 status text not null default 'PENDING' check(status in ('PENDING','REVIEWED','OBSERVED')),
 source_key text not null check(source_key ~ '^[a-f0-9]{64}$'),
 version bigint not null default 0 check(version>=0),
 reviewed_by uuid references win_auth.login_accounts(id), reviewed_at timestamptz,
 note text not null default '' check(length(note)<=1000), invalidated_at timestamptz,
 updated_at timestamptz not null default clock_timestamp()
);
create table public.win_daily_control_events (
 id uuid primary key default gen_random_uuid(),
 business_date date not null references public.win_daily_control_reviews(business_date),
 event_type text not null check(event_type in ('REVIEW','INVALIDATED')),
 previous_status text not null check(previous_status in ('PENDING','REVIEWED','OBSERVED')),
 status text not null check(status in ('PENDING','REVIEWED','OBSERVED')),
 actor_id uuid not null references win_auth.login_accounts(id),
 occurred_at timestamptz not null default clock_timestamp(),
 note text not null check(length(note)<=1000),
 previous_source_key text not null, source_key text not null,
 version bigint not null, request_id uuid unique
);
create unique index win_daily_control_events_day on public.win_daily_control_events(business_date,version);
create table public.win_daily_control_requests (
 request_id uuid primary key, actor_id uuid not null references win_auth.login_accounts(id),
 payload jsonb not null, result jsonb not null, created_at timestamptz not null default clock_timestamp()
);
alter table public.win_daily_control_reviews enable row level security;
alter table public.win_daily_control_events enable row level security;
alter table public.win_daily_control_requests enable row level security;
revoke all on public.win_daily_control_reviews,public.win_daily_control_events,public.win_daily_control_requests from public,anon,authenticated,service_role;
grant select,insert,update on public.win_daily_control_reviews to service_role;
grant select,insert on public.win_daily_control_events,public.win_daily_control_requests to service_role;

create function public.win_daily_control_immutable_() returns trigger language plpgsql security invoker set search_path='' as $$
begin raise exception 'DAILY_CONTROL_IMMUTABLE';end $$;
create trigger daily_control_events_immutable before update or delete on public.win_daily_control_events for each row execute function public.win_daily_control_immutable_();
create trigger daily_control_requests_immutable before update or delete on public.win_daily_control_requests for each row execute function public.win_daily_control_immutable_();

create function public.win_daily_control_actor_(p_token text) returns uuid language plpgsql stable security invoker set search_path='' as $$
declare actor uuid;role_ text;
begin
 select account_id,role into actor,role_ from public.win_pin_session(p_token);
 if actor is null then raise exception 'SESSION_INVALID';end if;
 if role_ is distinct from 'ADMIN' or not public.win_can_access(actor,'CASH','VIEW')
  or not exists(select 1 from public.win_staff where user_id=actor and active)
 then raise exception 'NOT_AUTHORIZED';end if;
 return actor;
end $$;

-- Full source evidence, independent of UI pagination. xmin detects restored values after an UPDATE.
-- Audit rows and immutable financial identities additionally retain corrections/refunds/reversals.
-- This is a change token, never an amount or accounting calculation.
create function public.win_daily_control_key_(dt date) returns text language sql stable security invoker set search_path='' as $$
 with bounds as (
  select dt::timestamp at time zone 'America/Argentina/Buenos_Aires' starts,
   (dt+1)::timestamp at time zone 'America/Argentina/Buenos_Aires' ends
 ), cash_shifts as materialized (
  select s.*,s.xmin::text row_version from public.win_cash_shifts s where s.business_date=dt
 ), cash as materialized (
  select m.*,m.xmin::text row_version from public.win_cash_movements m where m.shift_id in(select id from cash_shifts)
 ), allocations as materialized (
  select a.*,a.xmin::text row_version from public.win_ops_allocations a
  where a.activity_date=dt or exists(select 1 from public.win_ops_records o where o.id=a.settlement_id and o.shift_id in(select id from cash_shifts))
 ), operations as materialized (
  select o.*,o.xmin::text row_version from public.win_ops_records o
  where o.shift_id in(select id from cash_shifts) or o.activity_date=dt or o.id in(select settlement_id from allocations)
 ), bar_shifts as materialized (
  select s.*,s.xmin::text row_version from public.win_bar_cash_shifts s,bounds b
  where s.opened_at<b.ends and coalesce(s.closed_at,'infinity'::timestamptz)>=b.starts
 ), bar_cash as materialized (
  select m.*,m.xmin::text row_version from public.win_bar_cash_movements m,bounds b
  where m.shift_id in(select id from bar_shifts) or (m.occurred_at>=b.starts and m.occurred_at<b.ends)
 ), corrections as materialized (
  select c.*,c.xmin::text row_version from public.win_ops_corrections c where c.movement_id in(select id from cash)
 ), bar_adjustments as materialized (
  select a.*,a.xmin::text row_version from public.win_bar_finance_adjustments a
  where a.movement_id in(select id from bar_cash) or a.order_id in(select order_id from bar_cash)
 ), evidence as (
  select 'cash_shift' domain,to_jsonb(s) item from cash_shifts s
  union all select 'cash',to_jsonb(m) from cash m
  union all select 'operation',to_jsonb(o) from operations o
  union all select 'allocation',to_jsonb(a) from allocations a
  union all select 'bar_shift',to_jsonb(s) from bar_shifts s
  union all select 'bar_cash',to_jsonb(m) from bar_cash m
  union all select 'bar_adjustment',to_jsonb(a) from bar_adjustments a
  union all select 'correction',to_jsonb(c) from corrections c
  union all select 'receipt',to_jsonb(r)||jsonb_build_object('row_version',r.xmin::text) from public.win_receipt_sharing r where r.movement_id in(select id from cash)
  union all select 'receipt_reference',to_jsonb(r)||jsonb_build_object('row_version',r.xmin::text) from public.win_ops_receipts r where r.movement_id in(select id from cash)
  union all select 'day_control',to_jsonb(d)||jsonb_build_object('row_version',d.xmin::text) from public.win_ops_day_controls d where d.business_date=dt
  union all select 'bar_payment',to_jsonb(p)||jsonb_build_object('row_version',p.xmin::text) from public.win_bar_order_payments p where p.order_id in(select order_id from bar_cash)
  union all select 'bar_order',to_jsonb(o)||jsonb_build_object('row_version',o.xmin::text) from public.win_bar_orders o where o.id in(select order_id from bar_cash)
  union all select 'ledger',to_jsonb(l) from public.win_admin_ledger l where l.business_date=dt
  union all select 'cash_audit',to_jsonb(a) from public.win_cash_audit a where
   a.entity_id in(select id::text from cash_shifts union select id::text from cash union select id::text from operations union select id::text from corrections)
   or a.entity_id=dt::text or a.detail->>'date'=dt::text
  union all select 'bar_audit',to_jsonb(a) from public.win_bar_inventory_audit a where
   a.reference_id in(select id from bar_cash union select id from bar_shifts union select order_id from bar_cash union select id from bar_adjustments)
 )
 select encode(extensions.digest(jsonb_build_object('contract','ADM02.1','date',dt,
  'evidence',coalesce(jsonb_agg(jsonb_build_array(domain,item) order by domain,item::text),'[]'))::text,'sha256'),'hex') from evidence
$$;

-- STABLE: all read-only source functions use the calling statement snapshot.
-- Reuses financial totals and history; no financial calculation is introduced here.
create function public.win_daily_control_sources_(p_token text,dt date) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare actor uuid;report_ jsonb;control_ jsonb;bar_ jsonb;page_ jsonb;rows_ jsonb:='[]';offset_ integer:=0;total_ integer;
begin
 actor=public.win_daily_control_actor_(p_token);
 if dt is null or dt>public.win_config_today_() then raise exception 'PERIOD_INVALID';end if;
 report_=public.win_ops_admin(p_token,jsonb_build_object('start',dt,'end',dt));
 control_=public.win_admin_cash_control(p_token,dt,dt);
 select jsonb_build_object('shifts',coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object(
  'openedByName',a.display_name,'closedByName',c.display_name,'totals',public.win_bar_shift_totals(s.id)) order by s.opened_at,s.id),'[]')) into bar_
 from public.win_bar_cash_shifts s join win_auth.login_accounts a on a.id=s.opened_by left join win_auth.login_accounts c on c.id=s.closed_by
 where s.opened_at<(dt+1)::timestamp at time zone 'America/Argentina/Buenos_Aires'
  and coalesce(s.closed_at,'infinity'::timestamptz)>=dt::timestamp at time zone 'America/Argentina/Buenos_Aires';
 loop
  page_=public.win_ops_history(p_token,jsonb_build_object('start',dt,'end',dt,'offset',offset_,'includeActivity',false));
  rows_=rows_||(page_->'rows');total_=(page_->>'total')::integer;
  exit when jsonb_array_length(rows_)>=total_ or offset_>=19900;
  offset_=offset_+100;
 end loop;
 return jsonb_build_object('date',dt,'sourceKey',public.win_daily_control_key_(dt),'asOf',statement_timestamp(),
  'sources',jsonb_build_object('report',report_,'control',control_,'bar',bar_,'history',jsonb_build_object('rows',rows_,'total',total_)),
  'issues',case when total_>20000 then jsonb_build_array('El historial supera 20.000 registros. La consulta de comprobantes es parcial.') else '[]'::jsonb end);
end $$;

create function public.win_daily_control_review_(dt date) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('version',r.version,'latest',case when r.reviewed_at is not null then jsonb_build_object(
  'status',r.status,'note',r.note,'responsible',u.display_name,'at',r.reviewed_at,'evidenceKey',r.source_key,'invalidated',r.invalidated_at is not null) end,
  'audit',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'at',e.occurred_at,'responsible',a.display_name,
   'eventType',e.event_type,'from',e.previous_status,'status',e.status,'note',e.note,'version',e.version) order by e.version)
   from public.win_daily_control_events e join win_auth.login_accounts a on a.id=e.actor_id where e.business_date=dt),'[]'))
 from public.win_daily_control_reviews r left join win_auth.login_accounts u on u.id=r.reviewed_by where r.business_date=dt
$$;

create function public.win_daily_control_sync_(dt date,key_ text,actor uuid) returns void language plpgsql security invoker set search_path='' as $$
declare prior public.win_daily_control_reviews;v bigint;
begin
 insert into public.win_daily_control_reviews(business_date,source_key) values(dt,key_) on conflict do nothing;
 select * into prior from public.win_daily_control_reviews where business_date=dt for update;
 if prior.source_key is distinct from key_ then
  v=prior.version+1;
  update public.win_daily_control_reviews set status='PENDING',source_key=key_,version=v,
   invalidated_at=case when reviewed_at is not null then clock_timestamp() end,updated_at=clock_timestamp() where business_date=dt;
  if prior.reviewed_at is not null then
   insert into public.win_daily_control_events(business_date,event_type,previous_status,status,actor_id,note,previous_source_key,source_key,version)
   values(dt,'INVALIDATED',prior.status,'PENDING',actor,'Cambió la información de origen. Requiere nueva revisión.',prior.source_key,key_,v);
  end if;
 end if;
end $$;

create function public.win_daily_control_api(p_token text,p_action text,p jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid;dt date;req uuid;saved public.win_daily_control_requests;packet jsonb;prior public.win_daily_control_reviews;
 status_ text;note_ text;expected_ bigint;event_ uuid;
begin
 actor=public.win_daily_control_actor_(p_token);
 if p_action not in('snapshot','review.save','request.status') then raise exception 'ACTION_INVALID';end if;
 if jsonb_typeof(p) is distinct from 'object' then raise exception 'ACTION_INVALID';end if;
 if p_action in('review.save','request.status') then
  req=nullif(p->>'requestId','')::uuid;if req is null then raise exception 'REQUEST_REQUIRED';end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('WIN_DAILY_CONTROL_REQUEST:'||req::text,0));
  select * into saved from public.win_daily_control_requests where request_id=req;
  if found then
   if saved.actor_id<>actor or (p_action='review.save' and saved.payload<>p)
    or (p_action='request.status' and saved.payload is distinct from p->'payload') then raise exception 'REQUEST_ID_REUSED';end if;
   if p_action='request.status' then return jsonb_build_object('found',true,'result',saved.result);end if;
   return saved.result||jsonb_build_object('replayed',true);
  elsif p_action='request.status' then return jsonb_build_object('found',false);end if;
 end if;
 dt=nullif(p->>'date','')::date;
 if dt is null or dt>public.win_config_today_() then raise exception 'PERIOD_INVALID';end if;
 if p_action='review.save' then
  status_=p->>'status';note_=btrim(coalesce(p->>'note',''));
  if status_ is null or status_ not in('PENDING','REVIEWED','OBSERVED') or jsonb_typeof(p->'note') is distinct from 'string'
   or length(note_)>1000 or (status_ in('PENDING','OBSERVED') and length(note_)<5) then raise exception 'DAILY_CONTROL_REVIEW_INVALID';end if;
  if jsonb_typeof(p->'expectedVersion') is distinct from 'number' or (p->>'expectedVersion')!~'^\d+$'
   or (p->>'sourceKey')!~'^[a-f0-9]{64}$' or p->>'sourceKey' is null then raise exception 'DAILY_CONTROL_REVIEW_INVALID';end if;
  expected_=(p->>'expectedVersion')::bigint;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(438022,dt-date '2000-01-01');
 packet=public.win_daily_control_sources_(p_token,dt);
 perform public.win_daily_control_sync_(dt,packet->>'sourceKey',actor);
 select * into prior from public.win_daily_control_reviews where business_date=dt for update;
 if p_action='review.save' then
  -- Return conflicts normally so an automatic invalidation is COMMITTED, not rolled back.
  if p->>'sourceKey' is distinct from packet->>'sourceKey' or expected_<>prior.version then
   return packet||jsonb_build_object('review',public.win_daily_control_review_(dt),'conflict',
    case when p->>'sourceKey' is distinct from packet->>'sourceKey' then 'SOURCE_CHANGED' else 'REVIEW_CHANGED' end);
  end if;
  update public.win_daily_control_reviews set status=status_,note=note_,reviewed_by=actor,reviewed_at=clock_timestamp(),
   invalidated_at=null,version=version+1,updated_at=clock_timestamp() where business_date=dt;
  insert into public.win_daily_control_events(business_date,event_type,previous_status,status,actor_id,note,previous_source_key,source_key,version,request_id)
   values(dt,'REVIEW',prior.status,status_,actor,note_,prior.source_key,prior.source_key,prior.version+1,req) returning id into event_;
  packet=packet||jsonb_build_object('review',public.win_daily_control_review_(dt),'confirmed',true,'requestId',req,'eventId',event_);
  insert into public.win_daily_control_requests(request_id,actor_id,payload,result) values(req,actor,p,
   jsonb_build_object('confirmed',true,'requestId',req,'eventId',event_,'date',dt));
  return packet;
 end if;
 return packet||jsonb_build_object('review',public.win_daily_control_review_(dt));
end $$;

-- Revoke default PUBLIC EXECUTE for every exclusive function, including internal helpers.
revoke all on function public.win_daily_control_immutable_(),public.win_daily_control_actor_(text),public.win_daily_control_key_(date),
 public.win_daily_control_sources_(text,date),public.win_daily_control_review_(date),public.win_daily_control_sync_(date,text,uuid),public.win_daily_control_api(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.win_daily_control_immutable_(),public.win_daily_control_actor_(text),public.win_daily_control_key_(date),
 public.win_daily_control_sources_(text,date),public.win_daily_control_review_(date),public.win_daily_control_sync_(date,text,uuid),public.win_daily_control_api(text,text,jsonb) to service_role;

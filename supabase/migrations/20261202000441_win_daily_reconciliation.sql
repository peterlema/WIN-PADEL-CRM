set transaction isolation level repeatable read;
-- Abort the deployment if any protected operational row changes within this migration.
create temporary table win_audit_fingerprints(table_name text primary key,hash text) on commit drop;
do $before$ declare t text; h text;begin
 foreach t in array array['win_cash_movements','win_cash_shifts','win_court_payments','win_court_bookings','win_court_abonos','win_bar_orders','win_bar_order_items','win_bar_order_payments','win_bar_cash_movements','win_bar_cash_shifts','win_bar_stock_movements','win_bar_purchases','win_bar_purchase_lines','win_products','win_ops_records','win_ops_allocations','win_ops_day_controls','win_ops_corrections'] loop
  execute format('select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,''[]'')) from public.%I x',t) into h;
  insert into win_audit_fingerprints values(t,h);
 end loop;
end $before$;
-- Read-model corrections only. Existing financial and stock rows are never updated.
do $dates$ declare d text;begin
 select pg_get_viewdef('public.win_admin_ledger'::regclass,true) into d;
 if position('COALESCE(o.activity_date, cb.business_date, cp.occurrence_date)' in d)=0 then
  if position('o.activity_date' in d)=0 then raise exception 'LEDGER_DATE_BASE_CHANGED';end if;
  d=replace(d,'o.activity_date','COALESCE(o.activity_date, cb.business_date, cp.occurrence_date) AS activity_date');
  execute 'create or replace view public.win_admin_ledger with(security_invoker=true) as '||d;
 end if;
 select pg_get_functiondef('public.win_ops_history(text,jsonb)'::regprocedure) into d;
 if position('''activityCourts''' in d)=0 then
  if position('''calendarDate'',origin.business_date)' in d)=0 then raise exception 'HISTORY_COURT_BASE_CHANGED';end if;
  d=replace(d,'''calendarDate'',origin.business_date)', '''calendarDate'',origin.business_date,''activityCourts'',case when cardinality(x.courts)>0 then x.courts when origin.court is not null then array[origin.court] else ''{}''::text[] end)');
  d=replace(d,'select cb.id,cb.business_date from','select cb.id,cb.business_date,cb.court from');
  execute d;
 end if;
end $dates$;

-- Administrative day export reuses the same ledger, reconciliation and audit trail.
create or replace function public.win_daily_export(p_token text,action_ text,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare actor uuid;dt date;day_ jsonb;lines jsonb;detail_ jsonb;totals jsonb;pack jsonb;fingerprint text;previous_ jsonb;
 req uuid;prior public.win_ops_requests;blocked text;
begin
 actor=public.win_ops_actor(p_token);
 if not exists(select 1 from public.win_pin_session(p_token) where role='ADMIN') then raise exception 'NOT_AUTHORIZED';end if;
 if action_ not in('daily.preview','daily.export') then raise exception 'ACTION_INVALID';end if;
 dt=nullif(p->>'date','')::date;
 if dt is null or dt>public.win_config_today_() then raise exception 'PERIOD_INVALID';end if;
 if action_='daily.export' then
  req=nullif(p->>'requestId','')::uuid;if req is null then raise exception 'REQUEST_REQUIRED';end if;
  perform pg_catalog.pg_advisory_xact_lock(438011,2);
  select * into prior from public.win_ops_requests where request_id=req;
  if found then
   if prior.actor_id<>actor or prior.action<>action_ or prior.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;
   return prior.result;
  end if;
 end if;
 if (select count(*) from public.win_admin_ledger where business_date=dt and source='LIVE' and business_unit<>'CAFE_BAR')>20000 then raise exception 'EXPORT_LIMIT';end if;
 day_=public.win_ops_day(p_token,dt);
 day_=jsonb_set(day_,'{shifts}',coalesce((select jsonb_agg(x order by x->>'id') from jsonb_array_elements(day_->'shifts') x),'[]'));
 select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]') into detail_ from public.win_admin_ledger l where business_date=dt and source='LIVE' and business_unit<>'CAFE_BAR';
 select coalesce(jsonb_agg(to_jsonb(g) order by g.kind,g.unit,g.category,g.method),'[]') into lines from(
  select l.kind,l.business_unit unit,coalesce(nullif(o.category,''),l.operation_type,l.kind) category,l.payment_method method,
   coalesce(c.name,nullif(to_jsonb(o)->>'subcategory',''),'') subcategory,sum(l.amount_signed) amount,count(*) movements
  from public.win_admin_ledger l left join public.win_cash_movements m on m.id::text=l.id
  left join public.win_ops_records o on m.reference_type='OPERATION' and m.reference_id=o.id::text
  left join public.win_coaches c on c.id=o.teacher_id
  where l.business_date=dt and l.source='LIVE' and l.business_unit<>'CAFE_BAR'
   and l.kind<>'WITHDRAWAL' group by 1,2,3,4,5 having sum(l.amount_signed)<>0
 )g;
 select jsonb_build_object('collected',coalesce(sum(l.amount_signed) filter(where l.kind in('SALE','DEPOSIT','REFUND')),0),
  'expenses',coalesce(sum(-l.amount_signed) filter(where l.kind='EXPENSE'),0),'withdrawals',coalesce(sum(-l.amount_signed) filter(where l.kind='WITHDRAWAL'),0),
  'result',coalesce(sum(l.amount_signed) filter(where l.kind<>'WITHDRAWAL'),0)) into totals
 from public.win_admin_ledger l where l.business_date=dt and l.source='LIVE' and l.business_unit<>'CAFE_BAR';
 fingerprint=md5(jsonb_build_object('date',dt,'rows',detail_,'day',day_)::text);
 select au.detail||jsonb_build_object('at',au.occurred_at,'author',u.display_name) into previous_
 from public.win_cash_audit au join win_auth.login_accounts u on u.id=au.actor_id
 where au.action='DAILY_EXPORT' and au.entity_type='DAY' and au.entity_id=dt::text order by au.occurred_at desc,au.id desc limit 1;
 blocked=case
  when jsonb_array_length(day_->'shifts')=0 then 'La jornada no tiene turnos de Recepción.'
  when exists(select 1 from jsonb_array_elements(day_->'shifts') x where x->>'status'='OPEN') then 'Cerrá todos los turnos de la jornada.'
  when exists(select 1 from public.win_ops_corrections c join public.win_cash_movements m on m.id=c.movement_id join public.win_cash_shifts s on s.id=m.shift_id where c.status='PENDING' and s.business_date=dt) then 'Resolvé las correcciones provisionales de la jornada.'
  when day_->'control'->>'status' is distinct from 'CONFIRMED' then 'Conciliá la jornada en Recepción.'
  when jsonb_array_length(lines)=0 then 'No hay asientos financieros para exportar.' end;
 pack=jsonb_build_object('date',dt,'rows',lines,'detail',detail_,'totals',totals,'fingerprint',fingerprint,'previous',previous_,
  'changed',previous_ is not null and previous_->>'fingerprint' is distinct from fingerprint,'blocked',blocked);
 if action_='daily.export' then
  if blocked is not null then raise exception 'DAILY_EXPORT_BLOCKED: %',blocked;end if;
  if p->>'fingerprint' is distinct from fingerprint then raise exception 'DAILY_EXPORT_CHANGED';end if;
  if previous_ is not null and previous_->>'fingerprint' is distinct from fingerprint and not coalesce((p->>'confirmReexport')::boolean,false) then raise exception 'DAILY_REEXPORT_REQUIRED';end if;
  if previous_ is null or previous_->>'fingerprint' is distinct from fingerprint then
   insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail) values(actor,'DAILY_EXPORT','DAY',dt::text,jsonb_build_object('fingerprint',fingerprint,'rows',jsonb_array_length(lines),'totals',totals));
  end if;
  pack=pack||jsonb_build_object('alreadyGenerated',previous_->>'fingerprint'=fingerprint);
  insert into public.win_ops_requests(request_id,actor_id,action,payload,result) values(req,actor,action_,p,pack);
 end if;
 return pack;
end $$;
revoke all on function public.win_daily_export(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.win_daily_export(text,text,jsonb) to service_role;
do $dispatch$ declare d text;begin
 select pg_get_functiondef('public.win_ops_api(text,text,jsonb)'::regprocedure) into d;
 if position('public.win_daily_export' in d)=0 then
  if position(E'begin\n' in d)=0 then raise exception 'DAILY_API_BASE_CHANGED';end if;
  d=replace(d,E'begin\n',E'begin\n if p_action in(''daily.preview'',''daily.export'') then return public.win_daily_export(p_token,p_action,p_data);end if;\n');execute d;
 end if;
end $dispatch$;

do $after$ declare r record; h text;begin
 for r in select * from win_audit_fingerprints loop
  execute format('select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,''[]'')) from public.%I x',r.table_name) into h;
  if h is distinct from r.hash then raise exception 'OPERATIONAL_DATA_CHANGED: %',r.table_name;end if;
 end loop;
 if has_function_privilege('anon','public.win_daily_export(text,text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.win_daily_export(text,text,jsonb)','EXECUTE') then raise exception 'PUBLIC_PRIVILEGE';end if;
end $after$;

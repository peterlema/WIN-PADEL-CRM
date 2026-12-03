-- Audited errors use the existing effective ledger; actual refunds are new outflows.
-- No historical cash/payment rows are rewritten or deleted by this installation.
create table if not exists public.win_payment_events(
 id uuid primary key,request_id uuid not null unique,actor_id uuid not null references win_auth.login_accounts(id),
 action text not null check(action in('CORRECT','VOID','REFUND','PRICE')),
 booking_id uuid references public.win_court_bookings(id),payment_id uuid references public.win_court_payments(id),
 movement_id uuid references public.win_cash_movements(id),refund_movement_id uuid unique references public.win_cash_movements(id),
 amount numeric(14,2),method text,reason text not null check(length(btrim(reason)) between 5 and 400),
 before_state jsonb not null,after_state jsonb not null,created_at timestamptz not null default now()
);
alter table public.win_payment_events enable row level security;
revoke all on public.win_payment_events from public,anon,authenticated;
grant select,insert on public.win_payment_events to service_role;
-- Allocation edits are server-only and captured in the immutable event snapshot.
grant delete on public.win_ops_allocations to service_role;
create index if not exists win_payment_events_movement on public.win_payment_events(movement_id,created_at);
create index if not exists win_payment_events_booking on public.win_payment_events(booking_id,created_at);

create or replace function public.win_payment_state(mid uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 with original as(select m.*,cp.id payment_id,o.type op_type from public.win_cash_movements m
  left join public.win_court_payments cp on m.reference_type='COURT_PAYMENT' and m.reference_id=cp.id::text
  left join public.win_ops_records o on m.reference_type='OPERATION' and m.reference_id=o.id::text
  where m.id=mid and m.business_unit<>'CAFE_BAR' and m.reference_type is distinct from 'SHOP_ORDER' and m.reversal_of is null), effective as(
 select m.*,coalesce(c.proposed_amount,m.amount_signed) signed_,coalesce(c.proposed_method,m.payment_method) method_,
  coalesce((select sum(abs(coalesce((select c1.proposed_amount from public.win_ops_corrections c1 where c1.movement_id=e.refund_movement_id and c1.status='APPROVED' order by c1.decided_at desc,c1.created_at desc,c1.id desc limit 1),rm.amount_signed))) from public.win_payment_events e join public.win_cash_movements rm on rm.id=e.refund_movement_id where e.movement_id=m.id and e.action='REFUND'),0) refunded_,
  exists(select 1 from public.win_cash_movements r where r.reversal_of=m.id) reversed_,
  (select count(*) from public.win_ops_corrections c where c.movement_id=m.id)::text||':'||(select count(*) from public.win_payment_events e where e.movement_id=m.id)::text version_
 from original m left join lateral(select * from public.win_ops_corrections c where c.movement_id=m.id and c.status='APPROVED' order by c.decided_at desc,c.created_at desc,c.id desc limit 1)c on true)
 select jsonb_build_object('id',coalesce(payment_id,id),'paymentId',payment_id,'movementId',id,'amount',abs(signed_),
  'net',case when reversed_ then 0 else greatest(abs(signed_)-refunded_,0) end,'signedAmount',case when reversed_ then 0 else signed_ end,
  'method',method_,'operationType',op_type,'isRefund',kind='REFUND','originalAmount',abs(amount_signed),'originalMethod',payment_method,'refunded',refunded_,
  'voided',signed_=0 or reversed_,'reversed',reversed_,'version',md5(version_||':'||signed_||':'||method_||':'||reversed_||':'||refunded_),
  'paidAt',occurred_at,'shiftId',shift_id,'note',note,'receipt',public.win_receipt_state(id),
  'canRefund',signed_>refunded_ and not reversed_ and kind in('SALE','DEPOSIT') and coalesce(op_type,'')<>'RENDICION') from effective
$$;

-- All reports and cash expectations already consume this existing ledger.
-- Zero-value annulments remain in the source/audit, outside operational totals/counts.
do $ledger$ declare d text;begin
 select pg_get_viewdef('public.win_ops_ledger'::regclass,true) into d;
 if position('PAYMENT_ZERO_FILTER' in d)=0 and position('COALESCE(c.proposed_amount, m.amount_signed) <> ' in d)=0 then
  execute 'create or replace view public.win_ops_ledger with(security_invoker=true) as '||rtrim(d,E'; \n')||' where COALESCE(c.proposed_amount,m.amount_signed)<>0';
 end if;
end $ledger$;

-- Corrected methods must drive the same discount and payment calculations.
do $read$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_price_state(public.win_court_bookings,numeric,numeric)'::regprocedure) into d;
 d=replace(d,'p.method=''CASH''','coalesce(public.win_payment_state((select id from public.win_cash_movements where reference_type=''COURT_PAYMENT'' and reference_id=p.id::text and reversal_of is null limit 1))->>''method'',p.method)=''CASH''');
 d=replace(d,'p.method=''TRANSFER''','coalesce(public.win_payment_state((select id from public.win_cash_movements where reference_type=''COURT_PAYMENT'' and reference_id=p.id::text and reversal_of is null limit 1))->>''method'',p.method)=''TRANSFER''');
 execute d;
 select pg_get_functiondef('public.win_receipt_state(uuid)'::regprocedure) into d;
 d=replace(d,'FROM public.win_cash_movements m','FROM public.win_ops_ledger m');
 d=replace(d,'from public.win_cash_movements m','from public.win_ops_ledger m');
 execute d;
 select pg_get_functiondef('public.win_calendar_json(public.win_court_bookings)'::regprocedure) into d;
 if position('''originalAmount''' in d)=0 then
  d=replace(d,'''amount'',p.amount,''applied'',al.amount,''method'',p.method',
   '''amount'',coalesce((public.win_payment_state(m.id)->>''amount'')::numeric,p.amount),''originalAmount'',p.amount,''refunded'',coalesce((public.win_payment_state(m.id)->>''refunded'')::numeric,0),''voided'',coalesce((public.win_payment_state(m.id)->>''voided'')::boolean,false),''applied'',coalesce(al.amount,0),''method'',coalesce(public.win_payment_state(m.id)->>''method'',p.method)');
  d=replace(d,'from public.win_calendar_allocations al join public.win_court_payments p on p.id=al.payment_id',
   'from public.win_court_payments p left join public.win_calendar_allocations al on al.payment_id=p.id and al.booking_id=b.id');
  d=replace(d,'where al.booking_id=b.id),''[]''))','where (al.booking_id=b.id or p.booking_id=b.id or exists(select 1 from public.win_payment_events e where e.payment_id=p.id and e.booking_id=b.id))),''[]''))');
  if position('''originalAmount''' in d)=0 then raise exception 'PAYMENT_JSON_BASE_CHANGED';end if;
  execute d;
 end if;
end $read$;

create or replace function public.win_payment_context(p_token text,p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare actor uuid;b public.win_court_bookings;resolved_ uuid;redirected_ boolean:=false;payments_ jsonb;events_ jsonb;sh public.win_cash_shifts;
begin
 actor=public.win_ops_actor(p_token);
 if not exists(select 1 from public.win_pin_session(p_token) where role in('ADMIN','MANAGER','RECEPTION')) then raise exception 'NOT_AUTHORIZED';end if;
 if nullif(p->>'id','') is not null then b=public.win_calendar_resolve(actor,p->>'id');end if;
 if b.id is null and nullif(p->>'movementId','') is not null then
  select coalesce(cp.booking_id,e.booking_id) into resolved_ from public.win_cash_movements m left join public.win_court_payments cp on m.reference_type='COURT_PAYMENT' and cp.id::text=m.reference_id left join public.win_payment_events e on e.refund_movement_id=m.id where m.id=(p->>'movementId')::uuid;
  if resolved_ is not null then b=public.win_calendar_resolve(actor,resolved_::text);end if;
 end if;
 if b.id is not null and b.status='CANCELLED' then
  select case when count(distinct al.booking_id)=1 then min(al.booking_id::text)::uuid end into resolved_
   from public.win_court_payments cp join public.win_calendar_allocations al on al.payment_id=cp.id where cp.booking_id=b.id and al.booking_id<>b.id;
  if resolved_ is not null and not exists(select 1 from public.win_calendar_allocations where booking_id=b.id) then
   b=public.win_calendar_resolve(actor,resolved_::text);redirected_=true;
  end if;
 end if;
 select * into sh from public.win_cash_shifts where status='OPEN';
 select coalesce(jsonb_agg(x.state_ order by x.created_at),'[]') into payments_ from(
  select m.occurred_at created_at,public.win_payment_state(m.id)||jsonb_build_object('applied',coalesce(al.amount,0),'applications',(select count(*) from public.win_calendar_allocations where payment_id=cp.id)) state_
  from public.win_cash_movements m
  left join public.win_court_payments cp on m.reference_type='COURT_PAYMENT' and m.reference_id=cp.id::text
  left join public.win_calendar_allocations al on al.payment_id=cp.id and al.booking_id=b.id
  where m.business_unit<>'CAFE_BAR' and m.reversal_of is null and (
   (b.id is not null and (cp.booking_id=b.id or al.booking_id=b.id or exists(select 1 from public.win_payment_events e where e.booking_id=b.id and (e.payment_id=cp.id or e.refund_movement_id=m.id))))
   or (b.id is null and (m.id=nullif(p->>'movementId','')::uuid or m.id in(select refund_movement_id from public.win_payment_events where movement_id=nullif(p->>'movementId','')::uuid)))
   or (b.id is null and m.reference_type='OPERATION' and m.reference_id=p->>'operationId'))
 )x where x.state_ is not null;
 select coalesce(jsonb_agg(to_jsonb(e)||jsonb_build_object('author',u.display_name) order by e.created_at desc),'[]') into events_
 from public.win_payment_events e join win_auth.login_accounts u on u.id=e.actor_id where
  e.booking_id=b.id or e.movement_id=nullif(p->>'movementId','')::uuid or e.movement_id in(select (x->>'movementId')::uuid from jsonb_array_elements(payments_)x);
 return jsonb_build_object('appliedToAnotherDate',redirected_,'booking',case when b.id is not null then public.win_calendar_json(b) end,'payments',payments_,'events',events_,
  'shiftId',sh.id,'canWrite',public.win_can_access(actor,'CASH','CREATE'));
end $$;

create or replace function public.win_payment_adjust(p_token text,p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare actor uuid;req uuid;prior public.win_calendar_requests;mode_ text;reason_ text;state_ jsonb;before_ jsonb;result_ jsonb;events_before jsonb;
 b public.win_court_bookings;refund_event public.win_payment_events;original_state jsonb;old_refund numeric;cp public.win_court_payments;m public.win_cash_movements;sh public.win_cash_shifts;op public.win_ops_records;
 amount_ numeric;method_ text;refunded_ numeric;new_net numeric;others numeric;applied_ numeric;final_ numeric;correction_id uuid;refund_id uuid;
 touched uuid[]:='{}';selected_bid uuid;bid uuid;item record;remaining_ numeric;part_ numeric;refund_total numeric:=0;
begin
 actor=public.win_ops_actor(p_token);
 if not public.win_can_access(actor,'CASH','CREATE') or not exists(select 1 from public.win_pin_session(p_token) where role in('ADMIN','MANAGER','RECEPTION')) then raise exception 'NOT_AUTHORIZED';end if;
 req=nullif(p->>'requestId','')::uuid;if req is null then raise exception 'REQUEST_REQUIRED';end if;
 mode_=p->>'mode';reason_=btrim(coalesce(p->>'reason',''));
 if mode_ is null or mode_ not in('CORRECT','VOID','REFUND','PRICE') then raise exception 'ACTION_INVALID';end if;
 if length(reason_) not between 5 and 400 then raise exception 'REASON_REQUIRED';end if;
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 select * into prior from public.win_calendar_requests where request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>'payment.adjust' or prior.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;
  return prior.result;
 end if;
 if nullif(p->>'id','') is not null then
  b=public.win_calendar_resolve(actor,p->>'id');
  if b.kind<>'RESERVA' then raise exception 'CLASS_IS_NOT_CASH';end if;
  if coalesce((p->>'revision')::int,-1)<>b.revision then raise exception 'STALE_REVISION';end if;
  selected_bid=b.id;touched=array[b.id];
 end if;
 if mode_<>'PRICE' then
  select * into m from public.win_cash_movements where id=nullif(p->>'movementId','')::uuid for update;
  state_=public.win_payment_state(m.id);
  if state_ is null or (state_->>'reversed')::boolean or ((state_->>'voided')::boolean and mode_<>'CORRECT') then raise exception 'PAYMENT_NOT_ACTIVE';end if;
  if p->>'version' is distinct from state_->>'version' then raise exception 'STALE_REVISION';end if;
  select * into refund_event from public.win_payment_events where refund_movement_id=m.id;
  if refund_event.id is not null then old_refund=(state_->>'amount')::numeric;original_state=public.win_payment_state(refund_event.movement_id);end if;
  select * into cp from public.win_court_payments where id::text=m.reference_id and m.reference_type='COURT_PAYMENT';
  if refund_event.payment_id is not null then select * into cp from public.win_court_payments where id=refund_event.payment_id;end if;
  if cp.id is not null then
   if b.id is null then
    b=public.win_calendar_resolve(actor,coalesce(cp.booking_id,(select booking_id from public.win_calendar_allocations where payment_id=cp.id limit 1))::text);
    selected_bid=b.id;touched=array[b.id];
   end if;
   if not (cp.booking_id=b.id or refund_event.booking_id=b.id or exists(select 1 from public.win_calendar_allocations where payment_id=cp.id and booking_id=b.id)) then raise exception 'PAYMENT_INVALID';end if;
   select coalesce(array_agg(booking_id),'{}') into touched from public.win_calendar_allocations where payment_id=cp.id;
   if not b.id=any(touched) then touched=array_append(touched,b.id);end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(a)),'[]') into events_before from public.win_calendar_allocations a where payment_id=cp.id;
  before_=jsonb_build_object('payment',state_,'applications',events_before,'teacherApplications',coalesce((select jsonb_agg(to_jsonb(a)) from public.win_ops_allocations a where a.settlement_id::text=m.reference_id and m.reference_type='OPERATION'),'[]'::jsonb),'booking',case when b.id is not null then public.win_calendar_json(b) end);
  refunded_=(state_->>'refunded')::numeric;
  method_=coalesce(p->>'method',state_->>'method');
  if method_ not in('CASH','TRANSFER','CARD','OTHER') or (cp.id is not null and method_ not in('CASH','TRANSFER')) then raise exception 'PAYMENT_INVALID';end if;
  if mode_='REFUND' then
   amount_=public.win_ops_money(p,'amount');
   if amount_<=0 or amount_>(state_->>'net')::numeric or not (state_->>'canRefund')::boolean then raise exception 'REFUND_EXCEEDS_PAYMENT';end if;
   if cp.id is not null then
    select coalesce(amount,0) into applied_ from public.win_calendar_allocations where payment_id=cp.id and booking_id=b.id;
    if amount_>coalesce(applied_,0) then raise exception 'ALLOCATION_REVIEW_REQUIRED';end if;
   end if;
   select * into sh from public.win_cash_shifts where id=nullif(p->>'shiftId','')::uuid and status='OPEN' for update;
   if sh.id is null then raise exception 'SHIFT_NOT_OPEN';end if;
   if method_='CASH' and sh.opening_cash+coalesce((select sum(amount_signed) from public.win_ops_ledger where shift_id=sh.id and payment_method='CASH'),0)<amount_ then raise exception 'INSUFFICIENT_CASH';end if;
   insert into public.win_cash_movements(request_id,shift_id,recorded_by,kind,business_unit,payment_method,amount_signed,note,reference_type,reference_id)
   values(req,sh.id,actor,'REFUND',m.business_unit,method_,-amount_,reason_,case when cp.id is not null then 'COURT_REFUND' else 'MOVEMENT_REFUND' end,req::text) returning id into refund_id;
   if cp.id is not null then
    delete from public.win_calendar_allocations where payment_id=cp.id and booking_id=b.id;
    if applied_>amount_ then insert into public.win_calendar_allocations values(cp.id,b.id,applied_-amount_);end if;
   end if;
  else
   amount_=case when mode_='VOID' then 0 else public.win_ops_money(p,'amount') end;
   if (mode_='CORRECT' and amount_<=0) or amount_<refunded_ then raise exception 'PAYMENT_INVALID';end if;
   update public.win_ops_corrections set status='REJECTED',decided_by=actor,decided_at=clock_timestamp(),decision_note='Reemplazada por corrección operativa auditada' where movement_id=m.id and status='PENDING';
   insert into public.win_ops_corrections(request_id,movement_id,actor_id,proposed_amount,proposed_method,reason,status,decided_by,decided_at,decision_note)
   values(req,m.id,actor,sign(m.amount_signed)*amount_,method_,reason_,'APPROVED',actor,clock_timestamp(),'Corrección operativa auditada') returning id into correction_id;
   if refund_event.id is not null then
    if amount_>old_refund+(original_state->>'net')::numeric then raise exception 'REFUND_EXCEEDS_PAYMENT';end if;
    if cp.id is not null then
     select coalesce(amount,0) into applied_ from public.win_calendar_allocations where payment_id=cp.id and booking_id=b.id;
     new_net=coalesce(applied_,0)+old_refund-amount_;
     if new_net<0 then raise exception 'ALLOCATION_REVIEW_REQUIRED';end if;
     delete from public.win_calendar_allocations where payment_id=cp.id and booking_id=b.id;
     if new_net>0 then insert into public.win_calendar_allocations values(cp.id,b.id,new_net);end if;
    end if;
   elsif cp.id is not null then
    new_net=amount_-refunded_;
    if mode_='VOID' then delete from public.win_calendar_allocations where payment_id=cp.id;
    else
     select coalesce(sum(amount),0) into others from public.win_calendar_allocations where payment_id=cp.id and booking_id<>b.id;
     if new_net<others then raise exception 'ALLOCATION_REVIEW_REQUIRED';end if;
     delete from public.win_calendar_allocations where payment_id=cp.id and booking_id=b.id;
     if new_net>others then insert into public.win_calendar_allocations values(cp.id,b.id,new_net-others);end if;
    end if;
   elsif m.reference_type='OPERATION' then
    select * into op from public.win_ops_records where id::text=m.reference_id for update;
    if op.id is not null then
     select coalesce(sum(greatest(amount_signed,0)) filter(where payment_method='CASH'),0),coalesce(sum(greatest(amount_signed,0)) filter(where payment_method<>'CASH'),0) into new_net,others from public.win_ops_ledger where reference_type='OPERATION' and reference_id=op.id::text;
     if op.type in('GASTO','RETIRO') then
      select coalesce(sum(-amount_signed) filter(where payment_method='CASH'),0),coalesce(sum(-amount_signed) filter(where payment_method<>'CASH'),0) into new_net,others from public.win_ops_ledger where reference_type='OPERATION' and reference_id=op.id::text;
     end if;
     if op.type='RENDICION' then
      if exists(select 1 from public.win_ops_ledger where reference_type='OPERATION' and reference_id=op.id::text and payment_method<>'CASH' and amount_signed<0) then raise exception 'SETTLEMENT_REFUND_METHOD';end if;
      select coalesce(sum(-least(amount_signed,0)),0) into refund_total from public.win_ops_ledger where reference_type='OPERATION' and reference_id=op.id::text and payment_method='CASH';
      if new_net+others<refund_total then raise exception 'REFUND_EXCEEDS_PAYMENT';end if;
      remaining_=new_net+others-refund_total;
      for item in select * from public.win_ops_allocations where settlement_id=op.id order by activity_date loop
       part_=least(greatest(remaining_,0),item.amount);remaining_=remaining_-part_;
       delete from public.win_ops_allocations where settlement_id=op.id and activity_date=item.activity_date;
       if part_>0 then insert into public.win_ops_allocations values(op.id,item.teacher_id,item.activity_date,part_);end if;
      end loop;
     end if;
     update public.win_ops_records set cash=new_net,transfer=others,refund_cash=case when type='RENDICION' then refund_total else refund_cash end,status=case when new_net+others=0 and not played then 'VOID' when new_net+others>0 and not played then 'ACTIVE' else status end,updated_at=now() where id=op.id;
    end if;
   end if;
   if method_='TRANSFER' and amount_>0 and m.kind in('SALE','DEPOSIT') then
    update public.win_receipt_sharing set sent=false,updated_by=actor,updated_at=now(),revision=revision+1 where movement_id=m.id;
    insert into public.win_ops_notices(source_type,source_id,message,actor_id) values('RECEIPT',m.id::text,'Verificar comprobante del pago corregido',actor)
     on conflict(source_type,source_id) do update set resolved_at=null,resolved_by=null,resolution=null;
   else
    update public.win_ops_notices set resolved_at=now(),resolved_by=actor,resolution='Pago corregido o anulado' where source_type='RECEIPT' and source_id=m.id::text;
   end if;
   update public.win_ops_day_controls set status='REVIEW' where business_date=(select business_date from public.win_cash_shifts where id=m.shift_id);
  end if;
 else
  if b.id is null then raise exception 'BOOKING_NOT_FOUND';end if;
  before_=jsonb_build_object('booking',public.win_calendar_json(b));
 end if;
 if p ? 'agreedFinal' and p->>'agreedFinal' is not null then
  final_=public.win_ops_money(p,'agreedFinal');
  if b.id is null or final_<public.win_calendar_paid(b.id) then raise exception 'PRICE_BELOW_PAID';end if;
  update public.win_court_bookings set expected_amount=final_,lesson=lesson||jsonb_build_object('pricing',jsonb_build_object('version',1,'mode','SPECIAL','base',final_,'cash',final_,'reason',reason_)) where id=b.id returning * into b;
 elsif mode_='PRICE' then raise exception 'PRICE_MISSING';end if;
 foreach bid in array touched loop
  select * into b from public.win_court_bookings where id=bid;
  if public.win_calendar_paid(b.id)>(public.win_calendar_price_state(b)->>'final')::numeric then raise exception 'PAYMENT_EXCEEDS_BALANCE';end if;
  update public.win_court_bookings set expected_amount=(public.win_calendar_price_state(b)->>'final')::numeric,revision=revision+1 where id=bid returning * into b;
  if b.performed_at is not null then perform public.win_calendar_perform(actor,b);end if;
 end loop;
 -- Events, the cash movement and request are committed atomically, including refunds.
 insert into public.win_payment_events(id,request_id,actor_id,action,booking_id,payment_id,movement_id,refund_movement_id,amount,method,reason,before_state,after_state)
 values(req,req,actor,mode_,selected_bid,cp.id,m.id,refund_id,amount_,method_,reason_,before_,jsonb_build_object('correctionId',correction_id,'refundMovementId',refund_id,'teacherApplications',coalesce((select jsonb_agg(to_jsonb(a)) from public.win_ops_allocations a where a.settlement_id::text=m.reference_id and m.reference_type='OPERATION'),'[]'::jsonb)));
 -- Actual refund amount is now reflected in state, not in the immutable original receipt.
 result_=public.win_payment_context(p_token,p);
 insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)
 values(actor,'PAYMENT_'||mode_,case when selected_bid is not null then 'CALENDAR' else 'PAYMENT' end,coalesce(selected_bid::text,m.id::text),jsonb_build_object('before',before_,'after',result_,'reason',reason_,'refundMovementId',refund_id,'financialWrites',mode_='REFUND'));
 insert into public.win_calendar_requests values(req,actor,'payment.adjust',p,result_,now());
 return result_;
end $$;

revoke all on function public.win_payment_state(uuid),public.win_payment_context(text,jsonb),public.win_payment_adjust(text,jsonb) from public,anon,authenticated;
grant execute on function public.win_payment_state(uuid),public.win_payment_context(text,jsonb),public.win_payment_adjust(text,jsonb) to service_role;
do $dispatch$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_api(text,text,jsonb)'::regprocedure) into d;
 if position('public.win_payment_adjust' in d)=0 then
  d=replace(d,'actor=public.win_calendar_actor(p_token);','if p_action=''payment.context'' then return public.win_payment_context(p_token,p);end if; if p_action=''payment.adjust'' then return public.win_payment_adjust(p_token,p);end if; actor=public.win_calendar_actor(p_token);');
  if position('public.win_payment_adjust' in d)=0 then raise exception 'PAYMENT_DISPATCH_BASE_CHANGED';end if;
  execute d;
 end if;
end $dispatch$;

do $reports$ declare d text;begin
 select pg_get_viewdef('public.win_admin_ledger'::regclass,true) into d;
 if position('win_payment_events' in d)=0 then
  d=replace(d,'COALESCE(o.activity_date, cb.business_date, cp.occurrence_date)',
   'COALESCE(COALESCE(o.activity_date, cb.business_date, cp.occurrence_date),(select bk.business_date from public.win_payment_events e join public.win_court_bookings bk on bk.id=e.booking_id where e.refund_movement_id=l.id limit 1))');
  d=replace(d,'COALESCE(l.operation_type,',
   'COALESCE(l.operation_type,(select case when bk.source_abono_id is not null then ''ABONO'' else bk.kind end from public.win_payment_events e join public.win_court_bookings bk on bk.id=e.booking_id where e.refund_movement_id=l.id limit 1),');
  execute 'create or replace view public.win_admin_ledger with(security_invoker=true) as '||d;
 end if;
end $reports$;

-- Recurring credit transfers and allocation guards use the corrected payment, too.
do $allocation$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_allocation_guard()'::regprocedure) into d;
 d=replace(d,'(select l.amount_signed from public.win_ops_ledger l where l.reference_type=''COURT_PAYMENT'' and l.reference_id=p.id::text limit 1)',
  '(select (public.win_payment_state(m.id)->>''net'')::numeric from public.win_cash_movements m where m.reference_type=''COURT_PAYMENT'' and m.reference_id=p.id::text and m.reversal_of is null limit 1)');
 execute d;
 select pg_get_functiondef('public.win_calendar_before_stabilization(text,text,jsonb)'::regprocedure) into d;
 d=replace(d,'when (select method from public.win_court_payments where id=allocation.payment_id)=''CASH''',
  'when coalesce((select public.win_payment_state(m.id)->>''method'' from public.win_cash_movements m where m.reference_type=''COURT_PAYMENT'' and m.reference_id=allocation.payment_id::text and m.reversal_of is null limit 1),(select method from public.win_court_payments where id=allocation.payment_id))=''CASH''');
 execute d;
end $allocation$;

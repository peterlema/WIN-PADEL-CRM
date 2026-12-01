-- Manual tracking of receipts shared to the staff group. Financial rows stay immutable.
create table if not exists public.win_receipt_sharing(
 movement_id uuid primary key references public.win_cash_movements(id),
 sent boolean not null,
 updated_by uuid not null references win_auth.login_accounts(id),
 updated_at timestamptz not null default now(),
 revision integer not null default 1 check(revision>0)
);
alter table public.win_receipt_sharing enable row level security;
revoke all on public.win_receipt_sharing from public,anon,authenticated;
grant select,insert,update on public.win_receipt_sharing to service_role;

create or replace function public.win_receipt_state(mid uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('movementId',m.id,'sent',coalesce(r.sent,false),'marked',r.movement_id is not null,'revision',coalesce(r.revision,0),'markedAt',r.updated_at,'markedBy',u.display_name)
 from public.win_cash_movements m left join public.win_receipt_sharing r on r.movement_id=m.id left join win_auth.login_accounts u on u.id=r.updated_by
 where m.id=mid and m.payment_method='TRANSFER' and m.amount_signed>0 and m.reversal_of is null
 and not exists(select 1 from public.win_cash_movements rev where rev.reversal_of=m.id)
$$;

create or replace function public.win_receipt_mark(p_token text,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare actor uuid;req uuid;mid uuid;prior public.win_calendar_requests;before_ jsonb;result_ jsonb;booking uuid;m public.win_cash_movements;
begin
 actor=public.win_ops_actor(p_token);
 if not public.win_can_access(actor,'CASH','CREATE') or not exists(select 1 from public.win_pin_session(p_token) where role in('ADMIN','MANAGER','RECEPTION')) then raise exception 'NOT_AUTHORIZED';end if;
 req=nullif(p->>'requestId','')::uuid;mid=nullif(p->>'movementId','')::uuid;
 if req is null then raise exception 'REQUEST_REQUIRED';end if;
 if jsonb_typeof(p->'sent') is distinct from 'boolean' then raise exception 'ACTION_INVALID';end if;
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 select * into prior from public.win_calendar_requests where request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>'receipt.set' or prior.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;
  return prior.result;
 end if;
 select * into m from public.win_cash_movements where id=mid;
 before_=public.win_receipt_state(mid);
 if before_ is null then raise exception 'PAYMENT_INVALID';end if;
 if coalesce((p->>'revision')::int,-1)<>(before_->>'revision')::int then raise exception 'STALE_REVISION';end if;
 insert into public.win_receipt_sharing(movement_id,sent,updated_by) values(mid,(p->>'sent')::boolean,actor)
 on conflict(movement_id) do update set sent=excluded.sent,updated_by=actor,updated_at=now(),revision=win_receipt_sharing.revision+1;
 result_=public.win_receipt_state(mid);
 if m.reference_type='COURT_PAYMENT' then select booking_id into booking from public.win_court_payments where id::text=m.reference_id;end if;
 insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)
 values(actor,'RECEIPT_SHARING_UPDATED',case when booking is not null then 'CALENDAR' else 'RECEIPT' end,coalesce(booking::text,mid::text),
 jsonb_build_object('before',before_,'after',result_,'bookingId',booking,'movementId',mid,'note',case when (p->>'sent')::boolean then 'Comprobante marcado como enviado al grupo' else 'Comprobante marcado como no enviado al grupo' end));
 insert into public.win_calendar_requests(request_id,actor_id,action,payload,result) values(req,actor,'receipt.set',p,result_);
 return result_;
end $$;
revoke all on function public.win_receipt_state(uuid),public.win_receipt_mark(text,jsonb) from public,anon,authenticated;
grant execute on function public.win_receipt_state(uuid),public.win_receipt_mark(text,jsonb) to service_role;

do $receipts$ declare d text;begin
 select pg_get_functiondef('public.win_calendar_api(text,text,jsonb)'::regprocedure) into d;
 if position('win_receipt_mark' in d)=0 then
  d=replace(d,E'begin\n',E'begin\n if p_action=''receipt.set'' then return public.win_receipt_mark(p_token,p);end if;\n');
  execute d;
 end if;
 select pg_get_functiondef('public.win_calendar_json(public.win_court_bookings)'::regprocedure) into d;
 if position('win_receipt_state' in d)=0 then
  if position('''receiptPath'',p.receipt_path)' in d)=0 then raise exception 'CALENDAR_RECEIPT_BASE_CHANGED';end if;
  d=replace(d,'''receiptPath'',p.receipt_path)', '''receiptPath'',p.receipt_path,''receipt'',public.win_receipt_state(m.id))');execute d;
 end if;
 select pg_get_functiondef('public.win_ops_history(text,jsonb)'::regprocedure) into d;
 if position('win_receipt_state' in d)=0 then
  if position('''method'',m.payment_method)' in d)=0 then raise exception 'HISTORY_RECEIPT_BASE_CHANGED';end if;
  d=replace(d,'''method'',m.payment_method)', '''method'',m.payment_method,''receipt'',public.win_receipt_state(m.id))');execute d;
 end if;
end $receipts$;

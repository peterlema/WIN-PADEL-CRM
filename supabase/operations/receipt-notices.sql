-- Receipt delivery and receipt notices share one movement-based state.
-- No financial rows, amounts, reference allocations or ledger definitions change.
create or replace function public.win_receipt_notice_context(mid uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('movementId',m.id,'amount',m.amount_signed,'receipt',public.win_receipt_state(m.id),
  'customer',coalesce(b.customer_name,b.holder,ab.customer_name,c.name),'concept',m.note,
  'date',coalesce(b.business_date,o.activity_date,cp.occurrence_date),
  'court',coalesce(b.court,ab.court,o.courts[1]),'start',to_char(coalesce(b.start_time,ab.start_time,o.start_time),'HH24:MI'))
 from public.win_ops_ledger m
 left join public.win_court_payments cp on m.reference_type='COURT_PAYMENT' and m.reference_id=cp.id::text
 left join public.win_ops_records o on m.reference_type='OPERATION' and m.reference_id=o.id::text
 left join public.win_court_bookings b on b.id=coalesce(cp.booking_id,o.booking_id)
 left join public.win_court_abonos ab on ab.id=coalesce(cp.abono_id,o.abono_id)
 left join public.win_coaches c on c.id=o.teacher_id
 where m.id=mid
$$;

create or replace function public.win_receipt_sync_notice(mid uuid,actor uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare state_ jsonb; before_ public.win_ops_notices; after_ public.win_ops_notices;
begin
 state_=public.win_receipt_state(mid);
 -- Reversed, voided and non-transfer movements cannot be marked or reopened here.
 if state_ is null then return;end if;
 select * into before_ from public.win_ops_notices where source_type='RECEIPT' and source_id=mid::text for update;
 if (state_->>'sent')::boolean then
  update public.win_ops_notices set resolved_by=actor,resolved_at=now(),resolution='Comprobante marcado como enviado'
  where source_type='RECEIPT' and source_id=mid::text and resolved_at is null returning * into after_;
 else
  insert into public.win_ops_notices(source_type,source_id,message,actor_id)
  values('RECEIPT',mid::text,'Comprobante de transferencia pendiente',actor)
  on conflict(source_type,source_id) do update set resolved_by=null,resolved_at=null,resolution=null
  where win_ops_notices.resolved_at is not null returning * into after_;
 end if;
 if after_.id is not null then
  insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)
  values(actor,'RECEIPT_NOTICE_SYNC','NOTICE',after_.id::text,jsonb_build_object('movementId',mid,
   'before',case when before_.id is not null then to_jsonb(before_) end,'after',to_jsonb(after_),
   'receipt',state_,'financialWrites',false));
 end if;
end $$;
revoke all on function public.win_receipt_notice_context(uuid),public.win_receipt_sync_notice(uuid,uuid) from public,anon,authenticated;
grant execute on function public.win_receipt_notice_context(uuid),public.win_receipt_sync_notice(uuid,uuid) to service_role;

-- Reuse the revision checks, author/time tracking, session rules and request cache.
do $patch$ declare d text;old_ text;new_ text;start_ int;end_ int;begin
 select pg_get_functiondef('public.win_receipt_mark(text,jsonb)'::regprocedure) into d;
 if position('win_receipt_sync_notice' in d)=0 then
  old_='result_=public.win_receipt_state(mid);';
  if position(old_ in d)=0 then raise exception 'RECEIPT_MARK_BASE_CHANGED';end if;
  d=replace(d,old_,'perform public.win_receipt_sync_notice(mid,actor); '||old_);execute d;
 end if;
 -- Older clients may still call control/receipt. They now mark the same state,
 -- with no mandatory reference. The original request/audit mechanism remains.
 select pg_get_functiondef('public.win_ops_control(text,jsonb)'::regprocedure) into d;
 start_=position('elsif action_=''receipt'' then' in d);end_=position('elsif action_=''review'' then' in d);
 if start_=0 or end_<=start_ then raise exception 'RECEIPT_CONTROL_BASE_CHANGED';end if;
 old_=substring(d from start_ for end_-start_);
 new_=$branch$elsif action_='receipt' then
  result=public.win_receipt_mark(p_token,jsonb_build_object('requestId',req,'movementId',p->>'id','sent',true,
   'revision',coalesce((public.win_receipt_state((p->>'id')::uuid)->>'revision')::int,0)))||jsonb_build_object('saved',true);
 $branch$;
 d=replace(d,old_,new_);execute d;
 select pg_get_functiondef('public.win_ops_overview(text)'::regprocedure) into d;
 if position('win_receipt_notice_context' in d)=0 then
  old_='''resolution'',n.resolution)';
  if position(old_ in d)=0 then raise exception 'RECEIPT_OVERVIEW_BASE_CHANGED';end if;
  d=replace(d,old_,'''resolution'',n.resolution,''receiptContext'',case when n.source_type=''RECEIPT'' then public.win_receipt_notice_context(n.source_id::uuid) end)');execute d;
 end if;
end $patch$;

-- Conservative, repeatable reconciliation. Only positive delivery evidence counts.
-- Explicit sharing rows (including sent=false) always take precedence over legacy evidence.
do $reconcile$ declare item record;after_ public.win_receipt_sharing;begin
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 for item in
  select distinct on(m.id) m.id,a.actor_id,a.occurred_at,a.id audit_id
  from public.win_ops_ledger m join public.win_cash_audit a on a.entity_id=m.id::text and a.action='OPS_RECEIPT'
  where m.payment_method='TRANSFER' and m.amount_signed>0 and m.reversal_of is null
   and public.win_receipt_state(m.id) is not null
   and not exists(select 1 from public.win_receipt_sharing r where r.movement_id=m.id)
   and exists(select 1 from public.win_ops_receipts r where r.movement_id=m.id and r.verified)
   and not exists(select 1 from public.win_ops_receipts r where r.movement_id=m.id and not r.verified)
  order by m.id,a.occurred_at desc,a.id desc
 loop
  insert into public.win_receipt_sharing(movement_id,sent,updated_by,updated_at)values(item.id,true,item.actor_id,item.occurred_at)
   on conflict(movement_id) do nothing returning * into after_;
  if after_.movement_id is not null then
   insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)
   values(item.actor_id,'RECEIPT_STATE_RECONCILED','RECEIPT',item.id::text,jsonb_build_object('movementId',item.id,
    'before',null,'after',to_jsonb(after_),'evidenceAuditId',item.audit_id,'financialWrites',false));
  end if;
 end loop;
 for item in select r.movement_id,r.updated_by from public.win_receipt_sharing r
  join public.win_ops_notices n on n.source_type='RECEIPT' and n.source_id=r.movement_id::text
  where r.sent and n.resolved_at is null
 loop perform public.win_receipt_sync_notice(item.movement_id,item.updated_by);end loop;
end $reconcile$;

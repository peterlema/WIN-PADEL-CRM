-- Authorized metadata-only repair. Does not require deploying the UI or functions.
-- Idempotent: only unresolved notices with explicit, already-sent evidence qualify.
do $$
declare r record;before_ jsonb;after_ jsonb;financial_ text;payment_ text;count_ int:=0;
begin
 perform pg_catalog.pg_advisory_xact_lock(438011,2);
 for r in select n.id,n.source_id::uuid mid,s.updated_by,s.updated_at,s.revision
  from public.win_ops_notices n join public.win_receipt_sharing s on s.movement_id::text=n.source_id
  where n.source_type='RECEIPT' and n.resolved_at is null and s.sent
  order by n.id for update of n,s
 loop
  select jsonb_build_object('notice',to_jsonb(n),'receipts',(select jsonb_agg(to_jsonb(x) order by reference) from public.win_ops_receipts x where x.movement_id=r.mid))
   into before_ from public.win_ops_notices n where n.id=r.id;
  select md5(to_jsonb(m)::text) into financial_ from public.win_cash_movements m where m.id=r.mid;
  select md5(coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]')::text) into payment_
   from public.win_court_payments p join public.win_cash_movements m on m.reference_type='COURT_PAYMENT' and m.reference_id=p.id::text where m.id=r.mid;
  update public.win_ops_receipts set verified=true where movement_id=r.mid and not verified;
  update public.win_ops_notices set resolved_by=r.updated_by,resolved_at=now(),resolution='Comprobante enviado al grupo · conciliado con la marca existente' where id=r.id;
  select jsonb_build_object('notice',to_jsonb(n),'receipts',(select jsonb_agg(to_jsonb(x) order by reference) from public.win_ops_receipts x where x.movement_id=r.mid))
   into after_ from public.win_ops_notices n where n.id=r.id;
  if financial_ is distinct from (select md5(to_jsonb(m)::text) from public.win_cash_movements m where m.id=r.mid)
   or payment_ is distinct from (select md5(coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]')::text) from public.win_court_payments p join public.win_cash_movements m on m.reference_type='COURT_PAYMENT' and m.reference_id=p.id::text where m.id=r.mid) then
   raise exception 'RECEIPT_RECONCILIATION_FINANCIAL_CHANGE';
  end if;
  insert into public.win_cash_audit(actor_id,action,entity_type,entity_id,detail)
   values(r.updated_by,'RECEIPT_NOTICE_SYNC','RECEIPT',r.mid::text,jsonb_build_object(
    'automatic',true,'repair','receipt-notice-reconciliation-2026-12-05','movementId',r.mid,
    'originalMarkAt',r.updated_at,'originalMarkedBy',r.updated_by,'sharingRevision',r.revision,'before',before_,'after',after_,'financialUnchanged',true));
  count_=count_+1;
 end loop;
 raise notice 'Receipt notices reconciled: %',count_;
end $$;

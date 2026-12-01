-- Daily calendar work belongs to Reception. Keep session/module permissions,
-- availability, paid-amount limits, idempotency and all existing audit writes.
-- This migration changes function permissions/validation only; it edits no records.
do $autonomy$
declare d text; sig text;
begin
 foreach sig in array array['public.win_calendar_api(text,text,jsonb)','public.win_calendar_before_stabilization(text,text,jsonb)'] loop
  select pg_get_functiondef(sig::regprocedure) into d;
  if sig='public.win_calendar_api(text,text,jsonb)' then
   if position('ADMIN_ACTIVITY_CORRECTION_REQUIRED' in d)=0 or position('PRICE_REASON_REQUIRED' in d)=0 then raise exception 'RECEPTION_AUTONOMY_API_BASE_CHANGED';end if;
   d=replace(d,'role_<>''ADMIN''','role_ not in(''ADMIN'',''MANAGER'',''RECEPTION'')');
   d=replace(d,'reason_=btrim(coalesce(p->>''priceReason'',''''));',
    'reason_=coalesce(nullif(btrim(p->>''priceReason''),''''),''Ajuste de precio registrado en la operación''); normalized=normalized||jsonb_build_object(''priceReason'',reason_);');
   d=replace(d,'length(reason_)<5','length(reason_)=0');
  else
   if position('ADMIN_LATE_SKIP_REQUIRED' in d)=0 then raise exception 'RECEPTION_AUTONOMY_SKIP_BASE_CHANGED';end if;
   d=replace(d,'paid>0 and b.starts_at<now()+interval ''24 hours'' and role_<>''ADMIN''',
    'paid>0 and b.starts_at<now()+interval ''24 hours'' and role_ not in(''ADMIN'',''MANAGER'',''RECEPTION'')');
   d=replace(d,'length(btrim(coalesce(p->>''priceReason'','''')))<5','length(btrim(coalesce(p->>''priceReason'','''')))=0');
  end if;
  execute d;
 end loop;
 select pg_get_functiondef('public.win_calendar_move(text,jsonb)'::regprocedure) into d;
 if position('ADMIN_ACTIVITY_CORRECTION_REQUIRED' in d)=0 then raise exception 'RECEPTION_AUTONOMY_MOVE_BASE_CHANGED';end if;
 d=replace(d,'where role=''ADMIN'') then raise exception ''ADMIN_ACTIVITY_CORRECTION_REQUIRED''',
  'where role in(''ADMIN'',''MANAGER'',''RECEPTION'')) then raise exception ''ADMIN_ACTIVITY_CORRECTION_REQUIRED''');
 execute d;
end $autonomy$;

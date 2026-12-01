-- Routine scheduling records its author/time and before/after automatically.
-- Notes are optional; financial and availability rules stay in their existing functions.
do $flow$
declare d text; old_ text; new_ text;
begin
 select pg_get_functiondef('public.win_calendar_before_stabilization(text,text,jsonb)'::regprocedure) into d;
 d=replace(d,'if public.win_courts_starts_at_(dt,st)+make_interval(mins=>dur)<now() and length(btrim(coalesce(p->>''correctionReason'',p->>''note'','''')))<5 then raise exception ''REASON_REQUIRED'';end if;','');
 d=replace(d,'if b.performed_at is not null and length(btrim(coalesce(p->>''correctionReason'',p->>''note'','''')))<5 then raise exception ''REASON_REQUIRED'';end if;','');
 d=replace(d,'if length(notes)<5 then raise exception ''REASON_REQUIRED'';end if;','');
 old_='order by au.occurred_at desc limit 200)x)';
 new_='order by au.occurred_at desc,au.id desc limit 50 offset greatest(coalesce((p->>''offset'')::int,0),0))x)';
 if position(old_ in d)>0 then d=replace(d,old_,new_);
 elsif position(new_ in d)=0 then raise exception 'AUDIT_PAGINATION_BASE_CHANGED';end if;
 execute d;
 select pg_get_functiondef('public.win_calendar_api(text,text,jsonb)'::regprocedure) into d;
 d=replace(d,'s.id is null or b.starts_at<=now() or length(btrim(coalesce(p->>''note'','''')))<5','s.id is null or b.starts_at<=now()');
 execute d;
end $flow$;

alter table public.win_court_bookings drop constraint win_court_bookings_cancel;
alter table public.win_court_bookings add constraint win_court_bookings_cancel check (
 (status='CONFIRMED' and cancelled_at is null and cancelled_by is null)
 or (status='CANCELLED' and cancelled_at is not null and cancelled_by is not null));
alter table public.win_court_abono_skips drop constraint win_court_abono_skips_reason_check;
alter table public.win_court_abono_skips add constraint win_court_abono_skips_reason_check check(length(btrim(reason))<=400);

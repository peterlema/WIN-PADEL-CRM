-- A mixed collection can use the final total agreed at reception for this occurrence.
-- Existing cash/transfer inserts, request recovery, shift checks and audit stay authoritative.
do $mixed$ declare d text;old_ text;new_ text;begin
 select pg_get_functiondef('public.win_calendar_api(text,text,jsonb)'::regprocedure) into d;
 if position('agreedFinal' in d)=0 then
 old_=E'cash_=public.win_ops_money(p,''cash'');base_=public.win_ops_money(p,''transfer'');\n  state_=public.win_calendar_price_state(b,cash_,base_);';
 new_=E'cash_=public.win_ops_money(p,''cash'');base_=public.win_ops_money(p,''transfer'');\n  original_=b;\n  if p ? ''agreedFinal'' and p->>''agreedFinal'' is not null then\n   seed=public.win_calendar_price_seed(b);\n   seed=seed||jsonb_build_object(''mode'',''AGREED'',''tariffBase'',coalesce(seed->''tariffBase'',seed->''base''),''base'',public.win_ops_money(p,''agreedFinal''),''cash'',public.win_ops_money(p,''agreedFinal''),''agreedBy'',actor,''agreedAt'',now());\n   b.lesson=b.lesson||jsonb_build_object(''pricing'',seed);\n  end if;\n  state_=public.win_calendar_price_state(b,cash_,base_);';
 if position(old_ in d)=0 then raise exception 'MIXED_PAYMENT_BASE_CHANGED';end if;
 d=replace(d,old_,new_);
 old_=E'original_=b;\n  seed=public.win_calendar_price_seed(b);\n  update public.win_court_bookings set expected_amount=';
 if position(old_ in d)=0 then raise exception 'MIXED_AUDIT_BASE_CHANGED';end if;
 d=replace(d,old_,E'seed=public.win_calendar_price_seed(b);\n  update public.win_court_bookings set expected_amount=');
 execute d;
 end if;
end $mixed$;

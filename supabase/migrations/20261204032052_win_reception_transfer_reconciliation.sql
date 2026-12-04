-- Un turno o una jornada con devoluciones puede tener un neto de transferencias negativo.
-- El arqueo registra ese valor firmado y conserva el cálculo, las incidencias y los cierres previos.
alter table public.win_ops_day_controls
 drop constraint win_ops_day_controls_transfer_counted_check;

create function public.win_ops_transfer_net(p jsonb) returns numeric
language plpgsql immutable set search_path='' as $$
declare
 amount_ numeric;
begin
 if jsonb_typeof(p->'transfer')='null' then
  raise exception 'AMOUNT_INVALID';
 end if;
 amount_=coalesce(nullif(p->>'transfer','')::numeric,0);
 if abs(amount_)>1000000000 or amount_<>round(amount_,2) then
  raise exception 'AMOUNT_INVALID';
 end if;
 return amount_;
end $$;

revoke execute on function public.win_ops_transfer_net(jsonb) from public, anon, authenticated;
grant execute on function public.win_ops_transfer_net(jsonb) to service_role;

-- Las dos sustituciones se limitan al cierre de turno y la conciliación diaria.
-- Exigir exactamente dos coincidencias impide sobrescribir cambios concurrentes incompatibles.
do $$
declare
 definition_ text:=pg_get_functiondef('public.win_ops_control(text,jsonb)'::regprocedure);
 unsigned_amount_ text:='tr=public.win_ops_money(p,''transfer'')';
 unsigned_count_ text:='(tr>0 and cnt=0)';
begin
 if length(definition_)-length(replace(definition_,unsigned_amount_,''))<>2*length(unsigned_amount_)
    or length(definition_)-length(replace(definition_,unsigned_count_,''))<>2*length(unsigned_count_) then
  raise exception 'RECEPTION_TRANSFER_RECONCILIATION_DEFINITION_CHANGED';
 end if;
 execute replace(replace(definition_,unsigned_amount_,'tr=public.win_ops_transfer_net(p)'),unsigned_count_,'(tr<>0 and cnt=0)');
end $$;

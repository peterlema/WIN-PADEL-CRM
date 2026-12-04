-- Extend existing Bar catalog, stock and cash. No example business data.
create table public.win_bar_categories(id uuid primary key default gen_random_uuid(),parent_id uuid references public.win_bar_categories(id),name text not null check(length(btrim(name)) between 2 and 80),sort_order integer not null default 0 check(sort_order between 0 and 10000),active boolean not null default true,updated_at timestamptz not null default now(),updated_by uuid references win_auth.login_accounts(id),check(id is distinct from parent_id));
create unique index bar_category_name on public.win_bar_categories(coalesce(parent_id,'00000000-0000-0000-0000-000000000000'::uuid),lower(btrim(name)));
create index bar_categories_parent on public.win_bar_categories(parent_id);
create index bar_categories_author on public.win_bar_categories(updated_by);
alter table public.win_bar_categories enable row level security;
revoke all on public.win_bar_categories from public,anon,authenticated;
grant select,insert,update on public.win_bar_categories to service_role;
insert into public.win_bar_categories(name,sort_order) select min(category),row_number() over(order by lower(btrim(category)))::integer*10 from public.win_products where business_unit='CAFE_BAR' group by lower(btrim(category));
alter table public.win_products add column bar_category_id uuid references public.win_bar_categories(id),add column bar_subcategory_id uuid references public.win_bar_categories(id),add column bar_stock_tracked boolean not null default true,add column bar_draft boolean not null default false,add column bar_notes text not null default '' check(length(bar_notes)<=1000);
create index bar_product_category on public.win_products(bar_category_id);
create index bar_product_subcategory on public.win_products(bar_subcategory_id);
update public.win_products p set bar_category_id=c.id from public.win_bar_categories c where p.business_unit='CAFE_BAR' and lower(btrim(p.category))=lower(btrim(c.name));
alter table public.win_products drop constraint win_products_name_check;
alter table public.win_products add constraint win_products_name_check check(length(btrim(name))<=120 and ((business_unit='CAFE_BAR' and bar_draft) or length(btrim(name))>=2));
drop index public.win_products_unique_variant;
create unique index win_products_unique_variant on public.win_products(business_unit,lower(btrim(name)),lower(btrim(variant))) where business_unit<>'CAFE_BAR' or not bar_draft;
alter table public.win_bar_order_items add column bar_category_snapshot text,add column bar_subcategory_snapshot text,add column bar_stock_tracked_snapshot boolean;
create function public.win_bar_catalog_line_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare pr public.win_products;begin
 select * into pr from public.win_products where id=new.product_id and business_unit='CAFE_BAR' for update;
 if not found or pr.bar_draft or not pr.active or length(btrim(pr.name))<2 or pr.sale_price is null or pr.sale_price<=0 then raise exception 'PRICE_NOT_SET';end if;
 new.bar_category_snapshot=coalesce((select name from public.win_bar_categories where id=pr.bar_category_id),nullif(pr.category,'Sin categoría'));
 new.bar_subcategory_snapshot=(select name from public.win_bar_categories where id=pr.bar_subcategory_id);
 new.bar_stock_tracked_snapshot=pr.bar_stock_tracked;return new;
end;$$;
create trigger bar_catalog_line_guard before insert on public.win_bar_order_items for each row execute function public.win_bar_catalog_line_guard();
do $$declare definition_ text;needle text:='select coalesce(sum(quantity_change),0) into qty from public.win_bar_stock_movements where product_id=p.id;';begin
 select pg_get_functiondef('public.win_bar_stock_guard()'::regprocedure) into definition_;
 if position(needle in definition_)=0 then raise exception 'BAR_STOCK_BASE_CHANGED';end if;
 execute replace(definition_,needle,'if not p.bar_stock_tracked then if new.kind=''SALE'' then return null;else raise exception ''BAR_STOCK_DISABLED'';end if;end if;'||chr(10)||needle);
end;$$;
alter function public.win_bar_products_list(text) rename to win_bar_products_list_v251_;
create function public.win_bar_products_list(p_token text) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result_ jsonb;items_ jsonb;admin_ boolean;begin
 result_=public.win_bar_products_list_v251_(p_token);admin_=coalesce((result_->>'canEdit')::boolean,false);
 select coalesce(jsonb_agg(item||jsonb_build_object('categoryId',p.bar_category_id,'subcategoryId',p.bar_subcategory_id,'category',coalesce(c.name,p.category),'subcategory',s.name,'categoryOrder',coalesce(c.sort_order,10001),'subcategoryOrder',coalesce(s.sort_order,0),'costLocked',case when admin_ then exists(select 1 from public.win_bar_stock_movements where product_id=p.id and kind='RECEIPT') end,'stockTracked',p.bar_stock_tracked,'draft',p.bar_draft,'notes',case when admin_ then p.bar_notes end,'updatedAt',p.updated_at,'sellable',not p.bar_draft and p.active and length(btrim(p.name))>=2 and p.sale_price>0,'stockKnown',p.bar_stock_tracked and p.stock_configured,'stock',case when p.bar_stock_tracked then item->'stock' end,'lowStock',p.bar_stock_tracked and coalesce((item->>'lowStock')::boolean,false),'inventoryValue',case when admin_ and p.bar_stock_tracked then item->'inventoryValue' end)
 order by coalesce(c.sort_order,10001),coalesce(c.name,p.category),coalesce(s.sort_order,0),p.name,p.variant),'[]') into items_
 from jsonb_array_elements(result_->'products') item join public.win_products p on p.id=(item->>'id')::uuid left join public.win_bar_categories c on c.id=p.bar_category_id left join public.win_bar_categories s on s.id=p.bar_subcategory_id where admin_ or not p.bar_draft;
 return result_||jsonb_build_object('products',items_,'categories',case when admin_ then coalesce((select jsonb_agg(to_jsonb(c) order by sort_order,name) from public.win_bar_categories c),'[]') else '[]'::jsonb end);
end;$$;
create function public.win_bar_catalog_api(p_token text,p_action text,p jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid;role_ text;req uuid;saved public.win_bar_inventory_requests;target uuid;old_ public.win_products;new_ public.win_products;c public.win_bar_categories;before_ jsonb;result_ jsonb;category_ uuid;sub_ uuid;parent_ uuid;name_ text;variant_ text;note_ text;draft_ boolean;tracked_ boolean;active_ boolean;price_ numeric;cost_ numeric;initial_ integer;minimum_ integer;balance_ bigint;estimated_ boolean;weighted_cost boolean:=false;position_ integer;
begin
 select account_id,role into actor,role_ from public.win_pin_session(p_token);
 if actor is null then raise exception 'SESSION_INVALID';end if;
 if role_<>'ADMIN' or not public.win_bar_allowed(actor) then raise exception 'NOT_AUTHORIZED';end if;
 req=(p->>'requestId')::uuid;if req is null then raise exception 'BAR_REQUEST_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('bar-request:'||req::text,0));
 select * into saved from public.win_bar_inventory_requests where request_id=req;
 if found then if saved.actor_id<>actor or saved.action<>p_action or saved.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;return saved.result||jsonb_build_object('replayed',true);end if;
 target=nullif(p->>'id','')::uuid;name_=btrim(coalesce(p->>'name',''));note_=btrim(coalesce(p->>'notes',''));
 if p_action='catalog.category.save' then
  perform pg_advisory_xact_lock(hashtextextended('bar-category',0));parent_=nullif(p->>'parentId','')::uuid;position_=coalesce((p->>'sortOrder')::integer,0);active_=coalesce((p->>'active')::boolean,true);
  if length(name_) not between 2 and 80 or position_ not between 0 and 10000 then raise exception 'BAR_CATALOG_INVALID';end if;
  if parent_ is not null and not exists(select 1 from public.win_bar_categories where id=parent_ and parent_id is null and id is distinct from target) then raise exception 'BAR_CATEGORY_INVALID';end if;
  if target is not null then
   select * into c from public.win_bar_categories where id=target for update;
   if not found or c.updated_at is distinct from (p->>'updatedAt')::timestamptz then raise exception 'BAR_CATALOG_STALE';end if;
   if parent_ is not null and exists(select 1 from public.win_bar_categories where parent_id=target) then raise exception 'BAR_CATEGORY_LEVEL';end if;
   if c.parent_id is distinct from parent_ and exists(select 1 from public.win_products where bar_category_id=target or bar_subcategory_id=target) then raise exception 'BAR_CATEGORY_IN_USE';end if;
   before_=to_jsonb(c);update public.win_bar_categories set name=name_,parent_id=parent_,sort_order=position_,active=active_,updated_at=clock_timestamp(),updated_by=actor where id=target;
  else insert into public.win_bar_categories(name,parent_id,sort_order,active,updated_by) values(name_,parent_,position_,active_,actor) returning id into target;end if;
  select to_jsonb(x) into result_ from public.win_bar_categories x where id=target;
 elsif p_action='catalog.product.save' then
  draft_=coalesce((p->>'draft')::boolean,false);tracked_=coalesce((p->>'stockTracked')::boolean,false);active_=coalesce((p->>'active')::boolean,true);category_=nullif(p->>'categoryId','')::uuid;sub_=nullif(p->>'subcategoryId','')::uuid;variant_=btrim(coalesce(p->>'variant',''));price_=nullif(p->>'salePrice','')::numeric;cost_=nullif(p->>'unitCost','')::numeric;initial_=nullif(p->>'initialStock','')::integer;minimum_=nullif(p->>'stockMin','')::integer;estimated_=coalesce((p->>'costEstimated')::boolean,true);
  if length(name_)>120 or (not draft_ and length(name_)<2) or length(variant_)>90 or length(note_)>1000 or (price_ is not null and (price_<0 or price_>1000000000 or price_<>round(price_,2))) or (cost_ is not null and (cost_<0 or cost_>1000000000 or cost_<>round(cost_,8))) or minimum_<0 or initial_<0 or initial_>1000000 then raise exception 'BAR_CATALOG_INVALID';end if;
  if category_ is not null then
   select * into c from public.win_bar_categories where id=category_ and parent_id is null for share;
   if not found then raise exception 'BAR_CATEGORY_INVALID';end if;
  end if;
  if sub_ is not null then
   perform 1 from public.win_bar_categories where id=sub_ and parent_id=category_ for share;
   if not found then raise exception 'BAR_CATEGORY_INVALID';end if;
  end if;
  if target is not null then
   select * into old_ from public.win_products where id=target and business_unit='CAFE_BAR' for update;
   if not found or old_.updated_at is distinct from (p->>'updatedAt')::timestamptz then raise exception 'BAR_CATALOG_STALE';end if;
   before_=to_jsonb(old_);select coalesce(sum(quantity_change),0) into balance_ from public.win_bar_stock_movements where product_id=target;
   if old_.bar_stock_tracked<>tracked_ and balance_<>0 then raise exception 'BAR_STOCK_MODE_BALANCE';end if;
   if old_.stock_configured and initial_ is not null then raise exception 'BAR_OPENING_EXISTS';end if;
   select exists(select 1 from public.win_bar_stock_movements where product_id=target and kind='RECEIPT') into weighted_cost;
   if weighted_cost and (old_.unit_cost is distinct from cost_ or old_.cost_is_provisional<>estimated_) then raise exception 'BAR_COST_WEIGHTED';end if;
   update public.win_products set name=name_,variant=variant_,category=coalesce(c.name,'Sin categoría'),bar_category_id=category_,bar_subcategory_id=sub_,sale_price=price_,active=active_,bar_draft=draft_,bar_stock_tracked=tracked_,bar_notes=note_,stock_min=case when tracked_ then minimum_ end,stock_configured=case when old_.bar_stock_tracked<>tracked_ then false else stock_configured end,updated_by=actor,updated_at=clock_timestamp() where id=target;
  else insert into public.win_products(business_unit,name,variant,category,bar_category_id,bar_subcategory_id,sale_price,active,bar_draft,bar_stock_tracked,bar_notes,stock_min,created_by,updated_by) values('CAFE_BAR',name_,variant_,coalesce(c.name,'Sin categoría'),category_,sub_,price_,active_,draft_,tracked_,note_,case when tracked_ then minimum_ end,actor,actor) returning id into target;end if;
  if tracked_ and initial_ is not null then
   if initial_>0 then insert into public.win_bar_stock_movements(product_id,quantity_change,recorded_by,kind,source_key,note,unit_cost,cost_is_provisional) values(target,initial_,actor,'OPENING','CATALOG:'||req,'Stock inicial informado al crear producto',cost_,estimated_ and cost_ is not null);
   else update public.win_products set stock_configured=true where id=target;end if;
  end if;
  if not weighted_cost then
   update public.win_products set unit_cost=cost_,automatic_unit_cost=case when not estimated_ then cost_ end,provisional_initial_cost=case when estimated_ then round(cost_,2) end,initial_basis_cost=cost_,initial_cost_fraction=case when cost_ is null then 0 else 1 end,cost_is_provisional=cost_ is not null and estimated_,cost_version=cost_version+1 where id=target;
  end if;
  select * into new_ from public.win_products where id=target;result_=to_jsonb(new_);
  insert into public.win_product_audit(product_id,actor_id,action,old_record,new_record) values(target,actor,case when old_.id is null then 'CREATE' else 'UPDATE' end,before_,result_);
 else raise exception 'BAR_ACTION_INVALID';end if;
 insert into public.win_bar_inventory_audit(actor_id,action,reference_id,before_record,after_record) values(actor,p_action,target,before_,result_);result_=jsonb_build_object('ok',true,'id',target);
 insert into public.win_bar_inventory_requests(request_id,actor_id,action,payload,result) values(req,actor,p_action,p,result_);return result_;
end;$$;

-- Corrections are compensating records: original sales, payments and cash entries remain intact.
create table public.win_bar_finance_adjustments(id uuid primary key default gen_random_uuid(),request_id uuid not null unique,order_id uuid references public.win_bar_orders(id),movement_id uuid references public.win_bar_cash_movements(id),kind text not null check(kind in('VOID','REFUND','METHOD','REVERSE')),reduction numeric(14,2) not null default 0 check(reduction>=0),restocked boolean not null default false,note text not null check(length(btrim(note)) between 5 and 1000),actor_id uuid not null references win_auth.login_accounts(id),created_at timestamptz not null default now());
create index bar_adjust_order on public.win_bar_finance_adjustments(order_id);
create index bar_adjust_movement on public.win_bar_finance_adjustments(movement_id);
create index bar_adjust_actor on public.win_bar_finance_adjustments(actor_id);
create index bar_adjust_date on public.win_bar_finance_adjustments(created_at);
alter table public.win_bar_finance_adjustments enable row level security;
revoke all on public.win_bar_finance_adjustments from public,anon,authenticated;
grant select,insert on public.win_bar_finance_adjustments to service_role;
create trigger bar_adjust_immutable before update or delete on public.win_bar_finance_adjustments for each row execute function public.win_bar_immutable();
alter table public.win_bar_cash_movements add column reverses_id uuid references public.win_bar_cash_movements(id);
create unique index bar_movement_reversed_once on public.win_bar_cash_movements(reverses_id) where reverses_id is not null;
alter table public.win_bar_cash_movements drop constraint bar_movement_kind,drop constraint bar_movement_reference;
alter table public.win_bar_cash_movements add constraint bar_movement_kind check(kind in('SALE','PURCHASE_PAYMENT','EXPENSE','WITHDRAWAL','REFUND','REVERSAL','CORRECTION')),
 add constraint bar_movement_reference check((kind='SALE' and amount_signed>0 and order_id is not null and purchase_id is null) or (kind='PURCHASE_PAYMENT' and amount_signed<0 and purchase_id is not null and order_id is null) or (kind in('EXPENSE','WITHDRAWAL') and amount_signed<0 and purchase_id is null and order_id is null) or (kind='REFUND' and amount_signed<0 and order_id is not null and purchase_id is null) or (kind='CORRECTION' and order_id is not null and purchase_id is null) or (kind='REVERSAL' and reverses_id is not null));
alter table public.win_bar_order_payments drop constraint win_bar_order_payments_amount_check;
alter table public.win_bar_order_payments add constraint win_bar_order_payments_amount_check check(amount<>0);
create function public.win_bar_net_total_(order_ uuid) returns numeric language sql stable security invoker set search_path='' as $$
 select o.total-coalesce((select sum(reduction) from public.win_bar_finance_adjustments where order_id=o.id),0) from public.win_bar_orders o where id=order_
$$;
create function public.win_bar_finance_adjust(p_token text,p jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid;role_ text;req uuid;saved public.win_bar_inventory_requests;sh public.win_bar_cash_shifts;o public.win_bar_orders;m public.win_bar_cash_movements;line record;kind_ text;method_ text;note_ text;amount_ numeric;net_ numeric;paid_ numeric;cash_available numeric;cash_due numeric;target uuid;cash_ uuid;child_ uuid;result_ jsonb;restock_ boolean;
begin
 select account_id,role into actor,role_ from public.win_pin_session(p_token);
 if actor is null then raise exception 'SESSION_INVALID';end if;
 if role_<>'ADMIN' or not public.win_bar_allowed(actor) then raise exception 'NOT_AUTHORIZED';end if;
 req=(p->>'requestId')::uuid;if req is null then raise exception 'BAR_REQUEST_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('bar-request:'||req::text,0));select * into saved from public.win_bar_inventory_requests where request_id=req;
 if found then if saved.actor_id<>actor or saved.action<>'finance.adjust' or saved.payload<>p then raise exception 'REQUEST_ID_REUSED';end if;return saved.result||jsonb_build_object('replayed',true);end if;
 kind_=p->>'kind';note_=btrim(coalesce(p->>'note',''));method_=p->>'method';amount_=nullif(p->>'amount','')::numeric;restock_=coalesce((p->>'restock')::boolean,false);
 if kind_ is null or kind_ not in('VOID','REFUND','METHOD','REVERSE') or length(note_) not between 5 and 1000 then raise exception 'BAR_ADJUST_INVALID';end if;
 select * into sh from public.win_bar_cash_shifts where status='OPEN' for update;if not found then raise exception 'BAR_SHIFT_NOT_OPEN';end if;
 if kind_ in('METHOD','REVERSE') then
  select * into m from public.win_bar_cash_movements where id=(p->>'movementId')::uuid;
  if not found or m.shift_id<>sh.id or m.kind not in('SALE','EXPENSE','WITHDRAWAL','CORRECTION') or exists(select 1 from public.win_bar_cash_movements where reverses_id=m.id) then raise exception 'BAR_ADJUST_MOVEMENT';end if;
  if (kind_='METHOD' and (m.order_id is null or m.amount_signed<=0 or method_ is null or method_ not in('CASH','TRANSFER','CARD') or method_=m.payment_method)) or (kind_='REVERSE' and m.order_id is not null) then raise exception 'BAR_ADJUST_INVALID';end if;
  if m.order_id is not null then
   perform 1 from public.win_bar_orders where id=m.order_id for update;
   if exists(select 1 from public.win_bar_finance_adjustments where order_id=m.order_id and kind='VOID') then raise exception 'BAR_ADJUST_ORDER';end if;
   if m.amount_signed>coalesce((select sum(amount) from public.win_bar_order_payments where order_id=m.order_id and method=m.payment_method),0) then raise exception 'BAR_ADJUST_AMOUNT';end if;
  end if;
  child_=gen_random_uuid();insert into public.win_bar_cash_movements(request_id,shift_id,recorded_by,kind,payment_method,amount_signed,order_id,purchase_id,reverses_id,note) values(child_,sh.id,actor,'REVERSAL',m.payment_method,-m.amount_signed,m.order_id,m.purchase_id,m.id,note_) returning id into cash_;
  if m.order_id is not null then
   insert into public.win_bar_order_payments(request_id,order_id,bar_cash_movement_id,paid_by,amount,method) values(child_,m.order_id,cash_,actor,-m.amount_signed,m.payment_method);
   child_=gen_random_uuid();insert into public.win_bar_cash_movements(request_id,shift_id,recorded_by,kind,payment_method,amount_signed,order_id,note) values(child_,sh.id,actor,'CORRECTION',method_,m.amount_signed,m.order_id,note_) returning id into cash_;
   insert into public.win_bar_order_payments(request_id,order_id,bar_cash_movement_id,paid_by,amount,method) values(child_,m.order_id,cash_,actor,m.amount_signed,method_);
  end if;
  insert into public.win_bar_finance_adjustments(request_id,order_id,movement_id,kind,note,actor_id) values(req,m.order_id,m.id,kind_,note_,actor) returning id into target;
 else
  select * into o from public.win_bar_orders where id=(p->>'orderId')::uuid for update;
  if not found or exists(select 1 from public.win_bar_finance_adjustments where order_id=o.id and kind='VOID') then raise exception 'BAR_ADJUST_ORDER';end if;
  net_=public.win_bar_net_total_(o.id);select coalesce(sum(amount),0) into paid_ from public.win_bar_order_payments where order_id=o.id;
  cash_available=greatest((public.win_bar_shift_totals(sh.id)->>'cashExpected')::numeric,0);
  if kind_='REFUND' then
   if amount_ is null or amount_<=0 or amount_<>round(amount_,2) or amount_>least(net_,paid_) or method_ is null or method_ not in('CASH','TRANSFER','CARD') or restock_ then raise exception 'BAR_ADJUST_INVALID';end if;
   -- The refund cannot exceed the money remaining in this same payment method.
   if amount_>coalesce((select sum(amount) from public.win_bar_order_payments where order_id=o.id and method=method_),0) then raise exception 'BAR_ADJUST_AMOUNT';end if;
   if method_='CASH' and amount_>cash_available then raise exception 'BAR_ADJUST_CASH_INSUFFICIENT';end if;
   child_=gen_random_uuid();insert into public.win_bar_cash_movements(request_id,shift_id,recorded_by,kind,payment_method,amount_signed,order_id,note) values(child_,sh.id,actor,'REFUND',method_,-amount_,o.id,note_) returning id into cash_;
   insert into public.win_bar_order_payments(request_id,order_id,bar_cash_movement_id,paid_by,amount,method) values(child_,o.id,cash_,actor,-amount_,method_);
  else
   -- Error cancellation: reverse all remaining collections in the current Bar cash shift.
   amount_=net_;
   if exists(select 1 from public.win_bar_finance_adjustments where order_id=o.id and kind='REFUND') then raise exception 'BAR_VOID_AFTER_REFUND';end if;
   select coalesce(sum(amount),0) into cash_due from public.win_bar_order_payments where order_id=o.id and method='CASH';
   if cash_due>cash_available then raise exception 'BAR_ADJUST_CASH_INSUFFICIENT';end if;
   for line in select method,sum(amount) amount from public.win_bar_order_payments where order_id=o.id group by method having sum(amount)>0 loop
    child_=gen_random_uuid();insert into public.win_bar_cash_movements(request_id,shift_id,recorded_by,kind,payment_method,amount_signed,order_id,note) values(child_,sh.id,actor,'REFUND',line.method,-line.amount,o.id,note_) returning id into cash_;
    insert into public.win_bar_order_payments(request_id,order_id,bar_cash_movement_id,paid_by,amount,method) values(child_,o.id,cash_,actor,-line.amount,line.method);
   end loop;
   if restock_ then
    perform 1 from public.win_products where id in(select product_id from public.win_bar_order_items where order_id=o.id) order by id for update;
    for line in select i.*,s.id stock_id from public.win_bar_order_items i left join public.win_bar_stock_movements s on s.order_item_id=i.id and s.kind='SALE' where i.order_id=o.id loop
     if line.stock_id is not null then
      if not (select bar_stock_tracked from public.win_products where id=line.product_id) then raise exception 'BAR_STOCK_DISABLED';end if;
      insert into public.win_bar_stock_movements(product_id,quantity_change,recorded_by,kind,source_key,note,unit_cost,cost_is_provisional) values(line.product_id,line.quantity,actor,'ADJUSTMENT','VOID:'||req||':'||line.id,note_,line.unit_cost,line.cost_is_provisional);
     end if;
    end loop;
   end if;
  end if;
  insert into public.win_bar_finance_adjustments(request_id,order_id,kind,reduction,restocked,note,actor_id) values(req,o.id,kind_,amount_,restock_,note_,actor) returning id into target;
 end if;
 insert into public.win_bar_inventory_audit(actor_id,action,reference_id,after_record) values(actor,'finance.adjust',target,p);
 result_=jsonb_build_object('ok',true,'id',target);insert into public.win_bar_inventory_requests(request_id,actor_id,action,payload,result) values(req,actor,'finance.adjust',p,result_);return result_;
end;$$;

-- Restrict the existing pending-payment path to the effective outstanding balance, retaining its idempotency.
alter function public.win_bar_order_pay(text,uuid,uuid,numeric,text) rename to win_bar_order_pay_v251_;
create function public.win_bar_order_pay(p_token text,p_request_id uuid,p_order_id uuid,p_amount numeric,p_method text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid;balance_ numeric;result_ jsonb;begin
 select account_id into actor from public.win_pin_session(p_token);if actor is null then raise exception 'SESSION_INVALID';end if;
 if not public.win_bar_allowed(actor) then raise exception 'NOT_AUTHORIZED';end if;
 -- Delegate replays first; no new money can be posted on this branch.
 if exists(select 1 from public.win_bar_order_payments where request_id=p_request_id) then return public.win_bar_order_pay_v251_(p_token,p_request_id,p_order_id,p_amount,p_method);end if;
 perform 1 from public.win_bar_cash_shifts where status='OPEN' for update;
 perform 1 from public.win_bar_orders where id=p_order_id for update;
 balance_=public.win_bar_net_total_(p_order_id)-coalesce((select sum(amount) from public.win_bar_order_payments where order_id=p_order_id),0);
 if balance_ is null or balance_<=0 or exists(select 1 from public.win_bar_finance_adjustments where order_id=p_order_id and kind='VOID') then raise exception 'ORDER_NOT_PENDING';end if;
 if p_amount>balance_ then raise exception 'PAYMENT_EXCEEDS_BALANCE';end if;
 result_=public.win_bar_order_pay_v251_(p_token,p_request_id,p_order_id,p_amount,p_method);
 if balance_=p_amount then update public.win_bar_orders set status='PAID' where id=p_order_id;end if;
 return result_||jsonb_build_object('remaining',balance_-p_amount);
end;$$;
-- Account statements remain append-only and show reductions separately from cash returned.
do $$declare d text;f regprocedure;begin
 foreach f in array array['public.win_bar_accounts(text,jsonb)'::regprocedure,'public.win_bar_pending(text)'::regprocedure,'public.win_bar_court_pending(text,text,date,time)'::regprocedure,'public.win_bar_court_day_pending(text,date)'::regprocedure,'public.win_bar_private_api(text,text,jsonb)'::regprocedure] loop
  select pg_get_functiondef(f) into d;
  if f='public.win_bar_accounts(text,jsonb)'::regprocedure then
   d=replace(d,'select o.*,coalesce','select o.*,public.win_bar_net_total_(o.id) net_total,coalesce');
   d=replace(d,'total>paid','net_total>paid');d=replace(d,'total=paid','net_total=paid');d=replace(d,'sum(total-paid)','sum(net_total-paid)');
  end if;
  d=replace(d,'o.total','public.win_bar_net_total_(o.id)');
  if f='public.win_bar_private_api(text,text,jsonb)'::regprocedure then d=replace(d,'and o.status=''OPEN'' order by','and o.status=''OPEN'' and public.win_bar_net_total_(o.id)>coalesce((select sum(amount) from public.win_bar_order_payments where order_id=o.id),0) order by');end if;
  execute d;
 end loop;
 select pg_get_functiondef('public.win_bar_private_statement_(uuid,date,date)'::regprocedure) into d;
 d=replace(d,'union all'||chr(10)||' select py.id', 'union all select a.id::text,a.created_at,a.order_id,''ADJUSTMENT'',''Anulación / devolución'',null::integer,null::numeric,-a.reduction,0::numeric,null::text from public.win_bar_finance_adjustments a join orders_ o on o.id=a.order_id where a.reduction>0 union all'||chr(10)||' select py.id');
 d=replace(d,'o.total','public.win_bar_net_total_(o.id)');execute d;
end;$$;

-- Allocate cumulative refunds in cents, using highest averages to distribute the remainder.
-- Subtract the allocation before this refund so each line stays within its original price.
create function public.win_bar_refund_lines_(adjustment_ uuid) returns table(line_id uuid,amount numeric) language sql stable security invoker set search_path='' as $$
 with refund as (
  select a.order_id,a.reduction*100 cents,
   coalesce((select sum(prior.reduction)*100 from public.win_bar_finance_adjustments prior
    where prior.order_id=a.order_id and prior.kind='REFUND' and (prior.created_at,prior.id)<(a.created_at,a.id)),0) prior_cents
  from public.win_bar_finance_adjustments a where a.id=adjustment_ and a.kind='REFUND'
 ), quotas as (
  select i.id,t.stage,t.cents,i.amount*100 line_cents,div(t.cents*i.amount,o.total) whole
  from refund r join public.win_bar_orders o on o.id=r.order_id and o.total>0
  join public.win_bar_order_items i on i.order_id=o.id
  cross join lateral (values (0,r.prior_cents),(1,r.prior_cents+r.cents)) t(stage,cents)
 ), remainders as (
  select q.*,q.cents-sum(q.whole) over(partition by q.stage) remainder from quotas q
 ), candidates as (
  select q.id,q.stage,q.remainder,
   row_number() over(partition by q.stage order by div(q.line_cents*1e30::numeric,q.whole+g.step) desc,q.id,g.step) priority
  from remainders q cross join lateral generate_series(1,q.remainder::integer) g(step)
  where q.whole+g.step<=q.line_cents
 ), extras as (
  select c.id,c.stage,count(*) cents from candidates c where c.priority<=c.remainder group by c.id,c.stage
 )
 select q.id,sum(case when q.stage=1 then 1 else -1 end*(q.whole+coalesce(e.cents,0)))/100
 from quotas q left join extras e on e.id=q.id and e.stage=q.stage group by q.id
$$;
create function public.win_bar_finance_lines_(start_ date,end_ date) returns table(product_id uuid,name text,category text,subcategory text,units bigint,revenue numeric,cost numeric,unknown_units bigint,estimated_units bigint,known_revenue numeric) language sql stable security invoker set search_path='' as $$
 with events as(
 select i.product_id,i.product_label name,coalesce(i.bar_category_snapshot,'Sin categoría histórica') category,coalesce(i.bar_subcategory_snapshot,'') subcategory,i.quantity::bigint units,i.amount revenue,i.quantity*i.unit_cost cost,case when i.unit_cost is null then i.quantity else 0 end::bigint unknown_units,case when i.cost_is_provisional then i.quantity else 0 end::bigint estimated_units,
  case when i.unit_cost is not null then i.amount else 0 end known_revenue
 from public.win_bar_order_items i join public.win_bar_orders o on o.id=i.order_id
 where o.created_at>=start_::timestamp at time zone 'America/Argentina/Buenos_Aires' and o.created_at<(end_+1)::timestamp at time zone 'America/Argentina/Buenos_Aires' and not exists(select 1 from public.win_bar_finance_adjustments a where a.order_id=o.id and kind='VOID')
 union all
 select i.product_id,i.product_label,coalesce(i.bar_category_snapshot,'Sin categoría histórica'),coalesce(i.bar_subcategory_snapshot,''),0::bigint,-allocation.amount,0::numeric,0::bigint,0::bigint,
  case when i.unit_cost is not null then -allocation.amount else 0 end
 from public.win_bar_finance_adjustments a
 cross join lateral public.win_bar_refund_lines_(a.id) allocation join public.win_bar_order_items i on i.id=allocation.line_id
 where a.kind='REFUND' and a.created_at>=start_::timestamp at time zone 'America/Argentina/Buenos_Aires' and a.created_at<(end_+1)::timestamp at time zone 'America/Argentina/Buenos_Aires'
 ) select product_id,name,category,subcategory,sum(units)::bigint,sum(revenue),sum(cost),sum(unknown_units)::bigint,sum(estimated_units)::bigint,
  case when sum(unknown_units)=0 then sum(revenue) else sum(known_revenue) end
 from events group by product_id,name,category,subcategory
$$;
alter function public.win_bar_period_summary(date,date) rename to win_bar_period_summary_v251_;
create function public.win_bar_period_summary(start_ date,end_ date) returns jsonb language sql stable security invoker set search_path='' as $$
 with lines_ as(select * from public.win_bar_finance_lines_(start_,end_)),cash_ as(select * from public.win_bar_cash_movements where occurred_at>=start_::timestamp at time zone 'America/Argentina/Buenos_Aires' and occurred_at<(end_+1)::timestamp at time zone 'America/Argentina/Buenos_Aires'),orders_ as(select o.* from public.win_bar_orders o where created_at>=start_::timestamp at time zone 'America/Argentina/Buenos_Aires' and created_at<(end_+1)::timestamp at time zone 'America/Argentina/Buenos_Aires' and not exists(select 1 from public.win_bar_finance_adjustments a where a.order_id=o.id and kind='VOID'))
 select public.win_bar_period_summary_v251_(start_,end_)||jsonb_build_object(
 'sales',(select coalesce(sum(revenue),0) from lines_),'orders',(select count(*) from orders_),'units',(select coalesce(sum(units),0) from lines_),
 'collected',(select coalesce(sum(amount_signed),0) from cash_ where order_id is not null),
 'cash',(select coalesce(sum(amount_signed),0) from cash_ where order_id is not null and payment_method='CASH'),
 'transfer',(select coalesce(sum(amount_signed),0) from cash_ where order_id is not null and payment_method='TRANSFER'),
 'card',(select coalesce(sum(amount_signed),0) from cash_ where order_id is not null and payment_method='CARD'),
 'pending',(select coalesce(sum(greatest(0,public.win_bar_net_total_(o.id)-coalesce((select sum(amount) from public.win_bar_order_payments where order_id=o.id),0))),0) from orders_ o),
 'oldDebtCollections',(select coalesce(sum(c.amount_signed),0) from cash_ c join public.win_bar_orders o on o.id=c.order_id where o.created_at<start_::timestamp at time zone 'America/Argentina/Buenos_Aires'),
 'refunds',(select -coalesce(sum(amount_signed),0) from cash_ where kind='REFUND'),
 'expenses',(select -coalesce(sum(c.amount_signed),0) from cash_ c left join public.win_bar_cash_movements original on original.id=c.reverses_id where c.kind='EXPENSE' or (c.kind='REVERSAL' and original.kind='EXPENSE')),
 'withdrawals',(select -coalesce(sum(c.amount_signed),0) from cash_ c left join public.win_bar_cash_movements original on original.id=c.reverses_id where c.kind='WITHDRAWAL' or (c.kind='REVERSAL' and original.kind='WITHDRAWAL')),
 'cogs',(select coalesce(sum(cost),0) from lines_),'unknownCostUnits',(select coalesce(sum(unknown_units),0) from lines_),'estimatedCostUnits',(select coalesce(sum(estimated_units),0) from lines_),
 'knownCostRevenue',(select coalesce(sum(known_revenue),0) from lines_),
 'grossMargin',(select coalesce(sum(known_revenue-coalesce(cost,0)),0) from lines_),
 'topProducts',coalesce((select jsonb_agg(to_jsonb(x)) from(select product_id,max(name) name,sum(units) units,sum(revenue) sales from lines_ group by product_id order by sum(units) desc,product_id limit 8)x),'[]'))
$$;
-- Existing physical cash formula is unchanged: only CASH contributes to the expected amount.
create or replace function public.win_bar_shift_totals(p_shift uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('openingCash',s.opening_cash,
 'transfersReceived',coalesce(sum(m.amount_signed) filter(where m.payment_method='TRANSFER' and m.amount_signed>0),0),
 'transfersPaid',-coalesce(sum(m.amount_signed) filter(where m.payment_method='TRANSFER' and m.amount_signed<0),0),
 'transfersNet',coalesce(sum(m.amount_signed) filter(where m.payment_method='TRANSFER'),0),
 'cardsReceived',coalesce(sum(m.amount_signed) filter(where m.payment_method='CARD' and m.amount_signed>0),0),
 'cashNet',coalesce(sum(m.amount_signed) filter(where m.payment_method='CASH'),0),
 'cashSales',coalesce(sum(m.amount_signed) filter(where m.order_id is not null and m.payment_method='CASH'),0),
 'transferSales',coalesce(sum(m.amount_signed) filter(where m.order_id is not null and m.payment_method='TRANSFER'),0),
 'cardSales',coalesce(sum(m.amount_signed) filter(where m.order_id is not null and m.payment_method='CARD'),0),
 'supplierPayments',-coalesce(sum(m.amount_signed) filter(where m.purchase_id is not null),0),
 'expenses',-coalesce(sum(m.amount_signed) filter(where m.kind='EXPENSE' or (m.kind='REVERSAL' and original.kind='EXPENSE')),0),
 'withdrawals',-coalesce(sum(m.amount_signed) filter(where m.kind='WITHDRAWAL' or (m.kind='REVERSAL' and original.kind='WITHDRAWAL')),0),
 'cashOut',-coalesce(sum(m.amount_signed) filter(where m.order_id is null and m.payment_method='CASH'),0),
 'transferOut',-coalesce(sum(m.amount_signed) filter(where m.order_id is null and m.payment_method='TRANSFER'),0),
 'cardOut',-coalesce(sum(m.amount_signed) filter(where m.order_id is null and m.payment_method='CARD'),0),
 'cashExpected',s.opening_cash+coalesce(sum(m.amount_signed) filter(where m.payment_method='CASH'),0),
 'cashCounted',s.counted_cash,'difference',s.counted_cash-s.opening_cash-coalesce(sum(m.amount_signed) filter(where m.payment_method='CASH'),0))
 from public.win_bar_cash_shifts s left join public.win_bar_cash_movements m on m.shift_id=s.id left join public.win_bar_cash_movements original on original.id=m.reverses_id where s.id=p_shift group by s.id
$$;
create function public.win_bar_finance_api(p_token text,p_action text,p jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid;role_ text;start_ date;end_ date;filter_ text;offset_ integer;result_ jsonb;target uuid;order_ uuid;purchase_ uuid;total_ bigint;
begin
 select account_id,role into actor,role_ from public.win_pin_session(p_token);if actor is null then raise exception 'SESSION_INVALID';end if;
 if role_<>'ADMIN' or not public.win_bar_allowed(actor) then raise exception 'NOT_AUTHORIZED';end if;
 if p_action='finance.adjust' then return public.win_bar_finance_adjust(p_token,p);end if;
 if p_action='finance.detail' then
  target=nullif(p->>'movementId','')::uuid;order_=nullif(p->>'orderId','')::uuid;
  if target is not null then select order_id,purchase_id into order_,purchase_ from public.win_bar_cash_movements where id=target;if not found then raise exception 'BAR_ADJUST_MOVEMENT';end if;end if;
  return jsonb_build_object('order',case when order_ is not null then (
   select to_jsonb(o)||jsonb_build_object('netTotal',public.win_bar_net_total_(o.id),'paid',payments.paid,'paidByMethod',payments.by_method,'voided',exists(select 1 from public.win_bar_finance_adjustments where order_id=o.id and kind='VOID'),'author',a.display_name)
   from public.win_bar_orders o join win_auth.login_accounts a on a.id=o.created_by
   cross join lateral (
    select coalesce(sum(amount),0) paid,jsonb_build_object(
      'CASH',coalesce(sum(amount) filter(where method='CASH'),0),
      'TRANSFER',coalesce(sum(amount) filter(where method='TRANSFER'),0),
      'CARD',coalesce(sum(amount) filter(where method='CARD'),0)
    ) by_method from public.win_bar_order_payments where order_id=o.id
   ) payments where o.id=order_) end,
  'purchase',case when purchase_ is not null then (select to_jsonb(q) from public.win_bar_purchases q where id=purchase_) end,
  'items',case when purchase_ is not null then coalesce((select jsonb_agg(jsonb_build_object('product_label',l.label,'quantity',l.quantity,'unit_price',l.total_cost/nullif(l.quantity,0),'amount',l.total_cost,'unit_cost',l.total_cost/nullif(l.quantity,0))) from public.win_bar_purchase_lines l where purchase_id=purchase_),'[]') else coalesce((select jsonb_agg(to_jsonb(i) order by i.product_label) from public.win_bar_order_items i where order_id=order_),'[]') end,
  'movements',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('author',a.display_name,'reversed',exists(select 1 from public.win_bar_cash_movements where reverses_id=m.id)) order by m.occurred_at,m.id) from public.win_bar_cash_movements m join win_auth.login_accounts a on a.id=m.recorded_by where (order_ is not null and m.order_id=order_) or m.id=target or m.reverses_id=target),'[]'),
  'adjustments',coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('author',a.display_name) order by x.created_at) from public.win_bar_finance_adjustments x join win_auth.login_accounts a on a.id=x.actor_id where (order_ is not null and x.order_id=order_) or x.movement_id=target),'[]'));
 end if;
 start_=coalesce(nullif(p->>'start','')::date,(now() at time zone 'America/Argentina/Buenos_Aires')::date);end_=coalesce(nullif(p->>'end','')::date,start_);
 if end_-start_ not between 0 and 3660 then raise exception 'BAR_FILTER_INVALID';end if;
 if p_action='finance.snapshot' then
  select coalesce(jsonb_agg(to_jsonb(x)-'known_revenue' order by x.revenue desc,x.name),'[]') into result_ from public.win_bar_finance_lines_(start_,end_)x;
  return jsonb_build_object('start',start_,'end',end_,'summary',public.win_bar_period_summary(start_,end_),'products',result_,'openShiftId',(select id from public.win_bar_cash_shifts where status='OPEN'),
   'shifts',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('openedByName',a.display_name,'closedByName',b.display_name,'totals',public.win_bar_shift_totals(s.id)) order by s.opened_at desc) from public.win_bar_cash_shifts s join win_auth.login_accounts a on a.id=s.opened_by left join win_auth.login_accounts b on b.id=s.closed_by where s.opened_at<(end_+1)::timestamp at time zone 'America/Argentina/Buenos_Aires' and coalesce(s.closed_at,'infinity'::timestamptz)>=start_::timestamp at time zone 'America/Argentina/Buenos_Aires'),'[]'));
 elsif p_action='finance.history' then
  filter_=coalesce(p->>'filter','ALL');offset_=coalesce((p->>'offset')::integer,0);
  if filter_ not in('ALL','CASH','TRANSFER','OUT','PENDING') or offset_<0 then raise exception 'BAR_FILTER_INVALID';end if;
  with records as(
   select m.id,m.order_id,m.occurred_at date,m.kind,m.payment_method method,m.amount_signed amount,a.display_name author,m.note,exists(select 1 from public.win_bar_cash_movements where reverses_id=m.id) reversed,exists(select 1 from public.win_bar_finance_adjustments where order_id=m.order_id and kind='VOID') voided
   from public.win_bar_cash_movements m join win_auth.login_accounts a on a.id=m.recorded_by where m.occurred_at>=start_::timestamp at time zone 'America/Argentina/Buenos_Aires' and m.occurred_at<(end_+1)::timestamp at time zone 'America/Argentina/Buenos_Aires'
   union all
   select o.id,o.id,o.created_at,'PENDING',null,public.win_bar_net_total_(o.id)-coalesce((select sum(amount) from public.win_bar_order_payments where order_id=o.id),0),a.display_name,o.note,false,false from public.win_bar_orders o join win_auth.login_accounts a on a.id=o.created_by where o.created_at>=start_::timestamp at time zone 'America/Argentina/Buenos_Aires' and o.created_at<(end_+1)::timestamp at time zone 'America/Argentina/Buenos_Aires' and public.win_bar_net_total_(o.id)>coalesce((select sum(amount) from public.win_bar_order_payments where order_id=o.id),0)
  ),filtered as(select * from records where filter_='ALL' or (filter_ in('CASH','TRANSFER') and method=filter_) or (filter_='OUT' and amount<0) or (filter_='PENDING' and kind='PENDING'))
  select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(x) order by date desc,id) from(select * from filtered order by date desc,id limit 100 offset offset_)x),'[]'),'total',(select count(*) from filtered),'offset',offset_,'limit',100) into result_;return result_;
 end if;
 raise exception 'BAR_ACTION_INVALID';
end;$$;
-- The existing router and recovery journal serve the added catalog/finance actions.
alter function public.win_bar_inventory_api(text,text,jsonb) rename to win_bar_inventory_v251_;
create function public.win_bar_inventory_api(p_token text,p_action text,p jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare result_ jsonb;summary_ jsonb;begin
 if p_action like 'catalog.%' then return public.win_bar_catalog_api(p_token,p_action,p);end if;
 if p_action like 'finance.%' then return public.win_bar_finance_api(p_token,p_action,p);end if;
 result_=public.win_bar_inventory_v251_(p_token,p_action,p);
 if p_action='snapshot' and (result_->>'canEdit')::boolean then
  summary_=public.win_bar_period_summary(coalesce((select min((created_at at time zone 'America/Argentina/Buenos_Aires')::date) from public.win_bar_orders),(now() at time zone 'America/Argentina/Buenos_Aires')::date),(now() at time zone 'America/Argentina/Buenos_Aires')::date);
  result_=result_||jsonb_build_object('sales',jsonb_build_object('revenue',summary_->'sales','knownCostRevenue',summary_->'knownCostRevenue','cogs',summary_->'cogs','margin',summary_->'grossMargin','estimatedCostUnits',summary_->'estimatedCostUnits','unknownCostUnits',summary_->'unknownCostUnits'));
 end if;
 return result_;
end;$$;
alter function public.win_bar_request_status(text,uuid,text,jsonb) rename to win_bar_request_status_v251_;
create function public.win_bar_request_status(p_token text,p_request_id uuid,p_kind text,p_payload jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid;role_ text;action_ text;saved public.win_bar_inventory_requests;begin
 action_=replace(coalesce(p_payload->>'action',''),'bar.inventory.','');
 if p_kind='INVENTORY' and action_ in('catalog.category.save','catalog.product.save','finance.adjust') then
  select account_id,role into actor,role_ from public.win_pin_session(p_token);if actor is null then raise exception 'SESSION_INVALID';end if;
  if role_<>'ADMIN' or not public.win_bar_allowed(actor) then raise exception 'NOT_AUTHORIZED';end if;
  if not pg_try_advisory_xact_lock(hashtextextended('bar-request:'||p_request_id::text,0)) then return jsonb_build_object('state','IN_PROGRESS');end if;
  select * into saved from public.win_bar_inventory_requests where request_id=p_request_id;
  if not found then return jsonb_build_object('state','NOT_FOUND');end if;
  if saved.actor_id<>actor or saved.action<>action_ or (saved.payload-'action') is distinct from (p_payload-'action') then raise exception 'REQUEST_ID_REUSED';end if;
  return jsonb_build_object('state','FOUND','result',saved.result);
 end if;
 return public.win_bar_request_status_v251_(p_token,p_request_id,p_kind,p_payload);
end;$$;
do $$declare f record;begin
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and (proname like 'win_bar_catalog%' or proname like 'win_bar_finance%' or proname like 'win_bar_%v251_' or proname in('win_bar_refund_lines_','win_bar_products_list','win_bar_period_summary','win_bar_shift_totals','win_bar_net_total_','win_bar_order_pay','win_bar_inventory_api','win_bar_request_status')) loop
 execute format('revoke all on function %s from public,anon,authenticated',f.signature);execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end;$$;
notify pgrst,'reload schema';

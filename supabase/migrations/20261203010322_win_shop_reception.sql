-- Shop owns its catalog/stock/sales. Each sale posts ONCE into the existing Reception shift.
-- No products, quantities, prices, cash shifts or historical movements are seeded.
create table public.win_shop_categories(
 id uuid primary key default gen_random_uuid(),parent_id uuid references public.win_shop_categories(id),
 name text not null check(length(btrim(name)) between 2 and 80),active boolean not null default true,
 updated_at timestamptz not null default now(),updated_by uuid not null references win_auth.login_accounts(id),check(parent_id is distinct from id)
);
create unique index win_shop_category_name on public.win_shop_categories(coalesce(parent_id,'00000000-0000-0000-0000-000000000000'::uuid),lower(btrim(name)));
create table public.win_shop_items(
 product_id uuid primary key references public.win_products(id),category_id uuid not null references public.win_shop_categories(id),
 subcategory_id uuid references public.win_shop_categories(id),brand text not null default '' check(length(brand)<=25),
 size text not null default '' check(length(size)<=20),color text not null default '' check(length(color)<=30),
 sku text check(length(sku) between 1 and 60)
);
create unique index win_shop_sku_unique on public.win_shop_items(lower(sku)) where sku is not null;
create index win_shop_item_category on public.win_shop_items(category_id,subcategory_id);
create table public.win_shop_requests(
 request_id uuid primary key,actor_id uuid not null references win_auth.login_accounts(id),action text not null,
 payload jsonb not null,result jsonb not null,created_at timestamptz not null default now()
);
create table public.win_shop_sales(
 id uuid primary key default gen_random_uuid(),request_id uuid unique not null,created_at timestamptz not null default now(),
 created_by uuid not null references win_auth.login_accounts(id),shift_id uuid not null references public.win_cash_shifts(id),
 cash_movement_id uuid unique not null references public.win_cash_movements(id),method text not null check(method in('CASH','TRANSFER')),
 total numeric(14,2) not null check(total>0),customer_name text not null default '',note text not null default ''
);
create index win_shop_sales_date on public.win_shop_sales(created_at desc);
create table public.win_shop_sale_items(
 id uuid primary key default gen_random_uuid(),sale_id uuid not null references public.win_shop_sales(id),
 product_id uuid not null references public.win_products(id),quantity integer not null check(quantity between 1 and 100),
 label text not null,sku_snapshot text,category_snapshot text not null,subcategory_snapshot text,
 unit_price numeric(14,2) not null check(unit_price>0),unit_cost numeric(20,8) check(unit_cost>=0),
 amount numeric(14,2) generated always as(quantity*unit_price) stored,unique(sale_id,product_id)
);
create table public.win_shop_stock_movements(
 id uuid primary key default gen_random_uuid(),product_id uuid not null references public.win_products(id),
 quantity_change integer not null check(quantity_change<>0),kind text not null check(kind in('OPENING','RECEIPT','ADJUSTMENT','SALE')),
 sale_item_id uuid unique references public.win_shop_sale_items(id),request_id uuid not null,
 unit_cost numeric(20,8) check(unit_cost>=0),note text not null,recorded_by uuid not null references win_auth.login_accounts(id),
 occurred_at timestamptz not null default now(),check((kind='SALE')=(sale_item_id is not null))
);
create index win_shop_stock_product on public.win_shop_stock_movements(product_id,occurred_at desc);
create table public.win_shop_audit(
 id uuid primary key default gen_random_uuid(),actor_id uuid not null references win_auth.login_accounts(id),
 action text not null,reference_id uuid,before_record jsonb,after_record jsonb,request_id uuid not null,created_at timestamptz not null default now()
);
create index win_shop_categories_parent on public.win_shop_categories(parent_id);
create index win_shop_categories_author on public.win_shop_categories(updated_by);
create index win_shop_items_subcategory on public.win_shop_items(subcategory_id);
create index win_shop_requests_actor on public.win_shop_requests(actor_id,created_at desc);
create index win_shop_sales_shift on public.win_shop_sales(shift_id,created_at desc);
create index win_shop_sales_author on public.win_shop_sales(created_by);
create index win_shop_sale_product on public.win_shop_sale_items(product_id);
create index win_shop_stock_author on public.win_shop_stock_movements(recorded_by);
create index win_shop_audit_actor on public.win_shop_audit(actor_id,created_at desc);
do $$declare t text;begin
 foreach t in array array['win_shop_categories','win_shop_items','win_shop_requests','win_shop_sales','win_shop_sale_items','win_shop_stock_movements','win_shop_audit'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
end;$$;
-- Classify new Shop cash rows in the existing Reception history BEFORE its filters run.
-- Reuse the current read model; do not rewrite it or add a second financial record.
do $history$ declare definition_ text;old_ text;new_ text;begin
 select pg_get_functiondef('public.win_ops_history(text,jsonb)'::regprocedure) into definition_;
 old_='m.occurred_at,m.kind,case when exists';
 new_='m.occurred_at,case when m.business_unit=''SHOP'' and m.kind=''SALE'' then ''TIENDA'' else m.kind end,case when exists';
 if position(new_ in definition_)=0 then
  if position(old_ in definition_)=0 then raise exception 'SHOP_HISTORY_BASE_CHANGED';end if;
  definition_=replace(definition_,old_,new_);
  definition_=replace(definition_,'when rows.type=''TIENDA'' then ''Tienda''','when rows.type=''TIENDA'' then ''Shop''');
  definition_=replace(definition_,'when rows.type=''TIENDA'' then ''Venta de tienda''','when rows.type=''TIENDA'' then ''Venta Shop''');
  execute definition_;
 end if;
end $history$;

create function public.win_shop_allowed_(actor uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from win_auth.login_accounts a join public.win_staff s on s.user_id=a.id
 where a.id=actor and a.enabled and s.active and a.role in('ADMIN','MANAGER','RECEPTION') and public.win_can_access(actor,'CASH','CREATE'));
$$;
create function public.win_shop_immutable_() returns trigger language plpgsql security invoker set search_path='' as $$
begin raise exception 'SHOP_IMMUTABLE';end;$$;
do $$declare t text;begin
 foreach t in array array['win_shop_sales','win_shop_sale_items','win_shop_stock_movements','win_shop_audit','win_shop_requests'] loop
 execute format('create trigger shop_immutable before update or delete on public.%I for each row execute function public.win_shop_immutable_()',t);
 end loop;
end;$$;
create function public.win_shop_stock_guard_() returns trigger language plpgsql security invoker set search_path='' as $$
declare balance_ bigint;
begin
 if not public.win_shop_allowed_(new.recorded_by) then raise exception 'NOT_AUTHORIZED';end if;
 perform 1 from public.win_products where id=new.product_id and business_unit='SHOP' for update;
 if not found then raise exception 'SHOP_PRODUCT_INVALID';end if;
 select coalesce(sum(quantity_change),0) into balance_ from public.win_shop_stock_movements where product_id=new.product_id;
 if balance_+new.quantity_change<0 then raise exception 'SHOP_STOCK_INSUFFICIENT';end if;
 return new;
end;$$;
create trigger shop_stock_guard before insert on public.win_shop_stock_movements for each row execute function public.win_shop_stock_guard_();

create function public.win_shop_quote_(items_ jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare line jsonb;product public.win_products;meta public.win_shop_items;cat public.win_shop_categories;sub public.win_shop_categories;
 qty integer;pid uuid;balance_ bigint;lines_ jsonb:='[]';total_ numeric:=0;seen uuid[]:='{}';hash_ text;
begin
 if jsonb_typeof(items_) is distinct from 'array' or jsonb_array_length(items_) not between 1 and 30 then raise exception 'SHOP_CART_INVALID';end if;
 for line in select value from jsonb_array_elements(items_) order by value->>'id' loop
  pid=(line->>'id')::uuid;qty=(line->>'quantity')::integer;
  if pid is null or qty is null or qty not between 1 and 100 or pid=any(seen) then raise exception 'SHOP_CART_INVALID';end if;
  seen=array_append(seen,pid);
  select * into product from public.win_products where id=pid and business_unit='SHOP' and active;
  if not found then raise exception 'SHOP_PRODUCT_INVALID';end if;
  select * into meta from public.win_shop_items where product_id=pid;
  if not found then raise exception 'SHOP_CATEGORY_REQUIRED';end if;
  select * into cat from public.win_shop_categories where id=meta.category_id and parent_id is null and active;
  if not found then raise exception 'SHOP_CATEGORY_REQUIRED';end if;
  select * into sub from public.win_shop_categories where id=meta.subcategory_id and parent_id=cat.id and active;
  if meta.subcategory_id is not null and not found then raise exception 'SHOP_CATEGORY_REQUIRED';end if;
  if product.sale_price is null or product.sale_price<=0 then raise exception 'SHOP_PRICE_REQUIRED';end if;
  if not product.stock_configured then raise exception 'SHOP_STOCK_UNKNOWN';end if;
  select coalesce(sum(quantity_change),0) into balance_ from public.win_shop_stock_movements where product_id=pid;
  if balance_<qty then raise exception 'SHOP_STOCK_INSUFFICIENT';end if;
  total_=total_+qty*product.sale_price;
  lines_=lines_||jsonb_build_array(jsonb_build_object('id',pid,'quantity',qty,'label',product.name||case when product.variant<>'' then ' · '||product.variant else '' end,
   'sku',meta.sku,'category',cat.name,'subcategory',sub.name,'unitPrice',product.sale_price,'unitCost',product.unit_cost,'amount',qty*product.sale_price,'updatedAt',product.updated_at));
 end loop;
 if total_>1000000000 then raise exception 'SHOP_CART_INVALID';end if;
 hash_=encode(extensions.digest(lines_::text,'sha256'),'hex');
 return jsonb_build_object('lines',lines_,'total',total_,'hash',hash_);
end;$$;

create function public.win_shop_api(p_token text,p_action text,p jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid;role_ text;req uuid;saved public.win_shop_requests;result_ jsonb;target uuid;product public.win_products;previous public.win_products;
 meta public.win_shop_items;cat public.win_shop_categories;parent_ public.win_shop_categories;before_ jsonb;name_ text;note_ text;
 category_ uuid;subcategory_ uuid;brand_ text;size_ text;color_ text;sku_ text;barcode_ text;price_ numeric;cost_ numeric;initial_ integer;
 qty integer;balance_ bigint;newcost numeric;quote_ jsonb;sh public.win_cash_shifts;sale_ uuid;movement uuid;line jsonb;item_ uuid;
 d1 date;d2 date;method_ text;cash_ jsonb;
begin
 select s.account_id,s.role into actor,role_ from public.win_pin_session(p_token) s;
 if actor is null then raise exception 'SESSION_INVALID';end if;
 if p_action='access' then return jsonb_build_object('allowed',public.win_shop_allowed_(actor));end if;
 if not public.win_shop_allowed_(actor) then raise exception 'NOT_AUTHORIZED';end if;
 if p_action='snapshot' then
  select * into sh from public.win_cash_shifts where status='OPEN';
  return jsonb_build_object('canAdjust',role_='ADMIN','shift',case when sh.id is null then null else jsonb_build_object('id',sh.id,'date',sh.business_date) end,
   'categories',coalesce((select jsonb_agg(to_jsonb(c) order by c.name) from public.win_shop_categories c),'[]'),
   'products',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'variant',b.variant,'categoryId',m.category_id,'subcategoryId',m.subcategory_id,
    'category',c.name,'subcategory',sc.name,'brand',m.brand,'size',m.size,'color',m.color,'sku',m.sku,'barcode',b.barcode,'salePrice',b.sale_price,'unitCost',b.unit_cost,
    'active',b.active,'stockKnown',b.stock_configured,'stock',coalesce(st.balance,0),'stockMin',b.stock_min,'updatedAt',b.updated_at) order by b.name,b.variant)
    from public.win_products b left join public.win_shop_items m on m.product_id=b.id
    left join public.win_shop_categories c on c.id=m.category_id left join public.win_shop_categories sc on sc.id=m.subcategory_id
    left join (select product_id,sum(quantity_change) balance from public.win_shop_stock_movements group by product_id) st on st.product_id=b.id
    where b.business_unit='SHOP'),'[]'));
 end if;
 if p_action='inventory' then
  return jsonb_build_object('movements',coalesce((select jsonb_agg(to_jsonb(x)) from(select m.*,b.name||case when b.variant<>'' then ' · '||b.variant else '' end label,a.display_name author
   from public.win_shop_stock_movements m join public.win_products b on b.id=m.product_id join win_auth.login_accounts a on a.id=m.recorded_by order by m.occurred_at desc limit 200)x),'[]'));
 end if;
 if p_action='quote' then return public.win_shop_quote_(p->'items');end if;
 if p_action='request.status' then
  req=(p->>'requestId')::uuid;if req is null then raise exception 'SHOP_REQUEST_REQUIRED';end if;
  perform pg_advisory_xact_lock(hashtextextended('shop-request:'||req::text,0));
  select * into saved from public.win_shop_requests where request_id=req;
  if not found then return jsonb_build_object('state','NOT_FOUND');end if;
  if saved.actor_id<>actor or saved.action is distinct from p->>'expectedAction' or saved.payload is distinct from p->'expectedPayload' then raise exception 'REQUEST_ID_REUSED';end if;
  return jsonb_build_object('state','FOUND','result',saved.result);
 end if;
 if p_action='cash' then
  d1=coalesce(nullif(p->>'start','')::date,public.win_config_today_());d2=coalesce(nullif(p->>'end','')::date,d1);
  if d2<d1 or d2-d1>366 then raise exception 'SHOP_PERIOD_INVALID';end if;
  select * into sh from public.win_cash_shifts where status='OPEN';
  select jsonb_build_object('cash',coalesce(sum(m.amount_signed) filter(where m.payment_method='CASH'),0),
   'transfer',coalesce(sum(m.amount_signed) filter(where m.payment_method='TRANSFER'),0),'net',coalesce(sum(m.amount_signed),0),'count',count(*)) into cash_
   from public.win_cash_movements m join public.win_cash_shifts s on s.id=m.shift_id where m.business_unit='SHOP' and s.business_date between d1 and d2;
  return jsonb_build_object('totals',cash_,'shift',case when sh.id is null then null else jsonb_build_object('id',sh.id,'date',sh.business_date) end,
   'movements',coalesce((select jsonb_agg(to_jsonb(x)) from(select m.id,m.occurred_at,m.kind,m.payment_method method,m.amount_signed amount,m.note,s.business_date,
    m.reference_id,m.reference_type,a.display_name author from public.win_cash_movements m join public.win_cash_shifts s on s.id=m.shift_id
    join win_auth.login_accounts a on a.id=m.recorded_by where m.business_unit='SHOP' and s.business_date between d1 and d2 order by m.occurred_at desc limit 1000)x),'[]'),
   'sales',coalesce((select jsonb_agg(to_jsonb(x)) from(select o.*,a.display_name author,
    (select jsonb_agg(to_jsonb(i)) from public.win_shop_sale_items i where i.sale_id=o.id) items
    from public.win_shop_sales o join public.win_cash_shifts s on s.id=o.shift_id join win_auth.login_accounts a on a.id=o.created_by
    where s.business_date between d1 and d2 order by o.created_at desc limit 500)x),'[]'));
 end if;
 if p_action not in('category.save','product.save','stock.receive','stock.adjust','sale.place') then raise exception 'SHOP_ACTION_INVALID';end if;
 req=(p->>'requestId')::uuid;if req is null then raise exception 'SHOP_REQUEST_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('shop-request:'||req::text,0));
 select * into saved from public.win_shop_requests where request_id=req;
 if found then
  if saved.actor_id<>actor or saved.action<>p_action or saved.payload is distinct from (p-'action') then raise exception 'REQUEST_ID_REUSED';end if;
  return saved.result||jsonb_build_object('replayed',true);
 end if;
 note_=btrim(coalesce(p->>'note',''));if length(note_)>400 then raise exception 'SHOP_DATA_INVALID';end if;
 if p_action='category.save' then
  target=nullif(p->>'id','')::uuid;category_=nullif(p->>'parentId','')::uuid;name_=btrim(coalesce(p->>'name',''));
  if length(name_) not between 2 and 80 then raise exception 'SHOP_DATA_INVALID';end if;
  if category_ is not null and not exists(select 1 from public.win_shop_categories where id=category_ and parent_id is null and active) then raise exception 'SHOP_CATEGORY_REQUIRED';end if;
  if target is not null then
   select * into cat from public.win_shop_categories where id=target for update;
   if not found then raise exception 'SHOP_CATEGORY_REQUIRED';end if;
   before_=to_jsonb(cat);
   if cat.updated_at is distinct from (p->>'expectedUpdatedAt')::timestamptz then raise exception 'SHOP_STALE';end if;
   if category_ is distinct from cat.parent_id then raise exception 'SHOP_DATA_INVALID';end if;
   if coalesce((p->>'active')::boolean,true)=false and (exists(select 1 from public.win_shop_categories where parent_id=target and active) or exists(select 1 from public.win_shop_items m join public.win_products b on b.id=m.product_id where b.active and (m.category_id=target or m.subcategory_id=target))) then raise exception 'SHOP_CATEGORY_IN_USE';end if;
   update public.win_shop_categories set name=name_,active=coalesce((p->>'active')::boolean,true),updated_by=actor,updated_at=clock_timestamp() where id=target;
  else
   insert into public.win_shop_categories(name,parent_id,updated_by) values(name_,category_,actor) returning id into target;
  end if;
  result_=jsonb_build_object('id',target,'saved',true);
 elsif p_action='product.save' then
  target=nullif(p->>'id','')::uuid;name_=btrim(coalesce(p->>'name',''));category_=(p->>'categoryId')::uuid;subcategory_=nullif(p->>'subcategoryId','')::uuid;
  brand_=btrim(coalesce(p->>'brand',''));size_=btrim(coalesce(p->>'size',''));color_=btrim(coalesce(p->>'color',''));sku_=nullif(btrim(coalesce(p->>'sku','')),'');barcode_=nullif(btrim(coalesce(p->>'barcode','')),'');
  price_=nullif(p->>'salePrice','')::numeric;cost_=nullif(p->>'unitCost','')::numeric;initial_=nullif(p->>'initialQuantity','')::integer;
  if length(name_) not between 2 and 120 or length(brand_)>25 or length(size_)>20 or length(color_)>30 or length(coalesce(sku_,''))>60 or (barcode_ is not null and length(barcode_) not between 3 and 60)
   or (price_ is not null and (price_<0 or price_>1000000000 or price_<>round(price_,2))) or (cost_ is not null and (cost_<0 or cost_>1000000000 or cost_<>round(cost_,8)))
   or (initial_ is not null and initial_ not between 0 and 100000) then raise exception 'SHOP_DATA_INVALID';end if;
  select * into cat from public.win_shop_categories where id=category_ and active and parent_id is null;
  if not found then raise exception 'SHOP_CATEGORY_REQUIRED';end if;
  if subcategory_ is not null and not exists(select 1 from public.win_shop_categories where id=subcategory_ and parent_id=category_ and active) then raise exception 'SHOP_CATEGORY_REQUIRED';end if;
  if target is not null then
   select * into previous from public.win_products where id=target and business_unit='SHOP' for update;
   if not found then raise exception 'SHOP_PRODUCT_INVALID';end if;
   if previous.updated_at is distinct from (p->>'expectedUpdatedAt')::timestamptz then raise exception 'SHOP_STALE';end if;
   if initial_ is not null then raise exception 'SHOP_STOCK_MANAGED';end if;
   if cost_ is distinct from previous.unit_cost then raise exception 'SHOP_STOCK_MANAGED';end if;
   select to_jsonb(m) into before_ from public.win_shop_items m where product_id=target;before_=jsonb_build_object('product',to_jsonb(previous),'details',before_);
   update public.win_products set name=name_,variant=concat_ws(' · ',nullif(brand_,''),nullif(size_,''),nullif(color_,'')),category=cat.name,sale_price=price_,barcode=barcode_,active=coalesce((p->>'active')::boolean,true),stock_min=nullif(p->>'stockMin','')::integer,updated_at=clock_timestamp(),updated_by=actor where id=target returning * into product;
  else
   insert into public.win_products(business_unit,name,variant,category,sale_price,unit_cost,barcode,stock_min,stock_configured,created_by,updated_by)
    values('SHOP',name_,concat_ws(' · ',nullif(brand_,''),nullif(size_,''),nullif(color_,'')),cat.name,price_,cost_,barcode_,nullif(p->>'stockMin','')::integer,initial_ is not null,actor,actor) returning * into product;
   target=product.id;
  end if;
  insert into public.win_shop_items(product_id,category_id,subcategory_id,brand,size,color,sku) values(target,category_,subcategory_,brand_,size_,color_,sku_)
   on conflict(product_id) do update set category_id=excluded.category_id,subcategory_id=excluded.subcategory_id,brand=excluded.brand,size=excluded.size,color=excluded.color,sku=excluded.sku;
  if initial_>0 then insert into public.win_shop_stock_movements(product_id,quantity_change,kind,request_id,unit_cost,note,recorded_by) values(target,initial_,'OPENING',req,cost_,'Stock inicial informado',actor);end if;
  insert into public.win_product_audit(product_id,actor_id,action,old_record,new_record) values(target,actor,case when previous.id is null then 'CREATE' else 'UPDATE' end,to_jsonb(previous),to_jsonb(product));
  result_=jsonb_build_object('id',target,'saved',true);
 elsif p_action in('stock.receive','stock.adjust') then
  if length(note_)<5 then raise exception 'SHOP_REASON_REQUIRED';end if;
  if p_action='stock.adjust' and role_<>'ADMIN' then raise exception 'NOT_AUTHORIZED';end if;
  target=(p->>'productId')::uuid;qty=(p->>'quantity')::integer;cost_=nullif(p->>'unitCost','')::numeric;
  if qty is null or abs(qty::bigint)>100000 or (p_action='stock.receive' and qty<=0) or (cost_ is not null and (cost_<0 or cost_>1000000000 or cost_<>round(cost_,2))) then raise exception 'SHOP_DATA_INVALID';end if;
  select * into product from public.win_products where id=target and business_unit='SHOP' for update;
  if not found then raise exception 'SHOP_PRODUCT_INVALID';end if;
  select coalesce(sum(quantity_change),0) into balance_ from public.win_shop_stock_movements where product_id=target;
  before_=jsonb_build_object('stock',balance_,'unitCost',product.unit_cost);
  if p_action='stock.adjust' then
   newcost=product.unit_cost;
   if not product.stock_configured and qty<0 then raise exception 'SHOP_STOCK_UNKNOWN';end if;
  else
   newcost=case when balance_=0 then cost_ when product.unit_cost is null or cost_ is null then null else round((balance_*product.unit_cost+qty*cost_)/(balance_+qty),8) end;
  end if;
  if qty<>0 then insert into public.win_shop_stock_movements(product_id,quantity_change,kind,request_id,unit_cost,note,recorded_by) values(target,qty,case when p_action='stock.receive' then 'RECEIPT' else 'ADJUSTMENT' end,req,case when p_action='stock.receive' then cost_ else product.unit_cost end,note_,actor);end if;
  update public.win_products set stock_configured=true,unit_cost=newcost,updated_at=clock_timestamp(),updated_by=actor where id=target;
  result_=jsonb_build_object('id',target,'stock',balance_+qty,'unitCost',newcost);
 else
  method_=p->>'method';if method_ is null or method_ not in('CASH','TRANSFER') or length(coalesce(p->>'customerName',''))>120 then raise exception 'SHOP_DATA_INVALID';end if;
  select * into sh from public.win_cash_shifts where id=(p->>'shiftId')::uuid and status='OPEN' for update;
  if not found then raise exception 'SHOP_SHIFT_REQUIRED';end if;
  if exists(select 1 from public.win_cash_movements where request_id=req) then raise exception 'REQUEST_ID_REUSED';end if;
  if jsonb_typeof(p->'items') is distinct from 'array' then raise exception 'SHOP_CART_INVALID';end if;
  perform 1 from public.win_products where id in(select (value->>'id')::uuid from jsonb_array_elements(p->'items')) order by id for update;
  quote_=public.win_shop_quote_(p->'items');
  if p->>'quoteHash' is distinct from quote_->>'hash' then raise exception 'SHOP_QUOTE_STALE';end if;
  sale_=gen_random_uuid();
  cash_=public.win_cash_entry(p_token,req,sh.id,'SALE','SHOP',method_,(quote_->>'total')::numeric,left('Shop · '||left(sale_::text,8)||case when note_<>'' then ' · '||note_ else '' end,400));
  movement=(cash_->>'id')::uuid;
  update public.win_cash_movements set reference_type='SHOP_ORDER',reference_id=sale_::text where id=movement;
  insert into public.win_shop_sales(id,request_id,created_by,shift_id,cash_movement_id,method,total,customer_name,note)
   values(sale_,req,actor,sh.id,movement,method_,(quote_->>'total')::numeric,btrim(coalesce(p->>'customerName','')),note_);
  for line in select value from jsonb_array_elements(quote_->'lines') loop
   insert into public.win_shop_sale_items(sale_id,product_id,quantity,label,sku_snapshot,category_snapshot,subcategory_snapshot,unit_price,unit_cost)
    values(sale_,(line->>'id')::uuid,(line->>'quantity')::integer,line->>'label',line->>'sku',line->>'category',line->>'subcategory',(line->>'unitPrice')::numeric,(line->>'unitCost')::numeric) returning id into item_;
   insert into public.win_shop_stock_movements(product_id,quantity_change,kind,sale_item_id,request_id,unit_cost,note,recorded_by)
    values((line->>'id')::uuid,-(line->>'quantity')::integer,'SALE',item_,req,(line->>'unitCost')::numeric,'Entrega por venta Shop',actor);
  end loop;
  target=sale_;result_=jsonb_build_object('id',sale_,'cashMovementId',movement,'total',quote_->'total','method',method_,'lines',quote_->'lines','replayed',false);
 end if;
 insert into public.win_shop_audit(actor_id,action,reference_id,before_record,after_record,request_id) values(actor,p_action,target,before_,result_||jsonb_build_object('note',note_,'payload',p-'action'),req);
 insert into public.win_shop_requests(request_id,actor_id,action,payload,result) values(req,actor,p_action,p-'action',result_);
 return result_;
end;$$;
do $$declare f record;begin
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname like 'win_shop_%' loop
  execute format('revoke all on function %s from public,anon,authenticated',f.signature);
  execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end;$$;

// Explicit allowlist. No physical opening stock, customers, imports or historical financial seeds.
export const demoSchema = [
 'migrations/20261123_win_foundation_users_cash.sql',
 'migrations/20261123_win_private_username_pin_accounts.sql',
 'migrations/20261123_win_backend_sessions_cash.sql',
 'migrations/20261123_win_rbac_roles_permissions_initial.sql',
 'migrations/20261124_win_court_bookings.sql',
 'migrations/20261123_win_rbac_enforce_existing_cash_courts.sql',
 'migrations/20261123_win_cash_expense_withdrawal_validation.sql',
 'migrations/20261124_win_courts_v2_pricing_payments_abonos.sql',
 'migrations/20261124_win_courts_v3_payment_method_at_collection.sql',
 'migrations/20261123_win_bar_product_catalog_and_seed.sql',
 'migrations/20261123_win_bar_pos_orders_pending_and_court.sql',
 'migrations/20261123_win_bar_court_calendar_reception_settlement.sql',
 'migrations/20261123_win_bar_daily_court_pending_markers.sql',
 'migrations/20261125_win_bar_immediate_court_client.sql',
 'migrations/20261124_win_courts_v4_prices_60_120.sql',
 'migrations/20261125_win_config_catalog_coaches_prices.sql',
 'migrations/20261125_win_config_bar_uses_products.sql',
 'migrations/20261126_win_settings.sql',
 'operations/schema.sql','operations/controls.sql','operations/reports.sql','operations/calendar.sql',
 'calendar/schema.sql','calendar/api.sql','calendar/integration.sql','calendar/compatibility.sql','calendar/move.sql',
 'operations/bar-stock.sql','operations/bar-employee-pricing.sql',
 'migrations/20261124160611_win_bar_provisional_costs.sql',
 'migrations/20261124175500_win_bar_simple_purchases.sql',
 'migrations/20261124182900_win_bar_checkout_snapshot.sql',
 'migrations/20261124183000_win_bar_checkout_recovery.sql',
 'migrations/20261125010000_win_bar_bank_destination.sql',
 'migrations/20261125020000_win_bar_transfer_without_bank_requirement.sql',
 'operations/bar-stabilization.sql',
 'migrations/20261125011135_win_bar_cash_totals_compatibility.sql',
 'operations/bar-private-accounts.sql','operations/users.sql'
]
export async function initializeDemo(db,source){
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema extensions;create extension pgcrypto schema extensions;
 create schema auth;create table auth.users(id uuid primary key);
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);`)
 for(const file of demoSchema){try{await db.exec(await source(file))}catch(e){throw new Error('Preparación de demo: '+file+' · '+e.message)}}
 await db.exec(`insert into win_auth.login_accounts(username,display_name,role,pin_hash,enabled) values
 ('demo-admin','Administración demo','ADMIN','LOCAL_DEMO_ONLY',true),('demo-reception','Recepción demo','RECEPTION','LOCAL_DEMO_ONLY',true),('demo-bar','Bar demo','BAR','LOCAL_DEMO_ONLY',true);

 insert into public.win_staff(user_id,display_name,role,active)select id,display_name,role,true from win_auth.login_accounts on conflict do nothing;
 update win_auth.login_accounts a set user_role_id=r.id from win_auth.user_roles r where r.base_role=a.role and r.builtin;
 create or replace function public.win_pin_session(p_token text) returns table(account_id uuid,display_name text,role text,expires_at timestamptz) language sql as $$
 select id,display_name,role,now()+interval '1 day' from win_auth.login_accounts where enabled and username=case p_token when repeat('a',64) then 'demo-admin' when repeat('b',64) then 'demo-reception' when repeat('c',64) then 'demo-bar' end $$;
`)
 await db.exec(await source('operations/manual-mode.sql'))
 await db.exec(await source('operations/reception-parity.sql'))
 await db.exec(await source('operations/calendar-past.sql'))
 await db.exec(await source('operations/fixed-classes.sql'))
 await db.exec(await source('operations/calendar-stabilization.sql'))
 await db.exec(await source('operations/abonos-desk.sql'))
 await db.exec(await source('operations/reception-flow.sql'))
 await db.exec(await source('operations/reception-autonomy.sql'))
 await db.exec(await source('operations/daily-reconciliation.sql'))
 await db.exec(await source('operations/receipt-sharing.sql'))
 await db.exec(await source('operations/mixed-agreed-total.sql'))
 await db.exec(await source('operations/calendar-attendance-save.sql'))
 await db.exec(await source('operations/shop.sql'))
 await db.exec(await source('operations/payment-adjustments.sql'))
 await db.exec(await source('migrations/20261204032047_win_reception_payment_history.sql'))
 await db.exec(await source('migrations/20261204032052_win_reception_transfer_reconciliation.sql'))
 await db.exec(await source('operations/bar-products-finance.sql'))
 await db.exec(await source('migrations/20261204163216_win_prior_payment_recognition.sql'))
 await db.exec(await source('operations/class-correction.sql'))
 await db.exec(await source('operations/abono-conflicts.sql'))
 await db.exec(await source('operations/receipt-notices.sql'))
 await db.exec(await source('operations/receipt-notice-history.sql'))
 await db.exec(await source('operations/abono-series-change.sql'))
 await db.exec(await source('operations/abono-waitlist-conversion.sql'))
 await db.exec(await source('operations/reservation-conflict-review.sql'))
 await db.exec(await source('operations/events.sql'))
 await db.exec(await source('operations/events-overnight.sql'))
 await db.exec(`update public.win_products set name=case when name='Villa Manaos' then 'Agua Manaos' else name end,sale_price=2000,unit_cost=800,automatic_unit_cost=800,stock_configured=false,stock_min=5,cost_is_provisional=true;
 insert into public.win_bar_stock_movements(product_id,quantity_change,recorded_by,kind,source_key,note,unit_cost,cost_is_provisional)
 select p.id,100,a.id,'OPENING','DEMO:'||p.id,'Existencias ficticias para practicar',800,true from public.win_products p cross join win_auth.login_accounts a where a.username='demo-admin' and p.business_unit='CAFE_BAR';`)
 await db.exec("update public.win_products set stock_configured=true where business_unit='CAFE_BAR'")
 await db.exec("insert into public.win_ops_coach_rates(teacher_id,valid_from,win_pct) select id,public.win_config_today_()-365,win_pct from public.win_coaches on conflict do nothing")
 await db.query("select public.win_ops_control($1,$2::jsonb)",['a'.repeat(64),JSON.stringify({action:'open',requestId:crypto.randomUUID(),date:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date()),cash:50000})])
 await db.query("select public.win_bar_inventory_api($1,'cash.open',$2::jsonb)",['a'.repeat(64),JSON.stringify({requestId:crypto.randomUUID(),openingCash:50000})])
}

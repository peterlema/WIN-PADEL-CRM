import {barManagementErrors} from '../../supabase/functions/win-api/barManagementErrors.ts'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from './schema.js'
import {rpcFor} from './rpcRoute.js'
import {shopFailure} from '../../supabase/functions/win-api/shopErrors.ts'
import {calendarError} from '../../supabase/functions/win-api/calendar.ts'
import {operationsError} from '../../supabase/functions/win-api/operations.ts'
import {eventsError} from '../../supabase/functions/win-api/events.ts'

const sources=import.meta.glob(["../../supabase/operations/events-overnight.sql","../../supabase/operations/events.sql","../../supabase/operations/class-correction.sql","../../supabase/operations/abono-conflicts.sql","../../supabase/operations/receipt-notices.sql","../../supabase/operations/receipt-notice-history.sql",
 "../../supabase/operations/abono-series-change.sql","../../supabase/operations/abono-waitlist-conversion.sql","../../supabase/operations/reservation-conflict-review.sql","../../supabase/operations/bar-products-finance.sql",
 "../../supabase/migrations/20261204163216_win_prior_payment_recognition.sql",
 "../../supabase/migrations/20261204032047_win_reception_payment_history.sql","../../supabase/migrations/20261204032052_win_reception_transfer_reconciliation.sql",
 "../../supabase/operations/payment-adjustments.sql","../../supabase/operations/shop.sql","../../supabase/operations/calendar-attendance-save.sql","../../supabase/operations/daily-reconciliation.sql","../../supabase/operations/reception-autonomy.sql","../../supabase/operations/mixed-agreed-total.sql","../../supabase/operations/receipt-sharing.sql","../../supabase/operations/reception-flow.sql","../../supabase/operations/abonos-desk.sql","../../supabase/operations/calendar-stabilization.sql", "../../supabase/operations/calendar-past.sql", "../../supabase/operations/fixed-classes.sql", "../../supabase/migrations/20261123_win_foundation_users_cash.sql", "../../supabase/migrations/20261123_win_private_username_pin_accounts.sql", "../../supabase/migrations/20261123_win_backend_sessions_cash.sql", "../../supabase/migrations/20261123_win_rbac_roles_permissions_initial.sql", "../../supabase/migrations/20261124_win_court_bookings.sql", "../../supabase/migrations/20261123_win_rbac_enforce_existing_cash_courts.sql", "../../supabase/migrations/20261123_win_cash_expense_withdrawal_validation.sql", "../../supabase/migrations/20261124_win_courts_v2_pricing_payments_abonos.sql", "../../supabase/migrations/20261124_win_courts_v3_payment_method_at_collection.sql", "../../supabase/migrations/20261123_win_bar_product_catalog_and_seed.sql", "../../supabase/migrations/20261123_win_bar_pos_orders_pending_and_court.sql", "../../supabase/migrations/20261123_win_bar_court_calendar_reception_settlement.sql", "../../supabase/migrations/20261123_win_bar_daily_court_pending_markers.sql", "../../supabase/migrations/20261125_win_bar_immediate_court_client.sql", "../../supabase/migrations/20261124_win_courts_v4_prices_60_120.sql", "../../supabase/migrations/20261125_win_config_catalog_coaches_prices.sql", "../../supabase/migrations/20261125_win_config_bar_uses_products.sql", "../../supabase/migrations/20261126_win_settings.sql", "../../supabase/operations/schema.sql", "../../supabase/operations/controls.sql", "../../supabase/operations/reports.sql", "../../supabase/operations/calendar.sql", "../../supabase/calendar/schema.sql", "../../supabase/calendar/api.sql", "../../supabase/calendar/integration.sql", "../../supabase/calendar/compatibility.sql", "../../supabase/calendar/move.sql", "../../supabase/operations/bar-stock.sql", "../../supabase/operations/bar-employee-pricing.sql", "../../supabase/migrations/20261124160611_win_bar_provisional_costs.sql", "../../supabase/migrations/20261124175500_win_bar_simple_purchases.sql", "../../supabase/migrations/20261124182900_win_bar_checkout_snapshot.sql", "../../supabase/migrations/20261124183000_win_bar_checkout_recovery.sql", "../../supabase/migrations/20261125010000_win_bar_bank_destination.sql", "../../supabase/migrations/20261125020000_win_bar_transfer_without_bank_requirement.sql", "../../supabase/operations/bar-stabilization.sql", "../../supabase/migrations/20261125011135_win_bar_cash_totals_compatibility.sql", "../../supabase/operations/bar-private-accounts.sql", "../../supabase/operations/users.sql", "../../supabase/operations/manual-mode.sql", "../../supabase/operations/reception-parity.sql", "../../supabase/operations/manual-mode.sql", "../../supabase/operations/reception-parity.sql"],{query:'?raw',import:'default'})
let boot
export function demoDatabase(){
 if(!boot)boot=(async()=>{
  const db=new PGlite({dataDir:'memory://',extensions:{btree_gist,pgcrypto}})
  await initializeDemo(db,async path=>{
   const load=sources['../../supabase/'+path]
   if(!load)throw new Error('Falta un archivo de preparación: '+path)
   return load()
  })
  return db
 })()
 return boot
}
export async function demoCall(action,data={},token){
 const db=await demoDatabase()
 if(action==='logout')return {ok:true}
 if(action==='me'||action==='login'){
  const {rows}=await db.query('select account_id id,display_name name,role,expires_at from public.win_pin_session($1)',[token])
  if(!rows[0])throw Object.assign(new Error('Seleccioná un perfil de demostración.'),{status:401})
  const {expires_at,...user}=rows[0];return {user,token,expiresAt:expires_at}
 }
 const {name,params}=rpcFor(action,data,token)
 const entries=Object.entries(params)
 const sql='select public.'+name+'('+entries.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v'
 try{return (await db.query(sql,entries.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))).rows[0].v}
 catch(e){
  if(action.startsWith('events.')){const f=eventsError(e);throw Object.assign(new Error(f.message),{code:f.code,status:f.status})}
  if(action.startsWith('shop.')){const f=shopFailure(e);throw Object.assign(new Error(f.body.error),{code:f.body.code,status:f.status,outcome:f.body.outcome,category:f.body.category})}
  const calendar=calendarError(e),failure=calendar.code!=='CALENDAR_ERROR'?calendar:action.startsWith('ops.')?operationsError(e):null
  const code=calendar.code!=='CALENDAR_ERROR'?calendar.code:String(e.message).match(/\b[A-Z][A-Z_]{4,}\b/)?.[0]||e.code
  throw Object.assign(new Error(barManagementErrors[code]||failure?.message||('No se guardó la prueba: '+e.message)),{code,status:failure?.status||409,outcome:'REJECTED',category:'DOMAIN',...(calendar.conflict?{conflict:calendar.conflict}:{})})
 }
}

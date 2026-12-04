import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
process.on('uncaughtException',e=>{console.error('PAYMENT_FAILURE',e.message,e.code,e.where||'',e.stack?.split('\n').slice(0,5).join('\n'));process.exit(1)})
const source=path=>readFileSync(new URL('../supabase/'+path,import.meta.url),'utf8')
let db,pgClient
if(process.env.PAYMENT_TEST_DATABASE_URL){
 const {Client}=await import('pg');pgClient=new Client({connectionString:process.env.PAYMENT_TEST_DATABASE_URL});await pgClient.connect()
 db={query:(...args)=>pgClient.query(...args),exec:s=>pgClient.query(s),close:()=>pgClient.end()}
}else db=new PGlite({extensions:{btree_gist,pgcrypto}})
const migrationPath='migrations/20261203013237_win_payment_adjustments.sql'
assert.equal(source(migrationPath),source('operations/payment-adjustments.sql'),'La migración publicada coincide con el SQL de desarrollo')
await initializeDemo(db,path=>{
 if(path==='operations/abonos-desk.sql')return source('migrations/20261201223941_win_abonos_desk.sql')+'\n'+source('migrations/20261201225807_win_abono_interest_reactivation.sql')
 return source(path==='operations/payment-adjustments.sql'?migrationPath:path)
})
const admin='a'.repeat(64),rec='b'.repeat(64),bar='c'.repeat(64),uuid=()=>crypto.randomUUID()
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p={},token=rec)=>{
 const {name,params}=rpcFor(action,p,token),e=Object.entries(params)
 await db.exec('set role service_role')
 try{return await sql('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))}finally{await db.exec('reset role')}
}



const today=await sql('select public.win_config_today_()::text v'),date=await sql("select (public.win_config_today_()+7)::text v")
const shift=(await call('calendar.collection.context')).shift.id
const create=async(court,start='10:00')=>call('calendar.create',{requestId:uuid(),kind:'RESERVA',date,court,start,duration:90,customerName:'Pago prueba '+court+start,phone:'11555'+String(Math.random()).slice(2,8),pricePolicy:'STANDARD'})
const context=id=>call('calendar.payment.context',{id})
const action=async(id,mode,extra={},token=rec)=>{
 const ctx=await context(id),pay=ctx.payments[0]
 return call('calendar.payment.adjust',{requestId:uuid(),id:ctx.booking.id,revision:ctx.booking.revision,mode,movementId:pay?.movementId,version:pay?.version,reason:'Corrección de prueba aislada',...extra},token)
}
const ledger=()=>sql("select jsonb_build_object('cash',coalesce(sum(amount_signed) filter(where payment_method='CASH'),0),'transfer',coalesce(sum(amount_signed) filter(where payment_method='TRANSFER'),0),'count',count(*)) v from win_ops_ledger")
const originals=()=>sql("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x)) v")
const history=async filters=>(await call('ops.history',{start:today,end:today,includeActivity:false,...filters})).rows
const historyMovement=async(movementId,filters)=>(await history(filters)).find(row=>row.id===`cash:${movementId}`)
let b=await create('C4');b=await call('calendar.pay',{requestId:uuid(),id:b.id,shiftId:shift,cash:90000,transfer:0})
const original=await originals()
let ctx=await action(b.id,'CORRECT',{amount:90000,method:'TRANSFER',agreedFinal:90000})
assert.deepEqual(await originals(),original,'El origen del pago/caja es inmutable')
assert.equal(ctx.booking.paymentStatus,'PAID');assert.equal(Number(ctx.booking.price),90000);assert.equal(Number(ctx.booking.paid),90000)
assert.equal(ctx.booking.payments[0].method,'TRANSFER');assert.equal(ctx.booking.payments[0].amount,90000)
assert.equal(Number((await ledger()).cash),0);assert.equal(Number((await ledger()).transfer),90000)
const saleMovementId=ctx.payments[0].movementId
let historySale=await historyMovement(saleMovementId)
assert.equal(historySale?.method_label,'Transferencia','Historial y arqueo deben usar el mismo medio vigente')
assert.equal(historySale?.modified,true)
assert.equal(historySale?.payments[0].receipt?.movementId,saleMovementId)
assert.ok(await historyMovement(saleMovementId,{method:'TRANSFER'}))
assert.equal(await historyMovement(saleMovementId,{method:'CASH'}),undefined)
const noNewCash=await originals()
ctx=await action(b.id,'PRICE',{agreedFinal:100000});assert.equal(Number(ctx.booking.balance),10000)
ctx=await action(b.id,'PRICE',{agreedFinal:90000});assert.equal(ctx.booking.paymentStatus,'PAID');assert.deepEqual(await originals(),noNewCash)
ctx=await action(b.id,'CORRECT',{amount:100000,method:'TRANSFER',agreedFinal:100000})
assert.equal(Number(ctx.booking.paid),100000);assert.equal(ctx.booking.paymentStatus,'PAID')
historySale=await historyMovement(saleMovementId)
assert.equal(Number(historySale?.amount),100000)
assert.equal(Number(historySale?.payments[0].amount),100000)
let req={requestId:uuid(),id:b.id,revision:ctx.booking.revision,mode:'REFUND',movementId:ctx.payments[0].movementId,version:ctx.payments[0].version,amount:25000,method:'CASH',agreedFinal:100000,shiftId:shift,reason:'Devolución parcial de prueba'}
ctx=await call('calendar.payment.adjust',req)
assert.deepEqual(await call('calendar.payment.adjust',req),ctx)
assert.equal(Number(ctx.booking.paid),75000);assert.equal(Number(ctx.booking.balance),25000);assert.equal(ctx.booking.payments[0].refunded,25000)
assert.equal(await sql("select count(*)::int v from win_cash_movements where kind='REFUND'"),1)
assert.equal(Number((await ledger()).cash),-25000);assert.equal(Number((await ledger()).transfer),100000)
assert.equal(await sql("select operation_type v from win_admin_ledger where kind='REFUND' limit 1"),'RESERVA')
const refundMovementId=ctx.payments.find(payment=>payment.isRefund).movementId
let historyRefund=await historyMovement(refundMovementId,{category:'Canchas',method:'CASH'})
assert.equal(historyRefund?.calendarId,b.id)
assert.equal(historyRefund?.movement_label,'Devolución de reserva')
assert.equal(historyRefund?.author,'Recepción demo')
assert.equal(historyRefund?.customer_name,b.name)
assert.deepEqual(historyRefund?.activityCourts,['C4'])
assert.equal(Number(historyRefund?.amount),-25000)
await assert.rejects(()=>action(b.id,'REFUND',{amount:80000,method:'TRANSFER',shiftId:shift}),/REFUND_EXCEEDS_PAYMENT/)
await assert.rejects(()=>action(b.id,'PRICE',{agreedFinal:1}),/PRICE_BELOW_PAID/)
await assert.rejects(()=>call('calendar.payment.adjust',{...req,amount:1}),/REQUEST_ID_REUSED/)
await assert.rejects(()=>action(b.id,'PRICE',{agreedFinal:100000},bar),/NOT_AUTHORIZED/)
let c=await create('C3');c=await call('calendar.pay',{requestId:uuid(),id:c.id,shiftId:shift,cash:10000,transfer:0})
const beforeVoid=await originals()
let cancelled=await action(c.id,'VOID',{agreedFinal:100000});assert.equal(Number(cancelled.booking.paid),0);assert.equal(cancelled.booking.paymentStatus,'PENDING')
assert.equal(cancelled.booking.payments[0].voided,true);assert.equal(Number(cancelled.payments[0].net),0)
assert.deepEqual(await originals(),beforeVoid)
const voidedMovementId=cancelled.payments[0].movementId
const historyVoid=await historyMovement(voidedMovementId)
assert.equal(historyVoid?.status,'VOID')
assert.equal(Number(historyVoid?.amount),0)
assert.equal(await historyMovement(voidedMovementId,{method:'CASH'}),undefined)
cancelled=await action(c.id,'CORRECT',{amount:10000,method:'TRANSFER',agreedFinal:100000})
assert.equal(Number(cancelled.booking.paid),10000)
assert.equal((await historyMovement(voidedMovementId,{method:'TRANSFER'}))?.status,'ACTIVE')
// Corrections to an erroneous refund also preserve its original cash row.
ctx=await context(b.id)
let refundPay=ctx.payments.find(p=>p.isRefund)
const refundOriginal=await originals()
let adjustedRefund=await call('calendar.payment.adjust',{requestId:uuid(),id:b.id,revision:ctx.booking.revision,mode:'CORRECT',movementId:refundPay.movementId,version:refundPay.version,amount:20000,method:'TRANSFER',agreedFinal:100000,reason:'La devolución fue por transferencia'})
assert.equal(Number(adjustedRefund.booking.paid),80000);assert.equal(Number(adjustedRefund.payments.find(p=>!p.isRefund).refunded),20000)
assert.deepEqual(await originals(),refundOriginal)
historyRefund=await historyMovement(refundMovementId,{category:'Canchas',method:'TRANSFER'})
assert.equal(Number(historyRefund?.amount),-20000)
assert.equal(historyRefund?.payments[0].receipt,null)
refundPay=adjustedRefund.payments.find(p=>p.isRefund)
adjustedRefund=await call('calendar.payment.adjust',{requestId:uuid(),id:b.id,revision:adjustedRefund.booking.revision,mode:'VOID',movementId:refundPay.movementId,version:refundPay.version,amount:0,method:'TRANSFER',agreedFinal:100000,reason:'La devolución no se realizó'})
assert.equal(Number(adjustedRefund.booking.paid),100000)
assert.equal(Number(adjustedRefund.payments.find(p=>!p.isRefund).refunded),0)
assert.deepEqual(await originals(),refundOriginal)
historyRefund=await historyMovement(refundMovementId,{category:'Canchas'})
assert.equal(historyRefund?.status,'VOID')
assert.equal(Number(historyRefund?.amount),0)
assert.equal(historyRefund?.calendarId,b.id)
// A full refund and correction of that refund leave no hidden applied money.
const sourcePay=adjustedRefund.payments.find(p=>!p.isRefund)
let full=await call('calendar.payment.adjust',{requestId:uuid(),id:b.id,revision:adjustedRefund.booking.revision,mode:'REFUND',movementId:sourcePay.movementId,version:sourcePay.version,amount:100000,method:'TRANSFER',agreedFinal:100000,shiftId:shift,reason:'Devolución total de prueba'})
assert.equal(Number(full.booking.paid),0)
const fullRefund=full.payments.filter(p=>p.isRefund&&!p.voided)[0]
full=await call('calendar.payment.adjust',{requestId:uuid(),id:b.id,revision:full.booking.revision,mode:'VOID',movementId:fullRefund.movementId,version:fullRefund.version,amount:0,method:'TRANSFER',agreedFinal:100000,reason:'Devolución anotada por error'})
assert.equal(Number(full.booking.paid),100000)

// Other Reception movements use the same audited effective ledger.
const income=await call('ops.save',{requestId:uuid(),shiftId:shift,type:'OTRO',cash:5000,transfer:0,note:'Ingreso aislado de prueba'})
const mid=await sql("select id v from win_cash_movements where reference_type='OPERATION' and reference_id=$1",[income.id])
const generic=async(mode,extra={})=>{
 const x=await call('calendar.payment.context',{movementId:mid}),pay=x.payments.find(p=>p.movementId===mid)
 return call('calendar.payment.adjust',{requestId:uuid(),movementId:mid,version:pay.version,mode,reason:'Corrección de ingreso de prueba',...extra})
}
const genericOriginal=await originals()
await generic('CORRECT',{amount:4000,method:'TRANSFER'})
assert.equal(Number(await sql('select transfer v from win_ops_records where id=$1',[income.id])),4000)
assert.deepEqual(await originals(),genericOriginal)
const historyIncome=(await history({method:'TRANSFER'})).find(row=>row.id===`op:${income.id}`)
assert.equal(Number(historyIncome?.amount),4000)
assert.equal(Number(historyIncome?.payments[0].amount),4000,'El comprobante de un ingreso debe mostrar el importe corregido')
assert.equal(historyIncome?.payments[0].method,'TRANSFER')
assert.equal(historyIncome?.payments[0].receipt?.movementId,mid)
await generic('VOID',{amount:0,method:'TRANSFER'})
assert.equal(await sql('select status v from win_ops_records where id=$1',[income.id]),'VOID')
assert.equal(await sql('select count(*)::int v from win_ops_ledger where id=$1',[mid]),0)
await generic('CORRECT',{amount:4200,method:'CASH'})
assert.equal(await sql('select status v from win_ops_records where id=$1',[income.id]),'ACTIVE')
let gx=await generic('REFUND',{amount:2000,method:'TRANSFER',shiftId:shift})
assert.equal(Number(gx.payments.find(p=>p.movementId===mid).net),2200)
let incomeRefund=gx.payments.find(payment=>payment.isRefund)
const incomeRefundId=incomeRefund.movementId
const adjustIncomeRefund=(mode,amount)=>call('calendar.payment.adjust',{
 requestId:uuid(),movementId:incomeRefundId,version:incomeRefund.version,mode,amount,method:'CASH',reason:'Corrección de devolución de ingreso'
})
gx=await adjustIncomeRefund('CORRECT',1500)
const historyIncomeRefund=await historyMovement(incomeRefundId,{method:'CASH'})
assert.equal(Number(historyIncomeRefund?.amount),-1500)
assert.equal(historyIncomeRefund?.movement_label,'Devolución de ingreso')
assert.equal(historyIncomeRefund?.category_label,historyIncome.category_label)
assert.equal(await historyMovement(incomeRefundId,{method:'TRANSFER'}),undefined)
incomeRefund=gx.payments.find(payment=>payment.movementId===incomeRefundId)
await adjustIncomeRefund('VOID',0)
const historyVoidedIncomeRefund=await historyMovement(incomeRefundId)
assert.equal(historyVoidedIncomeRefund?.status,'VOID')
assert.equal(Number(historyVoidedIncomeRefund?.amount),0)
// An abono skip transfers the corrected transfer amount, without a cash discount spill.
let series=await call('calendar.abono.create',{requestId:uuid(),kind:'RESERVA',date,court:'C1',start:'18:00',duration:90,customerName:'Abono corregido',phone:'1155559011',pricePolicy:'STANDARD'})
series=await call('calendar.pay',{requestId:uuid(),id:series.id,shiftId:shift,cash:90000,transfer:0})
let sx=await action(series.id,'CORRECT',{amount:100000,method:'TRANSFER',agreedFinal:100000})
const beforeSkip=await originals()
await call('calendar.skip',{requestId:uuid(),id:series.id,note:'Ausencia de prueba'})
const nextDay=await sql('select ($1::date+7)::text v',[date])
const next=(await call('calendar.range',{start:nextDay,end:nextDay})).rows.find(r=>r.abonoId===series.abonoId)
assert.equal(Number(next.paid),100000)
assert.equal(Number(await sql('select sum(amount) v from win_calendar_allocations where payment_id=$1',[sx.payments[0].paymentId])),100000)
assert.deepEqual(await originals(),beforeSkip)
const movedContext=await context(series.id);assert.equal(movedContext.booking.id,next.id);assert.equal(movedContext.appliedToAnotherDate,true)
const movedRefund=await action(series.id,'REFUND',{amount:20000,method:'TRANSFER',agreedFinal:100000,shiftId:shift})
assert.equal(Number(movedRefund.booking.paid),80000)
const seriesRefundId=movedRefund.payments.find(payment=>payment.isRefund).movementId
const historySeriesRefund=await historyMovement(seriesRefundId,{category:'Canchas',method:'TRANSFER'})
assert.equal(historySeriesRefund?.calendarId,next.id)
assert.equal(historySeriesRefund?.movement_label,'Devolución de abono')
assert.equal(Number(historySeriesRefund?.amount),-20000)
// A settlement correction releases over-applied debt rather than inventing credit.
const teacher=await sql('select id v from win_coaches where active order by name limit 1')
const classDay=await sql("select (public.win_config_today_()-1)::text v")
let lesson=await call('calendar.create',{requestId:uuid(),kind:'CLASE',date:classDay,court:'C4',start:'08:00',duration:60,teacherId:teacher,lesson:{participants:2,classKind:'TRADICIONAL'}})
await call('calendar.confirm',{requestId:uuid(),id:lesson.id})
const settlement=await call('ops.save',{requestId:uuid(),shiftId:shift,type:'RENDICION',teacherId:teacher,cash:10000,transfer:0,allocations:[{date:classDay,amount:10000}],note:'Rendición aislada'})
const smid=await sql("select id v from win_cash_movements where reference_type='OPERATION' and reference_id=$1",[settlement.id])
const sc=await call('calendar.payment.context',{movementId:smid})
await call('calendar.payment.adjust',{requestId:uuid(),movementId:smid,version:sc.payments[0].version,mode:'CORRECT',amount:8000,method:'TRANSFER',reason:'Se rindió menos que lo anotado'})
assert.equal(Number(await sql('select sum(amount) v from win_ops_allocations where settlement_id=$1',[settlement.id])),8000)
assert.equal(Number(await sql('select transfer v from win_ops_records where id=$1',[settlement.id])),8000)

const pastReserve=await call('calendar.create',{requestId:uuid(),kind:'RESERVA',date:classDay,court:'C2',start:'14:00',duration:90,customerName:'Descuento histórico',phone:'1155559033',pricePolicy:'STANDARD'})
await call('calendar.pay',{requestId:uuid(),id:pastReserve.id,shiftId:shift,cash:90000,transfer:0})
await call('calendar.confirm',{requestId:uuid(),id:pastReserve.id})
const historicalOriginal=await originals()
await action(pastReserve.id,'PRICE',{agreedFinal:100000})
assert.equal(Number(await sql("select win_net v from win_ops_records where booking_id=$1 and status='ACTIVE'",[pastReserve.id])),100000)
await action(pastReserve.id,'PRICE',{agreedFinal:90000})
assert.equal(Number(await sql("select win_net v from win_ops_records where booking_id=$1 and status='ACTIVE'",[pastReserve.id])),90000)
assert.deepEqual(await originals(),historicalOriginal)

// Native Shop sales retain their own immutable sale/stock contract.
const shopCall=(a,p={})=>sql('select public.win_shop_api($1,$2,$3::jsonb) v',[rec,a,JSON.stringify(p)])
const category=await shopCall('category.save',{requestId:uuid(),name:'Integridad Shop'})
const product=await shopCall('product.save',{requestId:uuid(),name:'Remera aislada',categoryId:category.id,size:'M',sku:'PAY-SHOP',salePrice:20000,initialQuantity:1})
const items=[{id:product.id,quantity:1}],quote=await shopCall('quote',{items})
const sale=await shopCall('sale.place',{requestId:uuid(),shiftId:shift,items,quoteHash:quote.hash,method:'TRANSFER'})
assert.equal(await sql('select public.win_payment_state($1) v',[sale.cashMovementId]),null)
await assert.rejects(()=>call('calendar.payment.adjust',{requestId:uuid(),movementId:sale.cashMovementId,mode:'VOID',version:'',reason:'Prueba de protección Shop'}),/PAYMENT_NOT_ACTIVE/)
const shopHistory=await historyMovement(sale.cashMovementId,{category:'Shop',method:'TRANSFER'})
assert.equal(shopHistory?.movement_label,'Venta Shop')
assert.equal(Number(shopHistory?.amount),20000)

// Closed shift counts stay immutable; corrections affect the effective ledger and reports.
await db.query("update win_cash_shifts set status='CLOSED',closed_at=now(),closed_by=opened_by,counted_cash=12345 where id=$1",[shift])
const closed=await sql('select to_jsonb(s) v from win_cash_shifts s where id=$1',[shift])
await action(c.id,'CORRECT',{amount:9000,method:'TRANSFER',agreedFinal:100000})
assert.deepEqual(await sql('select to_jsonb(s) v from win_cash_shifts s where id=$1',[shift]),closed)
await assert.rejects(()=>action(c.id,'REFUND',{amount:1000,method:'TRANSFER',shiftId:shift}),/SHIFT_NOT_OPEN/)
assert.equal(await sql("select has_function_privilege('anon','public.win_payment_adjust(text,jsonb)','execute') v"),false)
assert.equal(await sql("select has_function_privilege('service_role','public.win_ops_history(text,jsonb)','execute') v"),true)
for(const role of ['anon','authenticated'])assert.equal(await sql("select has_function_privilege($1,'public.win_ops_history(text,jsonb)','execute') v",[role]),false)
assert.ok((await context(b.id)).events.every(e=>e.author==='Recepción demo'&&e.reason&&e.created_at))
console.log('PASS corrección y anulación auditadas, historial efectivo y devoluciones vinculadas, tarifas, originales intactos, caja cerrada, permisos y separación de Shop.')
await db.close()

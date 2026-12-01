import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo,demoSchema} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
process.on('uncaughtException',e=>{console.error('DEMO_FAILURE',e.message,e.code,e.where||'');console.error(e.stack?.split('\n').slice(0,8).join('\n'));process.exit(1)})
const source=path=>readFileSync(new URL('../supabase/'+path,import.meta.url),'utf8')
const bundled=readFileSync(new URL('../src/demo/database.js',import.meta.url),'utf8')
for(const file of [...demoSchema,'operations/manual-mode.sql','operations/reception-parity.sql','operations/calendar-past.sql','operations/fixed-classes.sql','operations/calendar-stabilization.sql'])assert.ok(bundled.includes('../../supabase/'+file),'Falta empaquetar '+file)
const db=new PGlite({extensions:{btree_gist,pgcrypto}})
await initializeDemo(db,source)
await db.exec(source('operations/reception-parity.sql'))
const uuid=()=>crypto.randomUUID(),admin='a'.repeat(64),rec='b'.repeat(64),bar='c'.repeat(64)
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p={},token=admin)=>{
 const {name,params}=rpcFor(action,p,token),e=Object.entries(params)
 return sql('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))
}
const overview=await call('ops.overview'),shift=overview.shift.id
assert.equal(Number(overview.totals.cashExpected),50000)
assert.equal(Number((await call('bar.inventory.cash.state')).totals.cashExpected),50000)
await assert.rejects(()=>call('ops.overview',{},bar),/NOT_AUTHORIZED/)
const income={requestId:uuid(),shiftId:shift,type:'OTRO',date:overview.shift.business_date,cash:1500,transfer:0,note:'Prueba en memoria'}
await call('ops.save',income,rec);await call('ops.save',income,rec)
assert.equal(Number((await call('ops.overview')).totals.cashExpected),51500)
assert.equal(Number((await call('bar.inventory.cash.state')).totals.cashExpected),50000)
const product=(await call('bar.products')).products.find(p=>p.name==='Agua Manaos')
const stock=()=>sql('select sum(quantity_change)::int v from public.win_bar_stock_movements')
const before=await stock()
const order={requestId:uuid(),items:[{id:product.id,quantity:1}],destination:'IMMEDIATE',method:'CASH',clientUnknown:true,note:'Sólo demo'}
await call('bar.order.place',order,bar);await call('bar.order.place',order,bar)
assert.equal(await stock(),before-1)
assert.equal(Number((await call('bar.inventory.cash.state')).totals.cashExpected),52000)
assert.equal(Number((await call('ops.overview')).totals.cashExpected),51500)
await assert.rejects(()=>call('bar.inventory.private.save',{requestId:uuid()},bar),/NOT_AUTHORIZED/)
const policy={requestId:uuid(),holder:'Persona autorizada demo',type:'PARTNER',active:true,configuration:{discountPercent:50,minMarkupPercent:10,rounding:'UP',roundingStep:500,exceptions:{},notes:'Prueba'}}
const account=await call('bar.inventory.private.save',policy)
const items=[{id:product.id,quantity:2}],quote=await call('bar.inventory.private.quote',{customerId:account.customerId,items},bar)
assert.equal(Number(quote.total),2000)
const debt=await call('bar.order.place',{requestId:uuid(),destination:'ACCOUNT',customerId:account.customerId,items,quoteFingerprint:quote.fingerprint,note:'Consumo demo'},bar)
const stockAfter=await stock()
await call('bar.inventory.private.pay',{requestId:uuid(),customerId:account.customerId,amount:1000,method:'TRANSFER'},bar)
await call('bar.inventory.private.pay',{requestId:uuid(),customerId:account.customerId,amount:1000,method:'CASH'},bar)
assert.equal(await stock(),stockAfter)
assert.equal(Number((await call('bar.inventory.private.statement',{customerId:account.customerId})).balance),0)
const context=await call('ops.context',{date:overview.shift.business_date}),teacher=context.coaches.find(c=>c.active)
const day=overview.shift.business_date,tomorrow=await sql('select ($1::date+1)::text v',[day])
const reservation={requestId:uuid(),kind:'RESERVA',date:tomorrow,court:'C4',start:'10:00',duration:90,customerName:'Cliente completo demo',phone:'1155550101',note:'Sólo demostración'}
const booking=await call('calendar.create',reservation)
assert.equal((await call('calendar.create',reservation)).id,booking.id)
await assert.rejects(()=>call('calendar.create',{...reservation,requestId:uuid()}),/COURT_TAKEN/)
await call('calendar.abono.create',{...reservation,requestId:uuid(),court:'C2',start:'18:00',recurring:true})
assert.equal((await call('calendar.abonos')).rows.length,1)
assert.equal((await call('calendar.customers')).rows.length,2) // private holder and manual client
await assert.rejects(()=>call('calendar.range',{start:day,end:tomorrow},bar),/NOT_AUTHORIZED/)
assert.equal((await call('ops.admin',{start:day,end:day})).totals.collected,5500)
assert.equal(await sql('select count(*)::int v from public.win_cash_movements'),1)
// Native classroom history and audited review, without money or stock mutation.
const yesterday=await sql('select ($1::date-1)::text v',[day])
const lesson=await call('calendar.create',{requestId:uuid(),kind:'CLASE',date:yesterday,court:'C1',start:'08:00',duration:60,teacherId:teacher.id,name:'Clase de prueba',lesson:{participants:2,classKind:'TRADICIONAL'},note:'Sólo demo'})
const barCashBeforeConfirm=(await call('bar.inventory.cash.state')).totals.cashExpected
const classesBefore=(await call('ops.overview',{},rec)).totals.classes
const confirmation={requestId:uuid(),id:lesson.id,revision:lesson.revision}
await call('calendar.confirm',confirmation,rec)
await call('calendar.confirm',confirmation,rec)
assert.equal(Number((await call('ops.overview',{},rec)).totals.classes),Number(classesBefore)+1)
assert.equal(Number((await call('ops.overview',{},rec)).totals.cashExpected),51500)
assert.equal(Number((await call('bar.inventory.cash.state')).totals.cashExpected),Number(barCashBeforeConfirm))
const monthly=await call('ops.teacher.history',{teacherId:teacher.id,start:yesterday,end:day})
assert.equal(monthly.classes.length,1)
assert.equal(monthly.classes[0].participants,2)
const moneyBefore=await sql("select jsonb_agg(to_jsonb(m) order by id) v from public.win_cash_movements m")
const proposal={requestId:uuid(),kind:'CLASS_CORRECTION',bookingId:lesson.id,reason:'Corregir cantidad y acuerdo',payload:{lesson:{participants:3,classKind:'TRADICIONAL',exception:true,gross:90000,teacherPay:30000,exceptionReason:'Acuerdo real de ejemplo'}}}
const pending=await call('ops.request.create',proposal,rec)
assert.equal((await call('ops.request.create',proposal,rec)).id,pending.id)
assert.equal((await call('ops.teacher.history',{teacherId:teacher.id,start:yesterday,end:day})).classes[0].participants,2)
await assert.rejects(()=>call('ops.request.decide',{requestId:uuid(),id:pending.id,approve:true,reason:'No soy administración'},rec),/NOT_AUTHORIZED/)
const decision={requestId:uuid(),id:pending.id,approve:true,reason:'Acuerdo revisado por administración'}
await call('ops.request.decide',decision);await call('ops.request.decide',decision)
assert.equal((await call('ops.teacher.history',{teacherId:teacher.id,start:yesterday,end:day})).classes[0].participants,3)
assert.deepEqual(await sql("select jsonb_agg(to_jsonb(m) order by id) v from public.win_cash_movements m"),moneyBefore)
const omitted=await call('ops.request.create',{requestId:uuid(),kind:'OMITTED_RECEIPT',reason:'Revisar el cobro de ejemplo',payload:{receivedDate:day,amount:1500,method:'CASH'}},rec)
await assert.rejects(()=>call('ops.request.decide',{requestId:uuid(),id:omitted.id,approve:true,reason:'No hay referencia de cobro'}),/REAL_RECEIPT_REQUIRED/)
const candidates=await call('ops.request.candidates',{id:omitted.id})
assert.equal(candidates.rows.length,1)
await call('ops.request.decide',{requestId:uuid(),id:omitted.id,approve:true,reason:'Cobro real identificado sin repetir',movementId:candidates.rows[0].id})
assert.deepEqual(await sql("select jsonb_agg(to_jsonb(m) order by id) v from public.win_cash_movements m"),moneyBefore)
assert.equal(await sql("select has_table_privilege('anon','public.win_reception_requests','select') v"),false)
assert.equal(await sql("select has_function_privilege('anon','public.win_reception_api(text,text,jsonb)','execute') v"),false)
const rendition={requestId:uuid(),shiftId:shift,type:'RENDICION',teacherId:teacher.id,date:day,cash:7000,transfer:3000,allocations:[{date:yesterday,amount:10000}],receipts:[{reference:'demo-comprobante',amount:3000}],note:'Rendición de prueba'}
await call('ops.save',rendition,rec);await call('ops.save',rendition,rec)
const teacherHistory=await call('ops.teacher.history',{teacherId:teacher.id,start:yesterday,end:day})
assert.equal(teacherHistory.receipts.length,1);assert.equal(teacherHistory.receipts[0].paymentDate,day)
assert.equal(Number(teacherHistory.receipts[0].allocated),10000)
const endReception=(await call('ops.overview')).totals
await call('ops.control',{operation:'close',requestId:uuid(),shiftId:shift,cash:Number(endReception.cashExpected),transfer:3000,count:1})
assert.equal((await call('ops.overview')).shift,null)
await call('ops.control',{operation:'open',requestId:uuid(),date:day,cash:Number(endReception.cashExpected)})
const endBar=await call('bar.inventory.cash.state')
await call('bar.inventory.cash.close',{requestId:uuid(),shiftId:endBar.shift.id,countedCash:Number(endBar.totals.cashExpected)})
assert.equal((await call('bar.inventory.cash.state')).shift,null)

 // Reception backdated activity, performed corrections and financial preservation.
 const historicalDay=await sql("select ($1::date-7)::text v",[day])
 const pastPayload={requestId:uuid(),kind:'CLASE',date:historicalDay,court:'C4',start:'10:00',duration:60,teacherId:teacher.id,lesson:{participants:2,classKind:'TRADICIONAL'},correctionReason:'Carga omitida en recepción',note:''}
 await assert.rejects(()=>call('calendar.create',{...pastPayload,requestId:uuid(),correctionReason:''},rec),/REASON_REQUIRED/)
 await assert.rejects(()=>call('calendar.create',pastPayload,bar),/NOT_AUTHORIZED/)
 const historical=await call('calendar.create',pastPayload,rec)
 assert.equal((await call('calendar.create',pastPayload,rec)).id,historical.id)
 const historicalDone=await call('calendar.confirm',{requestId:uuid(),id:historical.id},rec)
 const preserved=async()=>sql("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from public.win_cash_movements x),'shifts',(select jsonb_agg(to_jsonb(x) order by id) from public.win_cash_shifts x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from public.win_court_payments x),'bar',(select jsonb_agg(to_jsonb(x) order by id) from public.win_bar_stock_movements x)) v")
 const unchanged=await preserved()
 const corrected={...pastPayload,requestId:uuid(),id:historical.id,revision:historicalDone.revision,date:historicalDay,court:'C3',start:'11:00',duration:60,lesson:{participants:3,classKind:'TRADICIONAL'},correctionReason:'Se dictó en otra cancha y horario'}
 await assert.rejects(()=>call('calendar.update',corrected,rec),/ADMIN_ACTIVITY_CORRECTION_REQUIRED/)
 assert.deepEqual(await preserved(),unchanged)
 const changed=await call('calendar.update',corrected,admin)
 assert.equal(changed.court,'C3');assert.equal(changed.start,'11:00');assert.equal(changed.lesson.participants,3)
 assert.equal((await call('calendar.update',corrected,admin)).revision,changed.revision)
 assert.equal(await sql("select count(*)::int v from public.win_ops_records where booking_id=$1",[historical.id]),1)
 assert.equal(await sql("select start_time::text v from public.win_ops_records where booking_id=$1",[historical.id]),'11:00:00')
 assert.equal(await sql("select court v from public.win_ops_resources where operation_id=(select id from public.win_ops_records where booking_id=$1) and active",[historical.id]),'C3')
 assert.deepEqual(await preserved(),unchanged)
 await assert.rejects(()=>call('calendar.update',{...corrected,requestId:uuid()},admin),/STALE_REVISION/)
 const conflict=await call('calendar.create',{...pastPayload,requestId:uuid(),teacherId:(context.coaches.find(c=>c.active&&c.id!==teacher.id)||teacher).id,court:'C2',start:'14:00'},rec)
 await assert.rejects(()=>call('calendar.update',{...corrected,requestId:uuid(),revision:changed.revision,court:'C2',start:'14:00'},admin),/COURT_TAKEN|TEACHER/)
 assert.deepEqual(await preserved(),unchanged)
 const audit=(await call('calendar.audit',{id:historical.id},rec)).rows
 assert.ok(audit.some(r=>r.detail?.before&&r.detail?.after&&r.detail?.correctionReason==='Se dictó en otra cancha y horario'))
 const pastMatch=await call('calendar.create',{requestId:uuid(),kind:'RESERVA',date:historicalDay,court:'C1',start:'16:00',duration:90,customerName:'Cliente histórico de prueba',phone:'1155550123',price:80000,priceReason:'Tarifa especial autorizada de prueba',correctionReason:'Partido omitido en recepción'},admin)
 assert.equal(pastMatch.date,historicalDay)
 await call('calendar.confirm',{requestId:uuid(),id:pastMatch.id},rec)
 assert.deepEqual(await preserved(),unchanged)


 // Indefinite weekly class: expansion, future roster, single-date absence and ending.
 const fixedStart=await sql("select ($1::date+14)::text v",[day])
 const fixedPayload={requestId:uuid(),kind:'CLASE',date:fixedStart,court:'C4',start:'08:00',duration:60,teacherId:teacher.id,lesson:{participants:1,classKind:'TRADICIONAL'},participants:[{customerName:'Alumno fijo uno',phone:'1155550201'}],note:'Grupo semanal'}
 const fixed=await call('calendar.class.series.create',fixedPayload,rec)
 assert.equal(fixed.indefinite,true)
 assert.equal((await call('calendar.class.series.create',fixedPayload,rec)).id,fixed.id)
 const getFixed=async(start,end=start)=>(await call('calendar.range',{start,end},rec)).rows.filter(b=>b.lesson?.fixedSeriesId===fixed.id)
 const firstFixed=(await getFixed(fixedStart))[0]
 const nextFixedDay=await sql("select ($1::date+7)::text v",[fixedStart])
 const nextFixed=(await getFixed(nextFixedDay))[0]
 const roster={...fixedPayload,id:firstFixed.id,revision:firstFixed.revision,requestId:uuid(),lesson:{...firstFixed.lesson,participants:2},participants:[...fixedPayload.participants,{customerName:'Alumno fijo dos',phone:'1155550202'}]}
 await call('calendar.class.series.update',roster,rec)
 assert.equal((await getFixed(nextFixedDay))[0].lesson.participants,2)
 assert.equal((await getFixed(nextFixedDay))[0].participants.length,2)
 const remoteDay=await sql("select ($1::date+728)::text v",[fixedStart])
 assert.equal((await getFixed(remoteDay))[0].participants.length,2)
 await assert.rejects(()=>call('calendar.create',{...reservation,date:remoteDay,court:'C4',start:'08:00',duration:60,requestId:uuid()},rec),/COURT_TAKEN/)
 let single=(await getFixed(nextFixedDay))[0]
 await call('calendar.update',{...fixedPayload,id:single.id,date:single.date,start:single.start,court:single.court,revision:single.revision,requestId:uuid(),lesson:{...single.lesson,participants:1},participants:fixedPayload.participants},rec)
 single=(await getFixed(nextFixedDay))[0];assert.equal(single.lesson.participants,1)
 let firstNow=(await getFixed(fixedStart))[0]
 await call('calendar.class.series.update',{...roster,requestId:uuid(),revision:firstNow.revision,lesson:{...firstNow.lesson,participants:3}},rec)
 assert.equal((await getFixed(nextFixedDay))[0].lesson.participants,1)
 await assert.rejects(async()=>call('calendar.class.series.update',{...roster,requestId:uuid(),revision:(await getFixed(fixedStart))[0].revision,lesson:{participants:5,classKind:'TRADICIONAL'}},rec),/COACH_INVALID/)
 const endFrom=(await getFixed(remoteDay))[0]
 await call('calendar.class.series.end',{requestId:uuid(),id:endFrom.id,note:'Finaliza el grupo semanal'},rec)
 assert.equal((await getFixed(remoteDay))[0].status,'CANCELLED')
 assert.deepEqual(await preserved(),unchanged)


 // Neither reservations nor classes may be confirmed before their start.
 const notStarted=await call('calendar.create',{...reservation,requestId:uuid(),date:tomorrow,court:'C2',start:'20:00',duration:60},rec)
 await assert.rejects(()=>call('calendar.confirm',{requestId:uuid(),id:notStarted.id},rec),/ACTIVITY_NOT_FINISHED/)
 const clockNow=await sql("select extract(hour from now() at time zone 'America/Argentina/Buenos_Aires')::int*60+extract(minute from now() at time zone 'America/Argentina/Buenos_Aires')::int v")
 const minuteStart=Math.floor((clockNow-15)/15)*15
 if(minuteStart>=480&&minuteStart+60<=1500){
  const runningStart=String(Math.floor(minuteStart/60)%24).padStart(2,'0')+':'+String(minuteStart%60).padStart(2,'0')
  const running=await call('calendar.create',{...reservation,requestId:uuid(),date:day,court:'C2',start:runningStart,duration:60},rec)
  assert.ok(Date.parse(running.startsAt)<Date.now()&&Date.parse(running.endsAt)>Date.now())
  const financialBefore=await preserved(),confirmation={requestId:uuid(),id:running.id}
  assert.equal((await call('calendar.confirm',confirmation,rec)).status,'PERFORMED')
  await call('calendar.confirm',confirmation,rec)
  assert.equal(await sql('select count(*)::int v from public.win_ops_records where booking_id=$1',[running.id]),1)
  assert.deepEqual(await preserved(),financialBefore)
 }

await db.close()
const clean=new PGlite({extensions:{btree_gist,pgcrypto}})
await initializeDemo(clean,source)
assert.equal((await clean.query('select count(*)::int n from public.win_bar_orders')).rows[0].n,0)
assert.equal((await clean.query('select count(*)::int n from public.win_customers')).rows[0].n,0)
await clean.close()
console.log('PASS demo real en memoria: operaciones, roles, cajas separadas, stock único, pagos parciales, calendario, cuentas privadas, idempotencia y reinicio sin persistencia ni red')

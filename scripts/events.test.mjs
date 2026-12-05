import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'

process.on('uncaughtException',e=>{console.error('EVENT_TEST_FAILURE',e.message,e.code,e.where||'');process.exit(1)})
const migration=new URL('../supabase/migrations/20261205194918_win_events_integration.sql',import.meta.url)
const native=process.env.EVENTS_TEST_DATABASE_URL
let db
if(native){
 const url=new URL(native)
 assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname),'Usá una base PostgreSQL local y descartable')
 const {Client}=await import('pg'),client=new Client({connectionString:native})
 await client.connect()
 db={query:(sql,params)=>client.query(sql,params),exec:sql=>client.query(sql),close:()=>client.end()}
}else db=new PGlite({extensions:{btree_gist,pgcrypto}})
const one=async(sql,p=[])=>(await db.query(sql,p)).rows[0]
await initializeDemo(db,path=>['operations/events.sql','operations/events-overnight.sql'].includes(path)?'':readFile(new URL('../supabase/'+path,import.meta.url),'utf8'))
const finance=()=>one("select count(*)::int n,coalesce(sum(amount_signed),0)::text amount from public.win_admin_ledger")
const before=await finance()
await db.exec(await readFile(migration,'utf8'))
assert.deepEqual(await finance(),before)
const restore=process.env.EVENTS_TEST_RESTORE_SQL
if(restore){
 await db.exec(await readFile(restore,'utf8'))
 assert.deepEqual(await finance(),before)
 assert.equal((await one("select count(*)::int n from pg_trigger where tgname='win_events_guard' and not tgisinternal")).n,0)
 await db.exec(await readFile(migration,'utf8'))
 console.log('OK restauración del catálogo y reaplicación con cifras intactas')
}
await db.exec(await readFile(new URL('../supabase/operations/events-overnight.sql',import.meta.url),'utf8'))
const token='b'.repeat(64),admin='a'.repeat(64)
const api=async(action,p={},who=token)=>(await one('select public.win_events_api($1,$2,$3::jsonb) r',[who,action,JSON.stringify(p)])).r
const write=(action,p={},who)=>api(action,{requestId:crypto.randomUUID(),...p},who)
const reject=async(fn,code)=>{await assert.rejects(fn,e=>e.message.includes(code));console.log('OK rechazo '+code)}
const day=(await one('select public.win_config_today_()::text d')).d
const add=(d,n)=>{const date=new Date(d+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+n);return date.toISOString().slice(0,10)}
const date=add(day,7)
const data={name:'Cancha Abierta prueba',type:'OPEN_COURT',start:'20:00',duration:180,courts:['C1','C2','C3'],capacity:2,organizer:'Organizador prueba',teachers:[],price:32000,teacherPay:30000,organizerPay:10000,otherCosts:5000,note:''}
await reject(()=>write('create',{date,weekly:true,data},'c'.repeat(64)),'NOT_AUTHORIZED')
await reject(()=>write('create',{date,weekly:true,data:{...data,price:null}}),'EVENT_AGREEMENT_REQUIRED')
const request={requestId:crypto.randomUUID(),date,weekly:true,data}
const series=await api('create',request)
assert.equal((await api('create',request)).id,series.id)
await reject(()=>api('create',{...request,data:{...data,price:999}}),'REQUEST_ID_REUSED')
assert.equal((await one('select count(*)::int n from public.win_event_editions')).n,0)
assert.equal((await one('select count(*)::int n from public.win_cash_movements')).n,0)
let list=await api('list',{start:date,end:add(date,28)})
assert.equal(list.editions.length,5)
const rows=(await one('select public.win_calendar_rows($1,$1) r',[date])).r
assert.equal(rows.filter(r=>r.event).length,3)
await reject(()=>write('create',{date,weekly:true,data}),'EVENT_CONFLICT')
const cal=async(action,p)=>(await one('select public.win_calendar_api($1,$2,$3::jsonb) r',[token,action,JSON.stringify({requestId:crypto.randomUUID(),...p})])).r
await reject(()=>cal('create',{date:add(date,700),court:'C2',start:'20:00',duration:60,kind:'RESERVA',customerName:'Cliente prueba',phone:'1155550101',price:60000}),'EVENT_CONFLICT')
await reject(()=>cal('abono.create',{date,court:'C3',start:'20:00',duration:90,kind:'RESERVA',customerName:'Abono prueba',phone:'1155550111',price:60000}),'EVENT_CONFLICT')
const coach=(await one('select id from public.win_coaches where active limit 1')).id
await reject(()=>cal('class.series.create',{date,kind:'CLASE',court:'C1',start:'20:00',duration:60,teacherId:coach,lesson:{participants:2,classKind:'TRADICIONAL'},participants:[]}),'EVENT_CONFLICT')
// También rechaza crear eventos sobre una reserva, abono o clase preexistentes.
await cal('create',{date,court:'C4',start:'10:00',duration:60,kind:'RESERVA',customerName:'Reserva previa',phone:'1155550112',price:60000})
await reject(()=>write('create',{date,weekly:false,data:{...data,courts:['C4'],start:'10:00',duration:60}}),'EVENT_CONFLICT')
await cal('abono.create',{date,court:'C4',start:'12:00',duration:90,kind:'RESERVA',customerName:'Abono previo',phone:'1155550113',price:60000})
await reject(()=>write('create',{date:add(date,140),weekly:false,data:{...data,courts:['C4'],start:'12:00',duration:60}}),'EVENT_CONFLICT')
await cal('class.series.create',{date,kind:'CLASE',court:'C4',start:'14:00',duration:60,teacherId:coach,lesson:{participants:2,classKind:'TRADICIONAL'},participants:[]})
await reject(()=>write('create',{date:add(date,140),weekly:false,data:{...data,courts:['C4'],start:'14:00',duration:60}}),'EVENT_CONFLICT')
const effectiveDay=add(date,182)
const emptySeries=await cal('abono.create',{date:add(effectiveDay,-7),court:'C4',start:'17:00',duration:60,kind:'RESERVA',customerName:'Serie sin vigencia',phone:'1155550114',price:60000})
assert.equal((await one('update public.win_court_abonos set ends_on=starts_on-1 where id=$1 returning id',[emptySeries.abonoId])).id,emptySeries.abonoId)
const vacated=await write('create',{date:effectiveDay,weekly:false,data:{...data,courts:['C4'],start:'17:00',duration:60}})
assert.ok(vacated.id)
console.log('OK recurrencia virtual indefinida, 3 canchas, sin dinero ni infinitos registros')
let edition=await write('open',{seriesId:series.id,sourceDate:date})
const base=()=>({seriesId:series.id,sourceDate:date,revision:edition.revision})
edition=await write('register',{...base(),customerName:'Participante Uno',phone:'1155550102',state:'REGISTERED',amount:32000})
assert.equal(edition.gross,32000);assert.equal(edition.paid,0)
edition=await write('register',{...base(),customerName:'Participante Dos',phone:'1155550103',state:'CONFIRMED',amount:32000})
await reject(()=>write('register',{...base(),customerName:'Participante Tres',phone:'1155550104',amount:32000}),'EVENT_CAPACITY')
const shift=(await one("select id from public.win_cash_shifts where status='OPEN'")).id
const pay={...base(),requestId:crypto.randomUUID(),registrationId:edition.registrations[0].id,shiftId:shift,cash:10000,transfer:5000}
edition=await api('pay',pay)
assert.equal((await api('pay',pay)).paid,15000)
assert.equal(edition.pending,49000);assert.equal(edition.net,19000)
const eventTransfer=(await one("select id from public.win_cash_movements where reference_type='EVENT_REGISTRATION' and payment_method='TRANSFER'")).id
await reject(()=>cal('payment.adjust',{mode:'REFUND',movementId:eventTransfer,reason:'Devolución desde otro circuito',amount:5000,method:'TRANSFER'}),'PAYMENT_NOT_ACTIVE')
for(const action of ['voidMovement','correction'])await reject(()=>db.query('select public.win_ops_control($1,$2::jsonb)',[token,JSON.stringify({requestId:crypto.randomUUID(),action,id:eventTransfer,note:'Ajuste fuera de Eventos',amount:5000,method:'TRANSFER'})]),'EDIT_AT_ORIGIN')
assert.equal((await one("select count(*)::int n from public.win_ops_notices where source_type='RECEIPT' and source_id=$1 and resolved_at is null",[eventTransfer])).n,1)
const movement=(await one('select public.win_reception_history_context($1) r',[eventTransfer])).r
assert.equal(movement.client,'Participante Dos');assert.equal(movement.mixed,true)
await cal('receipt.set',{movementId:eventTransfer,sent:true,revision:0})
assert.equal((await one("select count(*)::int n from public.win_ops_notices where source_type='RECEIPT' and source_id=$1 and resolved_at is not null",[eventTransfer])).n,1)
await reject(()=>write('pay',{...base(),registrationId:edition.registrations[0].id,shiftId:shift,cash:50000,transfer:0}),'PAYMENT_EXCEEDS_BALANCE')
edition=await write('refund',{...base(),registrationId:edition.registrations[0].id,shiftId:shift,cash:2000,transfer:0,note:'Devolución parcial prueba'})
assert.equal(edition.paid,13000)
await reject(()=>write('refund',{...base(),registrationId:edition.registrations[0].id,shiftId:shift,cash:14000,transfer:0,note:'No se puede devolver más del neto'}),'EVENT_REFUND_INVALID')
assert.equal(Number((await one("select sum(amount_signed) n from public.win_admin_ledger where business_unit='EVENTS'")).n),13000)
assert.equal((await one("select count(*)::int n from public.win_admin_ledger where business_unit='EVENTS' and operation_type='EVENTO'")).n,3)
console.log('OK inscripciones, cupo, cobros parciales y mixtos, devolución, caja y Administración sin duplicados')
edition=await write('edition.update',{...base(),date:add(date,1),data:{...data,courts:['C4'],duration:120,organizer:'Otro responsable',teacherPay:10000}})
assert.equal(edition.state,'RESCHEDULED')
assert.equal((await one('select public.win_calendar_rows($1,$1) r',[date])).r.filter(r=>r.event).length,0)
assert.equal((await one('select public.win_calendar_rows($1,$1) r',[add(date,1)])).r.filter(r=>r.event).length,1)
assert.equal((await one('select public.win_calendar_rows($1,$1) r',[add(date,7)])).r.filter(r=>r.event).length,3)
await reject(()=>write('edition.update',{...base(),revision:1,date:add(date,1),data}),'STALE_REVISION')
edition=await write('edition.cancel',base())
assert.equal(edition.paid,13000)
assert.equal(edition.gross,0);assert.equal(edition.credit,13000)
assert.equal((await one('select public.win_calendar_rows($1,$1) r',[add(date,1)])).r.filter(r=>r.event).length,0)
await cal('create',{date,court:'C2',start:'20:00',duration:60,kind:'RESERVA',customerName:'Cliente prueba',phone:'1155550101',price:60000})
console.log('OK edición reprogramada y cancelada, libera sólo su franja y conserva dinero')
let s=await write('series.pause',{seriesId:series.id,revision:series.revision,effectiveDate:add(date,7)})
assert.equal((await api('list',{start:add(date,7),end:add(date,28)})).editions.length,0)
s=await write('series.resume',{seriesId:s.id,revision:s.revision,effectiveDate:add(date,7)})
assert.equal((await api('list',{start:add(date,7),end:add(date,28)})).editions.length,4)
s=await write('series.update',{seriesId:s.id,revision:s.revision,effectiveDate:add(date,7),data:{...data,start:'16:00',organizerPay:20000}})
assert.equal((await api('list',{start:add(date,7),end:add(date,7)})).editions[0].data.start,'16:00')
const historic=await write('open',{seriesId:s.id,sourceDate:date})
assert.equal(historic.data.organizerPay,10000)
s=await write('series.end',{seriesId:s.id,revision:s.revision,effectiveDate:add(date,7)})
await reject(()=>write('series.resume',{seriesId:s.id,revision:s.revision}),'EVENT_SERIES_ENDED')
console.log('OK pausa, reactivación, futuros horarios, histórico y finalización definitiva')
// Una edición realizada genera una sola actividad y tres ocupaciones, sin nuevos cobros.
const past=add(day,-7)
const actor=(await one("select id from win_auth.login_accounts where username='demo-reception'")).id
const pastSeries=(await one("insert into public.win_event_series(starts_on,weekly,template,created_by) values($1,false,$2::jsonb,$3) returning id",[past,JSON.stringify(data),actor])).id
let done=await write('open',{seriesId:pastSeries,sourceDate:past})
done=await write('register',{seriesId:pastSeries,sourceDate:past,revision:done.revision,customerName:'Asistente prueba',phone:'1155550155',amount:32000})
const cashBefore=Number((await one('select sum(amount_signed) n from public.win_cash_movements')).n)
done=await write('complete',{seriesId:pastSeries,sourceDate:past,revision:done.revision})
assert.equal(done.state,'DONE');assert.equal(done.net,-13000)
assert.equal((await one("select count(*)::int n from public.win_admin_activity where type='EVENTO'")).n,1)
assert.equal((await one("select count(*)::int n from public.win_admin_resources where type='EVENTO'")).n,3)
assert.equal(Number((await one('select sum(amount_signed) n from public.win_cash_movements')).n),cashBefore)
assert.equal((await one('select public.win_calendar_rows($1,$1) r',[past])).r.filter(r=>r.kind==='EVENTO').length,3)
console.log('OK realizado: una actividad económica, tres ocupaciones, cero cobros ficticios')
await reject(()=>api('list',{},'invalid'),'SESSION_INVALID')
await db.exec('set role anon')
await reject(()=>db.query('select * from public.win_event_registrations'),'permission denied')
await db.exec('reset role')
await db.exec(await readFile(new URL('../supabase/operations/events.sql',import.meta.url),'utf8'))
console.log('OK reaplicación SQL y permisos privados')
if(restore){
 await reject(async()=>db.exec(await readFile(restore,'utf8')),'EVENTS_RESTORE_REQUIRES_RECONCILIATION')
 await db.exec('rollback')
 assert.equal((await api('list',{start:date,end:add(date,28)})).series.some(s=>s.id===series.id),true)
}
await db.close()

import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
process.on('uncaughtException',e=>{console.error('ABONOS_FAILURE',e.message,e.code,e.where||'',e.stack?.split('\n').slice(0,5).join('\n'));process.exit(1)})
const source=path=>readFileSync(new URL('../supabase/'+path,import.meta.url),'utf8')
let db,pgClient
if(process.env.ABONOS_TEST_DATABASE_URL){
 const {Client}=await import('pg');pgClient=new Client({connectionString:process.env.ABONOS_TEST_DATABASE_URL});await pgClient.connect()
 db={query:(...args)=>pgClient.query(...args),exec:s=>pgClient.query(s),close:()=>pgClient.end()}
}else db=new PGlite({extensions:{btree_gist,pgcrypto}})
await initializeDemo(db,path=>source(path==='operations/abonos-desk.sql'?'migrations/20261201223941_win_abonos_desk.sql':path))
await db.exec(source('migrations/20261201225807_win_abono_interest_reactivation.sql'))
const admin='a'.repeat(64),rec='b'.repeat(64),bar='c'.repeat(64),uuid=()=>crypto.randomUUID()
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p={},token=rec)=>{
 const {name,params}=rpcFor(action,p,token),e=Object.entries(params)
 await db.exec('set role service_role')
 try{return await sql('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))}finally{await db.exec('reset role')}
}
const write=(a,p,t=rec)=>call('calendar.abonoDesk.'+a,{requestId:uuid(),...p},t)
const reject=(fn,code)=>assert.rejects(fn,e=>e.message.includes(code))
const today=await sql('select public.win_config_today_()::text v')
const add=(d,n)=>{const dt=new Date(d+'T12:00:00Z');dt.setUTCDate(dt.getUTCDate()+n);return dt.toISOString().slice(0,10)}
const future=add(today,14),weekday=(new Date(future+'T12:00:00Z').getUTCDay()+6)%7+1
const order={requestId:uuid(),kind:'RESERVA',date:future,start:'20:00',duration:90,court:'C2',customerName:'Titular fixture',phone:'11 5555 1020',price:100000,priceReason:'Acuerdo para prueba aislada'}
const booked=await call('calendar.abono.create',order)
const abonoId=booked.abonoId,customerId=booked.customerId
assert.ok(abonoId);assert.ok(customerId)
const counts=()=>sql(`select jsonb_build_object('customers',(select count(*) from win_customers),'series',(select count(*) from win_court_abonos),'bookings',(select count(*) from win_court_bookings),'cash',(select count(*) from win_cash_movements),'payments',(select count(*) from win_court_payments),'barCash',(select count(*) from win_bar_cash_movements),'ops',(select count(*) from win_ops_records)) v`)
const before=await counts()
await reject(()=>call('calendar.abonoDesk.list',{},bar),'NOT_AUTHORIZED')
await reject(()=>write('note.add',{abonoId,text:'No permitido'},bar),'NOT_AUTHORIZED')
await reject(()=>write('interest.add',{abonoId,customerId},bar),'NOT_AUTHORIZED')
await reject(()=>call('calendar.abonoDesk.list',{},'invalid'),'SESSION_INVALID')
let list=await call('calendar.abonoDesk.list')
assert.equal(list.rows.length,1);assert.equal(list.rows[0].weekday,weekday)
const req={requestId:uuid(),abonoId,text:'Prefiere pagar por transferencia',date:null}
await call('calendar.abonoDesk.note.add',req);await call('calendar.abonoDesk.note.add',req)
await reject(()=>call('calendar.abonoDesk.note.add',{...req,text:'Texto distinto'}),'REQUEST_ID_REUSED')
await write('note.add',{abonoId,text:'No viene; aviso recibido',date:future})
await reject(()=>write('note.add',{abonoId,text:'Fecha incorrecta',date:add(future,1)}),'ABONO_NOTE_DATE_INVALID')
let detail=await call('calendar.abonoDesk.detail',{abonoId})
assert.equal(detail.notes.length,2);assert.equal(detail.notes.find(n=>n.occurrence_date).occurrence_date,future)
assert.ok(detail.notes.every(n=>n.author==='Recepción demo'&&n.created_at&&n.abono_id===abonoId))
await reject(()=>db.query('update win_abono_notes set text=$1 where id=$2',['Cambio',detail.notes[0].id]),'ABONO_NOTE_IMMUTABLE')
assert.deepEqual(await counts(),before,'Notas y lecturas no crean clientes, reservas o dinero')
const waiting={requestId:uuid(),abonoId,customerId,note:'Interesado en este horario'}
await call('calendar.abonoDesk.interest.add',waiting);await call('calendar.abonoDesk.interest.add',waiting)
await reject(()=>write('interest.add',{abonoId,customerId}),'ABONO_INTEREST_EXISTS')
await reject(()=>write('interest.add',{abonoId,customerId:uuid()}),'ABONO_EXISTING_CUSTOMER_REQUIRED')
const another=await write('interest.add',{customerId,weekday,court:'C4',start:'18:00',duration:90})
assert.ok(another.id)
detail=await call('calendar.abonoDesk.detail',{abonoId})
assert.equal(detail.interests.length,1);assert.equal(detail.series.interestCount,1)
assert.equal(detail.interests[0].name,'Titular fixture');assert.equal(detail.interests[0].phone,booked.phone)
assert.deepEqual(await counts(),before,'La lista no duplica clientes, series, reservas ni movimientos')
const interested=detail.interests[0]
for(const status of ['CONTACTED','OFFERED','ACCEPTED','REJECTED','WITHDRAWN','PENDING'])await write('interest.status',{abonoId,id:interested.id,status,note:'Seguimiento de prueba'})
await write('interest.status',{abonoId,id:interested.id,status:'WITHDRAWN'})
const rejoined=await write('interest.add',{abonoId,customerId,note:'Nueva incorporación después del retiro'})
await reject(()=>write('interest.status',{abonoId,id:interested.id,status:'PENDING'}),'ABONO_INTEREST_EXISTS')
await write('interest.status',{abonoId,id:rejoined.id,status:'WITHDRAWN'})
await write('interest.status',{abonoId,id:interested.id,status:'PENDING'})
const fifo=(await call('calendar.abonoDesk.detail',{abonoId})).interests
assert.ok(Number(fifo[0].queue_order)<Number(fifo[1].queue_order))
const shift=(await call('ops.overview',{},admin)).shift.id
await call('calendar.pay',{requestId:uuid(),id:booked.id,shiftId:shift,transfer:100000},admin)
const withPayment=await counts(),paymentHash=await sql("select md5(string_agg(to_jsonb(p)::text,'' order by id)) v from win_court_payments p")
const absence={requestId:uuid(),id:booked.id,note:'Ausencia avisada'}
const skipped=await call('calendar.skip',absence);await call('calendar.skip',absence)
assert.ok(skipped.saved)
assert.equal((await sql('select to_jsonb(s) v from win_court_abonos s where id=$1',[abonoId])).ends_on,null)
assert.equal(await sql('select count(*)::int v from win_court_abono_skips where abono_id=$1',[abonoId]),1)
assert.equal((await counts()).cash,withPayment.cash);assert.equal((await counts()).payments,withPayment.payments)
assert.equal(await sql("select md5(string_agg(to_jsonb(p)::text,'' order by id)) v from win_court_payments p"),paymentHash)
let range=(await call('calendar.range',{start:future,end:add(future,7)})).rows
assert.equal(range.find(r=>r.abonoId===abonoId&&r.date===future).status,'CANCELLED')
const next=range.find(r=>r.abonoId===abonoId&&r.date===add(future,7))
assert.equal(next.status,'SCHEDULED');assert.equal(Number(next.paid),100000)
detail=await call('calendar.abonoDesk.detail',{abonoId})
assert.equal(detail.vacancies[0].free,true);assert.equal(detail.absences[0].reason,'Ausencia avisada');assert.equal(detail.series.nextDate,add(future,7))
assert.ok(detail.history.some(h=>h.action.includes('SKIP')))
const replacement={...order,requestId:uuid(),customerId,date:future,customerName:'Titular fixture'}
const saved=await call('calendar.create',replacement);await call('calendar.create',replacement)
assert.ok(saved.id)
detail=await call('calendar.abonoDesk.detail',{abonoId});assert.equal(detail.vacancies[0].free,false)
const paidDate=add(future,7)
await assert.rejects(()=>call('calendar.create',{...replacement,date:paidDate,requestId:uuid()}),error=>{
 assert.match(error.message,/\bCOURT_TAKEN\b/)
 const {source,kind,date,court,start,end}=JSON.parse(error.detail)
 assert.deepEqual({source,kind,date,court,start,end},{source:'BOOKING',kind:'ABONO',date:paidDate,court:'C2',start:'20:00',end:'21:30'})
 return true
})
assert.equal((await counts()).series,before.series)
assert.equal((await counts()).customers,before.customers)
assert.equal((await counts()).cash,withPayment.cash)
assert.equal((await counts()).payments,withPayment.payments)
assert.equal((await counts()).barCash,before.barCash)
assert.equal(await sql("select has_table_privilege('anon','win_abono_notes','SELECT') v"),false)
assert.equal(await sql("select has_function_privilege('authenticated','win_abono_desk_api(text,text,jsonb)','EXECUTE') v"),false)
assert.equal(await sql("select relrowsecurity v from pg_class where oid='public.win_abono_notes'::regclass"),true)
assert.ok((await call('calendar.abonoDesk.detail',{abonoId},admin)).notes.length===2)
if(pgClient){
 const {Client}=await import('pg');const second=new Client({connectionString:process.env.ABONOS_TEST_DATABASE_URL});await second.connect()
 try{
  const p={requestId:uuid(),abonoId,text:'Nota concurrente única'}
  const direct=c=>c.query('select public.win_abono_desk_api($1,$2,$3::jsonb) v',[rec,'note.add',JSON.stringify(p)]).then(r=>r.rows[0].v)
  const [left,right]=await Promise.all([direct(pgClient),direct(second)])
  assert.equal(left.id,right.id)
  assert.equal(await sql('select count(*)::int v from win_abono_notes where text=$1',[p.text]),1)
  const pa={requestId:uuid(),weekday,court:'C1',start:'18:00',duration:90,customerId}
  const pb={...pa,requestId:uuid()}
  const raced=await Promise.allSettled([pgClient.query('select public.win_abono_desk_api($1,$2,$3::jsonb)',[rec,'interest.add',JSON.stringify(pa)]),second.query('select public.win_abono_desk_api($1,$2,$3::jsonb)',[rec,'interest.add',JSON.stringify(pb)])])
  assert.equal(raced.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(raced.filter(x=>x.status==='rejected'&&x.reason.message.includes('ABONO_INTEREST_EXISTS')).length,1)
  console.log('PASS PostgreSQL 17 concurrente: una nota por requestId y una ficha activa de interés por cliente y turno.')
 }finally{await second.end()}
}
console.log('PASS agenda abonos: notas inmutables auditadas, clientes existentes, FIFO y estados, lista sin reservas, skip único con anticipo conservado, cancha libre sólo en esa fecha, recurrencia activa, ausencia y cobros intactos, permisos de Recepción/Administración y API sin acceso público.')
await db.close()

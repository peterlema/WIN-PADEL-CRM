import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
import {calendarError} from '../supabase/functions/win-api/calendar.ts'

process.on('uncaughtException',e=>{console.error(e.message,e.code,e.detail||'',e.where||'');process.exit(1)})
const source=p=>readFileSync(new URL('../supabase/'+p,import.meta.url),'utf8')
assert.equal(source('operations/abono-conflicts.sql'),source('migrations/20261205161450_win_abono_effective_conflicts.sql'))
const review='operations/reservation-conflict-review.sql'
assert.equal(source(review),source('migrations/20261205163121_win_reservation_conflict_review.sql'))
let db
if(process.env.ABONO_TEST_DATABASE_URL){
 const {Client}=await import('pg'),client=new Client({connectionString:process.env.ABONO_TEST_DATABASE_URL})
 await client.connect();db={query:(...a)=>client.query(...a),exec:s=>client.query(s),close:()=>client.end()}
}else db=new PGlite({extensions:{btree_gist,pgcrypto}})
const testedLayers=['operations/abono-conflicts.sql',review,'operations/abono-series-change.sql','operations/abono-waitlist-conversion.sql']
await initializeDemo(db,p=>testedLayers.includes(p)?'select 1;':source(p))
const uuid=()=>crypto.randomUUID(), token='b'.repeat(64)
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p)=>{
 const {name,params}=rpcFor('calendar.'+action,p,token),e=Object.entries(params)
 return sql('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))
}
let n=0
const create=(extra={},action='abono.create')=>call(action,{requestId:uuid(),kind:'RESERVA',date:'2026-12-04',court:'C2',start:'15:30',duration:90,customerName:'Titular prueba '+(++n),phone:'115550'+String(n).padStart(4,'0'),pricePolicy:'STANDARD',...extra})
const snapshot=()=>sql(`select jsonb_build_object('payments',(select jsonb_agg(to_jsonb(t)) from public.win_court_payments t),
 'cash',(select jsonb_agg(to_jsonb(t)) from public.win_cash_movements t),
 'bar',(select jsonb_agg(to_jsonb(t)) from public.win_bar_cash_movements t),
 'stock',(select jsonb_agg(to_jsonb(t)) from public.win_bar_stock_movements t)) v`)
const before=await snapshot()
const old=await create({date:'2026-12-11'})
await db.query("update public.win_court_abonos set ends_on='2026-12-10' where id=$1",[old.abonoId])
await db.query("update public.win_court_bookings set status='CANCELLED',cancelled_at=now(),cancelled_by=created_by,cancel_reason='Prueba' where id=$1",[old.id])
await assert.rejects(()=>create(),/ABONO_CONFLICT/)
console.log('PASS reproduce falso conflicto del 04/12 C2 15:30–17:00 antes del parche')
await db.exec(source('operations/abono-conflicts.sql'))
await db.exec(source('operations/abono-conflicts.sql'))
const current=await create()
assert.equal(current.date,'2026-12-04')
assert.equal(await sql('select ends_on::text v from public.win_court_abonos where id=$1',[old.abonoId]),'2026-12-10')
assert.equal(await sql('select status v from public.win_court_bookings where id=$1',[old.id]),'CANCELLED')
console.log('PASS caso reportado corregido; serie vacía e histórico cancelado conservados; parche idempotente')
const conflict=async(fn,date,court,start)=>{
 await assert.rejects(fn,e=>{
  assert.match(e.message,/ABONO_CONFLICT|COURT_TAKEN/)
  const d=JSON.parse(e.detail)
  assert.equal(d.date,date);assert.equal(d.court,court);assert.equal(d.start,start);assert.ok(d.name)
  const formatted=calendarError(e)
  assert.equal(formatted.status,409);assert.ok(formatted.message.includes(court));assert.ok(formatted.message.includes(date.split('-').reverse().join('/')));assert.ok(formatted.message.includes(start))
  assert.deepEqual(formatted.conflict,{...d,name:d.name.replace(/[\r\n\t]/g,' ').slice(0,120)})
  assert.deepEqual(calendarError({message:e.message,details:e.detail}),formatted)
  return true
 })
}
await conflict(()=>create(),'2026-12-04','C2','15:30')
await conflict(()=>create({date:'2026-12-11'}),'2026-12-11','C2','15:30')
await conflict(()=>create({},'create'),'2026-12-04','C2','15:30')
await create({start:'17:00'})
await create({start:'14:00'})
await create({court:'C1'})
await create({date:'2026-12-05'})
console.log('PASS superposición actual/futura bloqueada con detalle; límites contiguos, otras canchas y días permitidos')
const future=await create({court:'C3',date:'2027-01-01'})
await conflict(()=>create({court:'C3'}),'2027-01-01','C3','15:30')
await create({court:'C3',date:'2026-12-04'},'create')
await db.query("update public.win_court_abonos set ends_on='2027-01-08' where id=$1",[future.abonoId])
await create({court:'C3',date:'2027-01-15'})
console.log('PASS inicio futuro sigue protegido; reserva previa y recurrencia posterior al fin permitidas')
await create({court:'C4',date:'2027-02-12'},'create')
await conflict(()=>create({court:'C4'}),'2027-02-12','C4','15:30')
console.log('PASS reserva puntual distante bloquea el abono sin límite artificial de búsqueda')
// A finite series with one skipped date has no remaining occupancy.
await db.query("update public.win_court_abonos set ends_on='2026-12-04' where id=$1",[current.abonoId])
await db.query("insert into public.win_court_abono_skips(abono_id,skip_date,reason,created_by) select $1,'2026-12-04','Prueba',created_by from public.win_court_abonos where id=$1",[current.abonoId])
await db.query("update public.win_court_bookings set status='CANCELLED',cancelled_at=now(),cancelled_by=created_by,cancel_reason='Prueba' where id=$1",[current.id])
await create()
console.log('PASS serie finita salteada y ocurrencia cancelada liberan sólo la fecha correspondiente')
// A materialized occurrence replaces its virtual slot; the weekly series stays.
const moved=await create({court:'C1',date:'2027-03-05',start:'11:00'})
await db.query("update public.win_court_bookings set start_time='12:00',starts_at=public.win_courts_starts_at_(business_date,'12:00'),ends_at=public.win_courts_starts_at_(business_date,'13:30') where id=$1",[moved.id])
await create({court:'C1',date:'2027-03-05',start:'10:30',duration:90},'create')
await conflict(()=>create({court:'C1',date:'2027-03-05',start:'12:30',duration:60},'create'),'2027-03-05','C1','12:00')
await conflict(()=>create({court:'C1',date:'2027-03-12',start:'11:00'},'create'),'2027-03-12','C1','11:00')
await call('cancel',{requestId:uuid(),id:moved.id,note:'Cancelación de prueba'})
await create({court:'C1',date:'2027-03-05',start:'12:30',duration:60},'create')
console.log('PASS ocurrencia movida/cancelada libera su horario original y conserva la protección de la próxima semana')
// Inclusive bounds can overlap without containing a common weekly occurrence.
await db.query("insert into public.win_court_abonos(request_id,court,weekday,start_time,duration_min,customer_name,customer_whatsapp,expected_method,starts_on,ends_on,created_by) select $1,'C4',5,'09:00',60,'Serie sin viernes','1155508887','TRANSFER','2027-04-03','2027-04-08',id from win_auth.login_accounts where username='demo-reception'",[uuid()])
await create({court:'C4',date:'2027-04-02',start:'09:00',duration:60})
console.log('PASS intervalo finito sin ocurrencias semanales efectivas no bloquea')
await db.query("insert into public.win_fixed_classes(id,starts_on,template,created_by) select $1,'2027-05-07',jsonb_build_object('court','C3','start','09:00','duration',60,'name','Clase de prueba','teacherId',(select id from public.win_coaches limit 1)),id from win_auth.login_accounts where username='demo-reception'",[uuid()])
await conflict(()=>create({court:'C3',date:'2027-04-30',start:'09:00',duration:60}),'2027-05-07','C3','09:00')
console.log('PASS conflicto con clase fija identificada por fecha/cancha/horario sin modificar Academia')
const classDate='2027-07-02'
const classSeries=uuid()
await db.query(`insert into public.win_fixed_classes(id,starts_on,ends_on,template,created_by)
 select $1,$2::date,$2::date,jsonb_build_object('court','C3','start','10:30','duration',60,'name','Clase cancelada de prueba'),id
 from win_auth.login_accounts where username='demo-reception'`,[classSeries,classDate])
await db.query(`insert into public.win_court_bookings(request_id,court,business_date,start_time,duration_min,starts_at,ends_at,
 kind,holder,status,created_by,cancelled_by,cancelled_at,cancel_reason,lesson)
 select $1,'C3',$2::date,'10:30',60,public.win_courts_starts_at_($2::date,'10:30'),public.win_courts_starts_at_($2::date,'11:30'),
 'CLASE','Clase cancelada de prueba','CANCELLED',id,id,now(),'Prueba',
 jsonb_build_object('fixedSeriesId',$3::uuid,'fixedSeriesDate',$2::date)
 from win_auth.login_accounts where username='demo-reception'`,[uuid(),classDate,classSeries])
const finiteAbono=()=>db.query(`insert into public.win_court_abonos(request_id,court,weekday,start_time,duration_min,customer_name,customer_whatsapp,expected_method,starts_on,ends_on,created_by)
 select $1,'C3',5,'10:30',60,'Serie luego de cancelar clase','1155509887','TRANSFER',$2::date,$2::date,id from win_auth.login_accounts where username='demo-reception'`,[uuid(),classDate])
await assert.rejects(finiteAbono,/COURT_TAKEN/)
const weekly=await create({court:'C2',date:'2027-07-09',start:'20:00',duration:60})
const moveToNext={requestId:uuid(),id:weekly.id,revision:weekly.revision,date:'2027-07-16',court:weekly.court,start:weekly.start,scope:'occurrence',from:{date:weekly.date,court:weekly.court,start:weekly.start}}
await assert.rejects(()=>call('move',moveToNext),e=>e.message.includes('ABONO_CONFLICT')&&!e.detail)
await db.exec(source(review))
await finiteAbono()
await conflict(()=>call('move',moveToNext),'2027-07-16','C2','20:00')
await assert.rejects(()=>call('move',{...moveToNext,court:'C1'}),e=>{
 const failure=calendarError({message:e.message,details:e.detail})
 return failure.code==='ABONO_OCCURRENCE_EXISTS'&&failure.conflict?.court==='C2'
})
assert.equal(await sql("select to_char(start_time,'HH24:MI') v from public.win_court_bookings where id=$1",[weekly.id]),'20:00')
console.log('PASS clase cancelada libera el abono finito; mover contra la propia semana siguiente identifica el conflicto')
const retry={requestId:uuid(),kind:'RESERVA',date:'2027-06-04',court:'C4',start:'13:00',duration:60,customerName:'Titular reintento',phone:'1155508999',pricePolicy:'STANDARD'}
const saved=await call('abono.create',retry)
assert.deepEqual(await call('abono.create',retry),saved)
assert.equal(Number(await sql('select count(*) v from public.win_court_abonos where request_id=$1',[retry.requestId])),1)
await assert.rejects(()=>call('abono.create',{...retry,start:'14:00'}),/REQUEST_ID_REUSED/)
console.log('PASS reintento idempotente y rechazo de solicitud reutilizada con otros datos')
// Direct database writes are protected as well as the API.
await assert.rejects(()=>db.query("insert into public.win_court_abonos(request_id,court,weekday,start_time,duration_min,customer_name,customer_whatsapp,expected_method,starts_on,created_by) select $1,'C4',5,'15:30',90,'Serie directa','1155508888','TRANSFER','2026-12-04',id from win_auth.login_accounts where username='demo-reception'",[uuid()]),/ABONO_CONFLICT/)
assert.deepEqual(await snapshot(),before)
assert.equal(await sql("select has_function_privilege('anon','public.win_calendar_slot_conflict_(text,date,date,integer,time,integer,uuid,uuid)','execute') v"),false)
assert.equal(await sql("select has_function_privilege('authenticated','public.win_calendar_slot_conflict_(text,date,date,integer,time,integer,uuid,uuid)','execute') v"),false)
assert.equal(calendarError({message:'ABONO_CONFLICT',details:'invalid'}).code,'ABONO_CONFLICT')
assert.equal(calendarError({message:'ABONO_CONFLICT',details:'{"date":"oops"}'}).status,409)
await db.close()
console.log('PASS API y trigger protegidos; pagos, caja, Bar y stock intactos; función interna sin acceso público')

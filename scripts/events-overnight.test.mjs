import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {eventSchedule} from '../src/eventSchedule.js'
process.on('uncaughtException',e=>{console.error('OVERNIGHT_FAILURE',e.message,e.code,e.where||'');process.exit(1)})
let db
if(process.env.EVENTS_TEST_DATABASE_URL){
 const url=new URL(process.env.EVENTS_TEST_DATABASE_URL);assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
 const {Client}=await import('pg'),client=new Client({connectionString:url.toString()});await client.connect()
 db={query:(...a)=>client.query(...a),exec:s=>client.query(s),close:()=>client.end()}
}else db=new PGlite({extensions:{btree_gist,pgcrypto}})
const source=p=>readFile(new URL('../supabase/'+p,import.meta.url),'utf8')
await initializeDemo(db,source)
const one=async(s,p=[])=>(await db.query(s,p)).rows[0]
const scalar=async(s,p=[])=>(await one(s,p)).v
const uuid=()=>crypto.randomUUID(),rec='b'.repeat(64)
const call=async(group,action,p={})=>{await db.exec('set role service_role');try{return await scalar(`select public.${group==='events'?'win_events_api':'win_calendar_api'}($1,$2,$3::jsonb) v`,[rec,action,JSON.stringify(p)])}finally{await db.exec('reset role')}}
const ev=(action,p={})=>call('events',action,{requestId:uuid(),...p})
const cal=(action,p={})=>call('calendar',action,{requestId:uuid(),...(p.kind==='RESERVA'?{pricePolicy:'SPECIAL',priceReason:'Tarifa acordada para prueba nocturna'}:{}),...p})
const date=await scalar("select (public.win_config_today_()+7)::text v"),add=(d,n)=>{const t=new Date(d+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)}
const data={name:'Cancha Abierta nocturna',type:'OPEN_COURT',start:'21:30',duration:210,courts:['C1','C2'],capacity:16,organizer:'Organizador prueba',teachers:[],price:32000,teacherPay:10000,organizerPay:10000,otherCosts:5000,note:''}
const rows=async(d1,d2=d1)=>(await scalar('select public.win_calendar_rows($1,$2) v',[d1,d2])).filter(r=>r.event)
const money=()=>scalar("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_event_payments x),'receipts',(select jsonb_agg(to_jsonb(x) order by movement_id,reference) from win_ops_receipts x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x),'bar',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_cash_movements x)) v")
await db.exec("update win_settings set value=1800 where key='GRID_CLOSE_MIN'")
const mismatches=await scalar(`with cases as(
 select a::time s,b::time t,x duration,y other_duration,off d
 from unnest(array['06:00','21:30','23:30','00:30']) a cross join unnest(array['06:00','21:30','23:30','00:30']) b
 cross join unnest(array[30,180,480,720]) x cross join unnest(array[30,180,480,720]) y cross join generate_series(-1,1) off
) select count(*)::int v from cases where public.win_events_rule_overlap(date '2026-12-07',date '2026-12-21',1,s,duration,date '2026-12-07'+d,date '2026-12-21'+d,extract(isodow from date '2026-12-07'+d)::int,t,other_duration)
 is distinct from exists(select 1 from generate_series(date '2026-12-07',date '2026-12-21',interval '7 days') a cross join generate_series(date '2026-12-07'+d,date '2026-12-21'+d,interval '7 days') b
 where tstzrange(public.win_courts_starts_at_(a::date,s),public.win_courts_starts_at_(a::date,s)+make_interval(mins=>duration),'[)')&&tstzrange(public.win_courts_starts_at_(b::date,t),public.win_courts_starts_at_(b::date,t)+make_interval(mins=>other_duration),'[)'))`)
assert.equal(mismatches,0,'768 cruces semanales coinciden con intervalos reales')
const before=await money()
const series=await ev('create',{date,weekly:true,data})
assert.equal(series.ends_on,null)
let a=await rows(date),b=await rows(add(date,1))
assert.equal(a.length,2);assert.equal(b.length,2)
assert.ok(a.every(r=>r.start==='21:30'&&r.end==='24:00'&&r.duration===150&&r.gridStartMinute===1290&&r.gridEndMinute===1440))
assert.ok(b.every(r=>r.start==='00:00'&&r.end==='01:00'&&r.duration===60&&r.gridStartMinute===0&&r.gridEndMinute===60&&r.continuation&&r.businessDate===date&&r.sourceDate===date))
assert.equal(new Set([...a,...b].map(r=>r.id)).size,4)
assert.equal(await scalar('select count(*)::int v from win_event_editions'),0,'Consultar ambos días no materializa ediciones')
assert.equal((await rows(add(date,700),add(date,701))).length,4,'La recurrencia no termina por horizonte artificial')
await assert.rejects(()=>cal('create',{date,court:'C1',start:'00:30',duration:60,kind:'RESERVA',customerName:'Reserva madrugada',phone:'1155577001',price:20000}),/EVENT_CONFLICT/)
const coach=await scalar('select id v from win_coaches where active order by name limit 1')
await assert.rejects(()=>cal('create',{date,court:'C2',start:'00:00',duration:60,kind:'CLASE',teacherId:coach,lesson:{participants:2,classKind:'TRADICIONAL'}}),/EVENT_CONFLICT/)
await assert.rejects(()=>cal('abono.create',{date,court:'C1',start:'00:30',duration:60,kind:'RESERVA',customerName:'Abono madrugada',phone:'1155577002',price:20000}),/EVENT_CONFLICT/)
await assert.rejects(()=>cal('class.series.create',{date,kind:'CLASE',court:'C2',start:'00:30',duration:60,teacherId:coach,lesson:{participants:2,classKind:'TRADICIONAL'},participants:[]}),/EVENT_CONFLICT/)
// Endpoints touch without overlap, at 01:00 on the original commercial day.
await cal('create',{date,court:'C1',start:'01:00',duration:60,kind:'RESERVA',customerName:'Reserva al terminar',phone:'1155577003',price:20000})
// Reverse direction: previously stored early-morning occupancy rejects the event.
await cal('create',{date,court:'C3',start:'00:00',duration:60,kind:'RESERVA',customerName:'Reserva previa madrugada',phone:'1155577004',price:20000})
await assert.rejects(()=>ev('create',{date,weekly:false,data:{...data,courts:['C3'],duration:180}}),/EVENT_CONFLICT/)
await assert.rejects(()=>ev('create',{date,weekly:false,data:{...data,courts:['C2'],start:'23:30',duration:120}}),/EVENT_CONFLICT/)
assert.deepEqual(await money(),before)
let edition=await ev('open',{seriesId:series.id,sourceDate:date})
const base=()=>({seriesId:series.id,sourceDate:date,revision:edition.revision})
edition=await ev('register',{...base(),customerName:'Participante nocturno',phone:'1155577010',state:'CONFIRMED',amount:32000,note:''})
const shift=await scalar("select id v from win_cash_shifts where status='OPEN'")
const pay={requestId:uuid(),...base(),registrationId:edition.registrations[0].id,shiftId:shift,cash:12000,transfer:10000}
edition=await ev('pay',pay);assert.equal(edition.paid,22000)
assert.deepEqual(await ev('pay',pay),edition)
const paid=await money()
await rows(date,add(date,1));await ev('open',{seriesId:series.id,sourceDate:date})
assert.deepEqual(await money(),paid,'Las dos ocupaciones no duplican dinero ni participantes')
assert.equal(await scalar('select count(*)::int v from win_event_editions where series_id=$1',[series.id]),1)
assert.equal(await scalar('select count(*)::int v from win_event_registrations where edition_id=$1',[edition.id]),1)
assert.equal(Number(await scalar("select sum(amount_signed) v from win_admin_ledger where business_unit='EVENTS' and activity_date=$1",[date])),22000)
assert.equal(Number(await scalar("select coalesce(sum(amount_signed),0) v from win_admin_ledger where business_unit='EVENTS' and activity_date=$1",[add(date,1)])),0)
edition=await ev('edition.update',{...base(),date:add(date,2),data:{...data,duration:180,courts:['C4']}})
assert.equal((await rows(date,add(date,1))).length,0)
assert.equal((await rows(add(date,2),add(date,3))).length,2)
assert.equal((await rows(add(date,3)))[0].end,'00:30')
assert.deepEqual(await money(),paid)
edition=await ev('edition.cancel',base())
assert.equal((await rows(add(date,2),add(date,3))).length,0)
assert.equal(edition.credit,22000)
edition=await ev('refund',{...base(),registrationId:edition.registrations[0].id,shiftId:shift,cash:12000,transfer:10000,note:'Devolución por cancelación nocturna'})
assert.equal(edition.paid,0)
assert.equal(Number(await scalar("select sum(amount_signed) v from win_admin_ledger where business_unit='EVENTS'",[])),0)
assert.equal((await rows(add(date,7),add(date,8))).length,4,'La cancelación puntual conserva próximas ediciones')
const yearEnd=String(Number(date.slice(0,4))+1)+'-12-31'
const year=await ev('create',{date:yearEnd,weekly:false,data:{...data,courts:['C3'],duration:180}})
assert.equal((await rows(add(yearEnd,1))).find(r=>r.seriesId===year.id).end,'00:30')
const completedSeries=await ev('create',{date:add(date,14),weekly:false,data:{...data,courts:['C4']}})
let completed=await ev('open',{seriesId:completedSeries.id,sourceDate:add(date,14)})
completed=await ev('edition.update',{seriesId:completedSeries.id,sourceDate:add(date,14),revision:completed.revision,date:add(date,-8),data:{...data,courts:['C4']}})
const noFakeCash=await money()
completed=await ev('complete',{seriesId:completedSeries.id,sourceDate:add(date,14),revision:completed.revision})
assert.equal(completed.state,'DONE');assert.deepEqual(await money(),noFakeCash)
assert.equal(await scalar('select count(*)::int v from win_ops_records where id=$1 and activity_date=$2 and duration_min=210',[completed.operation_id,add(date,-8)]),1)
assert.equal(await scalar('select count(*)::int v from win_ops_resources where operation_id=$1',[completed.operation_id]),1)
assert.equal((await rows(add(date,-8),add(date,-7))).filter(r=>r.seriesId===completedSeries.id).length,2)
const snapshot=await money();await db.exec(await source('operations/events-overnight.sql'));assert.deepEqual(await money(),snapshot,'Instalación repetible sin filas financieras')
assert.match(eventSchedule(date,'21:30',210),/21:30–01:00.*día siguiente/)
assert.match(eventSchedule(date,'21:30',180),/21:30–00:30/)
for(const role of ['anon','authenticated'])assert.equal(await scalar("select has_function_privilege($1,'win_events_calendar_rows(date,date)','execute') v",[role]),false)
console.log('PASS eventos 21:30–00:30/01:00, dos días/canchas y semana indefinida, disponibilidad bidireccional, extremos, edición única, cobros mixtos/idempotentes, origen comercial, reprogramación, cancelación, devolución, auditoría y datos intactos')
await db.close()

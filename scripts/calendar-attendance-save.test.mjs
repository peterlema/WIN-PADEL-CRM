import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
process.on('uncaughtException',e=>{console.error('ATTENDANCE_FAILURE',e.message,e.code,e.where||'',e.stack?.split('\n').slice(0,5).join('\n'));process.exit(1)})
const source=path=>readFileSync(new URL('../supabase/'+path,import.meta.url),'utf8')
let db,pgClient
if(process.env.ATTENDANCE_TEST_DATABASE_URL){
 const {Client}=await import('pg');pgClient=new Client({connectionString:process.env.ATTENDANCE_TEST_DATABASE_URL});await pgClient.connect()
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


await db.exec(source('operations/calendar-attendance-save.sql'))
const day=await sql("select (public.win_config_today_()-1)::text v"),teacher=await sql("select id v from win_coaches where active order by name limit 1")
const shift=(await call('calendar.collection.context')).shift.id
const money=()=>sql("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x),'shifts',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_shifts x),'allocations',(select jsonb_agg(to_jsonb(x) order by settlement_id,activity_date) from win_ops_allocations x),'bar',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_cash_movements x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x)) v")
let b=await call('calendar.create',{requestId:uuid(),kind:'CLASE',date:day,court:'C4',start:'10:00',duration:60,teacherId:teacher,lesson:{participants:2,classKind:'TRADICIONAL'}})
const original=await money()
const save=(b,status,requestId=uuid(),token=rec)=>call('calendar.attendance.save',{requestId,id:b.id,revision:b.revision,status},token)
await assert.rejects(()=>save(b,'PERFORMED',uuid(),bar),/NOT_AUTHORIZED/)
await assert.rejects(()=>save(b,'OTHER'),/ATTENDANCE_INVALID/)
const pendingRevision=b.revision,req=uuid()
b=await save(b,'PERFORMED',req);assert.equal(b.status,'PERFORMED')
assert.deepEqual(await call('calendar.attendance.save',{requestId:req,id:b.id,revision:pendingRevision,status:'PERFORMED'}),b)
assert.equal((await call('calendar.request',{requestId:req})).found,true)
await assert.rejects(()=>save({...b,revision:pendingRevision},'SCHEDULED'),/STALE_REVISION/)
assert.deepEqual(await money(),original)
// A teacher receipt remains exactly as recorded when an erroneous activity mark is undone.
await call('ops.save',{requestId:uuid(),shiftId:shift,type:'RENDICION',teacherId:teacher,cash:10000,transfer:0,allocations:[{date:day,amount:10000}],note:'Cobro real de fixture aislada'})
const settled=await money()
b=await save(b,'SCHEDULED');assert.equal(b.status,'SCHEDULED')
assert.deepEqual(await money(),settled)
assert.equal(await sql("select count(*)::int v from win_ops_records where booking_id=$1 and status='ACTIVE' and played",[b.id]),0)
assert.equal(await sql("select count(*)::int v from win_ops_records where booking_id=$1 and status='VOID'",[b.id]),1)
b=await save(b,'PERFORMED');assert.equal(b.status,'PERFORMED')
assert.equal(await sql("select count(*)::int v from win_ops_records where booking_id=$1 and status='ACTIVE' and played",[b.id]),1)
assert.deepEqual(await money(),settled)
const history=(await call('calendar.audit',{id:b.id})).rows.filter(a=>a.action==='CALENDAR_ATTENDANCE_SAVE')
assert.equal(history.length,3)
assert.ok(history.every(a=>a.author==='Recepción demo'&&a.occurred_at&&a.detail.before&&a.detail.after&&a.detail.financialWrites===false))
await db.query("update win_ops_records set cash=1 where booking_id=$1 and status='ACTIVE'",[b.id])
await assert.rejects(()=>save(b,'SCHEDULED'),/ACTIVITY_FINANCIAL_REVIEW/)
assert.equal((await call('calendar.range',{start:day,end:day})).rows.find(r=>r.id===b.id).status,'PERFORMED')
await db.query("update win_ops_records set cash=0 where booking_id=$1 and status='ACTIVE'",[b.id])
let reservation=await call('calendar.create',{requestId:uuid(),kind:'RESERVA',date:day,court:'C2',start:'12:00',duration:90,customerName:'Reserva fixture',phone:'1155577777',pricePolicy:'STANDARD'})
reservation=await call('calendar.pay',{requestId:uuid(),id:reservation.id,shiftId:shift,cash:0,transfer:10000})
const paid=await money()
reservation=await save(reservation,'PERFORMED');reservation=await save(reservation,'SCHEDULED')
assert.equal(Number(reservation.paid),10000);assert.deepEqual(await money(),paid)
const future=await call('calendar.create',{requestId:uuid(),kind:'CLASE',date:await sql("select (public.win_config_today_()+1)::text v"),court:'C4',start:'10:00',duration:60,teacherId:teacher,lesson:{participants:2,classKind:'TRADICIONAL'}})
await assert.rejects(()=>save(future,'PERFORMED'),/ACTIVITY_NOT_FINISHED/)
for(const role of ['anon','authenticated'])assert.equal(await sql("select has_function_privilege($1,'public.win_calendar_attendance_save(text,jsonb)','execute') v",[role]),false)
console.log('PASS guardar/desmarcar/reconfirmar con Recepción; requestId y recuperación; revisión obsoleta; auditoría antes/después; una actividad activa; cobros y rendición intactos; futuros y asiento financiero protegido; API privada.')
await db.close()

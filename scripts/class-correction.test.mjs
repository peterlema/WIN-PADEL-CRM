import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
process.on('uncaughtException',e=>{console.error('CLASS_CORRECTION_FAILURE',e.message,e.code,e.where||'',e.stack?.split('\n').slice(0,5).join('\n'));process.exit(1)})
const source=path=>readFileSync(new URL('../supabase/'+path,import.meta.url),'utf8')
let db,pgClient
if(process.env.CLASS_CORRECTION_TEST_DATABASE_URL){
 const {Client}=await import('pg');pgClient=new Client({connectionString:process.env.CLASS_CORRECTION_TEST_DATABASE_URL});await pgClient.connect()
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


await db.exec(source('operations/class-correction.sql')) // repeatable without data changes
const day=await sql("select (public.win_config_today_()-1)::text v"),teacher=await sql("select id v from win_coaches where active order by name limit 1")
const shift=(await call('calendar.collection.context')).shift.id
const finances=()=>sql("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x),'shifts',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_shifts x),'allocations',(select jsonb_agg(to_jsonb(x) order by settlement_id,activity_date) from win_ops_allocations x),'bar',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_cash_movements x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x)) v")
let b=await call('calendar.create',{requestId:uuid(),kind:'CLASE',date:day,court:'C4',start:'10:00',duration:60,teacherId:teacher,lesson:{participants:2,classKind:'TRADICIONAL'}})
b=await call('calendar.confirm',{requestId:uuid(),id:b.id})
const op=b.operationId
let r=await call('ops.class.get',{operationId:op})
const due=Number(r.economics.winNet)
const quoted=await call('ops.class.quote',{operationId:op,revision:r.revision,lesson:{...r.lesson,participants:4}})
assert.ok(Number(quoted.winNet)>due)
assert.equal(Number((await call('ops.class.get',{operationId:op})).economics.winNet),due,'Previsualizar no guarda cambios')
await call('ops.save',{requestId:uuid(),shiftId:shift,type:'RENDICION',teacherId:teacher,cash:due,transfer:0,allocations:[{date:day,amount:due}],note:'Rendición real fixture aislada'})
// Close the original shift and change its owner: permission must depend on Reception role, not author/shift ownership.
await call('ops.control',{requestId:uuid(),action:'close',shiftId:shift,cash:50000+due,transfer:0,count:0},admin)
await db.query("update win_ops_records set actor_id=(select id from win_auth.login_accounts where username='demo-admin') where id=$1",[op])
r=await call('ops.class.get',{operationId:op})
const settled=await finances()
const payload={requestId:uuid(),operationId:op,revision:r.revision,reason:'Corrección de alumnos asistentes',lesson:{...r.lesson,participants:4,exception:false}}
let result=await call('ops.class.correct',payload)
assert.equal(result.saved,true)
assert.ok(Number(result.balance.balance)>0,'Aumento deja deuda pendiente')
assert.deepEqual(await call('ops.class.correct',payload),result,'Reintento idempotente')
await assert.rejects(()=>call('ops.class.correct',{...payload,reason:'Otro motivo'}),/REQUEST_ID_REUSED/)
await assert.rejects(()=>call('ops.class.correct',{...payload,requestId:uuid()}),/STALE_REVISION/)
assert.deepEqual(await finances(),settled,'Corrección no reabre caja ni toca cobros, imputaciones, Bar o stock')
assert.equal(await sql("select count(*)::int v from win_ops_records where booking_id=$1 and status='ACTIVE'",[b.id]),1)
let changed=(await call('calendar.range',{start:day,end:day})).rows.find(x=>x.id===b.id)
assert.equal(changed.lesson.participants,4)
r=await call('ops.class.get',{operationId:op})
result=await call('ops.class.correct',{...payload,requestId:uuid(),revision:r.revision,lesson:{...r.lesson,participants:1,exception:false}})
assert.ok(Number(result.balance.balance)<0,'Reducción deja saldo neto a favor')
assert.ok(Number(result.balance.days.find(x=>x.date===day).pending)<0,'La jornada conserva la imputación real y muestra diferencia a favor')
assert.deepEqual(await finances(),settled)
// Calendar remains the full schedule editor for past classes with a closed original shift.
changed=(await call('calendar.range',{start:day,end:day})).rows.find(x=>x.id===b.id)
changed=await call('calendar.update',{...changed,requestId:uuid(),court:'C3',start:'11:00',correctionReason:'Corregir horario anterior',name:changed.name})
assert.equal(changed.start,'11:00');assert.equal(changed.court,'C3')
assert.deepEqual(await finances(),settled)
// An old class without a Calendar booking is edited in place: no conversion or replacement operation.
await db.query('update win_ops_records set booking_id=null where id=$1',[op])
await db.query('delete from win_court_bookings where id=$1',[b.id])
r=await call('ops.class.get',{operationId:op})
const beforeLegacy=await finances()
result=await call('ops.class.correct',{...payload,requestId:uuid(),revision:r.revision,lesson:{...r.lesson,participants:3,exception:true,gross:90000,teacherPay:36000}})
assert.equal(Number(await sql('select win_net v from win_ops_records where id=$1',[op])),54000)
assert.deepEqual(await finances(),beforeLegacy)
assert.equal(await sql('select booking_id is null v from win_ops_records where id=$1',[op]),true)
const history=(await call('ops.teacher.history',{teacherId:teacher,start:day,end:day})).classes
assert.equal(history.find(x=>x.id===op).participants,3)
r=await call('ops.class.get',{operationId:op})
for(const token of [bar,'invalid-session'])await assert.rejects(()=>call('ops.class.correct',{...payload,requestId:uuid(),revision:r.revision},token),/NOT_AUTHORIZED|SESSION_INVALID/)
await assert.rejects(()=>call('ops.class.correct',{...payload,requestId:uuid(),revision:r.revision,reason:''}),/REASON_REQUIRED/)
await assert.rejects(()=>call('ops.class.correct',{...payload,requestId:uuid(),revision:r.revision,lesson:{participants:0}}),/PARTICIPANTS_REQUIRED/)
await assert.rejects(()=>call('ops.class.correct',{...payload,requestId:uuid(),revision:r.revision,lesson:{exception:true,gross:-1,teacherPay:0}}),/AMOUNT_INVALID/)
for(const role of ['anon','authenticated'])assert.equal(await sql("select has_function_privilege($1,'public.win_class_correction(text,text,jsonb)','execute') v",[role]),false)
const audits=await sql("select jsonb_agg(detail) v from win_cash_audit where action='CLASS_CORRECTION' and entity_id=$1",[op])
assert.equal(audits.length,3)
assert.ok(audits.every(a=>a.before&&a.after&&a.reason&&a.balanceBefore&&a.balanceAfter&&a.financialWrites===false))
console.log('PASS Recepción corrige clases de otro empleado con caja cerrada y rendición completa; deuda/saldo a favor, calendario e historial actualizados, legado en el mismo registro, auditoría, concurrencia, reintentos, permisos, dinero e inventario intactos')
await db.close()

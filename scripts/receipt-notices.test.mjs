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
for(const file of [...demoSchema,'operations/manual-mode.sql','operations/reception-parity.sql','operations/calendar-past.sql','operations/fixed-classes.sql'])assert.ok(bundled.includes('../../supabase/'+file),'Falta empaquetar '+file)
let db
if(process.env.RECEIPT_TEST_DATABASE_URL){const {Client}=await import('pg');const client=new Client({connectionString:process.env.RECEIPT_TEST_DATABASE_URL});await client.connect();db={query:(...a)=>client.query(...a),exec:s=>client.query(s),close:()=>client.end()}}else db=new PGlite({extensions:{btree_gist,pgcrypto}})
await initializeDemo(db,source)

const uuid=()=>crypto.randomUUID(),admin='a'.repeat(64),rec='b'.repeat(64),bar='c'.repeat(64)
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p={},token=admin)=>{
 const {name,params}=rpcFor(action,p,token),e=Object.entries(params)
 return sql('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))
}
// Reproduce v0.26.4 using the old mark function before the new migration.
const day=(await call('ops.overview',{},rec)).shift.business_date,shift=(await call('calendar.collection.context',{},rec)).shift.id
const date=await sql("select ($1::date+7)::text v",[day])
let b=await call('calendar.create',{requestId:uuid(),kind:'RESERVA',date,court:'C4',start:'08:00',duration:90,customerName:'Cliente comprobante',phone:'1155501234',pricePolicy:'STANDARD'},rec)
for(const transfer of [20000,10000,5000])b=await call('calendar.pay',{requestId:uuid(),id:b.id,shiftId:shift,cash:0,transfer},rec)
const receipts=b.payments.map(p=>p.receipt).filter(Boolean),[sentRow,pendingRow,legacyRow]=receipts
const markSource=source('operations/receipt-sharing.sql')
await db.exec(markSource.slice(markSource.indexOf('create or replace function public.win_receipt_mark'),markSource.indexOf('revoke all on function public.win_receipt_state')))
// The old source resets to raw cash movements; restore the effective ledger as in production.
await db.exec("do $$ declare d text;begin select pg_get_functiondef('win_receipt_state(uuid)'::regprocedure) into d;execute replace(d,'from public.win_cash_movements m','from public.win_ops_ledger m');end $$")
await call('calendar.receipt.set',{requestId:uuid(),movementId:sentRow.movementId,sent:true,revision:0},rec)
await call('calendar.receipt.set',{requestId:uuid(),movementId:pendingRow.movementId,sent:false,revision:0},rec)
// Restore only the old receipt branch to reproduce the second legacy write path.
let oldControl=await sql("select pg_get_functiondef('win_ops_control(text,jsonb)'::regprocedure) v")
const receiptBranch=/elsif action_='receipt' then[\s\S]*?(?=elsif action_='review')/
await db.exec(oldControl.replace(receiptBranch,source('calendar/integration.sql').match(receiptBranch)[0]))
// Legacy confirmation has an actual OPS_RECEIPT audit and verified reference.
await call('ops.control',{requestId:uuid(),operation:'receipt',id:legacyRow.movementId,note:'Referencia histórica enviada'},rec)
const partial=await call('ops.save',{requestId:uuid(),shiftId:shift,type:'OTRO',date:day,cash:0,transfer:5000,note:'Referencia parcial que no acredita envío completo',receipts:[{reference:'Referencia parcial',amount:1000}]},rec)
const partialMid=await sql("select id v from win_cash_movements where reference_type='OPERATION' and reference_id=$1 and payment_method='TRANSFER'",[partial.id])
assert.equal(await sql("select resolved_at is null v from win_ops_notices where source_type='RECEIPT' and source_id=$1",[sentRow.movementId]),true)
const finance=()=>sql("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x),'ops',(select jsonb_agg(to_jsonb(x) order by id) from win_ops_records x),'ledger',(select jsonb_agg(to_jsonb(x) order by id) from win_ops_ledger x),'shifts',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_shifts x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x),'references',(select jsonb_agg(to_jsonb(x) order by movement_id,reference) from win_ops_receipts x)) v")
const before=await finance()
await db.exec(source('operations/receipt-notices.sql'))
let overview=await call('ops.overview',{},rec)
let notice=overview.notices.find(n=>n.sourceId===sentRow.movementId)
assert.ok(notice.resolvedAt)
assert.equal(notice.receiptContext.customer,'Cliente comprobante')
assert.equal(notice.receiptContext.court,'C4');assert.equal(notice.receiptContext.start,'08:00');assert.equal(notice.receiptContext.date,date)
assert.equal(Number(notice.receiptContext.amount),20000)
assert.equal(notice.receiptContext.receipt.sent,true)
const get=mid=>sql('select public.win_receipt_state($1) v',[mid])
assert.equal((await get(legacyRow.movementId)).sent,true)
assert.equal((await get(legacyRow.movementId)).markedBy,'Recepción demo')
assert.equal((await get(pendingRow.movementId)).sent,false)
assert.equal((await get(partialMid)).sent,false,'Una referencia parcial no prueba envío')
assert.equal(overview.notices.find(n=>n.sourceId===partialMid).resolvedAt,null)
assert.equal(overview.notices.find(n=>n.sourceId===pendingRow.movementId).resolvedAt,null)
assert.deepEqual(await finance(),before,'Conciliación histórica conserva filas financieras y referencias exactas')
const auditCount=await sql('select count(*)::int v from win_cash_audit')
await db.exec(source('operations/receipt-notices.sql'))
assert.equal(await sql('select count(*)::int v from win_cash_audit'),auditCount,'Reaplicar no duplica auditoría')
await db.exec('set role service_role')
const pending=await get(pendingRow.movementId),payload={requestId:uuid(),movementId:pending.movementId,sent:true,revision:pending.revision}
const marked=await call('calendar.receipt.set',payload,rec)
assert.ok(marked.markedBy);assert.ok(marked.markedAt)
assert.deepEqual(await call('calendar.receipt.set',payload,rec),marked)
await assert.rejects(()=>call('calendar.receipt.set',{...payload,requestId:uuid()},rec),/STALE_REVISION/)
await assert.rejects(()=>call('calendar.receipt.set',{...payload,requestId:uuid()},bar),/NOT_AUTHORIZED/)
assert.ok((await call('ops.overview',{},rec)).notices.find(n=>n.sourceId===pending.movementId).resolvedAt)
const history=(await call('ops.history',{start:day,end:day},rec)).rows.flatMap(r=>r.payments).find(p=>p.id===pending.movementId)
assert.equal(history.receipt.sent,true)
b=(await call('calendar.range',{start:date,end:date},rec)).rows.find(r=>r.id===b.id)
assert.equal(b.payments.find(p=>p.receipt?.movementId===pending.movementId).receipt.sent,true)
// Explicit unsent reopens the very same notice. Legacy clients no longer need any reference.
await call('calendar.receipt.set',{requestId:uuid(),movementId:pending.movementId,sent:false,revision:marked.revision},rec)
let reopened=(await call('ops.overview',{},rec)).notices.find(n=>n.sourceId===pending.movementId)
assert.equal(reopened.resolvedAt,null)
const legacyPayload={requestId:uuid(),operation:'receipt',id:pending.movementId}
await call('ops.control',legacyPayload,rec);await call('ops.control',legacyPayload,rec)
assert.equal((await get(pending.movementId)).sent,true)
assert.equal(await sql("select count(*)::int v from win_ops_notices where source_type='RECEIPT' and source_id=$1",[pending.movementId]),1)
assert.deepEqual(await finance(),before,'Marcas y reapertura no cambian dinero, referencias ni inventario')
assert.ok(await sql("select count(*)>0 v from win_cash_audit where action='RECEIPT_NOTICE_SYNC' and detail->>'financialWrites'='false'"))
for(const role of ['anon','authenticated'])for(const signature of ['win_receipt_sync_notice(uuid,uuid)','win_receipt_notice_context(uuid)'])assert.equal(await sql("select has_function_privilege($1,$2,'execute') v",[role,signature]),false)
console.log('PASS reproducción real v0.26.4, conciliación conservadora y repetible, referencias opcionales, mismos estados Calendario/Historial/Avisos, reapertura sin duplicar, autor/fecha/hora, permisos, idempotencia y finanzas intactas')
await db.close()

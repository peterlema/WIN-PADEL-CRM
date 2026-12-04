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
const db=new PGlite({extensions:{btree_gist,pgcrypto}})
await initializeDemo(db,source)
await db.exec(source('operations/reception-parity.sql'))
const uuid=()=>crypto.randomUUID(),admin='a'.repeat(64),rec='b'.repeat(64),bar='c'.repeat(64)
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p={},token=admin)=>{
 const {name,params}=rpcFor(action,p,token),e=Object.entries(params)
 return sql('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))
}
// initializeDemo loads the receipt migration before later calendar changes.
const day=(await call('ops.overview',{},rec)).shift.business_date
const shift=(await call('calendar.collection.context',{},rec)).shift.id
const date=await sql("select ($1::date+7)::text v",[day])
let b=await call('calendar.create',{requestId:uuid(),kind:'RESERVA',date,court:'C4',start:'08:00',duration:90,customerName:'Cliente comprobante',phone:'1155501234',pricePolicy:'STANDARD'},rec)
b=await call('calendar.pay',{requestId:uuid(),id:b.id,shiftId:shift,cash:0,transfer:20000},rec)
b=await call('calendar.pay',{requestId:uuid(),id:b.id,shiftId:shift,cash:0,transfer:30000},rec)
b=await call('calendar.pay',{requestId:uuid(),id:b.id,shiftId:shift,cash:45000,transfer:0},rec)
assert.equal(b.paymentStatus,'PAID');assert.equal(b.payments.filter(p=>p.receipt).length,2)
assert.equal(b.payments.find(p=>p.method==='CASH').receipt,null)
const income=await call('ops.save',{requestId:uuid(),shiftId:shift,type:'OTRO',date:day,cash:0,transfer:5000,note:'Ingreso para comprobar'},rec)
const finance=async()=>sql("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x),'ledger',(select jsonb_agg(to_jsonb(x) order by id) from win_ops_ledger x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x)) v")
const before=await finance(),r=b.payments.find(p=>p.receipt).receipt
assert.equal(r.marked,false)
const mark={requestId:uuid(),movementId:r.movementId,sent:true,revision:r.revision}
const sent=await call('calendar.receipt.set',mark,rec)
assert.equal(sent.sent,true);assert.equal(sent.markedBy,'Recepción demo');assert.ok(sent.markedAt)
assert.deepEqual(await call('calendar.receipt.set',mark,rec),sent)
await assert.rejects(()=>call('calendar.receipt.set',{...mark,sent:false},rec),/REQUEST_ID_REUSED/)
await assert.rejects(()=>call('calendar.receipt.set',{...mark,requestId:uuid()},rec),/STALE_REVISION/)
await assert.rejects(()=>call('calendar.receipt.set',{...mark,requestId:uuid()},bar),/NOT_AUTHORIZED/)
const cashMovement=await sql("select m.id v from win_cash_movements m join win_court_payments cp on cp.id::text=m.reference_id where cp.booking_id=$1 and cp.method='CASH'",[b.id])
await assert.rejects(()=>call('calendar.receipt.set',{requestId:uuid(),movementId:cashMovement,sent:true,revision:0},rec),/PAYMENT_INVALID/)
const get=async()=> (await call('calendar.range',{start:date,end:date},rec)).rows.find(x=>x.id===b.id)
let updated=await get();assert.equal(updated.payments.filter(p=>p.receipt?.sent).length,1)
let history=await call('ops.history',{start:day,end:day},rec)
const same=history.rows.flatMap(x=>x.payments).find(p=>p.id===r.movementId)
assert.equal(same.receipt.sent,true)
const other=history.rows.find(x=>x.type==='OTRO').payments.find(p=>p.receipt)
const ordinary=await call('calendar.receipt.set',{requestId:uuid(),movementId:other.id,sent:true,revision:0},rec);assert.equal(ordinary.sent,true)
await assert.rejects(()=>call('calendar.receipt.set',{requestId:uuid(),movementId:uuid(),sent:true,revision:0},rec),/PAYMENT_INVALID/)
const cashId=await sql("select id v from win_cash_movements where payment_method='CASH' and amount_signed>0 limit 1")
await assert.rejects(()=>call('calendar.receipt.set',{requestId:uuid(),movementId:cashId,sent:true,revision:0},rec),/PAYMENT_INVALID/)
const undone=await call('calendar.receipt.set',{requestId:uuid(),movementId:r.movementId,sent:false,revision:sent.revision},rec);assert.equal(undone.sent,false)
assert.deepEqual(await finance(),before)
const audit=(await call('calendar.audit',{id:b.id},rec)).rows
assert.equal(audit.filter(a=>a.action==='RECEIPT_SHARING_UPDATED').length,2)
assert.ok(audit.filter(a=>a.action==='RECEIPT_SHARING_UPDATED').every(a=>a.author&&a.occurred_at&&a.detail.before&&a.detail.after))
assert.equal(await sql("select has_table_privilege('anon','win_receipt_sharing','SELECT') v"),false)
console.log('PASS transferencias parciales independientes, cobro mixto, marca y reversión manuales, autor/fecha, idempotencia, conflicto de revisión, recepción/calendario sincronizados, otro ingreso, efectivo rechazado, Bar separado, auditoría y dinero/stock intactos.')
await db.close()

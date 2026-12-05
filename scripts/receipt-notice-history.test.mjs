import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
const patch='operations/receipt-notice-history.sql',source=p=>readFileSync(new URL('../supabase/'+p,import.meta.url),'utf8')
let db
if(process.env.RECEPTION_HISTORY_DATABASE_URL){
 const url=new URL(process.env.RECEPTION_HISTORY_DATABASE_URL)
 assert.ok(['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname==='/receipt_history_test','Sólo base aislada autorizada')
 const {Client}=await import('pg'),client=new Client({connectionString:url.href});await client.connect()
 db={query:(...args)=>client.query(...args),exec:sql=>client.query(sql),close:()=>client.end()}
}else db=new PGlite({extensions:{btree_gist,pgcrypto}})
// This fixture applies the history migration manually. Events depends on it.
await initializeDemo(db,p=>[patch,'operations/events.sql','operations/events-overnight.sql'].includes(p)?'':source(p))
const admin='a'.repeat(64),rec='b'.repeat(64),bar='c'.repeat(64),uuid=()=>crypto.randomUUID()
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
async function call(action,p={},token=rec){const {name,params}=rpcFor(action,p,token),e=Object.entries(params);return sql('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))}
const markSource=source('operations/receipt-sharing.sql')
await db.exec(markSource.slice(markSource.indexOf('create or replace function public.win_receipt_mark'),markSource.indexOf('revoke all on function public.win_receipt_state')))
const overview=await call('ops.overview'),day=overview.shift.business_date,shift=overview.shift.id
const b=await call('calendar.create',{requestId:uuid(),kind:'RESERVA',date:day,court:'C4',start:'08:00',duration:90,customerName:'Cliente conciliación',phone:'1155501234',pricePolicy:'STANDARD'})
let paid=await call('calendar.pay',{requestId:uuid(),id:b.id,shiftId:shift,cash:45000,transfer:50000})
const transfer=paid.payments.find(p=>p.method==='TRANSFER'),cash=paid.payments.find(p=>p.method==='CASH')
const mark={requestId:uuid(),movementId:transfer.receipt.movementId,sent:true,revision:0}
await call('calendar.receipt.set',mark)
let old=(await call('ops.overview')).notices.find(n=>n.sourceId===mark.movementId)
assert.equal(old.resolvedAt,null,'reproducción: marcado enviado todavía figura pendiente')
const finance=()=>sql("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x),'records',(select jsonb_agg(to_jsonb(x) order by id) from win_ops_records x),'ledger',(select jsonb_agg(to_jsonb(x) order by id) from win_ops_ledger x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x)) v")
const before=await finance()
await db.exec(source('operations/reconcile-sent-receipt-notices.sql'))
assert.ok((await call('ops.overview')).notices.find(n=>n.sourceId===mark.movementId).resolvedAt)
assert.deepEqual(await finance(),before)
await db.exec(source('operations/reconcile-sent-receipt-notices.sql'))
assert.equal(await sql("select count(*)::int v from win_cash_audit where action='RECEIPT_NOTICE_SYNC' and detail->>'movementId'=$1",[mark.movementId]),1)
// Reproduce stale metadata again, only in this in-memory fixture, to exercise migration repair.
await db.query('update win_ops_notices set resolved_at=null,resolved_by=null,resolution=null where source_id=$1',[mark.movementId])
await db.query('update win_ops_receipts set verified=false where movement_id=$1',[mark.movementId])
await db.exec(source('operations/receipt-notices.sql'))
await db.exec(source(patch))
assert.deepEqual(await finance(),before)
let n=(await call('ops.overview')).notices.find(n=>n.sourceId===mark.movementId)
assert.ok(n.resolvedAt);assert.equal(n.receipt.sent,true);assert.equal(n.movement.client,'Cliente conciliación');assert.equal(n.movement.activity,'Reserva');assert.equal(Number(n.movement.amount),50000)
assert.equal(await sql('select bool_and(verified) v from win_ops_receipts where movement_id=$1',[mark.movementId]),false)
assert.equal(await sql("select count(*)::int v from win_cash_audit where action='RECEIPT_NOTICE_SYNC' and detail->>'movementId'=$1",[mark.movementId]),2)
await sql('select public.win_receipt_sync_notice($1,(select updated_by from win_receipt_sharing where movement_id=$1)) v',[mark.movementId])
assert.equal(await sql("select count(*)::int v from win_cash_audit where action='RECEIPT_NOTICE_SYNC' and detail->>'movementId'=$1",[mark.movementId]),2,'conciliación repetida no duplica auditoría')
const undo=await call('calendar.receipt.set',{requestId:uuid(),movementId:mark.movementId,sent:false,revision:1})
n=(await call('ops.overview')).notices.find(n=>n.sourceId===mark.movementId);assert.equal(n.resolvedAt,null);assert.equal(n.receipt.sent,false)
// Legacy notice endpoint uses the same marker, without a reference.
const control={operation:'receipt',id:mark.movementId,requestId:uuid()}
await call('ops.control',control);await call('ops.control',control)
const state=await sql('select public.win_receipt_state($1) v',[mark.movementId]);assert.equal(state.sent,true);assert.equal(state.revision,3);assert.equal(state.markedBy,'Recepción demo');assert.ok(state.markedAt)
await assert.rejects(()=>call('calendar.receipt.set',{requestId:uuid(),movementId:mark.movementId,sent:false,revision:undo.revision}),/STALE_REVISION/)
await assert.rejects(()=>call('calendar.receipt.set',{requestId:uuid(),movementId:mark.movementId,sent:false,revision:3},bar),/NOT_AUTHORIZED/)
const h=await call('ops.history',{start:day,end:day,method:'MIXED',includeActivity:false})
assert.equal(h.rows.length,2);assert.ok(h.rows.every(r=>r.mixed_payment));assert.equal(h.rows.find(r=>r.transfer>0).payments[0].receipt.sent,true)
assert.equal((await call('ops.history',{start:day,end:day,receiptStatus:'PENDING',includeActivity:false})).rows.length,0)
assert.equal(h.rows.find(r=>r.cash>0).payments[0].receipt,null)
assert.equal((await call('calendar.range',{start:day,end:day})).rows.find(r=>r.id===b.id).payments.find(p=>p.method==='TRANSFER').receipt.sent,true)
assert.deepEqual(await finance(),before)
// A genuinely pending receipt remains open; filtering happens before pagination.
await call('ops.save',{requestId:uuid(),shiftId:shift,type:'OTRO',date:day,cash:0,transfer:5000,note:'Pendiente real de prueba'})
let pending=await call('ops.history',{start:day,end:day,receiptStatus:'PENDING',includeActivity:false})
assert.equal(pending.total,1);assert.equal(pending.rows[0].payments[0].receipt.sent,false)
const pendingMid=pending.rows[0].payments[0].id
const beforeCorrection=await finance()
await call('ops.control',{operation:'receipt',id:pendingMid,requestId:uuid()})
assert.deepEqual(await finance(),beforeCorrection)
assert.equal((await call('ops.overview')).notices.filter(n=>n.sourceType==='RECEIPT'&&!n.resolvedAt).length,0)
// Existing corrections change receipt applicability, never the stored money.
const actor=await sql("select id v from win_auth.login_accounts where username='demo-reception'")
const correctedCash=await sql("select id v from win_cash_movements where reference_type='COURT_PAYMENT' and reference_id=$1",[cash.id])
await db.query("insert into win_ops_corrections(request_id,movement_id,actor_id,proposed_amount,proposed_method,reason,status,decided_by,decided_at) values($1,$2,$3,45000,'TRANSFER','Prueba aislada de medio','APPROVED',$3,clock_timestamp())",[uuid(),correctedCash,actor])
assert.equal((await sql('select public.win_receipt_state($1) v',[correctedCash])).sent,false)
assert.ok((await call('ops.overview')).notices.some(n=>n.sourceId===correctedCash&&!n.resolvedAt))
await db.query("insert into win_ops_corrections(request_id,movement_id,actor_id,proposed_amount,proposed_method,reason,status,decided_by,decided_at) values($1,$2,$3,45000,'CASH','Prueba aislada de medio','APPROVED',$3,clock_timestamp())",[uuid(),correctedCash,actor])
assert.equal(await sql('select public.win_receipt_state($1) v',[correctedCash]),null)
assert.ok((await call('ops.overview')).notices.find(n=>n.sourceId===correctedCash).resolvedAt)
// A partial legacy reference is not evidence that all transfer receipts were sent.
await call('ops.save',{requestId:uuid(),shiftId:shift,type:'OTRO',date:day,cash:0,transfer:1000,note:'Referencia parcial',receipts:[{reference:'Demo parcial',amount:400}]})
assert.equal((await call('ops.history',{start:day,end:day,receiptStatus:'PENDING',includeActivity:false})).total,1)
console.log('PASS: reproduce stale sent notice; historical reconciliation audited/idempotent; same state in Calendar/History/Reception; one-click legacy endpoint; mixed/receipt filters; cash without receipt; permissions/revision/retry; financial rows unchanged')
await db.close()

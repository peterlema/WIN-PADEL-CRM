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



await db.exec(source('operations/mixed-agreed-total.sql'))
await db.exec(source('operations/mixed-agreed-total.sql'))
const day=(await call('ops.overview',{},rec)).shift.business_date
const shift=(await call('calendar.collection.context',{},rec)).shift.id
let serial=0
const reserve=async()=>call('calendar.create',{requestId:uuid(),kind:'RESERVA',date:await sql("select ($1::date+$2::int)::text v",[day,++serial]),court:'C4',start:'10:00',duration:90,customerName:'Mixto acordado '+serial,phone:'115550'+String(serial).padStart(4,'0'),pricePolicy:'STANDARD'},rec)
const pay=(b,cash,transfer,agreedFinal)=>call('calendar.pay',{requestId:uuid(),id:b.id,shiftId:shift,cash,transfer,...(agreedFinal==null?{}:{agreedFinal})},rec)
let b=await reserve()
const payload={requestId:uuid(),id:b.id,shiftId:shift,cash:45000,transfer:55000,agreedFinal:100000}
b=await call('calendar.pay',payload,rec)
assert.equal(b.paymentStatus,'PAID');assert.equal(Number(b.balance),0);assert.equal(Number(b.price),100000);assert.equal(b.payments.length,2)
assert.equal(Number(b.payments.find(p=>p.method==='CASH').amount),45000);assert.equal(Number(b.payments.find(p=>p.method==='TRANSFER').amount),55000)
assert.deepEqual(await call('calendar.pay',payload,rec),b)
const immutable=await sql("select jsonb_agg(to_jsonb(p) order by id) v from win_court_payments p where booking_id=$1",[b.id])
const firstId=b.id
let other=await reserve();other=await pay(other,45000,50000,95000);assert.equal(other.paymentStatus,'PAID');assert.equal(Number(other.price),95000)
other=await reserve();other=await pay(other,45000,25000,100000);assert.equal(other.paymentStatus,'PARTIAL');assert.equal(Number(other.balance),30000)
other=await pay(other,0,30000);assert.equal(other.paymentStatus,'PAID');assert.equal(Number(other.price),100000)
other=await reserve();other=await pay(other,45000,0)
const old=await sql("select jsonb_agg(to_jsonb(p) order by id) v from win_court_payments p where booking_id=$1",[other.id])
other=await pay(other,0,55000,100000);assert.equal(other.paymentStatus,'PAID')
const rows=await sql("select jsonb_agg(to_jsonb(p) order by id) v from win_court_payments p where booking_id=$1 and method='CASH'",[other.id]);assert.deepEqual(rows,old)
assert.deepEqual(await sql("select jsonb_agg(to_jsonb(p) order by id) v from win_court_payments p where booking_id=$1",[firstId]),immutable)
other=await reserve();other=await pay(other,90000,0);assert.equal(other.paymentStatus,'PAID');assert.equal(Number(other.price),90000)
other=await reserve();other=await pay(other,45000,50000);assert.equal(other.paymentStatus,'PAID');assert.equal(Number(other.price),95000)
other=await reserve();await assert.rejects(()=>pay(other,45000,55000,95000),/PAYMENT_EXCEEDS_BALANCE/)
const audit=(await call('calendar.audit',{id:firstId},rec)).rows
assert.ok(audit.some(a=>a.action==='CALENDAR_PAYMENT_TARIFF'&&a.detail.pricing.mode==='AGREED'&&a.author&&a.occurred_at))
const h=(await call('ops.history',{start:day,end:day},rec)).rows.filter(r=>r.calendarId===firstId)
assert.equal(h.reduce((s,r)=>s+Number(r.cash),0),45000);assert.equal(h.reduce((s,r)=>s+Number(r.transfer),0),55000)
assert.ok(h.flatMap(r=>r.payments).find(p=>p.method==='TRANSFER').receipt)
const abonoDate=await sql("select ($1::date+14)::text v",[day])
let abono=await call('calendar.abono.create',{requestId:uuid(),kind:'RESERVA',date:abonoDate,court:'C3',start:'18:00',duration:90,customerName:'Abono mixto',phone:'1155598765',pricePolicy:'STANDARD'},rec)
abono=await pay(abono,45000,50000,95000);assert.equal(abono.paymentStatus,'PAID')
const nextDate=await sql("select ($1::date+7)::text v",[abonoDate])
const next=(await call('calendar.range',{start:nextDate,end:nextDate},rec)).rows.find(x=>x.abonoId===abono.abonoId)
assert.equal(Number(next.price),100000);assert.equal(Number(next.paid),0)
const pastDate=await sql("select ($1::date-1)::text v",[day])
let played=await call('calendar.create',{requestId:uuid(),kind:'RESERVA',date:pastDate,court:'C2',start:'08:00',duration:90,customerName:'Partido jugado mixto',phone:'1155522233',pricePolicy:'STANDARD'},rec)
played=await call('calendar.confirm',{requestId:uuid(),id:played.id},rec)
played=await pay(played,45000,55000,100000);assert.equal(played.paymentStatus,'PAID')
assert.equal(Number(await sql('select win_net v from win_ops_records where booking_id=$1 and status=\'ACTIVE\'',[played.id])),100000)
console.log('PASS Recepción: $45.000+$55.000 salda $100.000; $45.000+$50.000 salda $95.000; parciales y pagos anteriores; efectivo estándar intacto; historial de importes reales, comprobantes, autor/fecha e idempotencia.')
await db.close()

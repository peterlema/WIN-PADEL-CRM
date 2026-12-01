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

await db.exec(source('operations/calendar-stabilization.sql'))
await db.exec(source('operations/calendar-stabilization.sql'))
const today=(await call('ops.overview',{},rec)).shift.business_date
const shift=(await call('calendar.collection.context',{},rec)).shift.id
assert.equal((await call('calendar.collection.context',{},rec)).canCollect,true)
await assert.rejects(()=>call('calendar.collection.context',{},bar),/NOT_AUTHORIZED/)

await db.exec(source('operations/reception-flow.sql'))
const date=await sql("select (public.win_config_today_()-1)::text v")
const finances=async()=>sql("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x)) v")
const before=await finances()
const payload={requestId:uuid(),kind:'RESERVA',date,court:'C4',start:'10:00',duration:90,customerName:'Cliente sin interrupciones',phone:'1155501234',pricePolicy:'STANDARD'}
let b=await call('calendar.create',payload,rec)
assert.equal((await call('calendar.create',payload,rec)).id,b.id)
const movement={requestId:uuid(),id:b.id,revision:b.revision,from:{date,court:b.court,start:b.start},date,court:'C3',start:'11:00',scope:'booking'}
b=await call('calendar.move',movement,rec);assert.equal(b.court,'C3')
assert.equal((await call('calendar.move',movement,rec)).revision,b.revision)
await assert.rejects(()=>call('calendar.move',{...movement,requestId:uuid()},rec),/STALE_REVISION|BOOKING_CHANGED/)
await call('calendar.cancel',{requestId:uuid(),id:b.id,note:''},rec)
const history=(await call('calendar.audit',{id:b.id},rec)).rows
assert.ok(history.some(a=>a.action==='CALENDAR_CREATE'&&a.author&&a.occurred_at))
assert.ok(history.some(a=>a.action==='CALENDAR_MOVE'&&a.detail.before&&a.detail.after))
assert.ok(history.some(a=>a.action==='CALENDAR_CANCEL'))
for(let i=0;i<52;i++)await call('calendar.customer.save',{requestId:uuid(),customerName:'Cliente historial '+i,phone:'115551'+String(i).padStart(4,'0')},rec)
const p1=(await call('calendar.audit',{offset:0},rec)).rows,p2=(await call('calendar.audit',{offset:50},rec)).rows
assert.equal(p1.length,50);assert.ok(p2.length>0);assert.ok(!p2.some(a=>p1.some(b=>a.id===b.id)))
assert.deepEqual(await finances(),before)
await assert.rejects(()=>call('calendar.create',{...payload,requestId:uuid()},bar),/NOT_AUTHORIZED/)
console.log('PASS carga retroactiva y cancelación sin motivo; movimiento directo e idempotencia; historial paginado con autor y antes/después; dinero y stock intactos; Bar separado.')
await db.close()

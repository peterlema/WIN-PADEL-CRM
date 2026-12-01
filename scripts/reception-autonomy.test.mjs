import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
process.on('uncaughtException',e=>{console.error('AUTONOMY_FAILURE',e.message,e.code,e.where||'',e.stack?.split('\n').slice(0,5).join('\n'));process.exit(1)})
const source=path=>readFileSync(new URL('../supabase/'+path,import.meta.url),'utf8')
let db,pgClient
if(process.env.AUTONOMY_TEST_DATABASE_URL){
 const {Client}=await import('pg');pgClient=new Client({connectionString:process.env.AUTONOMY_TEST_DATABASE_URL});await pgClient.connect()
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

await db.exec(source('operations/reception-autonomy.sql')) // repeat application is safe
const day=await sql("select (public.win_config_today_()-2)::text v")
const create=async(extra={},token=rec)=>call('calendar.create',{requestId:uuid(),kind:'RESERVA',date:day,court:'C4',start:'10:00',duration:90,customerName:'Prueba autonomía',phone:'1155543210',pricePolicy:'STANDARD',...extra},token)
const edit=(b,extra={})=>call('calendar.update',{...b,requestId:uuid(),kind:'RESERVA',customerName:b.name,pricePolicy:b.pricing.mode,lesson:b.lesson,...extra})
const finances=()=>sql("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x),'ledger',(select jsonb_agg(to_jsonb(x) order by id) from win_ops_ledger x),'bar',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_cash_movements x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x)) v")
const base=await finances()
let b=await create()
b=await call('calendar.confirm',{requestId:uuid(),id:b.id})
assert.equal(b.status,'PERFORMED')
b=await edit(b,{court:'C3',start:'11:00',note:'Horario corregido'})
assert.equal(b.court,'C3');assert.equal(b.start,'11:00');assert.equal(b.status,'PERFORMED')
const move={requestId:uuid(),id:b.id,revision:b.revision,scope:'booking',date:day,court:'C2',start:'12:00',from:{date:b.date,court:b.court,start:b.start}}
b=await call('calendar.move',move);assert.equal(b.court,'C2')
assert.deepEqual(await call('calendar.move',move),b)
await assert.rejects(()=>call('calendar.move',{...move,requestId:uuid()}),/STALE_REVISION|BOOKING_CHANGED/)
let special=await create({court:'C1',pricePolicy:'SPECIAL',price:80000})
assert.equal(Number(special.price),80000)
special=await edit(special,{pricePolicy:'SPECIAL',price:75000,priceReason:'ok'})
assert.equal(Number(special.price),75000)
special=await edit(special,{pricePolicy:'STANDARD',price:100000,priceReason:''})
assert.equal(special.pricing.mode,'STANDARD')
await assert.rejects(()=>create({court:'C2',start:'12:00'}),/COURT_TAKEN|COURT_BUSY|RESOURCE_CONFLICT|exclusion|RESERVATION_OVERLAP|BOOKING_CONFLICT/)
await assert.rejects(()=>create({court:'C4'},bar),/NOT_AUTHORIZED/)
await assert.rejects(()=>create({court:'C4'},'bad-session'),/SESSION_INVALID/)
assert.deepEqual(await finances(),base,'Editar y mover no crean ni modifican cobros, caja, ledger o stock')
let history=(await call('calendar.audit',{id:b.id})).rows
assert.ok(history.some(a=>a.action==='CALENDAR_UPDATE'&&a.author==='Recepción demo'&&a.detail.before&&a.detail.after))
assert.ok(history.some(a=>a.action==='CALENDAR_MOVE'&&a.author==='Recepción demo'&&a.detail.before&&a.detail.after))
console.log('PASS Recepción corrige actividades realizadas, mueve, acuerda precios y restaura tarifa; auditoría, conflictos, sesión, idempotencia y finanzas intactas')
// Select a real future slot less than 24 hours from the database clock.
const near=await sql("select case when (now() at time zone 'America/Argentina/Buenos_Aires')::time < time '20:00' then public.win_config_today_() else public.win_config_today_()+1 end::text v")
const nearStart=await sql("select case when (now() at time zone 'America/Argentina/Buenos_Aires')::time < time '20:00' then '21:00' else '08:00' end v")
let abono=await call('calendar.abono.create',{requestId:uuid(),kind:'RESERVA',date:near,start:nearStart,court:'C1',duration:90,customerName:'Abono aviso tardío',phone:'1155556789',pricePolicy:'STANDARD'})
assert.ok(await sql("select starts_at>now() and starts_at<now()+interval '24 hours' v from win_court_bookings where id=$1",[abono.id]))
const shift=(await call('calendar.collection.context')).shift.id
abono=await call('calendar.pay',{requestId:uuid(),id:abono.id,shiftId:shift,cash:0,transfer:10000})
await assert.rejects(()=>edit(abono,{pricePolicy:'SPECIAL',price:1}),/PRICE_BELOW_PAID/)
const paidFinance=await finances(),skip={requestId:uuid(),id:abono.id,note:''}
const skipped=await call('calendar.skip',skip);assert.ok(skipped.saved)
assert.deepEqual(await call('calendar.skip',skip),skipped)
assert.deepEqual(await finances(),paidFinance,'Saltar con poco aviso conserva pagos originales y no genera dinero')
assert.equal(await sql('select count(*)::int v from win_court_abono_skips where abono_id=$1',[abono.abonoId]),1)
assert.equal(await sql('select ends_on is null v from win_court_abonos where id=$1',[abono.abonoId]),true)
assert.equal(Number(await sql('select coalesce(sum(amount),0) v from win_calendar_allocations where booking_id=$1',[abono.id])),0)
assert.equal(Number(await sql('select coalesce(sum(a.amount),0) v from win_calendar_allocations a join win_court_bookings b on b.id=a.booking_id where b.source_abono_id=$1',[abono.abonoId])),10000)
await create({date:near,start:nearStart,court:'C1',customerName:'Cancha liberada',phone:'1155556780'})
await assert.rejects(()=>edit(abono,{pricePolicy:'SPECIAL',price:1}),/BOOKING_NOT_FOUND|PRICE_BELOW_PAID/)
for(const role of ['anon','authenticated'])assert.equal(await sql("select has_function_privilege($1,'public.win_calendar_api(text,text,jsonb)','execute') v",[role]),false)
console.log('PASS ausencia con anticipo a menos de 24h por Recepción, crédito trasladado una vez, serie activa y cancha disponible sólo en esa fecha; sin dinero nuevo')
await db.close()

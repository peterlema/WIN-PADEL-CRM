import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
const source=path=>readFileSync(new URL('../supabase/'+path,import.meta.url),'utf8')
const db=new PGlite({extensions:{btree_gist,pgcrypto}})
await initializeDemo(db,source)
const uuid=()=>crypto.randomUUID(),admin='a'.repeat(64),rec='b'.repeat(64),bar='c'.repeat(64)
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p={},token=admin)=>{
 const {name,params}=rpcFor(action,p,token),e=Object.entries(params)
 return sql('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))
}
const overview=await call('ops.overview'),shift=overview.shift.id
assert.equal(Number(overview.totals.cashExpected),50000)
assert.equal(Number((await call('bar.inventory.cash.state')).totals.cashExpected),50000)
await assert.rejects(()=>call('ops.overview',{},bar),/NOT_AUTHORIZED/)
const income={requestId:uuid(),shiftId:shift,type:'OTRO',date:overview.shift.business_date,cash:1500,transfer:0,note:'Prueba en memoria'}
await call('ops.save',income,rec);await call('ops.save',income,rec)
assert.equal(Number((await call('ops.overview')).totals.cashExpected),51500)
assert.equal(Number((await call('bar.inventory.cash.state')).totals.cashExpected),50000)
const product=(await call('bar.products')).products.find(p=>p.name==='Agua Manaos')
const stock=()=>sql('select sum(quantity_change)::int v from public.win_bar_stock_movements')
const before=await stock()
const order={requestId:uuid(),items:[{id:product.id,quantity:1}],destination:'IMMEDIATE',method:'CASH',clientUnknown:true,note:'Sólo demo'}
await call('bar.order.place',order,bar);await call('bar.order.place',order,bar)
assert.equal(await stock(),before-1)
assert.equal(Number((await call('bar.inventory.cash.state')).totals.cashExpected),52000)
assert.equal(Number((await call('ops.overview')).totals.cashExpected),51500)
await assert.rejects(()=>call('bar.inventory.private.save',{requestId:uuid()},bar),/NOT_AUTHORIZED/)
const policy={requestId:uuid(),holder:'Persona autorizada demo',type:'PARTNER',active:true,configuration:{discountPercent:50,minMarkupPercent:10,rounding:'UP',roundingStep:500,exceptions:{},notes:'Prueba'}}
const account=await call('bar.inventory.private.save',policy)
const items=[{id:product.id,quantity:2}],quote=await call('bar.inventory.private.quote',{customerId:account.customerId,items},bar)
assert.equal(Number(quote.total),2000)
const debt=await call('bar.order.place',{requestId:uuid(),destination:'ACCOUNT',customerId:account.customerId,items,quoteFingerprint:quote.fingerprint,note:'Consumo demo'},bar)
const stockAfter=await stock()
await call('bar.inventory.private.pay',{requestId:uuid(),customerId:account.customerId,amount:1000,method:'TRANSFER'},bar)
await call('bar.inventory.private.pay',{requestId:uuid(),customerId:account.customerId,amount:1000,method:'CASH'},bar)
assert.equal(await stock(),stockAfter)
assert.equal(Number((await call('bar.inventory.private.statement',{customerId:account.customerId})).balance),0)
const context=await call('ops.context',{date:overview.shift.business_date}),teacher=context.coaches.find(c=>c.active)
const day=overview.shift.business_date,tomorrow=await sql('select ($1::date+1)::text v',[day])
const reservation={requestId:uuid(),kind:'RESERVA',date:tomorrow,court:'C4',start:'10:00',duration:90,customerName:'Cliente completo demo',phone:'1155550101',price:100000,priceMethod:'TRANSFER',note:'Sólo demostración'}
const booking=await call('calendar.create',reservation)
assert.equal((await call('calendar.create',reservation)).id,booking.id)
await assert.rejects(()=>call('calendar.create',{...reservation,requestId:uuid()}),/COURT_TAKEN/)
await call('calendar.abono.create',{...reservation,requestId:uuid(),court:'C2',start:'18:00',recurring:true})
assert.equal((await call('calendar.abonos')).rows.length,1)
assert.equal((await call('calendar.customers')).rows.length,2) // private holder and manual client
await assert.rejects(()=>call('calendar.range',{start:day,end:tomorrow},bar),/NOT_AUTHORIZED/)
assert.equal((await call('ops.admin',{start:day,end:day})).totals.collected,5500)
assert.equal(await sql('select count(*)::int v from public.win_cash_movements'),1)
await db.close()
const clean=new PGlite({extensions:{btree_gist,pgcrypto}})
await initializeDemo(clean,source)
assert.equal((await clean.query('select count(*)::int n from public.win_bar_orders')).rows[0].n,0)
assert.equal((await clean.query('select count(*)::int n from public.win_customers')).rows[0].n,0)
await clean.close()
console.log('PASS demo real en memoria: operaciones, roles, cajas separadas, stock único, pagos parciales, calendario, cuentas privadas, idempotencia y reinicio sin persistencia ni red')

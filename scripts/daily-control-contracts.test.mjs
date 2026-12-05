import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
import {loadDailyControl} from '../src/features/daily-control/data.js'

const db=new PGlite({extensions:{btree_gist,pgcrypto}})
const source=p=>readFileSync(new URL('../supabase/'+p,import.meta.url),'utf8')
const admin='a'.repeat(64),rec='b'.repeat(64),bar='c'.repeat(64),uuid=()=>crypto.randomUUID()
const query=async(sql,p=[])=>(await db.query(sql,p)).rows[0]?.v
async function api(action,p={},token=admin) {
 const {name,params}=rpcFor(action,p,token),entries=Object.entries(params)
 return query('select public.'+name+'('+entries.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',entries.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))
}
try {
 await initializeDemo(db,source)
 await db.exec(source('migrations/20261123_win_admin_cash_control_report.sql'))
 // Match the hosted extensions schema grants in this isolated test database.
 await db.exec('grant usage on schema extensions to service_role')
 await db.exec('set role service_role')
 const opening=await api('ops.overview'),date=opening.shift.business_date,shiftId=opening.shift.id
 const b=await api('calendar.create',{requestId:uuid(),kind:'RESERVA',date,court:'C4',start:'18:00',duration:90,customerName:'Cliente aislado ADM-02',phone:'1155511111',pricePolicy:'STANDARD'},rec)
 await api('calendar.pay',{requestId:uuid(),id:b.id,shiftId,cash:10000,transfer:5000},rec)
 const category=await api('shop.category.save',{requestId:uuid(),name:'Categoría aislada'},rec)
 const product=await api('shop.product.save',{requestId:uuid(),name:'Producto aislado',categoryId:category.id,sku:'ADM02-TEST',salePrice:2000,unitCost:500,initialQuantity:5,stockMin:1},rec)
 const quote=await api('shop.quote',{items:[{id:product.id,quantity:1}]},rec)
 await api('shop.sale.place',{requestId:uuid(),shiftId,items:[{id:product.id,quantity:1}],method:'CASH',quoteHash:quote.hash},rec)
 const drink=(await api('bar.products')).products.find(p=>p.name==='Agua Manaos')
 await api('bar.order.place',{requestId:uuid(),items:[{id:drink.id,quantity:1}],destination:'IMMEDIATE',method:'CASH',clientUnknown:true},bar)
 const snapshot=()=>query("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'bar',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_cash_movements x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_shop_stock_movements x),'audit',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_audit x)) v")
 const before=await snapshot(),day=await loadDailyControl(date,api)
 assert.equal(day.reception.length,1);assert.equal(day.barShifts.length,1)
 assert.equal(Number(day.reception[0].expectedCash),62000)
 assert.equal(Number(day.barShifts[0].expectedCash),52000)
 assert.equal(day.collections.find(r=>r.unit==='SHOP').collected,2000)
 assert.equal(day.collections.find(r=>r.unit==='COURTS').collected,15000)
 assert.equal(day.collections.find(r=>r.unit==='CAFE_BAR').collected,2000)
 assert.equal(day.pendingReceipts.length,1)
 assert.deepEqual(await snapshot(),before,'Consultar no debe modificar caja, inventario ni auditoría')
 await assert.rejects(()=>api('admin.control',{start:date,end:date},rec),/NOT_AUTHORIZED/)
 await assert.rejects(()=>api('ops.admin',{start:date,end:date},bar),/NOT_AUTHORIZED/)
 const payment=await query("select id v from win_cash_movements where payment_method='TRANSFER' and amount_signed=5000")
 await api('calendar.receipt.set',{requestId:uuid(),movementId:payment,sent:true,revision:0},rec)
 const after=await loadDailyControl(date,api)
 assert.equal(after.pendingReceipts.length,0);assert.notEqual(day.key,after.key)
 await api('ops.control',{requestId:uuid(),operation:'close',shiftId,cash:62000,transfer:5000,count:1})
 const cashPayment=await query("select id v from win_cash_movements where payment_method='CASH' and amount_signed=10000")
 const correction=await api('ops.control',{requestId:uuid(),operation:'correction',id:cashPayment,amount:10000,method:'TRANSFER',note:'Medio corregido en prueba aislada'},rec)
 await api('ops.control',{requestId:uuid(),operation:'decide',id:correction.id,approve:true,note:'Transferencia verificada en prueba aislada'})
 const corrected=await loadDailyControl(date,api)
 assert.equal(corrected.reception[0].sourceConflict,true,'El contrato heredado no aplica las correcciones del ledger operativo')
 assert.equal(corrected.reception[0].expectedCash,null,'No mostrar efectivo conciliado frente a contratos en desacuerdo')
 console.log('ADM-02: contratos SQL reales verificados en PostgreSQL aislado: cajas, Shop compartido, Bar independiente, comprobantes, permisos y consulta sin escrituras.')
} finally {await db.close()}

import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../../src/demo/schema.js'
import {rpcFor} from '../../src/demo/rpcRoute.js'
let client
if(process.env.BAR_FINANCE_TEST_DATABASE_URL){const {Client,types}=await import('pg');types.setTypeParser(20,Number);client=new Client({connectionString:process.env.BAR_FINANCE_TEST_DATABASE_URL});await client.connect()}
const db=client?{exec:s=>client.query(s),query:(s,p)=>client.query(s,p),close:()=>client.end()}:new PGlite({extensions:{btree_gist,pgcrypto}})
process.on('uncaughtException',e=>{console.error('BAR_PRODUCTS_FINANCE',e.message,e.code,e.where,e.stack);process.exit(1)})
await initializeDemo(db,path=>readFileSync(new URL('../'+path,import.meta.url),'utf8'))
const admin='a'.repeat(64),bar='c'.repeat(64),rec='b'.repeat(64),uuid=()=>crypto.randomUUID()
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p={},token=admin)=>{const {name,params}=rpcFor(action,p,token),entries=Object.entries(params);return sql('select public.'+name+'('+entries.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',entries.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))}
const inv=(a,p={},token=admin)=>call('bar.inventory.'+a,p,token),mut=(a,p={},token=admin)=>inv(a,{requestId:uuid(),...p},token)
const reject=(f,code)=>assert.rejects(f,e=>e.message.includes(code)),num=x=>Number(x)
const list=()=>call('bar.products'),product=async id=>(await list()).products.find(p=>p.id===id)
const save=async p=>mut('catalog.product.save',{name:'',variant:'',salePrice:null,unitCost:null,stockTracked:false,draft:false,active:true,...p})
const seedBefore=await sql('select jsonb_agg(to_jsonb(i)) v from win_bar_order_items i'),receptionBefore=await sql('select coalesce(sum(amount_signed),0) v from win_cash_movements'),shopBefore=await sql('select count(*) v from win_shop_sales')
for(const token of [bar,rec]){await reject(()=>mut('catalog.category.save',{name:'Comida pruebas'},token),'NOT_AUTHORIZED');await reject(()=>inv('finance.snapshot',{},token),'NOT_AUTHORIZED')}
const root=(await mut('catalog.category.save',{name:'Comida de prueba',sortOrder:1,active:true})).id
const sub=(await mut('catalog.category.save',{name:'Sandwiches de prueba',parentId:root,sortOrder:2})).id
await reject(()=>mut('catalog.category.save',{name:'Nivel inválido',parentId:sub}),'BAR_CATEGORY_INVALID')
const categoryRecord=(await list()).categories.find(c=>c.id===root)
await mut('catalog.category.save',{id:root,name:'Comida de prueba',sortOrder:0,active:true,updatedAt:categoryRecord.updated_at})
await reject(()=>mut('catalog.category.save',{id:root,name:'Pisada',sortOrder:9,updatedAt:categoryRecord.updated_at}),'BAR_CATALOG_STALE')
const draft=(await save({draft:true})).id;await save({draft:true})
assert.equal((await product(draft)).sellable,false);assert.equal((await call('bar.products',{},bar)).products.some(x=>x.id===draft),false)
const sandwichRequest={requestId:uuid(),name:'Sandwich aislado',categoryId:root,subcategoryId:sub,salePrice:5000.5,unitCost:2000.25,costEstimated:true,stockTracked:false,active:true,draft:false}
const sandwich=(await inv('catalog.product.save',sandwichRequest)).id
await inv('catalog.product.save',sandwichRequest);assert.equal(await sql('select count(*)::int v from win_products where id=$1',[sandwich]),1)
await reject(()=>inv('catalog.product.save',{...sandwichRequest,name:'Mismo ID mal reutilizado'}),'REQUEST_ID_REUSED')
const status=await call('bar.request.status',{requestId:sandwichRequest.requestId,kind:'INVENTORY',payload:{...sandwichRequest,action:'bar.inventory.catalog.product.save'}});assert.equal(status.state,'FOUND')
const unknown=(await save({name:'Sin costo aislado',salePrice:1000,unitCost:null})).id
const tracked=(await save({name:'Bebida aislada',salePrice:2000,unitCost:800,costEstimated:false,stockTracked:true,initialStock:3,stockMin:1})).id
assert.equal((await product(tracked)).stock,3)
const noCount=(await save({name:'Bebida sin conteo aislada',salePrice:1500,stockTracked:true})).id
const place=(items,method='CASH',extra={})=>call('bar.order.place',{requestId:uuid(),items,destination:'IMMEDIATE',method,clientUnknown:true,...extra},bar)
await reject(()=>place([{id:draft,quantity:1}]),'PRICE_NOT_SET');await reject(()=>place([{id:noCount,quantity:1}]),'BAR_COUNT_REQUIRED')
const stockBefore=await sql('select coalesce(sum(quantity_change),0) v from win_bar_stock_movements')
const s1=await place([{id:sandwich,quantity:2}]);assert.equal(await sql('select sum(quantity_change) v from win_bar_stock_movements'),stockBefore)
const lineBefore=await sql('select to_jsonb(i) v from win_bar_order_items i where order_id=$1',[s1.id]);assert.equal(num(lineBefore.unit_cost),2000.25);assert.equal(lineBefore.cost_is_provisional,true);assert.equal(lineBefore.bar_category_snapshot,'Comida de prueba')
const ps=await product(sandwich);await inv('catalog.product.save',{...sandwichRequest,requestId:uuid(),id:sandwich,unitCost:2500,salePrice:6000,costEstimated:false,updatedAt:ps.updatedAt})
assert.deepEqual(await sql('select to_jsonb(i) v from win_bar_order_items i where order_id=$1',[s1.id]),lineBefore)
await reject(()=>inv('catalog.product.save',{...sandwichRequest,requestId:uuid(),id:sandwich,updatedAt:ps.updatedAt}),'BAR_CATALOG_STALE')
const s2=await place([{id:tracked,quantity:1}],'TRANSFER');assert.equal((await product(tracked)).stock,2)
await reject(async()=>save({id:tracked,name:'Bebida aislada',salePrice:2000,unitCost:800,stockTracked:false,updatedAt:(await product(tracked)).updatedAt}),'BAR_STOCK_MODE_BALANCE')
const s3=await place([{id:unknown,quantity:1}])
let summary=(await inv('finance.snapshot')).summary
assert.equal(num(summary.sales),13001);assert.equal(num(summary.collected),13001);assert.equal(num(summary.cash),11001);assert.equal(num(summary.transfer),2000);assert.equal(num(summary.unknownCostUnits),1);assert.equal(num(summary.cogs),4800.5);assert.equal(num(summary.units),4)
let shift=(await inv('cash.state')).shift
assert.equal(num((await inv('cash.state')).totals.cashExpected),61001)
const s1Move=await sql('select id v from win_bar_cash_movements where order_id=$1',[s1.id])
const change={requestId:uuid(),kind:'METHOD',movementId:s1Move,method:'TRANSFER',note:'Se registró medio incorrecto'}
await inv('finance.adjust',change);await inv('finance.adjust',change)
assert.equal(num((await inv('cash.state')).totals.cashExpected),51000)
assert.equal(num((await inv('finance.snapshot')).summary.collected),13001)
assert.equal(await sql('select count(*)::int v from win_bar_finance_adjustments where request_id=$1',[change.requestId]),1)
await reject(()=>mut('finance.adjust',{kind:'METHOD',movementId:s1Move,method:'TRANSFER',note:'Repetir otra solicitud'}),'BAR_ADJUST_MOVEMENT')
const refund={requestId:uuid(),kind:'REFUND',orderId:s1.id,amount:1000,method:'TRANSFER',note:'Devolución parcial por calidad'}
await inv('finance.adjust',refund);await inv('finance.adjust',refund)
assert.equal(num((await inv('finance.snapshot')).summary.sales),12001);assert.equal(num((await inv('finance.snapshot')).summary.collected),12001)
assert.equal(num(await sql('select sum(amount) v from win_bar_order_payments where order_id=$1',[s1.id])),9001)
assert.equal(num((await inv('finance.snapshot')).summary.pending),0)
assert.equal(await sql('select sum(quantity_change) v from win_bar_stock_movements'),num(stockBefore)-1)
const correctedMove=await sql("select id v from win_bar_cash_movements where order_id=$1 and kind='CORRECTION'",[s1.id])
await reject(()=>mut('finance.adjust',{kind:'METHOD',movementId:correctedMove,method:'CASH',note:'No mover un cobro parcialmente devuelto'}),'BAR_ADJUST_AMOUNT')
await reject(()=>mut('finance.adjust',{kind:'REFUND',orderId:s1.id,amount:10000,method:'TRANSFER',note:'Intento fuera del saldo'}),'BAR_ADJUST_INVALID')
await mut('finance.adjust',{kind:'VOID',orderId:s2.id,restock:true,note:'Venta por error no entregada'})
assert.equal((await product(tracked)).stock,3)
assert.equal(num((await inv('finance.snapshot')).summary.sales),10001)
assert.equal(num((await inv('finance.snapshot')).summary.collected),10001)
await reject(()=>mut('finance.adjust',{kind:'VOID',orderId:s2.id,note:'Anular segunda vez'}),'BAR_ADJUST_ORDER')
const expense=(await mut('cash.out',{shiftId:shift.id,kind:'EXPENSE',method:'CASH',amount:500,note:'Gasto aislado de prueba'})).id
assert.equal(num((await inv('finance.snapshot')).summary.expenses),500)
await mut('finance.adjust',{kind:'REVERSE',movementId:expense,note:'Gasto duplicado por error'})
assert.equal(num((await inv('finance.snapshot')).summary.expenses),0)
assert.equal(num((await inv('cash.state')).totals.cashExpected),51000)
const court=await place([{id:sandwich,quantity:1}],null,{destination:'COURT',clientUnknown:false,court:'C4',courtDate:'2026-12-01',courtStart:'12:00'})
assert.equal(num((await inv('finance.snapshot')).summary.pending),6000)
await mut('finance.adjust',{kind:'VOID',orderId:court.id,restock:false,note:'Pendiente cargado por error'})
assert.equal(num((await inv('finance.snapshot')).summary.pending),0)
assert.equal((await call('bar.pending',{},bar)).orders.filter(x=>x.id===court.id).every(x=>num(x.balance)===0),true)
await reject(()=>call('bar.order.pay',{requestId:uuid(),orderId:court.id,amount:1,method:'CASH'},bar),'ORDER_NOT_PENDING')
const detail=await inv('finance.detail',{orderId:s1.id});assert.equal(detail.items.length,1);assert.equal(detail.adjustments.length,2)
for(const filter of ['ALL','CASH','TRANSFER','OUT','PENDING']){const h=await inv('finance.history',{filter});assert.ok(h.total>=h.rows.length);if(filter==='TRANSFER')assert.ok(h.rows.every(r=>r.method==='TRANSFER'))}
// An earlier debt collected today is a cash inflow, not a new sale today.
const debt=await place([{id:sandwich,quantity:1}],null,{destination:'COURT',clientUnknown:false,court:'C2',courtDate:'2026-12-01',courtStart:'14:00'})
await sql("update win_bar_orders set created_at=now()-interval '2 day' where id=$1 returning id v",[debt.id])
await call('bar.order.pay',{requestId:uuid(),orderId:debt.id,amount:6000,method:'CASH'},bar)
assert.equal(num((await inv('finance.snapshot')).summary.oldDebtCollections),6000)
assert.equal(num((await inv('finance.snapshot')).summary.pending),0)
assert.equal(num(await sql('select coalesce(sum(amount_signed),0) v from win_cash_movements')),num(receptionBefore));assert.equal(await sql('select count(*) v from win_shop_sales'),shopBefore)
assert.deepEqual(seedBefore,null)
const purchase={requestId:uuid(),supplier:'Proveedor aislado',purchaseDate:(await inv('finance.snapshot')).start,state:'RECEIVED',payment:'UNPAID',totalCost:2000,lines:[{productId:tracked,quantity:2,costMode:'UNIT',cost:1000}]}
const beforePurchaseCash=num((await inv('cash.state')).totals.cashExpected)
const savedPurchase=await inv('purchase.save',purchase);await inv('purchase.save',purchase)
assert.equal(num((await product(tracked)).stock),5);assert.equal(num((await product(tracked)).unitCost),880);assert.equal((await product(tracked)).costLocked,true);assert.equal(num((await inv('cash.state')).totals.cashExpected),beforePurchaseCash)
await reject(async()=>save({id:tracked,name:'Bebida aislada',salePrice:2000,unitCost:1000,stockTracked:true,costEstimated:false,updatedAt:(await product(tracked)).updatedAt}),'BAR_COST_WEIGHTED')
const purchasePay={requestId:uuid(),purchaseId:savedPurchase.id,amount:2000,method:'CASH'}
await inv('purchase.pay',purchasePay);await inv('purchase.pay',purchasePay)
const purchaseMove=await sql('select id v from win_bar_cash_movements where purchase_id=$1',[purchasePay.purchaseId])
const purchaseDetail=await inv('finance.detail',{movementId:purchaseMove});assert.equal(purchaseDetail.items.length,1);assert.equal(num(purchaseDetail.items[0].amount),2000)
const centProducts=[];for(let i=0;i<3;i++)centProducts.push((await save({name:'Centavos aislados '+i,salePrice:1,unitCost:0.2,costEstimated:false})).id)
const centSale=await place(centProducts.map(id=>({id,quantity:1})))
await mut('finance.adjust',{kind:'REFUND',orderId:centSale.id,amount:0.01,method:'CASH',note:'Ajuste de centavo aislado'})
const centRows=(await inv('finance.snapshot')).products.filter(p=>centProducts.includes(p.product_id));assert.ok(Math.abs(centRows.reduce((n,p)=>n+num(p.revenue),0)-2.99)<1e-8);assert.ok(centRows.every(p=>Math.abs(num(p.revenue)*100-Math.round(num(p.revenue)*100))<1e-8))
const full=await inv('finance.snapshot',{start:'2026-01-01',end:'2026-12-31'});assert.ok(Math.abs(full.products.reduce((n,p)=>n+num(p.revenue),0)-num(full.summary.sales))<1e-8)
await reject(()=>inv('finance.snapshot',{start:'2026-12-03',end:'2026-01-01'}),'BAR_FILTER_INVALID')
const privateAccount=await mut('private.save',{id:null,customerId:null,holder:'Cuenta de prueba',type:'PARTNER',active:true,configuration:{discountPercent:0,minMarkupPercent:0,rounding:'NONE',roundingStep:1,exceptions:{},notes:'Prueba de anulaciones'}})
const privatePayload={requestId:uuid(),items:[{id:sandwich,quantity:1}],destination:'ACCOUNT',customerId:privateAccount.customerId,method:null,clientUnknown:false}
const quote=await inv('private.quote',{customerId:privateAccount.customerId,items:privatePayload.items})
const privateOrder=await call('bar.order.place',{...privatePayload,quoteFingerprint:quote.fingerprint},bar)
assert.equal(num((await inv('private.statement',{customerId:privateAccount.customerId})).balance),6000)
await mut('finance.adjust',{kind:'VOID',orderId:privateOrder.id,note:'Cuenta cargada por error'})
assert.equal(num((await inv('private.statement',{customerId:privateAccount.customerId})).balance),0)
const privateSecond=await call('bar.order.place',{...privatePayload,requestId:uuid(),quoteFingerprint:quote.fingerprint},bar)
await mut('private.pay',{customerId:privateAccount.customerId,amount:6000,method:'CASH'})
assert.equal(num((await inv('private.statement',{customerId:privateAccount.customerId})).balance),0)
assert.equal(num((await inv('finance.snapshot')).summary.pending),0)
if(client){
 const last=(await save({name:'Última bebida concurrente',salePrice:50,unitCost:10,costEstimated:false,stockTracked:true,initialStock:1})).id
 const {Client}=await import('pg'),peers=[new Client({connectionString:process.env.BAR_FINANCE_TEST_DATABASE_URL}),new Client({connectionString:process.env.BAR_FINANCE_TEST_DATABASE_URL})];await Promise.all(peers.map(p=>p.connect()))
 const concurrent=await Promise.allSettled(peers.map(p=>p.query("select win_bar_order_place($1,$2,$3::jsonb,'IMMEDIATE',null,null,null,null,null,'Venta concurrente','CASH',true) v",[bar,uuid(),JSON.stringify([{id:last,quantity:1}])])))
 assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);assert.ok(concurrent.some(x=>x.status==='rejected'&&x.reason.message.includes('BAR_STOCK_INSUFFICIENT')));assert.equal((await product(last)).stock,0)
 const expense=(await mut('cash.out',{shiftId:shift.id,kind:'EXPENSE',method:'CASH',amount:10,note:'Egreso concurrente aislado'})).id
 const p={requestId:uuid(),kind:'REVERSE',movementId:expense,note:'Reversión concurrente con mismo ID'}
 const results=await Promise.all(peers.map(peer=>peer.query("select win_bar_inventory_api($1,'finance.adjust',$2::jsonb) v",[admin,JSON.stringify(p)])));assert.equal(results[0].rows[0].v.id,results[1].rows[0].v.id)
 await Promise.all(peers.map(p=>p.end()));console.log('PASS Postgres concurrente: última unidad y corrección del mismo requestId una vez')
}
await mut('cash.close',{shiftId:shift.id,countedCash:num((await inv('cash.state')).totals.cashExpected),note:'Cierre aislado de prueba'})
await reject(()=>mut('finance.adjust',{kind:'REFUND',orderId:s3.id,amount:1,method:'CASH',note:'Caja cerrada no permite'}),'BAR_SHIFT_NOT_OPEN')
assert.equal(await sql("select has_table_privilege('anon','public.win_bar_finance_adjustments','SELECT') v"),false)
console.log('PASS catálogo flexible, borradores, costos desconocidos/estimados, stock único, snapshots, caja separada, medios, devoluciones/anulaciones, saldos, historial y permisos')
await db.close()

import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../../src/demo/schema.js'
process.on('uncaughtException',e=>{console.error('SHOP TEST',e.message,e.where,e.detail);process.exit(1)})
let pgClient,pg
if(process.env.SHOP_TEST_DATABASE_URL){pg=await import('pg');pgClient=new pg.Client({connectionString:process.env.SHOP_TEST_DATABASE_URL});await pgClient.connect()}
const db=pgClient?{exec:sql=>pgClient.query(sql),query:(sql,args)=>pgClient.query(sql,args),close:()=>pgClient.end()}:new PGlite({extensions:{btree_gist,pgcrypto}})
await initializeDemo(db,p=>readFileSync(new URL('../'+p,import.meta.url),'utf8'))
const q=async(sql,args=[])=>(await db.query(sql,args)).rows
const scalar=async(sql,args=[])=>(await q(sql,args))[0].v
const admin='a'.repeat(64),rec='b'.repeat(64),bar='c'.repeat(64),id=()=>crypto.randomUUID()
const api=(action,p={},token=rec)=>scalar('select win_shop_api($1,$2,$3::jsonb) v',[token,action,JSON.stringify(p)])
const save=(action,p={},token=rec)=>api(action,{requestId:id(),...p},token)
const reject=async(f,code)=>assert.rejects(f,e=>e.message.includes(code))
assert.equal((await api('access',{},bar)).allowed,false)
await reject(()=>api('snapshot',{},bar),'NOT_AUTHORIZED')
assert.equal((await api('snapshot')).products.length,0)
assert.equal((await api('snapshot')).categories.length,0)
const root=(await save('category.save',{name:'Indumentaria'})).id
const sub=(await save('category.save',{name:'Remeras',parentId:root})).id
await reject(()=>save('category.save',{name:'Nivel tres',parentId:sub}),'SHOP_CATEGORY_REQUIRED')
const product={name:'Remera de prueba',categoryId:root,subcategoryId:sub,brand:'Prueba',size:'M',color:'Coral',sku:'TEST-M',salePrice:20000,unitCost:8000,initialQuantity:3,stockMin:1}
const p=(await save('product.save',product)).id
const p2=(await save('product.save',{...product,size:'L',sku:'TEST-L',initialQuantity:2})).id
const count=async()=>Number(await scalar('select sum(quantity_change) v from win_shop_stock_movements where product_id=$1',[p]))
assert.equal(await count(),3)
await reject(()=>save('product.save',{...product,sku:'OTHER'}),'duplicate key')
await reject(()=>save('stock.adjust',{productId:p,quantity:-1,note:'Merma por rotura'}),'NOT_AUTHORIZED')
const receive={requestId:id(),productId:p,quantity:1,unitCost:10000,note:'Ingreso confirmado'}
await api('stock.receive',receive);await api('stock.receive',receive)
assert.equal(await count(),4)
assert.equal(Number(await scalar('select unit_cost v from win_products where id=$1',[p])),8500)
const state=await api('snapshot'),shift=state.shift.id
const req={requestId:id(),shiftId:shift,items:[{id:p,quantity:2}],method:'CASH',customerName:'Compra aislada',note:''}
const quote=await api('quote',{items:req.items});req.quoteHash=quote.hash
const cashBefore=await scalar('select count(*)::int v from win_cash_movements')
const barBefore=await scalar('select count(*)::int v from win_bar_cash_movements')
const barStock=await scalar('select sum(quantity_change)::int v from win_bar_stock_movements')
const sale=await api('sale.place',req);assert.equal(Number(sale.total),40000)
assert.equal((await api('sale.place',req)).replayed,true)
assert.equal(await count(),2)
assert.equal(await scalar('select count(*)::int v from win_cash_movements'),cashBefore+1)
assert.equal(await scalar('select count(*)::int v from win_bar_cash_movements'),barBefore)
assert.equal(await scalar('select sum(quantity_change)::int v from win_bar_stock_movements'),barStock)
const movement=(await q('select * from win_cash_movements where id=$1',[sale.cashMovementId]))[0]
assert.equal(movement.business_unit,'SHOP');assert.equal(movement.payment_method,'CASH');assert.equal(movement.reference_id,sale.id)
assert.equal(Number((await api('cash')).totals.cash),40000)
const overview=await scalar("select win_ops_api($1,'overview','{}') v",[rec])
assert.equal(Number(overview.totals.cashExpected),90000)
const history=await scalar("select win_ops_api($1,'history',$2::jsonb) v",[rec,JSON.stringify({type:'TIENDA',method:'CASH'})])
assert.ok(JSON.stringify(history).includes(sale.cashMovementId))
assert.equal(history.rows[0].category_label,'Shop')
assert.equal(history.rows[0].movement_label,'Venta Shop')
const status=await api('request.status',{requestId:req.requestId,expectedAction:'sale.place',expectedPayload:req})
assert.equal(status.state,'FOUND');assert.equal(status.result.id,sale.id)
await reject(()=>api('sale.place',{...req,method:'TRANSFER'}),'REQUEST_ID_REUSED')
await reject(()=>api('request.status',{requestId:req.requestId,expectedAction:'sale.place',expectedPayload:req},admin),'REQUEST_ID_REUSED')
const preview=await api('quote',{items:[{id:p,quantity:1}]})
let old=(await api('snapshot')).products.find(x=>x.id===p)
await save('product.save',{...product,id:p,initialQuantity:null,salePrice:25000,unitCost:old.unitCost,expectedUpdatedAt:old.updatedAt})
await reject(()=>api('sale.place',{...req,requestId:id(),items:[{id:p,quantity:1}],quoteHash:preview.hash}),'SHOP_QUOTE_STALE')
assert.equal(await count(),2)
const price=(await q('select unit_price,unit_cost from win_shop_sale_items where sale_id=$1',[sale.id]))[0]
assert.equal(Number(price.unit_price),20000);assert.equal(Number(price.unit_cost),8500)
await reject(()=>q('update win_shop_sale_items set unit_price=1 where sale_id=$1',[sale.id]),'SHOP_IMMUTABLE')
await reject(()=>q('delete from win_shop_stock_movements'),'SHOP_IMMUTABLE')
const transferQuote=await api('quote',{items:[{id:p2,quantity:1}]})
const transfer=await save('sale.place',{shiftId:shift,items:[{id:p2,quantity:1}],quoteHash:transferQuote.hash,method:'TRANSFER'})
assert.equal(Number((await api('cash')).totals.transfer),20000)
assert.equal((await q('select payment_method from win_cash_movements where id=$1',[transfer.cashMovementId]))[0].payment_method,'TRANSFER')
await reject(()=>api('quote',{items:[{id:p,quantity:3}]}),'SHOP_STOCK_INSUFFICIENT')
const barProduct=await scalar("select id v from win_products where business_unit='CAFE_BAR' limit 1")
await reject(()=>api('quote',{items:[{id:barProduct,quantity:1}]}),'SHOP_PRODUCT_INVALID')
await reject(()=>api('quote',{items:[{id:p,quantity:1},{id:p,quantity:1}]}),'SHOP_CART_INVALID')
const category=(await api('snapshot')).categories.find(c=>c.id===root)
await reject(()=>save('category.save',{id:root,name:category.name,active:false,expectedUpdatedAt:category.updated_at}),'SHOP_CATEGORY_IN_USE')
await reject(()=>save('stock.adjust',{productId:p,quantity:-100,note:'Conteo aislado'},admin),'SHOP_STOCK_INSUFFICIENT')
assert.equal(await count(),2)
// Real Postgres verifies competing employees cannot oversell or duplicate an in-flight request.
if(pgClient){
 const peer=new pg.Client({connectionString:process.env.SHOP_TEST_DATABASE_URL});await peer.connect()
 const competing=(await save('product.save',{...product,size:'S',sku:'TEST-S',initialQuantity:1})).id
 const items=[{id:competing,quantity:1}],quote=await api('quote',{items})
 const a={requestId:id(),shiftId:shift,items,quoteHash:quote.hash,method:'CASH'},b={...a,requestId:id()}
 const before=await scalar('select count(*)::int v from win_cash_movements')
 const results=await Promise.allSettled([api('sale.place',a),peer.query('select win_shop_api($1,$2,$3::jsonb) v',[rec,'sale.place',JSON.stringify(b)])])
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
 assert.ok(results.find(r=>r.status==='rejected').reason.message.includes('SHOP_STOCK_INSUFFICIENT'))
 assert.equal(await scalar('select count(*)::int v from win_cash_movements'),before+1)
 const dupe=(await save('product.save',{...product,size:'XS',sku:'TEST-XS',initialQuantity:1})).id
 const dItems=[{id:dupe,quantity:1}],dQuote=await api('quote',{items:dItems}),request={requestId:id(),shiftId:shift,items:dItems,quoteHash:dQuote.hash,method:'TRANSFER'}
 const duplicate=await Promise.all([api('sale.place',request),peer.query('select win_shop_api($1,$2,$3::jsonb) v',[rec,'sale.place',JSON.stringify(request)])])
 assert.equal(duplicate[0].id,duplicate[1].rows[0].v.id)
 assert.equal(await scalar('select sum(quantity_change)::int v from win_shop_stock_movements where product_id=$1',[dupe]),0)
 await peer.end()
}
const unknown=(await save('product.save',{...product,size:'XXL',sku:'TEST-UNKNOWN',unitCost:null,initialQuantity:null})).id
await reject(()=>api('quote',{items:[{id:unknown,quantity:1}]}),'SHOP_STOCK_UNKNOWN')
await save('stock.receive',{productId:unknown,quantity:2,unitCost:null,note:'Ingreso sin costo confirmado'})
await save('stock.receive',{productId:unknown,quantity:1,unitCost:10000,note:'Ingreso con costo confirmado'})
assert.equal((await api('snapshot')).products.find(p=>p.id===unknown).unitCost,null)
const lastQuote=await api('quote',{items:[{id:unknown,quantity:1}]})
const lastRequest={requestId:id(),shiftId:shift,items:[{id:unknown,quantity:1}],quoteHash:lastQuote.hash,method:'CASH'}
const beforeClose=await scalar('select count(*)::int v from win_cash_movements')
await q("update win_cash_shifts set status='CLOSED',closed_at=now(),closed_by=(select id from win_auth.login_accounts where username='demo-admin'),counted_cash=0 where id=$1",[shift])
await reject(()=>api('sale.place',lastRequest),'SHOP_SHIFT_REQUIRED')
assert.equal(await scalar('select count(*)::int v from win_cash_movements'),beforeClose)
assert.equal((await api('request.status',{requestId:lastRequest.requestId,expectedAction:'sale.place',expectedPayload:lastRequest})).state,'NOT_FOUND')
const anon=await scalar("select has_function_privilege('anon','win_shop_api(text,text,jsonb)','EXECUTE') v")
assert.equal(anon,false)
await q('set role service_role');assert.equal((await api('access')).allowed,true);await q('reset role')
console.log('PASS Shop: Reception catalog/categories/variants, cash+transfer into Reception once, stock once, immutable sale prices/costs, stale quotes, request recovery, roles and Bar isolation.')
await db.close()

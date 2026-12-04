import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {rpcFor} from '../src/demo/rpcRoute.js'
const base='6a09a1c281f3912cd28dabb0fb4067e8ba0e3eb2'
const original=p=>execFileSync('git',['show',base+':'+p],{encoding:'utf8'})
const {initializeDemo}=await import('data:text/javascript;base64,'+Buffer.from(original('src/demo/schema.js')).toString('base64'))
let client,maintenance,db,name
if(process.env.INT_TEST_DATABASE_URL){
 const url=new URL(process.env.INT_TEST_DATABASE_URL)
 assert.ok(['localhost','127.0.0.1'].includes(url.hostname),'Only isolated localhost databases')
 const {Client}=await import('pg');maintenance=new Client({connectionString:url.href});await maintenance.connect()
 name='int_test_'+crypto.randomUUID().replaceAll('-','');await maintenance.query('create database '+name);url.pathname='/'+name
 client=new Client({connectionString:url.href});await client.connect()
 db={query:(s,p)=>client.query(s,p),exec:s=>client.query(s),close:()=>client.end()}
}else db=new PGlite({extensions:{btree_gist,pgcrypto}})
const scalar=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p={},token='a'.repeat(64))=>{
 const {name,params}=rpcFor(action,p,token),e=Object.entries(params)
 await db.exec('set role service_role')
 try{return await scalar('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))}finally{await db.exec('reset role')}
}
const id=()=>crypto.randomUUID()
try{
 await initializeDemo(db,p=>original('supabase/'+p))
 // Supabase grants backend access to its extensions schema; reproduce that platform grant.
 await db.exec('grant usage on schema extensions to service_role')
 const today=await scalar('select win_config_today_()::text v')
 const shift=(await call('calendar.collection.context')).shift.id
 let booking=await call('calendar.create',{requestId:id(),kind:'RESERVA',date:today,court:'C4',start:'12:00',duration:90,customerName:'Upgrade isolated',phone:'1100000000',pricePolicy:'STANDARD'})
 await call('calendar.pay',{requestId:id(),id:booking.id,shiftId:shift,cash:90000,transfer:0})
 const product=(await call('bar.products')).products.find(p=>p.name==='Agua Manaos')
 const sale=await call('bar.order.place',{requestId:id(),items:[{id:product.id,quantity:1}],destination:'IMMEDIATE',method:'CASH',clientUnknown:true},'c'.repeat(64))
 const category=(await call('shop.category.save',{requestId:id(),name:'Upgrade isolated'},'b'.repeat(64))).id
 const shop=(await call('shop.product.save',{requestId:id(),name:'Upgrade isolated',categoryId:category,salePrice:20000,unitCost:8000,initialQuantity:3},'b'.repeat(64))).id
 const quote=await call('shop.quote',{items:[{id:shop,quantity:1}]},'b'.repeat(64))
 await call('shop.sale.place',{requestId:id(),shiftId:shift,items:[{id:shop,quantity:1}],quoteHash:quote.hash,method:'CASH'},'b'.repeat(64))
 const tables=(await db.query(`select table_name,array_agg(column_name::text order by ordinal_position) cols from information_schema.columns where table_schema='public' and table_name like 'win_%' and table_name in(select tablename from pg_tables where schemaname='public') group by table_name`)).rows
 const snapshots=async()=>{
  const out={}
  for(const t of tables){const cols=t.cols.map(c=>'"'+c+'"').join(',');out[t.table_name]=await scalar(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) v from(select ${cols} from public."${t.table_name}") t`)}
  return out
 }
 const before=await snapshots(),receptionBefore=await call('ops.overview'),shopBefore=await call('shop.cash',{},'b'.repeat(64))
 const files=['20261203020713_win_bar_products_finance.sql','20261204034215_win_admin_financial_consolidation.sql']
 await db.exec('begin')
 for(const f of files)await db.exec(readFileSync(new URL('../supabase/migrations/'+f,import.meta.url),'utf8'))
 await db.exec('commit')
 assert.deepEqual(await snapshots(),before,'Every existing row and column survives upgrade')
 assert.deepEqual((await call('ops.overview')).totals,receptionBefore.totals)
 assert.deepEqual((await call('shop.cash',{},'b'.repeat(64))).totals,shopBefore.totals)
 const movement=await scalar("select id v from win_bar_cash_movements where order_id=$1 and kind='SALE'",[sale.id])
 await call('bar.inventory.finance.adjust',{requestId:id(),kind:'METHOD',movementId:movement,method:'TRANSFER',note:'Isolated upgrade correction'})
 await call('bar.inventory.finance.adjust',{requestId:id(),kind:'REFUND',orderId:sale.id,amount:400,method:'TRANSFER',note:'Isolated upgrade refund'})
 const native=await scalar("select jsonb_build_object('cash',coalesce(sum(amount_signed) filter(where payment_method='CASH'),0),'transfer',coalesce(sum(amount_signed) filter(where payment_method='TRANSFER'),0)) v from win_bar_cash_movements")
 const ledger=await scalar("select jsonb_build_object('cash',coalesce(sum(amount_signed) filter(where payment_method='CASH'),0),'transfer',coalesce(sum(amount_signed) filter(where payment_method='TRANSFER'),0)) v from win_admin_ledger where source='LIVE_BAR_NATIVE'")
 assert.deepEqual(ledger,native);assert.equal(Number(ledger.cash),0);assert.equal(Number(ledger.transfer),1600)
 assert.deepEqual((await call('ops.overview')).totals,receptionBefore.totals)
 assert.deepEqual((await call('shop.cash',{},'b'.repeat(64))).totals,shopBefore.totals)
 console.log('PASS INT-01: upgrade from exact main; '+tables.length+' tables preserved; Bar/Admin match; Reception/Shop unchanged')
}finally{await db.close();if(maintenance){await maintenance.query('drop database '+name);await maintenance.end()}}

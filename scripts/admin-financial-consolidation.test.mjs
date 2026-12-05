import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
const source=path=>readFileSync(new URL('../supabase/'+path,import.meta.url),'utf8')
const patch=source('operations/admin-financial-consolidation.sql')
assert.equal(patch.split('-- ADM-00:')[0],source('operations/reports.sql').split('-- Capacidad real')[0])
const admin='a'.repeat(64),bar='c'.repeat(64),uuid=()=>crypto.randomUUID()
const results=[]
for(const upgrade of [true,false]){
 let db,cleanup
 if(process.env.ADM_TEST_DATABASE_URL){
  const url=new URL(process.env.ADM_TEST_DATABASE_URL)
  assert.ok(['127.0.0.1','localhost'].includes(url.hostname),'Sólo se permiten bases de prueba locales')
  const {Client,types}=await import('pg');types.setTypeParser(20,Number)
  const maintenance=new Client({connectionString:url.href});await maintenance.connect()
  const name='adm_test_'+uuid().replaceAll('-','')
  await maintenance.query('create database '+name)
  url.pathname='/'+name
  const client=new Client({connectionString:url.href});await client.connect()
  db={query:(s,p)=>client.query(s,p),exec:s=>client.query(s.replace(/create role (anon|authenticated|service_role)( bypassrls)?;/g,(_,role,flags)=>`do $role$ begin if not exists(select 1 from pg_roles where rolname='${role}') then create role ${role}${flags||''};end if;end $role$;`)),close:()=>client.end()}
  cleanup=async()=>{await maintenance.query('drop database '+name);await maintenance.end()}
 }else db=new PGlite({extensions:{btree_gist,pgcrypto}})
 const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
 const call=async(action,p={},token=admin)=>{
  const {name,params}=rpcFor(action,p,token),entries=Object.entries(params)
  await db.exec('set role service_role')
  try{return await sql('select public.'+name+'('+entries.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',entries.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))}finally{await db.exec('reset role')}
 }
 const inv=(a,p={})=>call('bar.inventory.'+a,p)
 const mut=(a,p={})=>inv(a,{requestId:uuid(),...p})
 // Simulate the installed pre-ADM-00 view without changing demo sources.
 await initializeDemo(db,path=>{
  if(upgrade&&['operations/events.sql','operations/events-overnight.sql'].includes(path))return ''
  let s=source(path)
  if(upgrade&&path==='operations/manual-mode.sql'){
   s=s.replace('m.occurred_at,k.kind,','m.occurred_at,m.kind,').replaceAll('case k.kind','case m.kind').replaceAll('else k.kind','else m.kind')
   s=s.replace(/    left join public.win_bar_cash_movements original[^\n]*\n/,'').replace(/    cross join lateral\(select public.win_admin_bar_kind_[^\n]*\n/,'')
  }
  return s
 })
 const today=await sql('select win_config_today_()::text v')
 const report=()=>call('ops.admin',{start:today,end:today})
 const product=(await call('bar.products')).products.find(p=>p.name==='Agua Manaos')
 const place=(method='CASH')=>call('bar.order.place',{requestId:uuid(),items:[{id:product.id,quantity:1}],destination:'IMMEDIATE',method,clientUnknown:true},bar)
 const movement=orderId=>sql("select id v from win_bar_cash_movements where order_id=$1 and kind='SALE'",[orderId])
 const originals=()=>sql(`select jsonb_build_object(
  'cash',(select jsonb_agg(to_jsonb(m) order by id) from win_bar_cash_movements m),
  'payments',(select jsonb_agg(to_jsonb(p) order by id) from win_bar_order_payments p),
  'adjustments',(select jsonb_agg(to_jsonb(a) order by id) from win_bar_finance_adjustments a),
  'audit',(select jsonb_agg(to_jsonb(a) order by id) from win_bar_inventory_audit a),
  'stock',(select jsonb_agg(to_jsonb(s) order by id) from win_bar_stock_movements s),
  'reception',(select jsonb_agg(to_jsonb(m) order by id) from win_cash_movements m),
  'shop',(select jsonb_agg(to_jsonb(s) order by id) from win_shop_sales s)) v`)
 const independent=await sql("select jsonb_agg(to_jsonb(l) order by id) v from win_ops_ledger l")
 const sale=await place(),saleId=await movement(sale.id)
 const original=await sql('select to_jsonb(m) v from win_bar_cash_movements m where id=$1',[saleId])
 const correction={requestId:uuid(),kind:'METHOD',movementId:saleId,method:'TRANSFER',note:'Medio de pago registrado por error'}
 await inv('finance.adjust',correction);await inv('finance.adjust',correction)
 const refund={requestId:uuid(),kind:'REFUND',orderId:sale.id,amount:400,method:'TRANSFER',note:'Devolución parcial de prueba'}
 await inv('finance.adjust',refund);await inv('finance.adjust',refund)
 if(upgrade){
  const broken=await report()
  assert.equal(broken.methods.find(m=>m.method==='CASH').collected,2000)
  assert.equal(broken.methods.find(m=>m.method==='TRANSFER').collected,-400)
  const before=await originals()
  await db.exec(patch);await db.exec(patch)
  assert.deepEqual(await originals(),before,'El parche no altera ningún asiento, pago, auditoría, stock o venta')
 }
 const check=async(expected)=>{
  const r=await report(),b=(await inv('finance.snapshot',{start:today,end:today})).summary
  for(const [method,key] of [['CASH','cash'],['TRANSFER','transfer'],['CARD','card']])assert.equal(Number(r.methods.find(m=>m.method===method)?.collected||0),Number(b[key]),method)
  for(const key of ['collected','expenses','withdrawals'])assert.equal(Number(r.totals[key]),Number(b[key]),key)
  for(const [key,value] of Object.entries(expected||{}))assert.equal(Number(r.totals[key]),value,key)
  assert.equal(r.totals.result,r.totals.collected-r.totals.expenses)
  for(const key of ['collected','expenses']){
   assert.equal(r.daily.reduce((sum,d)=>sum+d[key],0),r.totals[key])
   assert.equal(r.categories.reduce((sum,d)=>sum+d[key],0),r.totals[key])
   assert.equal(r.methods.reduce((sum,d)=>sum+d[key],0),r.totals[key])
  }
  assert.equal(await sql('select count(*)=count(distinct id) v from win_admin_ledger'),true)
  return r
 }
 let r=await check({collected:1600,expenses:0,withdrawals:0})
 assert.equal(r.methods.find(m=>m.method==='CASH').collected,0)
 assert.equal(r.methods.find(m=>m.method==='TRANSFER').collected,1600)
 assert.deepEqual(await sql('select to_jsonb(m) v from win_bar_cash_movements m where id=$1',[saleId]),original)
 assert.equal(await sql('select count(*)::int v from win_bar_cash_movements where order_id=$1',[sale.id]),4)
 // Repeated method changes, card receipts and full void after corrections.
 const second=await place('CASH'),secondId=await movement(second.id)
 await mut('finance.adjust',{kind:'METHOD',movementId:secondId,method:'TRANSFER',note:'Primera corrección de medio'})
 const corrected=await sql("select id v from win_bar_cash_movements where order_id=$1 and kind='CORRECTION'",[second.id])
 await mut('finance.adjust',{kind:'METHOD',movementId:corrected,method:'CARD',note:'Segunda corrección de medio'})
 await check({collected:3600})
 await mut('finance.adjust',{kind:'VOID',orderId:second.id,restock:true,note:'Venta cargada por error'})
 await check({collected:1600})
 const shift=(await inv('cash.state')).shift
 for(const method of ['CASH','TRANSFER'])for(const kind of ['EXPENSE','WITHDRAWAL']){
  const before=await originals()
  const out=(await mut('cash.out',{shiftId:shift.id,kind,method,amount:500.25,note:'Egreso de prueba aislada'})).id
  await check({[kind==='EXPENSE'?'expenses':'withdrawals']:500.25})
  const reverse={requestId:uuid(),kind:'REVERSE',movementId:out,note:'Egreso duplicado por error'}
  await inv('finance.adjust',reverse);await inv('finance.adjust',reverse)
  await check({collected:1600,expenses:0,withdrawals:0})
  assert.equal(await sql('select count(*)::int v from win_bar_cash_movements where reverses_id=$1',[out]),1)
  assert.notDeepEqual(await originals(),before)
 }
 const mixed=await call('bar.order.place',{requestId:uuid(),items:[{id:product.id,quantity:1}],destination:'COURT',court:'C4',courtDate:today,courtStart:'12:00',clientUnknown:false},bar)
 for(const [method,amount] of [['CASH',900],['TRANSFER',1100]])await call('bar.order.pay',{requestId:uuid(),orderId:mixed.id,method,amount},bar)
 await mut('finance.adjust',{kind:'REFUND',orderId:mixed.id,amount:400,method:'TRANSFER',note:'Reintegro de una venta mixta'})
 await check({collected:3200,expenses:0,withdrawals:0})
 // The deployed upgrade and demo are equivalent, including report category labels.
 r=await check({collected:3200,expenses:0,withdrawals:0})
 results.push({totals:r.totals,methods:r.methods.sort((a,b)=>a.method.localeCompare(b.method)),categories:r.categories.sort((a,b)=>(a.kind+a.category).localeCompare(b.kind+b.category))})
 assert.deepEqual(await sql("select jsonb_agg(to_jsonb(l) order by id) v from win_ops_ledger l"),independent)
 const beforeReapply=await originals(),view=await sql("select pg_get_viewdef('win_admin_ledger'::regclass,true) v")
 await db.exec(patch);await db.exec(patch)
 assert.deepEqual(await originals(),beforeReapply)
 assert.equal(await sql("select pg_get_viewdef('win_admin_ledger'::regclass,true) v"),view)
 // Reconciliation preserves the legacy/native deduplication guard.
 await db.exec('begin')
 try{
  await db.query(`insert into win_cash_movements(request_id,shift_id,recorded_by,kind,business_unit,payment_method,amount_signed,reference_type,reference_id)
   select request_id,(select id from win_cash_shifts where status='OPEN'),recorded_by,kind,'CAFE_BAR',payment_method,amount_signed,'BAR_ORDER',order_id::text
   from win_bar_cash_movements where id=$1`,[saleId])
  assert.equal((await report()).totals.collected,3200,'Un cobro representado en ambos libros se cuenta una sola vez')
  assert.equal(await sql("select count(*)::int v from win_admin_ledger where id=$1",['bar-native:'+saleId]),0)
 }finally{await db.exec('rollback')}
 // A reversal belongs to its own local business day, even across midnight.
 await db.exec('begin')
 try{
  const dated=await sql(`insert into win_bar_cash_movements(request_id,shift_id,recorded_by,kind,payment_method,amount_signed,occurred_at,note)
   values($1,$2,$3,'EXPENSE','CASH',-12.34,($4::date::timestamp at time zone 'America/Argentina/Buenos_Aires')-interval '1 second','Prueba de fecha') returning id v`,[uuid(),shift.id,original.recorded_by,today])
  await db.query(`insert into win_bar_cash_movements(request_id,shift_id,recorded_by,kind,payment_method,amount_signed,occurred_at,reverses_id,note)
   values($1,$2,$3,'REVERSAL','CASH',12.34,$4::date::timestamp at time zone 'America/Argentina/Buenos_Aires',$5,'Reversión de fecha')`,[uuid(),shift.id,original.recorded_by,today,dated])
  const yesterday=await sql('select ($1::date-1)::text v',[today])
  assert.equal((await call('ops.admin',{start:yesterday,end:yesterday})).totals.expenses,12.34)
  assert.equal((await report()).totals.expenses,-12.34)
  assert.equal((await call('ops.admin',{start:yesterday,end:today})).totals.expenses,0)
  assert.equal(Number((await inv('finance.snapshot',{start:today,end:today})).summary.expenses),-12.34)
 }finally{await db.exec('rollback')}
 assert.deepEqual(await originals(),beforeReapply)
 for(const role of ['anon','authenticated']){
  assert.equal(await sql("select has_table_privilege($1,'public.win_admin_ledger','SELECT') v",[role]),false)
  assert.equal(await sql("select has_function_privilege($1,'public.win_admin_bar_kind_(text,uuid,text)','EXECUTE') v",[role]),false)
 }
 await db.close()
 if(cleanup)await cleanup()
 console.log('PASS '+(upgrade?'actualización SQL existente':'inicialización demo')+': caso $2.000 → transferencia → devolución $400; correcciones sucesivas, tarjeta, anulación, egresos revertidos, auditoría e idempotencia')
}
assert.deepEqual(results[0],results[1],'Backend actualizado y demo ofrecen los mismos resultados')
console.log('PASS equivalencia exacta de totales, medios y categorías entre actualización SQL y demo')

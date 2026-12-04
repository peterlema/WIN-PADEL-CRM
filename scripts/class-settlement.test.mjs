import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
import {classSettlement,withClassSettlements} from '../src/classSettlement.js'
const db=new PGlite({extensions:{btree_gist,pgcrypto}}),source=p=>readFileSync(new URL('../supabase/'+p,import.meta.url),'utf8')
const rec='b'.repeat(64),uuid=()=>crypto.randomUUID()
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p={})=>{const {name,params}=rpcFor(action,p,rec),e=Object.entries(params);return sql('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))}
try{
 await initializeDemo(db,source);await db.exec('set role service_role')
 const sh=(await call('ops.overview')).shift,date=await sql('select ($1::date-1)::text v',[sh.business_date]),teacher=(await call('ops.context',{date})).coaches.find(c=>c.active)
 const create=async start=>{const b=await call('calendar.create',{requestId:uuid(),kind:'CLASE',date,court:'C1',start,duration:60,teacherId:teacher.id,lesson:{participants:2,classKind:'TRADICIONAL'}});await call('calendar.confirm',{requestId:uuid(),id:b.id});return b.id}
 const first=await create('08:00'),second=await create('09:00')
 const rows=async()=>{const r=await call('calendar.range',{start:date,end:date});return r.rows.filter(b=>[first,second].includes(b.id))}
 const enriched=async()=>withClassSettlements(await rows(),{start:date,end:date},call)
 assert.deepEqual((await enriched()).map(r=>r.classSettlement.status),['PENDING','PENDING'])
 const save=async(cash,amount)=>call('ops.save',{requestId:uuid(),type:'RENDICION',shiftId:sh.id,date:sh.business_date,teacherId:teacher.id,cash,transfer:0,refundCash:0,receipts:[],allocations:amount?[{date,amount}]:[],note:'Rendición aislada de prueba'})
 await save(1000,0)
 assert.ok((await enriched()).every(r=>r.classSettlement.status==='PENDING'),'Un saldo a favor global no es una aplicación a esta fecha')
 await save(0,500)
 assert.ok((await enriched()).every(r=>r.classSettlement.status==='PARTIAL'),'No asignar un pago parcial arbitrariamente a una clase')
 const pending=Number((await call('ops.balance',{teacherId:teacher.id})).days.find(d=>d.date===date).pending)
 const full=await save(pending,pending)
 let result=await enriched();assert.ok(result.every(r=>r.classSettlement.status==='SETTLED'))
 const report=await call('ops.teacher.history',{teacherId:teacher.id,start:date,end:date})
 assert.equal(classSettlement({...result[0],status:'SCHEDULED'},report),null)
 assert.equal(classSettlement({...result[0],kind:'RESERVA'},report),null)
 assert.equal(classSettlement(result[0],{...report,receipts:[]}),null,'Sin aplicación no inferir rendición por saldo global cero')
 assert.equal(classSettlement(result[0],{...report,balance:{...report.balance,teacherId:uuid()}}).status,'UNKNOWN')
 assert.equal(classSettlement(result[0],{...report,classes:[]}).status,'UNKNOWN','No marcar una clase ajena a la jornada registrada')
 await call('ops.control',{requestId:uuid(),action:'void',id:full.id,note:'Rendición anulada en prueba aislada'})
 assert.ok((await enriched()).every(r=>r.classSettlement.status==='PARTIAL'),'Una rendición anulada deja de marcar la jornada como rendida')
 const before=await sql("select jsonb_build_object('movements',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'operations',(select jsonb_agg(to_jsonb(x) order by id) from win_ops_records x),'allocations',(select jsonb_agg(to_jsonb(x) order by settlement_id,activity_date) from win_ops_allocations x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x)) v")
 const calls=[];await withClassSettlements(await rows(),{start:date,end:date},async(a,p)=>{calls.push(a);return call(a,p)})
 assert.deepEqual(calls,['ops.teacher.history'],'Una consulta por profesor, sin llamadas por cada clase')
 assert.ok((await withClassSettlements(await rows(),{start:date,end:date},async()=>{throw Error('Sin conexión')})).every(r=>r.classSettlement.status==='UNKNOWN'))
 assert.deepEqual(await sql("select jsonb_build_object('movements',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'operations',(select jsonb_agg(to_jsonb(x) order by id) from win_ops_records x),'allocations',(select jsonb_agg(to_jsonb(x) order by settlement_id,activity_date) from win_ops_allocations x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x)) v"),before)
 console.log('PASS rendición por jornada: pendiente, crédito sin aplicar, parcial, completa, anulación, consulta fallida y lectura sin movimientos')
}finally{await db.close()}

import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'
import {groupTeacherDays,settlementPreview,assignSettlement} from '../src/settlementUtils.js'
import {parseMoneyInput} from '../src/money.js'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'
process.on('uncaughtException',e=>{console.error('FAIL',e.message,e.code,e.where||'');process.exit(1)})
const db=new PGlite({extensions:{btree_gist,pgcrypto}}),source=p=>readFileSync(new URL('../supabase/'+p,import.meta.url),'utf8')
await initializeDemo(db,source)
const rec='b'.repeat(64),uuid=()=>crypto.randomUUID()
const sql=async(s,p=[])=>(await db.query(s,p)).rows[0]?.v
const call=async(action,p={},token=rec)=>{const{name,params}=rpcFor(action,p,token),e=Object.entries(params);return sql('select public.'+name+'('+e.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',e.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))}
try{
 await db.exec('set role service_role')
 const shift=(await call('ops.overview')).shift,day=shift.business_date,yesterday=await sql('select ($1::date-1)::text v',[day])
 const teacher=(await call('ops.context',{date:day})).coaches.find(c=>c.active)
 for(const [start,participants] of [['08:00',2],['09:00',2],['10:00',1]]){
  const b=await call('calendar.create',{requestId:uuid(),kind:'CLASE',date:yesterday,court:'C1',start,duration:60,teacherId:teacher.id,lesson:{participants,classKind:'TRADICIONAL'}})
  await call('calendar.confirm',{requestId:uuid(),id:b.id})
 }
 const history=()=>call('ops.teacher.history',{teacherId:teacher.id,start:yesterday,end:day})
 const financial=()=>sql("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x),'bar',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_cash_movements x)) v")
 const before=await financial(),report=await history(),rows=groupTeacherDays(report)
 assert.equal(rows.length,1);assert.match(rows[0].summary,/2 clases de 2 alumnos/);assert.match(rows[0].summary,/1 clase de 1 alumno/)
 assert.equal(rows[0].classes.length,3);assert.equal(rows[0].due,report.classes.reduce((s,r)=>s+Number(r.winNet),0))
 const original=structuredClone(report);groupTeacherDays(report);assert.deepEqual(report,original)
 const server=await createServer({server:{middlewareMode:true},appType:'custom'})
 try{
  const {TeacherHistoryDays}=await server.ssrLoadModule('/src/components/TeacherClassHistory.jsx')
  const html=renderToStaticMarkup(React.createElement(TeacherHistoryDays,{report}))
  assert.ok(html.includes('2 clases de 2 alumnos'));assert.ok(html.includes('1 clase de 1 alumno'))
  assert.ok(html.includes('Ver detalle de clases y rendiciones'));assert.ok(html.includes('08:00'))
 }finally{await server.close()}
 let balance=await call('ops.balance',{teacherId:teacher.id})
 let draft={type:'RENDICION',teacherId:teacher.id,shiftId:shift.id,date:day,cash:'20.000',transfer:'10.000',refundCash:'',allocations:{},receipts:[],note:''}
 draft.allocations=assignSettlement(balance,draft)
 assert.equal(parseMoneyInput(draft.allocations[yesterday]),30000)
 assert.equal(settlementPreview(balance,draft).valid,true)
 assert.equal(settlementPreview({...balance,teacherId:uuid()},draft).valid,false)
 assert.equal(settlementPreview(balance,{...draft,cash:'1,2,3'}).valid,false)
 assert.equal(settlementPreview(balance,{...draft,allocations:{[yesterday]:Number(balance.days[0].pending)+1}}).valid,false)
 assert.deepEqual(await financial(),before,'Consultar historia, ingresar importes y asignar borradores no escribe dinero ni stock')
 const save=async d=>{const p={...d,requestId:uuid(),cash:parseMoneyInput(d.cash,{empty:0}),transfer:parseMoneyInput(d.transfer,{empty:0}),refundCash:parseMoneyInput(d.refundCash,{empty:0}),allocations:Object.entries(d.allocations).filter(([,v])=>v!==''&&parseMoneyInput(v)!==0).map(([date,amount])=>({date,amount:parseMoneyInput(amount)}))};await call('ops.save',p);return p}
 const payment=await save(draft),after=await financial();await call('ops.save',payment);assert.deepEqual(await financial(),after)
 let paidHistory=await history(),paidDays=groupTeacherDays(paidHistory)
 assert.equal(paidDays[0].allocated,30000);assert.equal(paidDays[0].pending,rows[0].due-30000)
 assert.equal(paidDays[0].receipts[0].activityDate,yesterday);assert.equal(paidDays[0].receipts[0].paymentDate,day)
 assert.equal(Number((await call('ops.overview')).totals.transferReceived),10000)
 balance=await call('ops.balance',{teacherId:teacher.id})
 const due=Number(balance.days[0].pending)
 draft={...draft,cash:String(due+5000),transfer:'',allocations:{}}
 draft.allocations=assignSettlement(balance,draft)
 assert.equal(settlementPreview(balance,draft).creditAfter,5000)
 await save(draft)
 balance=await call('ops.balance',{teacherId:teacher.id});assert.equal(Number(balance.credit),5000)
 const refund={...draft,cash:'',transfer:'',allocations:{},refundCash:'2.000'}
 assert.equal(settlementPreview(balance,refund).valid,true)
 assert.equal(settlementPreview(balance,{...refund,cash:'100'}).valid,false)
 await save(refund)
 assert.equal(Number((await call('ops.balance',{teacherId:teacher.id})).credit),3000)
 const extra=await call('calendar.create',{requestId:uuid(),kind:'CLASE',date:yesterday,court:'C1',start:'11:00',duration:60,teacherId:teacher.id,lesson:{participants:1,classKind:'TRADICIONAL'}})
 await call('calendar.confirm',{requestId:uuid(),id:extra.id})
 balance=await call('ops.balance',{teacherId:teacher.id})
 const useCredit={...draft,cash:'',transfer:'',refundCash:'',allocations:{}}
 useCredit.allocations=assignSettlement(balance,useCredit)
 assert.equal(settlementPreview(balance,useCredit).valid,true)
 assert.equal(settlementPreview(balance,useCredit).assigned,3000)
 const beforeCredit=await financial();await save(useCredit)
 assert.deepEqual(await financial(),beforeCredit,'Aplicar saldo a favor no vuelve a ingresar dinero ni toca stock')
 assert.equal(Number((await call('ops.balance',{teacherId:teacher.id})).credit),0)
 assert.equal(Number((await call('bar.inventory.cash.state',{},'a'.repeat(64))).totals.cashExpected),50000)
 assert.equal(parseMoneyInput(assignSettlement({credit:0.5,days:[{date:day,pending:1000.5}]},{cash:'1.000',transfer:'',allocations:{}})[day]),1000.5)
 assert.equal(settlementPreview({teacherId:teacher.id,credit:0,days:[{date:day,pending:-500}],balance:-500},{...draft,cash:'',transfer:'',refundCash:'',allocations:{[day]:'-500'}}).creditAfter,500)
 console.log('PASS rendición: 2 clases dobles y 1 individual, historial por actividad/cobro, asignación explícita mixta y parcial, excedente, saldo a favor, devolución separada, revisión obsoleta e importes inválidos, centavos, idempotencia y Caja Bar intacta')
}finally{await db.close()}

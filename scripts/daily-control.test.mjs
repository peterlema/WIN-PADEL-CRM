import assert from 'node:assert/strict'
import {test} from 'node:test'
import {buildDay,effectiveReview,evidenceKey,localDate,validDate} from '../src/features/daily-control/model.js'
import {loadDailyControl} from '../src/features/daily-control/data.js'
import {createMemoryReviewRepository} from '../src/features/daily-control/reviewMemory.js'
import {dailyControlFixture,fixtureApi,fixtureDate as date} from './fixtures/daily-control.js'

test('Recepción / Shop comparten arqueo; Bar permanece independiente; no duplica fondos',()=>{
 const day=buildDay(date,dailyControlFixture())
 assert.equal(day.shifts.length,2);assert.equal(day.reception.length,1);assert.equal(day.barShifts.length,1)
 assert.equal(day.reception[0].expectedCash,11500);assert.equal(day.barShifts[0].expectedCash,4500)
 assert.equal(day.collections.find(r=>r.unit==='SHOP').collected,2000)
 assert.equal(day.collections.find(r=>r.unit==='COURTS').collected,9500)
 assert.equal(day.totals.collected,15000);assert.equal(day.totals.withdrawals,2000)
 assert.equal(day.coverageComplete,false)
})
test('sumas de presentación conservan centavos y unidades desconocidas',()=>{
 const source=dailyControlFixture();source.report.categories=[{unit:'FUTURE',collected:0.1,expenses:0},{unit:'FUTURE',collected:0.2,expenses:0}]
 assert.equal(buildDay(date,source).collections[0].collected,0.3)
})
test('pendientes: marca enviada, pagos mixtos, anulados y duplicados',()=>{
 const s=dailyControlFixture(),row=s.history.rows[0]
 row.payments.push({id:'cash-part',amount:3000,method:'CASH'},row.payments[0])
 s.history.rows.push({...row,id:'void',status:'VOID',payments:[{id:'void',method:'TRANSFER',amount:500,receipt:{sent:false}}]})
 let d=buildDay(date,s);assert.equal(d.pendingReceipts.length,1)
 row.payments[0].receipt.sent=true
 d=buildDay(date,s);assert.equal(d.pendingReceipts.length,0)
})
test('rendición filtra jornada de actividad; no trae saldo global de otro día',()=>{
 const s=dailyControlFixture(),d=buildDay(date,s)
 assert.equal(d.teachers.length,1);assert.equal(d.teachers[0].pending,20000)
 s.report.academy[0].balance.days[0].pending=0
 assert.equal(buildDay(date,s).teachers.length,0)
})
test('turnos abiertos, diferencias y arqueos desconocidos nunca significan conciliada',()=>{
 const s=dailyControlFixture();s.control.shifts[0].cashDifference=-100;s.bar.shifts[0].status='OPEN'
 let d=buildDay(date,s);assert.equal(d.differences.length,1);assert.equal(d.open.length,1);assert.equal(d.headline,'Requiere atención')
 s.control.shifts[0].cashDifference=null
 assert.ok(buildDay(date,s).alerts.some(a=>a.includes('sin datos completos')))
})
test('Bar: conserva turnos que intersectan el día, incluso anteriores y más de 50',()=>{
 assert.equal(localDate('2026-12-06T01:30:00Z'),date)
 const s=dailyControlFixture();s.bar.shifts[0].opened_at='2026-12-06T01:30:00Z'
 let d=buildDay(date,s);assert.equal(d.barShifts.length,1)
 s.bar.shifts[0].opened_at='2026-12-04T23:00:00Z'
 d=buildDay(date,s);assert.equal(d.barShifts.length,1)
 s.bar.shifts=Array.from({length:51},(_,i)=>({...s.bar.shifts[0],id:'b'+i}))
 d=buildDay(date,s);assert.equal(d.barShifts.length,51);assert.ok(d.warnings.some(w=>w.includes('turno completo')))
})
test('faltantes de fuentes no se convierten en totales cero',async()=>{
 const s=dailyControlFixture(),base=fixtureApi(s)
 const d=await loadDailyControl(date,async(a,p)=>{if(a==='ops.admin')throw new Error('Sin conexión');return base(a,p)})
 assert.equal(d.totals,null);assert.equal(d.collections,null);assert.ok(d.warnings.some(w=>w.includes('Sin conexión')))
 await assert.rejects(()=>loadDailyControl(date,async()=>{throw new Error('Fuera de servicio')}),/Fuera de servicio/)
})
test('historial pagina más de 100 filas y no consulta escrituras',async()=>{
 const s=dailyControlFixture(),calls=[]
 s.history.rows=Array.from({length:205},(_,i)=>({...s.history.rows[0],id:'row'+i,payments:[{...s.history.rows[0].payments[0],id:'payment'+i}]}));s.history.total=205
 const base=fixtureApi(s)
 const d=await loadDailyControl(date,async(a,p)=>{calls.push([a,p]);return base(a,p)})
 assert.equal(d.pendingReceipts.length,205)
 assert.deepEqual(calls.filter(([a])=>a==='ops.history').map(([,p])=>p.offset),[0,100,200])
 assert.ok(calls.every(([a])=>['ops.admin','admin.control','bar.inventory.finance.snapshot','ops.history'].includes(a)))
})
test('historial inconsistente o duplicado genera aviso de cobertura',async()=>{
 const s=dailyControlFixture(),base=fixtureApi(s)
 const d=await loadDailyControl(date,async(a,p)=>a==='ops.history'?{rows:s.history.rows,total:500}:base(a,p))
 assert.ok(d.warnings.some(w=>w.includes('cambió durante la lectura')))
})
test('evidencia estable frente a orden y sensible a cambios compensados y comprobantes',()=>{
 const s=dailyControlFixture(),a=buildDay(date,s)
 s.report.recent.reverse();assert.equal(buildDay(date,s).key,a.key)
 s.report.recent[0].note='Observación modificada';assert.notEqual(buildDay(date,s).key,a.key)
 const b=buildDay(date,s);s.history.rows[0].payments[0].receipt.sent=true
 assert.notEqual(buildDay(date,s).key,b.key)
})
test('revisión: responsable, fecha, auditoría, invalidación de revisada y observada',async()=>{
 const repo=createMemoryReviewRepository({actor:'Administración aislada',now:()=>date+'T23:00:00Z'}),key=evidenceKey({amount:100})
 let r=await repo.save({date,status:'REVIEWED',note:'Control realizado',requestId:'one',key,expectedVersion:0})
 assert.equal(effectiveReview(r.latest,key).status,'REVIEWED');assert.equal(r.audit[0].responsible,'Administración aislada')
 assert.equal(effectiveReview(r.latest,'modified').status,'PENDING')
 r=await repo.save({date,status:'OBSERVED',note:'Revisar comprobante',requestId:'two',key,expectedVersion:1})
 assert.equal(r.audit.length,2);assert.equal(effectiveReview(r.latest,key).status,'OBSERVED')
 assert.equal(effectiveReview(r.latest,'modified').status,'PENDING')
 assert.equal((await repo.get('2026-12-04')).latest,null)
})
test('revisión: idempotencia, concurrencia y observación obligatoria',async()=>{
 const repo=createMemoryReviewRepository(),p={date,status:'OBSERVED',note:'Revisar transferencia',requestId:'one',key:'key',expectedVersion:0}
 const r=await repo.save(p);assert.deepEqual(await repo.save(p),r)
 await assert.rejects(()=>repo.save({...p,note:'Otro motivo'}),/otros datos/)
 await assert.rejects(()=>repo.save({...p,requestId:'two'}),/Otra persona/)
 await assert.rejects(()=>repo.save({...p,requestId:'two',expectedVersion:1,note:'x'}),/cinco/)
 assert.equal((await repo.get(date)).audit.length,1)
})
test('fechas inválidas no disparan consultas',async()=>{
 for(const d of ['','2026-02-30','05/12/2026']){assert.equal(validDate(d),false);await assert.rejects(()=>loadDailyControl(d,()=>{assert.fail('No debe consultar')}),/válida/)}
 assert.equal(validDate(date),true)
})
test('un conflicto entre arqueo heredado y reporte no muestra diferencia cero',()=>{
 const s=dailyControlFixture();s.report.shifts=[{id:'reception-1',expected_cash:10500}]
 const d=buildDay(date,s)
 assert.equal(d.reception[0].sourceConflict,true);assert.equal(d.reception[0].expectedCash,null)
 assert.equal(d.reception[0].cashDifference,null);assert.ok(d.alerts.some(a=>a.includes('sin datos completos')))
})
test('invalidación en memoria es auditada y no revive una revisión al restaurar valores',async()=>{
 const repo=createMemoryReviewRepository(),key='original'
 await repo.save({date,status:'REVIEWED',note:'Verificado',requestId:'r',key,expectedVersion:0})
 let record=await repo.observe(date,'changed')
 assert.equal(record.version,2);assert.equal(record.audit[1].status,'PENDING')
 record=await repo.observe(date,key)
 assert.equal(effectiveReview(record.latest,key).status,'PENDING')
 assert.equal(record.audit.length,2)
})

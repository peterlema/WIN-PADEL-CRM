import {useEffect,useRef,useState} from 'react'
import {callApi} from '../../api.js'
import {formatMoney} from '../../money.js'
import Modal from '../../components/Modal.jsx'
import useActionLock from '../../components/useActionLock.js'
import {loadDailyControl} from './data.js'
import {displayDate,displayStamp,displayTime,effectiveReview,kinds,localDate,methods,reviewLabels,units,validDate} from './model.js'
import './daily-control.css'

const money=value=>formatMoney(value,'Sin dato')
const emptyReview=()=>({latest:null,audit:[],version:0})
function Grid({caption,head,rows}) {
 return <div className="dc-scroll"><table><caption>{caption}</caption><thead><tr>{head.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v??'—'}</td>)}</tr>)}</tbody></table>{!rows.length&&<p>Sin registros en la consulta disponible.</p>}</div>
}
function Cashbox({name,shifts,available,children}) {
 const open=shifts.filter(s=>s.status==='OPEN').length
 const difference=shifts.some(s=>s.status==='CLOSED' && s.cashDifference!=null && Number(s.cashDifference)!==0)
 return <section className="dc-cashbox"><div className="dc-line"><h3>{name}</h3><span className={'dc-badge '+(open||difference||!available?'attention':'neutral')}>{!available?'Consulta no disponible':open?`${open} abierto(s)`:difference?'Diferencias':shifts.length?`${shifts.length} cerrado(s)`:'Sin turnos disponibles'}</span></div>{children}
  {shifts.map(s=><details key={s.id} className="dc-shift"><summary><span>{s.responsible||'Sin responsable'} · {displayTime(s.openedAt)}–{displayTime(s.closedAt)}</span><b>{s.status==='OPEN'?'Abierto':s.cashDifference==null?'Arqueo sin dato':Number(s.cashDifference)!==0?'Diferencia '+money(s.cashDifference):'Sin diferencia'}</b></summary>
   <dl className="dc-metrics">{[['Inicial',s.openingCash],['Esperado',s.expectedCash],['Contado',s.status==='CLOSED'?s.countedCash:null],['Diferencia',s.status==='CLOSED'?s.cashDifference:null],['Transferencias recibidas',s.transferReceived]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{money(value)}</dd></div>)}</dl>
   <p>Apertura {displayStamp(s.openedAt)} · Cierre {displayStamp(s.closedAt)}{s.closingUser&&` · Cerró ${s.closingUser}`}</p>{s.note&&<p>{s.note}</p>}{s.sourceConflict&&<p className="dc-error">El arqueo y el reporte operativo ofrecen importes distintos. Verificá el origen.</p>}
   {s.totals&&<p>Gastos {money(s.totals.expenses)} · Retiros {money(s.totals.withdrawals)} · Proveedores {money(s.totals.supplierPayments)}</p>}
   {s.closingSnapshot&&<details><summary>Importes al momento del cierre</summary><p>Efectivo esperado {money(s.closingSnapshot.cashExpected)} · Contado {money(s.closingSnapshot.cashCounted)} · Diferencia {money(s.closingSnapshot.difference)}</p></details>}
   <small>Turno {s.id}</small>
  </details>)}
 </section>
}

/** Independent integration point. No routing or shared administration changes.
 * reviewRepository is absent by default: no simulated persistence in production.
 * Production authorization remains in the existing APIs and the future repository.
 */
export default function DailyControl({user,api=callApi,initialDate=localDate(),reviewRepository=null}) {
 const [date,setDate]=useState(initialDate),[day,setDay]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [revision,setRevision]=useState(0),[reviews,setReviews]=useState(emptyReview),[reviewError,setReviewError]=useState('')
 const [editor,setEditor]=useState(null),[saving,setSaving]=useState(false),[message,setMessage]=useState(''),[uncertain,setUncertain]=useState(null)
 const epoch=useRef(0),request=useRef(null),lock=useActionLock()
 const allowed=user?.role==='ADMIN'
 useEffect(()=>{
  const run=++epoch.current
  setDay(null);setReviews(emptyReview());setError('');setReviewError('');setMessage('')
  if(!allowed || !validDate(date)){setBusy(false);return}
  setBusy(true)
  if(reviewRepository?.persistent){
   reviewRepository.load(date).then(r=>{if(run===epoch.current){setDay(r.day);setReviews(r.reviews)}})
    .catch(e=>{if(run===epoch.current)setError(e.message)})
    .finally(()=>{if(run===epoch.current)setBusy(false)})
   return()=>{if(epoch.current===run)epoch.current++}
  }
  const loadReview=reviewRepository?Promise.resolve().then(()=>reviewRepository.get(date)):Promise.resolve(emptyReview())
  Promise.allSettled([loadDailyControl(date,api),loadReview]).then(async results=>{
   if(run!==epoch.current)return
   // The memory preview remembers invalidations even if values are later restored.
   // In production this transition belongs to the server mutation transaction.
   if(results[0].status==='fulfilled' && results[1].status==='fulfilled' && reviewRepository?.previewOnly && reviewRepository.observe) {
    try {results[1]={status:'fulfilled',value:await reviewRepository.observe(date,results[0].value.key)}}
    catch(e) {results[1]={status:'rejected',reason:e}}
    if(run!==epoch.current)return
   }
   if(results[0].status==='fulfilled')setDay(results[0].value)
   else setError(results[0].reason?.message||'No se pudo consultar la jornada.')
   if(results[1].status==='fulfilled')setReviews(results[1].value)
   else setReviewError(results[1].reason?.message||'No se pudo consultar la revisión.')
   setBusy(false)
  })
  return()=>{if(epoch.current===run)epoch.current++}
 },[allowed,date,revision,api,reviewRepository])
 useEffect(()=>{
  if(!allowed||!reviewRepository?.persistent||editor||saving||uncertain)return
  const refresh=()=>{if(document.visibilityState!=='hidden')setRevision(v=>v+1)}
  const timer=setInterval(refresh,60000)
  window.addEventListener('focus',refresh)
  return()=>{clearInterval(timer);window.removeEventListener('focus',refresh)}
 },[allowed,reviewRepository,editor,saving,uncertain])
 const review=effectiveReview(reviews.latest,day?.key)
 function edit() {request.current=crypto.randomUUID();setEditor({status:review.status==='OBSERVED'?'OBSERVED':'REVIEWED',note:review.note||''});setError('')}
 function success(result){
  if(reviewRepository.persistent){setDay(result.day);setReviews(result.reviews)}else setReviews(result)
  setUncertain(null);setEditor(null);setMessage(reviewRepository.previewOnly?'Revisión guardada sólo en esta prueba.':'Revisión administrativa guardada.')
 }
 function failed(e,input){
  if(e.confirmed){setUncertain(null);setEditor(null);setMessage('Guardado confirmado. Actualizá la jornada para consultar su estado actual.');return}
  if(e.current){setDay(e.current.day);setReviews(e.current.reviews);setUncertain(null);request.current=crypto.randomUUID()}
  else if(e.network&&reviewRepository.persistent)setUncertain(input)
  setError(e.message||'No se pudo guardar la revisión.')
 }
 async function recover(){
  if(!uncertain||!lock.acquire())return
  setSaving(true);setError('')
  try{success(await reviewRepository.recover(uncertain))}catch(e){failed(e,uncertain)}finally{lock.release();setSaving(false)}
 }
 async function save(e) {
  e.preventDefault()
  if(!reviewRepository||!day||uncertain||!lock.acquire())return
  setSaving(true);setError('')
  const input={date:day.date,status:editor.status,note:editor.note,key:day.key,expectedVersion:reviews.version,requestId:request.current}
  try {
   if(!reviewRepository.persistent){
    const current=await loadDailyControl(day.date,api)
    if(current.key!==day.key) {setDay(current);if(reviewRepository.previewOnly&&reviewRepository.observe)setReviews(await reviewRepository.observe(day.date,current.key));request.current=crypto.randomUUID();throw new Error('La jornada cambió. Revisá los datos actualizados antes de guardar.')}
   }
   success(await reviewRepository.save(input))
  } catch(e) {failed(e,input)}
  finally {lock.release();setSaving(false)}
 }
 if(!allowed) return <section className="daily-control"><h2>Control Diario</h2><p role="alert">Ingresá con un usuario de Administración para consultar esta herramienta.</p></section>
 return <section className="daily-control" aria-label="Control Diario" aria-busy={busy}>
  <header className="dc-line"><div><h2>Control Diario</h2><p>Cajas, cobros y pendientes de la jornada</p></div><div className="dc-filters"><label>Jornada<input type="date" required max={localDate()} value={date} disabled={saving||!!editor} onChange={e=>setDate(e.target.value)}/></label><button type="button" disabled={busy||saving||!!editor||!validDate(date)} onClick={()=>setRevision(v=>v+1)}>Actualizar jornada</button></div></header>
  {!validDate(date)&&<p role="alert">Elegí una fecha válida para consultar.</p>}
  {reviewRepository?.previewOnly&&<p className="dc-notice">Prueba aislada · datos ficticios y revisiones en memoria. Se descartan al recargar.</p>}
  {busy&&<p role="status">Consultando {displayDate(date)}…</p>}
  {error&&!editor&&<p role="alert" className="dc-error">{error}</p>}
  {message&&<p role="status">{message}</p>}
  {day&&<>
   <div className="dc-overview"><div><span className={'dc-badge '+(day.alerts.length||day.sourceIssues.length?'attention':'neutral')}>{day.headline}</span><h3>{displayDate(date)}</h3><p>{day.open.length} abiertos · {day.shifts.filter(s=>s.status==='CLOSED').length} cerrados · {day.differences.length} con diferencia</p><small>Cobertura parcial de los contratos actuales</small></div><div className="dc-review"><span className={'dc-badge '+(review.status==='OBSERVED'?'attention':review.status==='REVIEWED'?'good':'neutral')}>{reviewLabels[review.status]}</span>{review.changed&&<p>Hay cambios posteriores: corresponde revisar nuevamente.</p>}{reviews.latest&&<small>Última revisión: {reviews.latest.responsible} · {displayStamp(reviews.latest.at)}</small>}{review.note&&<p>{review.note}</p>}<button type="button" onClick={edit} disabled={!reviewRepository||!!reviewError||busy}>Registrar revisión</button></div></div>
   {!reviewRepository&&<p className="dc-notice">Registro de revisiones pendiente de integración con el servidor. La consulta es de sólo lectura.</p>}
   {reviewError&&<p role="alert" className="dc-error">No se pudo verificar el estado de revisión: {reviewError}</p>}
   {!!day.sourceIssues.length&&<ul className="dc-error">{day.sourceIssues.map(issue=><li key={issue}>{issue}</li>)}</ul>}
   {!!day.alerts.length&&<ul className="dc-alerts">{day.alerts.map(a=><li key={a}>{a}</li>)}</ul>}
   <div className="dc-boxes"><Cashbox name="Caja Recepción" shifts={day.reception} available={day.available.control}><p>Incluye la caja física de Shop de forma temporal.</p></Cashbox><Cashbox name="Caja Bar" shifts={day.barShifts} available={day.available.bar}><p>Independiente. Transferencias según cobros del turno, separadas del efectivo.</p></Cashbox><section className="dc-cashbox"><h3>Shop</h3><span className="dc-badge neutral">Caja compartida con Recepción</span><p>Cobros identificados como Shop en el consolidado. El fondo y el arqueo se consultan en Recepción.</p></section></div>
   <details className="dc-fold"><summary>Cobros y salidas por unidad de negocio</summary><p>Por fecha de cobro. Fondos iniciales y arqueos no se suman entre turnos. Devoluciones y compensaciones ya integran los importes netos del servidor.</p>
    {day.totals?<dl className="dc-metrics">{[['Cobros netos',day.totals.collected],['Gastos',day.totals.expenses],['Retiros',day.totals.withdrawals]].map(([l,v])=><div key={l}><dt>{l}</dt><dd>{money(v)}</dd></div>)}</dl>:<p>Totales no disponibles.</p>}
    {day.collections&&<Grid caption="Cobros por unidad" head={['Unidad','Cobros netos','Gastos']} rows={day.collections.map(r=>[units[r.unit]||r.unit,money(r.collected),money(r.expenses)])}/>}
    {day.methods&&<Grid caption="Medios de pago del consolidado" head={['Medio','Cobros netos','Gastos']} rows={day.methods.map(r=>[methods[r.method]||r.method,money(r.collected),money(r.expenses)])}/>}
   </details>
   <details className="dc-fold"><summary>Comprobantes · {day.available.history&&day.available.control?`${day.pendingReceipts.length} pendientes detectados en Recepción / Shop`:'consulta no disponible'}</summary><p>Marca de envío al grupo. La marca no confirma acreditación bancaria. La consulta de Bar no incluye este dato.</p><Grid caption="Comprobantes pendientes detectados" head={['Hora','Actividad / titular','Transferencia','Estado']} rows={day.pendingReceipts.map(r=>[displayStamp(r.at),<>{r.activity}<small>{r.client}</small></>,money(r.amount),r.receipt?'Sin enviar al grupo':'Marca no disponible'])}/></details>
   <details className="dc-fold"><summary>Profesores · {day.available.report?`${day.teachers.length} con rendición pendiente de esta jornada`:'consulta no disponible'}</summary><p>Pendiente actual imputado a la fecha de clase. Una rendición posterior puede cancelar una jornada anterior.</p><Grid caption="Rendiciones pendientes" head={['Profesor','Jornada','Generado WIN','Imputado','Pendiente']} rows={day.teachers.map(r=>[r.name,displayDate(r.date),money(r.due),money(r.allocated),money(r.pending)])}/></details>
   <details className="dc-fold"><summary>Conciliación operativa de Recepción</summary>{day.reconciliation?<><p>Estado registrado: {({CONFIRMED:'Confirmada',REVIEW:'Revisar',PROVISIONAL:'Provisional'})[day.reconciliation.status]||day.reconciliation.status}</p><p>Transferencias esperadas {money(day.reconciliation.expected_transfer)} · Contadas {money(day.reconciliation.transfer_counted)} · Comprobantes {day.reconciliation.receipt_count??'Sin dato'}</p><p>{day.reconciliation.note}</p></>:<p>Sin conciliación registrada en la consulta disponible.</p>}<p>El cierre operativo y la revisión administrativa se registran por separado.</p></details>
   <details className="dc-fold"><summary>Movimientos, devoluciones y correcciones</summary><Grid caption="Movimientos reales de WIN Gestión" head={['Hora','Unidad / concepto','Medio','Importe','Responsable']} rows={day.movements.map(r=>[displayStamp(r.occurredAt),<>{units[r.unit]||r.unit} · {kinds[r.kind]||r.kind}<small>{r.note||r.category}</small><small>{r.id}</small></>,methods[r.method]||r.method,money(r.amount),r.user])}/><Grid caption="Correcciones provisionales de la jornada" head={['Movimiento','Medio propuesto','Importe propuesto','Motivo']} rows={day.corrections.map(c=>[c.movement_id,methods[c.proposed_method]||c.proposed_method,money(c.proposed_amount),c.reason])}/></details>
   <details className="dc-fold"><summary>Auditoría y revisiones anteriores</summary><Grid caption="Revisiones administrativas" head={['Fecha y hora','Responsable','Estado','Observación']} rows={(reviews.audit||[]).map(r=>[displayStamp(r.at),r.responsible,reviewLabels[r.status],r.note])}/><p>Eventos operativos por fecha de registro · hasta 200 eventos. Una modificación posterior puede quedar fuera de este período.</p><Grid caption="Auditoría operativa" head={['Fecha y hora','Responsable','Acción / detalle']} rows={day.audit.map(r=>[displayStamp(r.occurred_at),r.author,<details><summary>{r.action}</summary><pre>{JSON.stringify(r.detail,null,2)}</pre></details>])}/></details>
   <details className="dc-fold dc-coverage"><summary>Cobertura parcial · datos que requieren verificación</summary><ul>{day.warnings.map(w=><li key={w}>{w}</li>)}</ul><p>{reviewRepository?.persistent?'La revisión se revalida en el servidor al consultar y guardar. La pantalla se actualiza cada minuto y al volver a enfocarla.':'Las fuentes actuales se consultan por separado. Para certificar una jornada completa hace falta una lectura consistente del servidor y una revisión que se invalide al cambiar cualquier dato de origen.'}</p>{day.asOf&&<p>Consulta al {displayStamp(day.asOf)}</p>}</details>
  </>}
  {editor&&<Modal titulo="Revisión administrativa de la jornada" busy={saving} closeDisabled={!!uncertain} onCerrar={()=>{if(!saving&&!uncertain){setEditor(null);setError('')}}} footer={<><button type="button" className="secundario" disabled={saving||!!uncertain} onClick={()=>{setEditor(null);setError('')}}>Cancelar</button><button type="submit" form="dc-review-form" disabled={saving||!!uncertain}>Guardar y cerrar</button></>}><form id="dc-review-form" onSubmit={save}><fieldset disabled={saving||!!uncertain}><label>Resultado de revisión<select value={editor.status} onChange={e=>{request.current=crypto.randomUUID();setEditor({...editor,status:e.target.value})}}><option value="REVIEWED">Revisada</option><option value="OBSERVED">Observada</option>{reviewRepository?.persistent&&<option value="PENDING">Pendiente de revisión</option>}</select></label><label htmlFor="dc-review-note">Observación</label><textarea id="dc-review-note" aria-label="Observación" required={editor.status!=='REVIEWED'} minLength={editor.status!=='REVIEWED'?5:undefined} maxLength={1000} value={editor.note} onChange={e=>{request.current=crypto.randomUUID();setEditor({...editor,note:e.target.value})}}/><p>Revisada indica supervisión administrativa de la información disponible. La cobertura y los pendientes permanecen visibles.</p></fieldset>{error&&<p role="alert" className="dc-error">{error}</p>}</form>{uncertain&&<button type="button" disabled={saving} onClick={recover}>Consultar guardado</button>}</Modal>}
 </section>
}

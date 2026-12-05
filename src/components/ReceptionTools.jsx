import useActionLock from './useActionLock.js'
import {useEffect,useRef,useState} from 'react'
import {callApi} from '../api.js'
import {formatMoney,moneyInputValue,parseMoneyInput} from '../money.js'
import {downloadWorkbook} from '../xlsxExport.js'
import MoneyInput from './MoneyInput.jsx'
import Modal from './Modal.jsx'
import ClassCorrection from './ClassCorrection.jsx'
import {sessionStore,isDemo} from '../environment.js'
const money=formatMoney,uuid=()=>crypto.randomUUID()
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date())
const date=d=>d?String(d).slice(0,10).split('-').reverse().join('/'):'—'
const api=(action,p={})=>callApi('ops.'+action,p)
export default function ReceptionTools({user,onChanged}){

 const actionLock=useActionLock()
 const [open,setOpen]=useState(false),[month,setMonth]=useState(today().slice(0,7)),[coaches,setCoaches]=useState([]),[teacher,setTeacher]=useState(''),[report,setReport]=useState(null)
 const [requests,setRequests]=useState([]),[status,setStatus]=useState('PENDING'),[editor,setEditor]=useState(null),[review,setReview]=useState(null),[candidates,setCandidates]=useState([])
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState(''),[uncertain,setUncertain]=useState(null),[refresh,setRefresh]=useState(0)
 const [correcting,setCorrecting]=useState(null)
 const request=useRef(uuid())
 useEffect(()=>{let alive=true;api('requests',{status}).then(r=>alive&&setRequests(r.rows||[])).catch(e=>alive&&setError(e.message));return()=>{alive=false}},[status,refresh])
 useEffect(()=>{if(!open)return;let alive=true;api('context',{date:today()}).then(r=>{if(alive){setCoaches(r.coaches||[]);setTeacher(v=>v||r.coaches?.[0]?.id||'')}}).catch(e=>alive&&setError(e.message));return()=>{alive=false}},[open])
 useEffect(()=>{if(!open||!teacher||!month)return;let alive=true;setReport(null);const start=month+'-01',d=new Date(start+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);d.setUTCDate(0);const end=d.toISOString().slice(0,10);api('teacher.history',{teacherId:teacher,start,end}).then(r=>alive&&setReport(r)).catch(e=>alive&&setError(e.message));return()=>{alive=false}},[open,teacher,month,refresh])
 async function write(action,p){
  if(busy||uncertain||!actionLock.acquire())return;setBusy(true);setError('');setSuccess('')
  try{await api(action,p);finish()}catch(e){setError(e.message);if(e.network)setUncertain({action,p})}finally{actionLock.release();setBusy(false)}
 }
 function finish(){setEditor(null);setReview(null);setUncertain(null);request.current=uuid();setRefresh(v=>v+1);setSuccess('Solicitud guardada. Los cobros reales conservan su origen.');onChanged?.()}
 async function recover(){if(!uncertain||busy)return;setBusy(true);try{const r=await api('status',{requestId:uncertain.p.requestId});if(!r.found)await api(uncertain.action,uncertain.p);finish()}catch(e){setError(e.message)}finally{setBusy(false)}}
 function newEditor(row){request.current=uuid();setError('');setSuccess('');setEditor(row?{kind:'CLASS_CORRECTION',row,participants:row.participants||1,gross:moneyInputValue(row.gross??0),teacherPay:moneyInputValue(row.teacherPay??0),winAmount:moneyInputValue(row.winNet??0),reason:''}:{kind:'OMITTED_RECEIPT',receivedDate:today(),amount:'',method:'CASH',reason:''})}
 async function decide(r){request.current=uuid();setError('');setCandidates([]);setReview({...r,originalReason:r.reason,reason:'',movementId:''});if(r.kind==='OMITTED_RECEIPT')try{const found=await api('request.candidates',{id:r.id});setCandidates(found.rows)}catch(e){setError(e.message)}}
 function exportReport(){if(!report)return;const name=coaches.find(c=>c.id===teacher)?.name||'';downloadWorkbook('Clases_y_rendiciones_'+month+'.xlsx','Actividad y cobros',['Fecha actividad','Fecha real de cobro','Tipo','Profesor','Alumnos','Bruto','Profesor','WIN generado','Rendido a la fecha de actividad','Empleado'],[
  ...report.classes.map(r=>[date(r.date),'','Clase',name,r.participants,Number(r.gross||0),Number(r.teacherPay||0),Number(r.winNet||0),0,r.author]),
  ...report.receipts.map(r=>[date(r.activityDate),date(r.paymentDate),'Rendición',name,'',0,0,0,Number(r.allocated),r.author])])}
 const locked=busy||!!uncertain
 return <>
 <section className="win-rec-panel reception-tools">
  <details open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>Consulta por fecha de actividad · clases y rendiciones</summary>
   <div className="win-rec-filters"><label>Mes y año<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label><label>Profesor<select value={teacher} onChange={e=>setTeacher(e.target.value)}>{coaches.map(c=><option key={c.id} value={c.id}>{c.name}{c.active?'':' · inactivo'}</option>)}</select></label><button className="win-rec-light" onClick={exportReport} disabled={!report}>Exportar a Excel</button></div>
   <p>Las clases se consultan por el día en que se realizaron. Cada rendición conserva su fecha real de cobro.</p>
   {report&&<><div className="ops-table"><table><thead><tr><th>Actividad</th><th>Horario / cancha</th><th>Alumnos</th><th>Precio total</th><th>Profesor</th><th>WIN</th><th>Empleado</th><th>Acciones</th></tr></thead><tbody>{report.classes.map(r=><tr key={r.id}><td>{date(r.date)}</td><td>{r.start?.slice(0,5)} · {r.courts.join(', ')}</td><td>{r.participants}</td><td className="amount">{money(r.gross)}</td><td className="amount">{money(r.teacherPay)}</td><td className="amount">{money(r.winNet)}</td><td>{r.author}</td><td><button className="win-rec-light" onClick={()=>setCorrecting(r.id)} disabled={locked}>Editar clase</button>{r.bookingId&&<a href={isDemo?'#/demo/calendario':'#/calendario'} onClick={()=>sessionStore.setItem('win_calendar_focus',JSON.stringify({id:r.bookingId,date:r.date}))}>Ver actividad</a>}</td></tr>)}</tbody></table></div>{!report.classes.length&&<p>No hay clases realizadas en ese período.</p>}
    <h3>Rendiciones imputadas al período</h3><div className="ops-table"><table><thead><tr><th>Actividad a la que se aplica</th><th>Cobro real</th><th>Importe imputado</th><th>Empleado</th></tr></thead><tbody>{report.receipts.map((r,i)=><tr key={r.id+':'+i}><td>{date(r.activityDate)}</td><td>{date(r.paymentDate)}</td><td className="amount">{money(r.allocated)}</td><td>{r.author}</td></tr>)}</tbody></table></div>{!report.receipts.length&&<p>No hay rendiciones imputadas a estas fechas.</p>}</>}
  </details>
 </section>
 <section className="win-rec-panel reception-tools">
  <div className="win-rec-line"><h2>Solicitudes de revisión <span className="win-rec-counter">{requests.filter(r=>r.status==='PENDING').length}</span></h2><button className="win-rec-light" onClick={()=>newEditor(null)} disabled={locked}>Informar cobro omitido</button></div>
  <label>Estado de solicitudes<select value={status} onChange={e=>setStatus(e.target.value)}><option value="PENDING">Pendientes</option><option value="ALL">Todas, con decisiones anteriores</option></select></label>
  {requests.map(r=><article key={r.id} className="ops-notice"><strong>{r.kind==='CLASS_CORRECTION'?'Corrección de clase':'Cobro omitido'} · {r.status==='PENDING'?'Pendiente':r.status==='APPROVED'?'Aprobada':'Rechazada'}</strong><p>{r.reason}</p><small>{r.author} · {date(r.created_at)}{r.decided_at?' · Revisó '+r.decidedBy+' · '+r.decision_note:''}</small>{r.kind==='OMITTED_RECEIPT'&&<p>{date(r.payload.receivedDate)} · {r.payload.method==='CASH'?'Efectivo':r.payload.method==='TRANSFER'?'Transferencia':'Tarjeta'} · {money(r.payload.amount)}</p>}{r.status==='PENDING'&&user.role==='ADMIN'&&<button className="win-rec-light" onClick={()=>decide(r)} disabled={locked}>Revisar solicitud</button>}</article>)}
  {!requests.length&&<p>No hay solicitudes para este filtro.</p>}
 </section>
 <div aria-live="polite">{error&&<p className="error" role="alert">{error}</p>}{success&&<p className="aviso">{success}</p>}{uncertain&&<button onClick={recover} disabled={busy}>Consultar guardado y reintentar la misma solicitud</button>}</div>
 {correcting&&<ClassCorrection operationId={correcting} onClose={()=>setCorrecting(null)} onChanged={()=>{setRefresh(v=>v+1);onChanged?.();setSuccess("Clase corregida. Pendiente actualizado.")}}/>}
 {editor&&<Modal busy={busy} closeDisabled={Boolean(uncertain)} titulo={editor.kind==='CLASS_CORRECTION'?'Solicitar corrección de clase':'Informar cobro omitido'} onCerrar={()=>!locked&&setEditor(null)} footer={<><button className="secundario" disabled={locked} onClick={()=>setEditor(null)}>Cancelar</button><button form="reception-request" type="submit" disabled={locked}>Enviar a revisión</button></>}>
  <form id="reception-request" className="win-rec-form" onSubmit={e=>{e.preventDefault();const p={requestId:request.current,kind:editor.kind,reason:editor.reason};if(editor.kind==='CLASS_CORRECTION'){p.bookingId=editor.row.bookingId||null;p.operationId=editor.row.bookingId?null:editor.row.id;p.payload={lesson:{...editor.row.lesson,participants:Number(editor.participants),exception:true,exceptionReason:editor.reason,...(editor.row.classKind==='PARTIDO'?{winAmount:parseMoneyInput(editor.winAmount)}:{gross:parseMoneyInput(editor.gross),teacherPay:parseMoneyInput(editor.teacherPay)})}}}else p.payload={receivedDate:editor.receivedDate,method:editor.method,amount:parseMoneyInput(editor.amount)};write('request.create',p)}}>
   {editor.kind==='CLASS_CORRECTION'?<><p>Se conserva la clase original hasta que Administración apruebe la propuesta.</p><label>Alumnos propuestos<input type="number" min="1" max="4" required value={editor.participants} onChange={e=>setEditor({...editor,participants:e.target.value})}/></label>{(editor.row.classKind==='PARTIDO'?[['winAmount','Importe WIN propuesto']]:[['gross','Precio total propuesto'],['teacherPay','Remuneración del profesor propuesta']]).map(([key,label])=><label key={key}>{label}<MoneyInput required value={editor[key]} onChange={e=>setEditor({...editor,[key]:e.target.value})}/></label>)}</>:<><p>Informar un faltante no suma ingresos. Administración comprobará el cobro y lo vinculará con su movimiento real.</p><label>Fecha real en que se recibió el dinero<input type="date" max={today()} required value={editor.receivedDate} onChange={e=>setEditor({...editor,receivedDate:e.target.value})}/></label><label>Medio del cobro<select value={editor.method} onChange={e=>setEditor({...editor,method:e.target.value})}><option value="CASH">Efectivo</option><option value="TRANSFER">Transferencia</option><option value="CARD">Tarjeta</option></select></label><label>Importe recibido<MoneyInput required value={editor.amount} onChange={e=>setEditor({...editor,amount:e.target.value})}/></label></>}
   <label>Motivo y referencia para revisar<textarea required minLength={5} maxLength={400} value={editor.reason} onChange={e=>setEditor({...editor,reason:e.target.value})}/></label>
  </form>{error&&<p className="error" role="alert">{error}</p>}{uncertain&&<button onClick={recover} disabled={busy}>Comprobar guardado</button>}
 </Modal>}
 {review&&<Modal busy={busy} closeDisabled={Boolean(uncertain)} titulo="Revisión administrativa" onCerrar={()=>!locked&&setReview(null)} footer={<><button className="secundario" disabled={locked} onClick={()=>setReview(null)}>Cancelar</button><button disabled={locked||review.reason.trim().length<5} onClick={()=>write('request.decide',{requestId:request.current,id:review.id,approve:false,reason:review.reason})}>Rechazar propuesta</button><button type="submit" form="reception-decision" disabled={locked||(review.kind==='OMITTED_RECEIPT'&&!review.movementId)}>Confirmar revisión</button></>}>
  <p>{review.originalReason}</p>{review.kind==='CLASS_CORRECTION'?<dl className="ops-proposal"><dt>Alumnos propuestos</dt><dd>{review.payload.lesson.participants}</dd><dt>Precio total propuesto</dt><dd>{money(review.payload.lesson.gross??review.payload.lesson.winAmount)}</dd>{review.payload.lesson.teacherPay!=null&&<><dt>Remuneración del profesor</dt><dd>{money(review.payload.lesson.teacherPay)}</dd></>}</dl>:<p>{date(review.payload.receivedDate)} · {money(review.payload.amount)}</p>}
  <form id="reception-decision" className="win-rec-form" onSubmit={e=>{e.preventDefault();write('request.decide',{requestId:request.current,id:review.id,approve:true,reason:review.reason,movementId:review.movementId||null})}}>
   {review.kind==='OMITTED_RECEIPT'&&<><p>Elegí un movimiento real ya registrado por el mismo importe, medio y fecha. La revisión no crea otro ingreso.</p><label>Cobro real<select required value={review.movementId} onChange={e=>setReview({...review,movementId:e.target.value})}><option value="">Seleccioná un movimiento verificado</option>{candidates.map(m=><option key={m.id} value={m.id}>{money(m.amount_signed)} · {m.note||'Sin concepto'} · {m.id.slice(0,8)}</option>)}</select></label>{!candidates.length&&<p>No hay un cobro coincidente. Registrá o corregí el cobro desde su operación de origen y volvé a abrir esta revisión.</p>}</>}
   <label>Resultado de la revisión<textarea required minLength={5} maxLength={400} value={review.reason} onChange={e=>setReview({...review,reason:e.target.value})}/></label>
  </form>{error&&<p className="error" role="alert">{error}</p>}{uncertain&&<button onClick={recover} disabled={busy}>Comprobar guardado</button>}
 </Modal>}
 </>
}

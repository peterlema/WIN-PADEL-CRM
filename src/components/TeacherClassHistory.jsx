import {useEffect,useState} from 'react'
import {callApi} from '../api.js'
import {formatMoney} from '../money.js'
import {groupTeacherDays,settlementDate as date} from '../settlementUtils.js'
import Modal from './Modal.jsx'
import ClassCorrection from './ClassCorrection.jsx'

export function TeacherHistoryDays({report,onEdit}){
 const days=groupTeacherDays(report)
 return <div className="settlement-history-days">
  {days.map(d=><details key={d.date} className="settlement-history-day">
   <summary><strong>{date(d.date)}</strong><span>{d.summary}</span><small>WIN generado {formatMoney(d.due)} · Aplicado {formatMoney(d.allocated)} · {d.pending<0?'A favor del profesor':'Pendiente'} {formatMoney(Math.abs(d.pending))}</small><span className="settlement-detail-hint">Ver detalle de clases y rendiciones</span></summary>
   {d.classes.length>0&&<div className="ops-table"><table><caption>Clases del {date(d.date)}</caption><thead><tr><th>Horario / cancha</th><th>Alumnos</th><th>Tipo</th><th>Total clase</th><th>Profesor</th><th>WIN</th><th>Registró</th>{onEdit&&<th>Acciones</th>}</tr></thead><tbody>{d.classes.map(r=><tr key={r.id}><td>{r.start?.slice(0,5)||'Sin horario'} · {(r.courts||[]).join(', ')||'Sin cancha'}</td><td>{r.participants??'Sin dato'}</td><td>{r.classKind==='PARTIDO'?'Partido':'Tradicional'}</td><td className="amount">{formatMoney(r.gross)}</td><td className="amount">{formatMoney(r.teacherPay)}</td><td className="amount">{formatMoney(r.winNet)}</td><td>{r.author}{r.note&&<small>{r.note}</small>}</td>{onEdit&&<td><button type="button" onClick={()=>onEdit(r.id)}>Editar clase</button></td>}</tr>)}</tbody></table></div>}
   {d.receipts.length>0&&<div className="ops-table"><table><caption>Rendiciones aplicadas al {date(d.date)}</caption><thead><tr><th>Fecha real de cobro</th><th>Aplicado a esta fecha</th><th>Registró</th></tr></thead><tbody>{d.receipts.map((r,i)=><tr key={r.id+':'+i}><td>{date(r.paymentDate)}</td><td className="amount">{formatMoney(r.allocated)}</td><td>{r.author}</td></tr>)}</tbody></table></div>}
  </details>)}
  {!days.length&&<p>No hay clases dictadas ni rendiciones aplicadas en este mes.</p>}
 </div>
}

export default function TeacherClassHistory({teacherId,teacherName,initialDate,onClose,onChanged}){
 const [correcting,setCorrecting]=useState(null),[refresh,setRefresh]=useState(0)
 const [month,setMonth]=useState(initialDate.slice(0,7)),[report,setReport]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false)
 useEffect(()=>{
  let alive=true;setError('')
  if(!/^\d{4}-\d{2}$/.test(month))return
  const start=month+'-01',end=new Date(start+'T12:00:00Z');end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0)
  setLoading(true)
  callApi('ops.teacher.history',{teacherId,start,end:end.toISOString().slice(0,10)}).then(r=>alive&&setReport(r)).catch(e=>alive&&setError(e.message)).finally(()=>alive&&setLoading(false))
  return()=>{alive=false}
 },[teacherId,month,refresh])
 return <>{correcting&&<ClassCorrection operationId={correcting} onClose={()=>setCorrecting(null)} onChanged={()=>{setRefresh(v=>v+1);onChanged?.()}}/>}<Modal titulo={'Historial de clases · '+teacherName} onCerrar={onClose} footer={<button type="button" className="secundario" onClick={onClose}>Volver a la rendición</button>}>
  <div className="settlement-history"><label>Mes del historial<input type="month" value={month} onChange={e=>{setReport(null);setMonth(e.target.value)}}/></label>
   <p>Clases confirmadas como dictadas, agrupadas por fecha de actividad. Abrí un día para revisar horarios, alumnos e importes y cuándo se rindieron.</p>
   <p className="win-rec-muted">Una clase programada todavía no genera deuda. Si falta una clase, revisá en Calendario que esté cargada y marcada como dictada.</p>
   {loading&&<p role="status">Consultando historial…</p>}{error&&<p role="alert" className="error">{error}</p>}{report&&<TeacherHistoryDays report={report} onEdit={setCorrecting}/>}
  </div>
 </Modal></>
}

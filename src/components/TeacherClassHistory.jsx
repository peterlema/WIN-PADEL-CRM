import {useEffect,useState} from 'react'
import {callApi} from '../api.js'
import {formatMoney} from '../money.js'
import {groupTeacherDays,settlementDate as date} from '../settlementUtils.js'
import Modal from './Modal.jsx'
import ClassCorrection from './ClassCorrection.jsx'

const total=(rows,field)=>rows.reduce((cents,row)=>cents+Math.round(Number(row[field]??0)*100),0)/100
const hasPayment=row=>Number(row.cash)>0||Number(row.transfer)>0

function RecordedPayments({receipts}){
 const payments=new Map()
 for(const row of receipts){
  if(!hasPayment(row))continue
  if(!payments.has(row.id))payments.set(row.id,{...row,days:new Set()})
  payments.get(row.id).days.add(row.activityDate)
 }
 if(!payments.size)return null
 const rows=[...payments.values()].sort((a,b)=>b.paymentDate.localeCompare(a.paymentDate))
 return <div className="ops-table"><table>
  <caption>Cobros vinculados a las jornadas del mes</caption>
  <thead><tr><th>Fecha de cobro</th><th>Jornadas en el mes</th><th>Efectivo</th><th>Transferencia</th><th>Registró</th></tr></thead>
  <tbody>{rows.map(r=><tr key={r.id}><td>{date(r.paymentDate)}</td><td>{[...r.days].sort().map(date).join(' · ')}</td><td className="amount">{formatMoney(r.cash,'$0')}</td><td className="amount">{formatMoney(r.transfer,'$0')}</td><td>{r.author}</td></tr>)}</tbody>
 </table><p className="win-rec-muted">Cada fila muestra el cobro completo, incluso si se aplicó a varias jornadas o dejó saldo a favor. El detalle de cada jornada indica cuánto se le aplicó.</p></div>
}

export function TeacherHistoryDays({report,onEdit,initialDate}){
 const days=groupTeacherDays(report)
 const balances=new Map((report.balance?.days||[]).map(d=>[d.date,d]))
 const classes=report.classes||[]
 const counts=[1,2,3,4].map(n=>classes.filter(row=>Number(row.participants)===n).length)
 const uncounted=classes.length-counts.reduce((sum,n)=>sum+n,0)
 return <div className="settlement-history-days">
  {classes.length>0&&<p><strong>Clases dictadas en el mes {classes.length}</strong> · {counts.map((n,i)=>n+' '+['individuales','de 2 alumnos','de 3 alumnos','de 4 alumnos'][i]).join(' · ')}{uncounted>0&&' · '+uncounted+' sin asistencia registrada'}</p>}
  {days.map(d=>{
   const pending=Number(balances.get(d.date)?.pending??d.pending)
   const status=pending<0?'Saldo a favor del profesor '+formatMoney(-pending):pending>0?(d.allocated>0?'Parcial · ':'')+'Pendiente '+formatMoney(pending):d.allocated>0?'Rendida':'Sin saldo pendiente'
   return <details key={d.date} className="settlement-history-day" open={d.date===initialDate||undefined}>
    <summary>
     <strong>{date(d.date)}</strong><span>{d.summary}</span>
     <small>Bruto {formatMoney(total(d.classes,'gross'))} · Profesor {formatMoney(total(d.classes,'teacherPay'))} · Neto WIN {formatMoney(d.due)}</small>
     <small>Aplicado {formatMoney(d.allocated)} · {status}</small>
     <span className="settlement-detail-hint">Ver detalle de clases y rendiciones</span>
    </summary>
    {d.classes.length>0&&<div className="ops-table"><table>
     <caption>Clases del {date(d.date)}</caption>
     <thead><tr><th>Horario / cancha</th><th>Asistentes</th><th>Tipo</th><th>Bruto</th><th>Profesor</th><th>Neto WIN</th><th>Registró</th>{onEdit&&<th>Acciones</th>}</tr></thead>
     <tbody>{d.classes.map(r=><tr key={r.id}>
      <td>{r.start?.slice(0,5)||'Sin horario'} · {(r.courts||[]).join(', ')||'Sin cancha'}</td><td>{r.participants??'Sin dato'}</td><td>{r.classKind==='PARTIDO'?'Partido':'Tradicional'}</td>
      <td className="amount">{formatMoney(r.gross)}</td><td className="amount">{formatMoney(r.teacherPay)}</td><td className="amount">{formatMoney(r.winNet)}</td>
      <td>{r.author}{r.note&&<small>{r.note}</small>}</td>{onEdit&&<td><button type="button" onClick={()=>onEdit(r.id)}>Editar clase</button></td>}
     </tr>)}</tbody>
    </table></div>}
    {d.receipts.length>0&&<div className="ops-table"><table>
     <caption>Rendiciones aplicadas al {date(d.date)}</caption>
     <thead><tr><th>Fecha de cobro o aplicación</th><th>Aplicado a esta fecha</th><th>Registró</th></tr></thead>
     <tbody>{d.receipts.map(r=><tr key={r.id}><td>{date(r.paymentDate)}{!hasPayment(r)&&' · Aplicación de saldo'}</td><td className="amount">{formatMoney(r.allocated)}</td><td>{r.author}</td></tr>)}</tbody>
    </table></div>}
   </details>
  })}
  <RecordedPayments receipts={report.receipts||[]}/>
  {!days.length&&<p>No hay clases dictadas ni rendiciones aplicadas en este mes.</p>}
 </div>
}

export default function TeacherClassHistory({teacherId,teacherName,initialDate,onClose,onChanged}){
 const [correcting,setCorrecting]=useState(null),[refresh,setRefresh]=useState(0)
 const [month,setMonth]=useState(initialDate.slice(0,7)),[report,setReport]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false)
 useEffect(()=>{
  let alive=true
  setError('')
  if(!/^\d{4}-\d{2}$/.test(month)){setLoading(false);return}
  const start=month+'-01',end=new Date(start+'T12:00:00Z')
  end.setUTCMonth(end.getUTCMonth()+1,0)
  setLoading(true)
  callApi('ops.teacher.history',{teacherId,start,end:end.toISOString().slice(0,10)})
   .then(r=>alive&&setReport(r))
   .catch(e=>alive&&setError(e.message))
   .finally(()=>alive&&setLoading(false))
  return()=>{alive=false}
 },[teacherId,month,refresh])
 return <>
  {correcting&&<ClassCorrection operationId={correcting} onClose={()=>setCorrecting(null)} onChanged={()=>{setRefresh(v=>v+1);onChanged?.()}}/>}
  <Modal titulo={'Historial de clases · '+teacherName} onCerrar={onClose} footer={<button type="button" className="secundario" onClick={onClose}>Volver a la rendición</button>}>
   <div className="settlement-history">
    <label>Mes del historial<input type="month" value={month} onChange={e=>{setReport(null);setMonth(e.target.value)}}/></label>
    <p className="win-rec-muted">Revisá y corregí clases dictadas por fecha de actividad. Las clases programadas y los alumnos identificados se consultan en Calendario.</p>
    {loading&&<p role="status">Consultando historial…</p>}
    {error&&<p role="alert" className="error">{error} <button type="button" onClick={()=>setRefresh(v=>v+1)}>Reintentar consulta</button></p>}
    {report&&<TeacherHistoryDays report={report} onEdit={setCorrecting} initialDate={initialDate}/>}
   </div>
  </Modal>
 </>
}

import {useRef,useState} from 'react'
import {callApi} from '../api.js'
import {kindLabel,longDate,stateLabel} from '../calendarUtils.js'

function findActivity(rows,conflict){
 return rows.find(row=>row.date===conflict.date&&row.court===conflict.court&&row.start===conflict.start&&(
  row.id===conflict.id||
  (row.status!=='CANCELLED'&&(
   (conflict.source==='SERIES'&&row.abonoId===conflict.id)||
   (conflict.source==='FIXED_CLASS'&&row.lesson?.fixedSeriesId===conflict.id)
  ))
 ))
}

export function reservationConflictFromActivity(row){
 if(!row)return null
 return {source:'BOOKING',id:row.id,kind:row.kind,name:row.displayName||row.name,date:row.date,court:row.court,start:row.start,end:row.end,activity:row}
}

export default function ReservationConflict({conflict,disabled=false,showSummary=true}){
 const [open,setOpen]=useState(false),[activity,setActivity]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false)
 const flight=useRef(false)
 if(!conflict)return null
 const description=kindLabel[conflict.kind]||conflict.kind
 async function review(){
  if(open){setOpen(false);return}
  if(flight.current)return
  setOpen(true)
  if(conflict.activity){setActivity(conflict.activity);return}
  flight.current=true;setLoading(true);setError('');setActivity(null)
  try{
   const {rows}=await callApi('calendar.range',{start:conflict.date,end:conflict.date})
   const current=findActivity(rows,conflict)
   if(current)setActivity(current)
   else setError('La agenda cambió desde la consulta. Volvé a comprobar la disponibilidad.')
  }catch(e){setError(e.message)}
  finally{flight.current=false;setLoading(false)}
 }
 return <aside className={showSummary?'m05-warning':undefined} aria-label={conflict.sameSeriesDate?'Otra fecha del mismo abono':'Actividad que ocupa el horario'}>
  {showSummary&&<p><strong>{description} · {conflict.name||'Sin titular'}</strong><br/>{longDate(conflict.date)} · {conflict.court} · {conflict.start}–{conflict.end}</p>}
  <button className="secundario" type="button" aria-expanded={open} disabled={disabled||loading} onClick={review}>
   {open?'Cerrar revisión':'Abrir actividad en conflicto'}
  </button>
  {open&&<section aria-label="Revisión de la actividad" aria-live="polite">
   {loading&&<p>Consultando actividad…</p>}
   {error&&<p>{error}</p>}
   {activity&&<dl><dt>Titular o responsable</dt><dd>{activity.displayName||activity.name||'Sin identificar'}</dd>
    <dt>Estado</dt><dd>{stateLabel(activity)}</dd>
    {activity.note&&<><dt>Observaciones</dt><dd>{activity.note}</dd></>}
   </dl>}
  </section>}
 </aside>
}

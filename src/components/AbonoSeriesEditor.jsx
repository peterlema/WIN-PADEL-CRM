import {useRef,useState} from 'react'
import {callApi} from '../api.js'
import {shortDate,today} from '../calendarUtils.js'
import {CourtPicker,DurationPicker,EndTime,TimePicker} from './ActivityControls.jsx'
import CalendarReveal from './CalendarReveal.jsx'
import ValidatedForm from './ValidatedForm.jsx'
import ReservationConflict from './ReservationConflict.jsx'

const weekdays=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo']
const activityNames={ABONO:'Abono',RESERVA:'Reserva',CLASE:'Clase',EVENTO:'Evento',BLOQUEO:'Bloqueo',DISPONIBILIDAD:'Horario especial de cancha'}
const reviewReasons={
 PAYMENT:'La fecha tiene un pago asociado. Revisá sus cobros y saldo antes de cambiar la serie.',
 CANCELLED:'La fecha ya tiene una cancelación registrada.',
 PERFORMED:'La fecha ya comenzó o está registrada como jugada.',
 OVERRIDE:'La fecha tiene una excepción de horario, cancha o duración.',
 OPERATION:'La fecha está vinculada a una operación de Recepción.',
 LINKED_ACCOUNT:'La fecha tiene una cuenta de Bar pendiente.',
 END_LIMIT:'El cambio desplazaría la fecha después del vencimiento del abono.',
 SKIP:'La fecha tiene una ausencia registrada.',
 SUCCESSOR:'El abono ya tiene un horario posterior registrado.'
}

function SlotSummary({label,slot}){
 if(!slot)return null
 return <div className="m05-detail"><strong>{label}</strong>
  <p>{weekdays[slot.weekday-1]} · {slot.court} · {slot.start} · {slot.duration} min</p>
  <p>{slot.endsOn&&slot.endsOn<slot.startsOn?'Sin fechas en vigencia':`Desde ${shortDate(slot.startsOn)}${slot.endsOn?' hasta '+shortDate(slot.endsOn):' · Sin fecha de finalización'}`}</p>
 </div>
}

function ConflictSummary({activity,review=false,disabled=false}){
 if(!activity)return null
 const date=activity.date?`${weekdays[(new Date(activity.date+'T12:00:00Z').getUTCDay()+6)%7]} ${shortDate(activity.date)}`:''
 return <CalendarReveal as="div" className="m05-warning" role="alert" watch={activity}>
  <strong>{review?'Hay una fecha que necesita revisión previa.':'El horario se superpone con otra actividad.'}</strong>
  <p>{activityNames[activity.kind]||'Actividad'}{activity.name?' · '+activity.name:''}</p>
  <p>{date}{activity.court?' · Cancha '+activity.court.slice(1):''}{activity.start?' · '+activity.start:''}{activity.end?'–'+activity.end:''}</p>
  {review&&<p>{reviewReasons[activity.source]||'Consultá la fecha antes de cambiar el abono.'}</p>}
  {!review&&['BOOKING','SERIES','FIXED_CLASS'].includes(activity.source)&&<ReservationConflict
   key={activity.id+' '+activity.date} conflict={activity} disabled={disabled} showSummary={false}/>}
 </CalendarReveal>
}

export default function AbonoSeriesEditor({series,occurrences,mode='EDIT',initialDate,locked,onCancel,onOccurrence,onConfirm}){
 const [scope,setScope]=useState('ONE')
 const first=initialDate>=today()?initialDate:occurrences[0]?.date||series.nextDate||''
 const [occurrenceId,setOccurrenceId]=useState(occurrences[0]?.id||'')
 const [draft,setDraft]=useState({effectiveDate:first,firstDate:first,court:series.court,start:series.start,duration:series.duration,reason:''})
 const [error,setError]=useState(''),[preview,setPreview]=useState(null),[loading,setLoading]=useState(false)
 const reviewing=useRef(false),ending=mode==='END'
 const input={abonoId:series.id,...draft,duration:Number(draft.duration),...(ending?{mode:'END'}:{})}
 const busy=locked||loading

 function update(field,value){
  setDraft(d=>({...d,[field]:value,...(field==='effectiveDate'&&(d.firstDate===d.effectiveDate||d.firstDate<value)?{firstDate:value}:{})}))
  setPreview(null)
  setError('')
 }

 async function review(){
  if(locked||reviewing.current)return
  reviewing.current=true
  setLoading(true)
  setPreview(null)
  setError('')
  try{setPreview(await callApi('calendar.abonoDesk.series.preview',input))}
  catch(e){setError(e.message)}
  finally{reviewing.current=false;setLoading(false)}
 }

 function submit(e){
  e.preventDefault()
  if(!busy) review()
 }

 const occurrence=occurrences.find(o=>o.id===occurrenceId)
 return <section aria-label={ending?'Finalización de abono':'Edición de abono'}>
  {!ending&&<div className="win-choices" role="group" aria-label="Alcance del cambio">
   <button type="button" className="secundario" aria-pressed={scope==='ONE'} disabled={busy} onClick={()=>setScope('ONE')}>Sólo esta fecha</button>
   <button type="button" className="secundario" aria-pressed={scope==='FUTURE'} disabled={busy} onClick={()=>setScope('FUTURE')}>Desde esta fecha</button>
  </div>}
  {!ending&&scope==='ONE'?<>
   <p>Elegí la fecha que querés corregir. Vas a poder revisar sus datos y las acciones de edición en Calendario.</p>
   {occurrences.length>0?<label>Fecha del abono<select value={occurrenceId} onChange={e=>setOccurrenceId(e.target.value)}>{occurrences.map(o=><option key={o.id} value={o.id}>{shortDate(o.date)} · {o.court} · {o.start}</option>)}</select></label>:<p>No hay fechas disponibles para editar en las próximas semanas.</p>}
   <div className="m05-toolbar">
    <button type="button" disabled={locked||!occurrence} onClick={()=>onOccurrence(occurrence)}>Abrir fecha para editar</button>
    <button type="button" className="secundario" disabled={locked} onClick={onCancel}>Cancelar cambios</button>
   </div>
  </>:<ValidatedForm error={error} onSubmit={submit}>
   <fieldset disabled={busy}>
    <p>{ending?'Las fechas desde la finalización se liberan después de revisar sus actividades y cobros.':'Las fechas anteriores se conservan. La nueva serie comienza en la primera fecha indicada y mantiene el vencimiento existente, si lo tiene.'}</p>
    <div className="m05-form-grid">
     <label>{ending?'Finalizar desde':'Cambiar desde'}<input type="date" required min={today()} value={draft.effectiveDate} onChange={e=>update('effectiveDate',e.target.value)}/></label>
     {!ending&&<label>Primera fecha del nuevo horario<input type="date" required min={draft.effectiveDate||today()} value={draft.firstDate} onChange={e=>update('firstDate',e.target.value)}/></label>}
    </div>
    {!ending&&<div className="win-schedule-grid">
     <CourtPicker value={draft.court} onChange={v=>update('court',v)}/>
     <TimePicker required value={draft.start} onChange={v=>update('start',v)}/>
     <DurationPicker value={draft.duration} onChange={v=>update('duration',v)}/>
     <EndTime date={draft.firstDate} start={draft.start} duration={draft.duration}/>
    </div>}
    <label>Motivo (opcional)<textarea maxLength={400} value={draft.reason} onChange={e=>update('reason',e.target.value)}/></label>
   </fieldset>
   {preview&&<section aria-label="Resultado de la revisión">
    <div className="m05-form-grid"><SlotSummary label="Horario actual" slot={preview.before}/><SlotSummary label={ending?'Vigencia resultante':'Horario propuesto'} slot={preview.after}/></div>
    <ConflictSummary activity={preview.conflict} disabled={busy}/>
    <ConflictSummary activity={preview.review} review/>
    {preview.canSave&&preview.affected?.length>0&&<details><summary>Fechas registradas afectadas ({preview.affected.length})</summary><ul>{preview.affected.map(a=><li key={a.id}>{shortDate(a.date)}{a.targetDate?' → '+shortDate(a.targetDate):' · Se libera'}</li>)}</ul></details>}
    {preview.canSave&&<p role="status">Cambio verificado. Confirmalo para guardarlo.</p>}
   </section>}
   <div className="m05-toolbar">
    <button type="submit" className={preview?.canSave?'secundario':undefined} disabled={busy}>{loading?'Verificando…':preview?'Volver a verificar':'Verificar cambio'}</button>
    {preview?.canSave&&preview.previewToken&&<button type="button" disabled={busy} onClick={()=>onConfirm({...input,previewToken:preview.previewToken})}>{ending?'Confirmar finalización':'Guardar y cerrar'}</button>}
    <button type="button" className="secundario" disabled={locked} onClick={onCancel}>Cancelar cambios</button>
   </div>
  </ValidatedForm>}
 </section>
}

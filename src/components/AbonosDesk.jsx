import CalendarReveal from './CalendarReveal.jsx'
import AbonoSeriesEditor from './AbonoSeriesEditor.jsx'
import {useEffect,useRef,useState} from 'react'
import {callApi} from '../api.js'
import {sessionStore} from '../environment.js'
import {COURTS,money,today,addDays,ZONE,label,paymentLabel,minutes,paidInWin} from '../calendarUtils.js'
import Modal from './Modal.jsx'
import {ClientPicker} from './CalendarClients.jsx'
import {TimePicker,DurationPicker} from './ActivityControls.jsx'
import BookingPaymentBadge from './BookingPaymentBadge.jsx'
import ValidatedForm from './ValidatedForm.jsx'
import ReservationConflict from './ReservationConflict.jsx'
import './abonos-desk.css'
const stampFormat=new Intl.DateTimeFormat('es-AR',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const stamp=d=>stampFormat.format(new Date(d)).replace(',','')
const days=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo']
const states={ACTIVE:'Activo',UPCOMING:'Por comenzar',ENDED:'Finalizado'}
const interestStates={PENDING:'Esperando',CONTACTED:'Contactado',OFFERED:'Ofrecido',ACCEPTED:'Aceptó',REJECTED:'Rechazó',WITHDRAWN:'Retirado'}
const interestLabels={...interestStates,AGREED:'Convertido en abono',CLOSED:'Cerrado'}
const activeInterest=w=>['PENDING','CONTACTED','OFFERED','ACCEPTED'].includes(w.status)
const api=(a,p={})=>callApi('calendar.abonoDesk.'+a,p)
const dateLabel=d=>d?d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4):'—'
const weekday=d=>(new Date(d+'T12:00:00Z').getUTCDay()+6)%7+1
const slotIsFuture=(date,start)=>Date.parse(`${Number(start.slice(0,2))<6?addDays(date,1):date}T${start}:00-03:00`)>Date.now()
const seriesStatus=series=>series.endsOn&&series.endsOn<series.startsOn?'ENDED':series.status
const historySlot=slot=>[slot.date&&dateLabel(slot.date),days[slot.weekday-1],slot.court,slot.start,
 slot.duration&&slot.duration+' min'].filter(Boolean).join(' · ')
function HistorySchedule({change}){
 const {before,after,effectiveDate}=change||{}
 if(!before?.court||!after?.court)return null
 const oldSlot=historySlot(before),newSlot=historySlot(after)
 if(oldSlot===newSlot&&!effectiveDate)return null
 return <details><summary>Ver cambio</summary>{effectiveDate&&<p>Desde {dateLabel(effectiveDate)}</p>}
  {oldSlot!==newSlot&&<><p>Antes · {oldSlot}</p><p>Después · {newSlot}</p></>}
  {after.endsOn&&before.endsOn!==after.endsOn&&<p>Vigencia hasta {dateLabel(after.endsOn)}</p>}
 </details>
}
const read=(k,fallback)=>{try{return JSON.parse(sessionStore.getItem(k))??fallback}catch{return fallback}}
function Note({note}){return <article className="abono-note"><strong>{note.occurrence_date?'Para el '+dateLabel(note.occurrence_date):'Permanente'}</strong><p>{note.text}</p><small>{stamp(note.created_at)} · {note.author}</small></article>}

function InterestRow({w,slot,run,locked,canWrite,preferredDate,vacancies=[]}){
 const [status,setStatus]=useState(w.status),[note,setNote]=useState(''),[date,setDate]=useState(''),[kind,setKind]=useState('RESERVA'),[converting,setConverting]=useState(false)
 useEffect(()=>setStatus(w.status),[w.status])
 useEffect(()=>{if(preferredDate)setDate(preferredDate)},[preferredDate])
 const validDate=Boolean(date)&&weekday(date)===Number(slot.weekday)&&slotIsFuture(date,slot.start)
 const final=Boolean(w.converted_booking_id)||['AGREED','CLOSED'].includes(w.status)
 const statusLabel=w.status==='CLOSED'&&w.converted_booking_id?'Convertido en reserva':interestLabels[w.status]||w.status
 return <li className="abono-interest"><div><strong>{w.name}</strong> · {w.phone||'Sin teléfono'} <span className="abono-tag">{statusLabel}</span><p>{w.note}</p><small>Ingreso {stamp(w.created_at)} · {w.author}</small>{w.converted_at&&<small>Conversión {stamp(w.converted_at)}{w.convertedByName?' · '+w.convertedByName:''}</small>}</div>
 {canWrite&&!final&&<details><summary>Contacto y seguimiento</summary><form onSubmit={e=>{e.preventDefault();run('interest.status',{id:w.id,abonoId:slot.id,status,note},()=>setNote(''))}}><fieldset disabled={locked}><label>Estado del interesado<select value={status} onChange={e=>setStatus(e.target.value)}>{Object.entries(interestStates).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label>Nota del contacto (opcional)<input maxLength={400} value={note} onChange={e=>setNote(e.target.value)}/></label><button type="button" className="secundario" onClick={()=>{setStatus('CONTACTED');run('interest.status',{id:w.id,abonoId:slot.id,status:'CONTACTED',note},()=>setNote(''))}}>Registrar contacto</button> <button>Guardar seguimiento</button></fieldset></form></details>}
 {canWrite&&!final&&w.status==='ACCEPTED'&&<>
  {!converting?<button type="button" className="secundario" disabled={locked} onClick={()=>{setKind('RESERVA');setDate(preferredDate||'');setConverting(true)}}>Convertir solicitud</button>:<ValidatedForm onSubmit={e=>{e.preventDefault();if(validDate)run('interest.convert',{id:w.id,kind,date})}}>
   <fieldset disabled={locked}>
    <label>Actividad a crear<select value={kind} onChange={e=>setKind(e.target.value)}><option value="RESERVA">Reserva regular</option><option value="ABONO">Abono fijo semanal</option></select></label>
    <label>Fecha confirmada{kind==='RESERVA'&&vacancies.length?<select required value={date} onChange={e=>setDate(e.target.value)}><option value="">Elegir fecha liberada</option>{vacancies.map(v=><option key={v.date} value={v.date}>{dateLabel(v.date)}</option>)}</select>:<input required type="date" min={today()} value={date} onChange={e=>setDate(e.target.value)}/>}</label>
    {date&&!validDate&&<p role="alert">Elegí un {days[slot.weekday-1].toLowerCase()} cuyo turno todavía no haya empezado.</p>}
    <p>{days[slot.weekday-1]} · {slot.court} · {slot.start} · {slot.duration} min</p>
    <p>Al confirmar, se verifica el horario, se crea la actividad con la tarifa vigente y se cierra la solicitud. El cobro se registra por separado.</p>
    <button disabled={!validDate}>{kind==='ABONO'?'Confirmar nuevo abono':'Confirmar reserva regular'}</button>
    <button type="button" className="secundario" onClick={()=>setConverting(false)}>Cancelar conversión</button>
   </fieldset>
  </ValidatedForm>}
 </>}
 </li>
}
function Interests({rows,slot,run,locked,canWrite,preferredDate,vacancies}){
 const [customer,setCustomer]=useState({}),[note,setNote]=useState('')
 return <><p>{rows.filter(activeInterest).length} interesados activos. La reserva o el abono se crean al confirmar la conversión.</p><ol className="abono-interests">{rows.map(w=><InterestRow key={w.id} {...{w,slot,run,locked,canWrite,preferredDate,vacancies}}/>)}</ol>{!rows.length&&<p>No hay interesados para este turno.</p>}
 {canWrite&&<form onSubmit={e=>{e.preventDefault();run('interest.add',{...(slot.id?{abonoId:slot.id}:{weekday:slot.weekday,court:slot.court,start:slot.start,duration:slot.duration}),customerId:customer.customerId,note},()=>{setCustomer({});setNote('')})}}><fieldset disabled={locked}><h4>Agregar interesado</h4><ClientPicker existingOnly label="Buscar cliente registrado" value={customer} onChange={setCustomer}/>{!customer.customerId&&<small>Seleccioná una coincidencia de la búsqueda. Esta acción no crea clientes.</small>}<label>Observación (opcional)<input maxLength={400} value={note} onChange={e=>setNote(e.target.value)}/></label><button disabled={!customer.customerId}>Agregar a este turno</button></fieldset></form>}</>
}

export default function AbonosDesk({user,canWrite,onOccurrence,onChanged,refresh:parentRefresh,initialEnding}){
 const key='win-abonos-desk:'+user?.id,pendingKey=key+':pending'
 const initial={day:weekday(today()),court:'',time:'',search:'',status:'CURRENT'}
 const [filters,setFilters]=useState(()=>read(key,initial)),[rows,setRows]=useState([]),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0)
 const [selected,setSelected]=useState(initialEnding?.id||null),[detail,setDetail]=useState(null),[detailError,setDetailError]=useState('')
 const [slot,setSlot]=useState(null),[slotRows,setSlotRows]=useState(null),[slotError,setSlotError]=useState(''),[vacancyDate,setVacancyDate]=useState('')
 const [editor,setEditor]=useState(initialEnding?'END':null),[endingDate,setEndingDate]=useState(initialEnding?.date||''),[error,setError]=useState(''),[message,setMessage]=useState('')
 const [conflict,setConflict]=useState(null)
 const [busy,setBusy]=useState(false),[pending,setPending]=useState(()=>read(pendingKey,null)),[checked,setChecked]=useState(false)
 const [noteText,setNoteText]=useState(''),[noteType,setNoteType]=useState('PERMANENT'),[noteDate,setNoteDate]=useState(''),[skipDate,setSkipDate]=useState(''),[skipReason,setSkipReason]=useState(''),[interestsOpen,setInterestsOpen]=useState(false)
 const follow=useRef(null),writing=useRef(false),locked=busy||Boolean(pending)
 useEffect(()=>{setFilters(read(key,initial));setPending(read(pendingKey,null))},[key])
 useEffect(()=>{sessionStore.setItem(key,JSON.stringify(filters))},[filters,key])
 useEffect(()=>{let alive=true;setLoading(true);api('list').then(r=>alive&&setRows(r.rows)).catch(e=>alive&&setError(e.message)).finally(()=>alive&&setLoading(false));return()=>{alive=false}},[refresh,parentRefresh])
 useEffect(()=>{
  setDetail(null);setDetailError('')
  if(!selected)return
  let alive=true
  api('detail',{abonoId:selected}).then(r=>alive&&setDetail(r)).catch(e=>alive&&setDetailError(e.message))
  return()=>{alive=false}
 },[selected,refresh,parentRefresh])
 useEffect(()=>{
  setSlotRows(null);setSlotError('')
  if(!slot)return
  let alive=true
  const timer=setTimeout(()=>api('slot',slot).then(r=>alive&&setSlotRows(r.rows)).catch(e=>alive&&setSlotError(e.message)),180)
  return()=>{alive=false;clearTimeout(timer)}
 },[slot,refresh,parentRefresh])
 const editFilter=(k,v)=>setFilters(f=>({...f,[k]:v}))
 function clearError(){setError('');setConflict(null)}
 function finish(done){
  setEditor(null);setSelected(null);setSlot(null)
  sessionStore.removeItem(pendingKey);setPending(null);setChecked(false)
  setRefresh(v=>v+1);onChanged();setMessage('Cambio guardado.');clearError()
  done?.()
 }
 async function send(job,done){
  if(writing.current)return
  writing.current=true;setBusy(true);clearError();setMessage('')
  try{await callApi(job.action,job.payload);finish(done)}
  catch(e){
   setError(e.message);setConflict(e.conflict||null)
   if(!e.network&&e.status<500){sessionStore.removeItem(pendingKey);setPending(null)}
   else setPending(job)
  }finally{writing.current=false;setBusy(false)}
 }
 function run(action,p,done){if(writing.current||locked||!canWrite)return;const job={action:action==='skip'?'calendar.skip':'calendar.abonoDesk.'+action,payload:{...p,requestId:crypto.randomUUID()}};sessionStore.setItem(pendingKey,JSON.stringify(job));setPending(job);setChecked(false);send(job,done)}
 async function consult(){
  if(!pending||writing.current||busy)return
  writing.current=true;setBusy(true)
  try{
   const r=await callApi('calendar.request',{requestId:pending.payload.requestId})
   if(r.found)finish()
   else{setChecked(true);setError('Todavía no hay una confirmación. Podés reintentar la misma solicitud.')}
  }catch(e){setError(e.message)}
  finally{writing.current=false;setBusy(false)}
 }
 const notices=<>{error&&<CalendarReveal watch={error} className="error" role="alert">{error}</CalendarReveal>}
  {conflict&&<ReservationConflict key={conflict.id+' '+conflict.date+' '+conflict.start} conflict={conflict} disabled={locked}/>}
  {pending&&!busy&&<div className="m05-warning"><p>El resultado está pendiente de confirmación.</p><button disabled={busy} onClick={consult}>Consultar resultado</button>{checked&&<button className="secundario" onClick={()=>send(pending)}>Reintentar la misma solicitud</button>}</div>}</>
 function open(id){setSelected(id);setDetail(null);setDetailError('');setEditor(null);setEndingDate('');setVacancyDate('');setNoteText('');setNoteType('PERMANENT');setNoteDate('');setSkipDate('');setSkipReason('');setInterestsOpen(false);clearError()}
 function closeDetail(){
  if(locked)return
  clearError()
  if(editor)setEditor(null)
  else setSelected(null)
 }
 function openOccurrence(occurrence){setEditor(null);setSelected(null);onOccurrence(occurrence)}
 function changeSlot(patch){setSlotRows(null);setSlotError('');setSlot(current=>({...current,...patch}))}
 const visible=rows.filter(r=>Number(r.weekday)===Number(filters.day)&&(!filters.court||r.court===filters.court)&&(!filters.time||r.start.includes(filters.time))&&(!filters.search||(r.name+' '+(r.phone||'')).toLocaleLowerCase('es-AR').includes(filters.search.toLocaleLowerCase('es-AR')))&&(filters.status==='ALL'||filters.status==='CURRENT'&&seriesStatus(r)!=='ENDED'||filters.status===seriesStatus(r))).sort((a,b)=>minutes(a.start)-minutes(b.start)||a.court.localeCompare(b.court)||a.name.localeCompare(b.name))
 const s=detail?.series,occurrences=detail?.occurrences||[]
 const vacancies=s?detail.vacancies.filter(v=>v.free&&slotIsFuture(v.date,s.start)):[]
 const editable=occurrences.filter(o=>o.status==='SCHEDULED'&&Date.parse(o.startsAt)>Date.now())
 const skippable=editable.filter(o=>!o.priorPayment),skipping=skippable.find(o=>o.id===skipDate)
 const protectedDates=editable.filter(o=>o.priorPayment)
 const exceptions=s?occurrences.filter(o=>o.status!=='CANCELLED'&&(o.court!==s.court||o.start!==s.start||Number(o.duration)!==Number(s.duration))):[]
 const retry=()=>setRefresh(v=>v+1)
 return <section className="tarjeta wide abonos-desk"><div className="m05-heading"><div><h2>Agenda de abonos</h2><p>Turnos recurrentes y seguimiento de recepción</p></div><div className="m05-toolbar"><button className="secundario" disabled={busy} onClick={retry}>Actualizar abonos</button><button className="secundario" disabled={locked} onClick={()=>{clearError();setSlotRows(null);setSlotError('');setSlot({weekday:filters.day,court:filters.court||'C4',start:'18:00',duration:90})}}>Interesados por turno</button></div></div>
 {!selected&&!slot&&notices}{message&&<CalendarReveal watch={message} role="status" className="aviso">{message}</CalendarReveal>}
 <div role="tablist" aria-label="Días de abonos" className="abono-days">{days.map((d,i)=><button key={d} role="tab" id={'abono-day-'+i} aria-selected={Number(filters.day)===i+1} aria-controls="abono-day-panel" className="secundario" onClick={()=>editFilter('day',i+1)}>{d}</button>)}</div>
 <div role="tabpanel" id="abono-day-panel" aria-labelledby={'abono-day-'+(Number(filters.day)-1)}>
 <div className="abono-filters"><label>Cliente o teléfono<input type="search" value={filters.search} onChange={e=>editFilter('search',e.target.value)} placeholder="Buscar titular"/></label><label>Cancha<select value={filters.court} onChange={e=>editFilter('court',e.target.value)}><option value="">Todas</option>{COURTS.map(c=><option key={c}>{c}</option>)}</select></label><label>Horario<input value={filters.time} onChange={e=>editFilter('time',e.target.value)} placeholder="20:00"/></label><label>Estado<select value={filters.status} onChange={e=>editFilter('status',e.target.value)}><option value="CURRENT">Vigentes</option><option value="ALL">Todos</option>{Object.entries(states).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label></div>
 <p className="m05-help" role="status">{loading?'Cargando abonos…':visible.length+' abonos · '+days[filters.day-1]}</p>
 <table className="abono-sheet"><colgroup>{[8,6,19,13,9,12,24,9].map((w,i)=><col key={i} style={{width:w+'%'}}/>)}</colgroup><thead><tr>{['Horario','Cancha','Titular','Teléfono','Estado','Próxima fecha','Avisos / notas','Espera'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.id}><td data-label="Horario"><strong>{r.start}</strong></td><td data-label="Cancha">{r.court}</td><td data-label="Titular"><button className="abono-name" onClick={()=>open(r.id)}>{r.name}</button></td><td data-label="Teléfono">{r.phone||'Sin teléfono'}</td><td data-label="Estado">{states[seriesStatus(r)]}</td><td data-label="Próxima fecha">{dateLabel(r.nextDate)}</td><td data-label="Avisos / notas">{r.nextAbsence&&<span className="abono-absence">No viene {dateLabel(r.nextAbsence.date)} · {r.nextAbsence.reason}</span>}{r.notePreview?<span>{r.notePreview.date&&dateLabel(r.notePreview.date)+' · '}{r.notePreview.text}</span>:r.legacyNote&&<span>{r.legacyNote}</span>}{!r.nextAbsence&&!r.notePreview&&!r.legacyNote&&'—'}</td><td data-label="Espera"><button className="abono-name" onClick={()=>{open(r.id);setInterestsOpen(true)}} aria-label={'Ver '+r.interestCount+' interesados de '+r.name}>{r.interestCount}</button></td></tr>)}</tbody></table>{!loading&&!visible.length&&<p>No hay abonos para este día y estos filtros.</p>}
 </div>
 {selected&&<Modal busy={busy} closeDisabled={Boolean(pending)} titulo={editor==='END'?'Finalizar abono':editor?'Editar abono':'Ficha del abono'} onCerrar={closeDetail}>{notices}
 {detailError?<><CalendarReveal className="error" watch={detailError} role="alert">{detailError}</CalendarReveal><button type="button" className="secundario" onClick={retry}>Reintentar ficha</button></>:!detail?<p role="status">Cargando ficha…</p>:editor?<AbonoSeriesEditor series={s} occurrences={editable} mode={editor} initialDate={endingDate} locked={locked} onCancel={closeDetail} onOccurrence={openOccurrence} onConfirm={payload=>run('series.change',payload)}/>:<>
 <h3>{s.name}</h3><p>Teléfono: {s.phone||'Sin teléfono registrado'}</p>
 <p>{days[s.weekday-1]} · {s.start}–{label(minutes(s.start)+Number(s.duration))} · {s.court} · {s.duration} min · {states[seriesStatus(s)]}</p>
 <p>Desde {dateLabel(s.startsOn)}{s.endsOn?' hasta '+dateLabel(s.endsOn):' · Sin fecha de finalización'}</p>
 {canWrite&&seriesStatus(s)!=='ENDED'&&<div className="m05-toolbar">
  <button type="button" className="secundario" disabled={locked} onClick={()=>{clearError();setEditor('EDIT')}}>Editar abono</button>
  <button type="button" className="secundario" disabled={locked} onClick={()=>{clearError();setEndingDate('');setEditor('END')}}>Finalizar abono</button>
 </div>}
 {vacancies.map(v=><div className="abono-vacancy" key={v.date}><strong>Cancha liberada para el {dateLabel(v.date)} — {s.interestCount} interesados</strong><span>{v.reason}</span><button type="button" className="secundario" disabled={locked} onClick={()=>{setVacancyDate(v.date);setInterestsOpen(true);setTimeout(()=>follow.current?.scrollIntoView({behavior:'smooth',block:'start'}),0)}}>Consultar interesados</button></div>)}
 <details open className="abono-section"><summary>Próximas fechas y pagos</summary><div className="abono-occurrences">{occurrences.map(o=><article key={o.id}><div><strong>{dateLabel(o.date)} · {o.start} · {o.court}</strong><small>{o.status==='CANCELLED'?'Ausencia / fecha liberada':o.status==='PERFORMED'?'Jugada':paymentLabel[o.paymentStatus]} · Recibido en WIN {money(paidInWin(o))}{o.priorPayment&&' · Pago anterior '+money(o.priorPayment.amount)} · Saldo {money(o.balance)}</small></div><BookingPaymentBadge booking={o}/>{o.status!=='CANCELLED'&&<button className="secundario" disabled={locked} onClick={()=>openOccurrence(o)}>Ver fecha / cobros</button>}</article>)}</div>{!occurrences.length&&<p>No hay próximas fechas en las siguientes 12 semanas.</p>}
 {canWrite&&skippable.length>0&&<form onSubmit={e=>{e.preventDefault();if(skipping)run('skip',{id:skipping.id,note:skipReason.trim()?('No viene: '+skipReason.trim()).slice(0,400):'Ausencia avisada'},()=>{setSkipDate('');setSkipReason('')})}}><fieldset disabled={locked}><h4>No viene / Saltar esta fecha</h4><label>Ocurrencia próxima<select required value={skipDate} onChange={e=>setSkipDate(e.target.value)}><option value="">Elegir fecha</option>{skippable.map(o=><option key={o.id} value={o.id}>{dateLabel(o.date)} · {o.start} · {o.court}</option>)}</select></label><label>Motivo (opcional)<input maxLength={400} value={skipReason} onChange={e=>setSkipReason(e.target.value)}/></label><p className="m05-help">Se libera sólo esta fecha. El abono sigue activo.</p>
  {skipping&&(Number(paidInWin(skipping))>0?<p className="m05-warning" role="status">Esta fecha tiene {money(paidInWin(skipping))} de cobros aplicados. Si se confirma la ausencia, ese importe se aplica a próximas fechas con saldo del mismo abono. El cobro original y su caja se conservan.</p>:<p role="status">Esta fecha no tiene cobros aplicados.</p>)}
  <button disabled={!skipping}>Confirmar ausencia</button></fieldset></form>}
 {canWrite&&protectedDates.map(o=><p className="m05-help" key={o.id}>{dateLabel(o.date)} tiene un pago anterior a WIN de {money(o.priorPayment.amount)}. Consultá esa fecha para revisar el pago antes de cambiarla.</p>)}
 </details>
 <details open className="abono-section"><summary>Notas del abono</summary>{s.legacyNote&&<article className="abono-note"><strong>Observación original</strong><p>{s.legacyNote}</p><small>{stamp(s.legacyCreatedAt)} · {s.legacyAuthor}</small></article>}{detail.notes.filter(n=>!n.occurrence_date||n.occurrence_date>=today()).slice(0,3).map(n=><Note key={n.id} note={n}/>)}<details><summary>Historial completo de notas ({detail.notes.length})</summary>{detail.notes.map(n=><Note key={n.id} note={n}/>)}</details>
 {canWrite&&<form onSubmit={e=>{e.preventDefault();run('note.add',{abonoId:s.id,text:noteText,date:noteType==='DATE'?noteDate:null},()=>setNoteText(''))}}><fieldset disabled={locked}><label>Tipo de nota<select value={noteType} onChange={e=>setNoteType(e.target.value)}><option value="PERMANENT">Permanente</option><option value="DATE">Para una fecha</option></select></label>{noteType==='DATE'&&<label>Fecha de la observación<input required type="date" value={noteDate} onChange={e=>setNoteDate(e.target.value)}/></label>}<label>Nueva nota<textarea required maxLength={1000} value={noteText} onChange={e=>setNoteText(e.target.value)}/></label><button>Agregar nota</button><small>Las notas anteriores se conservan con su fecha y autor.</small></fieldset></form>}</details>
 <details className="abono-section"><summary>Ausencias y excepciones de horario</summary>{detail.absences.map(a=><article className="abono-note" key={a.skip_date}><strong>No viene el {dateLabel(a.skip_date)}</strong><p>{a.reason}</p><small>Avisó el {stamp(a.created_at)} · {a.author}</small></article>)}{exceptions.map(o=><article key={o.id} className="abono-note"><strong>{dateLabel(o.date)} · {o.court} · {o.start}–{o.end}</strong><p>{o.duration} min · Horario distinto al habitual</p></article>)}{!detail.absences.length&&!exceptions.length&&<p>Sin ausencias ni excepciones de horario registradas.</p>}</details>
 <details className="abono-section" open={interestsOpen} onToggle={e=>setInterestsOpen(e.currentTarget.open)} ref={follow}><summary>Lista de espera del turno ({s.interestCount})</summary><Interests rows={detail.interests} slot={s} {...{run,locked,canWrite,vacancies}} preferredDate={vacancyDate}/></details>
 {detail.priorPayments?.length>0&&<details className="abono-section">
  <summary>Historial de pagos anteriores</summary>
  {detail.priorPayments.map(p=><article key={p.bookingId} className="abono-note">
   <strong>{money(p.amount)} · Para el {dateLabel(p.date)}</strong>
   <p>Recibido el {dateLabel(p.paidDate)}</p>
   {p.reason&&<p>{p.reason}</p>}
   <small>{p.recognizedBy} · {stamp(p.recognizedAt)}</small>
  </article>)}
 </details>}
 <details className="abono-section"><summary>Historial de cobros originales</summary>{detail.payments.map((p,i)=><p key={i}>{stamp(p.paidAt)} · Para {dateLabel(p.date)} · {money(p.amount)} · {p.method==='CASH'?'Efectivo':'Transferencia'} · {p.author}</p>)}{!detail.payments.length&&<p>Sin cobros asociados.</p>}</details>
 {detail.seriesHistory?.length>1&&<details className="abono-section"><summary>Historial de horarios ({detail.seriesHistory.length})</summary>{detail.seriesHistory.map(schedule=><article className="abono-note" key={schedule.id}><strong>{days[schedule.weekday-1]} · {schedule.court} · {schedule.start} · {schedule.duration} min</strong><p>{schedule.endsOn&&schedule.endsOn<schedule.startsOn?'Sin fechas en vigencia':`Desde ${dateLabel(schedule.startsOn)}${schedule.endsOn?' hasta '+dateLabel(schedule.endsOn):' · Sin fecha de finalización'}`}</p></article>)}</details>}
 {detail.historicalBookings?.length>0&&<details className="abono-section"><summary>Historial de fechas registradas ({detail.historicalBookings.length})</summary>{detail.historicalBookings.map(o=><article className="abono-note" key={o.id}><strong>{dateLabel(o.date)} · {o.court} · {o.start}</strong><p>{o.status==='CANCELLED'?'Cancelada':o.status==='PERFORMED'?'Jugada':'Programada'} · Recibido en WIN {money(paidInWin(o))}{o.priorPayment&&' · Pago anterior '+money(o.priorPayment.amount)}</p>{o.cancelReason&&<p>{o.cancelReason}</p>}</article>)}</details>}
 <details className="abono-section"><summary>Historial de cambios</summary>{detail.history.map((h,i)=><article className="abono-note" key={i}><strong>{h.action.includes('NOTE_ADD')?'Nota agregada':h.action.includes('INTEREST_ADD')?'Interesado agregado':h.action.includes('INTEREST_STATUS')?'Seguimiento de interesado':h.action.includes('INTEREST_CONVERT')?'Solicitud convertida':h.action.includes('SERIES_CHANGE')?'Cambio de horario habitual':h.action.includes('SERIES_END')?'Finalización del abono':h.action.includes('SKIP')?'Fecha salteada':'Modificación del abono'}</strong><p>{h.detail?.note||h.detail?.reason}</p>{h.detail?.after?.status&&interestLabels[h.detail.after.status]&&<p>Estado: {interestLabels[h.detail.after.status]}</p>}<small>{stamp(h.occurred_at)} · {h.author}</small><HistorySchedule change={h.detail}/></article>)}</details>
 </>}</Modal>}
 {slot&&<Modal busy={busy} closeDisabled={Boolean(pending)} titulo="Lista de espera por turno" onCerrar={()=>{if(!locked){setSlot(null);clearError()}}}>{notices}<div className="abono-slot-form"><label>Día<select disabled={locked} value={slot.weekday} onChange={e=>changeSlot({weekday:Number(e.target.value)})}>{days.map((d,i)=><option key={d} value={i+1}>{d}</option>)}</select></label><label>Cancha<select disabled={locked} value={slot.court} onChange={e=>changeSlot({court:e.target.value})}>{COURTS.map(c=><option key={c}>{c}</option>)}</select></label><TimePicker label="Horario solicitado" disabled={locked} value={slot.start} onChange={start=>changeSlot({start})}/><DurationPicker disabled={locked} value={slot.duration} onChange={duration=>changeSlot({duration})}/></div>
 {slotError?<><CalendarReveal className="error" watch={slotError} role="alert">{slotError}</CalendarReveal><button type="button" className="secundario" onClick={retry}>Reintentar consulta</button></>:slotRows===null?<p role="status">Consultando interesados…</p>:<Interests key={JSON.stringify(slot)} rows={slotRows} {...{slot,run,locked,canWrite}}/>}</Modal>}
 </section>
}

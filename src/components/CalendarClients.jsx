import {TimePicker,CourtPicker,DurationPicker} from './ActivityControls.jsx'
import ValidatedForm from './ValidatedForm.jsx'
import Modal from './Modal.jsx'
import ReservationConflict from './ReservationConflict.jsx'
import {useEffect,useState} from 'react'
import {callApi} from '../api.js'
import {addDays,currentPosition,kindLabel,longDate,minutes,monday,money,stateLabel,timestamp,today} from '../calendarUtils.js'
const api=(a,p={})=>callApi('calendar.'+a,p)

export function ClientPicker({value,onChange,required=false,label='Referente',disabled=false,existingOnly=false}){
 const [matches,setMatches]=useState([]),[query,setQuery]=useState(''),[error,setError]=useState('')
 useEffect(()=>{let alive=true;const timer=setTimeout(()=>{if(query.trim().length<2){setMatches([]);return}api('customers',{search:query}).then(r=>alive&&setMatches(r.rows)).catch(e=>alive&&setError(e.message))},250);return()=>{alive=false;clearTimeout(timer)}},[query])
 return <fieldset disabled={disabled} className="m05-client-picker"><legend>{label}{existingOnly?' · elegir cliente existente':required?' · obligatorio':' · opcional'}</legend><div className="m05-form-grid"><label data-field="customer">Nombre completo<input value={value.customerName||''} maxLength={120} required={required||existingOnly} autoComplete="off" onChange={e=>{onChange({...value,customerName:e.target.value,customerId:null});setQuery(e.target.value)}}/></label><label data-field="phone">Teléfono<input type="tel" readOnly={existingOnly} value={value.phone||''} maxLength={25} required={required} onChange={e=>{onChange({...value,phone:e.target.value,customerId:value.existingPhoneMissing?value.customerId:null});setQuery(e.target.value)}}/></label></div>{value.customerId&&<small>Cliente existente seleccionado</small>}{error&&<small role="alert">{error}</small>}{matches.length>0&&!value.customerId&&<div className="m05-matches" aria-label="Clientes coincidentes">{matches.map(c=><button type="button" className="secundario" key={c.id} onClick={()=>{onChange({...value,customerId:c.id,customerName:c.name,phone:c.phone||'',existingPhoneMissing:!c.phone});setMatches([]);setQuery('')}}>{c.name} · {c.phone||'Sin teléfono'}</button>)}</div>}</fieldset>
}

export function Customers({write,busy,refresh,error:saveError=''}){
 const [search,setSearch]=useState(''),[offset,setOffset]=useState(0),[rows,setRows]=useState([]),[detail,setDetail]=useState(null),[form,setForm]=useState(null),[error,setError]=useState('')
 useEffect(()=>{let alive=true;const timer=setTimeout(()=>api('customers',{search,offset}).then(r=>alive&&setRows(r.rows)).catch(e=>alive&&setError(e.message)),200);return()=>{alive=false;clearTimeout(timer)}},[search,offset,refresh])
 async function open(id){try{setDetail(await api('customer.detail',{id}))}catch(e){setError(e.message)}}
 return <section className="tarjeta wide"><div className="m05-heading"><h2>Clientes de WIN</h2><button onClick={()=>{setForm({customerName:'',phone:'',firstName:'',lastName:'',note:''});setDetail(null)}}>Agregar cliente</button></div><label>Buscar nombre o teléfono<input value={search} onChange={e=>{setSearch(e.target.value);setOffset(0)}}/></label>{error&&<p className="error">{error}</p>}<div className="m05-client-list">{rows.map(c=><button key={c.id} className="secundario" onClick={()=>open(c.id)}><strong>{c.name}</strong><span>{c.phone||'Sin teléfono registrado'}</span></button>)}</div>{!rows.length&&<p>No hay clientes para esta búsqueda.</p>}<div className="m05-toolbar"><button className="secundario" disabled={!offset} onClick={()=>setOffset(Math.max(0,offset-50))}>Anteriores</button><button className="secundario" disabled={rows.length<50} onClick={()=>setOffset(offset+50)}>Más clientes</button></div>
 {detail?.customer&&<article className="m05-detail"><h3>{detail.customer.name}</h3><p>{detail.customer.phone} · {detail.customer.note}</p><button className="secundario" onClick={()=>setForm({editId:detail.customer.id,customerId:detail.customer.id,customerName:detail.customer.name,phone:detail.customer.phone||'',firstName:detail.customer.first_name,lastName:detail.customer.last_name,note:detail.customer.note})}>Editar ficha</button><h4>Actividades y asistencia</h4>{detail.bookings.length?detail.bookings.map(b=><p key={b.id}>{longDate(b.date)} · {b.start} · {kindLabel[b.kind]} · {stateLabel(b)} · {money(b.price)}</p>):<p>Todavía no tiene actividades vinculadas.</p>}<h4>Abonos actuales y anteriores</h4>{detail.abonos.map(a=><p key={a.id}>{a.court} · {a.start_time.slice(0,5)} · Desde {a.starts_on}{a.ends_on?' hasta '+a.ends_on:' · Activo'}</p>)}</article>}
 {form&&<ValidatedForm error={saveError||error} className="m05-detail" onSubmit={e=>{e.preventDefault();write('customer.save',{...form,customerId:form.editId||null},()=>{setForm(null);setDetail(null)})}}><fieldset disabled={busy}><h3>{form.customerId?'Editar cliente':'Nuevo cliente'}</h3><ClientPicker value={form} onChange={setForm}/><div className="m05-form-grid"><label>Nombre<input value={form.firstName||''} maxLength={80} onChange={e=>setForm({...form,firstName:e.target.value})}/></label><label>Apellido<input value={form.lastName||''} maxLength={80} onChange={e=>setForm({...form,lastName:e.target.value})}/></label></div><label>Observaciones<textarea value={form.note||''} maxLength={400} onChange={e=>setForm({...form,note:e.target.value})}/></label><div className="m05-toolbar"><button>Guardar y cerrar</button><button type="button" className="secundario" disabled={busy} onClick={()=>setForm(null)}>Cancelar</button></div></fieldset></ValidatedForm>}
 </section>
}

const waitlistDays=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo']
const waitlistStatus={PENDING:'Pendiente',CONTACTED:'Contactado',OFFERED:'Ofrecido',ACCEPTED:'Aceptó',REJECTED:'Rechazó',WITHDRAWN:'Retirado',AGREED:'Abono acordado',CLOSED:'Cerrado'}
function waitlistForm(w){
 return {id:w.id,customerId:w.customer_id,customerName:w.name,phone:w.phone,weekdays:w.weekdays,
  windows:w.windows,duration:w.duration_min,court:w.court||'',note:w.note,status:w.status,abonoId:w.abono_id}
}
function firstOpportunityDate(o){
 const from=o.available_from>today()?o.available_from:today()
 const candidate=addDays(monday(from),o.weekday-1)
 return candidate<from||(currentPosition(candidate)??-1)>=minutes(o.start)?addDays(candidate,7):candidate
}

export function Waitlist({write,busy,refresh,error:saveError='',conflict}){
 const [data,setData]=useState({rows:[],opportunities:[]}),[form,setForm]=useState(null),[conversion,setConversion]=useState(null),[error,setError]=useState('')
 useEffect(()=>{
  let alive=true
  api('abonoDesk.interest.general').then(r=>{if(alive){setData(r);setError('')}}).catch(e=>{if(alive)setError(e.message)})
  return()=>{alive=false}
 },[refresh])
 const rows=data.rows.filter(w=>!w.slot_weekday)
 const byId=new Map(rows.map(w=>[w.id,w]))
 const empty={customerName:'',phone:'',weekdays:[],windows:[{from:'18:00',to:'23:00'}],duration:90,court:'',note:'',status:'PENDING'}
 return <section className="tarjeta wide">
  <div className="m05-heading"><h2>Lista de espera de abonos</h2><button disabled={busy} onClick={()=>setForm(empty)}>Agregar interesado</button></div>
  {error&&<p className="error" role="alert">{error}</p>}
  <p>Registrá la aceptación del interesado antes de confirmar una reserva o un abono.</p>
  {data.opportunities.map(o=>{
   const interest=byId.get(o.waitlist_id)
   if(!interest)return null
   const firstDate=firstOpportunityDate(o)
   const active=conversion?.id===o.id
   const correctDate=active&&conversion.date>=firstDate&&addDays(monday(conversion.date),o.weekday-1)===conversion.date
   return <article className="m05-opportunity" key={o.id}>
    <strong>{o.name} · {waitlistStatus[interest.status]}</strong>
    <p>{o.phone} · {waitlistDays[o.weekday-1]} · {o.start.slice(0,5)} · {o.court} · {o.duration} min</p>
    {interest.status==='ACCEPTED'?<>
     {!active&&<button className="secundario" disabled={busy} onClick={()=>setConversion({id:o.id,date:firstDate,kind:'RESERVA'})}>Convertir oportunidad</button>}
     {active&&<ValidatedForm error={saveError} onSubmit={e=>{
      e.preventDefault()
      if(correctDate)write('abonoDesk.interest.convert',{id:interest.id,opportunityId:o.id,date:conversion.date,kind:conversion.kind},()=>setConversion(null))
     }}>
      <fieldset disabled={busy}>
       <div className="m05-form-grid">
        <label>Fecha confirmada<input type="date" min={firstDate} required value={conversion.date} onChange={e=>setConversion({...conversion,date:e.target.value})}/></label>
        <label>Crear<select value={conversion.kind} onChange={e=>setConversion({...conversion,kind:e.target.value})}><option value="RESERVA">Reserva regular</option><option value="ABONO">Abono fijo</option></select></label>
       </div>
       {conversion.date&&!correctDate&&<p role="alert">Elegí un {waitlistDays[o.weekday-1].toLowerCase()} desde el {longDate(firstDate)}.</p>}
       {saveError&&conflict&&<ReservationConflict key={conflict.id+' '+conflict.date+' '+conflict.start} conflict={conflict} disabled={busy}/>}
       <div className="m05-toolbar"><button disabled={!correctDate}>Confirmar {conversion.kind==='ABONO'?'abono':'reserva'}</button><button type="button" className="secundario" onClick={()=>setConversion(null)}>Cancelar</button></div>
      </fieldset>
     </ValidatedForm>}
    </>:<button className="secundario" disabled={busy} onClick={()=>write('waitlist.save',{...waitlistForm(interest),status:'ACCEPTED'})}>Registrar aceptación</button>}
   </article>
  })}
  <div className="m05-client-list">
   {rows.map(w=><button key={w.id} className="secundario" disabled={busy||Boolean(w.converted_booking_id)} onClick={()=>setForm(waitlistForm(w))}>
    <strong>{w.name} · {w.converted_booking_id&&w.status==='CLOSED'?'Reserva confirmada':waitlistStatus[w.status]}</strong>
    <span>{w.weekdays.map(d=>waitlistDays[d-1]).join(', ')} · {w.windows.map(t=>t.from+'–'+t.to).join(', ')} · {w.duration_min} min · {w.court||'Cualquier cancha'}</span>
    <small>{timestamp(w.converted_at||w.created_at)}</small>
   </button>)}
  </div>
  {!rows.length&&<p>No hay solicitudes generales cargadas. Las solicitudes por turno se consultan en Sólo abonos.</p>}
  {form&&<Modal busy={busy} titulo="Disponibilidad del interesado" onCerrar={()=>!busy&&setForm(null)} footer={<>
   <button type="button" className="secundario" disabled={busy} onClick={()=>setForm(null)}>Cancelar</button>
   <button type="submit" form="waitlist-form" disabled={busy}>Guardar y cerrar</button>
  </>}>
   <ValidatedForm id="waitlist-form" error={saveError||error} onSubmit={e=>{e.preventDefault();write('waitlist.save',form,()=>setForm(null))}}>
    <fieldset disabled={busy}>
     <ClientPicker required value={form} onChange={setForm}/>
     <fieldset><legend>Días disponibles</legend><div className="m05-days">
      {waitlistDays.map((day,i)=><label key={day}><input type="checkbox" checked={form.weekdays.includes(i+1)} onChange={e=>setForm({...form,weekdays:e.target.checked?[...form.weekdays,i+1]:form.weekdays.filter(v=>v!==i+1)})}/>{day}</label>)}
     </div></fieldset>
     {form.windows.map((w,i)=><div className="m05-form-grid" key={i}>
      <TimePicker label="Desde" value={w.from} required onChange={time=>setForm({...form,windows:form.windows.map((v,j)=>j===i?{...v,from:time}:v)})}/>
      <TimePicker label="Hasta" value={w.to} required allowAfterMidnight onChange={time=>setForm({...form,windows:form.windows.map((v,j)=>j===i?{...v,to:time}:v)})}/>
      {i>0&&<button type="button" className="secundario" onClick={()=>setForm({...form,windows:form.windows.filter((_,j)=>j!==i)})}>Quitar franja</button>}
     </div>)}
     <button type="button" className="secundario" disabled={form.windows.length>=14} onClick={()=>setForm({...form,windows:[...form.windows,{from:'08:00',to:'12:00'}]})}>Agregar franja horaria</button>
     <div className="m05-form-grid">
      <DurationPicker label="Duración deseada" value={form.duration} onChange={duration=>setForm({...form,duration})}/>
      <CourtPicker label="Cancha preferida" optional value={form.court} onChange={court=>setForm({...form,court})}/>
      <label>Seguimiento<select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>
       {Object.entries(waitlistStatus).filter(([status])=>status!=='AGREED'||form.abonoId).map(([status,label])=><option key={status} value={status}>{label}</option>)}
      </select></label>
     </div>
     <label>Observaciones<textarea maxLength={400} value={form.note} onChange={e=>setForm({...form,note:e.target.value})}/></label>
    </fieldset>
   </ValidatedForm>
  </Modal>}
 </section>
}

import {useEffect,useState} from 'react'
import {callApi} from '../api.js'
import {money,today,addDays,longDate} from '../calendarUtils.js'
import {parseMoneyInput,moneyInputValue} from '../money.js'
import MoneyInput from './MoneyInput.jsx'
import {ClientPicker} from './CalendarClients.jsx'
import Modal from './Modal.jsx'
import useActionLock from './useActionLock.js'
import './events.css'
import {eventSchedule} from '../eventSchedule.js'

const api=(action,p={})=>callApi('events.'+action,p)
const uuid=()=>crypto.randomUUID()
const titles={OPEN_COURT:'Cancha Abierta',SPECIAL:'Evento especial',TOURNAMENT:'Torneo'}
const states={SCHEDULED:'Programado',RESCHEDULED:'Reprogramado',DONE:'Realizado',CANCELLED:'Cancelado',PAUSED:'Pausado'}
const fresh=()=>({date:today(),weekly:true,name:'Cancha Abierta',type:'OPEN_COURT',courts:['C1'],start:'20:00',duration:180,capacity:16,organizer:'',teachers:[],price:'',teacherPay:'',organizerPay:'',otherCosts:'',note:''})
const amounts=['price','teacherPay','organizerPay','otherCosts']
const payload=f=>Object.fromEntries(Object.entries(f).filter(([k])=>!['date','weekly'].includes(k)).map(([k,v])=>[k,amounts.includes(k)?parseMoneyInput(v):v]))
const editable=e=>({...e.data,date:e.date,...Object.fromEntries(amounts.map(k=>[k,moneyInputValue(e.data[k])]))})

function EventFields({value:f,onChange,coaches}){
 const set=(k,v)=>onChange({...f,[k]:v})
 return <div className="events-fields">
  <label>Nombre<input required minLength={3} maxLength={120} value={f.name} onChange={e=>set('name',e.target.value)}/></label>
  <label>Tipo<select value={f.type} onChange={e=>set('type',e.target.value)}>{Object.entries(titles).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
  <label>Fecha<input type="date" required value={f.date} onChange={e=>set('date',e.target.value)}/></label>
  <label>Inicio<input type="time" step={900} required value={f.start} onChange={e=>set('start',e.target.value)}/></label>
  <label>Duración (minutos)<input type="number" min={15} max={720} step={15} required value={f.duration} onChange={e=>set('duration',Number(e.target.value))}/></label>
  <p className="m05-help" role="status">{eventSchedule(f.date,f.start,f.duration)}</p>
  <fieldset><legend>Canchas</legend>{['C1','C2','C3','C4'].map(c=><label className="events-check" key={c}><input type="checkbox" checked={f.courts.includes(c)} onChange={e=>set('courts',e.target.checked?[...f.courts,c]:f.courts.filter(x=>x!==c))}/>{c}</label>)}</fieldset>
  <label>Organizador responsable<input required minLength={2} maxLength={120} value={f.organizer} onChange={e=>set('organizer',e.target.value)}/></label>
  <label>Cupo máximo<input type="number" required min={1} max={1000} value={f.capacity} onChange={e=>set('capacity',Number(e.target.value))}/></label>
  <fieldset><legend>Profesores</legend>{coaches.map(c=><label className="events-check" key={c.id}><input type="checkbox" checked={f.teachers.includes(c.id)} onChange={e=>set('teachers',e.target.checked?[...f.teachers,c.id]:f.teachers.filter(x=>x!==c.id))}/>{c.name}</label>)}</fieldset>
  {amounts.map((k,i)=><label key={k}>{['Inscripción por persona ($)','Remuneración total profesores ($)','Honorarios organizador ($)','Otros costos directos ($)'][i]}<MoneyInput required value={f[k]} onChange={e=>set(k,e.target.value)}/></label>)}
  <label>Observaciones<textarea maxLength={400} value={f.note} onChange={e=>set('note',e.target.value)}/></label>
 </div>
}

export default function EventsDesk({initial,onClose,onChanged,coaches=[],canWrite=true,canCollect=false,shift}){
 const [period,setPeriod]=useState({start:today(),end:addDays(today(),28)}),[list,setList]=useState({series:[],editions:[]}),[edition,setEdition]=useState(null),[form,setForm]=useState(initial?.create?{...fresh(),date:initial.date||today(),...(initial.court?{courts:[initial.court]}:{}),...(initial.start?{start:initial.start}:{})}:null),[scope,setScope]=useState('create')
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[search,setSearch]=useState(''),[registration,setRegistration]=useState(null),[payment,setPayment]=useState(null),[pending,setPending]=useState(null),[refresh,setRefresh]=useState(0)
 const actionLock=useActionLock()
 useEffect(()=>{let active=true;setLoading(true);api('list',period).then(r=>active&&setList(r)).catch(e=>active&&setError(e.message)).finally(()=>active&&setLoading(false));return()=>{active=false}},[period.start,period.end,refresh])
 useEffect(()=>{if(initial?.seriesId)open(initial)},[])
 const locked=busy||Boolean(pending)
 const base=edition?{seriesId:edition.series_id,sourceDate:edition.source_date,revision:edition.revision}:{}
 async function execute(action,p,done,recovery){
  if(busy||(pending&&!recovery)||!actionLock.acquire())return
  setBusy(true);setError('')
  try{
   let result
   if(recovery==='lookup'){
    const status=await api('request',{requestId:p.requestId})
    if(!status.found){setError('La solicitud todavía no tiene confirmación. Podés volver a consultarla o reintentar con el mismo identificador.');return}
    result=status.result
   }else result=await api(action,p)
   setPending(null);done?.(result);setRefresh(x=>x+1);onChanged()
  }catch(e){
   setError(e.message)
   if(e.network)setPending({action,p,done})
   else if(recovery!=='lookup')setPending(null)
  }finally{actionLock.release();setBusy(false)}
 }
 function write(action,p,done){return execute(action,{...p,requestId:uuid()},done)}
 function open(x){setForm(null);setRegistration(null);setPayment(null);write('open',{seriesId:x.seriesId||x.series_id,sourceDate:x.sourceDate||x.source_date},setEdition)}
 function save(e){e.preventDefault();if(scope==='create')write('create',{date:form.date,weekly:form.weekly,data:payload(form)},()=>{setForm(null);if(initial?.create)onClose()});else if(scope==='future'){
  const s=list.series.find(s=>s.id===edition.series_id);write('series.update',{seriesId:s.id,revision:s.revision,effectiveDate:form.date,data:payload(form)},()=>{setForm(null);setEdition(null)})
 }else write('edition.update',{...base,date:form.date,data:payload(form)},r=>{setEdition(r);setForm(null)})}
 function seriesAction(action,s){write(action,{seriesId:s.id,revision:s.revision,effectiveDate:s.starts_on>today()?s.starts_on:addDays(today(),(new Date(s.starts_on+'T12:00:00Z').getUTCDay()-new Date(today()+'T12:00:00Z').getUTCDay()+7)%7)},()=>setEdition(null))}
 return <Modal titulo="Eventos y Torneos" onCerrar={()=>!locked&&onClose()} busy={busy} closeDisabled={Boolean(pending)}>
  <div className="events-desk">
  {error&&<p className="error" role="alert">{error}</p>}
  {pending&&<div role="alert">No se pudo confirmar el resultado. <button disabled={busy} onClick={()=>execute(pending.action,pending.p,pending.done,'lookup')}>Consultar resultado</button> <button disabled={busy} onClick={()=>execute(pending.action,pending.p,pending.done,'retry')}>Reintentar la misma solicitud</button></div>}
  <fieldset disabled={locked} className="events-content">
  {!form&&!edition&&<>
   <div className="m05-toolbar"><label>Desde<input type="date" value={period.start} onChange={e=>setPeriod({...period,start:e.target.value})}/></label><label>Hasta<input type="date" value={period.end} onChange={e=>setPeriod({...period,end:e.target.value})}/></label><label>Buscar<input value={search} onChange={e=>setSearch(e.target.value)}/></label>{canWrite&&<button onClick={()=>{setScope('create');setForm(fresh())}}>Crear evento</button>}</div>
   <details><summary>Series activas y pausadas</summary>{list.series.map(s=><div className="events-series" key={s.id}><strong>{s.template.name}</strong> · {s.weekly?'Semanal':'Fecha única'} · {s.state==='ACTIVE'?'Activa':s.state==='PAUSED'?'Pausada':'Finalizada'}{canWrite&&s.state!=='ENDED'&&<><button className="secundario" onClick={()=>seriesAction(s.state==='PAUSED'?'series.resume':'series.pause',s)}>{s.state==='PAUSED'?'Reactivar':'Pausar'}</button><button className="secundario" onClick={()=>seriesAction('series.end',s)}>Finalizar definitivamente</button></>}</div>)}</details>
   {loading?<p>Cargando eventos…</p>:<div className="events-table"><table><thead><tr>{['Fecha','Evento','Horario / canchas','Inscriptos','Generado','Cobrado','Estado',''].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{list.editions.filter(e=>(e.data.name+' '+e.data.organizer).toLowerCase().includes(search.toLowerCase())).map(e=><tr key={e.series_id+e.source_date}><td>{longDate(e.date)}</td><td>{e.data.name}</td><td>{eventSchedule(e.date,e.data.start,e.data.duration)} · {e.data.duration} min · {e.data.courts.join(', ')}</td><td>{e.enrolled}/{e.data.capacity}</td><td>{money(e.gross)}</td><td>{money(e.paid)}</td><td>{states[e.state]}</td><td><button className="secundario" onClick={()=>open(e)}>Ver edición</button></td></tr>)}</tbody></table></div>}
   <p className="m05-help">Cada fecha tiene sus propios participantes y acuerdos. Inscribirse no registra un cobro. Torneos permite agendar el evento; cuadros y resultados deportivos quedan para una próxima etapa.</p>
  </>}
  {form&&<form onSubmit={save}><h3>{scope==='create'?'Crear evento':scope==='future'?'Cambiar futuras ediciones':'Editar sólo esta edición'}</h3><EventFields value={form} onChange={setForm} coaches={coaches}/>{scope==='create'&&<label className="events-check"><input type="checkbox" checked={form.weekly} onChange={e=>setForm({...form,weekly:e.target.checked})}/>Repetir semanalmente sin fecha de fin</label>}{scope==='future'&&<p>La fecha elegida inicia el nuevo horario semanal. Las ediciones ya abiertas conservan sus condiciones; se editan individualmente.</p>}<p>Completá los importes acordados. Si un costo es cero, ingresá 0.</p><div className="m05-toolbar"><button>Guardar y cerrar</button><button type="button" className="secundario" onClick={()=>setForm(null)}>Descartar</button></div></form>}
  {edition&&!form&&<>
   <div className="m05-toolbar"><button className="secundario" onClick={()=>{setEdition(null);setRegistration(null);setPayment(null)}}>Volver a eventos</button><h3>{edition.data.name} · {longDate(edition.date)}</h3></div>
   <p>{eventSchedule(edition.date,edition.data.start,edition.data.duration)} · {edition.data.duration} minutos · {edition.data.courts.join(', ')} · {states[edition.state]} · Responsable: {edition.data.organizer}</p>
   <div className="events-totals">{[['Generado',edition.gross],['Cobrado',edition.paid],['Pendiente',edition.pending],['Saldo a devolver',edition.credit],['Costos acordados',edition.costs],['Neto generado WIN',edition.net]].map(([k,v])=><span key={k}>{k}<strong>{money(v)}</strong></span>)}</div>
   <details><summary>Acuerdos de esta edición</summary><p>Profesores: {money(edition.data.teacherPay)} · Organizador: {money(edition.data.organizerPay)} · Otros: {money(edition.data.otherCosts)}.</p><p>{edition.data.note}</p></details>
   {canWrite&&['SCHEDULED','RESCHEDULED'].includes(edition.state)&&<div className="m05-toolbar"><button className="secundario" onClick={()=>{setRegistration(null);setPayment(null);setScope('one');setForm(editable(edition))}}>Editar esta edición</button><button className="secundario" onClick={()=>{setRegistration(null);setPayment(null);setScope('future');setForm(editable(edition))}}>Cambiar próximas ediciones</button><button className="secundario" onClick={()=>write('edition.cancel',base,setEdition)}>Cancelar esta edición</button><button className="secundario" onClick={()=>write('complete',base,setEdition)}>Confirmar realizada</button><button onClick={()=>{setPayment(null);setRegistration({customerName:'',phone:'',state:'REGISTERED',amount:moneyInputValue(edition.data.price),note:''})}}>Inscribir participante</button></div>}
   <div className="events-table"><table><thead><tr>{['Participante','Estado','Inscripción','Cobrado','Pendiente',''].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{edition.registrations.map(r=><tr key={r.id}><td>{r.name}</td><td>{({REGISTERED:'Inscripto',CONFIRMED:'Confirmado',ABSENT:'Ausente',CANCELLED:'Cancelado'})[r.state]}</td><td>{money(r.amount)}</td><td>{money(r.paid)}</td><td>{money(Math.max(0,(r.state==='CANCELLED'||edition.state==='CANCELLED'?0:r.amount)-r.paid))}</td><td>{canWrite&&!['DONE','CANCELLED'].includes(edition.state)&&<button className="secundario" onClick={()=>{setPayment(null);setRegistration({...r,customerId:r.customer_id,customerName:r.name,amount:moneyInputValue(r.amount)})}}>Editar</button>}{canCollect&&<><button className="secundario" disabled={r.state==='CANCELLED'||edition.state==='CANCELLED'||Number(r.paid)>=Number(r.amount)} onClick={()=>{setRegistration(null);setPayment({registrationId:r.id,refund:false,cash:'',transfer:'',note:''})}}>Cobrar</button><button className="secundario" disabled={Number(r.paid)<=0} onClick={()=>{setRegistration(null);setPayment({registrationId:r.id,refund:true,cash:'',transfer:'',note:''})}}>Devolver</button></>}</td></tr>)}</tbody></table></div>
   {registration&&<form className="m05-detail" onSubmit={e=>{e.preventDefault();write('register',{...registration,...base,amount:parseMoneyInput(registration.amount)},r=>{setEdition(r);setRegistration(null)})}}><ClientPicker required value={registration} onChange={setRegistration}/><label>Estado<select value={registration.state} onChange={e=>setRegistration({...registration,state:e.target.value})}>{[['REGISTERED','Inscripto'],['CONFIRMED','Confirmado'],['ABSENT','Ausente'],['CANCELLED','Cancelado']].map(([v,t])=><option value={v} key={v}>{t}</option>)}</select></label><label>Importe acordado ($)<MoneyInput required value={registration.amount} onChange={e=>setRegistration({...registration,amount:e.target.value})}/></label><label>Observaciones<input maxLength={400} value={registration.note} onChange={e=>setRegistration({...registration,note:e.target.value})}/></label><button>Guardar y cerrar</button><button type="button" className="secundario" onClick={()=>setRegistration(null)}>Descartar</button></form>}
   {payment&&<form className="m05-detail" onSubmit={e=>{e.preventDefault();write(payment.refund?'refund':'pay',{...base,...payment,shiftId:shift?.id,cash:parseMoneyInput(payment.cash||'0'),transfer:parseMoneyInput(payment.transfer||'0')},r=>{setEdition(r);setPayment(null)})}}><h4>{payment.refund?'Devolución':'Cobro'} · Caja Recepción</h4><label>Efectivo ($)<MoneyInput value={payment.cash} onChange={e=>setPayment({...payment,cash:e.target.value})}/></label><label>Transferencia ($)<MoneyInput value={payment.transfer} onChange={e=>setPayment({...payment,transfer:e.target.value})}/></label><label>Motivo / referencia<input required={payment.refund} minLength={payment.refund?5:0} maxLength={400} value={payment.note} onChange={e=>setPayment({...payment,note:e.target.value})}/></label><button disabled={!shift?.id}>Guardar y cerrar</button><button type="button" className="secundario" onClick={()=>setPayment(null)}>Descartar</button>{!shift?.id&&<p>Abrí Caja Recepción para registrar dinero real.</p>}</form>}
  </>}
  </fieldset></div>
 </Modal>
}

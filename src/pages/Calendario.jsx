import useActionLock from '../components/useActionLock.js'
import {sessionStore} from '../environment.js'
import {moneyInputValue,parseMoneyInput} from '../money.js'
import MoneyInput from '../components/MoneyInput.jsx'
import {useEffect,useMemo,useRef,useState} from 'react'
import {callApi,clearToken} from '../api.js'
import Modal from '../components/Modal.jsx'
import CalendarReveal,{revealCalendarDetails} from '../components/CalendarReveal.jsx'
import CalendarHistory from '../components/CalendarHistory.jsx'
import PaymentAdjustments from '../components/PaymentAdjustments.jsx'
import PriorPaymentForm from '../components/PriorPaymentForm.jsx'
import ReceiptSharing,{ReceiptBadge} from '../components/ReceiptSharing.jsx'
import BookingPaymentBadge from '../components/BookingPaymentBadge.jsx'
import ClassParticipantsBadge from '../components/ClassParticipantsBadge.jsx'
import ClassCorrection from '../components/ClassCorrection.jsx'
import ClassSettlementBadge from '../components/ClassSettlementBadge.jsx'
import {withClassSettlements} from '../classSettlement.js'
import AbonosDesk from '../components/AbonosDesk.jsx'
import EventsDesk from '../components/EventsDesk.jsx'
import {ClientPicker,Customers,Waitlist} from '../components/CalendarClients.jsx'
import {CalendarBar,ReceiverSchedules} from '../components/CalendarTools.jsx'
import {COURTS,ZONE,money,today,minutes,label,addDays,monday,longDate,shortDate,timestamp,number,paidInWin,kindLabel,stateLabel,paymentLabel,currentPosition} from '../calendarUtils.js'
import {TimePicker,CourtPicker,DurationPicker,EndTime} from '../components/ActivityControls.jsx'
import ValidatedForm from '../components/ValidatedForm.jsx'
import {MoveActivityDialog} from '../components/CalendarMove.jsx'
import CalendarGrid,{commercialEnd,isEventContinuation,isMatchClass} from '../components/CalendarGrid.jsx'
import {time24} from '../activityTime.js'
import {canMoveBooking,movePayload} from '../calendarMove.js'
import ReservationConflict from '../components/ReservationConflict.jsx'
import '../calendar-m05.css'
const api=(action,p={})=>callApi('calendar.'+action,p)
const densityScale={normal:1.5,compact:1.25}
const activityLegend=[['RESERVA','Reserva'],['ABONO','Abono'],['CLASE','Clase'],['CLASE-PARTIDO','Clase-partido'],['EVENTO','Evento'],['BLOQUEO','Bloqueo']]
const defaults={GRID_OPEN_MIN:480,GRID_CLOSE_MIN:1500,BOOKING_DEFAULT_DURATION:90}
const uuid=()=>crypto.randomUUID()
const isReservation=row=>['RESERVA','ABONO'].includes(row?.kind)
const reservationOverride=row=>row.kind==='ABONO'&&row.lesson?.abonoOccurrenceDate?' · Fecha modificada':''
const initialFocus=()=>{try{return JSON.parse(sessionStore.getItem('win_calendar_focus')||'null')}catch{return null}}
const dawnHeight=viewport=>viewport?.querySelector('.m05-dawn-band')?.offsetHeight||0
const currentScrollTop=(viewport,minute,first,scale)=>dawnHeight(viewport)+Math.max(0,(minute-first-60)*scale)
const eventEditionKey=event=>JSON.stringify([event.seriesId,event.sourceDate])

// El traslado usa fechas comerciales. Cada proyección nocturna describe la misma
// ocupación real, incluso al consultar una semana que sólo incluye la continuación.
function commercialMoveRows(rows){
 const occupations=new Map()
 for(const row of rows){
  if(!row.event||row.eventDuration==null){
   occupations.set(row.id,row)
   continue
  }
  const key=eventEditionKey(row)+'/'+row.court
  if(!occupations.has(key))occupations.set(key,{
   ...row,date:row.originDate||row.businessDate,
   start:isEventContinuation(row)?time24(row.eventStartsAt):row.start,
   end:time24(row.eventEndsAt),duration:row.eventDuration,
  })
 }
 return [...occupations.values()]
}


export default function Calendario(){
 const actionLock=useActionLock()
 const [density,setDensity]=useState('normal'),[expanded,setExpanded]=useState(false)
 const page=useRef(null)
 const pxPerMinute=densityScale[density]
 const [user,setUser]=useState(null),[mode,setMode]=useState('day'),[date,setDate]=useState(initialFocus()?.date||today()),[now,setNow]=useState(new Date()),[view,setView]=useState({rows:[],settings:defaults,context:{coaches:[]}}),[refresh,setRefresh]=useState(0),[loading,setLoading]=useState(true)
 const [events,setEvents]=useState(null)
 const [move,setMove]=useState(null),[history,setHistory]=useState(false),[attendance,setAttendance]=useState(null)
 const [seriesFocus,setSeriesFocus]=useState(null)
 const [error,setError]=useState(''),[success,setSuccess]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(null),[draft,setDraft]=useState(null),[detail,setDetail]=useState(null),[payment,setPayment]=useState(null),[operation,setOperation]=useState(null),[reason,setReason]=useState(''),[audit,setAudit]=useState(null),[quote,setQuote]=useState(null)
 const [priorPaymentOpen,setPriorPaymentOpen]=useState(false),[barBusy,setBarBusy]=useState(false),[slotConflict,setSlotConflict]=useState(null)
 const [correcting,setCorrecting]=useState(null)
 const [shift,setShift]=useState(null),[canCollect,setCanCollect]=useState(false),[paymentBase,setPaymentBase]=useState(null),[schedules,setSchedules]=useState(false)
 const scroll=useRef(null),scrolled=useRef(''),epoch=useRef(0)
 const moveSettings={...defaults,...view.settings},settings={...moveSettings},start=mode==='week'||mode==='abonos'?monday(date):date,end=mode==='week'||mode==='abonos'?addDays(start,6):date
 const writable=user&&['ADMIN','MANAGER','RECEPTION'].includes(user.role)
 const locked=busy||barBusy||Boolean(uncertain)
 const agendaView=mode==='day'||mode==='week'
 const fail=e=>{if(e.status===401)clearToken();setError(e.code==='CLASS_SERIES_INVALID'?'La repetición semanal debe comenzar hoy o en una fecha futura. Para cargar una clase anterior, desmarcá «Repetir esta clase semanalmente». No hace falta una fecha final.':e.message||String(e))}
 useEffect(()=>{const update=()=>setRefresh(v=>v+1);window.addEventListener('win-receipt-changed',update);return()=>window.removeEventListener('win-receipt-changed',update)},[])
 useEffect(()=>{callApi('me').then(r=>setUser(r.user)).catch(fail);const timer=setInterval(()=>setNow(new Date()),15000);return()=>clearInterval(timer)},[])
 useEffect(()=>{let alive=true;setLoading(true);const run=++epoch.current
  Promise.all([api('range',{start,end}),api('collection.context')]).then(async([r,s])=>{if(!alive||run!==epoch.current)return;const rows=await withClassSettlements(r.rows,{start,end},callApi);r={...r,rows};if(alive&&run===epoch.current){setView(r);setShift(s.shift||null);setCanCollect(s.canCollect===true);setDetail(current=>current?(r.rows.find(b=>b.id===current.id)||current):null);const focus=initialFocus();if(focus){const target=r.rows.find(x=>x.id===focus.id);if(target){setDetail(target);sessionStore.removeItem('win_calendar_focus')}}}}).catch(e=>alive&&fail(e)).finally(()=>alive&&setLoading(false))
  return()=>{alive=false}
 },[start,end,refresh])
 useEffect(()=>{if(!writable||loading)return;const kind=sessionStore.getItem('win_calendar_create');if(!['ABONO','RESERVA','CLASE'].includes(kind))return;sessionStore.removeItem('win_calendar_create');create('C4','08:00',today(),kind==='ABONO',kind==='CLASE'?'CLASE':'RESERVA')},[writable,loading])
 useEffect(()=>{
  if(loading||mode!=='day'||scrolled.current===date)return
  const minute=currentPosition(date)
  if(minute!=null&&scroll.current){
   scroll.current.scrollTop=currentScrollTop(scroll.current,minute,settings.GRID_OPEN_MIN,pxPerMinute)
   scrolled.current=date
  }
 },[loading,date,mode,settings.GRID_OPEN_MIN,pxPerMinute])
 useEffect(()=>{
  if(!expanded)return
  const element=page.current
  function syncFullscreen(){
   if(document.fullscreenElement!==element)setExpanded(false)
  }
  function exitOnEscape(event){
   if(event.key==='Escape'&&!event.defaultPrevented&&!document.fullscreenElement&&!element.querySelector('dialog[open],.m05-move-ghost'))setExpanded(false)
  }
  document.addEventListener('fullscreenchange',syncFullscreen)
  window.addEventListener('keydown',exitOnEscape)
  return ()=>{
   document.removeEventListener('fullscreenchange',syncFullscreen)
   window.removeEventListener('keydown',exitOnEscape)
  }
 },[expanded])

 function toggleFullscreen(){
  const element=page.current
  if(expanded){
   if(document.fullscreenElement===element){
    document.exitFullscreen().catch(()=>{})
   }else setExpanded(false)
   return
  }
  setExpanded(true)
  // La vista expandida también funciona si el navegador no concede pantalla completa.
  element.requestFullscreen?.().catch(()=>{})
 }
 function changeDensity(next){
  if(next===density)return
  const viewport=scroll.current
  const top=viewport?.scrollTop||0
  const dawn=dawnHeight(viewport)
  setDensity(next)
  if(viewport)requestAnimationFrame(()=>{
   const nextDawn=dawnHeight(viewport)
   viewport.scrollTop=top<dawn
    ?top*nextDawn/dawn
    :nextDawn+(top-dawn)*densityScale[next]/pxPerMinute
  })
 }
 function goToCurrentTime(){
  const minute=currentPosition(date)
  if(minute==null){
   const calendarDate=today()
   scrolled.current=''
   go(currentPosition(calendarDate)==null?addDays(calendarDate,-1):calendarDate)
   return
  }
  scroll.current?.scrollTo({top:currentScrollTop(scroll.current,minute,settings.GRID_OPEN_MIN,pxPerMinute),behavior:'smooth'})
 }
 useEffect(()=>{if(!draft?.kind)return;let alive=true;const timer=setTimeout(()=>api('quote',{id:draft.id,date:draft.date,kind:draft.kind,duration:Number(draft.duration),teacherId:draft.teacherId,lesson:{...draft.lesson,...Object.fromEntries(['gross','teacherPay','winAmount'].filter(k=>draft.lesson[k]!==''&&draft.lesson[k]!=null).map(k=>[k,parseMoneyInput(draft.lesson[k])]))}}).then(r=>{if(!alive)return;setQuote(r);if(draft.kind==='RESERVA'&&!draft.priceDirty){const suggested=r.transfer;setDraft(d=>d&&({...d,price:moneyInputValue(suggested)}))}}).catch(e=>alive&&setQuote({error:e.message})),180);return()=>{alive=false;clearTimeout(timer)}},[draft?.date,draft?.kind,draft?.duration,draft?.teacherId,draft?.priceMethod,draft?.priceDirty,JSON.stringify(draft?.lesson)])
 function clearEditor(){setSlotConflict(null);setPriorPaymentOpen(false);setAttendance(null);setDraft(null);setDetail(null);setPayment(null);setOperation(null);setReason('');setAudit(null);setMove(null);setError('')}
 function close(){if(!locked&&!actionLock.isActive())clearEditor()}
 function saveAttendance(){if(locked)return;if(attendance===null||attendance===detail.status){close();return}write('attendance.save',{id:detail.id,revision:detail.revision,status:attendance},clearEditor)}
 function requestMove(booking,target={date:booking.date,court:booking.court,start:booking.start}){if(!writable||locked||!canMoveBooking(booking,now))return;close();setMove({booking,target})}
 function saveMove(booking,target){if(!writable||locked||!canMoveBooking(booking,now))return;write('move',movePayload(booking,target,uuid()),result=>{setView(v=>({...v,rows:v.rows.map(r=>r.id===booking.id?result:r)}));setDate(result.date);setMove(null)})}
 function go(d){if(locked)return;close();setDate(d);setSuccess('')}
 function create(court='C4',time='08:00',day=date,abono=false,kind=null){if(!writable||locked)return;close();setQuote(null);setDraft({requestId:uuid(),repeatClass:kind==='CLASE'&&day>=today(),kind,date:day,court,start:time,duration:kind==='CLASE'?60:90,recurring:abono,customerName:'',phone:'',name:'',price:'',pricePolicy:'STANDARD',priceMethod:'TRANSFER',priceDirty:false,priceReason:'',teacherId:'',lesson:{participants:1,classKind:'TRADICIONAL',exception:false,exceptionReason:'',gross:'',teacherPay:'',winAmount:''},participants:[],note:''})}
 function edit(b){setPriorPaymentOpen(false);setAttendance(null);setPayment(null);setOperation(null);setDetail(null);setAudit(null);setQuote(null);setDraft({requestId:uuid(),applyFuture:Boolean(b.lesson?.fixedSeriesId)&&b.status==='SCHEDULED'&&Date.parse(b.startsAt)>now.getTime(),id:b.id,revision:b.revision,kind:b.kind==='ABONO'?'RESERVA':b.kind,date:b.date,court:b.court,start:b.start,duration:Number(b.duration),customerId:b.customerId,customerName:b.name,phone:b.phone||'',name:b.name,price:moneyInputValue(b.pricing?.base??b.price),pricePolicy:b.pricing?.mode||'STANDARD',priceDirty:true,priceMethod:'TRANSFER',priceReason:'',correctionReason:'',teacherId:b.teacherId||'',lesson:{participants:1,classKind:'TRADICIONAL',exception:false,...b.lesson,...Object.fromEntries(['gross','teacherPay','winAmount'].filter(k=>b.lesson?.[k]!=null).map(k=>[k,moneyInputValue(b.lesson[k])]))},participants:(b.participants||[]).map(p=>({customerId:p.id,customerName:p.name,phone:p.phone||''})),note:b.note||'',performed:b.status==='PERFORMED',sourceAbono:b.abonoId})}
 async function write(action,data={},done){
  const waitlistWrite=['waitlist.save','abonoDesk.interest.convert'].includes(action)
  const reserve=waitlistWrite||action==='abono.create'||isReservation(data)||(['skip','cancel','attendance.save'].includes(action)&&isReservation(detail))||(action==='move'&&(data.scope==='occurrence'||isReservation(move?.booking)||view.rows.some(row=>row.id===data.id&&isReservation(row))))
  if(locked||!actionLock.acquire())return
  const payload={requestId:uuid(),...data};setBusy(true);setError('');setSlotConflict(null);setSuccess('');try{const r=await api(action,payload);setSuccess(action==='attendance.save'?'Estado guardado.':action==='move'?'Reserva movida.':action==='pay'?'Cobro registrado en la caja activa.':action==='prior-payment.mark'?'Pago anterior reconocido. La Caja quedó intacta.':action==='confirm'?'Actividad confirmada. No se generó un ingreso de caja.':action==='skip'?'Semana salteada. Aplicaciones trasladadas: '+(r.transferred||[]).map(t=>t.date+' · '+money(t.amount)).join(', '):'Cambios guardados.');setRefresh(v=>v+1);done?.(r)}catch(e){
   fail(e)
   if(reserve&&e.conflict)setSlotConflict({...e.conflict,sameSeriesDate:e.code==='ABONO_OCCURRENCE_EXISTS'})
   if(e.network)setUncertain({action,payload,done:waitlistWrite?done:undefined})
   else if(action==='move'&&!reserve){setMove(null);setRefresh(v=>v+1)}
  }finally{actionLock.release();setBusy(false)}
 }
 async function checkResult(retry=false){if(!uncertain||busy||barBusy||!actionLock.acquire())return;setBusy(true);try{let result;if(retry)result=await api(uncertain.action,uncertain.payload);else{const r=await api('request',{requestId:uncertain.payload.requestId});if(!r.found){setError('Todavía no hay una confirmación. Podés reintentar la misma solicitud sin duplicarla.');return}result=r.result}const recognized=uncertain.action==='prior-payment.mark';setUncertain(null);setMove(null);if(result.date)setDate(result.date);setDraft(null);setDetail(null);setPayment(null);setPriorPaymentOpen(false);setOperation(null);setSuccess(recognized?'Pago anterior reconocido. La Caja quedó intacta.':'Operación confirmada. '+(result.id||''));setError('');setRefresh(v=>v+1);uncertain.done?.(result)}catch(e){fail(e)}finally{actionLock.release();setBusy(false)}}
 function submit(e){e.preventDefault();const repeatClass=draft.kind==='CLASE'&&draft.repeatClass&&draft.date>=today();const d={...draft,repeatClass,...(repeatClass&&!draft.id?{classUntil:null}:{}),price:draft.price===''?null:number(draft.price),duration:Number(draft.duration),lesson:{...draft.lesson,participants:Number(draft.lesson.participants)}};for(const k of ['gross','teacherPay','winAmount'])if(d.lesson[k]!==''&&d.lesson[k]!=null)d.lesson[k]=number(d.lesson[k]);write(draft.id?(draft.applyFuture?'class.series.update':'update'):repeatClass?'class.series.create':draft.recurring?'abono.create':'create',d,()=>setDraft(null))}
 function open(b){if(locked)return;if(b.event){close();setEvents({seriesId:b.seriesId,sourceDate:b.sourceDate});return}setSlotConflict(null);setSuccess('');setPriorPaymentOpen(false);setAttendance(null);setDetail(b);setPayment(null);setOperation(null);setReason('');setAudit(null);setError('')}
 function reviewAbonoEnding(){
  const target={id:detail.abonoId,date:detail.lesson?.abonoOccurrenceDate||detail.date}
  close();setSeriesFocus(target);setMode('abonos')
 }
 function startPayment(){setError('');setSuccess('');setOperation(null);setPriorPaymentOpen(false);setAttendance(null);setPaymentBase(null);setPayment({requestId:uuid(),method:'',cash:'',transfer:'',note:'',receiptReference:'',shiftId:shift?.id})}
 function startPriorPayment(){setSuccess('');setAttendance(null);setPayment(null);setOperation(null);setError('');setPriorPaymentOpen(true)}
 function savePriorPayment(payload){
  write('prior-payment.mark',payload,()=>{setDetail(null);setPriorPaymentOpen(false);setAudit(null)})
 }
 useEffect(()=>{if(!payment||!detail)return;let alive=true;api('payment.quote',{id:detail.id,cash:0,transfer:0}).then(r=>alive&&setPaymentBase(r)).catch(e=>alive&&fail(e));return()=>{alive=false}},[Boolean(payment),detail?.id])
 function choosePayment(method){setPayment(p=>({...p,method,agreedFinal:method==='MIXED'?moneyInputValue(paymentBase?.mode==='AGREED'?paymentBase.final:paymentBase?.base):undefined,cash:method==='CASH'?moneyInputValue(paymentBase?.cashRemaining):'',transfer:method==='TRANSFER'?moneyInputValue(paymentBase?.transferRemaining):''}))}
 const previewCash=Number(paymentBase?.cashReceived||0)+number(payment?.cash||''),previewTransfer=Number(paymentBase?.transferReceived||0)+number(payment?.transfer||'')
 const previewDiscount=payment?.method!=='MIXED'&&paymentBase?.mode==='STANDARD'&&Number(paymentBase.cash)>0&&Number(paymentBase.cash)<Number(paymentBase.base)?Math.round(previewCash*(Number(paymentBase.base)/Number(paymentBase.cash)-1)*100)/100:0
 const previewFinal=payment?.method==='MIXED'?number(payment.agreedFinal||''):Number(paymentBase?.base||0)-previewDiscount,previewBalance=Math.round((previewFinal-previewCash-previewTransfer-Number(detail?.priorPayment?.amount||0))*100)/100
 const visibleRows=(view.rows||[]).map(b=>b.kind==='CLASE'
  ?{...b,displayName:(view.context?.coaches||[]).find(c=>c.id===b.teacherId)?.name||'Profesor sin identificar'}:b)
 const active=visibleRows.filter(b=>b.status!=='CANCELLED')
 const commercialRows=active.filter(b=>!isEventContinuation(b))
 const roundedEnd=booking=>Math.ceil(commercialEnd(booking)/30)*30
 const createUntil=Math.max(Number(settings.GRID_CLOSE_MIN),...commercialRows.filter(b=>!b.event||b.eventDuration==null).map(roundedEnd))
 settings.GRID_CLOSE_MIN=Math.max(createUntil,...commercialRows.map(roundedEnd))
 const activityCount=new Set(active.map(b=>b.event?eventEditionKey(b):b.id)).size
 const hasDawn=active.some(isEventContinuation)
 const moveRows=commercialMoveRows(visibleRows)

 const modal=Boolean(draft||detail||move||events)
 const conflictReview=slotConflict&&<ReservationConflict key={slotConflict.id+slotConflict.date+slotConflict.start} conflict={slotConflict} disabled={locked}/>
 function rejectedMove(message,conflict){setSlotConflict(conflict||null);fail(new Error(message))}
 const uncertainControls=uncertain&&<CalendarReveal as="div" className="m05-warning" focus={!error}><p>No se recibió la confirmación. Conservamos la misma solicitud.</p><button type="button" onClick={()=>checkResult()} disabled={busy}>Consultar resultado</button><button type="button" className="secundario" onClick={()=>checkResult(true)} disabled={busy}>Reintentar la misma solicitud</button></CalendarReveal>
 const updateDraft=(k,v)=>setDraft(d=>({...d,[k]:v})),updateLesson=(k,v)=>setDraft(d=>({...d,lesson:{...d.lesson,[k]:v}}))
 return <main ref={page} className={'cal m05'+(expanded?' m05--expanded':'')} data-agenda-view={agendaView||undefined} data-density={density}>
 <header className="m05-calendar-header">
  <h1>Calendario</h1>
  <nav className="m05-tabs" aria-label="Vistas del calendario">
   {[['day','Día'],['week','Semana'],['abonos','Sólo abonos'],['customers','Clientes'],['waitlist','Lista de espera']].map(([id,text])=>
    <button key={id} type="button" className="secundario" aria-pressed={mode===id} disabled={locked}
     onClick={()=>{setSeriesFocus(null);setMode(id)}}>{text}</button>)}
  </nav>
  <div className="m05-calendar-tools">
   <details className="m05-popover">
    <summary>Más</summary>
    <div className="m05-popover-panel" onClick={event=>{
     if(!event.target.closest('button,a'))return
     const menu=event.currentTarget.parentElement
     menu.open=false
     menu.querySelector('summary').focus()
    }}>
     <a href={location.hash.startsWith('#/demo')?'#/demo/caja':'#/'}>Ir a Caja</a>
     <button type="button" onClick={()=>setHistory(true)}>Historial del calendario</button>
     {user?.role==='ADMIN'&&<button type="button" onClick={()=>setSchedules(true)}>Horarios de recepción</button>}
    </div>
   </details>
   <button type="button" className="secundario" aria-pressed={expanded} onClick={toggleFullscreen}>
    {expanded?'Salir de pantalla completa':'Pantalla completa'}
   </button>
  </div>
 </header>

 <div className="m05-agenda-notices" aria-live="polite">
  {error&&!modal&&<CalendarReveal watch={error} className="error" role="alert">{error}</CalendarReveal>}
  {success&&!modal&&<CalendarReveal watch={success} className="aviso" role="status">{success}</CalendarReveal>}
  {!modal&&mode!=='waitlist'&&conflictReview}{!modal&&uncertainControls}
 </div>

 {agendaView&&<section className="tarjeta wide m05-agenda" aria-labelledby="m05-agenda-title">
  <div className="m05-agenda-controls">
   <div className="m05-agenda-date">
    <h2 id="m05-agenda-title">{mode==='day'?longDate(date):longDate(start)+' al '+longDate(end)}</h2>
    <span role="status">{loading?'Cargando agenda…':activityCount+(activityCount===1?' actividad':' actividades')} · Buenos Aires</span>
   </div>
   <div className="m05-date-controls" role="group" aria-label="Navegación por fecha">
    <button type="button" className="secundario m05-arrow" aria-label="Período anterior" disabled={locked} onClick={()=>go(addDays(date,mode==='day'?-1:-7))}>‹</button>
    <input className="m05-date-input" type="date" aria-label="Fecha" value={date} disabled={locked} onChange={e=>e.target.value&&go(e.target.value)}/>
    <button type="button" className="secundario m05-arrow" aria-label="Período siguiente" disabled={locked} onClick={()=>go(addDays(date,mode==='day'?1:7))}>›</button>
    <button type="button" className="secundario" disabled={locked} onClick={()=>go(today())}>Hoy</button>
    {mode==='day'&&<button type="button" className="secundario" aria-label="Hora actual" disabled={locked} onClick={goToCurrentTime}>Ahora</button>}
   </div>
   <div className="m05-agenda-actions">
    <button type="button" className="secundario m05-refresh" aria-label="Actualizar" title="Actualizar" disabled={locked} onClick={()=>setRefresh(v=>v+1)}>↻</button>
    {writable&&<>
     <button type="button" className="secundario" disabled={locked||loading} onClick={()=>setEvents({})}>Eventos</button>
     <button type="button" className="secundario" disabled={locked||loading} onClick={()=>setEvents({create:true,date})}>Crear evento</button>
     <button type="button" className="secundario" disabled={locked||loading} onClick={()=>create('C4',label(settings.GRID_OPEN_MIN),date,false,'CLASE')}>Crear clase</button>
     <button type="button" disabled={locked||loading} onClick={()=>create('C4',label(settings.GRID_OPEN_MIN),date,false,'RESERVA')}>Crear reserva</button>
    </>}
   </div>
  </div>

  <div className="m05-agenda-key">
   <div className="m05-legend" aria-label="Tipos de actividad">
    {activityLegend.map(([kind,text])=><span key={kind} className={kind}>{text}</span>)}
   </div>
   <div className="m05-agenda-options">
    {hasDawn&&<button type="button" className="secundario m05-dawn-jump" disabled={loading}
     onClick={()=>scroll.current?.scrollTo({top:0,behavior:'smooth'})}>Ver madrugada</button>}
    <div className="m05-density" role="group" aria-label="Densidad de la grilla">
     <button type="button" className="secundario" aria-pressed={density==='normal'} onClick={()=>changeDensity('normal')}>Normal</button>
     <button type="button" className="secundario" aria-pressed={density==='compact'} onClick={()=>changeDensity('compact')}>Compacta</button>
    </div>
    <details className="m05-popover">
     <summary>Ayuda</summary>
     <div className="m05-popover-panel m05-agenda-help">
      <strong>Cobros de reservas y abonos</strong>
      <div className="m05-payment-legend">
       {['PAID','PARTIAL','PENDING','UNKNOWN'].map(paymentStatus=><span key={paymentStatus}><BookingPaymentBadge booking={{kind:'RESERVA',paymentStatus}}/>{paymentLabel[paymentStatus]||'Sin información'}</span>)}
      </div>
      <p>El aviso «!» indica alumnos por identificar. La rendición corresponde a la jornada del profesor.</p>
      {writable&&<p>Arrastrá una actividad para moverla. Con el teclado o en pantalla táctil, abrí su detalle y elegí «Mover actividad».</p>}
     </div>
    </details>
   </div>
  </div>

  <CalendarGrid key={mode} date={start} weekly={mode==='week'} rows={visibleRows} moveRows={moveRows} settings={settings} moveSettings={moveSettings} createUntil={createUntil}
   allowMove={Boolean(writable)} onMove={saveMove} onReject={rejectedMove} now={now} onCreate={create}
   onOpen={open} disabled={locked||loading||Boolean(move)} scrollRef={scroll} pxPerMinute={pxPerMinute}/>
  {mode==='day'&&visibleRows.some(b=>b.status==='CANCELLED')&&<details className="m05-cancelled">
   <summary>Actividades canceladas de la jornada</summary>
   {visibleRows.filter(b=>b.status==='CANCELLED').map(b=><button className="secundario" key={b.id} onClick={()=>open(b)}>{b.start} · {b.court} · {b.name}{b.kind==='ABONO'?' · Fecha de abono liberada':''}</button>)}
  </details>}
 </section>}
 {mode==='abonos'&&<AbonosDesk user={user} canWrite={Boolean(writable)&&!locked} refresh={refresh} initialEnding={seriesFocus} onChanged={()=>setRefresh(v=>v+1)} onOccurrence={open}/>}
 {mode==='customers'&&<Customers write={write} busy={locked} refresh={refresh} error={error}/>}
 {mode==='waitlist'&&<Waitlist error={error} write={write} busy={locked} refresh={refresh} conflict={slotConflict}/>}
 {events&&<EventsDesk initial={events} onClose={()=>setEvents(null)} onChanged={()=>setRefresh(v=>v+1)} coaches={view.context?.coaches||[]} canWrite={Boolean(writable)} canCollect={canCollect} shift={shift}/>}
 {draft&&<Modal titulo={draft.id?'Editar actividad':'Nueva actividad · '+longDate(draft.date)} onCerrar={close} busy={busy||barBusy} closeDisabled={Boolean(uncertain)} footer={draft.kind&&<><button type="button" className="secundario" disabled={locked} onClick={close}>Cancelar</button><button type="submit" form="calendar-activity-form" disabled={locked}>{busy?'Guardando…':draft.id?'Guardar y cerrar':draft.kind==='CLASE'?'Programar clase':draft.recurring?'Crear abono fijo':'Crear reserva'}</button></>}>{isReservation(draft)&&conflictReview}{uncertainControls}{!draft.kind?<div className="m05-choices"><p>{draft.court} · {draft.start} · {longDate(draft.date)}</p><button onClick={()=>{updateDraft('kind','RESERVA')}}>Crear reserva</button><button className="secundario" onClick={()=>setDraft(d=>({...d,kind:'CLASE',repeatClass:d.date>=today(),duration:60}))}>Crear clase</button><button className="secundario" onClick={()=>{setEvents({create:true,date:draft.date,court:draft.court,start:draft.start});setDraft(null)}}>Crear evento</button></div>:<ValidatedForm id="calendar-activity-form" error={error} focusError={!slotConflict} onSubmit={submit}><fieldset disabled={locked}><div className="win-schedule-grid"><label data-field="date">Fecha<input type="date" value={draft.date} disabled={Boolean(draft.sourceAbono)} required onChange={e=>{const day=e.target.value;setDraft(d=>({...d,date:day,...(!d.id&&day<today()?{repeatClass:false}:{})}))}}/></label><CourtPicker value={draft.court} disabled={Boolean(draft.sourceAbono)} onChange={v=>updateDraft('court',v)}/><TimePicker value={draft.start} disabled={Boolean(draft.sourceAbono)} required onChange={v=>updateDraft('start',v)}/><DurationPicker value={draft.duration} disabled={Boolean(draft.sourceAbono)} onChange={v=>updateDraft('duration',v)}/><EndTime date={draft.date} start={draft.start} duration={draft.duration}/></div>
 {draft.kind==='RESERVA'?<><CalendarReveal as="h3">{draft.sourceAbono?'Fecha de abono':draft.recurring?'Abono fijo':'Reserva regular'}</CalendarReveal>{!draft.id&&<div className="win-field"><span>Modalidad</span><div className="win-choices" role="group" aria-label="Modalidad"><button type="button" aria-pressed={!draft.recurring} onClick={()=>updateDraft('recurring',false)}>Reserva regular</button><button type="button" aria-pressed={Boolean(draft.recurring)} onClick={()=>updateDraft('recurring',true)}>Abono fijo semanal</button></div></div>}<ClientPicker required value={draft} onChange={setDraft}/><div className="m05-form-grid"><label data-field="price">{draft.pricePolicy==='SPECIAL'?'Precio acordado ($)':'Precio base ($)'}<MoneyInput inputMode="decimal" required readOnly={draft.pricePolicy!=='SPECIAL'} value={draft.price} onChange={e=>setDraft(d=>({...d,price:e.target.value,priceDirty:true}))}/></label></div><p className="m05-help">El medio se elige al cobrar. Tarifa vigente: efectivo {money(quote?.cash)} · transferencia {money(quote?.transfer)}. El descuento se aplica sólo a lo pagado en efectivo.</p>{writable&&<><label className="m05-check"><input type="checkbox" checked={draft.pricePolicy==='SPECIAL'} onChange={e=>setDraft(d=>({...d,pricePolicy:e.target.checked?'SPECIAL':'STANDARD',price:e.target.checked?d.price:moneyInputValue(quote?.transfer),priceDirty:e.target.checked}))}/>Usar precio acordado</label><label>Observación del precio acordado (opcional)<input maxLength={400}  value={draft.priceReason} onChange={e=>updateDraft('priceReason',e.target.value)}/></label></>}{draft.recurring&&<p className="m05-warning">Se reserva este día, hora y cancha cada semana. Cada fecha conserva sus pagos. La modalidad habitual es adelantar la semana siguiente.</p>}</>:<><CalendarReveal as="h3">Programar clase</CalendarReveal>{draft.id&&draft.lesson?.fixedSeriesId&&draft.performed!==true&&Date.parse(draft.date+'T'+draft.start+':00-03:00')>now.getTime()&&<label>Aplicar cambios<select value={draft.applyFuture?'future':'one'} onChange={e=>updateDraft('applyFuture',e.target.value==='future')}><option value="future">Esta fecha y las próximas · alumnos y observaciones</option><option value="one">Sólo esta fecha · ausencia o cambio puntual</option></select><small>Para cambiar profesor, cancha u horario, elegí sólo esta fecha.</small></label>}{!draft.id&&<><label className="m05-check"><input type="checkbox" checked={draft.date>=today()&&Boolean(draft.repeatClass)} disabled={draft.date<today()} onChange={e=>updateDraft('repeatClass',e.target.checked)}/>Repetir esta clase semanalmente</label>{draft.date<today()&&<p className="m05-help" role="status">Esta fecha es anterior a hoy. Se cargará sólo esta clase; para repetirla semanalmente, elegí hoy o una fecha futura.</p>}{draft.date>=today()&&draft.repeatClass&&<p className="m05-help">Clase fija semanal sin vencimiento. Se repite en este día, horario y cancha hasta que elijas «Cancelar futuras» desde una de sus fechas.</p>}</>}<div className="m05-form-grid"><label data-field="teacher">Profesor<select aria-label="Profesor" required value={draft.teacherId} onChange={e=>updateDraft('teacherId',e.target.value)}><option value="">Seleccionar profesor</option>{(view.context?.coaches||[]).filter(c=>c.active||c.id===draft.teacherId).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Alumnos {draft.performed?'que asistieron':'previstos'}<select value={draft.lesson.participants} onChange={e=>updateLesson('participants',Number(e.target.value))}>{[1,2,3,4].map(n=><option key={n} value={n}>{n}</option>)}</select></label><label>Tipo de clase<select value={draft.lesson.classKind} onChange={e=>updateLesson('classKind',e.target.value)}><option value="TRADICIONAL">Tradicional</option><option value="PARTIDO">Clase-partido</option></select></label></div>{draft.lesson.classKind==='PARTIDO'?<label>Importe correspondiente a WIN ($)<MoneyInput inputMode="decimal" required value={draft.lesson.winAmount||''} onChange={e=>updateLesson('winAmount',e.target.value)}/></label>:<><label className="m05-check"><input type="checkbox" checked={Boolean(draft.lesson.exception)} onChange={e=>updateLesson('exception',e.target.checked)}/>Excepción, descuento, empleado o cortesía</label>{draft.lesson.exception&&<><div className="m05-form-grid"><label>Total real cobrado a alumnos ($)<MoneyInput inputMode="decimal" required value={draft.lesson.gross??''} onChange={e=>updateLesson('gross',e.target.value)}/></label><label>Remuneración acordada al profesor ($)<MoneyInput inputMode="decimal" required value={draft.lesson.teacherPay??''} onChange={e=>updateLesson('teacherPay',e.target.value)}/></label></div><label>Motivo de la excepción<input maxLength={400} required minLength={5} value={draft.lesson.exceptionReason||''} onChange={e=>updateLesson('exceptionReason',e.target.value)}/></label></>}</>}{quote?.error?<p className="m05-warning">{quote.error}</p>:<p>Estimación · Bruto {money(quote?.gross)} · Profesor {money(quote?.teacherPay)} · Neto WIN {money(quote?.winNet)}</p>}<p className="m05-help">Programar no genera ingresos ni devenga actividad. La clase se confirma al dictarse; el dinero ingresa cuando el profesor rinde.</p><details><summary>Participantes opcionales ({draft.participants.length})</summary>{draft.participants.map((p,i)=><div key={i}><ClientPicker label={'Alumno '+(i+1)} value={p} onChange={v=>updateDraft('participants',draft.participants.map((old,j)=>i===j?v:old))}/><button type="button" className="secundario" onClick={()=>updateDraft('participants',draft.participants.filter((_,j)=>j!==i))}>Quitar alumno</button></div>)}<button type="button" className="secundario" disabled={draft.participants.length>=4} onClick={()=>setDraft(d=>({...d,participants:[...d.participants,{customerName:'',phone:''}],lesson:{...d.lesson,participants:Math.max(Number(d.lesson.participants),d.participants.length+1)}}))}>Agregar participante</button></details></>}
 <label>Observaciones<textarea maxLength={400} value={draft.note} onChange={e=>updateDraft('note',e.target.value)}/></label></fieldset></ValidatedForm>}</Modal>}
 {correcting&&<ClassCorrection operationId={correcting} onClose={()=>setCorrecting(null)} onChanged={()=>{setDetail(null);setRefresh(v=>v+1)}}/>}
 {detail&&<Modal titulo={(isMatchClass(detail)?'Clase-partido':kindLabel[detail.kind]||detail.kind)+' · '+detail.court} onCerrar={close} busy={busy||barBusy} closeDisabled={Boolean(uncertain)} footer={<><button type="button" className="secundario" disabled={locked} onClick={close}>Cancelar</button>{writable&&!detail.readOnly&&detail.status!=='CANCELLED'&&!priorPaymentOpen&&<button type="button" disabled={locked||Boolean(payment)||Boolean(operation)} onClick={saveAttendance}>{busy?'Guardando…':'Guardar y cerrar'}</button>}</>}>{error?<CalendarReveal watch={error} className="error" role="alert">{error}</CalendarReveal>:success&&<CalendarReveal watch={success} className="aviso" role="status">{success}</CalendarReveal>}{isReservation(detail)&&conflictReview}{uncertainControls}<h3>{detail.displayName||detail.name}</h3>
 <p>{longDate(detail.date)} · {detail.start}–{detail.end} · {detail.duration} minutos</p>
 <p className="m05-detail-status">
  <strong>{stateLabel(detail)}</strong>{isMatchClass(detail)&&<span className="m05-match-label">Partido</span>}
  <BookingPaymentBadge booking={detail}/>
  <ClassSettlementBadge booking={{...detail,classSettlement:view.rows.find(r=>r.id===detail.id)?.classSettlement}}/>
 </p>
 <details className="m05-detail" onToggle={revealCalendarDetails}>
  <summary>Datos de la actividad</summary>
  {detail.displayName&&detail.name!==detail.displayName&&<p>{detail.name}</p>}
  {detail.phone&&<p>Teléfono {detail.phone}</p>}
  {detail.note&&<p>{detail.note}</p>}
  {detail.cancelReason&&<p>Motivo de cancelación: {detail.cancelReason}</p>}
  <ReceiptBadge booking={detail}/>
  {detail.kind==='CLASE'&&<>
   <p>{detail.lesson?.participants} alumnos · {isMatchClass(detail)?'Clase-partido':'Tradicional'}</p>
   <ClassParticipantsBadge booking={detail}/>
   {detail.participants?.length>0&&<ul>{detail.participants.map(participant=><li key={participant.id}>{participant.name}</li>)}</ul>}
   <p>{detail.status==='PERFORMED'?'Actividad registrada':'Valor estimado'} · Bruto {money(detail.economics?.gross)} · Profesor {money(detail.economics?.teacherPay)} · Neto WIN {money(detail.economics?.winNet)}</p>
  </>}
 </details>
 {['RESERVA','ABONO'].includes(detail.kind)&&<div className="m05-totals"><div><span>Precio final aplicado</span><strong>{money(detail.price)}</strong></div><div><span>Aplicado desde cobros en WIN</span><strong>{money(paidInWin(detail))}</strong></div><div><span>Saldo pendiente</span><strong>{money(detail.balance??Math.max(0,Number(detail.price)-Number(detail.paid)))}</strong></div><p>{paymentLabel[detail.paymentStatus]||'Pendiente'}</p>{detail.pricing&&<p>Base {money(detail.pricing.base)} · Descuento por efectivo {money(detail.pricing.discount)}{detail.pricing.mode==='SPECIAL'?' · Precio acordado':''}</p>}</div>}
 {detail.priorPayment&&<section className="m05-detail" aria-label="Pago anterior a WIN">
  <h3>Pagado anteriormente</h3>
  <p><strong>{money(detail.priorPayment.amount)}</strong> · Recibido el {shortDate(detail.priorPayment.paidDate)}</p>
  <p>Reconocido por {detail.priorPayment.recognizedBy} el {timestamp(detail.priorPayment.recognizedAt)}.</p>
  {detail.priorPayment.reason&&<p>{detail.priorPayment.reason}</p>}
  <p className="m05-help">Este importe reduce el saldo de la actividad. El reconocimiento no genera un cobro en Caja.</p>
 </section>}
 {writable&&!detail.readOnly&&['RESERVA','ABONO'].includes(detail.kind)&&<div className="m05-detail"><PaymentAdjustments bookingId={detail.id} disabled={locked} onChanged={d=>{if(d.booking)setDetail(d.booking);setAttendance(null);setRefresh(v=>v+1);setSuccess('Pago actualizado.')}}/></div>}
 {detail.payments?.some(p=>p.receipt)&&<div className="m05-detail"><strong>Comprobantes al grupo</strong>{detail.payments.filter(p=>p.receipt&&!p.voided).map(p=><ReceiptSharing key={p.id} receipt={p.receipt} amount={p.amount}/>)}</div>}
 {detail.kind==='CLASE'&&writable&&!detail.readOnly&&detail.status!=='CANCELLED'&&<p className="m05-help">Elegí «Dictada» si la clase se realizó y guardá el cambio. Los cobros del profesor se conservan.</p>}
 {writable&&canMoveBooking(detail,now)&&<button type="button" className="secundario" disabled={locked} onClick={()=>requestMove(detail)}>Mover actividad</button>}
 {writable&&detail.readOnly&&detail.kind==='CLASE'&&detail.id.startsWith('op:')&&<button type="button" disabled={locked} onClick={()=>setCorrecting(detail.id.split(':')[1])}>Editar clase</button>}
 {writable&&!detail.readOnly&&detail.status!=='CANCELLED'&&<div className="m05-toolbar"><button className="secundario" disabled={locked} onClick={()=>edit(detail)}>Editar actividad</button>{['RESERVA','ABONO'].includes(detail.kind)&&detail.paymentStatus!=='PAID'&&canCollect&&<button disabled={locked||!shift} onClick={startPayment}>Registrar cobro</button>}{['ADMIN','RECEPTION'].includes(user?.role)&&detail.canRecognizePriorPayment&&!priorPaymentOpen&&<button type="button" className="secundario" disabled={locked} onClick={startPriorPayment}>Pagado anteriormente</button>}{['RESERVA','ABONO','CLASE'].includes(detail.kind)&&<div className="m05-detail"><div className="win-choices" role="group" aria-label="Estado de la actividad"><button type="button" className="secundario" disabled={locked} aria-pressed={(attendance||detail.status)==='SCHEDULED'} onClick={()=>setAttendance('SCHEDULED')}>{detail.kind==='CLASE'?'Programada / No dictada':'Programada / No jugado'}</button><button type="button" className="secundario" disabled={locked||Date.parse(detail.startsAt)>now.getTime()} aria-pressed={(attendance||detail.status)==='PERFORMED'} onClick={()=>setAttendance('PERFORMED')}>{detail.kind==='CLASE'?'Dictada':'Jugado'}</button></div>{attendance!==null&&attendance!==detail.status&&<p role="status">Cambio sin guardar. Tocá «Guardar y cerrar» para aplicarlo; la X o «Cancelar» lo descartan.</p>}</div>}{detail.status==='SCHEDULED'&&Date.parse(detail.startsAt)>now.getTime()&&['RESERVA','ABONO','CLASE'].includes(detail.kind)&&<small role="status">Podés confirmar {detail.kind==='CLASE'?'la clase dictada':'el partido jugado'} desde el inicio, a las {detail.start} (hora de Buenos Aires).</small>}{detail.status==='SCHEDULED'&&<button className="secundario" disabled={locked} onClick={()=>{setAttendance(null);setOperation('cancel');setPayment(null);setPriorPaymentOpen(false)}}>Cancelar actividad</button>}{detail.lesson?.fixedSeriesId&&detail.status==='SCHEDULED'&&Date.parse(detail.startsAt)>now.getTime()&&<button className="secundario" disabled={locked} onClick={()=>{setAttendance(null);setOperation('class.series.end');setPayment(null);setPriorPaymentOpen(false)}}>Cancelar futuras</button>}{detail.kind==='ABONO'&&detail.status==='SCHEDULED'&&<>{!detail.priorPayment&&<button className="secundario" disabled={locked} onClick={()=>{setAttendance(null);setOperation('skip');setPayment(null);setPriorPaymentOpen(false)}}>Saltar semana</button>}<button className="secundario" disabled={locked} onClick={reviewAbonoEnding}>Baja definitiva del abono</button></>}</div>}
 {writable&&!shift&&detail.status!=='CANCELLED'&&<p className="m05-help">Para cobrar, abrí un turno desde Caja. Las confirmaciones de actividad no necesitan una caja abierta. <a href={location.hash.startsWith('#/demo')?'#/demo/caja':'#/caja'}>Ir a Caja Recepción</a></p>}
 {priorPaymentOpen&&<PriorPaymentForm key={detail.id} booking={detail} disabled={locked} onSave={savePriorPayment} onCancel={()=>setPriorPaymentOpen(false)}/>}
 {payment&&<form className="m05-detail" onSubmit={e=>{e.preventDefault();write('pay',{...payment,id:detail.id,cash:number(payment.cash),transfer:number(payment.transfer),...(payment.method==='MIXED'?{agreedFinal:number(payment.agreedFinal)}:{})},clearEditor)}}><fieldset disabled={locked}><CalendarReveal as="h3" watch={payment.requestId}>Cobro en la caja activa</CalendarReveal><p>Se registra ahora en Caja Recepción, sin cambiar la fecha de la actividad.</p><label>Medio de pago<select required value={payment.method} disabled={!paymentBase} onChange={e=>choosePayment(e.target.value)}><option value="">Elegir medio de pago</option><option value="CASH">Efectivo</option><option value="TRANSFER">Transferencia</option><option value="MIXED">Mixto</option></select></label><p className="m05-help">En pago mixto podés indicar el precio final acordado. Cargá lo recibido por cada medio; si falta una parte, queda como saldo pendiente.</p><div className="m05-form-grid">{payment.method==='MIXED'&&<label>Precio final acordado de la reserva ($)<MoneyInput inputMode="decimal" required value={payment.agreedFinal??''} onChange={e=>setPayment({...payment,agreedFinal:e.target.value})}/></label>}{['CASH','MIXED'].includes(payment.method)&&<label>Efectivo recibido ($)<MoneyInput inputMode="decimal" value={payment.cash} onChange={e=>setPayment({...payment,cash:e.target.value})}/></label>}{['TRANSFER','MIXED'].includes(payment.method)&&<label>Transferencia recibida ($)<MoneyInput inputMode="decimal" value={payment.transfer} onChange={e=>setPayment({...payment,transfer:e.target.value})}/></label>}</div><p>Total a registrar: <strong>{money(number(payment.cash)+number(payment.transfer))}</strong></p>{number(payment.transfer)>0&&<label>Referencia del comprobante (opcional)<input maxLength={200} value={payment.receiptReference} onChange={e=>setPayment({...payment,receiptReference:e.target.value})}/></label>}<label>Observación<input value={payment.note} maxLength={400} onChange={e=>setPayment({...payment,note:e.target.value})}/></label>{paymentBase&&<p role="status">Precio base {money(paymentBase.base)} · Descuento aplicado {money(previewDiscount)} · Precio final {money(previewFinal)} · Saldo después del cobro {money(previewBalance)}</p>}<button disabled={!paymentBase||!payment.method}>Confirmar cobro</button></fieldset></form>}
 {operation&&<form className="m05-detail" onSubmit={e=>{e.preventDefault();write(operation,{id:detail.id,note:operation==='class.series.end'?'Baja de clase fija desde '+detail.date+(reason.trim()?' · '+reason.trim():''):reason},()=>{setDetail(null);setOperation(null)})}}><fieldset disabled={locked}><CalendarReveal as="h3" watch={operation}>{operation==='skip'?'Saltar semana y trasladar pago':operation==='class.series.end'?'Baja definitiva desde esta fecha':'Cancelar actividad'}</CalendarReveal>{operation==='class.series.end'&&<p>Se cancela esta fecha ({longDate(detail.date)}) y todas las siguientes de esta clase fija. Las fechas anteriores se conservan.</p>}{operation==='skip'&&<p>Libera esta fecha y conserva la serie. El dinero recibido se aplica a la próxima fecha pendiente, sin generar otro ingreso.</p>}{operation!=='skip'&&<p>Los cobros históricos se conservan. Esta acción no genera devoluciones.</p>}<label>Observación (opcional)<textarea maxLength={operation==='class.series.end'?350:400} value={reason} onChange={e=>setReason(e.target.value)}/></label><button>{operation==='class.series.end'?'Cancelar esta y futuras':'Confirmar operación'}</button></fieldset></form>}
 <details className="m05-detail" onToggle={revealCalendarDetails}><summary>Historial de cobros ({detail.payments?.length||0})</summary>{Number(paidInWin(detail))>0&&!detail.payments?.length&&<p>Hay un cobro anterior registrado desde Recepción. Consultá su detalle en el historial de Caja.</p>}{detail.payments?.map((p,i)=><article key={p.id+i}><p>{p.voided?'ANULADO · ':''}{timestamp(p.paidAt)} · {p.method==='CASH'?'Efectivo':'Transferencia'} · Recibido {money(p.amount)} · Aplicado aquí {money(p.applied)}</p><small>{p.author} · Caja de {p.shiftOwner||'registro histórico'}{p.originalDate&&p.originalDate!==detail.date?' · Destino original '+p.originalDate:''}</small>{Number(p.refunded)>0&&<p>Devuelto: {money(p.refunded)}</p>}{p.note&&<p>{p.note}</p>}</article>)}<p>El cobro original conserva su fecha, autor y caja aunque se aplique a otra semana.</p></details>
 {!detail.readOnly&&<><button className="secundario" onClick={()=>setAudit(a=>a?null:[])}>{audit?'Ocultar historial':'Ver historial de esta actividad'}</button>{audit&&<CalendarReveal as="div"><CalendarHistory bookingId={detail.id}/></CalendarReveal>}</>}
 {writable&&!String(detail.id).startsWith('op:')&&<CalendarBar booking={detail} onBusyChange={setBarBusy} onChanged={()=>{clearEditor();setRefresh(v=>v+1)}}/>}
 </Modal>}
 {move&&<MoveActivityDialog booking={move.booking} initialTarget={move.target} rows={moveRows} settings={moveSettings} now={now} busy={locked} error={error} uncertain={uncertainControls} conflict={slotConflict} onTargetChange={()=>setSlotConflict(null)} onClose={close} onConfirm={payload=>write('move',payload,result=>{setView(v=>({...v,rows:v.rows.map(r=>r.id===move.booking.id?result:r)}));setMove(null);setDate(result.date)})}/>}
 {history&&<Modal titulo="Historial del calendario" onCerrar={()=>setHistory(false)}><CalendarHistory/></Modal>}
 {schedules&&<ReceiverSchedules onClose={()=>setSchedules(false)}/>}
 </main>
}


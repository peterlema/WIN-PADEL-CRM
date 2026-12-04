import CalendarReveal,{revealCalendarDetails} from './CalendarReveal.jsx'
import useActionLock from './useActionLock.js'
import {useState} from 'react'
import {callApi} from '../api.js'
import Modal from './Modal.jsx'
import MoneyInput from './MoneyInput.jsx'
import {moneyInputValue,parseMoneyInput} from '../money.js'
import {money,timestamp,longDate} from '../calendarUtils.js'
const methods={CASH:'Efectivo',TRANSFER:'Transferencia',CARD:'Tarjeta',OTHER:'Otro'}
const actions={CORRECT:'Corregir pago',VOID:'Anular por error',REFUND:'Registrar devolución',PRICE:'Ajustar precio / descuento'}
export default function PaymentAdjustments({bookingId,movementId,operationId,onChanged,disabled=false}){
 const actionLock=useActionLock()
 const [data,setData]=useState(null),[form,setForm]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[pending,setPending]=useState(null)
 const params={...(bookingId?{id:bookingId}:{}),...(movementId?{movementId}:{}),...(operationId?{operationId}:{})}
 const chosen=data?.payments.find(p=>p.movementId===form?.movementId)
 const book=data?.booking,available=chosen?Math.min(Number(chosen.net),book&&!chosen.isRefund?Number(chosen.applied):Number(chosen.net)):0
 const modes=Object.entries(actions).filter(([key])=>key==='PRICE'?book?.kind==='RESERVA'||book?.kind==='ABONO':key==='REFUND'?data?.payments.some(p=>p.canRefund):data?.payments.length)
 function select(pay,mode=form?.mode||'CORRECT'){
  setForm(f=>({...f,mode,movementId:pay?.movementId||'',amount:moneyInputValue(mode==='REFUND'?Math.min(Number(pay?.net||0),book?Number(pay?.applied||0):Number(pay?.net||0)):Number(pay?.amount||0)),method:pay?.method||'TRANSFER'}));setError('')
 }
 async function open(){
  if(busy||!actionLock.acquire())return
  setBusy(true);setError('')
  try{const d=await callApi('calendar.payment.context',params);if(!d.booking&&!d.payments.length)throw new Error('Este registro no tiene un cobro para corregir.');setData(d);const pay=d.payments.find(p=>!p.voided)||d.payments[0];setForm({mode:pay?'CORRECT':'PRICE',movementId:pay?.movementId||'',amount:moneyInputValue(pay?.amount||0),method:pay?.method||'TRANSFER',agreedFinal:moneyInputValue(d.booking?.price??0),reason:''})}catch(e){setError(e.message)}finally{actionLock.release();setBusy(false)}
 }
 function close(){if(!busy&&!pending&&!actionLock.isActive()){setForm(null);setError('')}}
 function done(d){setData(d);setForm(null);setPending(null);onChanged?.(d)}
 async function submit(e){
  e.preventDefault();if(busy||pending||!actionLock.acquire())return
  const payload={...params,...(book?{id:book.id,revision:book.revision}:{}),requestId:crypto.randomUUID(),mode:form.mode,reason:form.reason.trim(),
   ...(form.mode!=='PRICE'?{movementId:chosen?.movementId,version:chosen?.version,method:form.method,amount:form.mode==='VOID'?0:parseMoneyInput(form.amount)}:{}),
   ...(book?{agreedFinal:parseMoneyInput(form.agreedFinal)}:{}),...(form.mode==='REFUND'?{shiftId:data.shiftId}:{})}
  setBusy(true);setError('')
  try{done(await callApi('calendar.payment.adjust',payload))}catch(e){setError(e.message);if(e.network||e.status>=500)setPending(payload)}finally{actionLock.release();setBusy(false)}
 }
 async function recover(retry=false){
  if(busy||!pending||!actionLock.acquire())return;setBusy(true)
  try{if(retry)done(await callApi('calendar.payment.adjust',pending));else{const r=await callApi('calendar.request',{requestId:pending.requestId});if(r.found)done(r.result);else setError('Todavía no hay un resultado confirmado. Podés reintentar la misma solicitud.')}}catch(e){setError(e.message)}finally{actionLock.release();setBusy(false)}
 }
 return <><button type="button" className="secundario win-rec-light" disabled={disabled||busy} onClick={open}>Corregir pago / Devolver</button>{error&&!form&&<CalendarReveal watch={error} className="error" role="alert">{error}</CalendarReveal>}
 {form&&<Modal busy={busy} closeDisabled={Boolean(pending)} titulo="Pagos y correcciones" onCerrar={close} footer={<><button type="button" className="secundario" disabled={busy||!!pending} onClick={close}>Cancelar</button><button type="submit" form="payment-adjustment-form" disabled={busy||!!pending||!data.canWrite||(form.mode==='REFUND'&&!data.shiftId)}>{busy?'Guardando…':form.mode==='REFUND'?'Guardar devolución':'Guardar corrección'}</button></>}>
 {error&&<CalendarReveal watch={error} className="error" role="alert">{error}</CalendarReveal>}
 {pending&&<div role="status"><p>El resultado no pudo confirmarse. Consultá antes de volver a registrar.</p><button type="button" disabled={busy} onClick={()=>recover()}>Consultar resultado</button><button type="button" disabled={busy} onClick={()=>recover(true)}>Reintentar misma solicitud</button></div>}
 {book&&<p>Fecha a ajustar: {longDate(book.date)} · {book.start} · {book.court}.{data.appliedToAnotherDate?' El pago se trasladó a esta fecha al registrar la ausencia.':''}</p>}
 <form id="payment-adjustment-form" onSubmit={submit}><fieldset disabled={busy||!!pending||!data.canWrite}>
 <label>Qué necesitás hacer<select value={form.mode} onChange={e=>{const mode=e.target.value,pay=mode==='REFUND'?data.payments.find(p=>p.canRefund):chosen||data.payments[0];select(pay,mode)}}>{modes.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
 {form.mode!=='PRICE'&&<label>Pago o movimiento<select required value={form.movementId} onChange={e=>select(data.payments.find(p=>p.movementId===e.target.value))}>{data.payments.filter(p=>form.mode!=='REFUND'||p.canRefund).map(p=><option key={p.movementId} value={p.movementId}>{p.isRefund?'Devolución · ':''}{timestamp(p.paidAt)} · {methods[p.method]} · {money(p.amount)}{p.voided?' · Anulado':''}</option>)}</select></label>}
 {chosen&&form.mode!=='PRICE'&&<p>Registrado originalmente: {methods[chosen.originalMethod]} {money(chosen.originalAmount)}. Devuelto: {money(chosen.refunded)}.{Number(chosen.applications)>1?' Este pago tiene aplicaciones en varias fechas.':''}</p>}
 {['CORRECT','REFUND'].includes(form.mode)&&<div className="m05-form-grid"><label>{form.mode==='REFUND'?'Importe que devolviste ($)':'Importe correcto del pago ($)'}<MoneyInput required value={form.amount} onChange={e=>setForm(f=>({...f,amount:e.target.value}))}/></label><label>{form.mode==='REFUND'?'Medio de la devolución':'Medio correcto'}<select required value={form.method} onChange={e=>setForm(f=>({...f,method:e.target.value}))}>{Object.entries(methods).filter(([key])=>chosen?.isRefund&&chosen?.operationType==='RENDICION'?key==='CASH':!book||['CASH','TRANSFER'].includes(key)).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div>}
 {form.mode==='VOID'&&<p>Este registro quedará anulado por error, con impacto cero y su historial conservado. No registra dinero devuelto. Se anulan también sus aplicaciones a otras fechas, si las tiene.</p>}
 {form.mode==='CORRECT'&&<p>Corrige el registro y los reportes. No representa un nuevo cobro ni una devolución.</p>}
 {form.mode==='REFUND'&&<><p>Disponible para devolver en esta fecha: {money(available)}. Se registra un egreso real en la caja abierta, por el medio indicado.</p>{!data.shiftId&&<p className="m05-warning">Abrí Caja Recepción para registrar la devolución.</p>}</>}
 {book&&<><label>Precio final acordado de esta fecha ($)<MoneyInput required value={form.agreedFinal} onChange={e=>setForm(f=>({...f,agreedFinal:e.target.value}))}/></label><small>Modificar el precio no registra dinero. Se ajusta sólo esta fecha, sin cambiar el abono semanal.</small></>}
 <label>Motivo<input required minLength={5} maxLength={400} value={form.reason} onChange={e=>setForm(f=>({...f,reason:e.target.value}))} placeholder="Por ejemplo: se eligió efectivo por error"/></label>
 </fieldset></form>
 <details onToggle={revealCalendarDetails}><summary>Historial de correcciones y devoluciones ({data.events.length})</summary>{data.events.length?data.events.map(e=><article key={e.id}><strong>{actions[e.action]}</strong><p>{timestamp(e.created_at)} · {e.author}</p><p>{e.reason}{e.amount!=null?' · '+money(e.amount):''}</p></article>):<p>Sin correcciones anteriores.</p>}</details>
 </Modal>}
 </>
}

import CalendarReveal from './CalendarReveal.jsx'
import {useState} from 'react'
import {money,shortDate} from '../calendarUtils.js'
import {moneyInputValue,parseMoneyInput} from '../money.js'
import MoneyInput from './MoneyInput.jsx'

export default function PriorPaymentForm({booking,disabled,onSave,onCancel}){
 const [draft,setDraft]=useState(()=>({
  id:booking.id,revision:booking.revision,requestId:crypto.randomUUID(),
  amount:moneyInputValue(booking.balance),expectedBalance:Number(booking.balance),
  paidDate:'',reason:'',confirmed:false,
 }))
 const cutover=booking.priorPaymentCutoverDate
 function submit(event){
  event.preventDefault()
  if(disabled||!draft.confirmed)return
  onSave({...draft,amount:parseMoneyInput(draft.amount),reason:draft.reason.trim()})
 }
 return <form className="m05-detail" onSubmit={submit}>
  <fieldset disabled={disabled}>
   <CalendarReveal as="h3">Pagado anteriormente</CalendarReveal>
   <p>Saldo pendiente de esta fecha <strong>{money(draft.expectedBalance)}</strong>. El importe reconocido reduce el saldo y deja la Caja intacta.</p>
   <label>Importe pagado anteriormente ($)<MoneyInput value={draft.amount} min={0.01} max={draft.expectedBalance} required onChange={event=>setDraft({...draft,amount:event.target.value})}/></label>
   <label>Fecha en que se recibió el pago<input type="date" value={draft.paidDate} max={cutover||undefined} required onChange={event=>setDraft({...draft,paidDate:event.target.value})}/></label>
   {cutover&&<p className="m05-help">Hasta el {shortDate(cutover)} inclusive.</p>}
   <label>Observación del pago anterior (opcional)<textarea maxLength={400} value={draft.reason} onChange={event=>setDraft({...draft,reason:event.target.value})}/></label>
   <label className="m05-check"><input type="checkbox" required checked={draft.confirmed} onChange={event=>setDraft({...draft,confirmed:event.target.checked})}/>Confirmo que el pago se recibió antes de empezar a cobrar en WIN.</label>
   <div className="m05-toolbar">
    <button type="submit" disabled={!draft.confirmed}>Guardar y cerrar</button>
    <button type="button" className="secundario" onClick={onCancel}>Cancelar reconocimiento</button>
   </div>
  </fieldset>
 </form>
}

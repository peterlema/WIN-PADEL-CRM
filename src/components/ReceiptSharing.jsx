import {useEffect,useRef,useState} from 'react'
import {callApi} from '../api.js'
import {timestamp,money} from '../calendarUtils.js'
import './receipt-sharing.css'
import {receiptChanged} from './receiptUpdates.js'

export function ReceiptBadge({booking}){
 const receipts=(booking.payments||[]).filter(p=>p.method==='TRANSFER'&&p.receipt).map(p=>p.receipt)
 if(!receipts.length)return null
 const sent=receipts.filter(r=>r.sent).length,complete=sent===receipts.length
 const text=receipts.length===1?(complete?'Comprobante enviado':receipts[0].marked?'Comprobante no enviado':'Comprobante sin marcar'):('Comprobantes '+sent+'/'+receipts.length)
 return <span className={'receipt-badge '+(complete?'sent':'pending')} title={complete?'Marcados como enviados al grupo de comprobantes':(receipts.length-sent)+' comprobantes pendientes de marcar como enviados'}>{text}</span>
}
export default function ReceiptSharing({receipt,amount,onChanged,sentOnly=false}){
 const [state,setState]=useState(receipt),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const request=useRef(null),saving=useRef(false)
 useEffect(()=>{setState(receipt)},[receipt?.movementId,receipt?.revision])
 if(!state)return null
 async function toggle(){
  if(saving.current)return;saving.current=true;setBusy(true);setError('')
  const payload=request.current||{requestId:crypto.randomUUID(),movementId:state.movementId,sent:!state.sent,revision:state.revision}
  request.current=payload
  try{const result=await callApi('calendar.receipt.set',payload);setState(result);request.current=null;receiptChanged();onChanged?.()}
  catch(e){
   setError(e.message)
   if(!e.network){
    request.current=null
    if(e.code==='STALE_REVISION')receiptChanged()
    onChanged?.()
   }
  }
  finally{saving.current=false;setBusy(false)}
 }
 return <div className="receipt-sharing">{sentOnly&&state.sent?<span className="receipt-badge sent">✓ Comprobante enviado</span>:<button type="button" className={'receipt-toggle '+(state.sent?'sent':'pending')} title={state.sent?'Volver a marcar como no enviado':'Marcar que ya se mandó al grupo de comprobantes'} aria-pressed={state.sent} disabled={busy} onClick={toggle}>{busy?'Guardando…':request.current?'Reintentar marca':state.sent?'✓ Comprobante enviado':'Marcar comprobante enviado'}</button>}{amount!=null&&<small>Transferencia {money(amount)}</small>}{state.markedAt&&<small>{state.sent?'Enviado':'No enviado'} · {state.markedBy} · {timestamp(state.markedAt)}</small>}{error&&<small className="error" role="alert">{error}</small>}</div>
}

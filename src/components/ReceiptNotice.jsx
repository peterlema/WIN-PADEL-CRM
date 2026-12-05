import ReceiptSharing from './ReceiptSharing.jsx'
import {ActivityLine,PaymentMethod} from './ReceptionMovement.jsx'
import {formatMoney} from '../money.js'
export default function ReceiptNotice({notice,onChanged}){
 const m=notice.movement||{},time=m.registeredAt?new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(m.registeredAt)):''
 return <article className={'ops-notice rec-receipt-notice '+(notice.receipt?.sent||notice.resolvedAt?'sent':'pending')}>
  <div className="rec-notice-heading"><div><strong className="rec-client">{m.client||'Sin cliente identificado'}</strong><span>{m.activity||'Transferencia'}{time?' · Cobro '+time:''}</span></div><b>{m.amount!=null?formatMoney(m.amount):''}</b></div>
  <ActivityLine day={m.date} start={m.start} duration={m.duration} courts={m.courts}/>
  <div className="rec-notice-meta"><PaymentMethod cash={m.method==='CASH'?m.amount:0} transfer={m.method==='TRANSFER'?m.amount:0} mixed={m.mixed}/><small>Registró: {m.author||notice.author}</small></div>
  {notice.receipt&&<ReceiptSharing receipt={notice.receipt} amount={m.amount} sentOnly onChanged={onChanged}/>}
  {notice.resolvedAt&&<small>Resuelto · {notice.resolution}</small>}
 </article>
}

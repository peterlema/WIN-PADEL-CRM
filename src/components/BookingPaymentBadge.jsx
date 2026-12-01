import {paymentLabel,money} from '../calendarUtils.js'

// El estado viene del calendario: no se infiere un cobro por confirmar/jugar una actividad.
export default function BookingPaymentBadge({booking}){
 if(!['RESERVA','ABONO'].includes(booking.kind))return null
 const state=Object.hasOwn(paymentLabel,booking.paymentStatus)?booking.paymentStatus:'UNKNOWN'
 const text=paymentLabel[state]||'Cobro sin información'
 const amounts=[booking.paid!=null?'Recibido: '+money(booking.paid):null,booking.balance!=null?'Saldo: '+money(booking.balance):null].filter(Boolean)
 return <span className={'m05-payment-badge '+state} role="img" aria-label={'Cobro: '+text} title={[text,...amounts].join(' · ')}><span aria-hidden="true">{state==='PAID'?'✓':state==='PARTIAL'?'◐':state==='PENDING'?'$':'?'}</span></span>
}

import {calendarError} from './calendar.ts'
export function eventsError(error:{message?:string}) {
 const messages:Record<string,string>={
  EVENT_DATA_INVALID:'Revisá nombre, organizador, fecha, horario, canchas y cupo.',
  EVENT_AGREEMENT_REQUIRED:'Completá los cuatro importes acordados; ingresá 0 cuando corresponda.',
  EVENT_CONFLICT:'Las canchas coinciden con otra reserva, abono, clase o evento. No se guardaron cambios.',
  EVENT_CAPACITY:'Se alcanzó el cupo de esta edición.',EVENT_NOT_FOUND:'La edición ya no está disponible. Actualizá los eventos.',
  EVENT_LOCKED:'La edición está cancelada o realizada. Sus cobros se consultan por separado.',
  EVENT_SERIES_ENDED:'La serie está finalizada definitivamente.',
  EVENT_REFUND_INVALID:'La devolución supera lo cobrado o falta un motivo de al menos cinco caracteres.',
  EVENT_ACTION_INVALID:'La operación de eventos no está disponible.'
 }
 const code=Object.keys(messages).find(k=>error.message?.includes(k))
 return code?{code,message:messages[code],status:409}:calendarError(error)
}

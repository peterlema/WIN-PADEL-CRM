const messages: Record<string,string> = {
 EVENT_CONFLICT:'Las canchas coinciden con otra reserva, abono, clase o evento. No se guardaron cambios.',
 PRIOR_PAYMENT_DISABLED:'El registro de pagos anteriores a WIN está deshabilitado.',
 PRIOR_PAYMENT_CONFIRMATION_REQUIRED:'Confirmá que el dinero se recibió antes de usar WIN.',
 PRIOR_PAYMENT_DATE_INVALID:'Ingresá la fecha real del pago, anterior al inicio de WIN.',
 PRIOR_PAYMENT_BALANCE_CHANGED:'El saldo cambió. Volvé a abrir el detalle y verificá el importe pendiente.',
 PRIOR_PAYMENT_ALREADY_RECOGNIZED:'Esta fecha ya tiene un pago anterior a WIN reconocido.',
 PRIOR_PAYMENT_NOT_ELIGIBLE:'Esta fecha no está disponible para reconocer un pago anterior a WIN.',
 PRIOR_PAYMENT_TRANSFER_REVIEW:'La fecha tiene un pago anterior a WIN. Conservá su reconocimiento y revisá el cambio con Administración.',
 PRIOR_PAYMENT_SETTINGS_INVALID:'Revisá la configuración del registro de pagos anteriores a WIN.',
 PAYMENT_NOT_ACTIVE:'El pago cambió o ya fue anulado. Actualizá sus datos.',
 REFUND_EXCEEDS_PAYMENT:'El importe supera lo disponible para devolver en ese pago.',
 INSUFFICIENT_CASH:'No hay suficiente efectivo disponible en la caja abierta para esta devolución.',
 SETTLEMENT_REFUND_METHOD:'La devolución de esta rendición se registra en efectivo desde su ficha de profesor.',

 ATTENDANCE_INVALID:'Elegí si la actividad está programada o realizada.',
 ACTIVITY_FINANCIAL_REVIEW:'Esta actividad tiene dinero en el mismo asiento. Revisá sus cobros antes de desmarcarla; no se modificó la caja.',
 ABONO_NOTE_REQUIRED:'Escribí una nota de hasta 1.000 caracteres.',ABONO_NOTE_DATE_INVALID:'La fecha debe corresponder a una ocurrencia de este abono.',
 ABONO_EXISTING_CUSTOMER_REQUIRED:'Buscá y seleccioná una ficha de cliente existente.',ABONO_INTEREST_EXISTS:'Este cliente ya está en la lista de este turno.',
 ABONO_NOTE_IMMUTABLE:'Las notas se conservan. Agregá una nueva para aclarar o corregir la anterior.',

 ADMIN_PRICE_REQUIRED:'Sólo Administración puede autorizar o cambiar un precio especial. Conservá el precio autorizado o solicitá su revisión.',
 ADMIN_ACTIVITY_CORRECTION_REQUIRED:'La actividad ya está registrada. Recepción puede corregir cliente, contacto y observaciones; Administración debe corregir horario, cancha o importes con motivo.',
 PERFORMED_FUTURE_SCHEDULE:'Esta actividad está marcada como realizada. Podés corregir sus datos, pero no trasladarla al futuro sin revisar primero su estado.',
 TARIFF_REVIEW_REQUIRED:'No se puede ajustar automáticamente este saldo. Administración debe revisar el precio especial o los cobros existentes.',
 IMPORT_DISABLED:'La importación automática fue retirada. Cargá los datos manualmente desde Calendario.',CLASS_SERIES_INVALID:'Elegí fecha inicial futura y una fecha final dentro de un año para repetir la clase.',
 IMPORT_STATUS_INVALID:'Revisá el estado permitido para esta fila.',IMPORT_ROW_NOT_FOUND:'La fila ya no está disponible. Actualizá la importación.',IMPORT_EDIT_AT_ORIGIN:'Este registro ya está incorporado. Editalo desde Clientes o desde su próxima fecha en Calendario.',
 MOVE_CLASS_RATE_CHANGE:'La nueva fecha cambia la tarifa o remuneración de la clase. Revisá el acuerdo desde Editar actividad; el movimiento no se guardó.',
 MOVE_NOT_ALLOWED:'Sólo se pueden mover reservas, clases y fechas de abono futuras que todavía no comenzaron.',MOVE_IN_PAST:'El nuevo horario debe ser futuro.',MOVE_UNCHANGED:'Elegí otra cancha u horario.',ABONO_MOVE_SCOPE:'Mové sólo esta fecha del abono dentro de la misma jornada. La recurrencia semanal no se cambia desde el arrastre.',
 SESSION_INVALID:'La sesión venció. Volvé a ingresar.',NOT_AUTHORIZED:'Tu usuario no tiene permiso para esta operación.',
 REQUEST_REQUIRED:'Falta identificar la solicitud. Cerrá y volvé a abrir el formulario.',REQUEST_ID_REUSED:'La solicitud ya se usó con otros datos. Consultá el resultado antes de continuar.',
 BOOKING_INVALID:'Revisá la fecha, cancha, horario y duración.',DURATION_INVALID:'Revisá la duración.',PHONE_INVALID:'Revisá el teléfono: incluí el código de área.',
 CUSTOMER_REQUIRED:'Elegí un cliente existente o completá su nombre y teléfono.',CUSTOMER_OR_REQUEST_CONFLICT:'Ya existe ese teléfono o la solicitud se está procesando. Buscá el cliente y actualizá.',
 CUSTOMER_AMBIGUOUS:'Hay identificaciones distintas o un teléfono compartido. Seleccioná explícitamente la ficha correcta.',
 COURT_TAKEN:'La cancha está ocupada en ese horario. Actualizá la agenda.',ABONO_CONFLICT:'El horario coincide con otra reserva o abono en alguna fecha.',
 ABONO_OCCURRENCE_EXISTS:'El abono ya tiene otra ocurrencia en esa jornada. Elegí otra fecha para conservar ambas ocurrencias y sus pagos.',
 ABONO_SERIES_DATE_INVALID:'Elegí una fecha futura dentro de la vigencia del abono.',
 ABONO_SERIES_UNCHANGED:'Cambiá el horario, la cancha, la duración o la primera fecha del abono.',
 ABONO_SERIES_REVIEW:'Hay una fecha que requiere revisión previa. Volvé a verificar el cambio.',
 ABONO_SERIES_PREVIEW_CHANGED:'El abono o su disponibilidad cambió. Volvé a verificar antes de guardar.',
 COACH_OVERLAP:'El profesor ya tiene una clase en ese horario.',COACH_INVALID:'Elegí un profesor habilitado y entre 1 y 4 alumnos.',
 PRICE_MISSING:'No hay una tarifa vigente para esa duración. Indicá el precio acordado.',PRICE_REASON_REQUIRED:'Explicá el cambio de precio acordado.',
 CLASS_PRICE_MISSING:'Falta tarifa o porcentaje para esa fecha. Cargá una excepción con importes acordados y motivo.',
 EXCEPTION_REASON_REQUIRED:'Completá los importes reales y el motivo de la excepción.',COURTESY_REASON_REQUIRED:'Explicá el motivo de la cortesía.',
 AMOUNT_INVALID:'Revisá el importe. Usá un valor positivo o cero y hasta dos decimales.',PRICE_BELOW_PAID:'El precio no puede quedar por debajo de lo ya pagado. Revisá los cobros asociados.',
 ALREADY_PAID:'Esta fecha ya está pagada. No se registró otro cobro.',PAYMENT_INVALID:'Ingresá el importe que recibiste.',PAYMENT_EXCEEDS_BALANCE:'El cobro supera el saldo pendiente.',
 BOOKING_ALREADY_PAID:'Hay un cobro anterior registrado desde Recepción. Revisá su origen antes de cargar otro importe.',
 CLASS_IS_NOT_CASH:'Las clases se registran como actividad. El dinero ingresa con la rendición del profesor.',
 SHIFT_NOT_OPEN:'La caja cambió o ya no está abierta. Actualizá antes de cobrar.',BOOKING_NOT_FOUND:'La actividad ya no está disponible. Actualizá la agenda.',
 STALE_REVISION:'Otra persona modificó esta actividad. Reabrí la ficha para ver la versión actual.',
 ACTIVITY_NOT_FINISHED:'Confirmá la actividad desde su hora de inicio. Antes de comenzar permanece bloqueada.',ACTIVITY_ALREADY_PERFORMED:'La actividad ya ocurrió o fue confirmada. Revisá su historial.',
 PERFORMED_SLOT_FIXED:'Una actividad realizada conserva fecha, cancha, profesor y horario. Podés corregir alumnos, importes y observaciones.',
 ABONO_SLOT_FIXED:'Esta fecha pertenece a un abono fijo. Para liberar su horario usá Saltar semana o Baja del abono.',
 ABONO_REQUIRED:'Esta operación necesita una fecha de abono.',OCCURRENCE_SKIPPED:'Esta semana ya fue salteada.',
 ADMIN_LATE_SKIP_REQUIRED:'Faltan menos de 24 horas. Administración debe autorizar y realizar el traslado del pago con su usuario.',
 NO_VALID_DESTINATION:'No se encontró una fecha válida del mismo abono para aplicar todo el importe. No se realizó ningún cambio.',
 LEGACY_PAYMENT_REVIEW:'Este anticipo anterior necesita identificar su cobro original antes de trasladarlo. No se modificó el dinero.',
 ALLOCATION_EXCEEDS_PAYMENT:'El importe ya está aplicado a otra fecha. Actualizá y revisá el historial.',
 ALLOCATION_REVIEW_REQUIRED:'El cobro se aplicó a varias fechas. Revisá su distribución antes de corregir el importe.',
 OUTSIDE_HOURS:'La actividad queda fuera del horario configurado.',BOOKING_IN_PAST:'Sólo Administración puede cargar una actividad que ya terminó.',
 WAITLIST_DUPLICATE:'Este cliente ya tiene una solicitud activa con los mismos días, horarios y cancha.',
 WAITLIST_INVALID:'Revisá días, franjas horarias, duración y estado de la solicitud.',PERIOD_INVALID:'El período no es válido.',
 NOTE_TOO_LONG:'La observación puede tener hasta 400 caracteres.',REASON_REQUIRED:'Indicá un motivo de al menos cinco caracteres.',
 PARTICIPANTS_REQUIRED:'Podés vincular hasta cuatro participantes.',CATEGORY_MOVED_TO_CALENDAR:'Creá y administrá reservas, abonos y clases desde Calendario.',
 EDIT_AT_ORIGIN:'Abrí la actividad original en Calendario para corregirla.',ACTION_INVALID:'Operación no disponible.'
};
type SlotConflict = {source:string;id:string;kind:string;name:string;date:string;court:string;start:string;end:string};
type CalendarFailure = {code:string;message:string;status:number;conflict?:SlotConflict};
export function calendarError(error: {message?:string;code?:string;details?:string;detail?:string}): CalendarFailure {
 if(error.code==='23P01')return {code:'COURT_TAKEN',message:messages.COURT_TAKEN,status:409};
 const code=Object.keys(messages).find(key=>String(error.message||'').includes(key));
 if(code==='ABONO_CONFLICT'||code==='COURT_TAKEN'||code==='ABONO_OCCURRENCE_EXISTS'){
  try{
   const d=JSON.parse(error.details||error.detail||'null');
   if(d&&/^\d{4}-\d{2}-\d{2}$/.test(d.date)&&/^C[1-4]$/.test(d.court)&&/^\d{2}:\d{2}$/.test(d.start)&&/^\d{2}:\d{2}$/.test(d.end)){
    const [y,m,day]=d.date.split('-');
    const name=typeof d.name==='string'?d.name.replace(/[\r\n\t]/g,' ').slice(0,120):'';
    const kinds:Record<string,string>={ABONO:'Abono',CLASE:'Clase',BLOQUEO:'Bloqueo',EVENTO:'Evento',RESERVA:'Reserva'};
    const kind=Object.hasOwn(kinds,d.kind)?d.kind:'RESERVA';
    const conflict=['BOOKING','SERIES','FIXED_CLASS'].includes(d.source)&&typeof d.id==='string'&&/^[0-9a-f-]{36}$/i.test(d.id)
     ? {source:d.source,id:d.id,kind,name,date:d.date,court:d.court,start:d.start,end:d.end}:undefined;
    const affected=`${kinds[kind]}${name?' de '+name:''}: ${day}/${m}/${y}, cancha ${d.court}, ${d.start}–${d.end}.`;
    const explanation=code==='ABONO_OCCURRENCE_EXISTS'?messages[code]:'El horario se superpone con esta actividad.';
    return {code,message:`${affected} ${explanation}`,status:409,...(conflict?{conflict}:{})};
   }
  }catch{/* Keep the existing message for older servers or unknown error details. */}
 }
 return {code:code||'CALENDAR_ERROR',message:code?messages[code]:'No se pudo confirmar la operación. Consultá su estado antes de repetir.',status:code==='SESSION_INVALID'?401:code==='NOT_AUTHORIZED'?403:code?409:500};
}

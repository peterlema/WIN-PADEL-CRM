import {COURTS,minutes,label} from './calendarUtils.js'

export const slotTime=(date,start)=>Date.parse(date+'T00:00:00-03:00')+minutes(start)*60000
export const canMoveBooking=(row,now=new Date())=>!row.readOnly&&['SCHEDULED','PERFORMED'].includes(row.status)&&['RESERVA','CLASE','ABONO'].includes(row.kind)
export const sameSlot=(row,target)=>row.date===target.date&&row.court===target.court&&row.start===target.start
export function destinationAt(date,court,clientY,columnTop,grabOffset,first,pxPerMinute=1.5){
 const minute=first+Math.round((clientY-columnTop-grabOffset)/pxPerMinute/15)*15
 return {date,court,start:label(Math.max(0,minute)),minute}
}
const courtTaken='Cancha ocupada en ese horario.'
function overlappingBookings(row,target,rows){
 const start=slotTime(target.date,target.start),end=start+Number(row.duration)*60000
 return rows.filter(b=>b.id!==row.id&&b.status!=='CANCELLED'&&slotTime(b.date,b.start)<end&&slotTime(b.date,b.start)+Number(b.duration)*60000>start)
}
export function visibleMoveConflict(row,target,rows,problem){
 return problem===courtTaken&&['RESERVA','ABONO'].includes(row.kind)?overlappingBookings(row,target,rows).find(b=>b.court===target.court):undefined
}
// Visual hint only. The server repeats every business-rule and availability check on save.
export function validateMove(row,target,rows,settings,now=new Date()){
 if(!canMoveBooking(row,now))return 'Esta actividad no se puede mover.'
 if(!/^\d{4}-\d{2}-\d{2}$/.test(target.date)||!COURTS.includes(target.court)||!/^([01][0-9]|2[0-3]):(00|15|30|45)$/.test(target.start))return 'Elegí fecha, cancha y horario válidos.'
 const end=slotTime(target.date,target.start)+Number(row.duration)*60000
 if(row.status==='PERFORMED'&&end>Number(now))return 'Una actividad ya realizada debe conservar una fecha pasada. Corregí su estado antes de programarla como futura.'
 const minute=target.minute??minutes(target.start)
 if(minute<Number(settings.GRID_OPEN_MIN)||minute+Number(row.duration)>Number(settings.GRID_CLOSE_MIN))return 'Fuera del horario configurado.'
 const overlaps=overlappingBookings(row,target,rows)
 if(overlaps.some(b=>b.court===target.court))return courtTaken
 if(row.teacherId&&overlaps.some(b=>b.teacherId===row.teacherId))return 'El profesor tiene otra clase en ese horario.'
 return ''
}
export function movePayload(row,target,requestId){
 return {requestId,id:row.id,revision:row.revision,date:target.date,court:target.court,start:target.start,
  from:{date:row.date,court:row.court,start:row.start},scope:row.kind==='ABONO'?'occurrence':'booking'}
}

import {activityEnd} from './activityTime.js'
export function eventSchedule(date,start,duration){
 const end=activityEnd(date,start,duration)
 if(!end)return 'Completá fecha, inicio y duración para ver el horario de finalización.'
 return `${start}–${end.time}${end.dayOffset?' · termina el '+end.date.split('-').reverse().join('/')+' (día siguiente)':''}`
}

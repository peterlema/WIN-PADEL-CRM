// El cupo previsto y las personas identificadas son datos independientes.
// La API devuelve participantes vinculados a clientes, con un id por persona.
export function classParticipants(booking){
 if(booking.kind!=='CLASE')return null
 const expected=Number(booking.lesson?.participants)
 if(!Number.isInteger(expected)||expected<1)return null
 const identified=new Set((booking.participants||[]).map(p=>p?.id).filter(id=>typeof id==='string'&&id.trim())).size
 const missing=Math.max(0,expected-identified)
 const text=`${identified} de ${expected} alumnos identificados`+(missing?` · ${missing===1?'falta 1':`faltan ${missing}`} por identificar`:'')
 return {expected,identified,missing,text}
}

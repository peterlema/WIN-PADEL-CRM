// Display the existing server balance and its explicit day allocations.
// A teacher's global balance/credit does not prove that this day was settled.
export function classSettlement(booking,report){
 if(booking.kind!=='CLASE'||booking.status!=='PERFORMED')return null
 const unknown={status:'UNKNOWN',text:'Rendición sin verificar',hint:'No se pudo verificar la rendición de esta jornada. Actualizá el calendario.'}
 if(!report||report.balance?.teacherId!==booking.teacherId||!Array.isArray(report.classes)||!Array.isArray(report.receipts)||!Array.isArray(report.balance.days))return unknown
 const recorded=report.classes.some(c=>c.date===booking.date&&(c.bookingId===booking.id||String(booking.id).startsWith('op:'+c.id+':')))
 if(!recorded)return unknown
 const day=report.balance.days.find(d=>d.date===booking.date)
 const receipt=report.receipts.some(r=>r.activityDate===booking.date&&Number(r.allocated)>0)
 if(day&&Number(day.pending)>0){
  return Number(day.allocated)>0
   ?{status:'PARTIAL',text:'Rendición parcial',hint:'La rendición de esta jornada del profesor todavía tiene un saldo pendiente; no se asigna el pago a una clase individual.'}
   :{status:'PENDING',text:'Sin rendir',hint:'Esta jornada del profesor tiene saldo pendiente y no tiene una rendición aplicada.'}
 }
 if(receipt&&(!day||Number(day.pending)<=0))return {status:'SETTLED',text:'Rendida',hint:'Rendición completa de la jornada del profesor. Incluye las clases registradas de ese día.'}
 // Zero-value classes, credits without application and missing data are not receipts.
 return null
}

export async function withClassSettlements(rows,{start,end},call){
 const teachers=[...new Set(rows.filter(r=>r.kind==='CLASE'&&r.status==='PERFORMED'&&r.teacherId).map(r=>r.teacherId))]
 const reports=new Map(await Promise.all(teachers.map(async teacherId=>{
  try{return [teacherId,await call('ops.teacher.history',{teacherId,start,end})]}
  catch{return [teacherId,null]}
 })))
 return rows.map(row=>({...row,classSettlement:classSettlement(row,reports.get(row.teacherId))}))
}

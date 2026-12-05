import {buildDay} from './model.js'
function decode(packet) {
 if(!packet?.sourceKey||!packet.sources||!packet.review)throw new Error('Respuesta de Control Diario incompleta.')
 const day=buildDay(packet.date,packet.sources,packet.issues||[])
 day.key=packet.sourceKey;day.asOf=packet.asOf
 return {day,reviews:packet.review}
}
export function createDailyControlRepository(transport) {
 const load=async date=>decode(await transport('snapshot',{date}))
 const payload=p=>({date:p.date,status:p.status,note:p.note,sourceKey:p.key,expectedVersion:p.expectedVersion,requestId:p.requestId})
 async function save(p) {
  try {
   const packet=await transport('review.save',payload(p))
   if(packet.replayed){try{return await load(p.date)}catch(e){e.confirmed=true;throw e}}
   return decode(packet)
  } catch(e) {if(e.snapshot)e.current=decode(e.snapshot);throw e}
 }
 return {persistent:true,load,save,async recover(p){
  const status=await transport('request.status',{requestId:p.requestId,payload:payload(p)})
  if(status.found){try{return await load(p.date)}catch(e){e.confirmed=true;throw e}}
  return save(p)
 }}
}

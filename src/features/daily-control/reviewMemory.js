import {evidenceKey,effectiveReview} from './model.js'

// Test/preview only. Production must inject an authenticated, durable server repository.
// The server derives the actor and time and verifies a complete source revision atomically.
export function createMemoryReviewRepository({actor='Administración de prueba',now=()=>new Date().toISOString()}={}) {
 const records=new Map(),requests=new Map()
 return {
  previewOnly:true,
  async get(date) {return structuredClone(records.get(date)||{latest:null,audit:[],version:0})},
  async observe(date,key) {
   const prior=records.get(date)
   if(prior?.latest && !prior.latest.invalidated && prior.latest.evidenceKey!==key) {
    const at=now()
    records.set(date,{latest:{...prior.latest,invalidated:true},version:prior.version+1,audit:[...prior.audit,
     {id:'invalidate-'+(prior.version+1),at,responsible:'Sistema de prueba',from:prior.latest.status,status:'PENDING',note:'Cambió la evidencia consultada después de la revisión.'}]})
   }
   return structuredClone(records.get(date)||{latest:null,audit:[],version:0})
  },
  async save(input) {
   const {date,status,note,requestId,key,expectedVersion}=input
   const payload=evidenceKey(input)
   if(requests.has(requestId)) {
    const prior=requests.get(requestId)
    if(prior.payload!==payload) throw new Error('La solicitud ya se usó con otros datos.')
    return structuredClone(prior.result)
   }
   if(!['REVIEWED','OBSERVED'].includes(status) || !requestId || !key) throw new Error('Revisión inválida.')
   if(status==='OBSERVED' && note.trim().length<5) throw new Error('Describí la observación con al menos cinco caracteres.')
   if(note.length>1000) throw new Error('La observación supera 1.000 caracteres.')
   const prior=records.get(date)||{latest:null,audit:[],version:0}
   if(prior.version!==expectedVersion) throw new Error('Otra persona modificó la revisión. Actualizá la jornada.')
   const at=now(),version=prior.version+1
   const latest={status,note:note.trim(),responsible:actor,at,evidenceKey:key}
   const result={latest,version,audit:[...prior.audit,{id:requestId,at,responsible:actor,from:effectiveReview(prior.latest,key).status,status,note:latest.note}]}
   records.set(date,result);requests.set(requestId,{payload,result})
   return structuredClone(result)
  },
 }
}

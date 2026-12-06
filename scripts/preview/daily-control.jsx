import React from 'react'
import {createRoot} from 'react-dom/client'
import DailyControl from '../../src/features/daily-control/DailyControl.jsx'
import PersistentDailyControl from '../../src/features/daily-control/PersistentDailyControl.jsx'
import {createMemoryReviewRepository} from '../../src/features/daily-control/reviewMemory.js'
import {createDailyControlRepository} from '../../src/features/daily-control/reviewRepository.js'
import {dailyControlFixture,fixtureApi,fixtureDate} from '../fixtures/daily-control.js'
import '../../src/styles.css'

// Explicitly isolated preview: no session, real API, or production writes.
const sources=dailyControlFixture(),baseApi=fixtureApi(sources)
const params=new URLSearchParams(location.search)
const repository=createMemoryReviewRepository()
let failSave=params.has('saveError')
const reviews={...repository,async save(p){
 if(failSave){failSave=false;throw new Error('Rechazo de prueba: conservá la observación.')}
 if(params.has('slowSave'))await new Promise(resolve=>setTimeout(resolve,750))
 return repository.save(p)
}}
const api=async(action,p)=>{
 if(params.has('partial')&&action==='bar.inventory.finance.snapshot')throw new Error('Caja Bar no disponible en la prueba')
 if(params.has('race')&&p.start==='2026-12-04')await new Promise(resolve=>setTimeout(resolve,500))
 return baseApi(action,p)
}
const persistent=params.has('persistent'),testId=params.get('testId')
let initialDate=fixtureDate,remote=null,loseResponse=params.has('lostResponse')
if(persistent){
 const setup=await fetch('/__adm02-test/setup?id='+testId).then(r=>r.json());initialDate=setup.date
 remote=createDailyControlRepository(async(action,payload)=>{
  const r=await fetch('/__adm02-test/api?id='+testId,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(params.has('serverReception')?'b':'a').repeat(64)},body:JSON.stringify({action,...payload})})
  const result=await r.json()
  if(action==='review.save'&&r.ok&&loseResponse){loseResponse=false;const e=new Error('Respuesta de guardado perdida en la prueba');e.network=true;throw e}
  if(!r.ok){const e=new Error(result.error);e.code=result.code;e.snapshot=result.snapshot;throw e}
  return result
 })
}
const mutate=async()=>{if(persistent){await fetch('/__adm02-test/mutate?id='+testId);return}sources.report.recent[0].amount=9000;sources.report.totals.collected=14000;sources.report.categories[0].collected=9000}
createRoot(document.getElementById('root')).render(params.has('demoGuard')?<PersistentDailyControl user={{role:'ADMIN'}} initialDate={fixtureDate}/>:<><div className="daily-control"><button type="button" onClick={mutate}>Simular modificación posterior</button>{persistent&&<p>Prueba PostgreSQL aislada · sin conexión a producción</p>}</div><DailyControl user={{role:params.has('reception')?'RECEPTION':'ADMIN'}} api={api} initialDate={initialDate} reviewRepository={params.has('readonly')?null:persistent?remote:reviews}/></>)

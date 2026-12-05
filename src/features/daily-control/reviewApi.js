import {readToken} from '../../api.js'
import {isDemo} from '../../environment.js'
const URL=import.meta.env.VITE_WIN_DAILY_CONTROL_API_URL||'https://cqvoherekzntmhyzdidj.supabase.co/functions/v1/win-daily-control'
export async function callDailyControl(action,payload={}) {
 if(isDemo)throw new Error('La vista de prueba no se conecta al servidor de revisiones. Usá una sesión real autorizada o el entorno aislado de Control Diario.')
 let response,result
 try {
  response=await fetch(URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+readToken()},
   body:JSON.stringify({action,...payload}),cache:'no-store'})
  result=await response.json()
 } catch {const e=new Error('No se pudo confirmar la respuesta de Control Diario. Consultá el guardado antes de repetir.');e.network=true;throw e}
 if(!response.ok){const e=new Error(result.error||'No se pudo completar Control Diario.');e.code=result.code;e.snapshot=result.snapshot;e.network=response.status>=500;throw e}
 return result
}

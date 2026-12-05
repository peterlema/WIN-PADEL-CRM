const messages={SESSION_INVALID:[401,'La sesión expiró. Volvé a ingresar.'],NOT_AUTHORIZED:[403,'Tu usuario no tiene permiso para Control Diario.'],
 ACTION_INVALID:[400,'Operación no válida.'],PERIOD_INVALID:[400,'Elegí una jornada válida, hasta hoy.'],REQUEST_REQUIRED:[400,'Falta identificar la solicitud.'],
 REQUEST_ID_REUSED:[409,'La solicitud ya se usó con otros datos.'],DAILY_CONTROL_REVIEW_INVALID:[400,'Revisá el estado, la observación y la versión de la jornada.']}
export function createDailyControlHandler({rpc,allowedOrigins}) {
 const origins=new Set(allowedOrigins)
 return async req=>{
  const origin=req.headers.get('Origin')||''
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'}
  if(origins.has(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'})
  const reply=(body,status=200)=>new Response(status===204?null:JSON.stringify(body),{status,headers})
  if(origin&&!origins.has(origin))return reply({error:'Origen no autorizado.'},403)
  if(req.method==='OPTIONS')return reply(null,204)
  if(req.method!=='POST')return reply({error:'Método no permitido.'},405)
  const token=(req.headers.get('Authorization')||'').match(/^Bearer ([a-f0-9]{64})$/)?.[1]
  if(!token)return reply({error:messages.SESSION_INVALID[1],code:'SESSION_INVALID'},401)
  let data
  try {
   if(Number(req.headers.get('Content-Length')||0)>16384)return reply({error:'Solicitud demasiado grande.'},413)
   const bytes=new Uint8Array(await req.arrayBuffer())
   if(bytes.byteLength>16384)return reply({error:'Solicitud demasiado grande.'},413)
   data=JSON.parse(new TextDecoder().decode(bytes))
   if(!data||typeof data!=='object'||Array.isArray(data))throw Error()
  } catch {return reply({error:'Formato inválido.'},400)}
  const {action,...payload}=data
  if(!['snapshot','review.save','request.status'].includes(action))return reply({error:messages.ACTION_INVALID[1],code:'ACTION_INVALID'},400)
  // Reject supplied identities/timestamps: both come exclusively from the authenticated DB session.
  const fields=action==='snapshot'?['date']:action==='review.save'?['date','status','note','sourceKey','expectedVersion','requestId']:['requestId','payload']
  if(Object.keys(payload).some(k=>!fields.includes(k)))return reply({error:'La solicitud contiene campos no autorizados.'},400)
  try {
   const {data:result,error}=await rpc('win_daily_control_api',{p_token:token,p_action:action,p:payload})
   if(error) {
    const code=Object.keys(messages).find(k=>error.message===k)||(['22P02','22007','22008','22003'].includes(error.code)?'DAILY_CONTROL_REVIEW_INVALID':null)
    if(code)return reply({error:messages[code][1],code},messages[code][0])
    return reply({error:'No se pudo completar Control Diario. Consultá el estado antes de repetir.',code:'DAILY_CONTROL_ERROR'},500)
   }
   if(result?.conflict)return reply({error:result.conflict==='SOURCE_CHANGED'?'La jornada cambió. Revisá los datos actualizados antes de guardar.':'Otra persona modificó la revisión. Revisá el estado actualizado.',code:result.conflict,snapshot:result},409)
   return reply(result)
  } catch {return reply({error:'No se pudo confirmar la operación. Consultá su estado antes de repetir.',code:'DAILY_CONTROL_UNCERTAIN'},503)}
 }
}

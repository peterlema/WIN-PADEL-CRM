// Separate journal from Bar. Retrying always retains the same request and payload.
const actions=['shop.category.save','shop.product.save','shop.stock.receive','shop.stock.adjust','shop.sale.place']
const key=owner=>'win_shop_request:'+owner
export function readShopRequest(storage,owner){
 const raw=storage.getItem(key(owner));if(!raw)return null
 try{const value=JSON.parse(raw);if(value.owner!==owner||!actions.includes(value.action)||!value.payload?.requestId)throw Error();return value}
 catch{throw new Error('No se pudo leer la solicitud pendiente de Shop. Pedí revisión antes de volver a cobrar.')}
}
const uncertain=(state,cause)=>Object.assign(new Error(state==='NOT_FOUND'?'La operación todavía no figura en el servidor. Reintentá la misma solicitud.':'No se pudo confirmar el resultado. Conservamos la solicitud para consultarla.'),{uncertain:true,state,cause})
const confirmed=r=>typeof r?.id==='string'&&(r.saved===true||Number.isFinite(r.stock)||(r.total!=null&&Number.isFinite(Number(r.total))&&Array.isArray(r.lines)))
export async function recoverShopRequest({call,storage,owner,retry=false}){
 const pending=readShopRequest(storage,owner);if(!pending)return {state:'EMPTY'}
 let status
 try{status=await call('shop.request.status',{requestId:pending.payload.requestId,expectedAction:pending.action.slice(5),expectedPayload:pending.payload})}catch(e){throw uncertain('UNAVAILABLE',e)}
 if(status.state==='FOUND'&&confirmed(status.result)){storage.removeItem(key(owner));return {state:'CONFIRMED',action:pending.action,result:status.result}}
 if(status.state==='NOT_FOUND'&&retry)return send({call,storage,owner},pending)
 throw uncertain(status.state||'UNAVAILABLE')
}
async function send(context,pending){
 try{
  const result=await context.call(pending.action,pending.payload)
  if(!confirmed(result))throw uncertain('INCOMPLETE')
  context.storage.removeItem(key(context.owner));return {state:'CONFIRMED',action:pending.action,result}
 }catch(e){
  if(e.code!=='REQUEST_ID_REUSED'&&(e.outcome==='REJECTED'||(e.status>=400&&e.status<500&&![408,429].includes(e.status)))){context.storage.removeItem(key(context.owner));throw e}
  return recoverShopRequest(context)
 }
}
export async function submitShopRequest({call,storage,owner,action,payload}){
 if(!owner||!actions.includes(action))throw new Error('Actualizá la sesión antes de operar en Shop.')
 if(readShopRequest(storage,owner))throw uncertain('UNAVAILABLE')
 const pending={owner,action,payload};storage.setItem(key(owner),JSON.stringify(pending))
 return send({call,storage,owner},pending)
}

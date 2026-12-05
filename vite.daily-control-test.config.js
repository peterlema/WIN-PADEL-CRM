import {defineConfig,mergeConfig} from 'vite'
import base from './vite.config.js'
import {createDailyControlDb,adminToken,receptionToken} from './scripts/fixtures/daily-control-db.mjs'
import {createDailyControlHandler} from './supabase/functions/win-daily-control/handler.js'
// Test-only middleware. This config is never imported by a production build.
const sessions=new Map()
export default mergeConfig(base,defineConfig({plugins:[{name:'adm02-isolated-postgres',configureServer(server){
 server.middlewares.use(async(req,res,next)=>{
  const url=new URL(req.url,'http://127.0.0.1:5224')
  if(!url.pathname.startsWith('/__adm02-test/'))return next()
  const id=url.searchParams.get('id')
  if(!/^[a-f0-9-]{36}$/.test(id||'')){res.statusCode=400;res.end('Identificador de prueba inválido');return}
  res.setHeader('Content-Type','application/json')
  try{
   if(url.pathname==='/__adm02-test/close'){
    if(sessions.has(id)){await(await sessions.get(id)).close();sessions.delete(id)}
    res.end('{}');return
   }
   if(!sessions.has(id))sessions.set(id,createDailyControlDb())
   const ctx=await sessions.get(id)
   if(url.pathname==='/__adm02-test/setup'){res.end(JSON.stringify({date:ctx.date}));return}
   if(url.pathname==='/__adm02-test/mutate'){
    await ctx.rpc('ops.save',{requestId:crypto.randomUUID(),shiftId:ctx.shiftId,type:'OTRO',date:ctx.date,cash:100,category:'Otros ingresos',note:'Cambio aislado desde prueba visual'},receptionToken)
    res.end('{}');return
   }
   const chunks=[];for await(const chunk of req)chunks.push(chunk)
   const handler=createDailyControlHandler({allowedOrigins:['http://127.0.0.1:5224'],rpc:async(_,{p_token,p_action,p})=>{
    try{return {data:await ctx.daily(p_action,p,p_token),error:null}}
    catch(e){return {data:null,error:{message:e.message,code:e.code}}}
   }})
   const request=new Request('http://127.0.0.1:5224'+req.url,{method:'POST',headers:req.headers,body:Buffer.concat(chunks)})
   const response=await handler(request)
   res.statusCode=response.status;response.headers.forEach((v,k)=>res.setHeader(k,v));res.end(await response.text())
  }catch(e){res.statusCode=500;res.end(JSON.stringify({error:e.message}))}
 })
 server.httpServer?.on('close',()=>{for(const ctx of sessions.values())ctx.then(c=>c.close()).catch(()=>{});sessions.clear()})
}}]}))

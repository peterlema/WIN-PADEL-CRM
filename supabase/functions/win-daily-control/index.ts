import {createClient} from 'npm:@supabase/supabase-js@2.119.2'
import {createDailyControlHandler} from './handler.js'
// Deploy separately with session validation inside the RPC, just like win-api's PIN sessions.
// No changes to win-api or its financial routes.
const allowedOrigins=['https://peterlema.github.io','https://win-padel-crm.peterlema35.workers.dev',
 'http://localhost:5173','http://127.0.0.1:5173']
Deno.serve(createDailyControlHandler({allowedOrigins,rpc:async(name:string,params:Record<string,unknown>)=>{
 const url=Deno.env.get('SUPABASE_URL')
 let key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
 const candidates=Deno.env.get('SUPABASE_SECRET_KEYS')
 if(candidates){try{key=JSON.parse(candidates).default||key}catch{/* use the existing secret env */}}
 if(!url||!key)throw new Error('BACKEND_NOT_CONFIGURED')
 return await createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}).rpc(name,params)
}}))

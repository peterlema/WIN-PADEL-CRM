import {readFileSync,readdirSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../../src/demo/schema.js'
import {rpcFor} from '../../src/demo/rpcRoute.js'
export const adminToken='a'.repeat(64),receptionToken='b'.repeat(64),barToken='c'.repeat(64)
export async function createDailyControlDb(connectionString) {
 let db
 if(connectionString){const {Client}=await import('pg');const c=new Client({connectionString});await c.connect();db={exec:q=>c.query(q),query:(q,p)=>c.query(q,p),close:()=>c.end()}}
 else db=new PGlite({extensions:{btree_gist,pgcrypto}})
 const source=p=>readFileSync(new URL('../../supabase/'+p,import.meta.url),'utf8')
 const scalar=async(sql,p=[])=>(await db.query(sql,p)).rows[0]?.v
 try {
  await initializeDemo(db,source)
  await db.exec(source('migrations/20261123_win_admin_cash_control_report.sql'))
  await db.exec('grant usage on schema extensions to service_role')
  const shared=()=>scalar("select jsonb_agg(jsonb_build_array(p.oid::text,pg_get_functiondef(p.oid)) order by p.oid) v from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'win_%' and p.proname not like 'win_daily_control_%'")
  const sharedBefore=await shared()
  const tables=()=>scalar("select jsonb_agg(jsonb_build_array(c.oid::text,c.relacl::text,t.oid::text,pg_get_triggerdef(t.oid)) order by c.oid,t.oid) v from pg_class c left join pg_trigger t on t.tgrelid=c.oid where c.relnamespace='public'::regnamespace and c.relname like 'win_%' and c.relname not like 'win_daily_control_%' and c.relkind='r'")
  const tablesBefore=await tables()
  const files=readdirSync(new URL('../../supabase/migrations/',import.meta.url)).filter(f=>f.endsWith('_win_daily_control.sql'))
  if(files.length>1)throw new Error('Hay migraciones duplicadas de Control Diario.')
  const migration=files[0]?source('migrations/'+files[0]):source('operations/daily-control.sql')
  if(migration!==source('operations/daily-control.sql'))throw new Error('La migración no coincide con la definición revisada.')
  await db.exec('begin');await db.exec(migration);await db.exec('commit')
  if(JSON.stringify(sharedBefore)!==JSON.stringify(await shared()))throw new Error('Se modificó una función compartida.')
  if(JSON.stringify(tablesBefore)!==JSON.stringify(await tables()))throw new Error('Se modificaron tablas, permisos o disparadores de origen.')
  await db.exec('set role service_role')
  const rpc=async(action,p={},token=adminToken)=>{
   const {name,params}=rpcFor(action,p,token),entries=Object.entries(params)
   return scalar('select public.'+name+'('+entries.map(([k,v],i)=>k+' => $'+(i+1)+(v!==null&&typeof v==='object'?'::jsonb':'')).join(',')+') v',entries.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v??null))
  }
  const daily=async(action,p={},token=adminToken)=>scalar('select public.win_daily_control_api($1,$2,$3::jsonb) v',[token,action,JSON.stringify(p)])
  const {shift}=await rpc('ops.overview')
  return {db,scalar,rpc,daily,date:shift.business_date,shiftId:shift.id,close:()=>db.close()}
 }catch(e){await db.close();throw e}
}

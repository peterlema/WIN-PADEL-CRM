import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createDailyControlHandler} from '../supabase/functions/win-daily-control/handler.js'
import {createDailyControlRepository} from '../src/features/daily-control/reviewRepository.js'
import {dailyControlFixture,fixtureDate as date} from './fixtures/daily-control.js'
const token='a'.repeat(64),origin='https://win-padel-crm.peterlema35.workers.dev'
const request=(body,headers={})=>new Request(origin,{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
const packet=()=>({date,sourceKey:'a'.repeat(64),asOf:date+'T23:00:00Z',sources:dailyControlFixture(),review:{latest:null,audit:[],version:0}})
test('Edge: sesión y origen se validan antes del RPC',async()=>{
 const handler=createDailyControlHandler({allowedOrigins:[origin],rpc:()=>assert.fail('No debe llamar al RPC')})
 assert.equal((await handler(request({action:'snapshot',date},{Authorization:''}))).status,401)
 assert.equal((await handler(request({action:'snapshot',date},{Origin:'https://example.com'}))).status,403)
 assert.equal((await handler(new Request(origin,{method:'OPTIONS',headers:{Origin:origin}}))).status,204)
})
test('Edge: campos de identidad, acciones ajenas y cuerpos grandes se rechazan',async()=>{
 const handler=createDailyControlHandler({allowedOrigins:[origin],rpc:()=>assert.fail('No debe llamar al RPC')})
 for(const body of [{action:'snapshot',date,responsible:'Falso'},{action:'bar.inventory.cash.out'},{action:'snapshot',note:'x'.repeat(20000)}])assert.ok([400,413].includes((await handler(request(body))).status))
})
test('Edge: se transmite sólo el contrato exclusivo y se conserva CORS sin caché',async()=>{
 let actual
 const handler=createDailyControlHandler({allowedOrigins:[origin],rpc:async(name,p)=>{actual={name,p};return{data:packet(),error:null}}})
 const r=await handler(request({action:'snapshot',date}))
 assert.equal(r.status,200);assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);assert.equal(r.headers.get('Cache-Control'),'no-store')
 assert.deepEqual(actual,{name:'win_daily_control_api',p:{p_token:token,p_action:'snapshot',p:{date}}})
})
test('Edge: conflictos devuelven snapshot actualizado; errores internos no exponen SQL',async()=>{
 let handler=createDailyControlHandler({allowedOrigins:[origin],rpc:async()=>({data:{...packet(),conflict:'SOURCE_CHANGED'},error:null})})
 let r=await handler(request({action:'snapshot',date}));assert.equal(r.status,409);assert.equal((await r.json()).snapshot.sourceKey,'a'.repeat(64))
 handler=createDailyControlHandler({allowedOrigins:[origin],rpc:async()=>({error:{message:'SQL privado y credenciales'},data:null})})
 r=await handler(request({action:'snapshot',date}));assert.equal(r.status,500);assert.ok(!(await r.text()).includes('credenciales'))
})
test('repositorio: utiliza huella de servidor, persiste y recupera la misma solicitud',async()=>{
 const calls=[],p={date,status:'REVIEWED',note:'Control',key:'a'.repeat(64),expectedVersion:0,requestId:crypto.randomUUID()}
 const repo=createDailyControlRepository(async(a,b)=>{calls.push([a,b]);return a==='request.status'?{found:false}:packet()})
 const loaded=await repo.load(date);assert.equal(loaded.day.key,p.key)
 await repo.save(p);await repo.recover(p)
 const saves=calls.filter(([a])=>a==='review.save');assert.equal(saves.length,2);assert.deepEqual(saves[0][1],saves[1][1])
 assert.equal(saves[0][1].sourceKey,p.key);assert.ok(!('key' in saves[0][1]))
})
test('repositorio: recuperación confirmada recarga estado actual y no reenvía',async()=>{
 const calls=[],repo=createDailyControlRepository(async(a)=>{calls.push(a);return a==='request.status'?{found:true}:packet()})
 await repo.recover({requestId:'test',date})
 assert.deepEqual(calls,['request.status','snapshot'])
})
test('repositorio: conflicto permite conservar editor y respuesta confirmada no se reenvía',async()=>{
 const repo=createDailyControlRepository(async()=>{const e=new Error('Cambio');e.snapshot=packet();throw e})
 await assert.rejects(()=>repo.save({date}),e=>e.current.day.key==='a'.repeat(64))
 let count=0
 const replay=createDailyControlRepository(async()=>{if(++count===1)return{...packet(),replayed:true};throw new Error('Falla al recargar')})
 await assert.rejects(()=>replay.save({date}),e=>e.confirmed===true)
})

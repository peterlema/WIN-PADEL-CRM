import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createDailyControlDb,adminToken,receptionToken,barToken} from './fixtures/daily-control-db.mjs'
const native=process.env.ADM02_TEST_DATABASE_URL
const ctx=await createDailyControlDb(native)
const {db,daily,rpc,scalar,date,shiftId}=ctx
const uuid=()=>crypto.randomUUID()
const snapshot=()=>daily('snapshot',{date})
const input=(s,status='REVIEWED',note='Control administrativo de prueba')=>({date,status,note,sourceKey:s.sourceKey,expectedVersion:s.review.version,requestId:uuid()})
const counts=()=>scalar("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(m) order by id) from win_cash_movements m),'bar',(select jsonb_agg(to_jsonb(m) order by id) from win_bar_cash_movements m),'stock',(select jsonb_agg(to_jsonb(m) order by id) from win_shop_stock_movements m),'audit',(select jsonb_agg(to_jsonb(m) order by id) from win_cash_audit m)) v")
try {
 await test('snapshot y persistencia no modifican caja, stock, auditoría operativa ni funciones compartidas',async()=>{
  const before=await counts(),s=await snapshot()
  assert.match(s.sourceKey,/^[a-f0-9]{64}$/);assert.equal(s.review.latest,null)
  const r=await daily('review.save',input(s))
  assert.equal(r.review.latest.status,'REVIEWED');assert.equal(r.review.latest.responsible,'Administración demo')
  assert.ok(r.review.latest.at);assert.equal(r.review.audit.length,1)
  assert.deepEqual(await counts(),before)
 })
 await test('revisión sobrevive entre consultas y las observaciones son obligatorias',async()=>{
  let s=await snapshot();assert.equal(s.review.latest.status,'REVIEWED')
  await assert.rejects(()=>daily('review.save',input(s,'OBSERVED','x')),/DAILY_CONTROL_REVIEW_INVALID/)
  s=await daily('review.save',input(s,'OBSERVED','Verificar comprobantes de la jornada'))
  assert.equal((await snapshot()).review.latest.status,'OBSERVED')
  const reopened=await daily('review.save',input(s,'PENDING','Reabrir para una nueva supervisión'))
  assert.equal(reopened.review.latest.status,'PENDING')
 })
 await test('identidad y fecha provienen del servidor; recepción, bar y sesión vencida no acceden',async()=>{
  for(const token of [receptionToken,barToken,'d'.repeat(64)])await assert.rejects(()=>daily('snapshot',{date},token),/NOT_AUTHORIZED|SESSION_INVALID/)
  const s=await snapshot(),p={...input(s),responsible:'Nombre falso',at:'2000-01-01'}
  const r=await daily('review.save',p)
  assert.equal(r.review.latest.responsible,'Administración demo');assert.notEqual(r.review.latest.at,p.at)
 })
 await test('RLS y EXECUTE impiden acceso directo anon/authenticated; auditoría append-only',async()=>{
  for(const role of ['anon','authenticated']){
   await db.exec('reset role;set role '+role)
   await assert.rejects(()=>scalar('select count(*) v from win_daily_control_reviews'),/permission denied/)
   await assert.rejects(()=>snapshot(),/permission denied/)
   await db.exec('reset role;set role service_role')
  }
  await assert.rejects(()=>db.exec("update win_daily_control_events set note='alterada'"),/permission denied|DAILY_CONTROL_IMMUTABLE/)
  await assert.rejects(()=>db.exec('delete from win_daily_control_requests'),/permission denied|DAILY_CONTROL_IMMUTABLE/)
 })
 await test('nuevo movimiento invalida automáticamente y conserva el historial',async()=>{
  let s=await snapshot();s=await daily('review.save',input(s))
  await rpc('ops.save',{requestId:uuid(),shiftId,type:'OTRO',date,cash:1000,category:'Otros ingresos',note:'Movimiento aislado ADM-02'},receptionToken)
  const next=await snapshot()
  assert.equal(next.review.latest.status,'PENDING');assert.equal(next.review.latest.invalidated,true)
  assert.ok(next.review.version>s.review.version)
  assert.equal(next.review.audit.at(-1).eventType,'INVALIDATED')
  assert.notEqual(next.sourceKey,s.sourceKey)
 })
 await test('guardar contra una jornada cambiada rechaza y COMMIT de invalidación permanece',async()=>{
  let s=await snapshot();s=await daily('review.save',input(s))
  await rpc('ops.save',{requestId:uuid(),shiftId,type:'OTRO',date,cash:1000,category:'Otros ingresos',note:'Segundo movimiento aislado'},receptionToken)
  const conflict=await daily('review.save',input(s))
  assert.equal(conflict.conflict,'SOURCE_CHANGED');assert.equal(conflict.review.latest.status,'PENDING')
  assert.equal((await snapshot()).review.latest.status,'PENDING')
 })
 await test('restaurar importes o notas entre consultas no revive una revisión (xmin)',async()=>{
  let s=await snapshot();s=await daily('review.save',input(s))
  const id=await scalar('select id v from win_cash_movements order by occurred_at,id limit 1')
  const old=await scalar('select note v from win_cash_movements where id=$1',[id])
  await db.query("update win_cash_movements set note='Cambio temporal de prueba' where id=$1",[id])
  await db.query('update win_cash_movements set note=$2 where id=$1',[id,old])
  const next=await snapshot();assert.notEqual(next.sourceKey,s.sourceKey);assert.equal(next.review.latest.status,'PENDING')
 })
 await test('idempotencia y recuperación no duplican revisiones; payload ajeno se rechaza',async()=>{
  const p=input(await snapshot()),first=await daily('review.save',p),again=await daily('review.save',p)
  assert.equal(again.eventId,first.eventId);assert.equal(again.replayed,true)
  const recovered=await daily('request.status',{requestId:p.requestId,payload:p})
  assert.equal(recovered.found,true);assert.equal(recovered.result.eventId,first.eventId)
  await assert.rejects(()=>daily('review.save',{...p,note:'Otro texto'}),/REQUEST_ID_REUSED/)
  await assert.rejects(()=>daily('request.status',{requestId:p.requestId,payload:{...p,note:'Otro texto'}}),/REQUEST_ID_REUSED/)
  assert.equal((await daily('request.status',{requestId:uuid(),payload:p})).found,false)
 })
 await test('versión antigua detecta revisión de otro administrador',async()=>{
  const s=await snapshot(),p=input(s)
  await daily('review.save',input(s,'OBSERVED','Control paralelo de prueba'))
  assert.equal((await daily('review.save',p)).conflict,'REVIEW_CHANGED')
 })
 await test('rechaza fechas futuras y estados inválidos',async()=>{
  await assert.rejects(()=>daily('snapshot',{date:'2999-01-01'}),/PERIOD_INVALID/)
  const s=await snapshot()
  await assert.rejects(()=>daily('review.save',input(s,'OTHER')),/DAILY_CONTROL_REVIEW_INVALID/)
 })
 await test('Bar invalida la jornada sin modificar funciones del módulo',async()=>{
  let s=await snapshot();s=await daily('review.save',input(s))
  await rpc('bar.inventory.cash.out',{requestId:uuid(),shiftId:s.sources.bar.shifts[0].id,amount:100,kind:'EXPENSE',method:'CASH',note:'Egreso de prueba ADM-02'},adminToken)
  const next=await snapshot();assert.equal(next.review.latest.status,'PENDING');assert.notEqual(next.sourceKey,s.sourceKey)
 })
 if(native)await test('PostgreSQL: solicitudes concurrentes respetan versión e idempotencia con conexiones independientes',async()=>{
  const {Client}=await import('pg'),a=new Client({connectionString:native}),b=new Client({connectionString:native})
  await a.connect();await b.connect()
  try{
   await a.query('set role service_role');await b.query('set role service_role')
   const call=(client,p)=>client.query('select win_daily_control_api($1,$2,$3::jsonb) v',[adminToken,'review.save',JSON.stringify(p)]).then(r=>r.rows[0].v)
   let s=await snapshot(),one=input(s),two=input(s)
   let results=await Promise.all([call(a,one),call(b,two)])
   assert.equal(results.filter(r=>r.confirmed).length,1);assert.equal(results.filter(r=>r.conflict==='REVIEW_CHANGED').length,1)
   s=await snapshot();one=input(s);results=await Promise.all([call(a,one),call(b,one)])
   assert.equal(results[0].eventId,results[1].eventId);assert.equal(results.filter(r=>r.replayed).length,1)
  }finally{await a.end();await b.end()}
 })
}finally{await ctx.close()}

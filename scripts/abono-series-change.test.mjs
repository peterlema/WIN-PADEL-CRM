import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'

const operations='operations/abono-series-change.sql'
const migration='migrations/20261205162838_win_abono_series_change.sql'
const read=path=>readFileSync(new URL('../supabase/'+path,import.meta.url),'utf8')
assert.equal(read(operations),read(migration))
const db=new PGlite({extensions:{btree_gist,pgcrypto}})
process.on('uncaughtException',e=>{console.error('ABONO_SERIES',e.message,e.code,e.detail??'',e.where??'');process.exit(1)})
const sql=async(query,params=[]) => (await db.query(query,params)).rows[0]?.v
const rec='b'.repeat(64),bar='c'.repeat(64),uuid=()=>crypto.randomUUID()
const call=async(fn,action,payload={},token=rec)=>{
 await db.exec('set role service_role')
 try{
  return await sql('select public.'+fn+'($1,$2,$3::jsonb) v',[token,action,JSON.stringify(payload)])
 }finally{await db.exec('reset role')}
}
const calendar=(action,payload,token)=>call('win_calendar_api',action,payload,token)
const desk=(action,payload,token)=>call('win_abono_desk_api',action,payload,token)
const day=n=>sql('select (public.win_config_today_()+$1::integer)::text v',[n])
const snapshot=()=>sql(`select jsonb_build_object(
 'payments',(select jsonb_agg(to_jsonb(t) order by id) from public.win_court_payments t),
 'allocations',(select jsonb_agg(to_jsonb(t) order by payment_id,booking_id) from public.win_calendar_allocations t),
 'prior',(select jsonb_agg(to_jsonb(t) order by booking_id) from public.win_calendar_prior_payments t),
 'cash',(select jsonb_agg(to_jsonb(t) order by id) from public.win_cash_movements t),
 'bar',(select jsonb_agg(to_jsonb(t) order by id) from public.win_bar_orders t)) v`)
const schedule=async(abono,cut,first= cut,extra={})=>({...extra,abonoId:abono.abonoId,effectiveDate:await day(cut),firstDate:await day(first),
 court:extra.court??'C3',start:extra.start??'11:00',duration:extra.duration??90})
const commit=(p,previewToken,extra={})=>desk('series.change',{...p,requestId:uuid(),previewToken,...extra})
const booking=id=>sql('select to_jsonb(b) v from public.win_court_bookings b where id=$1',[id])
const segment=id=>sql('select to_jsonb(a) v from public.win_court_abonos a where id=$1',[id])
const projection=async n=>calendar('range',{start:await day(n),end:await day(n)})
let n=0
const create=async(date,extra={},action='abono.create')=>calendar(action,{requestId:uuid(),kind:'RESERVA',date:await day(date),court:'C4',start:'10:00',duration:90,
 customerName:'Abono prueba '+(++n),phone:'115550'+String(n).padStart(4,'0'),pricePolicy:'STANDARD',...extra})

try{
 let migrationLoaded=false
 await initializeDemo(db,path=>{
  if(path===operations||path===migration)migrationLoaded=true
  return read(path)
 })
 if(!migrationLoaded)await db.exec(read(migration))
 const original=await create(7)
 const initial=(await calendar('collection.context',{})).shift.id
 await calendar('pay',{requestId:uuid(),id:original.id,shiftId:initial,cash:0,transfer:1000})
 await desk('note.add',{requestId:uuid(),abonoId:original.abonoId,text:'Nota anterior al cambio'})
 const finances=await snapshot(), originalBooking=await booking(original.id), orig=await segment(original.abonoId)
 const p=await schedule(original,14,15)
 await assert.rejects(()=>desk('series.preview',p,bar),/NOT_AUTHORIZED/)
 await assert.rejects(()=>desk('series.preview',p,'session-invalida'),/SESSION_INVALID/)
 const preview=await desk('series.preview',p)
 assert.equal(preview.canSave,true)
 assert.equal(preview.after.endsOn,null)
 assert.equal(preview.after.startsOn,await day(15))
 assert.deepEqual(await segment(original.abonoId),orig)
 await assert.rejects(()=>commit(p,'token-invalido'),/ABONO_SERIES_PREVIEW_CHANGED/)
 const request={...p,requestId:uuid(),previewToken:preview.previewToken}
 const saved=await desk('series.change',request)
 assert.deepEqual(await desk('series.change',request),saved)
 await assert.rejects(()=>desk('series.change',{...request,start:'12:00'}),/REQUEST_ID_REUSED/)
 assert.equal(saved.previousAbonoId,original.abonoId)
 assert.equal((await segment(original.abonoId)).ends_on,await day(13))
 assert.equal((await segment(saved.abonoId)).ends_on,null)
 assert.equal((await segment(saved.abonoId)).previous_abono_id,original.abonoId)
 assert.deepEqual(await booking(original.id),originalBooking)
 assert.deepEqual(await snapshot(),finances)
 assert.equal((await projection(14)).rows.some(row=>row.abonoId===original.abonoId),false)
 assert.ok((await projection(180)).rows.every(row=>row.abonoId!==original.abonoId))
 assert.ok((await projection(183)).rows.some(row=>row.abonoId===saved.abonoId&&row.court==='C3'))
 const detail=await desk('detail',{abonoId:saved.abonoId})
 assert.equal(detail.seriesHistory.length,2)
 assert.equal(detail.notes[0].text,'Nota anterior al cambio')
 assert.equal(detail.payments[0].amount,1000)
 assert.ok(detail.history.some(row=>row.action==='CALENDAR_ABONO_SERIES_CHANGE'&&row.author==='Recepción demo'))

 const paid=await create(8,{court:'C2',start:'12:00'})
 await calendar('pay',{requestId:uuid(),id:paid.id,shiftId:initial,cash:1000,transfer:0})
 const paidChange=await schedule(paid,8,8,{court:'C1'})
 const paidBefore=await snapshot()
 const blocked=await desk('series.preview',paidChange)
 assert.equal(blocked.canSave,false);assert.equal(blocked.review.source,'PAYMENT');assert.equal(blocked.review.id,paid.id)
 assert.equal(blocked.review.date,await day(8))
 await assert.rejects(()=>commit(paidChange,blocked.previewToken),/ABONO_SERIES_REVIEW/)
 assert.deepEqual(await snapshot(),paidBefore)
 assert.equal((await segment(paid.abonoId)).ends_on,null)

 const regular=await create(9,{court:'C2',start:'12:00'})
 const regularChange=await schedule(regular,9,9,{court:'C1',start:'12:30'})
 const regularPreview=await desk('series.preview',regularChange)
 assert.equal(regularPreview.canSave,true)
 assert.equal(regularPreview.affected[0].id,regular.id)
 const changed=await commit(regularChange,regularPreview.previewToken)
 const rebooked=await booking(regular.id)
 assert.equal(rebooked.source_abono_id,changed.abonoId);assert.equal(rebooked.court,'C1');assert.equal(rebooked.start_time,'12:30:00')

 const conflicting=await create(10,{court:'C4',start:'16:00'})
 const conflictChange=await schedule(conflicting,17,17,{court:'C2',start:'15:00'})
 const cleanPreview=await desk('series.preview',conflictChange)
 assert.ok(cleanPreview.canSave)
 const colliding=await create(17+7*80,{court:'C2',start:'15:00'},'create')
 await assert.rejects(()=>commit(conflictChange,cleanPreview.previewToken),error=>{
  assert.match(error.message,/ABONO_CONFLICT/)
  assert.equal(JSON.parse(error.detail).id,colliding.id)
  return true
 })
 assert.equal((await segment(conflicting.abonoId)).ends_on,null)
 const busy=await desk('series.preview',conflictChange)
 assert.equal(busy.conflict.date,await day(17+7*80));assert.equal(busy.conflict.court,'C2');assert.ok(busy.conflict.name)
 assert.equal((await desk('series.preview',{...conflictChange,start:'16:30'})).canSave,true)

 const moved=await create(18,{court:'C4',start:'09:00'})
 await sql('select public.win_calendar_move($1,$2::jsonb) v',[rec,JSON.stringify({
  requestId:uuid(),id:moved.id,scope:'occurrence',revision:moved.revision,date:await day(26),court:'C1',start:'09:30',
  from:{date:moved.date,court:moved.court,start:moved.start}
 })])
 const movedChange=await schedule(moved,25,26,{court:'C1',start:'09:30'})
 const movedConflict=await desk('series.preview',movedChange)
 assert.equal(movedConflict.review,null);assert.equal(movedConflict.conflict.id,moved.id)
 assert.equal(movedConflict.conflict.date,await day(26))
 await db.query(`insert into public.win_ops_availability (business_date,court,starts_at,ends_at,actor_id)
  values($1,'C2',public.win_courts_starts_at_($1,'12:00'),public.win_courts_starts_at_($1,'20:00'),(select account_id from public.win_pin_session($2)))`,[await day(26),rec])
 const availability=await desk('series.preview',{...movedChange,court:'C2'})
 assert.equal(availability.conflict.source,'AVAILABILITY')

 const skipped=await create(11,{court:'C4',start:'18:00'})
 await calendar('skip',{requestId:uuid(),id:skipped.id,note:'Salteo aislado'})
 const skipChange=await schedule(skipped,11,12,{court:'C2',start:'18:00'})
 const skipPreview=await desk('series.preview',skipChange)
 assert.equal(skipPreview.canSave,false)
 assert.ok(['SKIP','CANCELLED'].includes(skipPreview.review.source));assert.equal(skipPreview.review.date,await day(11))
 assert.equal((await booking(skipped.id)).status,'CANCELLED')
 const keepHistory=await schedule(skipped,18,18,{court:'C2',start:'18:00'})
 const keepPreview=await desk('series.preview',keepHistory)
 const kept=await commit(keepHistory,keepPreview.previewToken)
 const keptDetail=await desk('detail',{abonoId:kept.abonoId})
 assert.equal(keptDetail.absences[0].skip_date,await day(11))
 assert.equal(keptDetail.historicalBookings[0].id,skipped.id)

 const finite=await create(12,{court:'C4',start:'20:00'})
 const outsideEnd=await sql("select (public.win_calendar_resolve((select account_id from public.win_pin_session($1)),$2)).id v",[rec,'a:'+finite.abonoId+':'+await day(40)])
 await calendar('cancel',{requestId:uuid(),id:outsideEnd,note:'Cancelación de prueba'})
 await db.query('update public.win_court_abonos set ends_on=$2 where id=$1',[finite.abonoId,await day(33)])
 const finiteChange=await schedule(finite,19,20,{court:'C2',start:'20:00'})
 const finitePreview=await desk('series.preview',finiteChange)
 const finiteSaved=await commit(finiteChange,finitePreview.previewToken)
 assert.equal((await segment(finiteSaved.abonoId)).ends_on,await day(33))
 assert.equal((await booking(outsideEnd)).source_abono_id,finite.abonoId)

 const ending=await create(13,{court:'C4',start:'22:00'})
 const end={abonoId:ending.abonoId,effectiveDate:await day(13),mode:'END',reason:'Finalización de prueba'}
 const endPreview=await desk('series.preview',end)
 assert.ok(endPreview.canSave);assert.equal(endPreview.after.endsOn,await day(12))
 await commit(end,endPreview.previewToken)
 assert.equal((await segment(ending.abonoId)).ends_on,await day(12))
 assert.equal((await booking(ending.id)).status,'CANCELLED')
 assert.deepEqual(await snapshot(),paidBefore)
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(await sql("select has_function_privilege($1,'public.win_abono_desk_api(text,text,jsonb)','execute') v",[role]),role==='service_role')
 }
 console.log('PASS edición y baja desde fecha, series indefinidas y finitas, revalidación, historial, excepciones, anticipos intactos y permisos')
}finally{await db.close()}

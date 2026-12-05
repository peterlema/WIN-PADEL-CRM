import {test,expect} from '@playwright/test'
test('Eventos muestra final al día siguiente, guarda una serie indefinida y conserva una edición',async({page,baseURL})=>{
 const origin=new URL(baseURL).origin,errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
 await page.goto('/#/demo/calendario')
 await expect(page.getByRole('button',{name:'Crear evento',exact:true}).first()).toBeEnabled({timeout:120000})
 await page.getByLabel('Perfil de prueba',{exact:true}).selectOption('RECEPTION')
 await page.getByRole('navigation',{name:'Secciones'}).getByRole('link',{name:'Calendario',exact:true}).click()
 await page.getByRole('button',{name:'Crear evento',exact:true}).first().click()
 const dialog=page.getByRole('dialog',{name:'Eventos y Torneos'})
 const date=await page.evaluate(async()=>{const {today,addDays}=await import('/src/calendarUtils.js');return addDays(today(),7)})
 await dialog.getByLabel('Fecha',{exact:true}).fill(date)
 await dialog.getByLabel('Inicio',{exact:true}).fill('21:30')
 await dialog.getByLabel('Duración (minutos)',{exact:true}).fill('210')
 await expect(dialog.getByRole('status')).toContainText('21:30–01:00')
 await expect(dialog.getByRole('status')).toContainText('día siguiente')
 await dialog.getByLabel('Duración (minutos)',{exact:true}).fill('180')
 await expect(dialog.getByRole('status')).toContainText('21:30–00:30')
 await dialog.getByLabel('Duración (minutos)',{exact:true}).fill('210')
 await dialog.getByLabel('Organizador responsable').fill('Responsable nocturno')
 await dialog.getByLabel('C2',{exact:true}).check()
 for(const label of ['Inscripción por persona ($)','Remuneración total profesores ($)','Honorarios organizador ($)','Otros costos directos ($)'])await dialog.getByLabel(label,{exact:true}).fill('0')
 await dialog.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(dialog).not.toBeVisible()
 await page.getByRole('button',{name:'Eventos',exact:true}).click()
 await expect(dialog.getByRole('table').getByText(/21:30–01:00/).first()).toBeVisible()
 await dialog.getByRole('button',{name:'Ver edición',exact:true}).first().click()
 await expect(dialog.getByText(/21:30–01:00.*día siguiente/)).toBeVisible()
 const state=await page.evaluate(async date=>{
  const {callApi}=await import('/src/api.js'),{addDays}=await import('/src/calendarUtils.js'),{demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase()
  const next=addDays(date,1)
  return {left:(await callApi('calendar.range',{start:date,end:date})).rows.filter(r=>r.event),right:(await callApi('calendar.range',{start:next,end:next})).rows.filter(r=>r.event),counts:(await db.query('select (select count(*)::int from win_event_series) series,(select count(*)::int from win_event_editions) editions,(select count(*)::int from win_event_payments) payments')).rows[0]}
 },date)
 expect(state.counts).toEqual({series:1,editions:1,payments:0})
 expect(state.left).toHaveLength(2);expect(state.right).toHaveLength(2)
 expect(state.right.every(r=>r.continuation&&r.gridStartMinute===0&&r.businessDate===date)).toBe(true)
 expect(new Set([...state.left,...state.right].map(r=>r.seriesId)).size).toBe(1)
 expect(errors).toEqual([])
 await page.screenshot({path:test.info().outputPath('evento-overnight-detalle.png')})
})

test('la agenda nocturna ocupa ambas fechas y abre una edición única desde Día y Semana',async({page,baseURL})=>{
 const origin=new URL(baseURL).origin,errors=[]
 expect(new URL(origin).hostname).toBe('127.0.0.1')
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
 await page.goto('/#/demo/calendario?perfil=RECEPTION')
 await expect(page.getByRole('button',{name:'Crear evento',exact:true})).toBeEnabled({timeout:120000})

 const fixtures=await page.evaluate(async()=>{
  const {callApi}=await import('/src/api.js'),{today,addDays}=await import('/src/calendarUtils.js')
  const {demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase()
  await db.query("update win_settings set value=1560 where key='GRID_CLOSE_MIN'")
  const reference=addDays(today(),14)
  const sunday=addDays(reference,(7-new Date(reference+'T12:00:00Z').getUTCDay())%7)
  const yearEnd=String(Number(today().slice(0,4))+1)+'-12-31'
  const common={type:'OPEN_COURT',start:'21:30',capacity:16,organizer:'Organizador nocturno',teachers:[],price:32000,teacherPay:0,organizerPay:0,otherCosts:0,note:''}
  const invoke=(action,data)=>callApi('events.'+action,{requestId:crypto.randomUUID(),...data})
  const create=async(date,weekly,name,duration,courts)=>{
   const series=await invoke('create',{date,weekly,data:{...common,name,duration,courts}})
   const edition=await invoke('open',{seriesId:series.id,sourceDate:date})
   return {seriesId:series.id,date,next:addDays(date,1),name,duration,courts,revision:edition.revision}
  }
  const long=await create(sunday,true,'Cancha Abierta domingo nocturna',210,['C1','C2'])
  const short=await create(yearEnd,false,'Cancha Abierta despedida de año',180,['C3'])
  const enrolled=await invoke('register',{
   seriesId:long.seriesId,sourceDate:long.date,revision:long.revision,
   customerName:'Participante nocturno único',phone:'1155777311',state:'CONFIRMED',amount:32000,note:'',
  })
  const {shift}=await callApi('calendar.collection.context')
  await invoke('pay',{
   seriesId:long.seriesId,sourceDate:long.date,revision:enrolled.revision,
   registrationId:enrolled.registrations[0].id,shiftId:shift.id,cash:10000,transfer:0,
  })
  const query=db.query.bind(db)
  window.overnightOpens=[]
  db.query=(sql,params,...options)=>{
   if(sql.includes('win_events_api')&&params?.[1]==='open'){
    const payload=JSON.parse(params[2])
    window.overnightOpens.push({seriesId:payload.seriesId,sourceDate:payload.sourceDate})
   }
   return query(sql,params,...options)
  }
  return {long,short}
 })

 const financialSnapshot=()=>page.evaluate(async()=>{
  const {demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase()
  return (await db.query(`select
   (select count(*)::int from win_event_editions) editions,
   (select count(*)::int from win_event_registrations) registrations,
   (select count(*)::int from win_event_payments) payments,
   (select count(*)::int from win_event_payments p join win_cash_movements m on m.id=p.id) cash_movements`
  )).rows[0]
 })
 const before=await financialSnapshot()
 expect(before).toEqual({editions:2,registrations:1,payments:1,cash_movements:1})

 const chooseDate=async date=>{
  await page.getByLabel('Fecha',{exact:true}).fill(date)
  await expect(page.getByText('Cargando agenda…',{exact:false})).toHaveCount(0)
 }
 const grid=()=>page.getByRole('region',{name:/Grilla (diaria|semanal) de canchas/})
 const court=(date,id)=>grid().locator(`[data-move-date="${date}"][data-move-court="${id}"]`)
 const slot=(date,id,time)=>court(date,id).getByRole('button',{name:`Crear en ${id} ${date} ${time}`,exact:true})
 const card=(region,name)=>region.getByRole('button',{name:new RegExp(name)})
 const dialog=page.getByRole('dialog',{name:'Eventos y Torneos'})
 const durationShown=async (button,timeSlot)=>{
  const [eventHeight,slotHeight]=await Promise.all([button,timeSlot].map(locator=>locator.evaluate(el=>el.getBoundingClientRect().height)))
  return eventHeight/slotHeight*30
 }
 const openEdition=async(button,fixture)=>{
  await button.click()
  await expect(dialog.getByRole('heading',{name:new RegExp(fixture.name)})).toBeVisible()
  if(fixture===fixtures.long)await expect(dialog.getByRole('row').filter({hasText:'Participante nocturno único'})).toContainText('10.000')
  await dialog.getByRole('button',{name:'Editar esta edición',exact:true}).click()
  await expect(dialog.getByLabel('Fecha',{exact:true})).toHaveValue(fixture.date)
  await expect(dialog.getByLabel('Inicio',{exact:true})).toHaveValue('21:30')
  await expect(dialog.getByLabel('Duración (minutos)',{exact:true})).toHaveValue(String(fixture.duration))
  await dialog.getByRole('button',{name:'Cerrar ventana',exact:true}).click()
  await expect(dialog).toHaveCount(0)
 }

 const {long,short}=fixtures
 await chooseDate(long.date)
 for(const id of long.courts){
  const eventCard=card(court(long.date,id),long.name)
  await expect(eventCard).toContainText(/21:30–01:00.*\+1 día/)
  await expect(eventCard).toHaveAttribute('data-movable','false')
  expect(await durationShown(eventCard,slot(long.date,id,'21:30'))).toBeCloseTo(210)
  await expect(slot(long.date,id,'21:30')).toBeDisabled()
  await expect(slot(long.date,id,'00:00')).toBeDisabled()
  await expect(slot(long.date,id,'00:30')).toBeDisabled()
  await expect(slot(long.date,id,'01:00')).toBeEnabled()
 }
 await expect(slot(long.date,'C3','00:00')).toBeEnabled()
 await expect(page.getByText('1 actividad · Buenos Aires',{exact:true})).toBeVisible()
 await openEdition(card(court(long.date,'C1'),long.name),long)
 await court(long.date,'C1').getByRole('button',{name:new RegExp(long.name)}).scrollIntoViewIfNeeded()
 await page.screenshot({path:test.info().outputPath('evento-nocturno-dia-origen.png')})

 await chooseDate(long.next)
 await expect(grid().getByText('Madrugada de esta fecha',{exact:true})).toBeVisible()
 await grid().evaluate(el=>{el.scrollTop=el.scrollHeight})
 await page.getByRole('button',{name:'Ver madrugada',exact:true}).click()
 await expect.poll(()=>grid().evaluate(el=>el.scrollTop)).toBe(0)
 const band=()=>grid().locator('.m05-dawn-band')
 const dawn=(date,id)=>band().locator(`[data-dawn-date="${date}"][data-dawn-court="${id}"]`)
 const morning=card(band(),long.name)
 await expect(band().getByRole('button',{name:/^Crear en/})).toHaveCount(0)
 await expect(morning).toHaveCount(2)
 await expect(morning.first()).toContainText('Hasta 01:00')
 await expect(morning.first()).toHaveAccessibleName(/Continúa desde .*00:00–01:00/)
 await expect(morning.first()).toHaveAttribute('data-movable','false')
 expect(await durationShown(morning.first(),slot(long.next,'C1','08:00'))).toBeCloseTo(60)
 await expect(court(long.next,'C1').getByRole('button',{name:new RegExp(long.name)})).toHaveCount(0)
 await expect(slot(long.next,'C1','00:00')).toBeEnabled()
 await expect(page.getByText('1 actividad · Buenos Aires',{exact:true})).toBeVisible()
 await page.getByRole('button',{name:'Compacta',exact:true}).click()
 expect(await durationShown(morning.first(),slot(long.next,'C1','08:00'))).toBeCloseTo(60)
 await openEdition(card(dawn(long.next,'C2'),long.name),long)
 await page.getByRole('button',{name:'Normal',exact:true}).click()
 await page.screenshot({path:test.info().outputPath('evento-nocturno-dia-continuacion.png')})

 await page.getByRole('button',{name:'Semana',exact:true}).click()
 await expect(card(grid(),long.name)).toHaveCount(4)
 await expect(grid().getByText('Madrugada',{exact:true})).toBeVisible()
 await expect(slot(long.next,'C1','00:00')).toBeEnabled()
 await openEdition(card(dawn(long.next,'C2'),long.name),long)
 await page.screenshot({path:test.info().outputPath('evento-nocturno-semana-continuacion.png')})
 await page.getByRole('button',{name:'Período anterior',exact:true}).click()
 await expect(slot(long.date,'C1','00:30')).toBeDisabled()
 await openEdition(card(court(long.date,'C1'),long.name),long)

 await page.getByRole('button',{name:'Día',exact:true}).click()
 await chooseDate(short.date)
 await expect(card(court(short.date,'C3'),short.name)).toContainText(/21:30–00:30.*\+1 día/)
 await expect(slot(short.date,'C3','00:00')).toBeDisabled()
 await expect(slot(short.date,'C3','00:30')).toBeEnabled()
 await chooseDate(short.next)
 await expect(card(grid(),short.name)).toContainText('Hasta 00:30')
 await expect(card(grid(),short.name)).toHaveAccessibleName(/Continúa desde .*00:00–00:30/)
 expect(await durationShown(card(grid(),short.name),slot(short.next,'C3','08:00'))).toBeCloseTo(30)
 await openEdition(card(grid(),short.name),short)
 await page.getByRole('button',{name:'Semana',exact:true}).click()
 await expect(card(grid(),short.name).filter({hasText:'Continúa desde'})).toHaveCount(1)

 const opened=await page.evaluate(()=>window.overnightOpens)
 expect(opened).toEqual([
  {seriesId:long.seriesId,sourceDate:long.date},
  {seriesId:long.seriesId,sourceDate:long.date},
  {seriesId:long.seriesId,sourceDate:long.date},
  {seriesId:long.seriesId,sourceDate:long.date},
  {seriesId:short.seriesId,sourceDate:short.date},
 ])
 expect(await financialSnapshot()).toEqual(before)

 await page.evaluate(async()=>{
  const {demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase()
  await db.query("update win_settings set value=1470 where key='GRID_CLOSE_MIN'")
 })
 await page.getByRole('button',{name:'Día',exact:true}).click()
 await chooseDate(long.date)
 await expect(card(court(long.date,'C1'),long.name)).toBeVisible()
 expect(await durationShown(card(court(long.date,'C1'),long.name),slot(long.date,'C1','21:30'))).toBeCloseTo(210)
 await expect(slot(long.date,'C1','00:30')).toBeDisabled()
 await expect(slot(long.date,'C3','00:30')).toBeDisabled()
 await expect(slot(long.date,'C1','01:00')).toHaveCount(0)
 expect(errors).toEqual([])
})

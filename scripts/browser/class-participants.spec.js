import {test,expect} from '@playwright/test'
const date='2026-12-03'
test('avisos de alumnos por identificar en Día y Semana y recuento en el detalle',async({page})=>{
 const writes=[],errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 let ids=['one','two']
 const booking=(id,court,participants,expected=4)=>({id,kind:'CLASE',court,date,name:'Leo',displayName:'Leo',lesson:{participants:expected},participants:participants.map(id=>({id,name:id})),start:'08:00',end:'09:00',duration:60,status:'SCHEDULED',revision:1,startsAt:date+'T08:00:00-03:00',endsAt:date+'T09:00:00-03:00'})
 await page.setViewportSize({width:1280,height:800})
 await page.addInitScript(date=>{sessionStorage.setItem('win_session_token','isolated-calendar-test');sessionStorage.setItem('win_calendar_focus',JSON.stringify({date}))},date)
 await page.route('**/functions/v1/win-api',async route=>{
  const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
  const {action}=route.request().postDataJSON()
  const responses={me:{user:{id:'test',name:'Prueba',role:'RECEPTION'}},'bar.inventory.access':{allowed:false},'shop.access':{allowed:false},'calendar.range':{rows:[booking('partial','C1',ids),booking('empty','C2',[]),booking('full','C3',['a','b','c','d']),booking('single-missing','C4',['a'],2)],settings:{GRID_OPEN_MIN:420,GRID_CLOSE_MIN:1500},context:{coaches:[],prices:[]}},'calendar.collection.context':{canCollect:false,shift:null},'calendar.pending':{rows:[]},'bar.court.pending':{rows:[]}}
  if(!Object.hasOwn(responses,action))writes.push(action)
  return route.fulfill({headers,status:200,contentType:'application/json',body:JSON.stringify(responses[action]||{})})
 })
 await page.goto('/#/calendario')
 for(const mode of ['day','week']){
  if(mode==='week')await page.getByRole('button',{name:'Semana',exact:true}).click()
  const board=page.locator(`.m05-${mode}-board`)
  await expect(board.locator('.m05-class-participants.incomplete')).toHaveCount(3)
  const badge=board.getByRole('img',{name:'2 de 4 alumnos identificados · faltan 2 por identificar',exact:true})
  await expect(badge).toBeVisible()
  await expect(board.getByRole('img',{name:'0 de 4 alumnos identificados · faltan 4 por identificar',exact:true})).toBeVisible()
  await expect(board.getByRole('img',{name:'1 de 2 alumnos identificados · falta 1 por identificar',exact:true})).toBeVisible()
  const full=board.locator('[data-move-id="full"]')
  await expect(full).toHaveAccessibleName(/4 de 4 alumnos identificados/)
  await expect(full.locator('.m05-class-participants')).toHaveCount(0)
  for(const card of await board.locator('.m05-booking.CLASE').all()){
   await expect(card.locator('.m05-booking-meta')).toContainText('08:00–09:00')
   await expect(card.locator('.m05-booking-meta')).toContainText('Programada')
   const fit=await card.evaluate(el=>({horizontal:el.scrollWidth<=el.clientWidth,vertical:el.scrollHeight<=el.clientHeight}))
   expect(fit).toEqual({horizontal:true,vertical:true})
  }
  await expect(page.getByRole('dialog')).toHaveCount(0)
  if(mode==='day'){
   await badge.click()
   const dialog=page.getByRole('dialog')
   await expect(dialog).toBeVisible()
   await dialog.getByText('Datos de la actividad',{exact:true}).click()
   await expect(dialog.getByText('2/4 identificados',{exact:true})).toBeVisible()
   await page.getByRole('button',{name:'Cerrar ventana',exact:true}).click()
   await page.screenshot({path:test.info().outputPath('class-participants-day.png'),fullPage:true})
  }
 }
 ids=['one','two','three','four']
 await page.getByRole('button',{name:'Actualizar',exact:true}).click()
 await expect(page.locator('.m05-week-board .m05-class-participants.incomplete')).toHaveCount(2)
 await expect(page.locator('.m05-week-board').getByRole('button',{name:/4 de 4 alumnos identificados/})).toHaveCount(2)
 expect(writes).toEqual([])
 expect(errors).toEqual([])
})

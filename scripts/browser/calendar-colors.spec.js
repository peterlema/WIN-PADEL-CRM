import {test,expect} from '@playwright/test'
const date='2026-12-01'
const rows=[
 {id:'paid',kind:'RESERVA',court:'C4',name:'Reserva pagada',paymentStatus:'PAID',paid:90000,balance:0},
 {id:'partial',kind:'RESERVA',court:'C3',name:'Reserva parcial',paymentStatus:'PARTIAL',paid:30000,balance:60000},
 {id:'pending',kind:'ABONO',court:'C2',name:'Abono pendiente',paymentStatus:'PENDING',paid:0,balance:90000},
 {id:'class',kind:'CLASE',court:'C1',name:'Clase',displayName:'Leo · clase',lesson:{participants:2},paymentStatus:'PENDING'}
].map(r=>({...r,date,start:'09:00',end:'10:30',duration:90,status:'SCHEDULED',price:90000,revision:1,startsAt:date+'T09:00:00-03:00',endsAt:date+'T10:30:00-03:00'}))
test('paleta y cobros en Día/Semana/Abonos, sin escrituras ni cobros atribuidos a clases',async({page})=>{
 const writes=[],errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.addInitScript(date=>{sessionStorage.setItem('win_session_token','isolated-calendar-test');sessionStorage.setItem('win_calendar_focus',JSON.stringify({date}))},date)
 await page.route('**/functions/v1/win-api',async route=>{
  const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
  const {action}=route.request().postDataJSON()
  const responses={me:{user:{id:'test',name:'Prueba',role:'RECEPTION'}},'bar.inventory.access':{allowed:false},'shop.access':{allowed:false},'calendar.range':{rows,settings:{GRID_OPEN_MIN:480,GRID_CLOSE_MIN:1500},context:{coaches:[],prices:[]}},'calendar.abonoDesk.list':{rows:[{id:'pending-series',weekday:2,court:'C2',start:'09:00',duration:90,name:'Abono pendiente',phone:'',status:'ACTIVE',nextDate:'2026-12-08',interestCount:0}]},'calendar.pending':{rows:[]},'cash.state':{shift:null},'calendar.collection.context':{canCollect:true,shift:null},'calendar.abonos':{rows:[]}}
  if(!Object.hasOwn(responses,action))writes.push(action)
  return route.fulfill({headers,status:200,contentType:'application/json',body:JSON.stringify(responses[action]||{})})
 })
 await page.goto('/#/calendario')
 const day=page.locator('.m05-day-board')
 await expect(day.locator('.m05-booking')).toHaveCount(4)
 const paid=day.locator('.m05-booking.RESERVA').filter({hasText:'Reserva pagada'})
 await expect(paid).toHaveCSS('background-color','rgb(219, 234, 254)')
 await expect(paid.getByRole('img',{name:'Cobro: Pagada',exact:true})).toHaveCSS('background-color','rgb(21, 128, 61)')
 await expect(day.getByRole('img',{name:'Cobro: Parcialmente pagada',exact:true})).toHaveCSS('background-color','rgb(194, 65, 12)')
 await expect(day.getByRole('img',{name:'Cobro: Parcialmente pagada',exact:true})).toHaveAttribute('title',/Saldo: \$60\.000/)
 await expect(day.getByRole('img',{name:'Cobro: Pendiente',exact:true})).toHaveCSS('background-color','rgb(220, 38, 38)')
 await expect(day.locator('.m05-booking.ABONO')).toHaveCSS('background-color','rgb(220, 252, 231)')
 await expect(day.locator('.m05-booking.CLASE')).toHaveCSS('background-color','rgb(243, 232, 255)')
 await expect(day.locator('.m05-booking.CLASE .m05-payment-badge')).toHaveCount(0)
 await expect(day.locator('.m05-booking.CLASE')).toContainText('2 alumnos')
 await page.screenshot({path:test.info().outputPath('calendar-colors-day.png'),fullPage:true})
 await page.getByRole('button',{name:'Semana',exact:true}).click()
 const week=page.locator('.m05-week-board')
 await expect(week.locator('.m05-booking')).toHaveCount(4)
 await expect(week.getByRole('img',{name:'Cobro: Pagada',exact:true})).toHaveCount(1)
 await expect(week.getByRole('img',{name:'Cobro: Parcialmente pagada',exact:true})).toHaveCount(1)
 await expect(week.getByRole('img',{name:'Cobro: Pendiente',exact:true})).toHaveCount(1)
 await page.getByRole('button',{name:'Sólo abonos',exact:true}).click()
 await expect(page.locator('.m05-week-board')).toHaveCount(0)
 await page.getByRole('tab',{name:'Martes',exact:true}).click()
 await expect(page.locator('.abono-sheet tbody tr')).toHaveCount(1)
 await expect(page.locator('.abono-sheet')).toContainText('Abono pendiente')
 expect(writes).toEqual([])
 expect(errors).toEqual([])
})

import {test,expect} from '@playwright/test'
const date='2026-12-01'
const rows=[
 {id:'paid',kind:'RESERVA',court:'C4',name:'Reserva pagada',paymentStatus:'PAID',paid:90000,balance:0},
 {id:'partial',kind:'RESERVA',court:'C3',name:'Reserva parcial',paymentStatus:'PARTIAL',paid:30000,balance:60000},
 {id:'pending',kind:'ABONO',court:'C2',name:'Abono pendiente',paymentStatus:'PENDING',paid:0,balance:90000},
 {id:'class',kind:'CLASE',court:'C1',name:'Clase',teacherId:'leo',lesson:{participants:2},paymentStatus:'PENDING'},
 {id:'match',kind:'CLASE',court:'C1',name:'Clase-partido',teacherId:'leo',lesson:{participants:4,classKind:'PARTIDO'},start:'10:30',end:'12:00'},
 {id:'event',kind:'EVENTO',court:'C2',name:'Encuentro',start:'10:30',end:'12:00'},
 {id:'block',kind:'BLOQUEO',court:'C3',name:'Mantenimiento',start:'10:30',end:'12:00'},
].map(r=>{
 const {start='09:00',end='10:30'}=r
 return {...r,date,start,end,duration:90,status:'SCHEDULED',price:90000,revision:1,startsAt:date+'T'+start+':00-03:00',endsAt:date+'T'+end+':00-03:00'}
})

function contrast(foreground,background){
 const luminance=color=>color.match(/\d+/g).slice(0,3).map(Number).reduce((sum,value,index)=>{
  const channel=value/255
  const linear=channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4
  return sum+linear*[.2126,.7152,.0722][index]
 },0)
 const [bright,dark]=[luminance(foreground),luminance(background)].sort((a,b)=>b-a)
 return (bright+.05)/(dark+.05)
}

async function readGrid(page){
 return page.locator('.m05-day-scroll').evaluate(grid=>{
  const view=grid.getBoundingClientRect()
  const header=grid.querySelector('.m05-day-head').getBoundingClientRect()
  const slots=grid.querySelectorAll('.m05-time-column>span')
  const slotHeight=slots[1].getBoundingClientRect().top-slots[0].getBoundingClientRect().top
  const courtCount=[...grid.querySelectorAll('.m05-court-column')].filter(column=>{
   const bounds=column.getBoundingClientRect()
   return bounds.left>=view.left && bounds.right<=view.right
  }).length
  const minutes=Math.floor((Math.min(view.bottom,window.innerHeight)-header.bottom)/slotHeight*30)
  return {courtCount,minutes,top:view.top,headerTop:header.top,overflows:grid.scrollWidth>grid.clientWidth}
 })
}
test('paleta y cobros en Día/Semana/Abonos, sin escrituras ni cobros atribuidos a clases',async({page})=>{
 const writes=[],errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.addInitScript(date=>{sessionStorage.setItem('win_session_token','isolated-calendar-test');sessionStorage.setItem('win_calendar_focus',JSON.stringify({date}))},date)
 await page.route('**/functions/v1/win-api',async route=>{
  const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
  const {action}=route.request().postDataJSON()
  const responses={me:{user:{id:'test',name:'Prueba',role:'RECEPTION'}},'bar.inventory.access':{allowed:false},'shop.access':{allowed:false},'calendar.range':{rows,settings:{GRID_OPEN_MIN:480,GRID_CLOSE_MIN:1500},context:{coaches:[{id:'leo',name:'Leo',active:true}],prices:[]}},'calendar.abonoDesk.list':{rows:[{id:'pending-series',weekday:2,court:'C2',start:'09:00',duration:90,name:'Abono pendiente',phone:'',status:'ACTIVE',nextDate:'2026-12-08',interestCount:0}]},'calendar.pending':{rows:[]},'cash.state':{shift:null},'calendar.collection.context':{canCollect:true,shift:null},'calendar.abonos':{rows:[]}}
  if(!Object.hasOwn(responses,action))writes.push(action)
  return route.fulfill({headers,status:200,contentType:'application/json',body:JSON.stringify(responses[action]||{})})
 })
 await page.goto('/#/calendario')
 const day=page.locator('.m05-day-board')
 await expect(day.locator('.m05-booking')).toHaveCount(rows.length)
 const paid=day.locator('.m05-booking.RESERVA').filter({hasText:'Reserva pagada'})
 await expect(paid).toHaveCSS('background-color','rgb(219, 234, 254)')
 await expect(paid.getByRole('img',{name:'Cobro: Pagada',exact:true})).toHaveCSS('background-color','rgb(21, 128, 61)')
 await expect(day.getByRole('img',{name:'Cobro: Parcialmente pagada',exact:true})).toHaveCSS('background-color','rgb(194, 65, 12)')
 await expect(day.getByRole('img',{name:'Cobro: Parcialmente pagada',exact:true})).toHaveAttribute('title',/Saldo: \$60\.000/)
 await expect(day.getByRole('img',{name:'Cobro: Pendiente',exact:true})).toHaveCSS('background-color','rgb(220, 38, 38)')
 await expect(day.locator('.m05-booking.ABONO')).toHaveCSS('background-color','rgb(220, 252, 231)')
 const traditional=day.locator('.m05-booking.CLASE:not(.CLASE-PARTIDO)')
 const match=day.locator('.m05-booking.CLASE-PARTIDO')
 await expect(traditional).toHaveCSS('background-color','rgb(243, 232, 255)')
 await expect(match.getByText('Partido',{exact:true})).toBeVisible()
 await expect(match).toHaveAccessibleName(/Clase-partido Leo.*10:30–12:00.*Programada/)
 await expect(day.locator('.m05-booking.CLASE .m05-payment-badge')).toHaveCount(0)
 const palette=await day.locator('.m05-booking').evaluateAll(cards=>cards.map(card=>({
  bg:getComputedStyle(card).backgroundColor,
  fg:getComputedStyle(card.querySelector('strong')).color,
 })))
 expect(new Set(palette.map(({bg})=>bg)).size).toBe(6)
 for(const {fg,bg} of palette)expect(contrast(fg,bg)).toBeGreaterThanOrEqual(4.5)
 await page.screenshot({path:test.info().outputPath('calendar-colors-day.png'),fullPage:true})
 for(const [width,height] of [[1280,800],[1440,900],[1470,956]]){
  await page.setViewportSize({width,height})
  const normal=page.getByRole('button',{name:'Normal',exact:true})
  const compact=page.getByRole('button',{name:'Compacta',exact:true})
  await normal.click()
  const grid=page.locator('.m05-day-scroll')
  await grid.evaluate(el=>{el.scrollTop=0})
  const normalLayout=await readGrid(page)
  expect(normalLayout.courtCount).toBe(4)
  expect(normalLayout.overflows).toBe(false)
  await compact.click()
  const compactLayout=await readGrid(page)
  expect(compactLayout.courtCount).toBe(4)
  expect(compactLayout.minutes).toBeGreaterThan(normalLayout.minutes)
  expect(compactLayout.overflows).toBe(false)
  await grid.evaluate(el=>{el.scrollTop=240})
  expect((await readGrid(page)).headerTop).toBeCloseTo(compactLayout.headerTop,0)
  await grid.evaluate(el=>{el.scrollTop=0})
  await page.getByRole('button',{name:'Pantalla completa',exact:true}).click()
  const exit=page.getByRole('button',{name:'Salir de pantalla completa',exact:true})
  await expect(exit).toBeVisible()
  await expect.poll(async()=>(await readGrid(page)).top).toBeLessThan(compactLayout.top)
  await exit.click()
  await expect(page.getByRole('button',{name:'Pantalla completa',exact:true})).toBeVisible()
 }
 await page.getByRole('button',{name:'Semana',exact:true}).click()
 const week=page.locator('.m05-week-board')
 await expect(week.locator('.m05-booking')).toHaveCount(rows.length)
 await expect(week.locator('.m05-booking.CLASE-PARTIDO').getByText('Partido',{exact:true})).toBeVisible()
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

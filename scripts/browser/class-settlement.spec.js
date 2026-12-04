import {test,expect} from '@playwright/test'
const date='2026-12-03'
test('rendición visible en Día, Semana y detalle; refresco no conserva una marca rendida desactualizada',async({page})=>{
 let state='SETTLED',fail=false;const writes=[],historyCalls=[]
 const booking=(id,start)=>({id,kind:'CLASE',court:'C1',date,name:'Pablo Corsiglia',displayName:'Pablo Corsiglia',teacherId:'teacher',lesson:{participants:2,classKind:'TRADICIONAL'},participants:[],start,end:start==='09:00'?'10:00':'11:00',duration:60,status:'PERFORMED',paymentStatus:'PENDING',revision:1,startsAt:date+'T'+start+':00-03:00',endsAt:date+'T11:00:00-03:00',economics:{gross:70000,teacherPay:35000,winNet:35000},payments:[]})
 const rows=[booking('one','09:00'),booking('two','10:00')]
 await page.addInitScript(date=>{sessionStorage.setItem('win_session_token','isolated-calendar-test');sessionStorage.setItem('win_calendar_focus',JSON.stringify({date}))},date)
 await page.route('**/functions/v1/win-api',async route=>{
  const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
  const p=route.request().postDataJSON(),{action}=p
  if(action==='ops.teacher.history'){
   historyCalls.push(p)
   if(fail)return route.fulfill({status:503,headers,contentType:'application/json',body:JSON.stringify({error:'Consulta no disponible'})})
   const allocated=state==='SETTLED'?70000:1000
   return route.fulfill({headers,contentType:'application/json',body:JSON.stringify({classes:rows.map(b=>({bookingId:b.id,date})),receipts:[{activityDate:date,allocated}],balance:{teacherId:'teacher',days:state==='SETTLED'?[]:[{date,due:70000,allocated,pending:69000}]}})})
  }
  const responses={me:{user:{id:'test',name:'Prueba',role:'RECEPTION'}},'bar.inventory.access':{allowed:false},'shop.access':{allowed:false},'calendar.range':{rows,settings:{GRID_OPEN_MIN:420,GRID_CLOSE_MIN:1500},context:{coaches:[],prices:[]}},'calendar.collection.context':{canCollect:false,shift:null},'calendar.pending':{rows:[]},'bar.court.pending':{rows:[]},'calendar.detail':rows.find(b=>b.id===p.id)}
  if(!Object.hasOwn(responses,action))writes.push(action)
  return route.fulfill({headers,status:200,contentType:'application/json',body:JSON.stringify(responses[action]||{})})
 })
 await page.goto('/#/calendario')
 const day=page.locator('.m05-day-board')
 await expect(day.getByRole('img',{name:'Rendición del profesor: Rendida',exact:true})).toHaveCount(2)
 expect(historyCalls).toHaveLength(1)
 const badge=day.locator('.m05-class-settlement').first()
 expect(await badge.evaluate(el=>el.offsetWidth>0&&el.offsetHeight>0&&el.closest('.m05-booking').scrollHeight<=el.closest('.m05-booking').clientHeight+2)).toBe(true)
 await day.locator('.m05-booking').first().click()
 await expect(page.getByRole('dialog').getByRole('img',{name:'Rendición del profesor: Rendida',exact:true})).toBeVisible()
 await page.keyboard.press('Escape')
 await page.getByRole('button',{name:'Semana',exact:true}).click()
 const week=page.locator('.m05-week-board')
 await expect(week.getByRole('img',{name:'Rendición del profesor: Rendida',exact:true})).toHaveCount(2)
 state='PARTIAL';await page.getByRole('button',{name:'Actualizar',exact:true}).click()
 await expect(week.getByRole('img',{name:'Rendición del profesor: Rendición parcial',exact:true})).toHaveCount(2)
 await expect(week.locator('.m05-class-settlement.SETTLED')).toHaveCount(0)
 fail=true;await page.getByRole('button',{name:'Actualizar',exact:true}).click()
 await expect(week.getByRole('img',{name:'Rendición del profesor: Rendición sin verificar',exact:true})).toHaveCount(2)
 expect(writes).toEqual([])
})

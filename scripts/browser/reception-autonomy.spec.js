import {test,expect} from '@playwright/test'
test('Recepción reserva con precio acordado y corrige actividad realizada sin aprobación',async({page})=>{
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:5188'?route.continue():route.abort())
 await page.goto('/#/demo/calendario')
 await expect(page.getByRole('button',{name:'Crear reserva',exact:true})).toBeEnabled({timeout:120000})
 await page.getByLabel('Perfil de prueba',{exact:true}).selectOption('RECEPTION')
 await page.getByRole('navigation',{name:'Secciones'}).getByRole('link',{name:'Calendario',exact:true}).click()
 await page.getByRole('button',{name:'Crear reserva',exact:true}).click()
 let form=page.getByRole('dialog')
 await form.getByLabel('Nombre completo',{exact:true}).fill('Cliente autonomía')
 await form.getByLabel('Teléfono',{exact:true}).fill('1155588890')
 await form.getByLabel('Usar precio acordado',{exact:true}).check()
 await form.getByLabel('Precio acordado ($)',{exact:true}).fill('80.000')
 await form.getByRole('button',{name:'Crear reserva',exact:true}).click()
 await expect(page.getByRole('dialog')).toHaveCount(0)
 const fixture=await page.evaluate(async()=>{
  const {callApi}=await import('/src/api.js'),{today,addDays}=await import('/src/calendarUtils.js')
  const date=addDays(today(),-2)
  let b=await callApi('calendar.create',{requestId:crypto.randomUUID(),kind:'RESERVA',date,start:'10:00',duration:90,court:'C3',customerName:'Actividad realizada',phone:'1155588891',pricePolicy:'STANDARD'})
  b=await callApi('calendar.confirm',{requestId:crypto.randomUUID(),id:b.id})
  return {date,id:b.id}
 })
 await page.getByLabel('Fecha',{exact:true}).fill(fixture.date)
 await page.getByRole('button',{name:/Actividad realizada.*10:00–11:30 · C3/}).click()
 await page.getByRole('button',{name:'Editar actividad',exact:true}).click()
 form=page.getByRole('dialog',{name:'Editar actividad',exact:true})
 await form.getByRole('button',{name:'Cancha 2',exact:true}).click()
 await form.getByRole('combobox',{name:'Inicio: horas',exact:true}).selectOption('11')
 await form.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(form).toHaveCount(0)
 await expect(page.getByRole('button',{name:/Actividad realizada.*11:00–12:30 · C2/})).toBeVisible()
 const result=await page.evaluate(async({date,id})=>{
  const {callApi}=await import('/src/api.js')
  const rows=(await callApi('calendar.range',{start:date,end:date})).rows
  return {b:rows.find(r=>r.id===id),audit:(await callApi('calendar.audit',{id})).rows}
 },fixture)
 expect(result.b.status).toBe('PERFORMED')
 expect(result.audit.some(a=>a.action==='CALENDAR_UPDATE'&&a.author==='Recepción demo'&&a.detail.before&&a.detail.after)).toBe(true)
 expect(errors).toEqual([])
 await page.screenshot({path:test.info().outputPath('recepcion-autonoma.png'),fullPage:true})
})

import {test,expect} from '@playwright/test'

test('Recepción revisa una reserva superpuesta y conserva o descarta su borrador',async({page,baseURL})=>{
 const origin=new URL(baseURL).origin
 expect(new URL(origin).hostname).toBe('127.0.0.1')
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
 await page.goto('/#/demo/calendario')
 await expect(page.getByRole('button',{name:'Crear reserva',exact:true})).toBeEnabled({timeout:120000})
 const date=await page.evaluate(async()=>{
  const {callApi}=await import('/src/api.js')
  const {today,addDays}=await import('/src/calendarUtils.js')
  const date=addDays(today(),55)
  await callApi('calendar.create',{requestId:crypto.randomUUID(),kind:'RESERVA',date,court:'C4',start:'08:00',duration:90,customerName:'Titular del turno ocupado',phone:'11 5555 9020',pricePolicy:'STANDARD',note:'Actividad existente para revisar'})
  return date
 })
 await page.getByLabel('Perfil de prueba',{exact:true}).selectOption('RECEPTION')
 await page.getByRole('navigation',{name:'Secciones'}).getByRole('link',{name:'Calendario',exact:true}).click()
 await page.getByLabel('Fecha',{exact:true}).fill(date)
 await page.getByRole('button',{name:'Crear reserva',exact:true}).click()
 const editor=page.getByRole('dialog')
 await editor.getByLabel('Nombre completo',{exact:true}).fill('Nueva reserva de prueba')
 await editor.getByLabel('Teléfono',{exact:true}).fill('11 5555 9021')
 await editor.getByRole('textbox',{name:'Observaciones',exact:true}).fill('Conservar hasta corregir')
 await editor.getByRole('button',{name:'Crear reserva',exact:true}).click()
 await expect(editor.getByLabel('Actividad que ocupa el horario')).toContainText('Titular del turno ocupado')
 await editor.getByRole('button',{name:'Abrir actividad en conflicto',exact:true}).click()
 const review=editor.getByRole('region',{name:'Revisión de la actividad'})
 await expect(review).toContainText('Actividad existente para revisar')
 await expect(editor.getByRole('textbox',{name:'Observaciones',exact:true})).toHaveValue('Conservar hasta corregir')
 await editor.getByRole('button',{name:'Cancelar',exact:true}).click()
 await expect(editor).toHaveCount(0)

 await page.getByRole('button',{name:'Crear reserva',exact:true}).click()
 await expect(editor.getByRole('textbox',{name:'Observaciones',exact:true})).toHaveValue('')
 await editor.getByLabel('Nombre completo',{exact:true}).fill('Reserva de envío único')
 await editor.getByLabel('Teléfono',{exact:true}).fill('11 5555 9022')
 await editor.getByRole('button',{name:'Cancha 3',exact:true}).click()
 await expect(editor.getByRole('textbox',{name:'Precio base ($)',exact:true})).not.toHaveValue('')
 await editor.locator('#calendar-activity-form').evaluate(form=>{
  form.requestSubmit()
  form.requestSubmit()
 })
 await expect(editor).toHaveCount(0)
 await expect(page.getByRole('button',{name:/Reserva de envío único.*08:00–09:30 · C3/})).toHaveCount(1)
 const count=await page.evaluate(async date=>{
  const {callApi}=await import('/src/api.js')
  const {rows}=await callApi('calendar.range',{start:date,end:date})
  return rows.filter(row=>row.name==='Reserva de envío único').length
 },date)
 expect(count).toBe(1)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})

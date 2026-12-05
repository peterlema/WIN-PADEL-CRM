import {test,expect} from '@playwright/test'

test('Recepción revisa una fecha, detecta conflictos y modifica o finaliza un abono desde la ficha',async({page,baseURL})=>{
 const origin=new URL(baseURL).origin,external=[]
 expect(new URL(origin).hostname).toBe('127.0.0.1')
 await page.route('**/*',route=>{
  const requestOrigin=new URL(route.request().url()).origin
  if(requestOrigin===origin)return route.continue()
  external.push(requestOrigin)
  return route.abort()
 })
 await page.goto('/#/demo/calendario')
 await expect(page.getByRole('button',{name:'Crear reserva',exact:true})).toBeEnabled({timeout:120000})
 const fixture=await page.evaluate(async()=>{
  const {callApi}=await import('/src/api.js')
  const {demoDatabase}=await import('/src/demo/database.js')
  const {today,addDays}=await import('/src/calendarUtils.js')
  const weekday=(new Date(today()+'T12:00:00Z').getUTCDay()+6)%7+1
  const date=addDays(today(),14+(2-weekday+7)%7),conflictDate=addDays(date,7)
  const create=(kind,data)=>callApi('calendar.'+kind,{requestId:crypto.randomUUID(),kind:'RESERVA',date,court:'C2',start:'19:00',duration:90,pricePolicy:'STANDARD',...data})
  const abono=await create('abono.create',{customerName:'Titular de horario',phone:'11 5555 9010'})
  await create('create',{date:conflictDate,court:'C3',customerName:'Reserva que ocupa el turno',phone:'11 5555 9011'})
  const db=await demoDatabase(),query=db.query.bind(db)
  let failFirstDetail=true
  db.query=async(sql,params,...options)=>{
   if(failFirstDetail&&sql.includes('win_abono_desk_api')&&params?.[1]==='detail'){
    failFirstDetail=false
    throw Object.assign(new Error('ABONO_REQUIRED'),{code:'P0001'})
   }
   return query(sql,params,...options)
  }
  const snapshot=(await db.query('select (select count(*)::int from win_cash_movements) cash,(select count(*)::int from win_court_payments) payments,(select count(*)::int from win_customers) customers')).rows[0]
  return {date,conflictDate,abonoId:abono.abonoId,snapshot}
 })

 await page.getByLabel('Perfil de prueba',{exact:true}).selectOption('RECEPTION')
 await page.getByRole('navigation',{name:'Secciones'}).getByRole('link',{name:'Calendario',exact:true}).click()
 await page.getByRole('button',{name:'Sólo abonos',exact:true}).click()
 await page.getByRole('tab',{name:'Martes',exact:true}).click()
 const titular=page.getByRole('button',{name:'Titular de horario',exact:true})
 await titular.click()
 const ficha=page.getByRole('dialog',{name:'Ficha del abono',exact:true})
 await expect(ficha.getByRole('alert')).toBeVisible()
 await expect(ficha.getByText('Cargando ficha…',{exact:true})).toHaveCount(0)
 await ficha.getByRole('button',{name:'Reintentar ficha',exact:true}).click()
 await expect(ficha.getByRole('heading',{name:'Titular de horario',exact:true})).toBeVisible()
 await ficha.getByRole('button',{name:'Editar abono',exact:true}).click()
 const editor=page.getByRole('dialog',{name:'Editar abono',exact:true})
 await editor.getByRole('button',{name:'Abrir fecha para editar',exact:true}).click()
 const fecha=page.getByRole('dialog',{name:'Abono fijo · C2',exact:true})
 await expect(fecha.getByRole('button',{name:'Editar actividad',exact:true})).toBeVisible()
 await fecha.getByRole('button',{name:'Cerrar ventana',exact:true}).click()

 await titular.click()
 await ficha.getByRole('button',{name:'Editar abono',exact:true}).click()
 await editor.getByRole('button',{name:'Desde esta fecha',exact:true}).click()
 await editor.getByRole('button',{name:'Cancha 3',exact:true}).click()
 await editor.getByRole('textbox',{name:'Motivo (opcional)',exact:true}).fill('Cambio de horario de la prueba')
 await editor.getByRole('button',{name:'Verificar cambio',exact:true}).click()
 const conflict=editor.getByRole('alert').filter({hasText:'El horario se superpone'})
 await expect(conflict).toContainText('Reserva que ocupa el turno')
 await expect(conflict).toContainText('Cancha 3 · 19:00–20:30')
 await conflict.getByRole('button',{name:'Abrir actividad en conflicto',exact:true}).click()
 await expect(editor.getByRole('region',{name:'Revisión de la actividad',exact:true})).toContainText('Reserva que ocupa el turno')
 await expect(editor.getByRole('button',{name:'Guardar y cerrar',exact:true})).toHaveCount(0)
 await expect(editor.getByRole('textbox',{name:'Motivo (opcional)',exact:true})).toHaveValue('Cambio de horario de la prueba')
 await editor.getByRole('button',{name:'Cancelar cambios',exact:true}).click()
 await expect(ficha.getByText(/Martes · 19:00–20:30 · C2/)).toBeVisible()

 await ficha.getByRole('button',{name:'Editar abono',exact:true}).click()
 await editor.getByRole('button',{name:'Desde esta fecha',exact:true}).click()
 await editor.getByRole('button',{name:'Cancha 4',exact:true}).click()
 await editor.getByRole('button',{name:'Verificar cambio',exact:true}).click()
 await expect(editor.getByText('Cambio verificado. Confirmalo para guardarlo.',{exact:true})).toBeVisible()
 await expect(editor.getByRole('region',{name:'Resultado de la revisión'})).toContainText('Sin fecha de finalización')
 await editor.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(editor).toHaveCount(0)
 await expect(page.locator('.abono-sheet tbody tr')).toHaveCount(1)
 await expect(page.locator('.abono-sheet tbody tr')).toContainText('C4')

 await titular.click()
 await ficha.getByText(/^Historial de horarios/).click()
 await expect(ficha.getByText('Martes · C2 · 19:00 · 90 min',{exact:true})).toBeVisible()
 await expect(ficha.getByText('Martes · C4 · 19:00 · 90 min',{exact:true})).toBeVisible()
 await ficha.getByRole('button',{name:'Finalizar abono',exact:true}).click()
 const ending=page.getByRole('dialog',{name:'Finalizar abono',exact:true})
 await ending.getByRole('button',{name:'Verificar cambio',exact:true}).click()
 await ending.getByRole('button',{name:'Confirmar finalización',exact:true}).click()
 await expect(ending).toHaveCount(0)
 await expect(page.locator('.abono-sheet tbody tr')).toHaveCount(0)

 const result=await page.evaluate(async id=>{
  const {demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase()
  const counts=(await db.query('select (select count(*)::int from win_cash_movements) cash,(select count(*)::int from win_court_payments) payments,(select count(*)::int from win_customers) customers')).rows[0]
  const successor=(await db.query('select court,starts_on::text,ends_on::text from win_court_abonos where previous_abono_id=$1',[id])).rows[0]
  return {counts,successor}
 },fixture.abonoId)
 expect(result.counts).toEqual(fixture.snapshot)
 expect(result.successor).toMatchObject({court:'C4',starts_on:fixture.date})
 expect(result.successor.ends_on<fixture.date).toBe(true)
 expect(external).toEqual([])
})

import {test,expect} from '@playwright/test'
test.afterEach(async({page},info)=>{if(info.status!==info.expectedStatus)console.log('SAVE_CLOSE_SCREEN',await page.locator('body').ariaSnapshot())})

async function boot(page,section='calendario'){
 const origin=new URL(test.info().project.use.baseURL).origin
 expect(new URL(origin).hostname).toBe('127.0.0.1')
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
 await page.goto('/#/demo/'+section+'?perfil=ADMIN')
 await expect(page.getByLabel('Perfil de prueba',{exact:true})).toBeVisible({timeout:90000})
}
async function seed(page,kind='RESERVA'){
 return page.evaluate(async kind=>{
  const {callApi}=await import('/src/api.js'),{today,addDays}=await import('/src/calendarUtils.js')
  const date=addDays(today(),-1),ctx=await callApi('calendar.range',{start:date,end:date})
  const b=await callApi('calendar.create',{requestId:crypto.randomUUID(),kind,date,court:'C4',start:'10:00',duration:kind==='CLASE'?60:90,customerName:'Editor REC estándar',phone:'1100000000',pricePolicy:'STANDARD',...(kind==='CLASE'?{teacherId:ctx.context.coaches.find(c=>c.active).id,lesson:{participants:2,classKind:'TRADICIONAL'}}:{})})
  return {id:b.id,date,kind}
 },kind)
}
async function snapshot(page,fixture){
 return page.evaluate(async({id,date})=>{
  const {callApi}=await import('/src/api.js'),{demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase()
  return {booking:(await callApi('calendar.range',{start:date,end:date})).rows.find(b=>b.id===id),financial:(await db.query("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(m) order by id) from win_cash_movements m),'payments',(select jsonb_agg(to_jsonb(p) order by id) from win_court_payments p),'stock',(select jsonb_agg(to_jsonb(s) order by id) from win_bar_stock_movements s)) v")).rows[0].v,audit:(await db.query("select count(*)::int n from win_cash_audit where entity_id=$1",[id])).rows[0].n}
 },fixture)
}
for(const kind of ['RESERVA','CLASE'])test(kind+': guardar cierra, refresca; salir sin cambios no escribe',async({page})=>{
 await boot(page)
 const fixture=await seed(page,kind)
 await page.getByLabel('Fecha',{exact:true}).fill(fixture.date)
 const card=page.locator('.m05-booking.'+kind)
 await expect(card).toHaveCount(1)
 const before=await snapshot(page,fixture)
 await card.click()
 await page.getByRole('dialog').getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(page.getByRole('dialog')).toHaveCount(0)
 expect(await snapshot(page,fixture)).toEqual(before)
 await card.click()
 await page.getByRole('button',{name:kind==='CLASE'?'Dictada':'Jugado',exact:true}).click()
 await page.getByRole('dialog').getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(page.getByRole('dialog')).toHaveCount(0)
 await expect(card).toContainText(kind==='CLASE'?'Dictada':'Jugada')
 const after=await snapshot(page,fixture)
 expect(after.booking.status).toBe('PERFORMED')
 expect(after.financial).toEqual(before.financial)
})

test('editor: rechazo conserva datos; reintento y doble envío no duplican; cierre bloqueado durante guardado',async({page})=>{
 await boot(page)
 const fixture=await seed(page)
 await page.getByLabel('Fecha',{exact:true}).fill(fixture.date)
 await page.locator('.m05-booking.RESERVA').click()
 await page.getByRole('button',{name:'Editar actividad',exact:true}).click()
 const editor=page.getByRole('dialog')
 await editor.locator('textarea').fill('Borrador que debe sobrevivir al error')
 await page.evaluate(async()=>{
  const {demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase(),query=db.query.bind(db)
  window.standardQuery=query
  let reject=true
  db.query=async(sql,params,...rest)=>{if(params?.[1]==='update'&&reject){reject=false;throw new Error('PRUEBA_RECHAZADA')}return query(sql,params,...rest)}
 })
 await editor.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(editor.getByRole('alert').first()).toBeVisible()
 await expect(editor.locator('textarea')).toHaveValue('Borrador que debe sobrevivir al error')
 await page.evaluate(async()=>{
  const {demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase()
  window.standardSends=0
  const gate=new Promise(resolve=>{window.standardRelease=resolve})
  db.query=async(sql,params,...rest)=>{if(params?.[1]==='update'){window.standardSends++;await gate}return window.standardQuery(sql,params,...rest)}
 })
 await editor.locator('form').evaluate(form=>{form.requestSubmit();form.requestSubmit()})
 await expect(editor.getByRole('button',{name:'Cerrar ventana',exact:true})).toBeDisabled()
 await expect(editor.getByRole('button',{name:'Cancelar',exact:true})).toBeDisabled()
 await page.keyboard.press('Escape')
 await expect(editor).toBeVisible()
 expect(await page.evaluate(()=>window.standardSends)).toBe(1)
 await page.evaluate(()=>window.standardRelease())
 await expect(editor).toHaveCount(0)
 await page.locator('.m05-booking.RESERVA').click()
 await expect(page.getByRole('dialog')).toContainText('Borrador que debe sobrevivir al error')
})

test('edición: X y Cancelar descartan sólo el borrador',async({page})=>{
 await boot(page)
 const fixture=await seed(page)
 await page.getByLabel('Fecha',{exact:true}).fill(fixture.date)
 const before=await snapshot(page,fixture)
 for(const button of ['Cancelar','Cerrar ventana']){
  await page.locator('.m05-booking.RESERVA').click()
  await page.getByRole('button',{name:'Editar actividad',exact:true}).click()
  await page.getByLabel('Observaciones',{exact:true}).fill('No guardar este texto')
  await page.getByRole('dialog').getByRole('button',{name:button,exact:true}).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await snapshot(page,fixture)).toEqual(before)
 }
})

test('Recepción: guardar vuelve a Caja y cancelar otra carga no revierte el cobro confirmado',async({page})=>{
 await boot(page,'caja')
 await page.getByRole('button',{name:'+ Otros ingresos',exact:true}).click()
 const editor=page.getByRole('dialog')
 await editor.getByLabel('Efectivo recibido ($)',{exact:true}).fill('1.500')
 await editor.getByLabel('Concepto u observación',{exact:true}).fill('Ingreso de prueba estándar')
 await editor.getByRole('button',{name:'Guardar otros ingresos',exact:true}).click()
 await expect(editor).toHaveCount(0)
 await expect(page.getByRole('button',{name:/^Efectivo esperado/})).toContainText('$51.500')
 await expect(page.locator('#ops-history')).toContainText('Ingreso de prueba estándar')
 await page.getByRole('button',{name:'+ Otros ingresos',exact:true}).click()
 await editor.getByLabel('Efectivo recibido ($)',{exact:true}).fill('9.000')
 await editor.getByRole('button',{name:'Cerrar ventana',exact:true}).click()
 await expect(page.getByRole('button',{name:/^Efectivo esperado/})).toContainText('$51.500')
})

test('Bar: producto descarta con X y guarda cerrando y actualizando el catálogo',async({page})=>{
 await boot(page,'bar')
 await page.getByRole('button',{name:'Stock y precios',exact:true}).click()
 await page.getByRole('button',{name:'+ Nuevo producto',exact:true}).click()
 const editor=page.getByRole('dialog',{name:'Nuevo producto del Bar',exact:true})
 await editor.getByLabel('Nombre del producto',{exact:true}).fill('Borrador Bar descartado')
 await editor.getByRole('button',{name:'Cerrar ventana',exact:true}).click()
 await page.getByRole('button',{name:'+ Nuevo producto',exact:true}).click()
 await expect(editor.getByLabel('Nombre del producto',{exact:true})).toHaveValue('')
 await editor.getByLabel('Nombre del producto',{exact:true}).fill('Producto estándar guardado')
 await editor.getByLabel('Precio de venta ($)',{exact:true}).fill('2.000')
 await editor.getByLabel('Costo unitario ($)',{exact:true}).fill('1.000')
 await editor.getByLabel('Controlar stock',{exact:true}).uncheck()
 await editor.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(editor).toHaveCount(0)
 await page.getByLabel('Buscar en productos del bar',{exact:true}).fill('Producto estándar guardado')
 await expect(page.locator('.bar-stock-sheet')).toContainText('Producto estándar guardado')
 await page.getByRole('button',{name:'Ventas rápidas',exact:true}).click()
 await expect(page.getByRole('button',{name:/^Producto estándar guardado/})).toBeVisible()
})

test('Shop: categoría guarda y cierra; cancelar edición posterior conserva el registro',async({page})=>{
 await boot(page,'shop')
 await page.getByRole('navigation',{name:'Secciones del Shop'}).getByRole('button',{name:'Productos',exact:true}).click()
 await page.locator('summary').filter({hasText:'Categorías y subcategorías'}).click()
 await page.getByRole('button',{name:'Nueva categoría',exact:true}).click()
 const editor=page.getByRole('dialog',{name:'Categoría Shop',exact:true})
 await editor.getByLabel('Nombre de la categoría',{exact:true}).fill('Categoría estándar Shop')
 await editor.getByRole('button',{name:'Guardar y salir',exact:true}).click()
 await expect(editor).toHaveCount(0)
 await expect(page.getByRole('table',{name:/Categorías Shop/})).toContainText('Categoría estándar Shop')
 await page.getByRole('button',{name:'Nueva categoría',exact:true}).click()
 await editor.getByLabel('Nombre de la categoría',{exact:true}).fill('Categoría descartada')
 await editor.getByRole('button',{name:'Cerrar ventana',exact:true}).click()
 await expect(page.getByRole('table',{name:/Categorías Shop/})).not.toContainText('Categoría descartada')
})

test('Configuración: error conserva el formulario y el reintento cierra sin recargar la página',async({page})=>{
 await boot(page,'config')
 await page.getByRole('navigation',{name:'Secciones de configuración'}).getByRole('button',{name:'Profesores',exact:true}).click()
 await page.getByRole('button',{name:'+ Profesor',exact:true}).click()
 await page.getByLabel('Nombre',{exact:true}).fill('Profesor estándar')
 await page.evaluate(async()=>{
  const {demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase(),query=db.query.bind(db)
  let reject=true
  db.query=async(sql,params,...rest)=>{if(sql.includes('win_config_coach_save')&&reject){reject=false;throw new Error('PRUEBA_RECHAZADA')}return query(sql,params,...rest)}
 })
 await page.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(page.getByRole('alert').first()).toBeVisible()
 await expect(page.getByLabel('Nombre',{exact:true})).toHaveValue('Profesor estándar')
 await page.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(page.getByLabel('Nombre',{exact:true})).toHaveCount(0)
 await expect(page.locator('.cfg-table')).toContainText('Profesor estándar')
})

test('Clientes: error conserva ficha; guardar cierra y actualiza la lista',async({page})=>{
 await boot(page)
 await page.getByRole('button',{name:'Clientes',exact:true}).click()
 await page.getByRole('button',{name:'Agregar cliente',exact:true}).click()
 const editor=page.locator('form').filter({has:page.getByRole('heading',{name:'Nuevo cliente',exact:true})})
 await editor.getByLabel('Nombre completo',{exact:true}).fill('Cliente estándar guardado')
 await editor.getByLabel('Teléfono',{exact:true}).fill('1155550101')
 await page.evaluate(async()=>{
  const {demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase(),query=db.query.bind(db)
  let reject=true
  db.query=async(sql,params,...rest)=>{if(params?.[1]==='customer.save'&&reject){reject=false;throw new Error('PRUEBA_RECHAZADA')}return query(sql,params,...rest)}
 })
 await editor.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(editor.getByRole('alert').first()).toBeVisible()
 await expect(editor.getByLabel('Nombre completo',{exact:true})).toHaveValue('Cliente estándar guardado')
 await editor.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(editor).toHaveCount(0)
 await expect(page.locator('.m05-client-list')).toContainText('Cliente estándar guardado')
})

test('Horarios de Recepción: guardar cierra y la reapertura muestra el horario',async({page})=>{
 await boot(page)
 const more=page.getByText('Más',{exact:true})
 await more.click()
 await page.getByRole('button',{name:'Horarios de recepción',exact:true}).click()
 const editor=page.getByRole('dialog',{name:'Horarios de recepción',exact:true})
 await editor.getByRole('combobox').first().selectOption({label:'Recepción demo'})
 await editor.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
 await expect(editor).toHaveCount(0)
 await more.click()
 await page.getByRole('button',{name:'Horarios de recepción',exact:true}).click()
 await expect(editor).toContainText('09:00–17:00')
})

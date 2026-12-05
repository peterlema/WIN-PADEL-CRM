import {test,expect} from '@playwright/test'
const begin='2025-01-01',finish='2025-11-25'
const date=d=>new Date(d+'T12:00:00Z')
function report(start,end){
 const days=Math.round((date(end)-date(start))/86400000)+1,n=days>90?5000:24
 const daily=Array.from({length:Math.max(1,days)},(_,i)=>({date:new Date(+date(start)+i*86400000).toISOString().slice(0,10),collected:0,expenses:0,activityNet:0}))
 const recent=Array.from({length:n},(_,i)=>{
  const day=daily[i%daily.length],amount=i%4===3?-1250.5:2000+i
  if(amount<0)day.expenses-=amount;else day.collected+=amount
  return {id:'r-'+i,date:day.date,activity_date:day.date,category:i%2?'TIENDA':'RESERVA',kind:amount<0?'EXPENSE':'SALE',unit:i%2?'SHOP':'COURTS',method:i%3?'CASH':'TRANSFER',amount,note:'Registro de prueba '+String(i).padStart(4,'0'),user:'Prueba aislada',source:'TEST',origin_id:'source-'+i}
 })
 const operations=Array.from({length:n},(_,i)=>{
  const day=daily[i%daily.length];day.activityNet+=1500
  return {id:'o-'+i,type:i%2?'CLASE':'RESERVA',activity_date:day.date,quantity:1,start_time:'18:00',courts:[i%2?'C2':'C1'],teacher_id:i%2?'t1':null,participants:2,win_net:1500,gross:2500,teacher_pay:1000,win_pct:60,class_kind:'CLASS_2',source:'TEST',origin_id:'operation-'+i}
 })
 const next=new Date(+date(start)+86400000).toISOString().slice(0,10)
 const resources=[
  {date:start,court:'C1',start:start+'T23:30:00-03:00',end:next+'T01:00:00-03:00',type:'EVENTO'},
  {date:start,court:'C1',start:next+'T00:30:00-03:00',end:next+'T01:30:00-03:00',type:'EVENTO'},
  {date:start,court:'C3',start:start+'T19:00:00-03:00',end:start+'T19:45:00-03:00',type:'RESERVA'}
 ]
 const collected=daily.reduce((n,d)=>n+d.collected,0),expenses=daily.reduce((n,d)=>n+d.expenses,0)
 return {start,end,totals:{collected,expenses,result:collected-expenses,activityNet:n*1500,withdrawals:0,entries:n},daily,recent,operations,
  coverage:{start:begin,end:finish},
  categories:[{unit:'COURTS',category:'RESERVA',kind:'SALE',count:n/2,collected,expenses:0}],methods:[{method:'CASH',collected,expenses}],
  activity:[{type:'CLASE',count:n/2,net:n*750,hours:n/2},{type:'RESERVA',count:n/2,net:n*750,hours:n/2}],
  academy:[{id:'t1',name:'Profesor de prueba',classes:n/2,individual:0,double:n/2,triple:0,four:0,average:2,gross:n*1250,remuneration:n*500,net:n*750,received:0,balance:{balance:0,credit:0,days:[]}}],
  academyDaily:daily.map(d=>({...d,teacher_id:'t1',activitynet:d.activityNet/2})),resources,events:[],occupancy:{occupiedHours:2.75,capacityHours:null,missingCourtDays:4,physicalPercent:null,netPerHour:5000},corrections:[],controls:[],shifts:[],historicalShifts:[],audit:[]}
}
async function setup(page,{comparisonFailure=false}={}){
 const requests=[]
 await page.addInitScript(()=>sessionStorage.setItem('win_session_token','isolated-admin-report-test'))
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort())
 await page.route('**/functions/v1/win-api',async route=>{
  const req=route.request(),headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
  const reply=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)})
  if(req.method()==='OPTIONS')return reply({})
  const p=req.postDataJSON();requests.push(p)
  if(p.action==='ops.admin'){
   if(comparisonFailure&&p.start==='2025-12-01')return reply({error:'Comparación de prueba no disponible'},500)
   return reply(report(p.start,p.end))
  }
  if(p.action==='bar.inventory.finance.snapshot')return reply({summary:{
   sales:29754,collected:25120,cogs:7432,grossMargin:11029,expenses:699,withdrawals:234,supplierPayments:7610,
   unknownCostUnits:4,estimatedCostUnits:0,pending:771
  },products:[{name:'Producto de prueba',units:2,revenue:25120,cost:7432,unknown_units:0,estimated_units:0}]})
  if(p.action==='ops.export')return reply({rows:[{business_date:p.start,activity_date:p.start,occurred_at:p.start+'T12:00:00Z',operation_type:'RESERVA',business_unit:'COURTS',kind:'SALE',payment_method:'CASH',amount_signed:1500.5,note:'=FORMULA',author:'Prueba',source:'TEST',origin_id:'source-0'}]})
  if(p.action==='shop.cash')return reply({sales:[{created_at:p.start+'T15:00:00Z',items:[
   {label:'Paleta de prueba',sku_snapshot:'SKU-1',category_snapshot:'Equipamiento',quantity:2,unit_price:15000,unit_cost:9000,amount:30000}
  ]}]})
  if(p.action==='bar.employee.report')return reply({enabled:false,sales:[{audience:'PUBLIC',orders:1,public_total:2000,discounts:0,final_total:2000}],accounts:[]})
  if(p.action==='me')return reply({user:{id:'admin',name:'Prueba aislada',role:'ADMIN'}})
  if(p.action==='shop.access')return reply({allowed:true})
  if(p.action==='bar.inventory.access')return reply({allowed:true})
  return reply({error:'Acción no autorizada en prueba de presentación'},403)
 })
 await page.goto('/#/admin')
 await expect(page.getByRole('heading',{name:'Administración',exact:true})).toBeVisible()
 await expect(page.getByText('Consultando registros…')).toHaveCount(0)
 return requests
}
test('MacBook: orden, búsqueda, páginas, columnas, detalle y filtros conservados sin consultas nuevas',async({page})=>{
 const requests=await setup(page)
 await page.getByRole('button',{name:'Finanzas',exact:true}).click()
 // Find the table by its visible tools caption, independently of the fold heading.
 const grid=page.locator('.admin-data-table').filter({hasText:'Movimientos financieros'}).last()
 await expect(grid.locator('tbody tr')).toHaveCount(10)
 const dimensions=await grid.locator('.admin-table-wrap').evaluate(el=>({scroll:el.scrollWidth,width:el.clientWidth}))
 expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width+2)
 expect(await grid.locator('th').first().evaluate(el=>getComputedStyle(el).position)).toBe('sticky')
 await grid.getByRole('button',{name:'Siguiente',exact:true}).click()
 await expect(grid.getByText('Pág. 2 / 3')).toBeVisible()
 await grid.getByRole('button',{name:/^Importe/}).click()
 await expect(grid.locator('th[aria-sort=ascending]')).toContainText('Importe')
 await grid.getByRole('searchbox').fill('Registro de prueba 0023')
 await expect(grid.locator('tbody tr')).toHaveCount(1)
 await grid.getByRole('button',{name:/^Ver detalle/}).click()
 await expect(page.getByRole('dialog')).toContainText('Registro de prueba 0023')
 await page.getByRole('button',{name:'Cerrar detalle'}).click()
 await grid.getByText(/Columnas \(/).click()
 await grid.getByRole('checkbox',{name:'Autor',exact:true}).uncheck()
 await grid.getByText(/Columnas \(/).click()
 const calls=requests.filter(r=>r.action==='ops.admin').length
 await page.getByRole('button',{name:'Actividad',exact:true}).click()
 await page.getByRole('button',{name:'Finanzas',exact:true}).click()
 await expect(grid.getByRole('searchbox')).toHaveValue('Registro de prueba 0023')
 expect(requests.filter(r=>r.action==='ops.admin').length).toBe(calls)
 await grid.getByRole('searchbox').fill('')
 await page.getByLabel('Categoría',{exact:true}).selectOption('RESERVA')
 await page.getByLabel('Unidad de negocio').selectOption('COURTS')
 await page.getByLabel('Medio de pago').selectOption('TRANSFER')
 await expect(grid.getByText('4 / 4 filas')).toBeVisible()
 const overflow=await page.evaluate(()=>({width:innerWidth,document:document.documentElement.scrollWidth}))
 expect(overflow.document).toBeLessThanOrEqual(overflow.width+2)
 await page.screenshot({path:test.info().outputPath('admin-macbook.png'),fullPage:true})
 expect(requests.every(r=>['me','shop.access','bar.inventory.access','ops.admin','bar.inventory.finance.snapshot'].includes(r.action))).toBe(true)
})
test('período operativo completo: totales estables al buscar/paginar, vistas y selección de una barra',async({page})=>{
 await setup(page)
 await expect(page.getByRole('button',{name:'Histórico importado',exact:true})).toHaveCount(0)
 await page.getByRole('button',{name:'Personalizado',exact:true}).click()
 await page.getByLabel('Desde',{exact:true}).fill(begin)
 await page.getByLabel('Hasta',{exact:true}).fill(finish)
 const grid=page.locator('.admin-data-table').filter({hasText:'Ingresos por jornada'}).last()
 await expect(grid.getByText(/Total período/)).toBeVisible()
 await expect(grid.getByRole('button',{name:'Siguiente',exact:true})).toBeEnabled()
 const totals=await grid.locator('tfoot').innerText()
 const dimensions=await grid.locator('.admin-table-wrap').evaluate(el=>({scroll:el.scrollWidth,width:el.clientWidth}))
 expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width+2)
 await grid.getByRole('button',{name:'Siguiente',exact:true}).click()
 expect(await grid.locator('tfoot').innerText()).toBe(totals)
 await grid.getByRole('searchbox').fill('01/01/2025')
 expect(await grid.locator('tfoot').innerText()).toBe(totals)
 const views=page.locator('.admin-report-views').first()
 await views.getByRole('button',{name:'Tabla',exact:true}).click()
 await expect(views.locator('svg')).toHaveCount(0)
 await views.getByRole('button',{name:'Gráfico',exact:true}).click()
 await expect(views.locator('table')).toHaveCount(0)
 await views.getByRole('button',{name:'Ambos',exact:true}).click()
 const chart=views.locator('[role=group][aria-label="Ingresos diarios"]')
 const bar=chart.getByRole('button').first()
 await bar.hover()
 await expect(views.getByRole('tooltip')).toContainText('$')
 await bar.click()
 await expect(page.getByRole('button',{name:'Personalizado',exact:true})).toHaveAttribute('aria-pressed','true')
 await expect(page.getByRole('button',{name:'Finanzas',exact:true})).toHaveClass(/active/)
 await expect(page.getByLabel('Desde',{exact:true})).toHaveValue('2025-01-01')
 await expect(page.getByLabel('Hasta',{exact:true})).toHaveValue('2025-01-31')
})
test('actividad: filtros combinados y CSV Excel completo preservado',async({page})=>{
 await setup(page)
 await page.getByRole('button',{name:'Actividad',exact:true}).click()
 await page.getByLabel('Categoría',{exact:true}).selectOption('CLASE')
 await page.getByLabel('Cancha',{exact:true}).selectOption('C2')
 await page.getByLabel('Profesor',{exact:true}).selectOption('t1')
 const detail=page.locator('.admin-data-table').filter({hasText:'Detalle de actividad'}).last()
 await expect(detail.getByText('12 / 12 filas')).toBeVisible()
 await page.getByRole('button',{name:'Finanzas',exact:true}).click()
 const downloadPromise=page.waitForEvent('download')
 await page.getByRole('button',{name:'Exportar período completo (CSV Excel)',exact:true}).click()
 const download=await downloadPromise
 expect(download.suggestedFilename()).toMatch(/^WIN_.*\.csv$/)
 const {readFile}=await import('node:fs/promises')
 const csv=await readFile(await download.path(),'utf8')
 expect(csv.charCodeAt(0)).toBe(0xfeff)
 expect(csv).toContain(';1500,5;')
 expect(csv).toContain("'=FORMULA")
 expect(csv).toContain('\r\n')
})

test('Bar en Administración reutiliza la tabla y evita consultar otra vez al cambiar de pestaña',async({page})=>{
 const requests=await setup(page)
 await page.getByRole('button',{name:'Bar · empleados',exact:true}).click()
 const grid=page.locator('.admin-data-table').filter({hasText:'Ventas Bar: público y empleados'})
 await expect(grid.locator('tbody tr')).toHaveCount(2)
 await expect(grid).toContainText('$2.000')
 await page.getByRole('button',{name:'Finanzas',exact:true}).click()
 await page.getByRole('button',{name:'Bar · empleados',exact:true}).click()
 await expect(grid.locator('tbody tr')).toHaveCount(2)
 expect(requests.filter(r=>r.action==='bar.employee.report').length).toBe(1)
 expect(requests.every(r=>['me','shop.access','bar.inventory.access','ops.admin','bar.inventory.finance.snapshot','bar.employee.report'].includes(r.action))).toBe(true)
})


test('dirección: unidades, costos separados, comparación y XLSX numérico',async({page})=>{
 const calls=await setup(page)
 const nav=page.getByRole('navigation',{name:'Secciones de Administración'})
 const summary=page.getByRole('region',{name:'Resumen general',exact:true})
 await expect(summary.getByText('$7.610',{exact:true})).toBeVisible()
 await expect(summary.getByText('$7.432',{exact:true})).toBeVisible()
 await page.screenshot({path:test.info().outputPath('direccion-1280.png')})
 await page.getByLabel('Indicador',{exact:true}).selectOption('net')
 const chart=page.getByRole('list',{name:'Comparación por unidad · Neto por actividad'})
 await expect(chart.getByRole('button',{name:'Reservas y abonos'})).toBeVisible()
 await chart.getByRole('button',{name:'Reservas y abonos'}).click()
 await expect(page.getByRole('region',{name:'Actividad por tipo de reserva'})).toBeVisible()
 await page.getByRole('button',{name:'Ver movimientos en Finanzas'}).click()
 await expect(page.getByLabel('Unidad de negocio')).toHaveValue('COURTS')
 await nav.getByRole('button',{name:'Bar',exact:true}).click()
 const bar=page.getByRole('region',{name:'Bar',exact:true})
 await expect(bar.getByText('Parcial · 4 unidades sin costo',{exact:true}).first()).toBeVisible()
 await expect(page.getByRole('region',{name:'Productos vendidos'})).toContainText('Producto de prueba')
 const download=page.waitForEvent('download')
 await bar.getByRole('button',{name:'Exportar indicadores Excel'}).click()
 const file=await download
 expect(file.suggestedFilename()).toMatch(/^WIN_direccion_bar_.*\.xlsx$/)
 const {readFile}=await import('node:fs/promises')
 const xlsx=await readFile(await file.path())
 expect(xlsx.subarray(0,4).toString('hex')).toBe('504b0304')
 expect(xlsx.toString()).toContain('<v>7432</v>')
 expect(xlsx.toString()).toContain('<v>7610</v>')

 for(const [name,text] of [
  ['Academia','Profesores y saldos'],['Shop','costo de ventas y el margen'],
  ['Eventos','Ediciones de eventos'],['Gastos generales','clasificados en General'],['Gimnasio','Unidad futura']
 ]){
  await nav.getByRole('button',{name,exact:true}).click()
  await expect(page.getByText(new RegExp(text)).first()).toBeVisible()
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true)
 expect(calls.every(({action})=>['me','shop.access','bar.inventory.access','ops.admin','bar.inventory.finance.snapshot','shop.cash'].includes(action))).toBe(true)
})

test('dirección: comparación caída y fechas inválidas conservan un estado veraz',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-05T15:00:00Z'))
 const calls=await setup(page,{comparisonFailure:true})
 await page.getByRole('button',{name:'Mes',exact:true}).click()
 await page.getByLabel('Comparar con').selectOption('year')
 await expect(page.getByText('El período de comparación no está disponible.',{exact:false})).toBeVisible()
 await expect(page.getByRole('region',{name:'Resumen general',exact:true}).getByText('Dinero cobrado',{exact:true})).toBeVisible()
 expect(calls.some(r=>r.action==='ops.admin'&&r.start==='2025-12-01')).toBe(true)
 await page.getByRole('button',{name:'Personalizado',exact:true}).click()
 await page.getByLabel('Desde',{exact:true}).fill('2026-12-25')
 await expect(page.getByRole('alert').filter({hasText:'Elegí fechas válidas'})).toBeVisible()
 await expect(page.getByRole('region',{name:'Resumen general',exact:true})).toHaveCount(0)
 expect(calls.some(r=>r.action==='ops.admin'&&r.start==='2026-12-25')).toBe(false)
})

test('ADM-01: evolución comparable por día, semana y mes con Excel',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-05T15:00:00Z'))
 const calls=await setup(page)
 await page.getByRole('button',{name:'Mes',exact:true}).click()
 const nav=page.getByRole('navigation',{name:'Secciones de Administración'})
 await nav.getByRole('button',{name:'Evolución',exact:true}).click()
 const view=page.getByRole('region',{name:'Evolución del club'})
 const grid=view.getByRole('table',{name:/^Evolución por período/})
 const group=view.getByRole('group',{name:'Agrupación de la evolución'})
 await expect(grid.getByRole('row')).toHaveCount(11)
 const loaded=calls.filter(c=>c.action==='ops.admin').length
 await group.getByRole('button',{name:'Semanas',exact:true}).click()
 await expect(grid.locator('tbody tr')).toHaveCount(5)
 await group.getByRole('button',{name:'Meses',exact:true}).click()
 await expect(grid.locator('tbody tr')).toHaveCount(1)
 await expect(grid.getByText('01/11/2026 – 30/11/2026',{exact:true})).toBeVisible()
 await view.getByRole('combobox',{name:'Indicador'}).selectOption('activityNet')
 await expect(view.getByRole('group',{name:'Neto WIN por actividad · meses'})).toBeVisible()
 await page.screenshot({path:test.info().outputPath('adm01-evolucion-1280.png')})
 const download=page.waitForEvent('download')
 await view.getByRole('button',{name:'Exportar evolución Excel'}).click()
 const result=await download
 expect(result.suggestedFilename()).toMatch(/^WIN_detalle_evolution_.*\.xlsx$/)
 const {readFile}=await import('node:fs/promises')
 const workbook=(await readFile(await result.path())).toString()
 expect(workbook).toContain('Neto WIN por actividad comparado')
 expect(workbook).toContain('2026-11-30')
 expect(workbook).toContain('<v>36000</v>')
 expect(calls.filter(c=>c.action==='ops.admin').length).toBe(loaded)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true)
})

test('ADM-01: resultados por unidad, capacidad parcial y horas por cancha',async({page})=>{
 await setup(page)
 const nav=page.getByRole('navigation',{name:'Secciones de Administración'})
 await page.getByRole('button',{name:'Resultados por unidad',exact:false}).click()
 const results=page.getByRole('region',{name:'Indicadores por unidad'})
 await expect(results.getByRole('row').filter({hasText:'Bar'})).toContainText('$11.029')
 await expect(results.getByRole('row').filter({hasText:'Shop'})).toContainText('Sin datos')
 await nav.getByRole('button',{name:'Ocupación',exact:true}).click()
 const overview=page.getByRole('region',{name:'Ocupación y rendimiento'})
 await expect(overview.getByText('Falta disponibilidad para 4 combinaciones',{exact:false})).toBeVisible()
 await expect(overview.getByText('Sin datos',{exact:true}).first()).toBeVisible()
 const courtTable=page.getByRole('table',{name:/^Horas documentadas por cancha/})
 await expect(courtTable.locator('tbody tr')).toHaveCount(1)
 await expect(courtTable.getByRole('cell',{name:'02:00',exact:true})).toBeVisible()
 await expect(courtTable.getByRole('cell',{name:'00:45',exact:true})).toBeVisible()
 await page.screenshot({path:test.info().outputPath('adm01-ocupacion-1280.png')})
 const download=page.waitForEvent('download')
 await page.getByRole('button',{name:'Exportar horas por cancha Excel'}).click()
 const file=await download
 expect(file.suggestedFilename()).toMatch(/^WIN_detalle_occupancy_.*\.xlsx$/)
 const {readFile}=await import('node:fs/promises')
 expect((await readFile(await file.path())).toString()).toContain('<v>0.75</v>')
 await nav.getByRole('button',{name:'Shop',exact:true}).click()
 const costs=page.getByRole('region',{name:'Costos por artículo vendido'})
 await expect(costs.getByText('Paleta de prueba',{exact:true})).toBeVisible()
 await expect(costs.getByText('$9.000',{exact:true})).toBeVisible()
 await nav.getByRole('button',{name:'Ocupación',exact:true}).click()
 await overview.getByRole('button',{name:'Ver disponibilidad real'}).click()
 await expect(page.getByRole('button',{name:/Configurar disponibilidad real/})).toBeVisible()
})

import {test,expect} from '@playwright/test'
const popup=page=>page.getByRole('dialog',{name:'Pagos y correcciones',exact:true})
async function boot(page){
 await page.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:5188'?route.continue():route.abort())
 await page.goto('/#/demo/calendario')
 await expect(page.getByRole('button',{name:'Crear reserva',exact:true})).toBeEnabled({timeout:120000})
 await page.getByLabel('Perfil de prueba',{exact:true}).selectOption('RECEPTION')
 await page.getByRole('navigation',{name:'Secciones'}).getByRole('link',{name:'Calendario',exact:true}).click()
}
async function choose(page,mode){
 await page.getByRole('dialog').getByRole('button',{name:'Corregir pago / Devolver',exact:true}).click()
 await popup(page).getByRole('combobox',{name:'Qué necesitás hacer',exact:true}).selectOption(mode)
}
async function save(page,reason='Corrección de prueba del navegador'){
 await popup(page).getByLabel('Motivo',{exact:true}).fill(reason)
 await popup(page).getByRole('button',{name:/^Guardar (corrección|devolución)$/}).click()
 await expect(popup(page)).toHaveCount(0)
}
test('abono: descuento, corregir medio, devolución, corrección de devolución y anulación sin duplicaciones',async({page})=>{
 await boot(page)
 const fixture=await page.evaluate(async()=>{
  const {callApi}=await import('/src/api.js'),{today,addDays}=await import('/src/calendarUtils.js')
  const date=addDays(today(),7),shift=(await callApi('calendar.collection.context')).shift.id
  let b=await callApi('calendar.abono.create',{requestId:crypto.randomUUID(),kind:'RESERVA',date,court:'C4',start:'20:00',duration:90,customerName:'Titular corrección',phone:'1155550011',pricePolicy:'STANDARD'})
  b=await callApi('calendar.pay',{requestId:crypto.randomUUID(),id:b.id,shiftId:shift,cash:0,transfer:90000})
  return {id:b.id,date,series:b.abonoId}
 })
 const state=()=>page.evaluate(async({id})=>{
  const {callApi}=await import('/src/api.js'),{demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase()
  return {ctx:await callApi('calendar.payment.context',{id}),cash:(await db.query('select count(*)::int n from win_cash_movements')).rows[0].n,
   ledger:(await db.query("select coalesce(sum(amount_signed),0) amount from win_ops_ledger")).rows[0].amount,
   stock:(await db.query('select sum(quantity_change) n from win_bar_stock_movements')).rows[0].n}
 },fixture)
 await page.getByLabel('Fecha',{exact:true}).fill(fixture.date)
 await page.locator('.m05-booking.ABONO').click()
 const initial=await state()
 expect(Number(initial.ctx.booking.balance)).toBe(10000)
 await choose(page,'PRICE')
 await popup(page).getByLabel('Precio final acordado de esta fecha ($)',{exact:true}).fill('90.000')
 await save(page,'Descuento acordado con el cliente')
 expect((await state()).ctx.booking.paymentStatus).toBe('PAID')
 expect((await state()).cash).toBe(initial.cash)
 await choose(page,'CORRECT')
 await popup(page).getByRole('combobox',{name:'Medio correcto',exact:true}).selectOption('CASH')
 await popup(page).getByRole('button',{name:'Cerrar ventana',exact:true}).click()
 expect((await state()).ctx.payments[0].method).toBe('TRANSFER')
 await choose(page,'CORRECT')
 await popup(page).getByRole('combobox',{name:'Medio correcto',exact:true}).selectOption('CASH')
 await save(page,'El cliente pagó en efectivo')
 expect((await state()).ctx.payments[0].method).toBe('CASH')
 expect((await state()).cash).toBe(initial.cash)
 await choose(page,'REFUND')
 await popup(page).getByLabel('Importe que devolviste ($)',{exact:true}).fill('20.000')
 await popup(page).getByRole('combobox',{name:'Medio de la devolución',exact:true}).selectOption('TRANSFER')
 await save(page,'Devolución parcial realizada')
 let current=await state()
 expect(Number(current.ctx.booking.paid)).toBe(70000)
 expect(current.cash).toBe(initial.cash+1)
 expect(Number(current.ledger)).toBe(70000)
 await choose(page,'CORRECT')
 current=await state()
 const refund=current.ctx.payments.find(p=>p.isRefund)
 await popup(page).getByRole('combobox',{name:'Pago o movimiento',exact:true}).selectOption(refund.movementId)
 await popup(page).getByLabel('Importe correcto del pago ($)',{exact:true}).fill('15.000')
 await popup(page).getByRole('combobox',{name:'Medio correcto',exact:true}).selectOption('CASH')
 await save(page,'Se devolvieron quince mil en efectivo')
 current=await state()
 expect(Number(current.ctx.booking.paid)).toBe(75000)
 expect(current.cash).toBe(initial.cash+1)
 await choose(page,'VOID')
 const refunded=(await state()).ctx.payments.find(p=>p.isRefund)
 await popup(page).getByRole('combobox',{name:'Pago o movimiento',exact:true}).selectOption(refunded.movementId)
 await save(page,'La devolución fue cargada por error')
 expect(Number((await state()).ctx.booking.paid)).toBe(90000)
 await choose(page,'VOID')
 await save(page,'El pago original se cargó por error')
 current=await state()
 expect(Number(current.ctx.booking.paid)).toBe(0)
 expect(Number(current.ledger)).toBe(0)
 expect(current.stock).toBe(initial.stock)
 expect(current.cash).toBe(initial.cash+1)
 expect(current.ctx.events.some(e=>e.action==='VOID'&&e.author==='Recepción demo')).toBe(true)
})
test('Recepción: corregir y anular un ingreso desde el historial sin formularios de aprobación',async({page})=>{
 await boot(page)
 const fixture=await page.evaluate(async()=>{
  const {callApi}=await import('/src/api.js'),shift=(await callApi('calendar.collection.context')).shift.id
  return callApi('ops.save',{requestId:crypto.randomUUID(),shiftId:shift,type:'OTRO',cash:50000,transfer:0,note:'Ingreso para corregir'})
 })
 await page.getByRole('navigation',{name:'Secciones'}).getByRole('link',{name:'Recepción',exact:true}).click()
 let row=page.locator('#ops-history .ops-history-item').filter({has:page.locator('.win-rec-movement').filter({hasText:'50.000'})})
 await expect(row).toHaveCount(1)
 await row.locator('.win-rec-movement').click()
 row=page.locator('#ops-history .ops-history-item').filter({hasText:'Ingreso para corregir'})
 await row.getByRole('button',{name:'Corregir pago / Devolver',exact:true}).click()
 await popup(page).getByLabel('Importe correcto del pago ($)',{exact:true}).fill('45.000')
 await popup(page).getByRole('combobox',{name:'Medio correcto',exact:true}).selectOption('TRANSFER')
 await save(page,'Era una transferencia de cuarenta y cinco mil')
 const state=()=>page.evaluate(async({id})=>{
  const {demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase()
  return {op:(await db.query('select status,cash,transfer from win_ops_records where id=$1',[id])).rows[0],cash:(await db.query('select count(*)::int n from win_cash_movements')).rows[0].n}
 },fixture)
 expect(Number((await state()).op.cash)).toBe(0)
 expect(Number((await state()).op.transfer)).toBe(45000)
 expect((await state()).cash).toBe(1)
 await row.getByRole('button',{name:'Corregir pago / Devolver',exact:true}).click()
 await popup(page).getByRole('combobox',{name:'Qué necesitás hacer',exact:true}).selectOption('VOID')
 await save(page,'Ingreso duplicado por error')
 expect((await state()).op.status).toBe('VOID')
 expect((await state()).cash).toBe(1)
})

test('Recepción: las tarjetas muestran el turno actual y el detalle identifica una devolución',async({page})=>{
 await boot(page)
 await page.evaluate(async()=>{
  const {callApi}=await import('/src/api.js')
  const {shift}=await callApi('ops.overview')
  const income=await callApi('ops.save',{requestId:crypto.randomUUID(),shiftId:shift.id,type:'OTRO',cash:12000,transfer:0,note:'Cobro de práctica'})
  const ctx=await callApi('calendar.payment.context',{operationId:income.id})
  const {movementId,version}=ctx.payments[0]
  await callApi('calendar.payment.adjust',{requestId:crypto.randomUUID(),movementId,version,mode:'REFUND',amount:4000,method:'TRANSFER',shiftId:shift.id,reason:'Devolución de práctica'})
 })
 await page.getByRole('navigation',{name:'Secciones'}).getByRole('link',{name:'Recepción',exact:true}).click()
 const history=page.locator('#ops-history')
 await history.getByText('Filtros',{exact:true}).click()
 await history.getByLabel('Período del historial').selectOption('YESTERDAY')
 await history.getByLabel('Buscar',{exact:true}).fill('Concepto de otro turno')
 await expect(history.getByText('No hay registros para estos filtros.')).toBeVisible()
 await page.getByRole('button',{name:/^Efectivo esperado/}).click()
 await expect(history.getByLabel('Período del historial')).toHaveValue('SHIFT')
 await expect(history.getByLabel('Buscar',{exact:true})).toHaveValue('')
 await expect(history.locator('.ops-history-summary')).toHaveText('1 movimiento · Caja actual')
 await expect(history.getByRole('button',{name:/Cobro de práctica/})).toBeVisible()
 await page.getByRole('button',{name:/^(Transferencias recibidas|Neto de transferencias)/}).click()
 await expect(history.locator('.ops-history-summary')).toHaveText('1 movimiento · Caja actual')
 await history.getByRole('button',{name:/Devolución de práctica/}).click()
 await expect(history.locator('.ops-detail')).toContainText('Medio de pago: Transferencia')
})

test('Recepción: el historial conserva la auditoría del movimiento abierto ante respuestas fuera de orden',async({page})=>{
 await boot(page)
 await page.evaluate(async()=>{
  const {callApi}=await import('/src/api.js')
  const {demoDatabase}=await import('/src/demo/database.js')
  const {shift}=await callApi('ops.overview')
  const save=(note,cash)=>callApi('ops.save',{requestId:crypto.randomUUID(),shiftId:shift.id,type:'OTRO',cash,transfer:0,note})
  const first=await save('Primer movimiento de prueba',5000)
  const second=await save('Segundo movimiento de prueba',6000)
  const db=await demoDatabase(),query=db.query.bind(db)
  const waiting=new Promise(resolve=>{window.releaseHistoryAudit=resolve})
  db.query=async(sql,params,...args)=>{
   const result=await query(sql,params,...args)
   if(params?.[1]==='detail'){
    const {id}=JSON.parse(params[2])
    if(id==='op:'+first.id){window.historyAuditWaiting=true;await waiting}
    if(id==='op:'+second.id)window.historyAuditSecond=true
   }
   return result
  }
 })
 await page.getByRole('navigation',{name:'Secciones'}).getByRole('link',{name:'Recepción',exact:true}).click()
 const history=page.locator('#ops-history')
 await history.getByRole('button',{name:/5\.000/}).click()
 await page.waitForFunction(()=>window.historyAuditWaiting)
 await history.getByRole('button',{name:/6\.000/}).click()
 await page.waitForFunction(()=>window.historyAuditSecond)
 await history.getByText('Ver auditoría',{exact:true}).click()
 const events=history.locator('.ops-detail details')
 await expect(events).toContainText('Segundo movimiento de prueba')
 await page.evaluate(async()=>{
  window.releaseHistoryAudit()
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
 })
 await expect(events).toContainText('Segundo movimiento de prueba')
 await expect(events).not.toContainText('Primer movimiento de prueba')
})

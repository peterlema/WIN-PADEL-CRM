import {test,expect} from '@playwright/test'
test.afterEach(async({page},info)=>{if(info.status!==info.expectedStatus)console.log('RECEPTION_SCREEN',await page.locator('body').ariaSnapshot())})
async function setup(page){
 const origin=new URL(test.info().project.use.baseURL).origin
 expect(new URL(origin).hostname).toBe('127.0.0.1')
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
 await page.goto('/#/demo/caja?perfil=RECEPTION')
 await expect(page.getByRole('button',{name:'+ Otros ingresos',exact:true})).toBeVisible({timeout:90000})
 return page.evaluate(async()=>{
  const {callApi}=await import('/src/api.js'),{today,addDays}=await import('/src/calendarUtils.js')
  const day=today(),date=addDays(day,1),shift=(await callApi('ops.overview')).shift.id
  const b=await callApi('calendar.create',{requestId:crypto.randomUUID(),kind:'RESERVA',date,court:'C4',start:'10:00',duration:90,customerName:'Cliente historial demo',phone:'1155511111',pricePolicy:'STANDARD'})
  const paid=await callApi('calendar.pay',{requestId:crypto.randomUUID(),id:b.id,shiftId:shift,cash:45000,transfer:50000})
  return {day,date,id:b.id,mid:paid.payments.find(p=>p.receipt).receipt.movementId}
 })
}
async function refresh(page){await page.getByRole('link',{name:'Calendario',exact:true}).click();await page.getByRole('link',{name:'Recepción',exact:true}).click();await expect(page.getByRole('heading',{name:'Movimientos e historial',exact:true})).toBeVisible()}
test('avisos resueltos con un clic; historial/calendario sincronizados; filtros, detalle y lectura compacta',async({page})=>{
 const f=await setup(page);await refresh(page)
 const notice=page.locator('.rec-receipt-notice').filter({hasText:'Cliente historial demo'}),history=page.locator('#ops-history')
 await expect(notice).toContainText('$50.000');await expect(notice).toContainText('C4');await expect(notice).toContainText('10:00')
 await expect(notice.getByRole('button',{name:'Marcar comprobante enviado',exact:true})).toBeVisible()
 await history.getByRole('button',{name:'Mixtos',exact:true}).click()
 await expect(history.locator('.ops-history-item')).toHaveCount(2)
 await expect(history.locator('.rec-client').first()).toHaveText('Cliente historial demo')
 await expect(history.locator('.rec-charge-time').first()).toContainText('Hora del cobro')
 await expect(history.locator('.rec-activity-line').first()).toContainText('10:00')
 expect(await history.locator('.rec-client').first().evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(19)
 await history.getByRole('button',{name:'Comprobantes pendientes',exact:true}).click()
 await expect(history.locator('.ops-history-item')).toHaveCount(1)
 await notice.getByRole('button',{name:'Marcar comprobante enviado',exact:true}).click()
 await expect(notice).toHaveCount(0);await expect(history.locator('.ops-history-item')).toHaveCount(0)
 await history.getByRole('button',{name:'Todos',exact:true}).click()
 await history.getByLabel('Buscar cliente',{exact:true}).fill('Cliente historial demo')
 await expect(history.locator('.ops-history-item')).toHaveCount(2)
 await expect(history.getByRole('button',{name:'✓ Comprobante enviado',exact:true})).toBeVisible()
 await history.locator('.win-rec-movement').first().click();await expect(history.locator('.ops-detail')).toBeVisible()
 await page.screenshot({path:test.info().outputPath('historial-1280x800.png'),fullPage:true})
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 await page.getByRole('link',{name:'Calendario',exact:true}).click()
 await page.getByLabel('Fecha',{exact:true}).fill(f.date)
 await expect(page.locator('.m05-booking.RESERVA')).toContainText('Comprobante enviado')
 await page.locator('.m05-booking.RESERVA').click()
 await page.getByRole('dialog').getByRole('button',{name:'✓ Comprobante enviado',exact:true}).click()
 await expect(page.getByRole('dialog').getByRole('button',{name:'Marcar comprobante enviado',exact:true})).toBeVisible()
 await page.getByRole('button',{name:'Cerrar ventana',exact:true}).click()
 await page.getByRole('link',{name:'Recepción',exact:true}).click()
 await expect(page.locator('.rec-receipt-notice').filter({hasText:'Cliente historial demo'})).toBeVisible()
})
test('historial sólo efectivo sin comprobantes; rechazo conserva pendiente y permite reintentar',async({page})=>{
 await setup(page);await refresh(page)
 const history=page.locator('#ops-history')
 await history.getByRole('button',{name:'Efectivo',exact:true}).click()
 await expect(history.locator('.ops-history-item')).toHaveCount(1)
 await expect(history.locator('.receipt-sharing')).toHaveCount(0)
 await page.evaluate(async()=>{
  const {demoDatabase}=await import('/src/demo/database.js'),db=await demoDatabase(),query=db.query.bind(db)
  let fail=true;db.query=async(s,p,...rest)=>{if(p?.[1]==='receipt.set'&&fail){fail=false;throw new Error('PRUEBA_RECHAZADA')}return query(s,p,...rest)}
 })
 const notice=page.locator('.rec-receipt-notice').filter({hasText:'Cliente historial demo'})
 await notice.getByRole('button',{name:'Marcar comprobante enviado',exact:true}).click()
 await expect(notice.getByRole('alert')).toBeVisible()
 await notice.getByRole('button',{name:'Marcar comprobante enviado',exact:true}).click()
 await expect(notice).toHaveCount(0)
})
test('una marca de comprobante desactualizada se refresca y permite reintentar',async({page})=>{
 const {mid}=await setup(page);await refresh(page)
 const notice=page.locator('.rec-receipt-notice').filter({hasText:'Cliente historial demo'})
 const mark=notice.getByRole('button',{name:'Marcar comprobante enviado',exact:true})
 await expect(mark).toBeVisible()
 // Represent a write from another station, without dispatching the local UI event.
 const revision=await page.evaluate(async movementId=>{
  const {callApi}=await import('/src/api.js')
  const receipt=await callApi('calendar.receipt.set',{requestId:crypto.randomUUID(),movementId,sent:false,revision:0})
  return receipt.revision
 },mid)
 expect(revision).toBe(1)
 await mark.click()
 await expect(notice.getByRole('alert')).toContainText('Otra persona modificó esta actividad')
 await expect(notice.getByText(/^No enviado · /)).toBeVisible()
 await mark.click()
 await expect(notice).toHaveCount(0)
})

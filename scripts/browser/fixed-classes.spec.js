import {test,expect} from '@playwright/test'
test('clase semanal sin vencimiento y baja desde una fecha, también para Recepción',async({page})=>{
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:5188'?route.continue():route.abort())
 await page.goto('/#/demo/calendario')
 await expect(page.getByRole('button',{name:'Crear clase',exact:true})).toBeEnabled({timeout:120000})
 await page.getByLabel('Perfil de prueba',{exact:true}).selectOption('RECEPTION')
 await page.getByRole('navigation',{name:'Secciones'}).getByRole('link',{name:'Calendario',exact:true}).click()
 const dates=await page.evaluate(async()=>{
  const {today,addDays}=await import('/src/calendarUtils.js')
  return {first:addDays(today(),7),end:addDays(today(),14),later:addDays(today(),21),remote:addDays(today(),735)}
 })
 await page.getByLabel('Fecha',{exact:true}).fill(dates.first)
 await page.getByRole('button',{name:'Crear clase',exact:true}).click()
 const form=page.getByRole('dialog')
 await expect(form.getByLabel('Repetir esta clase semanalmente',{exact:true})).toBeChecked()
 await expect(form.getByText('Repetir hasta',{exact:true})).toHaveCount(0)
 await expect(form.getByText(/Clase fija semanal sin vencimiento/)).toBeVisible()
 await form.getByRole('combobox',{name:'Profesor',exact:true}).selectOption({index:1})
 await form.getByRole('combobox',{name:'Alumnos previstos',exact:true}).selectOption('2')
 await form.getByRole('button',{name:'Programar clase',exact:true}).click()
 await expect(page.getByRole('dialog')).toHaveCount(0)
 await expect(page.locator('.m05-booking.CLASE')).toHaveCount(1)
 const before=await page.evaluate(async dates=>{
  const {callApi}=await import('/src/api.js'),{demoDatabase}=await import('/src/demo/database.js')
  const db=await demoDatabase()
  const series=(await db.query('select id,ends_on from win_fixed_classes')).rows
  const remote=(await callApi('calendar.range',{start:dates.remote,end:dates.remote})).rows
  const money=(await db.query("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x),'ledger',(select jsonb_agg(to_jsonb(x) order by id) from win_ops_ledger x),'bar',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_cash_movements x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x)) v")).rows[0].v
  return {series,remote,money}
 },dates)
 expect(before.series).toHaveLength(1)
 expect(before.series[0].ends_on).toBeNull()
 expect(before.remote.filter(b=>b.lesson?.fixedSeriesId===before.series[0].id&&b.status==='SCHEDULED')).toHaveLength(1)
 await page.getByLabel('Fecha',{exact:true}).fill(dates.end)
 await expect(page.locator('.m05-booking.CLASE')).toHaveCount(1)
 await page.locator('.m05-booking.CLASE').click()
 await page.getByRole('button',{name:'Cancelar futuras',exact:true}).click()
 await expect(page.getByText(/Se cancela esta fecha .* y todas las siguientes de esta clase fija/)).toBeVisible()
 await page.getByRole('button',{name:'Cancelar esta y futuras',exact:true}).click()
 await expect(page.getByRole('dialog')).toHaveCount(0)
 await expect(page.locator('.m05-booking.CLASE')).toHaveCount(0)
 const after=await page.evaluate(async({dates,id})=>{
  const {callApi}=await import('/src/api.js'),{demoDatabase}=await import('/src/demo/database.js')
  const db=await demoDatabase(),range=async date=>(await callApi('calendar.range',{start:date,end:date})).rows.filter(b=>b.lesson?.fixedSeriesId===id)
  const first=await range(dates.first),end=await range(dates.end),later=await range(dates.later),remote=await range(dates.remote)
  const money=(await db.query("select jsonb_build_object('cash',(select jsonb_agg(to_jsonb(x) order by id) from win_cash_movements x),'payments',(select jsonb_agg(to_jsonb(x) order by id) from win_court_payments x),'ledger',(select jsonb_agg(to_jsonb(x) order by id) from win_ops_ledger x),'bar',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_cash_movements x),'stock',(select jsonb_agg(to_jsonb(x) order by id) from win_bar_stock_movements x)) v")).rows[0].v
  const audit=(await db.query("select action,actor_id,occurred_at from win_cash_audit where action='CLASS_SERIES_END'")).rows
  return {first,end,later,remote,money,audit}
 },{dates,id:before.series[0].id})
 expect(after.first[0].status).toBe('SCHEDULED')
 expect(after.end.every(b=>b.status==='CANCELLED')).toBe(true)
 expect(after.later.every(b=>b.status==='CANCELLED')).toBe(true)
 expect(after.remote.every(b=>b.status==='CANCELLED')).toBe(true)
 expect(after.money).toEqual(before.money)
 expect(after.audit).toHaveLength(1)
 expect(after.audit[0].actor_id).toBeTruthy()
 expect(after.audit[0].occurred_at).toBeTruthy()
 expect(errors).toEqual([])
})

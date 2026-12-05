import {test,expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import {resolve,extname} from 'node:path'

test('Recepción carga una clase pasada sin enviar una recurrencia',async({page})=>{
 const writes=[]
 await setup(page,writes)
 await page.getByRole('button',{name:'Crear clase',exact:true}).click()
 const form=page.getByRole('dialog'),repeat=form.getByLabel('Repetir esta clase semanalmente',{exact:true})
 await expect(repeat).toBeChecked()
 await form.getByLabel('Fecha',{exact:true}).fill('2026-12-04')
 await expect(repeat).not.toBeChecked()
 await expect(repeat).toBeDisabled()
 await expect(form.getByText(/Se cargará sólo esta clase/)).toBeVisible()
 await expect(form.getByText(/Clase fija semanal sin vencimiento/)).toHaveCount(0)
 await form.getByRole('combobox',{name:'Profesor',exact:true}).selectOption('teacher')
 await form.getByRole('button',{name:'Programar clase',exact:true}).click()
 await expect(form).toHaveCount(0)
 expect(writes).toHaveLength(1)
 expect(writes[0]).toMatchObject({action:'calendar.create',date:'2026-12-04',repeatClass:false,teacherId:'teacher'})
})

test('serie sin vencimiento conserva el borrador ante rechazo y muestra un mensaje vigente',async({page})=>{
 const writes=[]
 await setup(page,writes,true)
 await page.getByRole('button',{name:'Crear clase',exact:true}).click()
 const form=page.getByRole('dialog')
 await form.getByRole('combobox',{name:'Profesor',exact:true}).selectOption('teacher')
 await form.getByRole('button',{name:'Programar clase',exact:true}).click()
 await expect(form.getByRole('alert').first()).toContainText('No hace falta una fecha final.')
 await expect(form.getByRole('combobox',{name:'Profesor',exact:true})).toHaveValue('teacher')
 await expect(form.getByLabel('Repetir esta clase semanalmente',{exact:true})).toBeChecked()
 await expect(form.getByText(/fecha final dentro de un año/)).toHaveCount(0)
 await form.getByRole('button',{name:'Programar clase',exact:true}).click()
 await expect(form).toHaveCount(0)
 expect(writes).toHaveLength(2)
 expect(writes[0]).toMatchObject({action:'calendar.class.series.create',date:'2026-12-05',classUntil:null})
 expect(writes[1].requestId).toBe(writes[0].requestId)
})

async function setup(page,writes,rejectFirst=false){
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url())
  if(url.origin!==new URL(test.info().project.use.baseURL).origin)return route.abort()
  if(!process.env.PLAYWRIGHT_DIST)return route.continue()
  const filename=resolve('dist','.'+(url.pathname==='/'?'/index.html':url.pathname))
  if(!filename.startsWith(resolve('dist')+'/'))return route.abort()
  const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json'}[extname(filename)]||'application/octet-stream'
  await route.fulfill({body:await readFile(filename),contentType:type})
 })
 await page.clock.install({time:new Date('2026-12-05T18:44:00Z')})
 await page.addInitScript(()=>sessionStorage.setItem('win_session_token','isolated-academy-test'))
 await page.route('**/functions/v1/win-api',async route=>{
  const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
  const p=route.request().postDataJSON()
  const result={me:{user:{id:'reception',name:'Recepción',role:'RECEPTION'}},'bar.inventory.access':{allowed:false},'shop.access':{allowed:false},'calendar.range':{rows:[],settings:{GRID_OPEN_MIN:420,GRID_CLOSE_MIN:1500},context:{coaches:[{id:'teacher',name:'Leo',active:true}],prices:[]}},'calendar.collection.context':{canCollect:false,shift:null},'calendar.pending':{rows:[]},'bar.court.pending':{rows:[]},'calendar.quote':{gross:90000,teacherPay:36000,winNet:54000}}[p.action]
  if(result!==undefined)return route.fulfill({headers,json:result})
  if(['calendar.create','calendar.class.series.create'].includes(p.action)){
   writes.push(p)
   if(rejectFirst&&writes.length===1)return route.fulfill({headers,status:400,json:{code:'CLASS_SERIES_INVALID',error:'Elegí fecha inicial futura y una fecha final dentro de un año para repetir la clase.'}})
   return route.fulfill({headers,json:{id:'saved'}})
  }
  throw new Error('Acción inesperada: '+p.action)
 })
 await page.goto('/#/calendario')
 await expect(page.getByRole('button',{name:'Crear clase',exact:true})).toBeEnabled()
}

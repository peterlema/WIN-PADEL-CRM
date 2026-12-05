import {buildDay,validDate} from './model.js'

async function historyPages(api,date) {
 const rows=[],ids=new Set(); let total=0
 for(let offset=0;offset<20000;offset+=100) {
  const page=await api('ops.history',{start:date,end:date,offset,includeActivity:false})
  if (!Array.isArray(page?.rows) || !Number.isInteger(Number(page.total)) || Number(page.total)<0) throw new Error('Respuesta de historial inválida.')
  total=Number(page.total)
  for(const row of page.rows) {if(ids.has(row.id)) throw new Error('El historial cambió durante la lectura. Actualizá la jornada.');ids.add(row.id);rows.push(row)}
  if (rows.length>=total) return {rows,total}
  if (!page.rows.length) throw new Error('Historial incompleto. Actualizá la jornada.')
 }
 throw new Error('El historial supera 20.000 registros. Se necesita una consulta por jornada en el servidor.')
}
export async function loadDailyControl(date,api) {
 if(!validDate(date)) throw new Error('Elegí una fecha válida.')
 const bounds={start:date,end:date}
 const requests=[['report','Resumen administrativo',()=>api('ops.admin',bounds)],
  ['control','Arqueos de Recepción',()=>api('admin.control',bounds)],
  ['bar','Caja Bar',()=>api('bar.inventory.finance.snapshot',bounds)],
  ['history','Comprobantes de Recepción y Shop',()=>historyPages(api,date)]]
 const results=await Promise.allSettled(requests.map(([, ,run])=>run()))
 const sources={},issues=[]
 results.forEach((result,i)=>{
  const [key,label]=requests[i]
  if(result.status==='fulfilled') {
   const value=result.value
   const valid=key==='report'?value?.totals&&['recent','categories','methods','academy','controls','corrections','audit','shifts'].every(k=>Array.isArray(value[k])):key==='history'?Array.isArray(value?.rows):Array.isArray(value?.shifts)
   if(valid) sources[key]=value
   else issues.push(`${label}: respuesta incompleta; no se presume saldo cero.`)
  } else issues.push(`${label}: ${result.reason?.message||'No disponible'}`)
 })
 if(!Object.keys(sources).length) throw new Error(issues.join(' '))
 return buildDay(date,sources,issues)
}

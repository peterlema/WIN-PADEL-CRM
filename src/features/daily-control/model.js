// Presentation of server totals only. No postings, balance rules or financial writes.
export const units = {COURTS:'Reservas y abonos',ACADEMY:'Academia',CAFE_BAR:'Bar',SHOP:'Shop',EVENTS:'Eventos',GENERAL:'Generales y compartidos'}
export const methods = {CASH:'Efectivo',TRANSFER:'Transferencia',CARD:'Tarjeta',OTHER:'Otro'}
export const kinds = {SALE:'Cobro',DEPOSIT:'Ingreso',REFUND:'Devolución',EXPENSE:'Gasto',WITHDRAWAL:'Retiro',ADJUSTMENT:'Corrección'}
export const reviewLabels = {PENDING:'Pendiente de revisión',REVIEWED:'Revisada',OBSERVED:'Observada'}
export function localDate(value = new Date()) {
 return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value))
}
export const displayDate = value => value ? value.slice(0,10).split('-').reverse().join('/') : '—'
export const displayTime = value => value ? new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)) : '—'
export const displayStamp = value => value ? `${displayDate(localDate(value))} ${displayTime(value)}` : '—'
export function validDate(value) {
 return /^\d{4}-\d{2}-\d{2}$/.test(value||'') && !Number.isNaN(Date.parse(value+'T12:00:00Z')) && new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value
}
// Order-independent evidence identity. Not an authoritative server revision.
export function evidenceKey(value) {
 if (Array.isArray(value)) return '['+value.map(evidenceKey).sort().join(',')+']'
 if (value && typeof value==='object') return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+evidenceKey(value[k])).join(',')+'}'
 return JSON.stringify(value)
}
const numeric = value => value!==null && value!==undefined && value!=='' && Number.isFinite(Number(value))
const cents = value => Math.round(Number(value)*100)
function groupedCollections(categories) {
 const grouped = new Map()
 for (const row of categories) {
  if (!grouped.has(row.unit)) grouped.set(row.unit,{unit:row.unit,collected:0,expenses:0})
  const item=grouped.get(row.unit)
  item.collected+=cents(row.collected); item.expenses+=cents(row.expenses)
 }
 return [...grouped.values()].map(r=>({...r,collected:r.collected/100,expenses:r.expenses/100}))
}
export function effectiveReview(review,key) {
 if (!review) return {status:'PENDING',changed:false}
 const changed=!!review.invalidated || review.evidenceKey!==key
 return {...review,status:changed?'PENDING':review.status,changed}
}
export function buildDay(date,sources,issues=[]) {
 const {report,control,bar,history}=sources
 const warnings=[...issues]
 const reception=(control?.shifts||[]).filter(s=>s.businessDate===date).map(s=>{
  const operational=report?.shifts?.find(r=>r.id===s.id)
  const conflict=operational && numeric(operational.expected_cash) && numeric(s.expectedCash) && cents(operational.expected_cash)!==cents(s.expectedCash)
  if(conflict) warnings.push(`El arqueo y el reporte operativo difieren para el turno ${s.id}. Se necesita unificar la lectura en servidor antes de certificar el efectivo.`)
  return {...s,cashbox:'RECEPTION',sourceConflict:!!conflict,expectedCash:conflict?null:s.expectedCash,cashDifference:conflict?null:s.cashDifference}
 })
 const barShifts=(bar?.shifts||[]).map(s=>({
  id:s.id,cashbox:'BAR',status:s.status,businessDate:date,responsible:s.openedByName,closingUser:s.closedByName,
  openedAt:s.opened_at,closedAt:s.closed_at,openingCash:s.opening_cash,countedCash:s.counted_cash,
  expectedCash:s.totals?.cashExpected,cashDifference:s.totals?.difference,
  transferReceived:s.totals?.transfersReceived,note:s.note,totals:s.totals,closingSnapshot:s.closing_snapshot,
 }))
 if (control && control.shifts.length >= (control.limit||200)) warnings.push('Recepción alcanzó el límite de turnos; la consulta puede estar incompleta.')
 if (bar) warnings.push('Bar incluye todos los turnos que intersectan la fecha consultada. Sus arqueos corresponden al turno completo y pueden abarcar más de una fecha.')
 if (report?.recent?.length>=5000) warnings.push('El detalle financiero alcanzó 5.000 movimientos; los totales del servidor incluyen el período completo.')
 if (history) warnings.push('Comprobantes de Recepción y Shop por fecha de registro; los turnos que cruzan medianoche necesitan verificación adicional.')
 warnings.push('El contrato de Caja Bar no informa comprobantes enviados al grupo ni conciliación bancaria.')
 const movements=(report?.recent||[]).filter(r=>r.date===date && r.source==='LIVE')
 if (report?.recent?.some(r=>r.source!=='LIVE')) warnings.push('Los totales consolidados incluyen registros históricos; el detalle muestra únicamente movimientos de WIN Gestión.')
 const shiftIds=new Set(reception.map(s=>s.id)),seen=new Set(),pendingReceipts=[]
 for (const row of history?.rows||[]) {
  if (row.status!=='ACTIVE' || !shiftIds.has(row.shift_id)) continue
  for (const p of row.payments||[]) {
   if (p.method!=='TRANSFER' || !(Number(p.amount)>0) || seen.has(p.id)) continue
   seen.add(p.id)
   if (!p.receipt?.sent) pendingReceipts.push({id:p.id,amount:p.amount,client:row.customer_name||row.teacher||'Sin titular informado',activity:row.movement_label||row.category_label||row.type,at:row.registered_at,receipt:p.receipt||null})
  }
 }
 const teachers=(report?.academy||[]).flatMap(t=>(t.balance?.days||[]).filter(d=>d.date===date && Number(d.pending)>0).map(d=>({...d,id:t.id,name:t.name})))
 const correctionIds=new Set(movements.map(r=>r.id))
 const corrections=(report?.corrections||[]).filter(c=>correctionIds.has(c.movement_id))
 if (report?.corrections?.some(c=>!correctionIds.has(c.movement_id))) warnings.push('Hay correcciones pendientes sin fecha verificable en el detalle; requieren consulta en origen.')
 const shifts=[...reception,...barShifts]
 const open=shifts.filter(s=>s.status==='OPEN'),differences=shifts.filter(s=>s.status==='CLOSED' && numeric(s.cashDifference) && cents(s.cashDifference)!==0)
 const missingCounts=shifts.filter(s=>s.status==='CLOSED' && (!numeric(s.cashDifference)||!numeric(s.countedCash)||!numeric(s.expectedCash)))
 const reconciliation=report?.controls?.find(c=>c.business_date===date)||null
 const alerts=[]
 if (open.length) alerts.push(`${open.length} turno(s) abierto(s)`)
 if (differences.length) alerts.push(`${differences.length} arqueo(s) con diferencias`)
 if (missingCounts.length) alerts.push(`${missingCounts.length} arqueo(s) sin datos completos`)
 if (pendingReceipts.length) alerts.push(`${pendingReceipts.length} comprobante(s) pendiente(s) en Recepción / Shop`)
 if (teachers.length) alerts.push(`${teachers.length} profesor(es) con rendición pendiente de esta jornada`)
 if (corrections.length) alerts.push(`${corrections.length} corrección(es) provisional(es)`)
 if (reception.length && reconciliation?.status!=='CONFIRMED') alerts.push('Conciliación de transferencias de Recepción pendiente')
 const key=evidenceKey({date,sources})
 return {date,key,shifts,reception,barShifts,movements,collections:report?groupedCollections(report.categories||[]):null,
  totals:report?.totals||null,methods:report?.methods||null,pendingReceipts,teachers,corrections,reconciliation,
  audit:report?.audit||[],warnings:[...new Set(warnings)],alerts,open,differences,
  headline:issues.length?'Consulta incompleta · requiere verificación':alerts.length?'Requiere atención':shifts.length?'Sin diferencias detectadas · cobertura parcial':'Sin turnos verificables',
  // Current APIs cannot certify full-day reconciliation, even when all displayed values agree.
  coverageComplete:false,sourceIssues:issues,available:{report:!!report,control:!!control,bar:!!bar,history:!!history},
 }
}

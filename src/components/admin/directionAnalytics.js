import {monday} from '../../adminPeriods.js'
import {shortDate} from '../../adminPresentation.js'
import {numeric, numericTotal} from './directionData.js'

export const measures = [
 {id:'activityNet', label:'Neto WIN por actividad'},
 {id:'collected', label:'Cobros netos'},
 {id:'expenses', label:'Gastos registrados'},
]
export const courts = ['C1','C2','C3','C4']

function periodTotals(rows) {
 return Object.fromEntries(measures.map(({id})=>[id,rows.every(row=>numeric(row[id])!==null)?numericTotal(rows,id):null]))
}

export function evolutionRows(aligned, group, fullPriorMonth = null) {
 const buckets = new Map()
 for (const row of aligned) {
  const key = group==='month' ? row.date.slice(0,7) : group==='week' ? monday(row.date) : row.date
  if (!buckets.has(key)) buckets.set(key,[])
  buckets.get(key).push(row)
 }
 return [...buckets.values()].map(rows=>{
  const first=rows[0],last=rows.at(-1)
  const reference = group==='month' && buckets.size===1 && fullPriorMonth?.length ? fullPriorMonth : null
  const comparisonAvailable = Boolean(reference) || rows.every(row=>row.comparisonAvailable)
  const previous = comparisonAvailable ? periodTotals(reference || rows.map(row=>row.previous)) : null
  return {
   date:first.date, endDate:last.date, previousDate:reference?.[0].date || first.previousDate,
   previousEnd:reference?.at(-1).date || last.previousDate,
   label:group==='month'?first.date.slice(5,7)+'/'+first.date.slice(0,4):group==='week'?'Sem. '+shortDate(first.date):shortDate(first.date),
   ...periodTotals(rows), previous, comparisonAvailable,
  }
 })
}

export function occupancyFigures(report) {
 const o = report?.occupancy
 const incomplete = Boolean(o?.historyIncomplete || o?.coverageIncomplete)
 return {
  hours:numeric(o?.occupiedHours),
  capacity:numeric(o?.capacityHours),
  missing:numeric(o?.missingCourtDays),
  rate:incomplete?null:numeric(o?.physicalPercent),
  netPerHour:incomplete?null:numeric(o?.netPerHour),
  incomplete,
 }
}

function coveredHours(intervals) {
 let occupied=0
 let end=-Infinity
 for (const [start,finish] of intervals.sort((a,b)=>a[0]-b[0])) {
  occupied+=Math.max(0,finish-Math.max(start,end))
  end=Math.max(end,finish)
 }
 return occupied/3600000
}

export function documentedUse(resources = []) {
 const dates=new Map()
 let incomplete=0
 for (const row of resources) {
  const start=Date.parse(row.start),end=Date.parse(row.end)
  if (!courts.includes(row.court)||!/^\d{4}-\d{2}-\d{2}$/.test(row.date||'')||!Number.isFinite(start)||!Number.isFinite(end)||end<=start) {
   incomplete++
   continue
  }
  if (!dates.has(row.date)) dates.set(row.date,new Map())
  const day=dates.get(row.date)
  if (!day.has(row.court)) day.set(row.court,[])
  day.get(row.court).push([start,end])
 }
 const days=[...dates].sort(([a],[b])=>a.localeCompare(b)).map(([date,day])=>{
  const hours=courts.map(c=>coveredHours(day.get(c)||[]))
  return {date,hours,total:hours.reduce((sum,value)=>sum+value,0)}
 })
 return {days,incomplete}
}

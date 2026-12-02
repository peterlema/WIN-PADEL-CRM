import {parseMoneyInput,moneyInputValue} from './money.js'
const cents=value=>Math.round(parseMoneyInput(value,{empty:0})*100)
export const settlementDate=date=>date?String(date).slice(0,10).split('-').reverse().join('/'):'—'

// Only recorded, performed classes are supplied by teacher.history. Never infer
// classes from the recurring calendar or turn an absent record into a debt.
export function groupTeacherDays(report={}){
 const days=new Map()
 const day=date=>{if(!days.has(date))days.set(date,{date,classes:[],receipts:[],due:0,allocated:0,counts:{}});return days.get(date)}
 for(const row of report.classes||[]){
  const d=day(row.date),key=row.classKind==='PARTIDO'?'PARTIDO':String(row.participants??'UNKNOWN')
  d.classes.push(row);d.due+=Math.round(Number(row.winNet||0)*100);d.counts[key]=(d.counts[key]||0)+1
 }
 for(const row of report.receipts||[]){const d=day(row.activityDate);d.receipts.push(row);d.allocated+=Math.round(Number(row.allocated||0)*100)}
 return [...days.values()].sort((a,b)=>b.date.localeCompare(a.date)).map(d=>({...d,due:d.due/100,allocated:d.allocated/100,pending:(d.due-d.allocated)/100,
  summary:Object.entries(d.counts).sort(([a],[b])=>a.localeCompare(b,undefined,{numeric:true})).map(([p,n])=>n+' '+(n===1?'clase':'clases')+(p==='PARTIDO'?' partido':p==='UNKNOWN'?' sin cantidad de alumnos registrada':' de '+p+' '+(p==='1'?'alumno':'alumnos'))).join(' · ')||'Sin clases registradas en este período'}))
}

export function settlementPreview(balance,form){
 const cash=cents(form.cash),transfer=cents(form.transfer),refund=cents(form.refundCash),credit=Math.round(Number(balance?.credit||0)*100)
 const amounts=Object.entries(form.allocations||{}).filter(([,v])=>v!==''&&cents(v)!==0).map(([date,v])=>({date,amount:cents(v)}))
 const assigned=amounts.reduce((sum,r)=>sum+r.amount,0),received=cash+transfer
 let error=''
 if(!balance||balance.teacherId!==form.teacherId)error=form.teacherId?'Consultando saldos del profesor…':'Seleccioná un profesor.'
 else if(![cash,transfer,refund,...amounts.map(r=>r.amount)].every(Number.isFinite)||cash<0||transfer<0||refund<0)error='Revisá los importes ingresados.'
 else if(refund>0&&(received>0||amounts.length>0||refund>credit))error='La devolución usa sólo saldo a favor y se registra separada de un cobro o una aplicación.'
 else if(amounts.some(r=>{const d=balance.days.find(d=>d.date===r.date),pending=Math.round(Number(d?.pending||0)*100);return !d||(pending>=0?(r.amount<0||r.amount>pending):(r.amount>0||r.amount<pending))}))error='Revisá los importes aplicados: no pueden superar el pendiente de cada fecha.'
 else if(assigned>received+credit)error='El importe aplicado supera el dinero recibido y el saldo a favor disponible.'
 else if(received+refund===0&&amounts.length===0)error='Ingresá lo recibido o aplicá saldo a favor a una fecha.'
 return {valid:!error,error,received:received/100,assigned:assigned/100,creditAfter:(credit+received-refund-assigned)/100,
  pendingByDay:(balance?.days||[]).reduce((s,d)=>s+Math.max(0,Number(d.pending||0)),0),
  netAfter:(Number(balance?.balance||0)*100-received+refund)/100}
}

// Explicit shortcut only: opening a dialog or entering money never allocates it.
// Use cents and keep any explicitly entered negative day compensations.
export function assignSettlement(balance,form,onlyDate){
 const next=onlyDate?{...form.allocations}:Object.fromEntries(Object.entries(form.allocations||{}).filter(([,v])=>Number.isFinite(cents(v))&&cents(v)<0))
 let available=cents(form.cash)+cents(form.transfer)+Math.round(Number(balance.credit||0)*100)
 for(const [date,value] of Object.entries(next))if(date!==onlyDate)available-=cents(value)
 if(!Number.isFinite(available))return form.allocations||{}
 const days=[...balance.days].sort((a,b)=>a.date.localeCompare(b.date))
 for(const d of days){
  if(onlyDate&&d.date!==onlyDate)continue
  if(Number(d.pending)<=0)continue
  const amount=Math.min(Math.max(available,0),Math.round(Number(d.pending)*100))
  next[d.date]=amount?moneyInputValue(amount/100):'';available-=amount
 }
 return next
}

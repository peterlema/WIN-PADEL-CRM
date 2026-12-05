import {formatMoney} from '../money.js'
import './reception-movements.css'
const localTime=value=>value?new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)):'—'
const date=value=>value?String(value).slice(0,10).split('-').reverse().join('/'):'Fecha sin identificar'
export function ActivityLine({day,start,duration,courts=[]}){
 if(!day&&!start&&!courts.length)return null
 const end=start&&duration?Number(start.slice(0,2))*60+Number(start.slice(3,5))+Number(duration):null
 const until=end==null?'':String(Math.floor(end/60)%24).padStart(2,'0')+':'+String(end%60).padStart(2,'0')+(end>=1440?' (+1 día)':'')
 return <span className="rec-activity-line">Actividad: {date(day)}{start?' · '+start.slice(0,5)+(until?'–'+until:''):''}{courts.length?' · '+courts.map(c=>/^C[1-4]$/.test(c)?'Cancha '+c.slice(1)+' ('+c+')':c).join(', '):''}</span>
}
export function PaymentMethod({cash,transfer,mixed,label}){
 const method=mixed||(Number(cash)!==0&&Number(transfer)!==0)?'mixed':Number(transfer)!==0?'transfer':Number(cash)!==0?'cash':'none'
 return <span className={'rec-payment-method '+method}>{method==='mixed'?'Mixto':label||({cash:'Efectivo',transfer:'Transferencia',none:'Sin movimiento de dinero'})[method]}</span>
}
export default function ReceptionMovement({row,onOpen,expanded,label,method}){
 const activity=row.type==='ACTIVITY_EVENT'||row.type==='CLASE'||(row.amount===0&&['RESERVA','ABONO'].includes(row.type))
 return <button className="win-rec-movement rec-movement" onClick={onOpen} aria-expanded={expanded}>
  <span className="rec-charge-time"><strong>{localTime(row.registered_at)}</strong><span>{activity?'Registro':'Hora del cobro'}</span><small>{date(new Date(row.registered_at).toLocaleDateString('sv-SE',{timeZone:'America/Argentina/Buenos_Aires'}))}</small></span>
  <span className="rec-movement-main"><strong className="rec-client">{row.customer_name||row.teacher||'Sin cliente identificado'}</strong>
   <span className="rec-activity-title">{label}{row.status==='VOID'&&<span className="rec-void">Anulado</span>}{row.modified&&<span className="rec-corrected">Corregido</span>}</span>
   <ActivityLine day={row.activity_day||row.activity_date} start={row.activity_start||row.start_time} duration={row.activityDuration||row.duration_min} courts={row.activityCourts||row.courts||[]}/>
   {row.mixed_payment&&<span className="rec-activity-line">Parte {Number(row.transfer)!==0?'transferencia':'efectivo'} del cobro mixto</span>}
   {row.note&&<small className="rec-activity-line">{row.note}</small>}
   <small className="rec-author">Registró: {row.author} · {row.category_label||'Sin categoría'}</small>
  </span>
  <span className="rec-movement-value"><b className={Number(row.amount)<0?'rec-refund':''}>{activity?'Sin movimiento de dinero':formatMoney(row.amount)}</b><PaymentMethod cash={row.cash} transfer={row.transfer} mixed={row.mixed_payment} label={method}/><span className="rec-expand">{expanded?'Ocultar detalle':'Ver detalle y auditoría'}</span></span>
 </button>
}

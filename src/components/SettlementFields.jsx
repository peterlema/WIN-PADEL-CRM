import {useState} from 'react'
import MoneyInput from './MoneyInput.jsx'
import TeacherClassHistory from './TeacherClassHistory.jsx'
import {formatMoney,parseMoneyInput} from '../money.js'
import {assignSettlement,settlementPreview,settlementDate as date} from '../settlementUtils.js'

function Amount({label,value,onChange,...props}){return <label>{label}<MoneyInput value={value} onChange={e=>onChange(e.target.value)} placeholder="0" {...props}/></label>}
export default function SettlementFields({form,balance,onChange,teacherName,onClassesChanged}){
 const [history,setHistory]=useState(false)
 const loaded=balance?.teacherId===form.teacherId,preview=settlementPreview(loaded?balance:null,form)
 const credit=Number(balance?.credit||0),days=loaded?balance.days:[]
 const assignable=loaded&&parseMoneyInput(form.refundCash,{empty:0})===0
 return <section className="settlement-fields" aria-label="Rendición del profesor">
  <div className="settlement-heading"><p>Cobro registrado en la caja de hoy · Jornada {date(form.date)}</p><button type="button" className="win-rec-light" disabled={!form.teacherId} onClick={()=>setHistory(true)}>Ver historial de clases</button></div>
  <div className="settlement-money"><Amount label="Efectivo recibido del profesor ($)" value={form.cash} min={0} onChange={v=>onChange('cash',v)}/><Amount label="Transferencia recibida ($)" value={form.transfer} min={0} onChange={v=>onChange('transfer',v)}/></div>
  {!form.teacherId?<p>Elegí el profesor para ver sus saldos y jornadas pendientes.</p>:!loaded?<p role="status">Consultando saldos del profesor…</p>:<>
   <div className="settlement-balances"><div><span>Pendiente por jornadas</span><strong>{formatMoney(preview.pendingByDay)}</strong></div><div><span>{credit<0?'Aplicado pendiente de respaldo':'Saldo a favor disponible'}</span><strong>{formatMoney(Math.abs(credit))}</strong></div><div><span>{Number(balance.balance)<0?'Saldo neto a favor':'Deuda neta con WIN'}</span><strong>{formatMoney(Math.abs(Number(balance.balance)))}</strong></div></div>
   <div className="settlement-heading"><h3>¿A qué fechas corresponde?</h3><button type="button" className="win-rec-light" disabled={!assignable} onClick={()=>onChange('allocations',assignSettlement(balance,form))}>Asignar recibido a pendientes</button></div>
   <p className="win-rec-muted">Aplicá lo recibido y, si corresponde, el saldo a favor. Podés rendir una parte y dejar el resto pendiente.</p>
   {days.length?<div className="settlement-days"><table><caption>Jornadas pendientes del profesor</caption><thead><tr><th>Fecha de clase</th><th>Pendiente</th><th>Aplicar ($)</th><th>Acción</th></tr></thead><tbody>{days.map(d=><tr key={d.date}><td>{date(d.date)}{Number(d.pending)<0&&<small>A favor del profesor</small>}</td><td className="amount">{formatMoney(d.pending)}</td><td><MoneyInput aria-label={'Aplicar al '+date(d.date)} value={form.allocations[d.date]??''} onChange={e=>onChange('allocations',{...form.allocations,[d.date]:e.target.value})} placeholder="0"/></td><td>{Number(d.pending)>0&&<button type="button" className="win-rec-light" disabled={!assignable} aria-label={'Asignar al '+date(d.date)} onClick={()=>onChange('allocations',assignSettlement(balance,form,d.date))}>Asignar</button>}</td></tr>)}</tbody></table></div>:<p>No hay jornadas pendientes. Lo recibido queda como saldo a favor para próximas clases.</p>}
   <div className="settlement-preview" role="status" aria-live="polite"><span>Recibido hoy <strong>{formatMoney(preview.received,'—')}</strong></span><span>Aplicado a jornadas <strong>{formatMoney(preview.assigned,'—')}</strong></span><span>{preview.creditAfter<0?'Falta respaldar':'Saldo a favor después de aplicar'} <strong>{formatMoney(Math.abs(preview.creditAfter),'—')}</strong></span></div>
   {!preview.valid&&<p className="win-rec-muted">{preview.error}</p>}
   {(credit>0||form.refundCash)&&<details className="settlement-extra"><summary>Devolver saldo a favor en efectivo</summary><p>Usá esta opción sólo si le entregás efectivo al profesor. Se registra separada de un cobro o una aplicación a jornadas.</p><Amount label="Devolución real en efectivo al profesor ($)" min={0} value={form.refundCash} onChange={v=>onChange('refundCash',v)}/></details>}
  </>}
  {parseMoneyInput(form.transfer,{empty:0})>0&&<details className="settlement-extra"><summary>Comprobantes de transferencia</summary><p>Compartí el comprobante en el grupo. Podés registrar su referencia; lo que falte queda como aviso pendiente.</p>{form.receipts.map((r,i)=><div className="ops-allocation" key={i}><label>Referencia del comprobante<input value={r.reference} maxLength={200} onChange={e=>onChange('receipts',form.receipts.map((x,j)=>j===i?{...x,reference:e.target.value}:x))}/></label><Amount label="Parte aplicada a este concepto ($)" min={0} value={r.amount} onChange={v=>onChange('receipts',form.receipts.map((x,j)=>j===i?{...x,amount:v}:x))}/><button type="button" className="win-rec-light" onClick={()=>onChange('receipts',form.receipts.filter((_,j)=>j!==i))}>Quitar</button></div>)}<button type="button" className="win-rec-light" onClick={()=>onChange('receipts',[...form.receipts,{reference:'',amount:''}])}>+ Comprobante</button></details>}
  {history&&<TeacherClassHistory teacherId={form.teacherId} teacherName={teacherName} initialDate={form.date} onChanged={onClassesChanged} onClose={()=>setHistory(false)}/>}
 </section>
}

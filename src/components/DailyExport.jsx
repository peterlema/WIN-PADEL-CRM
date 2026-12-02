import {useRef,useState} from 'react'
import {callApi} from '../api.js'
import {formatMoney} from '../money.js'
import {downloadWorkbook} from '../xlsxExport.js'
import {Table,Fold} from './AdminReportUI.jsx'
const labels={SALE:'Ingresos',DEPOSIT:'Ingresos',REFUND:'Devoluciones',EXPENSE:'Egresos',CASH:'Efectivo',TRANSFER:'Transferencia',CARD:'Tarjeta',COURTS:'Canchas',ACADEMY:'Academia',GENERAL:'General',SHOP:'Tienda',EVENTS:'Eventos',RESERVA:'Reservas',ABONO:'Abonos',RENDICION:'Rendiciones',TIENDA:'Tienda',OTRO:'Otros ingresos'}
export default function DailyExport(){
 const [date,setDate]=useState(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date()))
 const [pack,setPack]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[confirmed,setConfirmed]=useState(false),[message,setMessage]=useState('')
 const request=useRef(crypto.randomUUID()),epoch=useRef(0)
 function changeDate(value){epoch.current++;setDate(value);setPack(null);setConfirmed(false);setError('');setMessage('');request.current=crypto.randomUUID()}
 async function load(){const run=++epoch.current;setBusy(true);setError('');setMessage('');setPack(null);try{const r=await callApi('ops.daily.preview',{date});if(run===epoch.current){setPack(r);setConfirmed(false);request.current=crypto.randomUUID()}}catch(e){if(run===epoch.current)setError(e.message)}finally{setBusy(false)}}
 async function generate(){if(busy||!pack)return;setBusy(true);setError('');try{
  const r=await callApi('ops.daily.export',{date:pack.date,requestId:request.current,fingerprint:pack.fingerprint,confirmReexport:confirmed})
  downloadWorkbook('WIN_Asiento_Recepcion_'+r.date+'.xlsx','Asiento diario',['Fecha de cobro','Tipo','Unidad','Categoría','Subcategoría / profesor','Medio','Importe','Movimientos','Versión'],r.rows.map(x=>[r.date,labels[x.kind]||x.kind,labels[x.unit]||x.unit,labels[x.category]||x.category,x.subcategory,labels[x.method]||x.method,Number(x.amount),Number(x.movements),r.fingerprint]))
  setMessage(r.alreadyGenerated?'Descargaste la misma versión ya generada. Si ya la pegaste en Excel, no vuelvas a sumarla.':'Asiento generado. Se conservó una referencia en la auditoría de la jornada.')
  setPack({...r,changed:false,previous:{fingerprint:r.fingerprint}});setConfirmed(false);request.current=crypto.randomUUID()
 }catch(e){setError(e.message)}finally{setBusy(false)}}
 return <Fold title="Asiento diario de Recepción para Excel" defaultOpen={false}>
  <p>Agrupa los cobros y egresos por jornada de caja, categoría y medio. Los retiros se informan aparte. El Bar mantiene su caja independiente.</p>
  <label>Jornada del asiento<input type="date" value={date} disabled={busy} onChange={e=>changeDate(e.target.value)}/></label>
  <button className="admin-outline" disabled={busy||!date} onClick={load}>Revisar asiento diario</button>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {pack&&<>
   <p>Ingresos {formatMoney(pack.totals.collected)} · Egresos {formatMoney(pack.totals.expenses)} · Neto {formatMoney(pack.totals.result)} · Retiros {formatMoney(pack.totals.withdrawals)}</p>
   {pack.blocked&&<p role="status">{pack.blocked}</p>}
   {pack.previous&&<p>{pack.changed?'La jornada cambió desde la última exportación.':'Esta versión ya fue generada. Descargarla otra vez no crea asientos nuevos.'}</p>}
   {pack.changed&&<label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>{setConfirmed(e.target.checked);request.current=crypto.randomUUID()}}/>Revisé qué asientos ya se pegaron en Excel; voy a conciliar esta nueva versión.</label>}
   <Table caption="Asientos de Recepción" head={['Tipo','Unidad','Categoría','Subcategoría / profesor','Medio','Importe']} rows={pack.rows.map(r=>[labels[r.kind]||r.kind,labels[r.unit]||r.unit,labels[r.category]||r.category,r.subcategory,labels[r.method]||r.method,formatMoney(r.amount)])}/>
   <button className="admin-outline" disabled={busy||!!pack.blocked||(pack.changed&&!confirmed)} onClick={generate}>Descargar asiento diario (Excel)</button>
   <button className="admin-outline" disabled={busy} onClick={()=>downloadWorkbook('WIN_Detalle_Recepcion_'+pack.date+'.xlsx','Movimientos',['ID de movimiento','Fecha de cobro','Fecha de actividad','Tipo','Medio','Importe','Concepto','Responsable'],pack.detail.map(r=>[r.id,r.business_date,r.activity_date,labels[r.operation_type]||r.operation_type,labels[r.payment_method]||r.payment_method,Number(r.amount_signed),r.note,r.author]))}>Descargar detalle para conciliar</button>
  </>}
 </Fold>
}

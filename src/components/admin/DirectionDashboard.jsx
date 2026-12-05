import {useEffect,useState} from 'react'
import {Fold,Table} from '../AdminReportUI.jsx'
import {money} from '../../adminPresentation.js'
import {callApi} from '../../api.js'
import {ZONE} from '../../calendarUtils.js'
import {areas, barFigures, change, clubFigures, kindLabels, numeric, numericTotal, unitFigures} from './directionData.js'
import {exportDirectionMetrics, exportDirectionTable} from './directionExport.js'
import './direction.css'

const number = new Intl.NumberFormat('es-AR', {maximumFractionDigits:2})
const percent = new Intl.NumberFormat('es-AR', {maximumFractionDigits:1, signDisplay:'exceptZero'})
const formatter = kind => kind === 'count' ? value => value == null ? 'Sin datos' : number.format(value) : money
const labelFor = value => kindLabels[value] || value || 'Sin categoría'
const saleDate = new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'})

function metric(label, now, prior, note, kind = 'money') {
 return {label, now:now ?? null, prior:prior ?? null, note, kind}
}

function Comparison({item}) {
 const {amount,percent:ratio} = change(item.now,item.prior)
 if (amount === null) return null
 if (amount === 0) return <span className="direction-variation">Sin variación</span>
 const format = formatter(item.kind)
 return <span className="direction-variation">
  {amount > 0 && '+'}{format(amount)} · {ratio === null ? 'Sin base anterior' : percent.format(ratio)+'%'}
 </span>
}

function Metrics({items}) {
 return <dl className="direction-metrics">
  {items.map(item=><div className="direction-metric" key={item.label}>
   <dt>{item.label}</dt>
   <dd>{formatter(item.kind)(item.now)}</dd>
   {item.note&&<dd className="direction-note">{item.note}</dd>}
   {item.prior!==null&&<dd className="direction-reference">Anterior {formatter(item.kind)(item.prior)} <Comparison item={item}/></dd>}
  </div>)}
 </dl>
}

function DetailTable({title, columns, rows, context, defaultColumns}) {
 return <section className="direction-panel" aria-label={title}>
  <div className="direction-line">
   <h3>{title}</h3>
   {rows.length>0&&<button type="button" className="admin-outline"
    onClick={()=>exportDirectionTable(title,columns.map(c=>c[0]),rows,context)}>Exportar tabla Excel</button>}
  </div>
  <Table caption={title} head={columns.map(c=>c[0])} defaultColumns={defaultColumns}
   rows={rows.map(row=>row.map((value,i)=>columns[i][1]?formatter(columns[i][1])(value):value))}/>
 </section>
}

function UnitComparison({units, context, onNavigate}) {
 const [indicator,setIndicator] = useState('collected')
 const indicators={collected:'Cobros netos',expenses:'Gastos registrados',net:'Neto por actividad'}
 const selected=indicators[indicator]
 const plotted=units.filter(row=>row.now[indicator]!==null&&(indicator!=='net'||['courts','academy','events'].includes(row.area.id)))
 const max = Math.max(1,...plotted.flatMap(row=>[Math.abs(row.now[indicator]),Math.abs(row.prior?.[indicator] ?? 0)]))
 const chartRows = plotted.map(({area,now,prior})=>[area.label,now[indicator],prior?.[indicator] ?? null])
 return <section className="direction-panel" aria-label="Comparación por unidad">
  <div className="direction-line">
   <h3>Comparación por unidad</h3>
   <div className="direction-compare"><label htmlFor="direction-unit-indicator">Indicador</label><select id="direction-unit-indicator" value={indicator} onChange={e=>setIndicator(e.target.value)}>
    {Object.entries(indicators).map(([value,label])=><option key={value} value={value}>{label}</option>)}
   </select></div>
   {chartRows.length>0&&<button type="button" className="admin-outline"
    onClick={()=>exportDirectionTable('Comparación por unidad',['Unidad',selected,'Comparación'],chartRows,context)}>Exportar unidades Excel</button>}
  </div>
  <p className="direction-key"><span>Actual</span> <span>Comparación</span></p>
  <ul className="direction-unit-chart" role="list" aria-label={'Comparación por unidad · '+selected}>
   {plotted.map(({area,now,prior})=><li key={area.id}>
    <button type="button" className="direction-unit-link" onClick={()=>onNavigate(area.id)}>{area.label}</button>
    <div className="direction-track" aria-hidden="true">{[now[indicator],prior?.[indicator]].map((value,index)=>
     <span key={index} style={{'--bar-size':Math.abs(value ?? 0)/max*50+'%'}} data-negative={value<0}/>)}</div>
    <div className="direction-unit-values"><strong>{money(now[indicator])}</strong><span>{money(prior?.[indicator])}</span></div>
   </li>)}
  </ul>
 </section>
}

function UnitDetails({area, figures, report, bar, context}) {
 const categories = figures.records?.map(row=>[
  labelFor(row.category),labelFor(row.kind),numeric(row.count),
  ['SALE','DEPOSIT','REFUND'].includes(row.kind)?numeric(row.collected):null,
  row.kind==='EXPENSE'?numeric(row.expenses):null
 ]) || []
 return <>
  <DetailTable title="Categorías del período" context={context}
   columns={ [['Categoría'],['Movimiento'],['Cantidad','count'],['Cobrado','money'],['Gastos','money']] } rows={categories}/>
  {area.id==='courts'&&<DetailTable title="Actividad por tipo de reserva" context={context}
   columns={ [['Tipo'],['Actividades','count'],['Horas-cancha','count'],['Neto WIN','money'],['Sin precio','count']] }
   rows={area.types.map(type=>{
    const entry = figures.activity?.find(row=>row.type===type)
    return [labelFor(type),numeric(entry?.count),numeric(entry?.hours),numeric(entry?.net),numeric(entry?.unknown_price)]
   })}/>}
  {area.id==='events'&&<DetailTable title="Ediciones de eventos" context={context}
   columns={ [['Jornada'],['Evento'],['Participantes','count'],['Canchas'],['Neto WIN','money'],['Por participante','money'],['Por hora-cancha','money']] }
   rows={(report.events||[]).map(e=>[e.activity_date,e.note,numeric(e.participants),e.courts?.join(', '),numeric(e.win_net),numeric(e.per_participant),numeric(e.per_court_hour)])}/>}
  {area.id==='bar'&&bar?.products?.length>0&&<DetailTable title="Productos vendidos" context={context}
   columns={ [['Producto'],['Unidades','count'],['Venta','money'],['Costo informado','money'],['Sin costo','count'],['Costo estimado','count']] }
   rows={bar.products.map(p=>[p.name,numeric(p.units),numeric(p.revenue),numeric(p.cost),numeric(p.unknown_units),numeric(p.estimated_units)])}/>}
 </>
}

function ShopCosts({context}) {
 const {start,end}=context.current
 const [state,setState]=useState(null)
 const key=start+' '+end
 useEffect(()=>{
  let alive=true
  callApi('shop.cash',{start,end}).then(result=>{
   if(!alive)return
   if(Array.isArray(result.sales))setState({key,sales:result.sales})
   else setState({key,error:'La consulta no devolvió el detalle de ventas.'})
  }).catch(e=>{if(alive)setState({key,error:e.message})})
  return()=>{alive=false}
 },[start,end,key])
 const current=state?.key===key?state:null
 if(!current)return <p role="status" className="direction-method">Consultando ventas de Shop…</p>
 if(current.error)return <p role="status" className="direction-method">{current.error} Podés volver a consultar con Actualizar reportes.</p>
 const rows=current.sales.flatMap(sale=>(sale.items||[]).map(item=>[
  Number.isFinite(Date.parse(sale.created_at))?saleDate.format(new Date(sale.created_at)):null,
  item.label,item.sku_snapshot,item.category_snapshot,numeric(item.quantity),numeric(item.unit_price),
  numeric(item.unit_cost),numeric(item.amount)
 ]))
 return <>
  {current.sales.length>=500&&<p className="direction-method">La consulta muestra hasta las 500 ventas más recientes del período. Acotá las fechas para revisar más detalle.</p>}
  <DetailTable title="Costos por artículo vendido" context={context} defaultColumns={[0,1,4,5,6,7]}
   columns={ [['Fecha de registro'],['Producto'],['SKU'],['Categoría'],['Cantidad','count'],['Precio unitario','money'],['Costo unitario','money'],['Importe vendido','money']] }
   rows={rows}/>
 </>
}

function barMetrics({now,prior}) {
 const fields = [
  ['sales','Ventas generadas','Por fecha de venta'],
  ['collected','Cobros de pedidos','Netos · por fecha de cobro'],
  ['cogs','Costo de mercadería vendida',now?.costStatus],
  ['grossMargin','Margen bruto informado',now?.costStatus],
  ['expenses','Gastos operativos de Bar','Incluye compensaciones'],
  ['supplierPayments','Pagos a proveedores','Salida de fondos'],
  ['withdrawals','Retiros de Bar','Salida de fondos'],
  ['pending','Saldo pendiente de pedidos del período','Según los pedidos del período'],
 ]
 return fields.map(([key,label,note])=>metric(label,now?.[key],prior?.[key],note))
}

export default function DirectionDashboard({section, report, prior, bounds, previous, coverageStatus, barState, onNavigate, onFinance, refresh}) {
 const summary = section === 'summary'
 const area = areas.find(a=>a.id===section)
 if (section==='gym') return <section className="direction-panel"><h3>Gimnasio</h3><p>Unidad futura. Los indicadores estarán disponibles cuando se incorpore su operación al sistema.</p></section>
 if (!summary && !area) return null
 const context = {id:section,label:summary?'Resumen general':area.label,current:bounds,previous}
 const oldReport = coverageStatus==='complete' ? prior : null
 const bar = barFigures(barState.current), lastBar = oldReport ? barFigures(barState.prior) : null
 const clubs = clubFigures(report), lastClub = clubFigures(oldReport)
 const units = areas.filter(a=>a.id!=='gym').map(a=>({area:a,now:unitFigures(report,a),prior:unitFigures(oldReport,a)}))
 const unit = units.find(u=>u.area.id===section)
 let items
 if (summary) {
  items = [
   metric('Actividad generada para WIN',clubs.activityNet,lastClub.activityNet,clubs.partial?'Importe parcial · hay actividad sin valor confirmado':'Por fecha de actividad'),
   metric('Dinero cobrado',clubs.collected,lastClub.collected,'Neto de devoluciones · por fecha de cobro'),
   metric('Gastos registrados',clubs.expenses,lastClub.expenses,'Por fecha del movimiento'),
   metric('Costo de ventas informado de Bar',bar?.cogs,lastBar?.cogs,bar?.costStatus||'Cobertura informada por Bar'),
   metric('Pagos a proveedores de Bar',bar?.supplierPayments,lastBar?.supplierPayments,'Cobertura informada por Bar'),
   metric('Retiros',clubs.withdrawals,lastClub.withdrawals,'Separados del resultado de caja'),
   metric('Resultado de caja registrado',clubs.cashResult,lastClub.cashResult,'Cobros netos menos gastos registrados'),
   metric('Resultado económico del club',null,null,'Requiere el informe económico consolidado'),
  ]
 } else if (section==='bar') {
  items = barMetrics({now:bar,prior:lastBar})
 } else {
  const {now,prior:old} = unit
  items = [
   ...(area.types.length&&section!=='shop'?[
    metric('Actividad realizada',now.count,old.count,'Por fecha de actividad','count'),
    metric('Neto generado para WIN',now.net,old.net,now.partial?'Importe parcial · hay actividad sin valor confirmado':'Por fecha de actividad'),
   ]:[]),
   ...(section==='academy'?[
    metric('Remuneración por profesor',numericTotal(report.academy,'remuneration'),numericTotal(oldReport?.academy,'remuneration'),'Por fecha de clase · docentes identificados'),
   ]:[]),
   metric('Cobros netos',now.collected,old.collected,'Por fecha del cobro'),
   metric('Devoluciones',now.refunds,old.refunds,'Incluidas en cobros netos'),
   metric('Gastos registrados',now.expenses,old.expenses,'Por fecha del movimiento'),
  ]
 }
 const notes = {
  summary:'El resultado de caja mide los movimientos registrados. La utilidad económica del club requiere completar costos, gastos devengados e imputaciones por unidad.',
  courts:'La actividad reúne fechas realizadas. Los cobros de Canchas incluyen anticipos y corresponden a su jornada de cobro.',
  academy:'La actividad muestra la participación del club. Abajo se pueden consultar bruto, remuneración, rendiciones y saldos por profesor.',
  bar:'El margen bruto usa las ventas con costo informado. Pagos a proveedores, gastos y retiros tienen su propia fecha de movimiento.',
  shop:'Los cobros provienen del consolidado. El detalle muestra el costo congelado por artículo. El costo de ventas y el margen de todo el período requieren un informe agregado de Shop.',
  events:'El detalle incluye ediciones realizadas. Los cobros y devoluciones se muestran según cuándo ingresaron o salieron los fondos.',
  general:'Incluye movimientos clasificados en General. Para ver rubros como alquiler, sueldos o impuestos hace falta que estén identificados en los registros.',
 }
 return <div className="direction">
  <section className="direction-panel direction-overview" aria-label={context.label}>
   <div className="direction-line">
    <h3>{context.label}</h3>
    <button type="button" className="admin-outline" onClick={()=>exportDirectionMetrics(items,context)}>Exportar indicadores Excel</button>
   </div>
   <Metrics items={items}/>
   <p className="direction-method">{notes[section]}</p>
   {(summary||section==='bar')&&barState.loading&&<p role="status" className="direction-method">Consultando finanzas de Bar…</p>}
   {(summary||section==='bar')&&barState.error&&<p role="status" className="direction-method">{barState.error}</p>}
   {!summary&&<div className="direction-line">
    <button type="button" className="admin-outline" onClick={()=>onFinance(area.unit)}>Ver movimientos en Finanzas</button>
    {section==='courts'&&<button type="button" className="admin-outline" onClick={()=>onNavigate('occupancy')}>Ver ocupación de canchas</button>}
   </div>}
   {summary&&<div className="direction-shortcuts">
    <button type="button" className="admin-outline" onClick={()=>onNavigate('evolution')}>Ver evolución</button>
    <button type="button" className="admin-outline" onClick={()=>onNavigate('occupancy')}>Ver ocupación</button>
   </div>}
   {section==='bar'&&<button type="button" className="admin-outline" onClick={()=>onNavigate('barEmployees')}>Ver ventas a empleados</button>}
  </section>
  {summary?<><UnitComparison units={units} context={context} onNavigate={onNavigate}/>
   <Fold title="Resultados por unidad">
    <p className="direction-method">El costo de Bar corresponde a mercadería vendida. En Academia se informa la remuneración de los profesores identificados. El margen de Bar cubre las ventas con costo registrado e incluye estimaciones cuando las hay.</p>
    <DetailTable title="Indicadores por unidad" context={context}
     columns={ [['Unidad'],['Neto por actividad','money'],['Ventas generadas','money'],['Cobros netos','money'],['Costos informados','money'],['Gastos registrados','money'],['Margen bruto','money']] }
     rows={units.map(({area,now})=>[
      area.label,['courts','academy','events'].includes(area.id)?now.net:null,area.id==='bar'?bar?.sales??null:null,now.collected,
      area.id==='bar'?bar?.cogs??null:area.id==='academy'?numericTotal(report.academy,'remuneration'):null,
      now.expenses,area.id==='bar'?bar?.grossMargin??null:null,
     ])}/>
   </Fold></>
   :<><UnitDetails area={area} figures={unit.now} report={report} bar={barState.current} context={context}/>
    {section==='shop'&&<ShopCosts key={refresh} context={context}/>}</>}
 </div>
}

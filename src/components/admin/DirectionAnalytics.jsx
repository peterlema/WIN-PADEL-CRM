import {useMemo,useState} from 'react'
import {Bars, ReportViews, Table} from '../AdminReportUI.jsx'
import {displayDate,money} from '../../adminPresentation.js'
import {change} from './directionData.js'
import {courts,documentedUse,evolutionRows,measures,occupancyFigures} from './directionAnalytics.js'
import {exportDirectionTable} from './directionExport.js'

const number = new Intl.NumberFormat('es-AR',{maximumFractionDigits:2})
const hours = value => value == null ? 'Sin datos' : number.format(value)+' h'
const asPercent = value => value == null ? 'Sin datos' : number.format(value)+'%'
const dateSpan = (start,end) => start===end ? displayDate(start) : displayDate(start)+' – '+displayDate(end)
const clockDuration = value => {
 const minutes=Math.round(value*60)
 return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0')
}

export function DirectionEvolution({daily,prior,previous,context,completeMonth,onPeriod}) {
 const [group,setGroup]=useState('day'),[indicator,setIndicator]=useState('collected')
 const active=measures.find(m=>m.id===indicator)
 const rows=useMemo(()=>evolutionRows(daily,group,completeMonth?prior:null),[daily,group,completeMonth,prior])
 const plot=rows.map(row=>({...row,comparisonAvailable:row.comparisonAvailable&&row.previous?.[indicator]!=null})).filter(row=>row[indicator]!=null)
 const headers=['Desde','Hasta','Comparación desde','Comparación hasta',
  ...measures.flatMap(m=>[m.label+' actual',m.label+' comparado']),
  'Variación de '+active.label.toLowerCase(),'Variación (%)','Cobertura de comparación']
 function exportRows() {
  exportDirectionTable('Evolución por '+({day:'día',week:'semana',month:'mes'}[group]),headers,rows.map(row=>{
   const delta=change(row[indicator],row.previous?.[indicator])
   return [row.date,row.endDate,row.previousDate,row.previousEnd,
    ...measures.flatMap(m=>[row[m.id],row.previous?.[m.id]??null]),delta.amount,delta.percent,row.comparisonAvailable?'Disponible':'Sin base completa']
  }),context)
 }
 return <section className="direction-panel" aria-labelledby="direction-evolution">
  <div className="direction-line">
   <h3 id="direction-evolution">Evolución del club</h3>
   <button type="button" className="admin-outline" disabled={!rows.length} onClick={exportRows}>Exportar evolución Excel</button>
  </div>
  <div className="direction-analytics-toolbar">
   <div className="admin-periods" role="group" aria-label="Agrupación de la evolución">
    {[['day','Días'],['week','Semanas'],['month','Meses']].map(([id,label])=>
     <button type="button" key={id} aria-pressed={group===id} onClick={()=>setGroup(id)}>{label}</button>)}
   </div>
   <div className="direction-compare"><label htmlFor="direction-evolution-measure">Indicador</label>
    <select id="direction-evolution-measure" value={indicator} onChange={e=>setIndicator(e.target.value)}>
     {measures.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
    </select>
   </div>
  </div>
  <p className="direction-method">Actividad por fecha realizada. Cobros netos y gastos por fecha de movimiento. Período de comparación {dateSpan(previous.start,previous.end)}.</p>
  <ReportViews id="direction-evolution"
   chart={<Bars category rows={plot} field={indicator} onSelect={onPeriod} label={active.label+' · '+({day:'días',week:'semanas',month:'meses'}[group])}/>}
   table={<Table caption="Evolución por período" defaultColumns={[0,1,2,3,4,5,6]} head={['Período','Neto WIN','Cobros netos','Gastos','Período comparado','Importe comparado','Variación','Variación (%)']}
    rows={rows.map(row=>{
     const delta=change(row[indicator],row.previous?.[indicator])
     return [<button type="button" className="admin-outline" onClick={()=>onPeriod(row.date,row.endDate)}>{dateSpan(row.date,row.endDate)}</button>,
      money(row.activityNet),money(row.collected),money(row.expenses),dateSpan(row.previousDate,row.previousEnd),money(row.previous?.[indicator]),money(delta.amount),delta.percent===null?null:Number(delta.percent.toFixed(1))]
    })}/>}/>
 </section>
}

export function DirectionOccupancy({report,prior,context,onConfigure}) {
 const current=occupancyFigures(report),previous=occupancyFigures(prior)
 const use=useMemo(()=>documentedUse(report.resources??[]),[report.resources])
 const figures=[
  ['Horas-cancha documentadas',current.hours,previous.hours,hours],
  ['Capacidad configurada',current.capacity,previous.capacity,hours],
  ['Ocupación física',current.rate,previous.rate,asPercent],
  ['Neto WIN por hora-cancha',current.netPerHour,previous.netPerHour,money],
 ]
 const details=use.days.map(row=>[row.date,...row.hours.map(value=>Number(value.toFixed(2))),Number(row.total.toFixed(2))])
 const displayHours=use.days.map(row=>[row.date,...row.hours.map(clockDuration),clockDuration(row.total)])
 function exportUse() {
  exportDirectionTable('Horas documentadas por cancha',['Jornada',...courts,'Total horas'],details,context)
 }
 function exportIndicators() {
  exportDirectionTable('Ocupación y rendimiento',['Indicador','Actual','Comparado','Comparación desde','Comparación hasta'],
   figures.map(([label,now,before])=>[label,now,before,context.previous.start,context.previous.end]),context)
 }
 return <div className="direction">
  <section className="direction-panel" aria-labelledby="direction-occupancy">
   <div className="direction-line">
    <h3 id="direction-occupancy">Ocupación y rendimiento</h3>
    <button type="button" className="admin-outline" onClick={exportIndicators}>Exportar ocupación Excel</button>
   </div>
   <dl className="direction-metrics">
    {figures.map(([label,now,before,format])=><div className="direction-metric" key={label}>
     <dt>{label}</dt><dd>{format(now)}</dd>{before!==null&&<dd className="direction-reference">Comparado {format(before)}</dd>}
    </div>)}
   </dl>
   {current.missing>0&&<p className="direction-method">Falta disponibilidad para {number.format(current.missing)} combinaciones de cancha y jornada.</p>}
   {current.incomplete&&<p className="direction-method">Hay actividades con horario o cancha incompletos. Las horas documentadas representan la cobertura disponible.</p>}
   <p className="direction-method">El rendimiento usa el neto WIN del informe por hora-cancha ocupada. La ocupación física requiere capacidad real registrada.</p>
   <button type="button" className="admin-outline" onClick={onConfigure}>Ver disponibilidad real</button>
  </section>
  <section className="direction-panel" aria-labelledby="direction-court-use">
   <div className="direction-line">
    <h3 id="direction-court-use">Uso documentado por cancha</h3>
    <button type="button" className="admin-outline" disabled={!details.length} onClick={exportUse}>Exportar horas por cancha Excel</button>
   </div>
   {use.incomplete>0&&<p className="direction-method">{use.incomplete} recursos sin intervalo válido quedan fuera de la tabla.</p>}
   <p className="direction-method">El detalle une intervalos solapados por cancha. Las actividades que cruzan medianoche conservan su jornada operativa.</p>
   <Table caption="Horas documentadas por cancha" head={['Jornada',...courts,'Total horas']} rows={displayHours}/>
  </section>
 </div>
}

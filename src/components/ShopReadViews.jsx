import {useEffect,useMemo,useState} from 'react'
import {callApi} from '../api.js'
import {formatMoney} from '../money.js'
import {downloadWorkbook} from '../xlsxExport.js'
import {Table,Bars,ReportViews} from './AdminReportUI.jsx'
import {shopToday,shopDate,shopDay,shopMethods,shopPeriodError,filterShopSales,summarizeShopSales} from '../shopPresentation.js'
const money=n=>formatMoney(n,'Sin confirmar')
const units=s=>(s.items||[]).reduce((n,i)=>n+Number(i.quantity),0)
export function ShopSaleDetail({sale}){
 return <><dl className="shop-sale-summary">
  {Object.entries({'Venta':sale.id,'Fecha y hora':shopDate(sale.created_at),'Cliente':sale.customer_name||'Sin identificar','Responsable':sale.author,'Medio original':shopMethods[sale.method],'Importe original':money(sale.total),'Movimiento de caja':sale.cash_movement_id,'Solicitud':sale.request_id}).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
 </dl><Table caption="Productos de la venta" defaultColumns={[0,1,2,3,4]} head={['Producto / variante','Cantidad','Precio unitario histórico','Importe','Costo unitario histórico','SKU histórico','Categoría histórica','Subcategoría histórica']} rows={(sale.items||[]).map(i=>[i.label,Number(i.quantity),money(i.unit_price),money(i.amount),money(i.unit_cost),i.sku_snapshot,i.category_snapshot,i.subcategory_snapshot])}/>
 {sale.note&&<p>Observación: {sale.note}</p>}<p className="shop-help">Los precios y costos son los conservados al vender. El medio original no reemplaza una consulta de movimientos posteriores de caja.</p></>
}
export default function ShopReadViews({mode,onOpen,refresh=0}){
 const [start,setStart]=useState(shopToday),[end,setEnd]=useState(shopToday),[query,setQuery]=useState(''),[method,setMethod]=useState(''),[category,setCategory]=useState(''),[group,setGroup]=useState('day')
 const [state,setState]=useState({loading:true,data:null,error:''})
 const periodError=shopPeriodError(start,end)
 useEffect(()=>{
  let live=true
  setState({loading:!periodError,data:null,error:periodError})
  if(!periodError)callApi('shop.cash',{start,end}).then(data=>{if(live)setState({loading:false,data,error:''})}).catch(e=>{if(live)setState({loading:false,data:null,error:e.message})})
  return()=>{live=false}
 },[start,end,refresh,periodError])
 const data=state.data,sales=data?.sales||[]
 const filtered=useMemo(()=>filterShopSales(sales,{query,method,category}),[sales,query,method,category])
 const summary=useMemo(()=>summarizeShopSales(filtered,group),[filtered,group])
 const partial=sales.length>=500,dirty=!!(query||method||category)
 const head=['Fecha y hora','Venta','Cliente','Medio original','Importe original','Unidades','Responsable','Observación','Solicitud','Movimiento de caja']
 const exportRows=filtered.map(s=>[shopDate(s.created_at),s.id,s.customer_name||'Sin identificar',shopMethods[s.method],Number(s.total),units(s),s.author,s.note,s.request_id,s.cash_movement_id])
 const exportSales=()=>downloadWorkbook(`Shop-${start}-${end}${partial?'-parcial':''}.xlsx`,'Ventas cargadas',head,exportRows)
 return <section className="admin-card shop-read-view"><div className="admin-section-head"><h3>{mode==='history'?'Historial de ventas':'Reportes Shop'}</h3><button type="button" className="admin-outline" disabled={!data||!filtered.length} onClick={exportSales}>Exportar ventas cargadas</button></div>
 <div className="admin-dates"><label>Desde<input aria-label="Desde Shop" type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Hasta<input aria-label="Hasta Shop" type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
 <p className="shop-help">Período por jornada de Caja Recepción. Las fechas y horas se muestran en Buenos Aires.</p>
 <details className="shop-filters"><summary>Filtros de ventas{dirty?' · aplicados':''}</summary><div className="shop-filter"><input aria-label="Buscar ventas Shop" type="search" placeholder="Cliente, producto, SKU, venta o responsable" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Medio de ventas Shop" value={method} onChange={e=>setMethod(e.target.value)}><option value="">Todos los medios</option>{['CASH','TRANSFER'].map(m=><option key={m} value={m}>{shopMethods[m]}</option>)}</select><select aria-label="Categoría de ventas Shop" value={category} onChange={e=>setCategory(e.target.value)}><option value="">Todas las categorías históricas</option>{[...new Set(sales.flatMap(s=>(s.items||[]).map(i=>i.category_snapshot)))].filter(Boolean).sort().map(c=><option key={c}>{c}</option>)}</select><button type="button" className="admin-outline" onClick={()=>{setQuery('');setMethod('');setCategory('')}}>Limpiar filtros</button></div></details>
 {state.loading&&<p role="status">Cargando ventas…</p>}{state.error&&<p role="alert" className="admin-error">{state.error}</p>}
 {data&&<>{partial&&<p role="status" className="shop-notice">Vista posiblemente parcial: el servidor entrega hasta 500 ventas. Los indicadores, filtros y exportaciones usan sólo las ventas cargadas. Reducí el período para revisar el detalle.</p>}
 <p>{filtered.length} ventas seleccionadas de {sales.length} cargadas. {category&&'La categoría selecciona ventas completas que contienen esa categoría.'}</p>
 {mode==='reports'&&<>
 <div className="admin-stats">{[['Importe original de ventas seleccionadas',money(summary.total)],['Operaciones seleccionadas',summary.count],['Unidades seleccionadas',summary.units],['Ticket original promedio',money(summary.average)]].map(([key,value])=><div key={key} className="admin-stat"><small>{key}</small><strong>{value}</strong></div>)}</div>
 <details><summary>Dinero en caja · período completo, sin filtros de ventas</summary><p>Efectivo {money(data.totals.cash)} · Transferencias {money(data.totals.transfer)} · Neto de movimientos {money(data.totals.net)}. Incluye los tipos de movimientos registrados como Shop, no sólo ventas.</p></details>
 <p className="shop-help">Los importes de venta son originales. Descuentos, devoluciones, costo total vendido, ganancia bruta, margen, inventario valorizado y resultado económico requieren el reporte financiero validado del servidor. No se muestran como cero. {summary.missingCosts>0&&`${summary.missingCosts} renglones tienen costo histórico sin confirmar.`}</p>
 <div className="admin-periods" aria-label="Agrupación Shop">{[['day','Diaria'],['week','Semanal'],['month','Mensual']].map(([id,label])=><button key={id} type="button" aria-pressed={group===id} onClick={()=>setGroup(id)}>{label}</button>)}</div>
 <p className="shop-help">Evolución por fecha de venta en Buenos Aires; semanas desde el lunes. Sólo fechas con ventas dentro de la selección.</p>
 <ReportViews id="shop-sales" chart={<Bars category compare={false} rows={summary.evolution} field="total" label="Importe original de ventas"/>} table={<Table caption="Evolución de ventas Shop" head={['Fecha / inicio de período','Operaciones','Unidades','Importe original']} rows={summary.evolution.map(r=>[shopDay(r.date),r.count,r.units,money(r.total)])}/>}/>
 <Table caption="Productos vendidos Shop" head={['Producto histórico','Unidades','Importe original']} rows={summary.products.map(p=>[p.label,p.units,money(p.total)])}/>
 <Table caption="Categorías vendidas Shop" head={['Categoría histórica','Unidades','Importe original']} rows={summary.categories.map(c=>[c.label,c.units,money(c.total)])}/>
 </>}
 <Table caption="Ventas Shop" defaultColumns={[0,1,2,3,4,5]} head={['Fecha y hora','Cliente','Medio original','Importe original','Unidades','Acciones','Responsable','Venta']} rows={filtered.map(s=>[shopDate(s.created_at),s.customer_name||'Sin identificar',shopMethods[s.method],money(s.total),units(s),<button type="button" className="admin-outline" onClick={()=>onOpen(s)}>Ver venta</button>,s.author,s.id])}/>
 <p className="shop-help">La exportación respeta los filtros de ventas de arriba e incluye todas las ventas seleccionadas, aunque la tabla esté paginada. La búsqueda de la tabla sólo afecta esa tabla.</p></>}
 </section>
}

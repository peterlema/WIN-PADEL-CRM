import {periodBounds, comparisonBounds} from '../../adminPeriods.js'
import {alignDays} from '../../adminComparisons.js'

export const areas = [
 {id:'courts', label:'Reservas y abonos', unit:'COURTS', types:['RESERVA','ABONO']},
 {id:'academy', label:'Academia', unit:'ACADEMY', types:['CLASE']},
 {id:'bar', label:'Bar', unit:'CAFE_BAR', types:[]},
 {id:'shop', label:'Shop', unit:'SHOP', types:['TIENDA']},
 {id:'events', label:'Eventos', unit:'EVENTS', types:['EVENTO']},
 {id:'general', label:'Gastos generales', unit:'GENERAL', types:[]},
 {id:'gym', label:'Gimnasio', unit:'GYM', types:[]},
]
export const kindLabels = {
 RESERVA:'Reservas regulares', ABONO:'Abonos', CLASE:'Clases', RENDICION:'Rendiciones', TIENDA:'Shop',
 EVENTO:'Eventos', OTRO:'Otros ingresos', GASTO:'Gasto', RETIRO:'Retiro', CAFE_BAR:'Bar',
 SALE:'Venta', DEPOSIT:'Ingreso', EXPENSE:'Gasto', WITHDRAWAL:'Retiro', REFUND:'Devolución',
 ADJUSTMENT:'Ajuste', PURCHASE_PAYMENT:'Pago a proveedor',
}

export function numeric(value) {
 if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
 const amount = Number(value)
 return Number.isFinite(amount) ? amount : null
}

const cents = (values) => values.reduce((total, value) => total + Math.round((numeric(value) ?? 0) * 100), 0) / 100
export const numericTotal = (rows, field) => Array.isArray(rows) ? cents(rows.map(row => row[field])) : null

export function unitFigures(report, area) {
 const ledger = Array.isArray(report?.categories) ? report.categories.filter(row => row.unit === area.unit) : null
 const activity = Array.isArray(report?.activity) ? report.activity.filter(row => area.types.includes(row.type)) : null
 const hasActivity = activity && area.types.length > 0
 const net = activity?.filter(row => numeric(row.net) !== null)
 return {
  collected: ledger ? numericTotal(ledger, 'collected') : null,
  expenses: ledger ? numericTotal(ledger, 'expenses') : null,
  refunds: ledger ? -numericTotal(ledger.filter(row => row.kind === 'REFUND'), 'collected') : null,
  count: hasActivity ? numericTotal(activity, 'count') : null,
  net: hasActivity && (net.length || !activity.length) ? numericTotal(net, 'net') : null,
  partial: Boolean(activity?.some(row => numeric(row.unknown_price) > 0 || numeric(row.net) === null)),
  records: ledger,
  activity,
 }
}

export function clubFigures(report) {
 const source = report?.totals
 return {
  collected: numeric(source?.collected),
  expenses: numeric(source?.expenses),
  withdrawals: numeric(source?.withdrawals),
  cashResult: numeric(source?.result),
  activityNet: numeric(source?.activityNet),
  partial: Boolean(report?.activity?.some(row => numeric(row.unknown_price) > 0 || numeric(row.net) === null)),
 }
}

export function barFigures(snapshot) {
 const s = snapshot?.summary
 if (!s) return null
 const values = Object.fromEntries([
  'sales','orders','collected','cogs','grossMargin','expenses','withdrawals','supplierPayments',
  'estimatedCostUnits','unknownCostUnits','pending','oldDebtCollections','refunds'
 ].map(key => [key,numeric(s[key])]))
 const warnings = []
 if (values.unknownCostUnits > 0) warnings.push(values.unknownCostUnits+' unidades sin costo')
 if (values.estimatedCostUnits > 0) warnings.push(values.estimatedCostUnits+' unidades con costo estimado')
 const costStatus = values.unknownCostUnits === null || values.estimatedCostUnits === null
  ? 'Cobertura de costos sin informar'
  : warnings.length ? (values.unknownCostUnits > 0 ? 'Parcial · ' : 'Incluye ')+warnings.join(' · ') : 'Según costo registrado'
 return {...values,costStatus}
}

export function previousYear(date) {
 const [year, month, day] = date.split('-').map(Number)
 const last = new Date(Date.UTC(year - 1, month, 0)).getUTCDate()
 return new Date(Date.UTC(year - 1, month - 1, Math.min(last, day))).toISOString().slice(0, 10)
}

export function getPeriods(range, mode, today, start, end) {
 const current = periodBounds(range, today, start, end)
 const days = (Date.parse(current.end) - Date.parse(current.start)) / 86400000 + 1
 if (!Number.isInteger(days) || days < 1 || days > 367) return {current, previous:null}
 if (mode !== 'year') return {current, previous:comparisonBounds(range, current)}
 return {current, previous:{start:previousYear(current.start),end:previousYear(current.end)}}
}

export function compareDays(rows, prior, bounds, previous, mode, coverage) {
 const records = prior || []
 const aligned = alignDays(rows,records,bounds.start,previous.start,coverage?.start)
 if (mode==='year') {
  const dates = new Map(records.map(r=>[r.date,r]))
  return aligned.map(row=>{
   const date=previousYear(row.date)
   const base=date.slice(5)===row.date.slice(5)?dates.get(date):null
   return {...row,previousDate:date,previous:base,comparisonAvailable:Boolean(base)&&(!coverage?.start||date>=coverage.start)}
  })
 }
 return aligned.map(row=>({...row,comparisonAvailable:row.comparisonAvailable&&Boolean(row.previous)}))
}

export function comparisonState(report, bounds, coverage) {
 if (!report || !bounds || (coverage && 'start' in coverage && !coverage.start)) return 'unavailable'
 if (coverage?.start && bounds.end < coverage.start) return 'unavailable'
 if (coverage?.start && bounds.start < coverage.start) return 'partial'
 return 'complete'
}

export function change(current, prior) {
 if (current == null || prior == null) return {amount:null, percent:null}
 const amount = cents([current, -prior])
 return {amount, percent:prior === 0 ? null : amount / Math.abs(prior) * 100}
}

export function metricRows(metrics, context) {
 return metrics.map(({label,now,prior,note}) => {
  const delta = change(now, prior)
  return [context.label, context.current.start, context.current.end, context.previous.start, context.previous.end,
   label, now, prior, delta.amount, delta.percent, note || '']
 })
}

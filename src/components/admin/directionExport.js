import {downloadWorkbook} from '../../xlsxExport.js'
import {metricRows} from './directionData.js'

export function exportDirectionMetrics(metrics, context) {
 const headers = ['Vista','Desde','Hasta','Comparación desde','Comparación hasta','Indicador',
  'Actual','Comparado','Variación','Variación (%)','Alcance']
 downloadWorkbook('WIN_direccion_'+context.id+'_'+context.current.start+'_'+context.current.end+'.xlsx',
  'Indicadores',headers,metricRows(metrics,context))
}

export function exportDirectionTable(title, headers, rows, context) {
 downloadWorkbook('WIN_detalle_'+context.id+'_'+context.current.start+'_'+context.current.end+'.xlsx',
  'Detalle',['Informe','Período desde','Período hasta',...headers],
  rows.map(row => [title,context.current.start,context.current.end,...row]))
}

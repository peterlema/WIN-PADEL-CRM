import assert from 'node:assert/strict'
import {areas,barFigures,change,clubFigures,compareDays,comparisonState,getPeriods,metricRows,numeric,numericTotal,unitFigures} from '../src/components/admin/directionData.js'

const courts=areas.find(a=>a.id==='courts')
const report={
 totals:{collected:'6500',expenses:250,withdrawals:80,result:6250,activityNet:9000},
 categories:[
  {unit:'COURTS',category:'RESERVA',kind:'SALE',collected:'4600.30'},
  {unit:'COURTS',category:'ABONO',kind:'REFUND',collected:'-110.10'},
  {unit:'COURTS',category:'GASTO',kind:'EXPENSE',expenses:200},
  {unit:'CAFE_BAR',category:'PURCHASE_PAYMENT',kind:'PURCHASE_PAYMENT',expenses:0},
  {unit:'GENERAL',category:'GASTO',kind:'EXPENSE',expenses:50},
 ],
 activity:[{type:'RESERVA',net:5000,count:3},{type:'ABONO',net:null,count:2,unknown_price:2}],
 recent:[{unit:'COURTS',amount:280}],
}
const court=unitFigures(report,courts)
assert.equal(court.collected,4490.2)
assert.equal(court.expenses,200)
assert.equal(court.refunds,110.1)
assert.equal(court.count,5)
assert.equal(court.net,5000)
assert.equal(court.partial,true)
assert.equal(unitFigures(null,courts).collected,null)
assert.equal(unitFigures({categories:[],activity:[]},courts).net,0)
assert.equal(unitFigures({categories:[],activity:[{type:'RESERVA',net:null}]},courts).net,null)
assert.equal(clubFigures(report).cashResult,6250)
assert.equal(clubFigures(report).withdrawals,80)
assert.equal(clubFigures(report).activityNet,9000)
assert.equal(numericTotal([{remuneration:'0.10'},{remuneration:0.2}],'remuneration'),0.3)
assert.equal(numeric(''),null)
assert.equal(numeric(false),null)
const bar=barFigures({summary:{sales:'1230',collected:1150,cogs:76,grossMargin:90,expenses:12,withdrawals:3,supplierPayments:111,unknownCostUnits:4,estimatedCostUnits:2}})
assert.equal(bar.supplierPayments,111)
assert.equal(bar.cogs,76)
assert.equal(bar.grossMargin,90)
assert.equal(bar.withdrawals,3)
assert.match(bar.costStatus,/4 unidades sin costo/)
assert.equal(barFigures(null),null)
assert.match(barFigures({summary:{unknownCostUnits:0,estimatedCostUnits:2}}).costStatus,/2 unidades con costo estimado/)
const leap=getPeriods('custom','year','2024-12-01','2024-02-29','2024-03-02')
assert.deepEqual(leap.previous,{start:'2023-02-28',end:'2023-03-02'})
assert.deepEqual(getPeriods('custom','previous','2024-12-01','2024-02-29','2024-03-02').previous,{start:'2024-02-26',end:'2024-02-28'})
assert.equal(getPeriods('custom','previous','2024-12-01','','2024-03-02').previous,null)
assert.equal(getPeriods('custom','year','2024-12-01','2024-02-29','2028-03-02').previous,null)
const daily=compareDays(
 [{date:'2024-02-28'},{date:'2024-02-29'},{date:'2024-03-01'}],
 [{date:'2023-02-28',collected:40},{date:'2023-03-01',collected:50}],
 {start:'2024-02-28'},leap.previous,'year'
)
assert.deepEqual(daily.map(d=>[d.comparisonAvailable,d.previous?.collected]),[[true,40],[false,undefined],[true,50]])
assert.equal(comparisonState({},leap.previous,{start:'2023-03-01'}),'partial')
assert.equal(comparisonState({},leap.previous,{start:'2023-03-03'}),'unavailable')
assert.equal(comparisonState({},leap.previous,{start:null}),'unavailable')
assert.equal(comparisonState({},leap.previous,{start:'2023-01-01'}),'complete')
assert.deepEqual(change(250,-100),{amount:350,percent:350})
assert.deepEqual(change(120,0),{amount:120,percent:null})
const fileRows=metricRows([{label:'Cobros',now:10.5,prior:null,note:'Fuente de prueba'}],{label:'Club',...leap})
assert.deepEqual(fileRows,[['Club','2024-02-29','2024-03-02','2023-02-28','2023-03-02','Cobros',10.5,null,null,null,'Fuente de prueba']])
console.log('PASS panel de dirección: importes de las fuentes, costos parciales, variación, cobertura y exportación numérica.')

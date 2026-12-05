import assert from 'node:assert/strict'
import {shopStockState,shopPeriodError,filterShopSales,summarizeShopSales,shopDate} from '../src/shopPresentation.js'
assert.equal(shopStockState({stockKnown:true,stock:1,stockMin:null}),'Mínimo sin definir')
assert.equal(shopStockState({stockKnown:true,stock:1,stockMin:2}),'Reponer')
assert.equal(shopStockState({stockKnown:true,stock:0,stockMin:null}),'Sin stock')
assert.equal(shopStockState({stockKnown:false,stock:0}),'Sin confirmar')
assert.equal(shopPeriodError('2026-01-01','2027-01-02'),'')
assert.ok(shopPeriodError('2026-01-01','2027-01-03'))
assert.ok(shopPeriodError('2026-12-05','2026-12-04'))
assert.ok(shopPeriodError('','2026-12-04'))
const line={product_id:'p',label:'Remera M',quantity:2,unit_price:20000,amount:40000,unit_cost:8000,category_snapshot:'Indumentaria',sku_snapshot:'CORAL-M'}
const sales=[{id:'one',created_at:'2026-12-07T02:30:00Z',customer_name:'Ana',method:'CASH',total:40000,items:[line]},{id:'two',created_at:'2026-12-07T04:00:00Z',customer_name:'Leo',method:'TRANSFER',total:20000,items:[{...line,quantity:1,amount:20000,unit_cost:null}]}]
assert.equal(filterShopSales(sales,{query:'coral-m',method:'TRANSFER'}).length,1)
assert.equal(filterShopSales(sales,{category:'Otra'}).length,0)
assert.equal(summarizeShopSales([]).average,null)
const report=summarizeShopSales(sales)
assert.equal(report.total,60000);assert.equal(report.units,3);assert.equal(report.average,30000);assert.equal(report.missingCosts,1)
assert.deepEqual(report.evolution.map(r=>r.date),['2026-12-06','2026-12-07'])
assert.deepEqual(summarizeShopSales(sales,'week').evolution.map(r=>r.date),['2026-11-30','2026-12-07'])
assert.equal(summarizeShopSales(sales,'month').evolution.length,1)
assert.equal(report.products[0].units,3)
assert.match(shopDate('2026-12-07T02:30:00Z'),/6\/12\/26.*23:30/)
assert.equal(line.unit_cost,8000)
console.log('PASS Shop presentation: unknown minimum/cost, partial selection, historical snapshots, Buenos Aires midnight and Monday weeks.')

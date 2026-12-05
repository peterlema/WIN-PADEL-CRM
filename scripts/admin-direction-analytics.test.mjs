import assert from 'node:assert/strict'
import {evolutionRows,documentedUse,occupancyFigures} from '../src/components/admin/directionAnalytics.js'

const reference=(date,collected)=>({date,collected,expenses:5,activityNet:30})
const row=(date,collected,previous)=>({...reference(date,collected),previousDate:previous.date,previous,comparisonAvailable:true})
const daily=[
 row('2026-11-28',50,reference('2026-10-28',20)),
 row('2026-11-29',-30,reference('2026-10-29',40)),
 row('2026-11-30',65,reference('2026-10-30',-5)),
 row('2026-12-01',70,reference('2026-10-31',15)),
]
assert.equal(evolutionRows(daily,'day').length,4)
const weeks=evolutionRows(daily,'week')
assert.deepEqual(weeks.map(r=>[r.date,r.endDate,r.collected,r.previous.collected]),[
 ['2026-11-28','2026-11-29',20,60],['2026-11-30','2026-12-01',135,10]
])
assert.deepEqual(evolutionRows(daily,'month').map(r=>r.collected),[85,70])
const partial=evolutionRows([daily[0],{...daily[1],comparisonAvailable:false}], 'week')[0]
assert.equal(partial.comparisonAvailable,false)
assert.equal(partial.previous,null)
assert.equal(partial.collected,20)
const alike=evolutionRows(daily.slice(0,3),'month',[...daily.slice(0,3).map(d=>d.previous),reference('2026-10-31',15)])[0]
assert.equal(alike.previousEnd,'2026-10-31')
assert.equal(alike.previous.collected,70)
assert.equal(evolutionRows([{...daily[0],activityNet:null}],'day')[0].activityNet,null)
assert.equal(evolutionRows([],'day').length,0)

const first={date:'2026-12-05',court:'C1',start:'2026-12-05T23:30:00-03:00',end:'2026-12-06T01:00:00-03:00'}
const second={...first,start:'2026-12-06T00:30:00-03:00',end:'2026-12-06T01:30:00-03:00'}
const detached={...first,court:'C3',start:'2026-12-05T12:00:00-03:00',end:'2026-12-05T12:45:00-03:00'}
const invalid={...first,end:first.start}
assert.deepEqual(documentedUse([second,first,{...first,id:'dupe'},detached,invalid]),{
 days:[{date:'2026-12-05',hours:[2,0,0.75,0],total:2.75}],incomplete:1
})
assert.deepEqual(documentedUse(),{days:[],incomplete:0})
assert.deepEqual(occupancyFigures({occupancy:{occupiedHours:'2.75',physicalPercent:12,netPerHour:500,missingCourtDays:5,coverageIncomplete:true}}),{
 hours:2.75,rate:null,netPerHour:null,capacity:null,missing:5,incomplete:true
})
assert.equal(occupancyFigures({occupancy:{physicalPercent:0,occupiedHours:0,capacityHours:6}}).rate,0)
assert.equal(occupancyFigures({occupancy:{historyIncomplete:true,netPerHour:100}}).netPerHour,null)
assert.equal(occupancyFigures().hours,null)
console.log('PASS ADM-01: períodos, variaciones sin cobertura, ocupación por cancha, medianoche y solapamientos.')

export const fixtureDate='2026-12-05'
export function dailyControlFixture(date=fixtureDate) {
 const occurredAt=date+'T21:00:00Z'
 const recent=[
  {id:'court-cash',shiftId:'reception-1',date,occurredAt,unit:'COURTS',category:'RESERVA',kind:'SALE',method:'CASH',amount:10000,note:'Reserva de prueba',user:'Recepción de prueba',source:'LIVE'},
  {id:'shop-transfer',shiftId:'reception-1',date,occurredAt,unit:'SHOP',category:'TIENDA',kind:'SALE',method:'TRANSFER',amount:2000,note:'Overgrip de prueba',user:'Recepción de prueba',source:'LIVE'},
  {id:'bar-cash',shiftId:'bar-1',date,occurredAt,unit:'CAFE_BAR',kind:'SALE',method:'CASH',amount:3500,note:'Consumo de prueba',user:'Bar de prueba',source:'LIVE'},
  {id:'refund',shiftId:'reception-1',date,occurredAt,unit:'COURTS',kind:'REFUND',method:'CASH',amount:-500,note:'Devolución parcial',user:'Administración de prueba',source:'LIVE'},
  {id:'expense',shiftId:'reception-1',date,occurredAt,unit:'GENERAL',kind:'EXPENSE',method:'CASH',amount:-1000,note:'Limpieza',user:'Recepción de prueba',source:'LIVE'},
  {id:'withdrawal',shiftId:'reception-1',date,occurredAt,unit:'GENERAL',kind:'WITHDRAWAL',method:'CASH',amount:-2000,note:'Retiro de prueba',user:'Administración de prueba',source:'LIVE'},
 ]
 return {
  report:{start:date,end:date,totals:{collected:15000,expenses:1000,withdrawals:2000,result:14000,entries:6},recent,
   categories:[{unit:'COURTS',collected:10000,expenses:0},{unit:'COURTS',collected:-500,expenses:0},{unit:'SHOP',collected:2000,expenses:0},{unit:'CAFE_BAR',collected:3500,expenses:0},{unit:'GENERAL',collected:0,expenses:1000}],
   methods:[{method:'CASH',collected:13000,expenses:1000},{method:'TRANSFER',collected:2000,expenses:0}],
   academy:[{id:'teacher-1',name:'Profesor de prueba',balance:{days:[{date,due:30000,allocated:10000,pending:20000},{date:'2026-12-04',due:9000,allocated:0,pending:9000}]}}],
   shifts:[{id:'reception-1',expected_cash:11500}],corrections:[],controls:[{business_date:date,status:'CONFIRMED',expected_transfer:2000,transfer_counted:2000,receipt_count:1,note:'Verificación operativa'}],audit:[]},
  control:{shifts:[{id:'reception-1',status:'CLOSED',businessDate:date,openedAt:date+'T11:00:00Z',closedAt:date+'T23:00:00Z',responsible:'Recepción de prueba',closingUser:'Administración de prueba',openingCash:5000,countedCash:11500,expectedCash:11500,cashDifference:0,transferReceived:2000,movementCount:5,note:''}],limit:200,bankReconciliationAvailable:false,dailyClosingAvailable:false},
  bar:{shifts:[{id:'bar-1',status:'CLOSED',opened_at:date+'T15:00:00Z',closed_at:date+'T23:00:00Z',openedByName:'Bar de prueba',closedByName:'Administración de prueba',opening_cash:1000,counted_cash:4500,totals:{openingCash:1000,cashExpected:4500,cashCounted:4500,difference:0,transfersReceived:0,transferSales:0,expenses:0,withdrawals:0,supplierPayments:0}}],summary:{}},
  history:{rows:[{id:'cash:shop-transfer',shift_id:'reception-1',status:'ACTIVE',customer_name:'Cliente de prueba',movement_label:'Venta Shop',registered_at:occurredAt,payments:[{id:'shop-transfer',amount:2000,method:'TRANSFER',receipt:{sent:false,marked:false}}]}],total:1},
 }
}
export function fixtureApi(sources) {
 return async(action,p)=>{
  if(action==='ops.admin')return structuredClone(sources.report)
  if(action==='admin.control')return structuredClone(sources.control)
  if(action==='bar.inventory.finance.snapshot')return structuredClone(sources.bar)
  if(action==='ops.history')return {...structuredClone(sources.history),rows:structuredClone(sources.history.rows.slice(p.offset,p.offset+100)),offset:p.offset,limit:100}
  throw new Error('Acción fuera de la prueba aislada: '+action)
 }
}

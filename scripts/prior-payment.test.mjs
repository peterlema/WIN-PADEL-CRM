import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {initializeDemo} from '../src/demo/schema.js'
import {rpcFor} from '../src/demo/rpcRoute.js'

const db = new PGlite({dataDir: 'memory://', extensions: {btree_gist, pgcrypto}})
const admin = 'a'.repeat(64)
const reception = 'b'.repeat(64)
const bar = 'c'.repeat(64)
const uuid = () => crypto.randomUUID()
const source = path => readFileSync(new URL('../supabase/' + path, import.meta.url), 'utf8')
const sql = async (query, params = []) => (await db.query(query, params)).rows[0]?.value

async function call(action, data = {}, token = reception) {
  const {name, params} = rpcFor(action, data, token)
  const entries = Object.entries(params)
  const args = entries.map(([key, value], index) => `${key} => $${index + 1}${typeof value === 'object' ? '::jsonb' : ''}`)
  await db.exec('set role service_role')
  try {
    return await sql(`select public.${name}(${args.join(', ')}) value`, entries.map(([, value]) => value && typeof value === 'object' ? JSON.stringify(value) : value))
  } finally {
    await db.exec('reset role')
  }
}

const financialState = () => sql(`select jsonb_build_object(
  'cash', (select jsonb_agg(to_jsonb(m) order by id) from win_cash_movements m),
  'courtPayments', (select jsonb_agg(to_jsonb(p) order by id) from win_court_payments p),
  'allocations', (select jsonb_agg(to_jsonb(a) order by payment_id, booking_id) from win_calendar_allocations a),
  'ledger', (select jsonb_agg(to_jsonb(l) order by id) from win_admin_ledger l)
) value`)

function priorPayload(row, paidDate) {
  const balance = Number(row.balance)
  return {id: row.id, requestId: uuid(), revision: row.revision ?? 0, amount: balance, expectedBalance: balance, paidDate, confirmed: true}
}

try {
  await initializeDemo(db, source)
  const today = await sql('select public.win_config_today_()::text value')
  const offset = days => sql('select ($1::date + $2::integer)::text value', [today, days])
  const date = await offset(7)
  const booking = {date, kind: 'RESERVA', duration: 90, pricePolicy: 'STANDARD'}
  const create = (court, phone) => call('calendar.create', {
    ...booking, requestId: uuid(), court, start: '10:00', customerName: 'Cliente de prueba ' + court, phone,
  })
  const mark = (payload, token = reception) => call('calendar.prior-payment.mark', payload, token)
  const report = () => call('ops.admin', {start: today, end: today}, admin)
  const settings = await call('calendar.prior-payment.settings', {}, admin)
  assert.equal(settings.enabled, true)
  assert.equal(settings.cutoverDate, '2026-12-03')

  const regular = await create('C4', '1155551801')
  const shift = (await call('calendar.collection.context')).shift.id
  const partial = await call('calendar.pay', {requestId: uuid(), id: regular.id, shiftId: shift, cash: 0, transfer: 10000})
  assert.equal(partial.paymentStatus, 'PARTIAL')
  const original = await financialState()
  const originalTotals = (await report()).totals
  const confirmed = priorPayload(partial, settings.cutoverDate)
  await assert.rejects(() => mark(confirmed, bar), /NOT_AUTHORIZED/)
  await assert.rejects(() => mark({...confirmed, confirmed: false}), /PRIOR_PAYMENT_CONFIRMATION_REQUIRED/)
  await assert.rejects(() => mark({...confirmed, paidDate: '2026-12-04'}), /PRIOR_PAYMENT_DATE_INVALID/)
  await assert.rejects(() => mark({...confirmed, amount: confirmed.amount + 1}), /PRIOR_PAYMENT_BALANCE_CHANGED/)
  await assert.rejects(() => mark({...confirmed, expectedBalance: confirmed.amount + 1}), /PRIOR_PAYMENT_BALANCE_CHANGED/)

  const {booking: paid} = await mark({...confirmed, reason: 'Comprobante externo revisado'})
  assert.equal(paid.paymentStatus, 'PAID')
  assert.equal(Number(paid.balance), 0)
  assert.equal(Number(paid.paidInWin), 10000)
  assert.equal(Number(paid.priorPayment.amount), confirmed.amount)
  assert.equal(paid.priorPayment.paidDate, settings.cutoverDate)
  assert.equal(paid.priorPayment.reason, 'Comprobante externo revisado')
  assert.ok(paid.priorPayment.recognizedAt)
  assert.equal(paid.priorPayment.recognizedBy, 'Recepción demo')
  assert.equal(paid.priorPayment.source, 'Pago anterior a WIN')
  assert.deepEqual(await mark({...confirmed, reason: 'Comprobante externo revisado'}), {booking: paid})
  await assert.rejects(() => mark({...confirmed, requestId: uuid(), revision: paid.revision}), /PRIOR_PAYMENT_ALREADY_RECOGNIZED|ALREADY_PAID/)
  await assert.rejects(() => call('calendar.pay', {requestId: uuid(), id: paid.id, shiftId: shift, cash: 0, transfer: 1}), /ALREADY_PAID|PAYMENT_EXCEEDS_BALANCE/)
  assert.deepEqual(await financialState(), original)
  assert.deepEqual((await report()).totals, originalTotals)

  const abono = await call('calendar.abono.create', {
    ...booking, requestId: uuid(), court: 'C3', start: '17:00',
    customerName: 'Abono de prueba', phone: '1155551802',
  })
  const firstFuture = await offset(14)
  const secondFuture = await offset(21)
  const thirdFuture = await offset(28)
  async function occurrence(day) {
    const {rows} = await call('calendar.range', {start: day, end: day})
    const row = rows.find(item => item.abonoId === abono.abonoId)
    assert.ok(row, 'Disponible la ocurrencia ' + day)
    return row
  }
  const chosen = await occurrence(firstFuture)
  const {booking: historicalOccurrence} = await mark(priorPayload(chosen, settings.cutoverDate), admin)
  assert.equal(historicalOccurrence.paymentStatus, 'PAID')
  assert.equal(Number(historicalOccurrence.balance), 0)
  assert.equal(Number(historicalOccurrence.paidInWin), 0)
  assert.equal((await occurrence(firstFuture)).paymentStatus, 'PAID')
  for (const day of [date, secondFuture, thirdFuture]) {
    const row = await occurrence(day)
    assert.equal(row.paymentStatus, 'PENDING')
    assert.equal(Number(row.paid), 0)
  }
  assert.deepEqual(await financialState(), original)
  assert.deepEqual((await report()).totals, originalTotals)

  const next = await occurrence(secondFuture)
  const paidNext = await call('calendar.pay', {requestId: uuid(), id: next.id, shiftId: shift, cash: 0, transfer: Number(next.balance)})
  assert.equal(paidNext.paymentStatus, 'PAID')
  assert.equal((await occurrence(thirdFuture)).paymentStatus, 'PENDING')
  assert.equal(Number((await report()).totals.collected) - Number(originalTotals.collected), Number(next.balance))

  const disable = {enabled: false, requestId: uuid()}
  await assert.rejects(() => call('calendar.prior-payment.configure', disable), /NOT_AUTHORIZED/)
  const disabled = await call('calendar.prior-payment.configure', disable, admin)
  assert.equal(disabled.enabled, false)
  const unrecognized = await occurrence(thirdFuture)
  assert.equal(unrecognized.canRecognizePriorPayment, false)
  await assert.rejects(() => mark(priorPayload(unrecognized, settings.cutoverDate)), /PRIOR_PAYMENT_DISABLED/)
  const retained = await occurrence(firstFuture)
  assert.equal(retained.paymentStatus, 'PAID')
  assert.equal(Number(retained.balance), 0)
  assert.equal(Number(retained.priorPayment.amount), Number(historicalOccurrence.priorPayment.amount))
  const realPaymentContext = await call('calendar.payment.context', {id: paid.id})
  assert.equal(realPaymentContext.booking.paymentStatus, 'PAID')
  assert.equal(realPaymentContext.payments.length, 1)
  assert.equal(Number(realPaymentContext.payments[0].amount), 10000)

  const enable = await call('calendar.prior-payment.configure', {enabled: true, requestId: uuid()}, admin)
  assert.equal(enable.enabled, true)
  const partlyHistorical = await create('C2', '1155551803')
  const priorPart = 10000
  const beforeHistoricalPart = await financialState()
  const {booking: stillOwed} = await mark({...priorPayload(partlyHistorical, settings.cutoverDate), amount: priorPart})
  assert.equal(stillOwed.paymentStatus, 'PARTIAL')
  assert.equal(Number(stillOwed.balance), Number(partlyHistorical.balance) - priorPart)
  assert.deepEqual(await financialState(), beforeHistoricalPart)
  const remaining = Number(stillOwed.balance)
  const beforeCollection = (await report()).totals.collected
  const afterCollection = await call('calendar.pay', {requestId: uuid(), id: stillOwed.id, shiftId: shift, cash: 0, transfer: remaining})
  assert.equal(afterCollection.paymentStatus, 'PAID')
  assert.equal(Number(afterCollection.balance), 0)
  assert.equal(Number(afterCollection.paidInWin), remaining)
  assert.equal(Number((await report()).totals.collected) - Number(beforeCollection), remaining)
  console.log('PASS pago anterior a WIN: saldo, auditoría, ocurrencias, pagos reales intactos, sin Caja ni Administración, permisos y desactivación.')
} finally {
  await db.close()
}

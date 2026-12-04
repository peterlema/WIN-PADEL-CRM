import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { initializeDemo } from '../src/demo/schema.js'
import { rpcFor } from '../src/demo/rpcRoute.js'

const db = new PGlite({ dataDir: 'memory://', extensions: { btree_gist, pgcrypto } })
const source = path => readFileSync(new URL('../supabase/' + path, import.meta.url), 'utf8')
const admin = 'a'.repeat(64)
const reception = 'b'.repeat(64)
const requestId = () => crypto.randomUUID()

async function call(action, data = {}, token = reception) {
  const { name, params } = rpcFor(action, data, token)
  const arguments_ = Object.entries(params)
  const placeholders = arguments_.map(([key, value], index) =>
    `${key} => $${index + 1}${value !== null && typeof value === 'object' ? '::jsonb' : ''}`)
  const values = arguments_.map(([, value]) =>
    value !== null && typeof value === 'object' ? JSON.stringify(value) : value ?? null)

  await db.exec('set role service_role')
  try {
    const { rows } = await db.query(`select public.${name}(${placeholders.join(', ')}) as result`, values)
    return rows[0].result
  } finally {
    await db.exec('reset role')
  }
}

const control = (operation, data, token) => call('ops.control', { requestId: requestId(), operation, ...data }, token)
const pay = (booking, shiftId, cash, transfer) =>
  call('calendar.pay', { requestId: requestId(), id: booking.id, shiftId, cash, transfer })

async function originalPayment(bookingId) {
  const { rows } = await db.query(`
    select to_jsonb(p) as payment, to_jsonb(m) as movement
    from public.win_court_payments p
    join public.win_cash_movements m on m.reference_type = 'COURT_PAYMENT' and m.reference_id = p.id::text
    where p.booking_id = $1 and m.reversal_of is null`, [bookingId])
  assert.equal(rows.length, 1)
  return rows[0]
}

try {
  await initializeDemo(db, source)

  const { shift: demoShift } = await call('ops.overview')
  await control('close', { shiftId: demoShift.id, cash: 50000, transfer: 0, count: 0 }, admin)
  const { rows: [dates] } = await db.query(`
    select public.win_config_today_()::text as today,
      (public.win_config_today_() - 1)::text as yesterday,
      (public.win_config_today_() + 7)::text as booking_date,
      (public.win_config_today_() + 14)::text as next_abono_date`)

  const shift = await control('open', { date: dates.yesterday, cash: 50000 })
  assert.equal((await call('ops.overview')).shift.responsible, 'Recepción demo')
  const collection = await call('calendar.collection.context')
  assert.equal(collection.canCollect, true)
  assert.equal(collection.shift.id, shift.id)

  const name = 'Cliente del circuito de prueba'
  const { id: customerId } = await call('calendar.customer.save', {
    requestId: requestId(), customerName: name, phone: '1155550108',
  })
  const customers = await call('calendar.customers', { search: name })
  assert.deepEqual(customers.rows.map(customer => customer.id), [customerId])

  const booking = { kind: 'RESERVA', date: dates.booking_date, duration: 90, customerId, pricePolicy: 'STANDARD' }
  const cashBooking = await call('calendar.create', {
    ...booking, requestId: requestId(), court: 'C4', start: '10:00',
  })
  assert.equal(cashBooking.customerId, customerId)
  const paidCash = await pay(cashBooking, shift.id, 90000, 0)
  assert.equal(Number(paidCash.pricing.base), 100000)
  assert.equal(Number(paidCash.pricing.discount), 10000)
  assert.equal(Number(paidCash.price), 90000)
  assert.equal(Number(paidCash.balance), 0)
  assert.equal(paidCash.paymentStatus, 'PAID')

  const abono = await call('calendar.abono.create', {
    ...booking, requestId: requestId(), court: 'C3', start: '18:00',
  })
  assert.equal(abono.customerId, customerId)
  const paidTransfer = await pay(abono, shift.id, 0, 100000)
  assert.equal(paidTransfer.paymentStatus, 'PAID')
  assert.equal(Number(paidTransfer.price), 100000)
  const nextDate = await call('calendar.range', { start: dates.next_abono_date, end: dates.next_abono_date })
  const followingAbono = nextDate.rows.find(row => row.abonoId === abono.abonoId)
  assert.equal(Number(followingAbono.paid), 0)
  assert.equal(Number(followingAbono.balance), 100000)

  const mixed = await call('calendar.create', {
    ...booking, requestId: requestId(), court: 'C2', start: '12:00',
  })
  const partial = await pay(mixed, shift.id, 45000, 0)
  assert.equal(partial.paymentStatus, 'PARTIAL')
  assert.equal(Number(partial.balance), 50000)
  const finishMixed = { requestId: requestId(), id: mixed.id, shiftId: shift.id, cash: 0, transfer: 50000 }
  const paidMixed = await call('calendar.pay', finishMixed)
  assert.equal(paidMixed.paymentStatus, 'PAID')
  assert.equal(Number(paidMixed.price), 95000)
  assert.equal(Number(paidMixed.balance), 0)
  assert.deepEqual(await call('calendar.pay', finishMixed), paidMixed)

  const reason = 'El comprobante de prueba registra un importe menor'
  const original = await originalPayment(abono.id)
  const context = await call('calendar.payment.context', { id: abono.id })
  const corrected = await call('calendar.payment.adjust', {
    requestId: requestId(), id: abono.id, revision: context.booking.revision,
    mode: 'CORRECT', movementId: context.payments[0].movementId, version: context.payments[0].version,
    amount: 96000, method: 'TRANSFER', agreedFinal: 96000, reason,
  })
  assert.equal(corrected.booking.paymentStatus, 'PAID')
  assert.equal(Number(corrected.booking.balance), 0)
  assert.deepEqual(await originalPayment(abono.id), original)
  const audit = await call('calendar.audit', { id: abono.id })
  assert.ok(audit.rows.some(row => row.action === 'PAYMENT_CORRECT' && row.author === 'Recepción demo' &&
    row.occurred_at && row.detail.reason === reason))

  const history = await call('ops.history', {
    start: dates.today, end: dates.today, shiftId: shift.id, includeActivity: false,
  })
  const cashMovement = history.rows.find(row => row.calendarId === cashBooking.id)
  assert.equal(cashMovement.customer_name, name)
  assert.equal(cashMovement.movement_label, 'Cobro de reserva')
  assert.equal(cashMovement.category_label, 'Canchas')
  assert.equal(cashMovement.author, 'Recepción demo')

  const totals = (await call('ops.overview')).totals
  assert.equal(Number(totals.cashExpected), 185000)
  assert.equal(Number(totals.transferReceived), 146000)
  const closing = await control('close', { shiftId: shift.id, cash: 185000, transfer: 146000, count: 2 })
  assert.equal(Number(closing.cashExpected), 185000)
  assert.equal(Number(closing.transferExpected), 146000)
  const oldTurn = (await call('ops.day', { date: dates.yesterday })).shifts.find(row => row.id === shift.id)
  assert.equal(oldTurn.status, 'CLOSED')
  console.log('Recepción: apertura, cliente, reserva, abono, cobros y corrección auditada, historial y cierre correctos.')

  await assert.rejects(() => control('open', { date: dates.today, cash: -1 }), /AMOUNT_INVALID/)
  const refundShift = await control('open', { date: dates.today, cash: 185000 })
  const refundAmount = 1000.25
  const correctedPayment = corrected.payments[0]
  await call('calendar.payment.adjust', {
    requestId: requestId(), id: abono.id, revision: corrected.booking.revision, mode: 'REFUND',
    movementId: correctedPayment.movementId, version: correctedPayment.version,
    amount: refundAmount, method: 'TRANSFER', shiftId: refundShift.id, reason: 'Devolución de prueba aislada',
  })
  assert.deepEqual(await originalPayment(abono.id), original)
  assert.deepEqual((await call('ops.day', { date: dates.yesterday })).shifts.find(row => row.id === shift.id), oldTurn)
  assert.equal(Number((await call('ops.overview')).totals.transferReceived), -refundAmount)

  const refundClose = { shiftId: refundShift.id, cash: 185000, transfer: -refundAmount, count: 1 }
  await assert.rejects(() => control('close', { ...refundClose, cash: -1 }), /AMOUNT_INVALID/)
  await assert.rejects(() => control('close', { ...refundClose, transfer: 0 }), /CLOSE_EXCEPTION_REQUIRED/)
  await assert.rejects(() => control('close', { ...refundClose, count: 0 }), /RECEIPT_COUNT_REQUIRED/)
  const closingRequest = { requestId: requestId(), ...refundClose }
  const finalClose = await control('close', closingRequest)
  assert.equal(Number(finalClose.transferExpected), -refundAmount)
  assert.deepEqual(await control('close', closingRequest), finalClose)
  assert.equal((await call('ops.overview')).shift, null)

  const dayStatus = await call('ops.day', { date: dates.today })
  assert.equal(Number(dayStatus.shifts.find(row => row.id === refundShift.id).transferCounted), -refundAmount)
  assert.equal(Number(dayStatus.transferExpected), -refundAmount)
  const day = { date: dates.today, transfer: -refundAmount, count: 1 }
  await assert.rejects(() => control('day', { ...day, transfer: 0 }), /CLOSE_EXCEPTION_REQUIRED/)
  await assert.rejects(() => control('day', { ...day, count: 0 }), /RECEIPT_COUNT_REQUIRED/)
  assert.equal((await control('day', day)).status, 'CONFIRMED')
  assert.equal(Number((await call('ops.day', { date: dates.today })).control.transfer_counted), -refundAmount)

  const report = await call('ops.admin', { start: dates.today, end: dates.today }, admin)
  assert.equal(Number(report.shifts.find(row => row.id === refundShift.id).transfer_counted), -refundAmount)
  assert.equal(Number(report.controls.find(row => row.business_date === dates.today).expected_transfer), -refundAmount)
  console.log('Recepción: devolución por transferencia de un turno anterior, cierre y conciliación con neto negativo.')
} finally {
  await db.close()
}

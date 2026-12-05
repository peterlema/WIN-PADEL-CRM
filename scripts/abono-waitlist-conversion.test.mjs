import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { initializeDemo } from '../src/demo/schema.js'
import { rpcFor } from '../src/demo/rpcRoute.js'

const migration = 'migrations/20261205162939_win_abono_waitlist_conversion.sql'
const operation = 'operations/abono-waitlist-conversion.sql'
const source = path => readFileSync(new URL('../supabase/' + path, import.meta.url), 'utf8')
const db = new PGlite({ dataDir: 'memory://', extensions: { btree_gist, pgcrypto } })
const reception = 'b'.repeat(64)
const bar = 'c'.repeat(64)
const requestId = () => crypto.randomUUID()

async function value(sql, params = []) {
  const { rows } = await db.query(sql, params)
  return rows[0].value
}

async function call(action, data = {}, token = reception) {
  const { name, params } = rpcFor(action, data, token)
  const entries = Object.entries(params)
  const placeholders = entries.map(([key, item], index) =>
    `${key} => $${index + 1}${item !== null && typeof item === 'object' ? '::jsonb' : ''}`)
  const values = entries.map(([, item]) =>
    item !== null && typeof item === 'object' ? JSON.stringify(item) : item ?? null)
  await db.exec('set role service_role')
  try {
    return await value(`select public.${name}(${placeholders.join(', ')}) as value`, values)
  } finally {
    await db.exec('reset role')
  }
}

const desk = (action, data, token) => call('calendar.abonoDesk.' + action, data, token)
const write = (action, data, token) => desk(action, { requestId: requestId(), ...data }, token)
const saveClient = (name, phone) => call('calendar.customer.save', { requestId: requestId(), customerName: name, phone })

const financialState = () => value(`
  select jsonb_build_object(
    'payments',(select jsonb_agg(to_jsonb(p) order by p.id) from public.win_court_payments p),
    'allocations',(select jsonb_agg(to_jsonb(a) order by to_jsonb(a)) from public.win_calendar_allocations a),
    'cash',(select jsonb_agg(to_jsonb(m) order by m.id) from public.win_cash_movements m),
    'barCash',(select jsonb_agg(to_jsonb(m) order by m.id) from public.win_bar_cash_movements m),
    'stock',(select jsonb_agg(to_jsonb(s) order by s.id) from public.win_bar_stock_movements s)
  ) as value`)

try {
  await initializeDemo(db, path => path === operation || path === migration ? '' : source(path))
  assert.equal(source(migration), source(operation))
  const date = await value('select (public.win_config_today_()+14)::text as value')
  const following = await value('select ($1::date+7)::text as value', [date])
  const wrongWeekday = await value('select ($1::date+1)::text as value', [date])
  const weekday = await value('select extract(isodow from $1::date)::int as value', [date])

  const owner = await saveClient('Titular actual de prueba', '1155550311')
  const interested = await saveClient('Interesada para turno liberado de prueba', '1155550312')
  const recurring = await saveClient('Interesado en abono de prueba', '1155550313')
  const active = await call('calendar.abono.create', {
    requestId: requestId(), kind: 'RESERVA', customerId: owner.id, date,
    court: 'C2', start: '15:30', duration: 90, pricePolicy: 'STANDARD',
  })
  const waiting = await write('interest.add', { abonoId: active.abonoId, customerId: interested.id })
  const preexisting = await value('select to_jsonb(w) as value from public.win_calendar_waitlist w where id=$1', [waiting.id])
  await db.exec(source(migration))
  const convertedFields = ['converted_booking_id', 'converted_at', 'converted_by']
  assert.deepEqual(await value('select to_jsonb(w)-$2::text[] as value from public.win_calendar_waitlist w where id=$1',
    [waiting.id, convertedFields]), preexisting)

  const shiftId = (await call('calendar.collection.context')).shift.id
  await call('calendar.pay', { requestId: requestId(), id: active.id, shiftId, cash: 45000, transfer: 0 })
  const baseRequest = { id: waiting.id, date, kind: 'RESERVA' }
  await assert.rejects(() => write('interest.convert', baseRequest), /WAITLIST_INVALID/)
  await write('interest.status', { id: waiting.id, abonoId: active.abonoId, status: 'ACCEPTED' })
  await assert.rejects(() => write('interest.convert', baseRequest, bar), /NOT_AUTHORIZED/)
  await assert.rejects(() => write('interest.convert', { ...baseRequest, date: wrongWeekday }), /WAITLIST_INVALID/)
  await assert.rejects(() => write('interest.convert', baseRequest), error =>
    error.message === 'COURT_TAKEN' && JSON.parse(error.detail).date === date && JSON.parse(error.detail).kind === 'ABONO')
  assert.equal((await desk('detail', { abonoId: active.abonoId })).interests[0].status, 'ACCEPTED')

  await call('calendar.skip', { requestId: requestId(), id: active.id, note: 'Ausencia del titular en prueba' })
  assert.ok((await desk('detail', { abonoId: active.abonoId })).vacancies.some(row => row.date === date && row.free))
  const financialBefore = await financialState()
  const recurringRequest = { ...baseRequest, kind: 'ABONO' }
  await assert.rejects(() => write('interest.convert', recurringRequest), error =>
    error.message === 'ABONO_CONFLICT' && JSON.parse(error.detail).date === following)

  const request = { ...baseRequest, requestId: requestId(), note: 'Confirmado en prueba aislada' }
  const single = await desk('interest.convert', request)
  assert.equal(single.status, 'CLOSED')
  assert.equal(single.interestId, waiting.id)
  assert.equal(single.booking.customerId, interested.id)
  assert.equal(single.booking.date, date)
  assert.equal(single.booking.court, 'C2')
  assert.equal(single.booking.start, '15:30')
  assert.equal(Number(single.booking.duration), 90)
  assert.equal(Number(single.booking.paid), 0)
  assert.equal(Number(single.booking.price), 100000)
  assert.deepEqual(await desk('interest.convert', request), single)
  await assert.rejects(() => desk('interest.convert', { ...request, note: 'Cambio de la solicitud' }), /REQUEST_ID_REUSED/)
  await assert.rejects(() => write('interest.convert', baseRequest), /WAITLIST_INVALID/)
  await assert.rejects(() => write('interest.status', { id: waiting.id, status: 'ACCEPTED' }), /win_waitlist_conversion_complete/)

  const closed = (await desk('detail', { abonoId: active.abonoId })).interests[0]
  assert.equal(closed.converted_booking_id, single.booking.id)
  assert.ok(closed.converted_at)
  assert.equal(closed.convertedByName, 'Recepción demo')
  const history = (await call('calendar.audit', { id: single.booking.id })).rows
  const conversions = history.filter(row => row.action === 'CALENDAR_ABONO_DESK_INTEREST_CONVERT')
  assert.equal(conversions.length, 1)
  assert.equal(conversions[0].author, 'Recepción demo')
  assert.equal(conversions[0].detail.before.status, 'ACCEPTED')
  assert.equal(conversions[0].detail.after.status, 'CLOSED')

  const otherSlot = { weekday, court: 'C4', start: '18:00', duration: 90 }
  const waitingForSeries = await write('interest.add', { ...otherSlot, customerId: recurring.id })
  await write('interest.status', { id: waitingForSeries.id, status: 'ACCEPTED' })
  const series = await write('interest.convert', { id: waitingForSeries.id, date, kind: 'ABONO' })
  assert.equal(series.status, 'AGREED')
  assert.ok(series.booking.abonoId)
  assert.equal(series.booking.customerId, recurring.id)
  const convertedSeries = (await desk('slot', otherSlot)).rows.find(row => row.id === waitingForSeries.id)
  assert.equal(convertedSeries.abono_id, series.booking.abonoId)
  assert.equal(convertedSeries.converted_booking_id, series.booking.id)
  assert.equal(convertedSeries.convertedByName, 'Recepción demo')
  assert.ok((await call('calendar.range', { start: following, end: following })).rows.some(row =>
    row.abonoId === series.booking.abonoId && row.status === 'SCHEDULED' && Number(row.paid) === 0))

  const generalInterest = { weekdays: [weekday], windows: [{ from: '10:00', to: '13:00' }], duration: 60, status: 'PENDING' }
  const addGeneral = (customerId, data = {}) => call('calendar.waitlist.save', {
    requestId: requestId(), customerId, ...generalInterest, ...data,
  })
  const firstGeneral = await addGeneral(interested.id)
  await assert.rejects(() => addGeneral(interested.id, { status: 'CONTACTED' }), /WAITLIST_DUPLICATE/)
  const nextGeneral = await addGeneral(recurring.id)
  const released = await call('calendar.abono.create', {
    requestId: requestId(), kind: 'RESERVA', customerId: owner.id, date,
    court: 'C1', start: '11:00', duration: 90, pricePolicy: 'STANDARD',
  })
  await call('calendar.abono.end', { requestId: requestId(), id: released.id, note: 'Liberación de turno para prueba' })
  const candidates = (await desk('interest.general')).opportunities
  const firstOpportunity = candidates.find(row => row.waitlist_id === firstGeneral.id)
  const nextOpportunity = candidates.find(row => row.waitlist_id === nextGeneral.id)
  assert.equal(firstOpportunity.available_from, date)
  assert.equal(firstOpportunity.duration, 60)
  await addGeneral(interested.id, { id: firstGeneral.id, status: 'ACCEPTED' })
  await addGeneral(recurring.id, { id: nextGeneral.id, status: 'ACCEPTED' })
  assert.equal((await desk('interest.general')).opportunities.filter(row => row.abono_id === released.abonoId).length, 2)

  const generalRequest = { requestId: requestId(), id: firstGeneral.id, opportunityId: firstOpportunity.id, kind: 'RESERVA', date }
  await assert.rejects(() => desk('interest.convert', { ...generalRequest, opportunityId: nextOpportunity.id }), /WAITLIST_INVALID/)
  const earlier = await value('select ($1::date-7)::text as value', [date])
  await assert.rejects(() => desk('interest.convert', { ...generalRequest, date: earlier }), /WAITLIST_INVALID/)
  await addGeneral(interested.id, { id: firstGeneral.id, status: 'ACCEPTED', court: 'C2' })
  assert.ok(!(await desk('interest.general')).opportunities.some(row => row.id === firstOpportunity.id))
  await assert.rejects(() => desk('interest.convert', generalRequest), /WAITLIST_INVALID/)
  await addGeneral(interested.id, { id: firstGeneral.id, status: 'ACCEPTED', court: 'C1' })

  const generalBooking = await desk('interest.convert', generalRequest)
  assert.equal(generalBooking.status, 'CLOSED')
  assert.equal(generalBooking.booking.customerId, interested.id)
  assert.equal(generalBooking.booking.court, 'C1')
  assert.equal(generalBooking.booking.start, '11:00')
  assert.equal(generalBooking.booking.duration, 60)
  assert.deepEqual(await desk('interest.convert', generalRequest), generalBooking)
  await assert.rejects(() => write('interest.convert', { ...generalRequest, requestId: requestId(), date: following }), /WAITLIST_INVALID/)
  assert.ok(!(await desk('interest.general')).opportunities.some(row => row.id === firstOpportunity.id))
  const generalAudit = (await call('calendar.audit', { id: generalBooking.booking.id })).rows
  assert.ok(generalAudit.some(row => row.action === 'CALENDAR_ABONO_DESK_INTEREST_CONVERT' && row.detail.opportunityId === firstOpportunity.id))

  const generalSeries = await write('interest.convert', { id: nextGeneral.id, opportunityId: nextOpportunity.id, kind: 'ABONO', date: following })
  assert.equal(generalSeries.status, 'AGREED')
  assert.ok(generalSeries.booking.abonoId)
  assert.equal(generalSeries.booking.customerId, recurring.id)
  assert.equal((await desk('interest.general')).opportunities.filter(row => row.abono_id === released.abonoId).length, 0)

  assert.equal(await value('select count(*)::int as value from public.win_customers'), 3)
  assert.deepEqual(await financialState(), financialBefore)
  assert.equal(await value(`select has_function_privilege('authenticated',
    'public.win_abono_desk_api(text,text,jsonb)','EXECUTE') as value`), false)
  console.log('PASS listas de espera general y por turno: reserva o abono desde aceptación, compatibilidad vigente, cierre auditado y reintento sin duplicar ni modificar cobros.')
} catch (error) {
  console.error('ABONO_WAITLIST_FAILURE', error.message, error.where ?? '', error.stack.split('\n').slice(1, 4).join('\n'))
  process.exitCode = 1
} finally {
  await db.close()
}

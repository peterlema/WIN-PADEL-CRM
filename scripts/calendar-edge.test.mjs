import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

// Exercise the deployed entry point with an in-process server and a fake RPC client.
const clientKey = Symbol.for('win-api calendar move test client')
const mockClient = 'data:text/javascript,' + encodeURIComponent(`
  export function createClient(url, key) {
    return globalThis[Symbol.for('win-api calendar move test client')](url, key)
  }
`)
const mockedImport = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'npm:@supabase/supabase-js@2.119.2') return {url: mockClient, shortCircuit: true}
    return nextResolve(specifier, context)
  },
})
const origin = 'http://127.0.0.1:5173'
const fakeKey = 'calendar-move-test-only'
const fakeToken = 'a'.repeat(64)
const originalFetch = globalThis.fetch
const originalDeno = globalThis.Deno
let handler
let rpcResult
const calls = []
globalThis.Deno = {
  env: {get: name => ({SUPABASE_URL: origin, SUPABASE_SERVICE_ROLE_KEY: fakeKey})[name]},
  serve: callback => { handler = callback },
}
globalThis[clientKey] = (url, key) => {
  assert.equal(url, origin)
  assert.equal(key, fakeKey)
  return {
    rpc: async (name, params) => {
      calls.push({name, params})
      if (name === 'win_pin_session') return {data: [{role: 'RECEPTION'}], error: null}
      assert.ok(['win_calendar_move', 'win_abono_desk_api', 'win_calendar_api'].includes(name))
      return rpcResult
    },
  }
}
globalThis.fetch = () => { throw new Error('Calendar Edge test must not send network requests') }

const move = {
  action: 'calendar.move', requestId: '8757ac82-80a2-4cea-989f-d32dab25476c',
  id: '9ea73413-6c2b-4dc3-8c41-6dfdc2f14339', revision: 1,
  date: '2027-01-22', court: 'C2', start: '15:30', scope: 'occurrence',
  from: {date: '2027-01-15', court: 'C2', start: '15:30'},
}
const occupied = {
  source: 'BOOKING', id: '9dfcb627-1afb-4ba5-a1bd-24b384f3dcb0', kind: 'ABONO',
  name: 'Titular demo', date: '2027-01-22', court: 'C2', start: '15:30', end: '17:00',
}

async function callThroughEdge(payload, rpc, result) {
  calls.length = 0
  rpcResult = result
  const res = await handler(new Request(origin + '/functions/v1/win-api', {
    method: 'POST', headers: {Authorization: 'Bearer ' + fakeToken, Origin: origin},
    body: JSON.stringify(payload),
  }))
  assert.deepEqual(calls, [
    {name: 'win_pin_session', params: {p_token: fakeToken}},
    rpc,
  ])
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), origin)
  return {status: res.status, body: await res.json()}
}

function moveThroughEdge(result) {
  return callThroughEdge(move, {name: 'win_calendar_move', params: {p_token: fakeToken, p: move}}, result)
}

try {
  await import('../supabase/functions/win-api/index.ts')
  assert.equal(typeof handler, 'function')
  const details = JSON.stringify({...occupied, name: 'Titular\ndemo', internal: 'RPC metadata'})
  const conflict = await moveThroughEdge({data: null, error: {code: 'P0001', message: 'ABONO_CONFLICT', details}})
  assert.deepEqual(conflict, {
    status: 409,
    body: {error: 'Abono de Titular demo: 22/01/2027, cancha C2, 15:30–17:00. El horario se superpone con esta actividad.', code: 'ABONO_CONFLICT', conflict: occupied},
  })
  const sameDate = await moveThroughEdge({data: null, error: {code: 'P0001', message: 'ABONO_OCCURRENCE_EXISTS', details}})
  assert.equal(sameDate.status, 409)
  assert.equal(sameDate.body.code, 'ABONO_OCCURRENCE_EXISTS')
  assert.match(sameDate.body.error, /Elegí otra fecha para conservar ambas ocurrencias y sus pagos/)
  assert.deepEqual(sameDate.body.conflict, occupied)
  const malformed = await moveThroughEdge({data: null, error: {code: 'P0001', message: 'COURT_TAKEN', details: 'Invalid details'}})
  assert.deepEqual(malformed, {
    status: 409,
    body: {error: 'La cancha está ocupada en ese horario. Actualizá la agenda.', code: 'COURT_TAKEN'},
  })
  const saved = {id: move.id, revision: 2, date: move.date, court: move.court, start: move.start}
  assert.deepEqual(await moveThroughEdge({data: saved, error: null}), {status: 200, body: saved})
  console.log('PASS calendar.move Edge: conflict JSON, same-day abono, fallback, success and RPC routing')
  const series = {
    action: 'calendar.abonoDesk.series.change', requestId: move.requestId, abonoId: occupied.id,
    effectiveDate: '2027-01-22', firstDate: '2027-01-29', court: 'C2', start: '15:30', duration: 90,
    previewToken: 'verified-demo-preview',
  }
  const seriesRpc = {name: 'win_abono_desk_api', params: {p_token: fakeToken, p_action: 'series.change', p: series}}
  for (const [code, error] of Object.entries({
    ABONO_SERIES_DATE_INVALID: 'Elegí una fecha futura dentro de la vigencia del abono.',
    ABONO_SERIES_UNCHANGED: 'Cambiá el horario, la cancha, la duración o la primera fecha del abono.',
    ABONO_SERIES_REVIEW: 'Hay una fecha que requiere revisión previa. Volvé a verificar el cambio.',
    ABONO_SERIES_PREVIEW_CHANGED: 'El abono o su disponibilidad cambió. Volvé a verificar antes de guardar.',
  })) {
    const actual = await callThroughEdge(series, seriesRpc, {data: null, error: {code: 'P0001', message: code}})
    assert.deepEqual(actual, {status: 409, body: {error, code}})
  }
  console.log('PASS series.change Edge: stale previews and business rejections use HTTP 409')
  const mark = {action: 'calendar.receipt.set', requestId: move.requestId, movementId: move.id, sent: true, revision: 0}
  const receiptRpc = {name: 'win_calendar_api', params: {p_token: fakeToken, p_action: 'receipt.set', p: mark}}
  const staleReceipt = await callThroughEdge(mark, receiptRpc, {data: null, error: {code: 'P0001', message: 'STALE_REVISION'}})
  assert.equal(staleReceipt.status, 409)
  assert.equal(staleReceipt.body.code, 'STALE_REVISION')
  console.log('PASS receipt.set Edge: stale revision preserves STALE_REVISION in the HTTP response')
} finally {
  mockedImport.deregister()
  delete globalThis[clientKey]
  globalThis.fetch = originalFetch
  if (originalDeno === undefined) delete globalThis.Deno
  else globalThis.Deno = originalDeno
}

import assert from 'node:assert/strict'
import { token } from './harness.mjs'

const base = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '')
async function actor() {
  const key = await token(base, { allergens: ['peanut'], diet: 'veg', budget: 500 })
  const headers = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
  const get = (path) => fetch(base + path, { headers, signal: AbortSignal.timeout(95000) })
  const call = async (name, args = {}) => {
    const res = await fetch(base + '/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    })
    assert.equal(res.status, 200)
    const { result } = await res.json()
    return result.isError ? JSON.parse(result.content[0].text) : result.structuredContent
  }
  return { call, get }
}
const [a, b] = await Promise.all([actor(), actor()])
for (const [dish_id, quantity, code] of [
  ['r001-d14', 1, 'DIET_OR_ALLERGEN'],
  ['r001-d16', 1, 'DIET_OR_ALLERGEN'],
  ['r001-d01', 3, 'BUDGET'],
  ['r015-d01', 1, 'CLOSED'],
])
  assert.equal((await a.call('add_to_cart', { dish_id, quantity })).code, code)
assert.equal((await a.call('view_cart')).total, 0)
await a.call('add_to_cart', { dish_id: 'r001-d01' })
assert.equal((await b.call('view_cart')).total, 0)
const { confirmation_id } = await a.call('preview_order')
assert.equal((await b.call('place_order', { confirmation_id })).code, 'CONFIRMATION')
const attempts = await Promise.all([
  a.call('place_order', { confirmation_id }),
  a.call('place_order', { confirmation_id }),
])
assert.equal(attempts.filter((result) => result.placed).length, 1)
const { order_id } = attempts.find((result) => result.placed)
const res = await a.get('/api/orders/' + order_id + '/events')
assert.equal(res.status, 200)
assert.match(res.headers.get('content-type'), /text\/event-stream/)
const events = (await res.text())
  .trim()
  .split('\n\n')
  .map((event) => JSON.parse(event.split('data: ')[1]).status)
assert.deepEqual(events, ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'])
assert.equal((await b.call('track_order', { order_id })).code, 'ORDER')
assert.equal((await a.call('cancel_order', { order_id })).code, 'TOO_LATE')
console.log('Verified direct guardrails, account isolation, concurrent placement and live SSE', events)

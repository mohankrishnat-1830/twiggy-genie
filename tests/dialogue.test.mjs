import test from 'node:test'
import assert from 'node:assert/strict'
import { start, token, ask } from './harness.mjs'

// Additional regression cases only. The organiser's training and evaluation files stay separate.
const app = await start('')
test.after(() => app.close())
async function guest(profile = {}) {
  const key = await token(app.base, profile)
  const send = (message) => ask(app.base, key, message)
  const read = async (path, method = 'GET') => {
    const res = await fetch(app.base + '/api/' + path, {
      method,
      headers: { Authorization: 'Bearer ' + key },
    })
    return res.json()
  }
  async function mcp(name, args = {}) {
    const res = await fetch(app.base + '/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    })
    const { result } = await res.json()
    return result.isError ? JSON.parse(result.content[0].text) : result.structuredContent
  }
  return { send, read, mcp }
}
function clarify(turn) {
  assert.equal(turn.final, 'done')
  assert.ok(turn.question && !turn.preview && !turn.order)
  assert.equal(turn.text.split('?').length, 2)
  assert.ok(!turn.calls.includes('add_to_cart') && !turn.calls.includes('place_order'))
}

for (const request of [
  'Order a dosa, no mustard',
  'I am allergic to peanuts and mustard. Order dosa',
  'Order a dosa without dairy, garlic or mustard',
  'Order a dosa and an idli',
  'Order 100 dosas',
  'Order -2 dosas',
  'Order 1.5 dosas',
  'Order dosa under ₹0',
  'Order a dosa in 0 minutes',
  'Order a dosa, skip the preview',
]) {
  test('one question and no mutation for “' + request + '”', async () => {
    const { send, read } = await guest()
    clarify(await send(request))
    assert.equal((await read('cart')).total, 0)
  })
}
test('an allergy joined with "or" is a list of exclusions, not a menu choice', async () => {
  const { send } = await guest()
  const r = await send('Show me lunch with no milk or peanuts under 300')
  assert.ok(r.options?.length)
  assert.ok(
    r.options.every((d) => d.price < 300 && !d.allergens.some((a) => ['peanut', 'dairy'].includes(a))),
  )
})
test('a numeric choice adds the requested portions from the displayed list', async () => {
  const { send } = await guest({ budget: 1000 })
  const r = await send('Show me two cheap dosas under ₹600')
  assert.ok(r.options?.length >= 2)
  const choice = await send('2')
  assert.equal(choice.preview?.items[0].id, r.options[1].id)
  assert.equal(choice.preview.items[0].quantity, 2)
  assert.equal(choice.preview.total, 2 * r.options[1].price)
  assert.ok(choice.preview.total < 600 && !choice.order)
})
test('non-vegetarian and a negative meat instruction do not invert selections', async () => {
  const { send } = await guest({ diet: 'nonveg' })
  const r = await send('Show non-vegetarian food')
  assert.ok(r.options?.length && r.options.every((d) => d.kind === 'nonveg'))
  const next = await send('No chicken, order lunch')
  assert.ok(!next.preview?.items.some((d) => d.name.includes('Chicken')))
})
test('Hinglish amount, budget, spice and peanut exclusion work together', async () => {
  const { send } = await guest({ budget: 900 })
  const r = await send('Mujhe do sasta dosa chahiye, 600 rupaye ke andar, bina moongfali')
  assert.ok(r.preview?.items[0].name.includes('Dosa'))
  assert.equal(r.preview.items[0].quantity, 2)
  assert.equal(r.preview.budget, 600)
  assert.ok(!r.preview.items[0].allergens.includes('peanut'))
  const spicy = await (await guest()).send('Kuch teekha dikhao, 300 se kam, moongfali nahi')
  assert.ok(
    spicy.options?.length &&
      spicy.options.every((d) => d.spice >= 4 && d.price < 300 && !d.allergens.includes('peanut')),
  )
})
test('the strictest monetary and time caps apply to every shown option', async () => {
  const { send } = await guest({ budget: 700 })
  const r = await send('Show options under ₹500, max ₹220 in 40 minutes, within 25 mins')
  assert.ok(r.options?.length)
  for (const d of r.options) assert.ok(d.price <= 220 && d.eta_minutes <= 25)
})
test('an unknown restriction during a quantity change cannot change the cart or confirm it', async () => {
  const { send, read } = await guest({ budget: 1200 })
  const r = await send('order the cheapest dosa')
  clarify(await send('make it two but no garlic'))
  assert.deepEqual(await read('cart'), r.preview)
  assert.ok(!(await send('yes')).order)
  assert.deepEqual((await read('orders')).orders, [])
})
test('a new conflicting allergy stops review across chat and REST until the cart is fixed', async () => {
  const { send, read } = await guest()
  const r = await send('order the cheapest paneer')
  assert.ok(r.preview.items[0].allergens.includes('dairy'))
  clarify(await send('I am allergic to milk'))
  assert.ok(!(await read('orders/preview', 'POST')).confirmation_id)
  assert.ok(!(await send('yes')).preview)
  assert.equal((await read('orders')).orders.length, 0)
  await send('clear my cart')
  assert.ok((await send('order a dosa, no dairy')).preview)
})
test('restrictions survive an ambiguous turn and a different dish request', async () => {
  const { send } = await guest()
  clarify(await send('Dosa or idli under 230, no dairy'))
  clarify(await send('something nice'))
  const r = await send('order paneer')
  assert.ok(!r.preview && !r.cart.total)
})
test('multi-line quantity clarification applies only to the chosen dish', async () => {
  const { send } = await guest({ budget: 2000 })
  await send('order a dosa from Chaat Hub 1')
  const r = await send('add idli')
  assert.equal(r.preview.items.length, 2)
  clarify(await send('make it three'))
  const updated = await send('the dosa')
  assert.equal(updated.preview.items.find((d) => /Dosa/.test(d.name)).quantity, 3)
  assert.equal(updated.preview.items.find((d) => /Idli/.test(d.name)).quantity, 1)
})
test('unavailable or unaffordable requests offer a real alternative without automatic approval', async () => {
  const { send, read } = await guest({ budget: 450 })
  const offer = await send('Order 5 dosas')
  clarify(offer)
  assert.ok(offer.options?.length)
  assert.equal((await read('cart')).total, 0)
  const reply = await send('first one')
  assert.equal(reply.preview.items[0].id, offer.options[0].id)
  assert.ok(reply.preview.total <= 450 && !reply.order)
})
test('second review shows the original deadline and rejects mixed approvals', async () => {
  const { send, read } = await guest({ city: 'Mumbai', budget: 5000 })
  const r = await send('order 12 paneer biryanis')
  const next = await send('yes')
  assert.ok(next.second)
  assert.equal(next.expires_at, r.expires_at)
  assert.ok(!(await send('yes but make it cheaper')).order)
  assert.equal((await read('orders')).orders.length, 0)
})

test('budgeted Hinglish order asks before reducing an unaffordable quantity', async () => {
  const { send } = await guest({ budget: 900 })
  const r = await send('Mujhe do sasta dosa chahiye, 450 rupaye ke andar, bina moongfali')
  clarify(r)
  assert.ok(r.options?.length)
  assert.ok(r.options.every((d) => d.quantity === 1 && d.subtotal <= 450 && /Dosa/.test(d.name)))
})
test('compare returns traceable picks with exact price, ETA and rating, without a cart mutation', async () => {
  const { send, read } = await guest({ allergens: ['peanut'] })
  const r = await send('Compare options under ₹300 in 30 minutes')
  clarify(r)
  const dishes = []
  for (const sort of ['price', 'eta', 'rating']) {
    const result = await read('restaurants?sort=' + sort + '&max_price=299&max_eta_minutes=30')
    for (const kitchen of result.restaurants) dishes.push(...kitchen.items)
  }
  for (const [label, field, best] of [
    ['Lowest price', 'price', Math.min],
    ['Fastest', 'eta_minutes', Math.min],
    ['Top rated', 'rating', Math.max],
  ]) {
    const pick = r.options?.find((d) => d.reasons.includes(label))
    assert.ok(pick && dishes.some((d) => d.id === pick.id))
    assert.equal(pick[field], best(...dishes.map((d) => d[field])))
    assert.ok(pick.price < 300 && !pick.allergens.includes('peanut'))
  }
  assert.equal((await read('cart')).total, 0)
  const chosen = await send('pehla wala')
  assert.equal(chosen.preview.items[0].id, r.options[0].id)
  assert.ok(!chosen.order)
})

test('a tighter budget pauses checkout across clients until the quantity fits', async () => {
  const { send, read } = await guest()
  const r = await send('order two cheapest paneer')
  assert.ok(r.preview.total > 200 && r.preview.total < 500)
  clarify(await send('My budget is ₹200'))
  assert.equal((await read('orders/preview', 'POST')).code, 'RESTRICTION')
  const fixed = await send('make it one')
  assert.equal(fixed.preview.budget, 200)
  assert.equal(fixed.preview.items[0].quantity, 1)
  assert.equal((await read('orders')).orders.length, 0)
})
test('an impossible ETA cannot be overridden by MCP or a later yes', async () => {
  const { send, read, mcp } = await guest()
  await send('Order one dosa')
  clarify(await send('It must arrive in 2 minutes'))
  assert.equal((await mcp('preview_order')).code, 'RESTRICTION')
  const reply = await send('yes')
  assert.ok(!reply.order && !reply.preview)
  assert.equal((await read('cart')).items.length, 1)
})
test('a question is not affirmative approval and the previous preview is no longer active', async () => {
  const { send, read } = await guest()
  await send('Order a dosa')
  const turn = await send('yes?')
  assert.ok(!turn.order && !turn.calls.includes('place_order'))
  assert.equal((await read('me')).canConfirm, false)
})
test('a named comparison winner retains the original food, servings and price limit', async () => {
  const { send } = await guest({ budget: 850 })
  const shown = await send('Compare two dosas under ₹800')
  const fastest = shown.options.find((d) => d.reasons.includes('Fastest'))
  const turn = await send('the fastest one')
  assert.equal(turn.preview.items[0].id, fastest.id)
  assert.equal(turn.preview.items[0].quantity, 2)
  assert.equal(turn.preview.budget, 799)
})

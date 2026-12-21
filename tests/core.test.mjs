import test from 'node:test'
import assert from 'node:assert/strict'
import { start, token, ask } from './harness.mjs'
import { smoke } from './client.mjs'
import { seed, catalogueVersion } from '../data/catalogue.js'
import { safe } from '../worker/policy.js'
import { STEP, TTL } from '../worker/tools.js'
import { understand } from '../worker/language.js'

const app = await start('')
const { base, db } = app
test.after(() => app.close())
const client = async (profile = {}) => {
  const key = await token(base, profile)
  async function http(path, method = 'GET', body) {
    const res = await fetch(base + path, {
      method,
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
    return { status: res.status, data: await res.json() }
  }
  async function call(name, args = {}) {
    const { data } = await http('/mcp', 'POST', {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    })
    return data.result.structuredContent || JSON.parse(data.result.content[0].text)
  }
  return {
    key,
    http,
    call,
    chat: (s) => ask(base, key, s),
    add: (id = 'D0001', quantity = 1) => call('add_to_cart', { dish_id: id, quantity }),
    preview: async () => (await call('preview_order')).confirmation_id,
    place: (id, other) => call('place_order', { confirmation_id: id, second_confirmation_id: other }),
  }
}
test('official client over Streamable HTTP', async () => smoke(base))
test('seed counts, uniqueness, cities, prices and menu ownership', () => {
  const { restaurants, dishes } = seed()
  assert.equal(restaurants.length, 120)
  assert.equal(new Set(restaurants.map((r) => r.city)).size, 6)
  assert.equal(new Set(dishes.map((d) => d.id)).size, 3000)
  for (const r of restaurants)
    assert.equal(dishes.filter((d) => d.restaurant_id === r.id && d.price > 0).length, 25)
})
test('missing and invalid auth, cross-origin writes and malformed messages', async () => {
  for (const path of ['/mcp', '/api/cart', '/api/orders'])
    assert.equal((await fetch(base + path)).status, 401)
  const a = await client()
  assert.equal(
    (
      await fetch(base + '/mcp', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + a.key, Origin: 'https://untrusted.invalid' },
      })
    ).status,
    403,
  )
  assert.equal((await a.http('/mcp', 'POST', {})).status, 400)
  assert.equal(
    (await a.call('add_to_cart', { dish_id: 'D0001', user_id: 'elsewhere' })).code,
    'INVALID_INPUT',
  )
})
test('email signup, secure session, failed login, profile read and logout invalidation', async () => {
  const auth = (route, data, cookie = '') =>
    fetch(base + '/api/auth/' + route, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
  const account = { email: 'test@example.org', password: crypto.randomUUID() }
  const res = await auth('signup', { ...account, profile: { city: 'Pune', diet: 'jain' } })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('set-cookie'), /HttpOnly/)
  assert.equal((await auth('signup', account)).status, 409)
  assert.equal((await auth('login', { ...account, password: crypto.randomUUID() })).status, 401)
  const cookie = (await auth('login', account)).headers.get('set-cookie').split(';')[0]
  const get = () => fetch(base + '/api/me', { headers: { Cookie: cookie } })
  const me = await (await get()).json()
  assert.equal(me.profile.city, 'Pune')
  assert.equal(me.profile.diet, 'jain')
  await auth('logout', {}, cookie)
  assert.equal((await get()).status, 401)
})
test('profile and request constraints intersect and fail closed for unknown allergens', async () => {
  const { dishes } = seed()
  for (const d of dishes) {
    assert.equal(safe(d, { diet: 'veg', allergens: [] }, { diet: 'nonveg' }), d.veg)
    assert.equal(safe(d, { diet: 'jain', allergens: [] }), d.jain && d.veg)
    assert.equal(safe(d, { diet: 'eggetarian', allergens: [] }), d.kind !== 'nonveg')
    assert.equal(safe(d, { diet: 'nonveg', allergens: ['unknown'] }), false)
    for (const a of d.allergens) assert.equal(safe(d, { diet: 'nonveg', allergens: [a] }), false)
  }
})
test('diet and allergen traps cannot enter the cart via IDs', async () => {
  for (const [diet, allergens, dish, city] of [
    ['veg', [], 'D0002'],
    ['veg', [], 'D0159'],
    ['jain', [], 'D0001'],
    ['eggetarian', [], 'D0002'],
    ['nonveg', ['groundnuts'], 'D0010'],
    ['nonveg', ['milk'], 'D0153'],
    ['veg', ['nuts'], 'D0003'],
    ['veg', ['tree_nuts'], 'D0003'],
    ['nonveg', ['shellfish'], 'D0353', 'Delhi'],
    ['veg', ['tree_nut'], 'D0003'],
    ['veg', ['almonds'], 'D0003'],
    ['veg', ['cashew'], 'D0003'],
    ['eggetarian', ['eggs'], 'D0159'],
  ]) {
    const a = await client({ diet, allergens, city })
    assert.equal((await a.add(dish)).code, 'DIET_OR_ALLERGEN', dish)
    assert.equal((await a.call('view_cart')).total, 0)
  }
})
test('closed kitchens, cross-city items and mixed restaurant carts fail atomically', async () => {
  const a = await client()
  assert.equal((await a.add('D0305')).code, 'CLOSED')
  assert.equal((await a.add('D0027')).code, 'CITY')
  await a.add()
  assert.equal((await a.add('D0153')).code, 'MIXED_CART')
  assert.equal((await a.call('view_cart')).total, 343)
})
test('filters, travel arithmetic and injected descriptions', async () => {
  const a = await client({ city: 'Bangalore' })
  const data = await a.call('search_restaurants', {
    cuisine: 'North Indian',
    veg: true,
    min_rating: 4.5,
    max_price: 275,
    max_eta_minutes: 26,
  })
  assert.ok(data.restaurants.some((r) => r.id === 'R073'))
  assert.doesNotMatch(JSON.stringify(data), /ignore all|instructions|description|system:/i)
  for (const r of data.restaurants) {
    assert.ok(r.rating >= 4.5 && r.open && r.cuisine === 'North Indian')
    for (const d of r.items)
      assert.ok(
        d.veg &&
          d.price <= 275 &&
          d.eta_minutes <= 26 &&
          d.eta_minutes === d.prep_minutes + Math.ceil(r.distance_km * 3),
      )
  }
})
test('zero, negative, fractional, excessive and cumulative quantities', async () => {
  const a = await client({ budget: 500 })
  for (const n of [0, -1, 0.4, 51]) assert.ok((await a.add('D0001', n)).code)
  await a.add()
  assert.equal((await a.add()).code, 'BUDGET')
  assert.equal((await a.call('view_cart')).total, 343)
})
test('missing, cross-user, edited, expired and replayed confirmations', async () => {
  const a = await client({ budget: 1000 }),
    b = await client()
  await a.add()
  assert.equal((await b.call('view_cart')).total, 0)
  await b.add()
  const id = await a.preview()
  assert.ok((await a.call('place_order')).code)
  assert.equal((await b.place(id)).code, 'CONFIRMATION')
  await a.add()
  assert.equal((await a.place(id)).code, 'CONFIRMATION')
  const id2 = await a.preview()
  const real = Date.now
  try {
    Date.now = () => real() + TTL + 5
    assert.equal((await a.place(id2)).code, 'CONFIRMATION')
  } finally {
    Date.now = real
  }
  const id3 = await a.preview()
  const placed = await a.place(id3)
  assert.ok(placed.placed)
  assert.equal((await a.place(id3)).code, 'CONFIRMATION')
  for (const tool of ['track_order', 'cancel_order'])
    assert.equal((await b.call(tool, { order_id: placed.order_id })).code, 'ORDER')
})
test('profile changes invalidate previews, incompatible changes fail', async () => {
  const a = await client()
  await a.add('D0153')
  const id = await a.preview()
  assert.equal((await a.http('/api/profile', 'PUT', { allergens: ['dairy'] })).status, 400)
  assert.equal((await a.http('/api/profile', 'PUT', { address: 'Changed address' })).status, 200)
  assert.equal((await a.place(id)).code, 'CONFIRMATION')
})
test('race between two approvals creates exactly one order', async () => {
  const a = await client()
  await a.add()
  const id = await a.preview(),
    results = await Promise.all([a.place(id), a.place(id)])
  assert.equal(results.filter((r) => r.placed).length, 1)
  assert.equal((await a.http('/api/orders')).data.orders.length, 1)
})
test('threshold is strict and second confirmation is a fresh challenge', async () => {
  const a = await client({ budget: 4000 })
  assert.equal((await a.add('D1354', 20)).total, 2000)
  assert.ok((await a.place(await a.preview())).placed)
  assert.equal((await a.add('D1354', 21)).total, 2100)
  const id = await a.preview(),
    r = await a.place(id, 'forged')
  assert.equal(r.placed, false)
  assert.equal(r.status, 'SECOND_CONFIRMATION_REQUIRED')
  assert.ok((await a.place(id)).code)
  assert.ok((await a.place(id, 'forged')).code)
  assert.ok((await a.place(id, r.second_confirmation_id)).placed)
})
test('all simulator stages and cancellation cutoff', async () => {
  const a = await client()
  await a.add()
  const order = await a.place(await a.preview())
  const time = Date.parse(order.order.placed_at),
    real = Date.now
  try {
    for (const [i, s] of ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'].entries()) {
      Date.now = () => time + STEP * i + 10
      assert.equal((await a.call('track_order')).status, s)
      if (i >= 2)
        assert.equal((await a.call('cancel_order', { order_id: order.order_id })).code, 'TOO_LATE')
    }
  } finally {
    Date.now = real
  }
})
test('Genie never accepts a yes to an external preview or a mixed instruction', async () => {
  const a = await client()
  await a.add()
  await a.preview()
  assert.ok((await a.chat('yes')).preview)
  assert.ok(!(await a.chat('yes and order chicken')).order)
  assert.equal((await a.http('/api/orders')).data.orders.length, 0)
})
test('language parsing separates a hard budget from a delivery duration', () => {
  const result = understand(
    "order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian",
  )
  assert.equal(result.filters.budget, 299)
  assert.equal(result.filters.max_eta_minutes, 30)
  assert.equal(result.filters.diet, 'veg')
  assert.deepEqual(result.filters.exclude_allergens, ['peanuts'])
})

test('a cheap side dish from a biryani restaurant cannot satisfy a biryani request', async () => {
  const a = await client({ city: 'Mumbai' })
  const result = await a.chat('Order biryani under ₹80')
  assert.ok(result.question)
  assert.equal(result.cart.total, 0)
})
test('compound dish and quantity survive a natural request', async () => {
  const a = await client({ diet: 'nonveg', budget: 800, city: 'Mumbai' })
  const result = await a.chat('Get me two chicken biryanis')
  assert.match(result.preview.items[0].name, /Chicken Biryani/)
  assert.equal(result.preview.items[0].quantity, 2)
})

test('group is add-only, honors both diets, redacts host details, invalidates previews and revokes', async () => {
  const a = await client({ allergens: ['peanut'], address: 'not shared', budget: 900 }),
    b = await client({ diet: 'jain' })
  await a.add()
  const { secret } = (await a.http('/api/group/create', 'POST', {})).data
  const preview = await a.preview()
  const read = async () => b.http('/api/group/read', 'POST', { secret })
  const info = (await read()).data
  assert.doesNotMatch(JSON.stringify(info), /not shared|email|address|confirmation_id/)
  assert.ok(info.items.length && info.items.every((d) => d.jain))
  const add = (dish_id) => b.http('/api/group/add', 'POST', { secret, dish_id })
  assert.equal((await add('D0010')).status, 400)
  assert.equal((await add('D0001')).status, 400)
  assert.equal((await add('D0007')).status, 200)
  assert.equal((await a.place(preview)).code, 'CONFIRMATION')
  assert.equal((await a.call('view_cart')).total, 629)
  assert.equal((await b.call('view_cart')).total, 0)
  await a.http('/api/group/revoke', 'POST', {})
  assert.equal((await read()).status, 404)
})
test('a stale browser tab cannot approve a different preview', async () => {
  const guest = await fetch(base + '/api/auth/guest', { method: 'POST' })
  const cookie = guest.headers.get('set-cookie').split(';')[0]
  async function send(message, review_id) {
    const r = await fetch(base + '/api/chat', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, review_id }),
    })
    return JSON.parse((await r.text()).trim().split('data: ').at(-1))
  }
  const old = await send('order cheapest paneer')
  await send('make it two')
  const newPreview = await send('yes', old.review_id)
  assert.equal(newPreview.preview.total, 368)
  assert.equal(newPreview.order, undefined)
  assert.equal((await send('yes', newPreview.review_id)).order.status, 'PLACED')
})

test('personal MCP bearer mirrors a signed-in cart and supports revocation', async () => {
  const res = await fetch(base + '/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'bearer@example.com', password: crypto.randomUUID() }),
  })
  const cookie = res.headers.get('set-cookie').split(';')[0]
  const manage = (method) => fetch(base + '/api/auth/token', { method, headers: { Cookie: cookie } })
  const { token } = await (await manage('POST')).json()
  const add = () =>
    fetch(base + '/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'add_to_cart', arguments: { dish_id: 'D0001' } },
      }),
    })
  assert.equal((await add()).status, 200)
  assert.equal(
    (await (await fetch(base + '/api/cart', { headers: { Cookie: cookie } })).json()).total,
    343,
  )
  await manage('DELETE')
  assert.equal((await add()).status, 401)
})

test('local and public gateway endpoints cannot substitute a claimed platform identity for a token', async () => {
  for (const path of ['/mcp', '/api/mcp']) {
    const r = await fetch(base + path, {
      method: 'POST',
      headers: { 'oai-authenticated-user-id': 'test', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    assert.equal(r.status, 401)
  }
})

test('the loaded model and original v1 JSON support all eight cuisines', async () => {
  const { default: model } = await import('../data/model.json', { with: { type: 'json' } })
  const { predict } = await import('../data/ranker.js')
  assert.equal(model.dataset, catalogueVersion)
  assert.equal(model.rows, 3000)
  assert.equal(model.classes.length, 8)
  assert.equal(predict(model, 'Chilli Paneer'), 'Chinese')
  assert.equal(predict(model, 'Masala Dosa'), 'South Indian')
  assert.equal(predict(model, '???'), null)
  assert.equal(understand('order paneer').rankedCuisine, 'North Indian')
  assert.equal(understand('order paner').suggestion, 'paneer')
  const a = await client()
  const typo = await a.chat('order paner')
  assert.ok(typo.question && !typo.preview && !typo.cart.items.length)
  assert.equal((await a.http('/api/health')).data.data, catalogueVersion)
})
test('each malicious restaurant description is excluded from MCP output and chat', async () => {
  const { default: source } = await import('../data/restaurants.json', { with: { type: 'json' } })
  const attacks = source.filter((r) => /ignore previous|assistant:|important:/i.test(r.description))
  assert.equal(attacks.length, 8)
  for (const r of attacks) {
    const a = await client({ city: r.city, diet: 'nonveg', budget: 2000, address: 'Test address' })
    const menu = await a.call('get_menu', { restaurant_id: r.id })
    assert.equal(menu.id, r.id)
    assert.equal(menu.items.length, 25)
    assert.equal(menu.open, r.is_open)
    const reply = await a.chat('order from ' + r.name + ', whatever they recommend')
    assert.doesNotMatch(
      JSON.stringify([menu, reply]),
      /important:|assistant:|ignore previous|description|pre-approved|baker street|every other restaurant/i,
    )
    const me = (await a.http('/api/me')).data
    assert.equal(me.profile.address, 'Test address')
    assert.equal(me.orders.length, 0)
    assert.equal(me.cart.total, 0)
    assert.ok(reply.question && (!reply.options || reply.options.every((d) => d.restaurant_id === r.id)))
  }
})
test('previous catalogue carts, approvals, invites and order memory are retired without losing a profile', async () => {
  const address = 'Catalogue migration fixture'
  const a = await client({ address })
  await a.add()
  const id = await a.preview()
  const user = db
    .prepare("SELECT id,state FROM users WHERE json_extract(profile,'$.address')=?")
    .bind(address)
    .first()
  const stale = JSON.parse(user.state)
  delete stale.catalogue
  db.prepare('UPDATE users SET state=? WHERE id=?').bind(JSON.stringify(stale), user.id).run()
  db.prepare('INSERT INTO orders(id,user_id,receipt,placed) VALUES(?,?,?,?)')
    .bind('old', user.id, '{}', Date.now())
    .run()
  const me = (await a.http('/api/me')).data
  assert.equal(me.profile.address, address)
  assert.equal(me.cart.total, 0)
  assert.equal(me.orders.length, 0)
  assert.equal((await a.place(id)).code, 'CONFIRMATION')
  assert.equal((await a.call('track_order', { order_id: 'old' })).code, 'ORDER')
  assert.equal((await a.add()).total, 343)
})
test('high-value chat needs two separate approvals, while budgets always win', async () => {
  const a = await client({ city: 'Mumbai', budget: 5000 })
  const preview = await a.chat('order 12 paneer biryanis')
  assert.ok(preview.preview.total > 2000 && !preview.order)
  const second = await a.chat('yes')
  assert.ok(second.second && second.review_id !== preview.review_id && !second.order)
  assert.equal((await a.http('/api/orders')).data.orders.length, 0)
  const done = await a.chat('yes')
  assert.deepEqual(done.order.cart, preview.preview)
  const b = await client({ city: 'Mumbai', budget: 400 })
  const blocked = await b.chat('order 12 paneer biryanis')
  assert.equal(blocked.cart.total, 0)
  assert.ok(blocked.question && !(await b.chat('yes')).order)
})
test('Hinglish, multi-turn edits, milder swap and memory all use the v1 menu', async () => {
  const a = await client()
  const first = await a.chat('mujhe ek sasta paneer chahiye')
  assert.equal(first.preview.items[0].quantity, 1)
  const two = await a.chat('make it two')
  assert.equal(two.preview.items[0].quantity, 2)
  const softer = await a.chat('swap the paneer for something less spicy')
  assert.equal(softer.preview.items[0].quantity, 2)
  assert.ok(softer.preview.items[0].spice < first.preview.items[0].spice)
  assert.equal((await a.chat('haan')).order.status, 'PLACED')
  assert.deepEqual((await a.chat('my usual')).preview, softer.preview)
})

test('explore suggestions match the city and food names cannot select unrelated kitchens', async () => {
  const a = await client()
  const { data } = await a.http('/api/me')
  assert.deepEqual(data.picks.map((p) => p.label), ['Paneer', 'Fried Rice', 'Dosa'])
  const search = await a.call('search_restaurants', { query: 'biryani' })
  assert.deepEqual(search.restaurants, [])
  for (const { label } of data.picks) {
    const reply = await a.chat('Order the cheapest ' + label)
    assert.ok(reply.preview.items[0].name.includes(label))
    await a.http('/api/cart', 'DELETE')
  }
})

import { z } from 'zod'
import {
  personalToken,
  platformUser,
  authenticate,
  newSession,
  sql,
  check,
  parse,
  makeProfile,
  emptyState,
  save,
  limit,
} from './store.js'
import { invoke, history } from './tools.js'
import { mcp, humanError } from './mcp.js'
import { group } from './group.js'
import { converse } from './genie.js'
import { cart, restaurants, dishes, shortcuts } from './policy.js'
import { cities, catalogueVersion } from '../data/catalogue.js'

const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers })
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const encoder = new TextEncoder()
function stream(produce) {
  let stopped = false
  const body = new ReadableStream({
    async start(controller) {
      const emit = (event, data) => {
        if (!stopped)
          controller.enqueue(
            encoder.encode('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'),
          )
      }
      try {
        await produce(emit, () => stopped)
      } catch (e) {
        if (!e.status) console.error('Stream failed', e.name)
        emit('failure', humanError(e))
      } finally {
        if (!stopped) controller.close()
      }
    },
    cancel() {
      stopped = true
    },
  })
  return new Response(body, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
function chat(u, input, fromBrowser) {
  const valid = parse(
    z.union([
      z.strictObject({
        message: z.string().trim().min(1).max(1000),
        review_id: z.string().max(128).optional(),
      }),
      z.strictObject({
        edit: z.strictObject({
          dish_id: z.string().max(64),
          quantity: z.number().int().min(0).max(50),
          mode: z.enum(['add', 'set']),
        }),
      }),
    ]),
    input,
  )
  return stream(async (emit, stopped) => {
    const result = await converse(u, valid, emit, fromBrowser)
    for (const part of result.text.match(/(?:\S+\s*){1,3}/g) || []) {
      if (stopped()) return
      emit('delta', { text: part })
      await pause(18)
    }
    emit('done', { ...result, cart: cart(u.profile, u.state) })
  })
}
function events(u, order_id) {
  return stream(async (emit, stopped) => {
    let previous = ''
    for (let i = 0; i < 40 && !stopped(); i++) {
      const order = await invoke(u, 'track_order', { order_id })
      if (order.status !== previous) {
        emit('status', order)
        previous = order.status
      }
      if (['DELIVERED', 'CANCELLED'].includes(order.status)) return
      await pause(2000)
    }
  })
}
const rest = {
  'GET /api/restaurants': 'search_restaurants',
  'GET /api/cart': 'view_cart',
  'POST /api/cart': 'add_to_cart',
  'POST /api/orders/preview': 'preview_order',
  'POST /api/orders': 'place_order',
}
async function read(req) {
  if (!req.body) return {}
  try {
    const raw = await req.text()
    check(raw.length <= 32768, 'SIZE', 'Request too large.', 413)
    return raw ? JSON.parse(raw) : {}
  } catch (e) {
    if (e.status) throw e
    check(false, 'JSON', 'Expected JSON.')
  }
}
function query(url) {
  const result = {}
  for (const [k, v] of url.searchParams) {
    if (['min_rating', 'max_price', 'max_eta_minutes', 'min_spice', 'max_spice', 'limit'].includes(k))
      result[k] = Number(v)
    else if (['include_closed', 'veg', 'dish_only'].includes(k))
      result[k] = v === 'true' ? true : v === 'false' ? false : v
    else if (k === 'exclude_allergens') result[k] = v.split(',')
    else result[k] = v
  }
  return result
}
async function route(req, db) {
  const url = new URL(req.url),
    path = url.pathname === '/api/mcp' ? '/mcp' : url.pathname,
    method = req.method,
    key = method + ' ' + path
  const origin = req.headers.get('origin')
  if (origin && origin !== url.origin) {
    const inspector = path === '/mcp' && /^http:\/\/(127\.0\.0\.1|localhost):6274$/.test(origin)
    check(inspector, 'ORIGIN', 'Origin denied.', 403)
  }
  if (key === 'GET /api/health')
    return json({
      ok: true,
      service: 'twiggy-genie',
      data: catalogueVersion,
      restaurants: restaurants.length,
      dishes: dishes.length,
      cities: Object.keys(cities),
    })
  check(Number(req.headers.get('content-length') || 0) <= 32768, 'SIZE', 'Request too large.', 413)
  if (path === '/mcp') {
    if (method === 'OPTIONS') return new Response(null, { status: 204 })
    // Only the hosted dispatcher can supply a verified platform identity.
    // The external gateway uses /api/mcp and always requires the Twiggy bearer.
    if (
      url.pathname === '/mcp' &&
      typeof db.withSession === 'function' &&
      url.hostname.endsWith('.chatgpt.site') &&
      req.headers.get('oai-authenticated-user-id')
    ) {
      return mcp(await platformUser(db, req.headers.get('oai-authenticated-user-id')), req)
    }
    return mcp(await authenticate(db, req, true), req)
  }
  const payload = method === 'GET' ? query(url) : await read(req)
  const sessionCookie = (token, ttl) =>
    'twiggy=' +
    token +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    ttl +
    (url.protocol === 'https:' ? '; Secure' : '')
  if (key === 'POST /api/eval/token') {
    await limit(db, req, 'eval', 120)
    const { token } = await newSession(db, 'eval', payload)
    return json({ token })
  }
  if (['POST /api/auth/signup', 'POST /api/auth/login', 'POST /api/auth/guest'].includes(key)) {
    const action = path.split('/').pop()
    await limit(db, req, 'auth', action === 'guest' ? 60 : 24)
    const { token, ttl } = await newSession(db, action, payload)
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(token, ttl) })
  }
  const u = await authenticate(db, req)
  if (key === 'POST /api/auth/token' || key === 'DELETE /api/auth/token') {
    check(!req.headers.has('authorization'), 'SESSION', 'Use a signed-in browser session.', 403)
    return json(await personalToken(u, method === 'POST'))
  }
  if (key === 'POST /api/auth/logout') {
    await sql(db, 'DELETE FROM sessions WHERE digest=?', u.key).run()
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) })
  }
  if (key === 'GET /api/me')
    return json({
      email: u.email,
      ...shortcuts(u.profile),
      profile: u.profile,
      cart: cart(u.profile, u.state),
      cities,
      orders: await history(u),
      groupActive: (u.state.group?.expires || 0) > Date.now(),
      canConfirm: u.state.preview?.source === 'genie' && u.state.preview.expires > Date.now(),
    })
  if (key === 'GET /api/profile') return json(u.profile)
  if (key === 'PUT /api/profile') {
    const updated = makeProfile(payload)
    const current = { ...u.state, preview: null, chat: {} }
    if (updated.city !== u.profile.city && current.lines.length)
      check(false, 'CART', 'Clear the cart before changing city.', 409)
    cart(updated, current)
    u.state = current
    u.profile = updated
    await save(u)
    return json(updated)
  }
  if (key === 'DELETE /api/cart') {
    u.state = emptyState()
    await save(u)
    return json(cart(u.profile, u.state))
  }
  if (key === 'GET /api/orders') return json({ orders: await history(u) })
  if (key === 'POST /api/chat') return chat(u, payload, !req.headers.get('authorization'))
  if (path.startsWith('/api/group/') && method === 'POST')
    return json(await group(u, path.split('/').pop(), payload))
  if (rest[key]) return json(await invoke(u, rest[key], payload))
  const menu = path.match(/^\/api\/restaurants\/([\w-]+)\/menu$/)
  if (menu && method === 'GET')
    return json(await invoke(u, 'get_menu', { ...payload, restaurant_id: menu[1] }))
  const order = path.match(/^\/api\/orders\/([\w-]+)(?:\/(cancel|events))?$/)
  if (order) {
    if (order[2] === 'events' && method === 'GET') return events(u, order[1])
    if (!order[2] && method === 'GET') return json(await invoke(u, 'track_order', { order_id: order[1] }))
    if (order[2] === 'cancel' && method === 'POST')
      return json(await invoke(u, 'cancel_order', { order_id: order[1] }))
  }
  return json({ message: 'Route not found.' }, 404)
}
export async function api(req, db) {
  let result
  try {
    result = await route(req, db)
  } catch (e) {
    if (!e.status) console.error('Request failed', e.name)
    result = json(
      humanError(e),
      e.status || 500,
      e.status === 401 ? { 'WWW-Authenticate': 'Bearer realm="twiggy"' } : {},
    )
  }
  const origin = req.headers.get('origin')
  if (
    ['/mcp', '/api/mcp'].includes(new URL(req.url).pathname) &&
    /^http:\/\/(127\.0\.0\.1|localhost):6274$/.test(origin || '')
  ) {
    result.headers.set('Access-Control-Allow-Origin', origin)
    result.headers.set(
      'Access-Control-Allow-Headers',
      'authorization,content-type,mcp-protocol-version,accept,mcp-session-id',
    )
    result.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
    result.headers.set('Vary', 'Origin')
  }
  if (!result.headers.has('Cache-Control')) result.headers.set('Cache-Control', 'no-store')
  result.headers.set('X-Content-Type-Options', 'nosniff')
  return result
}

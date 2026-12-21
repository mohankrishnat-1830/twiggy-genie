import { z } from 'zod'
import { cities, cityName, catalogueVersion } from '../data/catalogue.js'
export function check(condition, code, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { code, status })
}
export function parse(schema, input) {
  const result = schema.safeParse(input)
  if (!result.success) {
    const issue = result.error.issues[0]
    check(false, 'INVALID_INPUT', issue.path.join('.') + ' ' + issue.message)
  }
  return result.data
}
export const diet = z.enum(['veg', 'nonveg', 'jain', 'eggetarian'])
export const allergens = z.array(z.string().trim().min(1).max(48)).max(32)
const profileSchema = z.strictObject({
  diet: diet.default('veg'),
  allergens: allergens.default([]),
  budget: z.number().int().min(1).max(100000).default(500),
  city: z.string().trim().min(1).max(60).default('Bengaluru'),
  address: z.string().trim().min(1).max(180).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
})
export function makeProfile(input) {
  const p = parse(profileSchema, input)
  const city = cityName(p.city)
  check(
    typeof city === 'string',
    'CITY',
    'Choose a supported city. Available cities include ' + Object.keys(cities).join(', ') + '.',
  )
  const [lat, lon, area] = cities[city]
  check((p.lat == null) === (p.lon == null), 'LOCATION', 'Provide both lat and lon.')
  return { ...p, city, address: p.address || area, lat: p.lat ?? lat, lon: p.lon ?? lon }
}
export function emptyState() {
  return { catalogue: catalogueVersion, lines: [], filters: {}, preview: null, chat: {} }
}
export function readState(raw) {
  const state = JSON.parse(raw)
  // Keep accounts and profile data. A stale approval must never price a new menu.
  return state.catalogue === catalogueVersion ? state : emptyState()
}
const bytes = (s) => new TextEncoder().encode(s)
const hex = (b) => Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, '0')).join('')
export const random = () => hex(crypto.getRandomValues(new Uint8Array(32)))
export async function digest(s) {
  return hex(await crypto.subtle.digest('SHA-256', bytes(s)))
}
async function passwordHash(password, salt = random()) {
  const key = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, ['deriveBits'])
  const value = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 100000, salt: bytes(salt) },
    key,
    256,
  )
  return salt + '.' + hex(value)
}
function equal(a, b) {
  let mismatch = a.length ^ b.length
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return mismatch === 0
}
export const sql = (db, q, ...args) => (args.length ? db.prepare(q).bind(...args) : db.prepare(q))
export async function limit(db, request, action, max) {
  const t = Date.now(),
    slice = Math.floor(t / 60000)
  const key = await digest([request.headers.get('cf-connecting-ip') || 'local', slice, action].join('/'))
  const record = await sql(
    db,
    `INSERT INTO rate_limits(bucket,count,expires) VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count`,
    key,
    t + 120000,
  ).first()
  check(record.count <= max, 'RATE_LIMIT', 'Too many attempts. Try again in a minute.', 429)
  if (record.count === 1) await sql(db, 'DELETE FROM rate_limits WHERE expires<?', t).run()
}
export async function newSession(db, action, body) {
  let email = null,
    password = null,
    id = crypto.randomUUID()
  if (['signup', 'login'].includes(action)) {
    const auth = parse(
      z.strictObject({
        email: z.string().trim().email().max(254),
        password: z.string().min(10).max(128),
        profile: z.unknown().optional(),
      }),
      body,
    )
    email = auth.email.toLowerCase()
    if (action === 'login') {
      const existing = await sql(db, 'SELECT id,password FROM users WHERE email=?', email).first()
      const hash = await passwordHash(auth.password, existing?.password?.split('.')[0])
      check(
        equal(hash, existing?.password || '') && existing,
        'LOGIN',
        'Check your email and password.',
        401,
      )
      id = existing.id
    } else password = await passwordHash(auth.password)
  }
  if (action !== 'login') {
    const profile = makeProfile(action === 'eval' ? body : action === 'signup' ? body.profile || {} : {})
    const res = await sql(
      db,
      `INSERT INTO users(id,email,password,profile,state,created) VALUES(?,?,?,?,?,?)
      ON CONFLICT(email) DO NOTHING`,
      id,
      email,
      password,
      JSON.stringify(profile),
      JSON.stringify(emptyState()),
      Date.now(),
    ).run()
    check(res.meta.changes === 1, 'EXISTS', 'This email is already registered.', 409)
  }
  const token = random(),
    ttl = action === 'eval' ? 86400 : 604800
  await sql(
    db,
    'INSERT INTO sessions(digest,user_id,expires) VALUES(?,?,?)',
    await digest(token),
    id,
    Date.now() + ttl * 1000,
  ).run()
  return { token, ttl }
}
export async function authenticate(db, req, bearerOnly = false) {
  const auth = req.headers.get('authorization')
  const token = auth
    ? auth.match(/^Bearer ([0-9a-f]{64})$/i)?.[1]
    : !bearerOnly && req.headers.get('cookie')?.match(/(?:^|;\s*)twiggy=([0-9a-f]{64})(?:;|$)/)?.[1]
  check(token, 'AUTH', 'Sign in or send a valid bearer token.', 401)
  const key = await digest(token)
  const row = await sql(
    db,
    `SELECT u.id,u.email,u.state,u.profile,u.revision FROM users u
    JOIN sessions s ON u.id=s.user_id WHERE s.digest=? AND s.expires>?`,
    key,
    Date.now(),
  ).first()
  check(row, 'AUTH', 'Your session expired. Sign in again.', 401)
  return {
    db,
    key,
    id: row.id,
    email: row.email,
    state: readState(row.state),
    profile: JSON.parse(row.profile),
    revision: row.revision,
  }
}
// Optimistic transaction. A stale request cannot overwrite another tab or place twice.
// D1 batch executes the account update and conditional order insert atomically.
export async function save(user, order = null) {
  const { db, id, revision, state, profile } = user,
    write = crypto.randomUUID()
  const update = sql(
    db,
    'UPDATE users SET state=?,profile=?,revision=revision+1,last_write=?,group_hash=? WHERE id=? AND revision=?',
    JSON.stringify(state),
    JSON.stringify(profile),
    write,
    state.group?.hash ?? null,
    id,
    revision,
  )
  const result = order
    ? (
        await db.batch([
          update,
          sql(
            db,
            `INSERT INTO orders(id,user_id,receipt,placed)
    SELECT ?,id,?,? FROM users WHERE id=? AND last_write=?`,
            order.id,
            JSON.stringify(order.receipt),
            order.placed,
            id,
            write,
          ),
        ])
      )[0]
    : await update.run()
  check(
    result.meta.changes === 1,
    'CONFLICT',
    'The cart changed elsewhere. Review the latest cart and try again.',
    409,
  )
  user.revision++
}

export async function personalToken(u, issue) {
  check(u.email, 'SIGN_IN', 'Sign in to manage an account token.', 403)
  const remove = sql(u.db, 'DELETE FROM sessions WHERE user_id=? AND personal=1', u.id)
  if (!issue) {
    await remove.run()
    return { revoked: true }
  }
  const token = random()
  await u.db.batch([
    remove,
    sql(
      u.db,
      'INSERT INTO sessions(digest,user_id,expires,personal) VALUES(?,?,?,1)',
      await digest(token),
      u.id,
      Date.now() + 3600000,
    ),
  ])
  return { token }
}

// A Sites-authenticated assistant gets its own isolated identity. The gateway
// and Node server never accept this identity from HTTP callers.
export async function platformUser(db, subject) {
  const id = 'site_' + (await digest(subject))
  const read = () => sql(db, 'SELECT profile,state,revision FROM users WHERE id=?', id).first()
  let row = await read()
  if (!row) {
    await sql(
      db,
      'INSERT INTO users(id,profile,state,created) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING',
      id,
      JSON.stringify(makeProfile({})),
      JSON.stringify(emptyState()),
      Date.now(),
    ).run()
    row = await read()
  }
  return {
    db,
    id,
    profile: JSON.parse(row.profile),
    state: readState(row.state),
    revision: row.revision,
  }
}

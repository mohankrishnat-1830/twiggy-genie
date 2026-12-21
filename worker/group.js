import { z } from 'zod'
import { check, digest, parse, random, save, sql, readState } from './store.js'
import { cart, safe } from './policy.js'
import { invoke } from './tools.js'

// The link grants only filtered menu access and one-unit additions. No receipt,
// identity, address, account mutation or checkout endpoint accepts a link.
export async function group(u, action, body) {
  if (action === 'create') {
    check(u.state.lines.length, 'EMPTY', 'Add the first dish before inviting friends.')
    const secret = random()
    const expires = Date.now() + 30 * 60000
    u.state.group = { hash: await digest(secret), expires }
    u.state.preview = null
    await save(u)
    return { secret, expires }
  }
  if (action === 'revoke') {
    delete u.state.group
    u.state.preview = null
    await save(u)
    return { ok: true }
  }
  const data = parse(
    z.strictObject({ secret: z.string().length(64), dish_id: z.string().max(48).optional() }),
    body,
  )
  const row = await sql(
    u.db,
    'SELECT id,profile,state,revision FROM users WHERE group_hash=?',
    await digest(data.secret),
  ).first()
  check(row, 'LINK', 'This invitation is no longer active.', 404)
  const owner = { ...row, db: u.db, state: readState(row.state), profile: JSON.parse(row.profile) }
  check(owner.state.group?.expires > Date.now(), 'LINK', 'This invitation expired.', 410)
  const c = cart(owner.profile, owner.state)
  const menu = await invoke(owner, 'get_menu', {
    restaurant_id: c.restaurant.id,
    max_price: Math.max(0, c.budget - c.total),
  })
  const items = menu.items.filter(
    (d) =>
      safe(d, u.profile) &&
      safe(d, owner.profile, owner.state.filters) &&
      d.price <= u.profile.budget &&
      d.eta_minutes <= (owner.state.filters.max_eta_minutes ?? Infinity),
  )
  if (action === 'read') return { restaurant: menu.name, city: menu.city, items }
  check(
    action === 'add' && items.some((d) => d.id === data.dish_id),
    'UNAVAILABLE',
    'That dish is no longer available within the shared budget.',
  )
  await invoke(owner, 'add_to_cart', { dish_id: data.dish_id, quantity: 1 })
  return { added: true }
}

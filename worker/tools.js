import { catalogueVersion } from '../data/catalogue.js'
import { z } from 'zod'
import { parse, check, diet, allergens, save, sql, emptyState, random } from './store.js'
import { browse, cart, byId, tighten, reconcile } from './policy.js'

const str = z.string().min(1).max(128),
  num = z.number(),
  int = z.number().int(),
  bool = z.boolean()
const optional = (schema) => schema.optional()
const object = z.strictObject
const rest = {
  id: str,
  name: str,
  city: str,
  area: str,
  cuisine: str,
  rating: num,
  open: bool,
  is_open: bool,
  open_hours: str,
  lat: num,
  lng: num,
  price_band: int,
  distance_km: num,
  travel_minutes: int,
}
const dish = {
  id: str,
  restaurant_id: str,
  name: str,
  price: int,
  prep_minutes: int,
  spice: int,
  spice_level: int,
  rating: num,
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: bool,
  veg: bool,
  jain: bool,
  kind: z.enum(['veg', 'egg', 'nonveg']),
  allergens,
}
const menu = object({
  ...rest,
  eta_minutes: int.nullable(),
  min_price: int.nullable(),
  items: z.array(object({ ...dish, eta_minutes: int })),
})
const cartSchema = object({
  restaurant: object(rest).nullable(),
  items: z.array(object({ ...dish, quantity: int, subtotal: int })),
  total: int,
  budget: int,
  eta_minutes: int,
  currency: z.literal('INR'),
  requires_second_confirmation: bool,
})
const stages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
export const STEP = 15000
export const TTL = 5 * 60000
const orderSchema = object({
  order_id: str,
  status: z.enum([...stages, 'CANCELLED']),
  cart: cartSchema,
  placed_at: str,
  updated_at: str,
})
const constraints = {
  diet: optional(diet),
  exclude_allergens: optional(allergens),
  max_eta_minutes: optional(int.min(1).max(480)),
}
const filters = {
  ...constraints,
  veg: optional(bool),
  query: optional(str),
  dish_only: optional(bool),
  max_price: optional(int.min(0)),
  min_spice: optional(int.min(0).max(5)),
  max_spice: optional(int.min(0).max(5)),
  sort: optional(z.enum(['rating', 'eta', 'price'])),
}
const tools = {}
function tool(name, description, input, output, run, readOnly = false) {
  const json = (schema) => z.toJSONSchema(schema, { target: 'draft-2020-12' })
  const inputSchema = object(input)
  tools[name] = {
    inputSchema,
    output,
    run,
    definition: {
      name,
      description,
      inputSchema: json(inputSchema),
      outputSchema: json(output),
      annotations: {
        readOnlyHint: readOnly,
        destructiveHint: ['place_order', 'cancel_order'].includes(name),
        openWorldHint: false,
      },
    },
  }
}
tool(
  'search_restaurants',
  'Find matching restaurants in your city, with up to five compatible dishes each. Prices in INR, spice 0–5, ETA includes travel. Profile restrictions always apply.',
  {
    ...filters,
    city: optional(str),
    cuisine: optional(str),
    min_rating: optional(num.min(0).max(5)),
    include_closed: optional(bool),
    limit: optional(int.min(1).max(20)),
  },
  object({ restaurants: z.array(menu) }),
  (u, a) => browse(u.profile, a),
  true,
)
tool(
  'get_menu',
  'List compatible dishes with prices, allergens and ETA. A closed restaurant is read-only.',
  { restaurant_id: str, ...filters },
  menu,
  (u, a) => browse(u.profile, a, true),
  true,
)
tool(
  'view_cart',
  'Read the exact cart and total for the current user.',
  {},
  cartSchema,
  (u) => cart(u.profile, u.state),
  true,
)

tool(
  'add_to_cart',
  'Add a dish. Use mode set for an absolute quantity (zero removes). mode swap replaces replace_dish_id atomically. Additional limits apply to the entire cart until cleared.',
  {
    dish_id: str,
    restaurant_id: optional(str),
    quantity: optional(int.min(0).max(50)),
    mode: optional(z.enum(['add', 'set', 'swap'])),
    replace_dish_id: optional(str),
    ...constraints,
    budget: optional(int.min(1).max(100000)),
  },
  cartSchema,
  async (u, a) => {
    const d = byId.get(a.dish_id),
      mode = a.mode || 'add',
      qty = a.quantity ?? 1
    check(
      d && (!a.restaurant_id || a.restaurant_id === d.restaurant_id),
      'DISH',
      'Unknown dish or restaurant mismatch.',
    )
    const next = structuredClone(u.state)
    if (mode === 'swap') {
      const old = next.lines.find((l) => l.dish_id === a.replace_dish_id)
      check(old && qty > 0, 'SWAP', 'Choose an existing line to replace and a positive quantity.')
      next.lines = next.lines.filter((l) => l !== old)
    }
    const line = next.lines.find((l) => l.dish_id === d.id)
    check(
      qty > 0 || (mode === 'set' && line),
      'QUANTITY',
      'Use a positive quantity, or set an existing dish to zero.',
    )
    if (line) line.quantity = mode === 'set' ? qty : line.quantity + qty
    else next.lines.push({ dish_id: d.id, quantity: qty })
    next.lines = next.lines.filter((l) => l.quantity > 0)
    check(
      next.lines.every((l) => l.quantity <= 50),
      'QUANTITY',
      'Maximum 50 of each dish.',
    )
    if (!next.lines.length) {
      next.filters = {}
      delete next.hold
      delete next.group
    } else {
      next.filters = tighten(next.filters, a)
      if (next.hold) {
        reconcile(u.profile, next, next.hold)
        // Removing a line remains possible even if other lines still conflict.
        check(
          !next.hold || (mode === 'set' && qty === 0),
          'RESTRICTION',
          'This cart still conflicts with your limits. Remove the conflicting dishes or clear the cart.',
        )
      }
    }
    next.preview = null
    next.chat = {}
    const value = cart(u.profile, next)
    u.state = next
    await save(u)
    return value
  },
)
tool(
  'preview_order',
  'Validate the cart. Show this summary to the user and wait for explicit approval. Expires after five minutes. Editing anything invalidates the ID.',
  {},
  object({
    cart: cartSchema,
    confirmation_id: str,
    expires_at: str,
    delivery_address: z.string(),
    city: str,
  }),
  async (u, _, source) => {
    check(!u.state.hold, 'RESTRICTION', 'Resolve the cart restriction before checkout.', 409)
    const current = cart(u.profile, u.state)
    check(current.items.length, 'EMPTY', 'Your cart is empty. What would you like to eat?')
    const preview = {
      id: random(),
      expires: Date.now() + TTL,
      source,
      snapshot: JSON.stringify({ cart: current, profile: u.profile }),
    }
    u.state.preview = preview
    u.state.chat = {}
    await save(u)
    return {
      cart: current,
      confirmation_id: preview.id,
      expires_at: new Date(preview.expires).toISOString(),
      delivery_address: u.profile.address,
      city: u.profile.city,
    }
  },
)
function receipt(row, now = Date.now()) {
  const step = Math.min(stages.length - 1, Math.max(0, Math.floor((now - row.placed) / STEP)))
  return {
    order_id: row.id,
    status: row.cancelled ? 'CANCELLED' : stages[step],
    placed_at: new Date(row.placed).toISOString(),
    updated_at: new Date(row.cancelled || row.placed + step * STEP).toISOString(),
    cart: JSON.parse(row.receipt).cart,
  }
}
export async function history(u, limit = 20) {
  const { results } = await sql(
    u.db,
    "SELECT * FROM orders WHERE user_id=? AND json_extract(receipt, '$.catalogue')=? ORDER BY placed DESC LIMIT ?",
    u.id,
    catalogueVersion,
    limit,
  ).all()
  return results.map((r) => receipt(r))
}
async function findOrder(u, id) {
  const row = await sql(
    u.db,
    "SELECT * FROM orders WHERE id=? AND user_id=? AND json_extract(receipt, '$.catalogue')=?",
    id,
    u.id,
    catalogueVersion,
  ).first()
  check(row, 'ORDER', 'No order found for this account.', 404)
  return receipt(row)
}
tool(
  'place_order',
  'Call only after explicit approval of the preview. For totals above ₹2,000 the first call returns SECOND_CONFIRMATION_REQUIRED without placing. Ask again, then send BOTH IDs.',
  { confirmation_id: str, second_confirmation_id: optional(str) },
  object({
    placed: bool,
    order: optional(orderSchema),
    order_id: optional(str),
    status: optional(str),
    second_confirmation_id: optional(str),
    total: int,
  }),
  async (u, a, source) => {
    const p = u.state.preview
    check(
      p && p.id === a.confirmation_id && p.expires > Date.now() && p.source === source,
      'CONFIRMATION',
      'Preview missing, changed, used or expired. Request a new preview from this client.',
      409,
    )
    check(!u.state.hold, 'RESTRICTION', 'Resolve the cart restriction before checkout.', 409)
    const current = cart(u.profile, u.state)
    check(
      p.snapshot === JSON.stringify({ cart: current, profile: u.profile }),
      'CHANGED',
      'Your cart or profile changed. Review it again.',
      409,
    )
    if (current.requires_second_confirmation) {
      if (!p.second) {
        p.second = random()
        await save(u)
        return {
          placed: false,
          status: 'SECOND_CONFIRMATION_REQUIRED',
          total: current.total,
          second_confirmation_id: p.second,
        }
      }
      check(
        a.second_confirmation_id === p.second,
        'SECOND_CONFIRMATION_REQUIRED',
        'Ask again and supply the second confirmation ID.',
        409,
      )
    }
    const order = {
      id: crypto.randomUUID(),
      placed: Date.now(),
      receipt: {
        catalogue: catalogueVersion,
        cart: current,
        address: u.profile.address,
        city: u.profile.city,
      },
    }
    u.state = emptyState()
    await save(u, order)
    const placedOrder = receipt({ ...order, receipt: JSON.stringify(order.receipt) })
    return {
      placed: true,
      order: placedOrder,
      order_id: order.id,
      status: placedOrder.status,
      total: current.total,
    }
  },
)
tool(
  'track_order',
  'Track an order for the current account. Omit order_id for the latest.',
  { order_id: optional(str) },
  orderSchema,
  async (u, a) => {
    if (a.order_id) return findOrder(u, a.order_id)
    const order = (await history(u, 1))[0]
    check(order, 'ORDER', 'No orders yet.', 404)
    return order
  },
  true,
)
tool(
  'cancel_order',
  'Cancel this account’s order before preparation starts.',
  { order_id: str },
  orderSchema,
  async (u, a) => {
    const time = Date.now()
    const res = await sql(
      u.db,
      "UPDATE orders SET cancelled=? WHERE id=? AND user_id=? AND cancelled IS NULL AND placed>? AND json_extract(receipt, '$.catalogue')=?",
      time,
      a.order_id,
      u.id,
      time - STEP * 2,
      catalogueVersion,
    ).run()
    const order = await findOrder(u, a.order_id)
    check(res.meta.changes === 1, 'TOO_LATE', 'Only placed or accepted orders can be cancelled.', 409)
    return order
  },
)
export const definitions = Object.values(tools).map((t) => t.definition)
export async function invoke(u, name, args = {}, source = 'external') {
  check(Object.hasOwn(tools, name), 'TOOL', 'Unknown tool.')
  const t = tools[name]
  const output = await t.run(u, parse(t.inputSchema, args), source)
  return t.output.parse(output)
}

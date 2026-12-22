import { seed, cityName } from '../data/catalogue.js'
import { check } from './store.js'
export const { restaurants, dishes } = seed()
export const byId = new Map(dishes.map((d) => [d.id, d]))
export const kitchens = new Map(restaurants.map((r) => [r.id, r]))
const menus = new Map(restaurants.map((r) => [r.id, dishes.filter((d) => d.restaurant_id === r.id)]))
export const norm = (s) => s.toLowerCase().replace(/[’']/g, '').replace(/[-_]+/g, ' ').trim()
const tree = ['cashew', 'walnut', 'almond', 'pistachio', 'hazelnut', 'pecan', 'brazil nut', 'macadamia']
const aliases = new Map(
  Object.entries({
    milk: ['dairy'],
    lactose: ['dairy'],
    'milk products': ['dairy'],
    curd: ['dairy'],
    cheese: ['dairy'],
    paneer: ['dairy'],
    groundnut: ['peanut'],
    'ground nut': ['peanut'],
    'pea nut': ['peanut'],
    moongphali: ['peanut'],
    moongfali: ['peanut'],
    mungfali: ['peanut'],
    mungphali: ['peanut'],
    doodh: ['dairy'],
    anda: ['egg'],
    ande: ['egg'],
    crab: ['shellfish'],
    wheat: ['gluten'],
    soya: ['soy'],
    soybean: ['soy'],
    prawn: ['shellfish'],
    shrimp: ['shellfish'],
    'shell fish': ['shellfish'],
    seafood: ['shellfish', 'fish'],
    nut: ['peanut', ...tree],
    'tree nut': tree,
    treenut: tree,
    til: ['sesame'],
    kaju: ['cashew'],
    badam: ['almond'],
    pista: ['pistachio'],
  }),
)
export function expands(values) {
  const result = new Set()
  for (const word of values.flatMap((v) => v.split(/[,;/&]|\band\b/i))) {
    const k = norm(word)
      .replace(/\s+/g, ' ')
      .replace(/ allergy$| free$/, '')
      .replace(/s$/, '')
    for (const a of aliases.get(k) || [k]) result.add(a)
  }
  return result
}
export const known = new Set([...dishes.flatMap((d) => d.allergens), ...tree])
export const dietOK = (d, kind) =>
  !kind ||
  kind === 'nonveg' ||
  (kind === 'jain' ? d.jain && d.veg : kind === 'eggetarian' ? d.kind !== 'nonveg' : d.veg)
export function safe(d, p, f = {}) {
  if (!dietOK(d, p.diet) || !dietOK(d, f.diet) || (f.veg === true && !d.veg)) return false
  const block = expands([...p.allergens, ...(f.exclude_allergens || [])])
  // An unrecognised declared allergy cannot be verified against this dataset.
  for (const item of block) if (!known.has(item)) return false
  if (!block.size) return true
  for (const a of expands(d.allergens)) if (block.has(a)) return false
  return true
}
// Show only categories a guest can actually order in this city.
export function shortcuts(p) {
  const available = restaurants.filter((r) => r.city === p.city && r.open)
  const options = available
    .flatMap((r) => menus.get(r.id))
    .filter((d) => d.price <= p.budget && safe(d, p))
  const picks = [
    ['paneer', ['Paneer']],
    ['biryani', ['Biryani', 'Fried Rice', 'Rice']],
    ['dosa', ['Dosa']],
  ].flatMap(([image, names]) => {
    const label = names.find((n) => options.some((d) => d.name.includes(n)))
    return label ? [{ image, label }] : []
  })
  return { picks, cuisines: [...new Set(available.map((r) => r.cuisine))].sort() }
}
const radians = (a) => (a * Math.PI) / 180
export function distance(p, r) {
  const a =
    Math.sin(radians(r.location.lat - p.lat) / 2) ** 2 +
    Math.cos(radians(p.lat)) *
      Math.cos(radians(r.location.lat)) *
      Math.sin(radians(r.location.lon - p.lon) / 2) ** 2
  return Math.round(6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a))) * 100) / 100
}
export function info(p, r) {
  const distance_km = distance(p, r)
  // Explicit allowlist. Free-form catalogue text is never sent to the planner or MCP.
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    area: r.area,
    rating: +r.rating.toFixed(1),
    open: r.open,
    is_open: r.is_open,
    open_hours: r.open_hours,
    price_band: r.price_band,
    lat: r.lat,
    lng: r.lng,
    distance_km,
    travel_minutes: Math.max(1, Math.ceil((distance_km * 60) / 20)),
  }
}
// Some restaurant names contain dish words from unrelated cuisines.
const dishNames = [...new Set(dishes.map((d) => norm(d.name)))]
export function browse(p, f = {}, menu = false) {
  if (f.city) check(cityName(f.city) === p.city, 'CITY', 'Update your profile to change delivery city.')
  const query = norm(f.query || '')
  const dishQuery = f.dish_only || (query && dishNames.some((name) => name.includes(query)))
  const results = []
  for (const r of restaurants) {
    if (
      r.city !== p.city ||
      (f.restaurant_id && r.id !== f.restaurant_id) ||
      (!r.open && !menu && !f.include_closed)
    )
      continue
    if (f.cuisine && !norm(r.cuisine).includes(norm(f.cuisine))) continue
    const summary = info(p, r)
    if (summary.rating < (f.min_rating ?? 0)) continue
    const match = !dishQuery && (norm(r.name).includes(query) || norm(r.cuisine).includes(query))
    const items = menus
      .get(r.id)
      .filter(
        (d) =>
          safe(d, p, f) &&
          d.price <= Math.min(p.budget, f.max_price ?? Infinity) &&
          d.spice >= (f.min_spice ?? 0) &&
          d.spice <= (f.max_spice ?? 5) &&
          d.prep_minutes + summary.travel_minutes <= (f.max_eta_minutes ?? Infinity) &&
          (match || norm(d.name).includes(query)),
      )
      .map((d) => ({ ...d, eta_minutes: d.prep_minutes + summary.travel_minutes }))
    if (!menu && !items.length) continue
    const sort = f.sort || 'rating'
    items.sort((a, b) =>
      sort === 'price'
        ? a.price - b.price
        : sort === 'eta'
          ? a.eta_minutes - b.eta_minutes
          : b.rating - a.rating || a.price - b.price,
    )
    results.push({
      ...summary,
      eta_minutes: items.length ? Math.min(...items.map((d) => d.eta_minutes)) : null,
      min_price: items.length ? Math.min(...items.map((d) => d.price)) : null,
      items: menu ? items : items.slice(0, 5),
    })
  }
  if (menu) {
    check(results.length, 'RESTAURANT', 'No such restaurant in this city.', 404)
    return results[0]
  }
  results.sort(
    (a, b) =>
      Number(b.open) - Number(a.open) ||
      (f.sort === 'price'
        ? a.min_price - b.min_price
        : f.sort === 'eta'
          ? a.eta_minutes - b.eta_minutes
          : b.rating - a.rating) ||
      a.distance_km - b.distance_km,
  )
  return { restaurants: results.slice(0, f.limit ?? 20) }
}
export function cart(p, state) {
  const f = state.filters
  const items = state.lines.map(({ dish_id, quantity }) => {
    const d = byId.get(dish_id)
    check(
      d && safe(d, p, f),
      'DIET_OR_ALLERGEN',
      'I can’t verify that dish against your diet or allergy restrictions.',
    )
    return { ...d, quantity, subtotal: d.price * quantity }
  })
  const r = items.length ? kitchens.get(items[0].restaurant_id) : null
  check(!r || r.city === p.city, 'CITY', 'The kitchen must be in your delivery city.')
  check(!r || r.open, 'CLOSED', 'That restaurant is closed.')
  check(
    items.every((d) => d.restaurant_id === r.id),
    'MIXED_CART',
    'Finish or clear your current restaurant’s cart first.',
  )
  const total = items.reduce((n, d) => n + d.subtotal, 0)
  const budget = Math.min(p.budget, f.budget ?? Infinity)
  check(
    total <= budget,
    'BUDGET',
    'That would cost ₹' +
      total +
      ', above your ₹' +
      budget +
      ' limit. Try a smaller quantity or a cheaper dish.',
  )
  const restaurant = r ? info(p, r) : null
  const eta_minutes = r ? Math.max(...items.map((d) => d.prep_minutes)) + restaurant.travel_minutes : 0
  check(
    eta_minutes <= (f.max_eta_minutes ?? Infinity),
    'ETA',
    'That cart would exceed your requested delivery time.',
  )
  return {
    restaurant,
    items,
    total,
    budget,
    eta_minutes,
    currency: 'INR',
    requires_second_confirmation: total > 2000,
  }
}
export function tighten(prev, extra) {
  const out = { ...prev }
  const rank = ['nonveg', 'eggetarian', 'veg', 'jain']
  if (rank.indexOf(extra.diet) > rank.indexOf(prev.diet)) out.diet = extra.diet
  out.exclude_allergens = [
    ...new Set([...(prev.exclude_allergens || []), ...(extra.exclude_allergens || [])]),
  ]
  for (const k of ['budget', 'max_eta_minutes'])
    if (extra[k] != null) out[k] = Math.min(extra[k], prev[k] ?? Infinity)
  return out
}

// A cart must remain readable when a later message tightens the limits.
// Adopt a limit as soon as the entire cart fits it. Until then, keep the
// pending limits separately and prevent checkout from every transport.
export function reconcile(profile, state, limits) {
  if (limits.unverified) {
    state.hold = { unverified: true }
    return
  }
  const filters = tighten(state.filters, limits)
  try {
    cart(profile, { ...state, filters })
    state.filters = filters
    delete state.hold
  } catch (error) {
    if (!['DIET_OR_ALLERGEN', 'BUDGET', 'ETA'].includes(error.code)) throw error
    state.hold = { ...filters, reason: error.code }
  }
}

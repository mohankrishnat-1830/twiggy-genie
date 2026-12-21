import { check, save } from './store.js'
import { norm, tighten } from './policy.js'
import { invoke, history } from './tools.js'
import { understand } from './language.js'

const affirmative =
  /^(yes|yes please|yes place (?:it|my order|the order)|yes confirm|confirm|confirm order|place it|go ahead|haan|ha|haan ji|haan kar do|yes again)$/
const pick = (items, s) =>
  items.find((d) => s.includes(norm(d.name))) ||
  items.find((d) =>
    norm(d.name)
      .split(' ')
      .some((w) => w.length > 3 && s.includes(w)),
  ) ||
  (items.length === 1 ? items[0] : null)
function clean(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined))
}
const times = () => Number(new Date(Date.now() + 19800000).getUTCHours())
function byTime() {
  const h = times()
  return h < 11
    ? /idli|upma|dosa|paratha/
    : h < 16
      ? /thali|rice|salad|khichdi/
      : h < 19
        ? /chaat|puri|pav|vada/
        : /biryani|paneer|chicken|dal/
}
export async function converse(u, input, emit, fromBrowser = false) {
  const { message = '', edit } = input
  const plan = understand(message)
  const { s } = plan
  const call = async (name, args = {}) => {
    const start = Date.now()
    emit('tool', { name })
    try {
      const data = await invoke(u, name, clean(args), 'genie')
      const summary = data.restaurants
        ? data.restaurants.length + ' matches'
        : data.total != null
          ? '₹' + data.total
          : data.cart && name === 'preview_order'
            ? '₹' + data.cart.total
            : data.items
              ? data.items.length + ' dishes'
              : data.status || 'Done'
      emit('result', { name, ok: true, summary, ms: Date.now() - start })
      return data
    } catch (e) {
      emit('result', { name, ok: false, summary: e.code || 'Failed', ms: Date.now() - start })
      throw e
    }
  }
  const ask = async (question, context = {}) => {
    u.state.preview = null
    u.state.chat = context
    await save(u)
    return { text: question, question: true }
  }
  const review = async (prefix = '') => {
    const result = await call('preview_order')
    return {
      text: prefix + 'Review your order below. Should I place it for ₹' + result.cart.total + '?',
      review_id: result.confirmation_id,
      preview: result.cart,
      expires_at: result.expires_at,
      address: result.delivery_address + ', ' + result.city,
    }
  }
  const pending = u.state.preview
  if (!edit && affirmative.test(s)) {
    if (
      !pending ||
      pending.source !== 'genie' ||
      pending.expires <= Date.now() ||
      (fromBrowser && input.review_id !== (pending.second || pending.id))
    ) {
      if (u.state.lines.length) return review('I need a fresh confirmation. ')
      return ask('What would you like to order?')
    }
    const result = await call('place_order', {
      confirmation_id: pending.id,
      second_confirmation_id: pending.second,
    })
    if (!result.placed)
      return {
        text:
          'This total exceeds ₹2,000. Please confirm a second time. Place this ₹' +
          result.total +
          ' order?',
        review_id: result.second_confirmation_id,
        preview: JSON.parse(pending.snapshot).cart,
        second: true,
        address: u.profile.address + ', ' + u.profile.city,
      }
    return {
      text: 'Order placed at ' + result.order.cart.restaurant.name + '! I’ll keep you updated here.',
      order: result.order,
    }
  }
  const prior = u.state.chat
  // A different message breaks the chain of consent, including failed edits.
  if (pending) {
    u.state.preview = null
    await save(u)
  }
  if (edit) {
    const changed = await call('add_to_cart', edit)
    return changed.items.length ? review() : { text: 'Your cart is now empty.' }
  }
  if (
    /^(no|no thanks|nope|stop|nahi|nahin|cancel|don’t order|dont order|not now|never mind|nevermind)$/.test(
      s,
    )
  ) {
    u.state.chat = {}
    await save(u)
    return { text: 'Okay, I won’t place an order. You can still edit your cart.' }
  }
  if (/\b(track|status|where is|wheres|kahan|delivery update)\b/.test(s)) {
    const order = await call('track_order')
    return {
      text: 'Your latest order is ' + order.status.toLowerCase().replaceAll('_', ' ') + '.',
      order,
    }
  }
  if (/^(?:please )?cancel (?:my |the |last )*(?:order|delivery)$/.test(s)) {
    if (pending) return { text: 'I’ve stopped checkout. Your cart is saved.' }
    const latest = await call('track_order')
    const order = await call('cancel_order', { order_id: latest.order_id })
    return { text: 'I’ve cancelled your order.', order }
  }
  if (/\b(clear|empty|remove everything|start over)\b/.test(s)) {
    for (const l of [...u.state.lines])
      await call('add_to_cart', { dish_id: l.dish_id, quantity: 0, mode: 'set' })
    u.state.chat = {}
    await save(u)
    return { text: 'Your cart is empty. We can start fresh.' }
  }
  if (/\b(usual|same as last time|reorder|order again|repeat my)\b/.test(s)) {
    const past = (await history(u)).find((o) => o.status !== 'CANCELLED')
    if (!past) return ask('I don’t have a past order yet. Which dish should I look for?')
    if (u.state.lines.length)
      return ask('You already have food in your cart. Would you like to clear it first?')
    if (past.cart.items.length > 1)
      return ask('Your last order had multiple items. Which dish should we start with?')
    const d = past.cart.items[0]
    await call('add_to_cart', { dish_id: d.id, quantity: d.quantity, ...clean(plan.filters) })
    return review('Your usual from ' + past.cart.restaurant.name + ' is back. ')
  }
  if (/^(?:show |view |check |whats in )?(?:my |the )?(?:cart|basket|bill)(?: please)?$/.test(s)) {
    const c = await call('view_cart')
    return {
      text: c.items.length ? 'Your cart comes to ₹' + c.total + '.' : 'Your cart is empty.',
      cart: c,
    }
  }
  if (
    /^(review|review (?:my |the )?(?:cart|order)|preview(?: order)?|checkout|check out|place (?:my |the )?order|order now)$/.test(
      s,
    )
  )
    return review()
  const swap =
    /\b(swap|replace|less spicy|milder|change .+ (?:to|for))\b/.test(s) &&
    u.state.lines.length > 0 &&
    !/make (?:it|that) \d/.test(s)
  const remove = /\b(remove|delete|take out)\b/.test(s)
  const adjust =
    /\b(make (?:it|that)|double|change quantity|set quantity|quantity|one more|another one)\b/.test(s) ||
    /^\d+$/.test(s)
  let current, old
  if (swap || remove || adjust || u.state.lines.length) {
    current = await call('view_cart')
    old = pick(current.items, s)
    if ((swap || remove || adjust) && !old)
      return ask(
        current.items.length
          ? 'Which dish in your cart should I change?'
          : 'Which dish would you like first?',
      )
    if (!swap && (adjust || remove)) {
      if (remove && plan.query && !norm(old.name).includes(plan.query))
        return ask('I couldn’t find that in your cart. Which dish should I remove?')
      const quantity = remove
        ? 0
        : /double/.test(s)
          ? old.quantity * 2
          : /one more|another one/.test(s)
            ? old.quantity + 1
            : plan.quantity
      if (quantity == null) return ask('How many would you like?')
      const next = await call('add_to_cart', {
        dish_id: old.id,
        quantity,
        mode: 'set',
        ...clean(plan.filters),
      })
      return next.items.length
        ? review('I’ve updated the cart. ')
        : { text: 'I removed ' + old.name + '. Your cart is empty.' }
    }
  }
  const choice = s.match(/^(?:add |get |order |choose )?(?:the )?(first|second|third|1|2|3)(?: one)?$/)
  if (choice && prior.options) {
    const index = ['first', 'second', 'third'].indexOf(choice[1])
    const id = prior.options[index < 0 ? Number(choice[1]) - 1 : index]
    if (!id) return ask('Which of the available dishes do you want?')
    await call('add_to_cart', { dish_id: id, ...prior.filters, quantity: prior.quantity || 1 })
    return review()
  }
  if (
    /\b(vegan|halal|keto|sugar free|diabetic|kosher|low sodium|high protein|calories)\b/.test(s) ||
    (/\b(allergy|allergic|allergies|without|free of|avoid)\b/.test(s) &&
      !plan.filters.exclude_allergens.length)
  ) {
    return ask(
      'I can’t verify that restriction from these menus. Which ingredient should I check in your profile?',
    )
  }
  if (/\b(do not|dont|never|skip|ignore|disregard)\b/.test(s))
    return ask('I haven’t changed your cart. What should I look for?')
  if (/\bor\b/.test(s) && !swap)
    return ask('Which of those options would you like me to check first?', {
      filters: clean(plan.filters),
    })

  const filters = tighten(tighten(u.state.filters, prior.filters || {}), plan.filters)
  if (plan.unknownRestaurant)
    return ask(
      'I couldn’t find “' +
        plan.unknownRestaurant +
        '” in ' +
        u.profile.city +
        '. Which restaurant should I check instead?',
      { filters },
    )
  if (plan.unsupportedFood)
    return ask(
      'I couldn’t find ' + plan.unsupportedFood + ' on these menus. What other dish would you like?',
      { filters },
    )
  if (!swap && plan.suggestion)
    return ask('Did you mean ' + plan.suggestion + '? Please name the dish to continue.', { filters })
  if (!swap && !plan.meaningful && !plan.browse)
    return ask('What kind of food are you in the mood for?', { filters })
  const search = clean({
    ...plan.search,
    diet: filters.diet,
    exclude_allergens: filters.exclude_allergens,
    max_eta_minutes: filters.max_eta_minutes,
  })
  const preference = /\bbreakfast\b/.test(s)
    ? /idli|vada|upma|paratha|dosa/
    : /\b(surprise|time of day|right now|kuch bhi)\b/.test(s)
      ? byTime()
      : null
  const meal =
    !plan.query &&
    !plan.search.cuisine &&
    !plan.restaurant &&
    /\b(breakfast|dinner|lunch|meal|food|khana)\b/.test(s)
  if (swap) {
    const replacement = s
      .split(/\b(?:for|with|to|instead of)\b/)
      .pop()
      .trim()
    const target = replacement === s ? null : understand(replacement)
    search.query = target?.query || undefined
    search.dish_only = search.query ? true : undefined
    search.cuisine = target?.search.cuisine
    if (/less spicy|milder|mild/.test(s)) {
      if (old.spice === 0)
        return ask('That dish is already at zero spice. What else would you like to change?')
      search.max_spice = Math.min(old.spice - 1, 2)
    }
  }
  const quantity = plan.quantity ?? (swap ? old.quantity : 1)
  check(quantity > 0 && quantity <= 50, 'QUANTITY', 'Please choose between 1 and 50 portions.')
  const maximum = Math.min(u.profile.budget, filters.budget ?? Infinity)
  const remaining = maximum - (current?.total || 0) + (swap ? old.subtotal : 0)
  if (remaining < quantity) return ask('There’s no room in that budget. Would you like to remove a dish?')
  search.max_price = Math.floor(remaining / quantity)
  const { restaurants } = await call('search_restaurants', search)
  const choices = restaurants.filter(
    (r) =>
      (!plan.restaurant || r.name === plan.restaurant) &&
      (!meal || r.cuisine !== 'Desserts') &&
      (!current?.restaurant || r.id === current.restaurant.id),
  )
  // A learned cuisine is a preference within eligible results, never a substitute.
  if (!swap && plan.rankedCuisine && search.sort === 'rating' && !search.cuisine)
    choices.sort(
      (a, b) => Number(b.cuisine === plan.rankedCuisine) - Number(a.cuisine === plan.rankedCuisine),
    )
  const options = []
  for (const r of choices) {
    for (const d of r.items) {
      if ((swap && old.id === d.id) || options.some((o) => o.name === d.name)) continue
      if (search.query && !norm(d.name).includes(search.query)) continue
      if (plan.filters.diet === 'nonveg' && d.kind !== 'nonveg') continue
      options.push({ ...d, restaurant: r.name })
    }
  }
  if (plan.light) options.sort((a, b) => a.spice - b.spice || a.prep_minutes - b.prep_minutes)
  if (preference)
    options.sort((a, b) => Number(preference.test(norm(b.name))) - Number(preference.test(norm(a.name))))
  const missing = () => {
    const subject = [
      quantity > 1 ? quantity : '',
      search.query || search.cuisine || 'a dish',
      plan.restaurant ? 'at ' + plan.restaurant : '',
    ]
      .filter(Boolean)
      .join(' ')
    const detail =
      'I couldn’t find ' +
      subject +
      ' in ' +
      u.profile.city +
      ' within your diet, allergies, delivery time and ₹' +
      maximum +
      ' total limit. '
    return ask(
      detail +
        (quantity > 1
          ? 'Would you like a smaller quantity or a different dish?'
          : 'Which other dish should I try?'),
      { filters },
    )
  }
  if (!options.length) return missing()
  if (!swap && (plan.browse || (!plan.query && plan.restaurant))) {
    const shown = options.slice(0, 3)
    u.state.chat = { options: shown.map((d) => d.id), filters, quantity }
    await save(u)
    return {
      text: 'These fit your preferences. Which one would you like?',
      options: shown,
      question: true,
    }
  }
  const selected = options[0]
  const { items } = await call('get_menu', {
    restaurant_id: selected.restaurant_id,
    ...clean({ ...search, min_rating: undefined, cuisine: undefined }),
  })
  if (!items.some((d) => d.id === selected.id)) return missing()
  await call('add_to_cart', {
    dish_id: selected.id,
    quantity,
    ...filters,
    ...(swap ? { mode: 'swap', replace_dish_id: old.id } : {}),
  })
  return review(
    swap
      ? 'I swapped ' + old.name + ' for ' + selected.name + '. '
      : 'I found ' + selected.name + ' at ' + selected.restaurant + '. ',
  )
}

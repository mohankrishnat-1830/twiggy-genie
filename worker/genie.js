import { check, save } from './store.js'
import { norm, tighten, reconcile } from './policy.js'
import { invoke, history } from './tools.js'
import { understand } from './language.js'

const affirmative =
  /^(yes|yes please|yes place (?:it|my order|the order)|yes confirm|confirm|confirm order|place it|go ahead|haan|ha|haan ji|haan kar do|yes again)$/
function pick(items, phrase) {
  const query = understand(phrase).query
  if (!query) return items.length === 1 ? items[0] : null
  const matches = items.filter((d) => norm(d.name).includes(query))
  return matches.length === 1 ? matches[0] : null
}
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
  const prior = u.state.chat
  const active = tighten(u.state.filters, u.state.hold || {})
  const filters = tighten(tighten(active, prior.filters || {}), plan.filters)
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
    u.state.chat = { filters, ...context }
    await save(u)
    return { text: question, question: true }
  }
  const paused = () => {
    const reason =
      u.state.hold.reason === 'BUDGET'
        ? 'The cart exceeds your new budget.'
        : u.state.hold.reason === 'ETA'
          ? 'The kitchen cannot meet your new delivery time.'
          : 'I can’t verify this cart against your restrictions.'
    return ask(
      reason + ' Checkout is paused. Which item should I remove? You can also say “clear my cart”.',
    )
  }
  const review = async (prefix = '') => {
    if (u.state.hold) return paused()
    if (!u.state.lines.length) return ask('Your cart is empty. What would you like to eat?')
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
  const approved = !edit && affirmative.test(s) && !message.includes('?')
  if (approved && !pending && prior.options) {
    if (prior.options.length > 1) return ask('Which option would you like to add?', prior)
    await call('add_to_cart', { dish_id: prior.options[0], quantity: prior.quantity || 1, ...filters })
    return review()
  }
  if (approved) {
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
        expires_at: new Date(pending.expires).toISOString(),
        address: u.profile.address + ', ' + u.profile.city,
      }
    return {
      text: 'Order placed at ' + result.order.cart.restaurant.name + '! I’ll keep you updated here.',
      order: result.order,
    }
  }
  // A different message breaks the chain of consent, including failed edits.
  if (pending) {
    u.state.preview = null
    await save(u)
  }
  if (edit) {
    const changed = await call('add_to_cart', edit.quantity ? { ...edit, ...filters } : edit)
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
  if (
    /^(?:please )?(?:(?:clear|empty)(?: (?:my |the )?(?:cart|basket))?|remove everything|start over)(?: please)?$/.test(
      s,
    )
  ) {
    for (const l of [...u.state.lines])
      await call('add_to_cart', { dish_id: l.dish_id, quantity: 0, mode: 'set' })
    u.state.chat = {}
    await save(u)
    return { text: 'Your cart is empty. We can start fresh.' }
  }
  const uncertain =
    plan.unknownRestriction ||
    /\b(vegan|halal|keto|sugar free|diabetic|kosher|low sodium|high protein|calories)\b/.test(s)
  const invalidLimit =
    filters.budget < 1 ||
    filters.budget > 100000 ||
    filters.max_eta_minutes < 1 ||
    filters.max_eta_minutes > 480
  const changedLimits =
    plan.filters.diet ||
    plan.filters.exclude_allergens.length ||
    plan.filters.budget != null ||
    plan.filters.max_eta_minutes != null
  if (u.state.lines.length && (uncertain || changedLimits)) {
    const unverified = uncertain || u.state.hold?.unverified || invalidLimit
    reconcile(u.profile, u.state, unverified ? { unverified: true } : filters)
    await save(u)
  }
  if (uncertain)
    return ask(
      'I can’t verify that restriction from these menus. Which ingredient should I check in your profile?',
    )
  if (/\b(do not|dont|never|skip|ignore|disregard)\b/.test(s))
    return ask('I haven’t changed your cart. What should I look for?')

  const swap =
    /\b(swap|replace|less spicy|milder|change .+ (?:to|for))\b/.test(s) &&
    u.state.lines.length > 0 &&
    !/make (?:it|that) \d/.test(s)
  const remove = /\b(remove|delete|take out)\b/.test(s)
  const reducing = u.state.hold?.reason === 'BUDGET' && /make (?:it|that)|quantity/.test(s)
  if (u.state.hold && !remove && ((!swap && !reducing) || u.state.hold.unverified)) return paused()
  if ((plan.alternatives || plan.multiple) && !swap)
    return ask('Which of those dishes should I check first?')
  if (
    plan.quantity != null &&
    (!Number.isInteger(plan.quantity) || plan.quantity < 1 || plan.quantity > 50)
  )
    return ask('How many whole portions would you like, from 1 to 50?')
  if (invalidLimit)
    return ask('I need a positive budget and 1 to 480 minutes for delivery. What limits should I use?', {
      filters: prior.filters,
    })

  // A bare number answers the visible options before it can edit the cart.
  const choice = s.match(
    /^(?:add |get |order |choose )?(?:the |option )?(first|second|third|1|2|3|pehla|doosra|teesra)(?: one| wala)?$/,
  )
  const preferenceChoice =
    /^(?:the )?(cheapest|lowest price|fastest|top rated|highest rated)(?: one| option)?$/.exec(s)
  if (preferenceChoice && prior.comparison) {
    const reason = /fastest/.test(s) ? 'Fastest' : /rated/.test(s) ? 'Top rated' : 'Lowest price'
    const id = prior.comparison[reason]
    if (id && prior.options.includes(id)) {
      await call('add_to_cart', { dish_id: id, ...filters, quantity: prior.quantity })
      return review()
    }
  }
  if (choice && prior.options) {
    const index = ['first', 'second', 'third', 'pehla', 'doosra', 'teesra'].indexOf(choice[1])
    const id = prior.options[index < 0 ? Number(choice[1]) - 1 : index % 3]
    if (!id) return ask('Which of the available dishes do you want?', prior)
    await call('add_to_cart', { dish_id: id, ...filters, quantity: prior.quantity || 1 })
    return review()
  }
  if (/\b(usual|same as last time|reorder|order again|repeat my)\b/.test(s)) {
    const past = (await history(u)).find((o) => o.status !== 'CANCELLED')
    if (!past) return ask('I don’t have a past order yet. Which dish should I look for?')
    if (u.state.lines.length)
      return ask('You already have food in your cart. Would you like to clear it first?')
    if (past.cart.items.length > 1)
      return ask('Your last order had multiple items. Which dish should we start with?')
    const d = past.cart.items[0]
    await call('add_to_cart', { dish_id: d.id, quantity: d.quantity, ...filters })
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
  const answeringEdit = prior.adjust && plan.query && !plan.browse && !/^(add|order)\b/.test(s)
  const adjust =
    answeringEdit ||
    /\b(make (?:it|that)|double|change quantity|set quantity|quantity|one more|another one)\b/.test(s) ||
    /^\d+$/.test(s)
  let current, old
  if (swap || remove || adjust || u.state.lines.length) {
    current = await call('view_cart')
    old = pick(current.items, swap ? s.split(/\b(?:for|with|to)\b/)[0] : s)
    if ((swap || remove || adjust) && !old)
      return ask(
        current.items.length
          ? 'Which dish in your cart should I change?'
          : 'Which dish would you like first?',
        { adjust: adjust ? (plan.quantity ?? prior.adjust) : undefined },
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
            : (plan.quantity ?? prior.adjust)
      if (quantity == null) return ask('How many would you like?')
      if (quantity > 50) return ask('The limit is 50 portions per dish. How many would you like?')
      if (
        quantity &&
        current.total - old.subtotal + quantity * old.price >
          Math.min(current.budget, filters.budget ?? Infinity)
      )
        return ask('That quantity would exceed your total budget. How many portions should I try?')
      const next = await call('add_to_cart', {
        dish_id: old.id,
        quantity,
        mode: 'set',
        ...(remove ? {} : filters),
      })
      if (u.state.hold) return ask('Checkout remains paused. Which dish should I remove next?')
      return next.items.length
        ? review('I’ve updated the cart. ')
        : { text: 'I removed ' + old.name + '. Your cart is empty.' }
    }
  }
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
    /\b(breakfast|dinner|lunch|meals?|food|khana)\b/.test(s)
  if (swap) {
    if (plan.unsupportedFood || plan.suggestion)
      return ask('I couldn’t verify that replacement. Which dish would you prefer?')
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
  const find = async (params) => {
    const { restaurants } = await call('search_restaurants', params)
    const choices = restaurants.filter(
      (r) =>
        (!plan.restaurant || r.name === plan.restaurant) &&
        (!meal || r.cuisine !== 'Desserts') &&
        (!current?.restaurant || r.id === current.restaurant.id),
    )
    if (!swap && !plan.compare && plan.rankedCuisine && params.sort === 'rating' && !params.cuisine)
      choices.sort(
        (a, b) => Number(b.cuisine === plan.rankedCuisine) - Number(a.cuisine === plan.rankedCuisine),
      )
    return choices.flatMap((r) =>
      r.items
        .filter(
          (d) => (!swap || old.id !== d.id) && (plan.filters.diet !== 'nonveg' || d.kind === 'nonveg'),
        )
        .map((d) => ({ ...d, restaurant: r.name })),
    )
  }
  const matches = await find(search)
  // Browse cards show distinct names. Comparison uses IDs, since two kitchens
  // can offer the same dish at different prices or with different ETAs.
  const options = matches.filter((d, i) => matches.findIndex((o) => o.name === d.name) === i)
  if (plan.light && search.sort === 'rating')
    options.sort((a, b) => a.spice - b.spice || a.prep_minutes - b.prep_minutes)
  if (preference && search.sort === 'rating')
    options.sort((a, b) => Number(preference.test(norm(b.name))) - Number(preference.test(norm(a.name))))
  const offer = async (items, portions, text) => {
    const shown = items
      .slice(0, 3)
      .map((d) => ({ ...d, quantity: portions, subtotal: d.price * portions }))
    u.state.chat = { options: shown.map((d) => d.id), filters, quantity: portions }
    if (shown.some((d) => d.reasons)) {
      u.state.chat.comparison = Object.fromEntries(
        shown.flatMap((d) => d.reasons.map((label) => [label, d.id])),
      )
    }
    await save(u)
    return { text, options: shown, question: true }
  }
  const missing = async () => {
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
    // Counteroffer only a smaller portion of the same request. Do not change
    // cuisine, restaurant, dietary checks or price cap, and never auto-add.
    if (!swap && quantity > 1 && search.query) {
      const candidates = await find({ ...search, max_price: remaining, sort: 'price' })
      if (candidates.length) {
        const portions = Math.min(quantity - 1, Math.floor(remaining / candidates[0].price))
        const possible = candidates.filter((d) => d.price * portions <= remaining)
        return offer(
          possible,
          portions,
          'I couldn’t fit ' +
            quantity +
            ' portions into ₹' +
            remaining +
            '. ' +
            portions +
            (portions === 1 ? ' portion fits' : ' portions fit') +
            ' your limits. Which option would you like instead?',
        )
      }
    }
    return ask(
      detail +
        (quantity > 1
          ? 'Would you like a smaller quantity or a different dish?'
          : 'Which other dish should I try?'),
      { filters },
    )
  }
  if (!swap && plan.compare) {
    // Each search returns at most five matches per kitchen. Ask for each sort
    // separately so the fastest or cheapest dish isn't lost to that limit.
    const pool = [...matches]
    for (const sort of ['price', 'eta', 'rating'])
      if (sort !== search.sort) pool.push(...(await find({ ...search, sort })))
    if (!pool.length) return missing()
    const picks = new Map()
    for (const [label, rank] of [
      ['Lowest price', (d) => d.price],
      ['Fastest', (d) => d.eta_minutes],
      ['Top rated', (d) => -d.rating],
    ]) {
      const best = pool.reduce((a, b) => (rank(a) <= rank(b) ? a : b))
      if (!picks.has(best.id)) picks.set(best.id, { ...best, reasons: [] })
      picks.get(best.id).reasons.push(label)
    }
    return offer(
      [...picks.values()],
      quantity,
      picks.size === 1
        ? 'One dish leads on price, time and rating. Would you like to add it to your cart?'
        : 'I compared price, delivery time and dish rating. Which one would you like?',
    )
  }
  if (!options.length) return missing()
  if (!swap && (plan.browse || (!plan.query && plan.restaurant)))
    return offer(options, quantity, 'These fit your preferences. Which one would you like?')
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

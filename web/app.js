import licence from '../LICENSE'
import notices from '../THIRD_PARTY_NOTICES.txt'
import {
  MessageCircle,
  Compass,
  ReceiptText,
  MapPin,
  ChevronDown,
  UserRound,
  ShoppingBag,
  Flame,
  Wallet,
  Timer,
  Dices,
  MessageCirclePlus,
  SlidersHorizontal,
  Mic,
  Send,
  ShieldCheck,
  X,
  Pencil,
  Plug,
  Leaf,
  ShieldAlert,
  Minus,
  Plus,
  Star,
  Volume2,
  CircleCheck,
  Search,
  Clock3,
  Trash2,
  AudioLines,
  IndianRupee,
  Scale,
} from 'lucide'
const icons = {
  MessageCircle,
  Compass,
  ReceiptText,
  MapPin,
  ChevronDown,
  UserRound,
  ShoppingBag,
  Flame,
  Wallet,
  Timer,
  Dices,
  MessageCirclePlus,
  SlidersHorizontal,
  Mic,
  Send,
  ShieldCheck,
  X,
  Pencil,
  Plug,
  Leaf,
  ShieldAlert,
  Minus,
  Plus,
  Star,
  Volume2,
  CircleCheck,
  Search,
  Clock3,
  Trash2,
  AudioLines,
  IndianRupee,
  Scale,
}
const $ = (q) => document.querySelector(q)
const all = (q) => [...document.querySelectorAll(q)]
const html = (sel, markup) => {
  $(sel).innerHTML = markup
}
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (name) =>
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
  icons[name]
    .map(
      ([tag, props]) =>
        '<' +
        tag +
        ' ' +
        Object.entries(props)
          .map(([k, v]) => k + '="' + v + '"')
          .join(' ') +
        '/>',
    )
    .join('') +
  '</svg>'
all('[data-i]').forEach((el) => (el.outerHTML = icon(el.dataset.i)))
const price = (n) => '₹' + n.toLocaleString('en-IN')
const diets = { veg: 'Vegetarian', nonveg: 'Non-veg', jain: 'Jain', eggetarian: 'Eggetarian' }
const stageNames = {
  PLACED: 'Order placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing your food',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
}
const pretty = {
  search_restaurants: 'Search restaurants',
  get_menu: 'Check menu',
  view_cart: 'Check cart',
  add_to_cart: 'Update cart',
  preview_order: 'Preview order',
  place_order: 'Submit confirmation',
  track_order: 'Track order',
  cancel_order: 'Cancel order',
}
const state = { user: null, busy: false, page: 'chat', talking: false, streams: new Map(), filter: 'All' }
const mobile = matchMedia('(max-width:720px)')
function placeholder() {
  $('#prompt').placeholder = mobile.matches
    ? 'Ask Genie for food…'
    : 'Ask Genie to find food, edit your cart or track an order…'
}
placeholder()
mobile.addEventListener('change', placeholder)
let toastTimer
function toast(text) {
  if ($('#modal').open && $('#sheet .error')) {
    $('#sheet .error').textContent = text
    return
  }
  $('#notice').textContent = text
  $('#notice').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('#notice').hidden = true), 4100)
}
async function request(path, method = 'GET', data, stream = false) {
  const r = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: data && JSON.stringify(data),
  })
  if (!r.ok) {
    const error = await r.json().catch(() => ({}))
    throw Object.assign(new Error(error.message || 'Please try again.'), { status: r.status })
  }
  return stream ? r : r.json()
}
async function refresh() {
  const previous = state.user?.cart
  const ticket = (state.refreshTicket = crypto.randomUUID())
  const me = await request('me')
  if (ticket !== state.refreshTicket) return
  state.user = me
  if (!state.user.canConfirm) {
    stopReviewClock()
    state.review = undefined
    all('#messages .actions [data-say]').forEach((b) => (b.disabled = true))
  }
  if (
    (state.user.groupActive || state.user.email) &&
    previous &&
    JSON.stringify(previous.items) !== JSON.stringify(state.user.cart.items) &&
    !state.busy
  )
    toast('Cart updated. Review it before ordering.')
  const { profile, email, cart, orders } = state.user
  html(
    '.picks',
    state.user.picks
      .map(
        ({ image, label }) =>
          '<button class="photo ' +
          esc(image) +
          '" data-say="Order the cheapest ' +
          esc(label) +
          '"><span>' +
          esc(label) +
          '</span></button>',
      )
      .join(''),
  )
  if (!state.user.cuisines.includes(state.filter)) state.filter = 'All'
  $('#city').textContent = profile.city
  $('#identity').textContent = email ? 'Account' : 'Sign in'
  $('.user').setAttribute('aria-label', email ? 'Account' : 'Sign in')
  html(
    '#profile',
    [
      ['Leaf', 'Diet', diets[profile.diet]],
      ['ShieldAlert', 'Allergies', profile.allergens.join(', ') || 'None'],
      ['Wallet', 'Budget', price(profile.budget)],
    ]
      .map(([i, k, v]) => '<div class="preference">' + icon(i) + k + '<b>' + esc(v) + '</b></div>')
      .join(''),
  )
  renderCart(cart)
  for (const o of orders) watch(o)
  renderOrders()
}
async function init() {
  try {
    await refresh()
  } catch (e) {
    if (e.status !== 401) throw e
    await request('auth/guest', 'POST', {})
    await refresh()
  }
}
function renderCart(c) {
  const n = c.items.reduce((sum, i) => sum + i.quantity, 0)
  $('#items').textContent = $('#count').textContent = n
  $('#clear').hidden = !n
  if (!n)
    return html(
      '#basket',
      '<div class="empty"><div class="bag" role="img" aria-label="Empty takeaway bag"></div><h3>Your cart is empty</h3><p>Ask Genie for a recommendation or explore nearby restaurants.</p></div>',
    )
  html(
    '#basket',
    '<div class="contents"><h3>' +
      esc(c.restaurant.name) +
      '</h3><small>' +
      c.eta_minutes +
      ' min · ' +
      esc(c.restaurant.area) +
      '</small>' +
      c.items
        .map(
          (i) =>
            '<div class="line"><div><b>' +
            esc(i.name) +
            '</b><p>' +
            price(i.subtotal) +
            '</p></div><div class="stepper">' +
            '<button data-edit="' +
            i.id +
            '" data-qty="' +
            (i.quantity - 1) +
            '" aria-label="Remove one ' +
            esc(i.name) +
            '">' +
            icon(i.quantity === 1 ? 'Trash2' : 'Minus') +
            '</button>' +
            i.quantity +
            '<button data-edit="' +
            i.id +
            '" data-qty="' +
            (i.quantity + 1) +
            '" aria-label="Add one ' +
            esc(i.name) +
            '">' +
            icon('Plus') +
            '</button></div></div>',
        )
        .join('') +
      '<div class="between total">Total <b>' +
      price(c.total) +
      '</b></div><button class="primary wide" data-say="Review my order">Review order</button><button class="link wide" data-act="invite">' +
      (state.user.groupActive ? 'Manage group order' : 'Invite friends to add dishes') +
      '</button></div>',
  )
}
function reviewDetails(c) {
  const prep = Math.max(...c.items.map((d) => d.prep_minutes))
  const travel = c.restaurant.travel_minutes
  const remaining = price(c.budget - c.total)
  return (
    '<div class="breakdown"><div>' +
    icon('Clock3') +
    '<span>' +
    prep +
    ' min prep + ' +
    travel +
    ' min travel · ' +
    c.restaurant.distance_km +
    ' km</span></div><div>' +
    icon('Wallet') +
    '<span>' +
    remaining +
    ' left from your ' +
    price(c.budget) +
    ' limit</span></div></div>'
  )
}

function optionCard(d, i) {
  const quantity = d.quantity || 1
  const reason = d.reasons?.length ? '<span class="reason">' + esc(d.reasons.join(' · ')) + '</span>' : ''
  const allergens = d.allergens.length
    ? 'Contains ' + esc(d.allergens.join(', ').replaceAll('_', ' '))
    : 'No listed allergens'
  return (
    '<button class="option" data-say="' +
    ['First one', 'Second one', 'Third one'][i] +
    '"><span>' +
    reason +
    '<strong>' +
    (quantity > 1 ? quantity + ' × ' : '') +
    esc(d.name) +
    '</strong><small>' +
    esc(d.restaurant) +
    ' · ★ ' +
    d.rating.toFixed(1) +
    ' · ' +
    d.eta_minutes +
    ' min</small><small>' +
    (d.jain ? 'Jain' : d.veg ? 'Veg' : d.kind === 'egg' ? 'Egg' : 'Non-veg') +
    ' · Spice ' +
    d.spice +
    '/5 · ' +
    allergens +
    '</small></span><b>' +
    price(d.price * quantity) +
    '</b>' +
    icon('Plus') +
    '</button>'
  )
}

// This is a reminder only. The server checks the deadline again on every approval.
function stopReviewClock() {
  clearInterval(state.reviewTimer)
  const timer = $('#messages .review-time[data-active]')
  if (timer) {
    timer.textContent = 'Review closed'
    delete timer.dataset.active
  }
}
function showReviewClock(container, expiresAt) {
  const timer = container.querySelector('.review-time')
  const deadline = Date.parse(expiresAt)
  if (!timer || !Number.isFinite(deadline)) return
  timer.dataset.active = 'true'
  const tick = () => {
    const seconds = Math.ceil((deadline - Date.now()) / 1000)
    if (seconds <= 0) {
      stopReviewClock()
      state.review = undefined
      timer.textContent = 'Expired · Review your cart again'
      container.querySelectorAll('[data-say]').forEach((button) => (button.disabled = true))
      return
    }
    timer.textContent =
      'Review expires in ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  }
  state.reviewTimer = setInterval(tick, 1000)
  tick()
}

function recap(c, address) {
  return (
    '<div class="recap"><h3>' +
    esc(c.restaurant.name) +
    '</h3><small>' +
    c.eta_minutes +
    ' min · ' +
    esc(address) +
    '</small>' +
    c.items
      .map(
        (d) =>
          '<div class="between"><span>' +
          d.quantity +
          ' × ' +
          esc(d.name) +
          '</span><b>' +
          price(d.subtotal) +
          '</b></div>' +
          '<small>' +
          (d.jain ? 'Jain' : d.veg ? 'Veg' : d.kind === 'egg' ? 'Egg' : 'Non-veg') +
          ' · Spice ' +
          d.spice +
          '/5 · ' +
          (d.allergens.length
            ? 'Contains ' + esc(d.allergens.join(', ').replaceAll('_', ' '))
            : 'No listed allergens') +
          '</small>',
      )
      .join('') +
    '<div class="between total"><span>Total</span><b>' +
    price(c.total) +
    '</b></div>' +
    reviewDetails(c) +
    '</div>'
  )
}
function orderBlock(o) {
  const c = o.cart
  const stage = Object.keys(stageNames).indexOf(o.status)
  return (
    '<div class="order" data-order="' +
    o.order_id +
    '"><div class="between"><h3>' +
    esc(c.restaurant.name) +
    '</h3><b>' +
    price(c.total) +
    '</b></div>' +
    '<small>#' +
    o.order_id.slice(0, 8) +
    ' · ' +
    new Date(o.placed_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) +
    '</small>' +
    '<p>' +
    c.items.map((i) => i.quantity + ' × ' + esc(i.name)).join(', ') +
    '</p>' +
    (stage < 5
      ? '<div class="progress">' +
        [0, 1, 2, 3, 4]
          .map((n) => '<span class="' + (n <= stage ? 'complete' : '') + '"></span>')
          .join('') +
        '</div>'
      : '') +
    '<div class="between"><b class="' +
    (stage < 5 ? 'green' : '') +
    '">' +
    stageNames[o.status] +
    '</b>' +
    (stage < 2 ? '<button class="link" data-cancel="' + o.order_id + '">Cancel order</button>' : '') +
    '</div></div>'
  )
}
function renderOrders() {
  html(
    '#orders',
    '<h1>Your orders</h1><p class="muted">Live updates for your simulated deliveries.</p>' +
      (state.user.orders.length
        ? state.user.orders.map(orderBlock).join('')
        : '<div class="empty"><div class="bag"></div><h3>No orders yet</h3><p>Your first order will appear here.</p><div class="actions" style="justify-content:center"><button class="primary" data-act="home">Ask Genie</button></div></div>'),
  )
}
function watch(o) {
  if (state.streams.has(o.order_id) || ['DELIVERED', 'CANCELLED'].includes(o.status)) return
  const source = new EventSource('/api/orders/' + o.order_id + '/events')
  state.streams.set(o.order_id, source)
  source.addEventListener('status', (ev) => {
    const order = JSON.parse(ev.data)
    all('[data-order="' + order.order_id + '"]').forEach((el) => (el.outerHTML = orderBlock(order)))
    const i = state.user.orders.findIndex((r) => r.order_id === order.order_id)
    if (i !== -1) state.user.orders[i] = order
    if (['DELIVERED', 'CANCELLED'].includes(order.status)) {
      source.close()
      state.streams.delete(order.order_id)
    }
  })
  source.addEventListener('failure', () => {
    source.close()
    state.streams.delete(o.order_id)
  })
}
function stopStreams() {
  for (const s of state.streams.values()) s.close()
  state.streams.clear()
}
function page(name) {
  state.page = name
  for (const btn of all('nav button')) {
    const same = btn.dataset.page === name
    btn.classList.toggle('active', same)
    $('#' + btn.dataset.page).hidden = !same
  }
  closeCart()
  if (name === 'explore') explore().catch((e) => toast(e.message))
  if (name === 'orders') refresh().catch((e) => toast(e.message))
}
function closeCart() {
  $('aside').classList.remove('open')
  $('#shade').hidden = true
}
function scrollDown() {
  $('#feed').scrollTop = $('#feed').scrollHeight
}
function resetChat() {
  stopReviewClock()
  state.review = undefined
  html('#messages', '')
  $('#welcome').hidden = false
  $('#start').hidden = true
  page('chat')
}
function speak(text) {
  if (!window.speechSynthesis) return toast('Voice playback isn’t supported in this browser.')
  speechSynthesis.cancel()
  const voice = new SpeechSynthesisUtterance(text.replaceAll('₹', 'rupees '))
  voice.lang = 'en-IN'
  speechSynthesis.speak(voice)
}
function listen() {
  const Voice = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Voice) return toast('Voice input is unavailable. Try Chrome with microphone access.')
  if (state.recognition) {
    state.recognition.stop()
    return
  }
  const r = (state.recognition = new Voice())
  r.lang = 'en-IN'
  r.onstart = () => {
    $('#mic').classList.add('listening')
    toast('Listening…')
  }
  r.onend = () => {
    $('#mic').classList.remove('listening')
    state.recognition = null
  }
  r.onerror = () => toast('Couldn’t hear you. Check your microphone permission.')
  r.onresult = (e) => {
    const words = e.results[0][0].transcript
    $('#prompt').value = words
    $('#prompt').focus()
    state.talking = true
    toast('Check the transcript, then send.')
  }
  r.start()
}
function traceMarkup(steps) {
  return steps
    .map(
      (t) =>
        '<div>' +
        pretty[t.name] +
        ' · <b>' +
        esc(t.summary || 'Working…') +
        '</b> ' +
        (t.ms == null ? '' : t.ms + ' ms') +
        ' <code>' +
        t.name +
        '</code></div>',
    )
    .join('')
}
async function send(message, edit) {
  if (!state.user) await ready
  if (!message.trim() || state.busy || !state.user) return
  state.busy = true
  state.refreshTicket = null
  stopReviewClock()
  page('chat')
  $('#prompt').value = ''
  $('#prompt').style.height = 'auto'
  $('.send').disabled = true
  $('#start').hidden = false
  $('#welcome').hidden = true
  all('#messages [data-say]').forEach((b) => (b.disabled = true))
  const node = document.createElement('div')
  node.innerHTML =
    '<div class="me">' +
    esc(message) +
    '</div><div class="reply"><div class="avatar"></div><div class="replybody"><div class="name">Genie<button data-act="read" aria-label="Read response aloud">' +
    icon('Volume2') +
    '</button></div><details class="trace" hidden><summary></summary><section></section></details><div class="words">Thinking…</div><div class="extra"></div></div></div>'
  $('#messages').append(node)
  scrollDown()
  const words = node.querySelector('.words'),
    trace = node.querySelector('.trace'),
    extra = node.querySelector('.extra')
  const steps = []
  let output = ''
  function event(type, data) {
    if (type === 'tool' || type === 'result') {
      if (type === 'tool') steps.push(data)
      else steps[steps.length - 1] = data
      trace.hidden = false
      trace.querySelector('summary').textContent =
        steps.length + ' tool call' + (steps.length === 1 ? '' : 's') + ' · ' + pretty[data.name]
      trace.querySelector('section').innerHTML = traceMarkup(steps)
    }
    if (type === 'failure') words.textContent = data.message
    if (type === 'delta') {
      output += data.text
      words.textContent = output
    }
    if (type === 'done') {
      state.review = data.review_id
      words.textContent = data.text
      if (data.preview) {
        extra.innerHTML =
          recap(data.preview, data.address) +
          '<div class="actions"><button class="primary" data-say="Yes">' +
          (data.second ? 'Yes, confirm again' : 'Yes, place order') +
          '</button><button class="secondary" data-say="No">Not now</button></div>' +
          '<small class="review-time" role="timer"></small>'
        showReviewClock(extra, data.expires_at)
      }
      if (data.options) extra.innerHTML = data.options.map(optionCard).join('')
      if (data.order) {
        extra.innerHTML = orderBlock(data.order)
        watch(data.order)
      }
      state.user.cart = data.cart
      renderCart(data.cart)
      if (state.talking) {
        speak(data.text)
        state.talking = false
      }
    }
    scrollDown()
  }
  try {
    const review_id = state.review
    state.review = undefined
    const r = await request('chat', 'POST', edit ? { edit } : { message, review_id }, true)
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
    let pending = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      pending += value
      const frames = pending.split('\n\n')
      pending = frames.pop()
      for (const frame of frames) {
        const [kind, data] = frame.split('\n')
        event(kind.slice(7), JSON.parse(data.slice(6)))
      }
    }
    if (words.textContent === 'Thinking…')
      words.textContent = 'Connection interrupted. Review your cart before retrying.'
  } catch (e) {
    words.textContent = e.message
  } finally {
    state.busy = false
    $('.send').disabled = false
    refresh().catch((e) => toast(e.message))
    scrollDown()
  }
}
function picture(r) {
  return { 'North Indian': 'paneer', 'South Indian': 'dosa', Biryani: 'biryani' }[r.cuisine]
}
async function explore() {
  html(
    '#explore',
    '<h1>Explore nearby</h1><p class="muted">Dishes that fit your preferences in ' +
      esc(state.user.profile.city) +
      '.</p>' +
      '<input id="find" placeholder="Search restaurants or dishes" type="search" aria-label="Search restaurants or dishes">' +
      '<div class="filter">' +
      ['All', ...state.user.cuisines]
        .map(
          (n) =>
            '<button data-filter="' +
            n +
            '" class="' +
            (n === state.filter ? 'chosen' : '') +
            '">' +
            n +
            '</button>',
        )
        .join('') +
      '</div><div id="results"></div>',
  )
  $('#find').oninput = () => {
    clearTimeout(state.timer)
    state.timer = setTimeout(() => search().catch((e) => toast(e.message)), 200)
  }
  await search()
}
async function search() {
  const current = (state.searchId = crypto.randomUUID()),
    q = new URLSearchParams()
  if (!$('#find')) return
  if ($('#find').value.trim()) q.set('query', $('#find').value.trim())
  if (state.filter !== 'All') q.set('cuisine', state.filter)
  const { restaurants } = await request('restaurants?' + q)
  if (current !== state.searchId || !$('#results')) return
  html(
    '#results',
    restaurants
      .map(
        (r) =>
          '<button class="restaurant" data-menu="' +
          r.id +
          '">' +
          (picture(r) ? '<div class="thumb ' + picture(r) + '"></div>' : icon('Search')) +
          '<div><h3>' +
          esc(r.name) +
          '</h3><small>' +
          r.cuisine +
          ' · ' +
          r.distance_km +
          ' km</small><small>From ' +
          price(r.min_price) +
          ' · ' +
          r.eta_minutes +
          ' min</small></div><span class="rating">' +
          icon('Star') +
          r.rating.toFixed(1) +
          '</span></button>',
      )
      .join('') || '<p class="empty">No matches within your preferences.</p>',
  )
}
async function menu(id) {
  const r = await request('restaurants/' + id + '/menu')
  html(
    '#explore',
    '<button class="link" data-page="explore">All restaurants</button><h1 style="margin-top:16px">' +
      esc(r.name) +
      '</h1><p class="muted">' +
      r.cuisine +
      ' · ' +
      r.distance_km +
      ' km · ' +
      r.rating +
      ' stars</p>' +
      r.items
        .map(
          (d) =>
            '<div class="menuitem"><div><b>' +
            esc(d.name) +
            ' · ' +
            price(d.price) +
            '</b><p>' +
            (d.jain ? 'Jain' : d.veg ? 'Veg' : d.kind === 'egg' ? 'Egg' : 'Non-veg') +
            ' · ' +
            d.eta_minutes +
            ' min · Spice ' +
            d.spice +
            '/5 · ★ ' +
            d.rating.toFixed(1) +
            '</p><p>' +
            (d.allergens.length
              ? 'Contains ' + esc(d.allergens.join(', ').replaceAll('_', ' '))
              : 'No listed allergens') +
            '</p></div><button class="secondary" data-add="' +
            d.id +
            '" data-name="' +
            esc(d.name) +
            '">Add ' +
            icon('Plus') +
            '</button></div>',
        )
        .join(''),
  )
  $('#explore').scrollTop = 0
}
function modal(body) {
  html('#sheet', body + '<div class="error" role="alert"></div>')
  if (!$('#modal').open) $('#modal').showModal()
}
function close() {
  $('#modal').close()
}
function showLicence() {
  modal(
    '<h2>Copyright and licence</h2><div class="terms"></div>' +
      '<details class="credits"><summary>Third-party notices</summary><pre tabindex="0"></pre></details>',
  )
  $('#sheet .terms').textContent = licence
  $('#sheet .credits pre').textContent = notices
}
function preferences() {
  const { profile: p, cities } = state.user
  const opts = (options, v) =>
    Object.entries(options)
      .map(
        ([key, name]) =>
          '<option value="' +
          esc(key) +
          '" ' +
          (key === v ? 'selected' : '') +
          '>' +
          esc(name) +
          '</option>',
      )
      .join('')
  modal(
    '<h2>Delivery preferences</h2><p class="muted">Use a sample address for this simulation.</p><form id="settings">' +
      '<label>City<select name="city">' +
      opts(Object.fromEntries(Object.keys(cities).map((c) => [c, c])), p.city) +
      '</select></label>' +
      '<label>Delivery address<input name="address" required maxlength="180" value="' +
      esc(p.address) +
      '"></label>' +
      '<label>Diet<select name="diet">' +
      opts(diets, p.diet) +
      '</select></label>' +
      '<label>Allergies<input name="allergens" maxlength="230" placeholder="Peanut, milk, gluten" value="' +
      esc(p.allergens.join(', ')) +
      '"><small>Separate ingredients with commas. Unknown allergens block all dishes.</small></label>' +
      '<label>Order budget (₹)<input type="number" name="budget" min="1" max="100000" required value="' +
      p.budget +
      '"></label>' +
      '<button class="primary wide">Save preferences</button></form>',
  )
  const f = $('#settings')
  f.city.onchange = () => {
    f.address.value = cities[f.city.value][2]
  }
  f.onsubmit = async (e) => {
    e.preventDefault()
    const d = Object.fromEntries(new FormData(f))
    d.allergens = d.allergens
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean)
    d.budget = Number(d.budget)
    try {
      await request('profile', 'PUT', d)
      await refresh()
      close()
      if (state.page === 'explore') await explore()
      all('#messages [data-say]').forEach((b) => (b.disabled = true))
      toast('Preferences saved')
    } catch (e) {
      toast(e.message)
    }
  }
}
function auth(register = false) {
  if (state.user.email)
    return modal(
      '<h2>Your account</h2><p>' +
        esc(state.user.email) +
        '</p><div class="actions"><button class="primary" data-act="prefs">Preferences</button><button class="secondary" data-act="logout">Sign out</button></div>',
    )
  modal(
    '<h2>' +
      (register ? 'Create an account' : 'Welcome back') +
      '</h2><p class="muted">' +
      (register
        ? 'Save your current preferences to a new account.'
        : 'Sign in to see your orders and preferences.') +
      ' Guest carts remain separate.</p>' +
      '<form id="auth"><label>Email<input type="email" name="email" autocomplete="email" required></label>' +
      '<label>Password<input type="password" name="password" minlength="10" maxlength="128" autocomplete="' +
      (register ? 'new' : 'current') +
      '-password" required><small>Use at least 10 characters.</small></label>' +
      '<button class="primary wide">' +
      (register ? 'Create account' : 'Sign in') +
      '</button></form>' +
      '<button class="secondary wide" data-act="' +
      (register ? 'auth' : 'register') +
      '">' +
      (register ? 'I already have an account' : 'Create account') +
      '</button>',
  )
  $('#auth').onsubmit = async (e) => {
    e.preventDefault()
    const d = Object.fromEntries(new FormData(e.target))
    if (register) d.profile = state.user.profile
    try {
      await request('auth/' + (register ? 'signup' : 'login'), 'POST', d)
      stopStreams()
      await refresh()
      resetChat()
      close()
    } catch (e) {
      toast(e.message)
    }
  }
}
const mcpPath = location.hostname.endsWith('.chatgpt.site') ? '/api/mcp' : '/mcp'
function connect() {
  modal(
    '<h2>Connect an AI assistant</h2><p>Use Streamable HTTP in Cursor or MCP Inspector. Generate a separate test user with your diet, city, allergies and budget.</p>' +
      '<label>MCP endpoint<input readonly value="' +
      esc(location.origin + mcpPath) +
      '"></label><p class="muted">Set the Authorization header to Bearer followed by a space and your token. Tokens last 24 hours. Keep yours private.</p>' +
      '<button class="primary wide" data-act="token" style="margin-top:18px">Generate test token</button><div id="token"></div>' +
      (state.user.email
        ? '<p class="muted" style="margin-top:16px">A personal token can access your account, delivery address, cart and orders for one hour. Generating it revokes the previous one.</p><button class="secondary wide" data-act="personal">Generate personal token</button><button class="secondary wide" data-act="revoketoken">Revoke personal token</button>'
        : '<small style="margin-top:12px">Sign in to connect your own cart and orders.</small>') +
      '<button class="secondary wide" data-act="testmcp">Test MCP connection</button><div id="mcpcheck" role="status"></div>',
  )
}
$('#composer').onsubmit = (e) => {
  e.preventDefault()
  send($('#prompt').value)
}
$('#prompt').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    $('#composer').requestSubmit()
  }
}
$('#prompt').oninput = (e) => {
  e.target.style.height = 'auto'
  e.target.style.height = Math.min(e.target.scrollHeight, 110) + 'px'
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('button,[data-act]')
  if (!el || el.disabled) return
  const d = el.dataset
  if (d.act === 'licence') return showLicence()
  if (!state.user && d.act !== 'close') {
    await ready
    if (!state.user) return
  }
  try {
    if (d.say) return send(d.say)
    if (d.page) return page(d.page)
    if (d.edit)
      return send('Update quantity to ' + d.qty, {
        dish_id: d.edit,
        quantity: Number(d.qty),
        mode: 'set',
      })
    if (d.add) return send('Add ' + d.name, { dish_id: d.add, quantity: 1, mode: 'add' })
    if (d.filter) {
      state.filter = d.filter
      all('.filter button').forEach((b) => b.classList.toggle('chosen', b === el))
      await search()
    }
    if (d.menu) await menu(d.menu)
    if (d.cancel) {
      modal(
        '<h2>Cancel this order?</h2><p>Order #' +
          esc(d.cancel.slice(0, 8)) +
          ' will stop immediately.</p><div class="actions"><button class="secondary" data-act="close">Keep order</button><button class="primary" data-stop="' +
          esc(d.cancel) +
          '">Cancel order</button></div>',
      )
    }
    if (d.stop) {
      const o = await request('orders/' + d.stop + '/cancel', 'POST', {})
      all('[data-order="' + o.order_id + '"]').forEach((node) => (node.outerHTML = orderBlock(o)))
      close()
      await refresh()
      toast('Order cancelled')
    }
    switch (d.act) {
      case 'prefs':
        preferences()
        break
      case 'home':
        page('chat')
        break
      case 'auth':
        auth()
        break
      case 'register':
        auth(true)
        break
      case 'logout':
        await request('auth/logout', 'POST', {})
        stopStreams()
        resetChat()
        await init()
        close()
        break
      case 'mcp':
        connect()
        break
      case 'testmcp':
        await testMCP(el)
        break
      case 'invite':
        invite()
        break
      case 'share': {
        const { secret } = await request('group/create', 'POST', {})
        await refresh()
        html(
          '#linkbox',
          '<label>Private invite link<input readonly value="' +
            esc(location.origin) +
            '/#join=' +
            secret +
            '"></label><button class="primary wide" data-act="copylink">Copy link</button>',
        )
        el.hidden = true
        break
      }
      case 'copylink':
        await navigator.clipboard.writeText($('#linkbox input').value)
        el.textContent = 'Copied'
        break
      case 'revoke':
        await request('group/revoke', 'POST', {})
        close()
        await refresh()
        toast('Sharing turned off')
        break
      case 'contribute': {
        el.disabled = true
        try {
          await request('group/add', 'POST', { secret: state.invitation, dish_id: d.dish })
          close()
          toast('Added to the shared cart')
          await refresh()
        } catch (error) {
          el.disabled = false
          throw error
        }
        break
      }
      case 'revoketoken':
        await request('auth/token', 'DELETE')
        html('#token', 'Personal token revoked.')
        break
      case 'personal':
      case 'token': {
        const { diet, allergens, city, budget } = state.user.profile
        const { token } =
          d.act === 'personal'
            ? await request('auth/token', 'POST', {})
            : await request('eval/token', 'POST', { diet, allergens, city, budget })
        html(
          '#token',
          '<label>' +
            (d.act === 'personal' ? 'Personal' : 'Test') +
            ' token<input readonly value="' +
            esc(token) +
            '"></label><button data-act="copy" class="secondary wide">Copy token</button>',
        )
        break
      }
      case 'copy':
        await navigator.clipboard.writeText($('#token input').value)
        el.textContent = 'Copied'
        break
      case 'listen':
        listen()
        break
      case 'read':
        speak(el.closest('.replybody').querySelector('.words').textContent)
        break
      case 'new':
        if (!state.busy) {
          resetChat()
          $('#prompt').focus()
        }
        break
      case 'clear':
        send('Clear my cart')
        break
      case 'close':
        close()
        break
      case 'closecart':
        closeCart()
        break
      case 'mobilecart':
        $('aside').classList.add('open')
        $('#shade').hidden = false
        break
    }
  } catch (error) {
    toast(error.message)
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#modal').open) closeCart()
})
const ready = init()
  .then(join)
  .catch((e) => toast(e.message))
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !state.busy && state.user) refresh().catch((e) => toast(e.message))
})
async function testMCP(button) {
  button.disabled = true
  const out = $('#mcpcheck')
  out.textContent = 'Checking the bearer token and tool list…'
  try {
    const { token } = await request('eval/token', 'POST', {
      diet: 'veg',
      city: 'Bengaluru',
      budget: 500,
      allergens: ['peanut'],
    })
    async function rpc(id, method, params = {}) {
      const response = await fetch(mcpPath, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      })
      if (!response.ok) throw Error('MCP HTTP ' + response.status)
      const rpc = await response.json()
      if (rpc.error || rpc.result?.isError) throw Error('MCP failed at ' + method)
      return rpc.result
    }
    const init = await rpc(1, 'initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'twiggy-web-check', version: '1.0.0' },
    })
    const { tools } = await rpc(2, 'tools/list')
    const result = await rpc(3, 'tools/call', {
      name: 'search_restaurants',
      arguments: { query: 'dosa', limit: 1 },
    })
    if (
      !result.structuredContent?.restaurants.length ||
      tools.length !== 8 ||
      !tools.every((t) => t.inputSchema && t.outputSchema)
    )
      throw Error('Incomplete tool response')
    out.textContent = 'Connected · ' + init.protocolVersion + ' · 8 typed tools · Test search passed'
  } catch (e) {
    out.textContent = e.message
  } finally {
    button.disabled = false
  }
}
function invite() {
  modal(
    '<h2>Group order</h2><p>Anyone with this link can add dishes from the same restaurant for 30 minutes. Your limits still apply. Only you can place the order.</p><div id="linkbox"></div><button class="primary wide" style="margin-top:16px" data-act="share">' +
      (state.user.groupActive ? 'Replace current link' : 'Create invite link') +
      '</button>' +
      (state.user.groupActive
        ? '<button class="secondary wide" data-act="revoke">Stop sharing</button>'
        : ''),
  )
}
async function join() {
  const secret = location.hash.match(/^#join=([a-f0-9]{64})$/)?.[1]
  if (!secret || !state.user) return
  history.replaceState(null, '', '/')
  state.invitation = secret
  const r = await request('group/read', 'POST', { secret })
  modal(
    '<h2>Join a group order</h2><p>' +
      esc(r.restaurant) +
      ' · ' +
      esc(r.city) +
      '</p><p class="muted">Choose one dish to add to your friend’s order. The host will review it.</p><button class="link" data-act="joinprefs">Check your preferences</button>' +
      (r.items
        .map(
          (d) =>
            '<div class="menuitem"><div><b>' +
            esc(d.name) +
            ' · ' +
            price(d.price) +
            '</b><p>' +
            esc(d.allergens.join(', ') || 'No listed allergens') +
            '</p></div><button class="secondary" data-act="contribute" data-dish="' +
            d.id +
            '">Add</button></div>',
        )
        .join('') || '<p>No shared menu options fit the remaining budget and restrictions.</p>'),
  )
  $('[data-act="joinprefs"]').onclick = () => {
    location.hash = 'join=' + secret
    preferences()
    $('#modal').addEventListener('close', () => join().catch((e) => toast(e.message)), { once: true })
  }
}
window.addEventListener('hashchange', () => {
  if (!$('#modal').open) join().catch((e) => toast(e.message))
})
setInterval(() => {
  if ((state.user?.groupActive || state.user?.email) && !state.busy && !document.hidden)
    refresh().catch(() => {})
}, 6000)

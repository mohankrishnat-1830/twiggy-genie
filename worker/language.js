import { dishes, norm, restaurants } from './policy.js'
import { baseName, predict } from '../data/ranker.js'
import model from '../data/model.json' with { type: 'json' }

// Learn the menu vocabulary directly from the same v1 dish names used at training.
// Longest matching phrases preserve requests like "chicken biryani" and variants.
const simplify = (name) =>
  norm(name)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const phrases = new Set()
for (const d of dishes) {
  const words = simplify(baseName(d.name)).split(' ')
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j <= words.length; j++) phrases.add(words.slice(i, j).join(' '))
  }
}
for (const word of ['veg', 'eggless', 'butter', 'special', 'large', 'regular', 'combo', 'coastal'])
  phrases.delete(word)
const names = [...phrases].sort((a, b) => b.length - a.length)
const cuisines = [...new Set(restaurants.map((r) => norm(r.cuisine)))]
const words = names.filter((n) => !n.includes(' ') && n.length >= 4)
// A single typing error can trigger a question, never an automatic substitution.
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false
  if (a.length > b.length) return near(b, a)
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return a.slice(i + Number(a.length === b.length)) === b.slice(i + 1)
}
function spelling(food) {
  for (const w of food.split(' ')) {
    if (
      w.length < 4 ||
      words.includes(w) ||
      /^(nice|some|spice|more|like|time|what|give|light|dish|fine|made|meal|roll|free|need|make|fast|best|good|want|please|have|food|from|only|order|less|show|veggies)$/.test(
        w,
      )
    )
      continue
    const candidates = words.filter((k) => near(w, k))
    if (!candidates.length) continue
    const cuisine = predict(model, w)
    return candidates.find((k) => predict(model, k) === cuisine) || candidates[0]
  }
}
// Remove ingredient restrictions before matching dish names. Preserve evidence
// of unmatched restrictions so "peanuts and mustard" cannot drop the second one.
const ingredient =
  /\b(?:tree ?nuts?|ground ?nuts?|pea ?nuts?|nuts?|almonds?|walnuts?|cashews?|pistachios?|milk|dairy|lactose|eggs?|gluten|wheat|soy(?:a|beans?)?|coconut|sesame|shell ?fish|seafood|fish|crabs?|prawns?|shrimp|m(?:oo|u)ng(?:ph|f)ali|kaju|pista|badam|doodh|anda|ande|til)\b/
const listJoin = /^\s*(?:[,/&+]\s*(?:(?:and|or|aur)\s+)?|(?:and|or|aur)\s+)/
const nextClause =
  /^(?:i|im|we|my|for|under|in|within|at|below|no|without|avoid|veg|vegetarian|jain|order|show|make|get|add|give|please|budget|something|less|more|deliver|delivery|max|only|thanks|that|with|also|can|is|must|dont|not)\b|^[₹\d]/
const prefix =
  /\b(?:no(?! spice\b| chilli\b| thanks\b)|avoid|without|allergic to|allerg(?:y|ies) to|exclude|free of|bina|nahi|not(?! spicy\b| now\b))\s+(?:any\s+)?/g
const suffix = new RegExp(
  ingredient.source + String.raw`\s+(?:free|allergy|allergies|nahi|mat|se allergy|ke bina)\b`,
  'g',
)
function restrictions(text) {
  const found = []
  let unknown = false
  const take = (part) => {
    const token = ingredient.exec(part)
    if (!token || token.index !== 0) return 0
    found.push(token[0])
    return token[0].length
  }
  let result = ''
  let end = 0
  for (const match of text.matchAll(prefix)) {
    if (match.index < end) continue
    result += text.slice(end, match.index) + ' '
    end = match.index + match[0].length
    const first = take(text.slice(end))
    if (!first) unknown = true
    end += first
    while (first && end < text.length) {
      const separator = listJoin.exec(text.slice(end))
      if (!separator || separator.index !== 0) break
      const rest = text.slice(end + separator[0].length)
      const length = take(rest)
      if (!length) {
        if (rest && !nextClause.test(rest)) unknown = true
        break
      }
      end += separator[0].length + length
    }
  }
  result = (result + text.slice(end)).replace(suffix, (part) => {
    take(part)
    return ' '
  })
  if (/\beggless\b/.test(result)) {
    found.push('egg')
    result = result.replace(/\beggless\b/g, ' ')
  }
  unknown ||= /\b(allergy|allergic|allergies|without|avoid|free of|free|bina)\b/.test(result)
  return { sub: result, found: [...new Set(found)], unknown }
}

const numbers = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  ek: 1,
  do: 2,
  teen: 3,
  chaar: 4,
  paanch: 5,
}
export function amount(s) {
  const m = s.match(
    /(?:\b(?:make (?:that|it)|quantity|change (?:it )?to|set (?:it )?to|add|order|give me|get(?: me)?|bring me|i want|i need|mujhe|for|show(?: me)?|compare|please|x)\s*|^)(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|ek|teen|do|chaar|paanch)\b(?!\s*(?:minutes?|mins?|m\b|hours?|hrs?|rupees|rs|rupaye|baje|se kam|tak|ke andar|stars?|options?|choices?))/,
  )
  if (m) return numbers[m[1]] ?? Number(m[1])
  if (/\bdouble\b/.test(s)) return 2
}

// Evaluate all independently stated caps. A price cannot borrow a time value.
function limits(text) {
  const times = [],
    prices = []
  const money = text.replace(
    /\b(?:(under|less than|below)\s+)?(\d+(?:\.\d+)?)\s*(minutes?|mins?|m|hours?|hrs?)\b/g,
    (_, strict, n, unit) => {
      const value = Number(n) * (unit.startsWith('h') ? 60 : 1)
      times.push(strict ? Math.ceil(value) - 1 : Math.floor(value))
      return ' '
    },
  )
  if (/half an hour|aadhe ghante/.test(text)) times.push(30)
  for (const m of money.matchAll(
    /(?:\b(under|below|less than|cheaper than)|\b(?:budget(?: of| is)?|max(?:imum)?|at most|within|up to|upto|only)|(?=₹|rs\.?|inr))\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(se kam)?|(\d+(?:\.\d+)?)\s*(?:rupees|rs\b|bucks|rupaye|rupay|ke andar|se kam|tak)/g,
  )) {
    const value = Number(m[2] || m[4])
    prices.push(m[1] || /se kam/.test(m[0]) ? Math.ceil(value) - 1 : Math.floor(value))
  }
  return {
    budget: prices.length ? Math.min(...prices) : undefined,
    eta: times.length ? Math.min(...times) : /\b(quick|fast|jaldi|asap)\b/.test(text) ? 25 : undefined,
  }
}

export function understand(raw) {
  const s = norm(raw)
    .replace(/[?!.,]+$/g, '')
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/biriyani|biryani[s]?|briyani/g, 'biryani')
    .replace(/dosas?\b/g, 'dosa')
    .replace(/idlis?\b/g, 'idli')
    .replace(/\bpanir\b/g, 'paneer')

  const { sub, found, unknown } = restrictions(s)
  const { budget, eta } = limits(s)
  const diet = /\bjain\b/.test(sub)
    ? 'jain'
    : /\beggetarian\b/.test(sub)
      ? 'eggetarian'
      : /\b(non ?veg(?:etarian)?)\b/.test(sub)
        ? 'nonveg'
        : /\b(vegetarian|veg|shakahari|veggie only)\b/.test(sub)
          ? 'veg'
          : undefined
  const mild =
    /\b(mild|kam teekha|kam tikha|less spicy|not spicy|no spice|non spicy|low spice|no chilli)\b/.test(
      sub,
    )
  const named = sub
    .match(/\bfrom\s+([^,?!]+?)(?=\s+(?:under|within|for|with|please|and|at|that)\b|[,?!]|$)/)?.[1]
    ?.trim()
  const restaurant = restaurants.find((r) =>
    (' ' + simplify(sub) + ' ').includes(' ' + norm(r.name) + ' '),
  )
  const unknownRestaurant = named && !restaurant ? named : undefined
  const restOfText = restaurant ? sub.replace(norm(restaurant.name), ' ') : sub
  const hot = !mild && /\b(spicy|hot|teekha|tikha|chatpata|spice|teekhi|tikhi)\b/.test(restOfText)
  const food =
    ' ' + simplify(restOfText.replace(/\b(?:non ?veg(?:etarian)?|eggetarian|vegetarian)\b/g, ' ')) + ' '
  const has = (k) => food.includes(' ' + k + ' ')
  const cuisine =
    cuisines.find((k) => k !== 'biryani' && has(k)) ||
    (/\b(desserts?|sweet|meetha|mithai)\b/.test(food) ? 'desserts' : undefined)
  const query = names.find(has)
  // Ignore connectors inside ingredient lists and the restaurant name.
  const alternatives = /\bor\b/.test(restOfText)
  const multiple =
    food
      .split(/\b(?:and|aur|plus)\b/)
      .filter((part) => names.some((name) => part.includes(' ' + name + ' '))).length > 1
  const rankedCuisine = query ? predict(model, query) : null
  const suggestion = query || cuisine || restaurant ? null : spelling(food)
  const unsupportedFood =
    /\b(pizzas?|burgers?|momos?|pasta|samosas?|sushi|ice cream|naan|roti|fries|sandwich|tacos?|burrito|coffee|chai)\b/.exec(
      food,
    )?.[0]
  const rating = s.match(
    /(?:rated|rating(?: of)?|at least)\s*(\d(?:\.\d)?)|(\d(?:\.\d)?)\s*(?:\+|stars?)/,
  )
  const browse =
    /\b(compare|show|list|recommend|suggest|options|menu|choices|find|dikhao|available|restaurants?|kya milega)\b/.test(
      s,
    )
  const filters = { diet, exclude_allergens: found, budget, max_eta_minutes: eta }
  const search = {
    query,
    dish_only: query ? true : undefined,
    cuisine,
    min_spice: hot ? (/\b(extra|very)\b/.test(s) ? 5 : 4) : undefined,
    max_spice: mild ? (/no spice|not spicy/.test(s) ? 0 : 2) : undefined,
    min_rating: rating ? +(rating[1] || rating[2]) : undefined,
    sort: /cheap|lowest|sasta/.test(s) ? 'price' : /fast|quick|jaldi|soon/.test(s) ? 'eta' : 'rating',
  }
  return {
    s,
    filters,
    unknownRestriction: unknown,
    compare: /\bcompare\b/.test(s),
    alternatives,
    multiple,
    search,
    query,
    restaurant: restaurant?.name,
    unknownRestaurant,
    rankedCuisine,
    suggestion,
    unsupportedFood,
    light: /\b(light|halka)\b/.test(s),
    browse,
    quantity: /(?:^|\s)[−-]\s*\d/.test(raw) ? -1 : amount(s),
    meaningful: !!(
      query ||
      restaurant ||
      cuisine ||
      hot ||
      mild ||
      budget ||
      eta ||
      rating ||
      diet ||
      /breakfast|lunch|dinner|surprise|snack|kuch bhi/.test(s)
    ),
  }
}

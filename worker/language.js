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
const allergyWords =
  'tree nuts?|groundnuts?|peanuts?|nuts?|almonds?|walnuts?|cashews?|pistachios?|milk|dairy|lactose|eggs?|gluten|wheat|soy(?:a|beans?)?|coconut|sesame|shellfish|seafood|fish|prawns?|shrimp|moongphali|kaju|badam'
const avoided = new RegExp(
  '(?:no |avoid |without |allergic to |allergy to |exclude |free of |bina |nahi |not |, |and )(' +
    allergyWords +
    ')\\b|\\b(' +
    allergyWords +
    ') (?:free|allergy|nahi|mat|se allergy|ke bina)\\b',
  'gi',
)
const numbers = {
  one: 1,
  a: 1,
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
  doosra: 2,
}
export function amount(s) {
  const m = s.match(
    /(?:make (?:that|it)|quantity|change (?:it )?to|set (?:it )?to|^|add|order|give me|get me|bring me|i want|i need|mujhe|for|x)\s*(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|ek|teen|do)\b(?!\s*(?:minutes?|mins?|rupees|rs|baje))/,
  )
  if (m) return numbers[m[1]] || Number(m[1])
  if (/\bdouble\b/.test(s)) return 2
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
  const found = [],
    sub = s.replace(avoided, (match, a, b) => {
      if (/^(and |, )/i.test(match) && !found.length) return match
      found.push(a || b)
      return ' '
    })
  const money = s.replace(/(\d+)\s*(minutes?|mins?|min|minute|m\b)/g, '')
  const strict = money.match(/\b(?:under|below|less than|cheaper than)\s*(?:₹|rs\.?|inr)?\s*(\d+)/)
  const other = money.match(
    /(?:₹|rs\.?|inr|budget(?: of| is)?|max(?:imum)?|at most|within|up to|upto|only)\s*(?:₹|rs\.?)?\s*(\d+)|(\d+)\s*(?:rupees|rs\b|bucks|ke andar|se kam|tak)/,
  )
  const budget = strict
    ? +strict[1] - 1
    : other
      ? +(other[1] || other[2]) - Number(/se kam/.test(money))
      : undefined
  const mins = s.match(/(\d+)\s*(?:minutes?|mins?|m\b)/)
  const eta = mins
    ? +mins[1] - Number(/(?:under|less than)\s+\d+\s*(?:min|m\b)/.test(s))
    : /half an hour|aadhe ghante/.test(s)
      ? 30
      : /\b(quick|fast|jaldi|asap)\b/.test(s)
        ? 25
        : undefined
  const diet = /\bjain\b/.test(sub)
    ? 'jain'
    : /\beggetarian\b/.test(sub)
      ? 'eggetarian'
      : /\b(non ?veg|nonvegetarian)\b/.test(sub)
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
  const food = ' ' + simplify(restOfText.replace(/\b(?:non ?veg|eggetarian|vegetarian)\b/g, ' ')) + ' '
  const has = (k) => food.includes(' ' + k + ' ')
  const cuisine =
    cuisines.find((k) => k !== 'biryani' && has(k)) ||
    (/\b(desserts?|sweet|meetha|mithai)\b/.test(food) ? 'desserts' : undefined)
  const query = names.find(has)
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
    /\b(show|list|recommend|suggest|options|menu|choices|find|dikhao|available|restaurants?|kya milega)\b/.test(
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
    search,
    query,
    restaurant: restaurant?.name,
    unknownRestaurant,
    rankedCuisine,
    suggestion,
    unsupportedFood,
    light: /\b(light|halka)\b/.test(s),
    browse,
    quantity: amount(s),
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

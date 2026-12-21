import { dishes, norm, restaurants } from './policy.js'
// Small word and character n-gram intent model. It can propose a search or a
// question. It has no authority to confirm, cancel, change profiles or place.
const examples = {
  explore: [
    'show suggestions',
    'what do you recommend',
    'list restaurants near me',
    'show me options',
    'which places deliver',
    'what is available',
    'can i see a menu',
    'what are my choices',
    'help me choose',
    'show me dishes',
    'suggest something',
    'kya milega',
    'kuch dikhao',
    'recommend a meal',
  ],
  order: [
    'order this for me',
    'i want to eat',
    'i would like',
    'get me some food',
    'something tasty please',
    'can you bring me',
    'please add to my cart',
    'surprise me',
    'i need a meal',
    'send some',
    'i am craving',
    'mujhe khana chahiye',
    'manga do',
    'kuch khana hai',
    'ek plate dena',
  ],
  unclear: [
    'hi there',
    'hello genie',
    'i am hungry',
    'help',
    'hey',
    'what can you do',
    'can you help me',
    'not sure',
    'i want food',
    'hungry',
    'bhook lagi hai',
  ],
}
function features(s) {
  return s
    .split(/\s+/)
    .flatMap((w) => [
      w,
      w,
      ...Array.from({ length: Math.max(0, w.length - 2) }, (_, i) => '#' + w.slice(i, i + 3)),
    ])
}
function train() {
  const vocabulary = new Set(),
    model = []
  for (const [name, phrases] of Object.entries(examples)) {
    const counts = new Map()
    let n = 0
    for (const term of phrases.flatMap(features)) {
      counts.set(term, (counts.get(term) || 0) + 1)
      vocabulary.add(term)
      n++
    }
    model.push({ name, n, counts })
  }
  return (s) => {
    const words = features(s).filter((t) => vocabulary.has(t))
    if (!words.length) return 'unclear'
    const scores = model.map((m) => [
      m.name,
      words.reduce((sum, t) => sum + Math.log(((m.counts.get(t) || 0) + 1) / (m.n + vocabulary.size)), 0),
    ])
    return scores.sort((a, b) => b[1] - a[1])[0][0]
  }
}
const classify = train()
const names = [...new Set(dishes.map((d) => norm(d.name)))].sort((a, b) => b.length - a.length)
const keywords = [
  'chicken biryani',
  'veg biryani',
  'chicken pizza',
  'chicken momos',
  'fried rice',
  'chicken',
  'paneer',
  'biryani',
  'dosa',
  'idli',
  'sambar',
  'pizza',
  'burger',
  'momos',
  'noodles',
  'pasta',
  'chutney',
  'paratha',
  'dal',
  'thali',
  'pulao',
  'mushroom',
  'rice',
  'naan',
  'roti',
  'mutton',
  'prawn',
  'fish',
  'egg',
  'coffee',
  'chai',
  'chocolate',
  'brownie',
  'cake',
  'ice cream',
  'lassi',
  'salad',
  'soup',
  'samosa',
  'poha',
  'tofu',
  'tikka',
  'fries',
  'kebab',
  'raita',
  'gulab jamun',
  'vada',
  'roll',
  'lemon',
  'manchurian',
  'tiramisu',
  'uttapam',
  'appam',
  'upma',
  'chaat',
  'sorbet',
  'toast',
  'spring roll',
  'garlic bread',
]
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
    .replace(/pizzas?\b/g, 'pizza')
    .replace(/idlis?\b/g, 'idli')
    .replace(/\bmomo\b/g, 'momos')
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
  const hot = !mild && /\b(spicy|hot|teekha|tikha|chatpata|spice|teekhi|tikhi)\b/.test(sub)
  const cuisine = ['south indian', 'north indian', 'chinese', 'italian'].find((x) => sub.includes(x))
  const restaurant = restaurants.find(
    (r) => sub.includes(norm(r.name)) || (sub.includes('meghana') && r.name.startsWith('Meghana')),
  )?.name
  const food = sub.replace(/\b(?:non ?veg|eggetarian|vegetarian)\b/g, ' ')
  const includes = (k) => (' ' + food.replace(/[^a-z0-9 ]/g, ' ') + ' ').includes(' ' + k + ' ')
  const exact = names.find(includes)
  let query = exact || keywords.find(includes)
  if (query === 'veg biryani') query = 'biryani'
  if (/\b(dessert|sweet|meetha|mithai)\b/.test(food) && !query) query = 'gulab jamun'
  const rating = s.match(
    /(?:rated|rating(?: of)?|at least)\s*(\d(?:\.\d)?)|(\d(?:\.\d)?)\s*(?:\+|stars?)/,
  )
  const style = classify(s)
  const browse =
    /\b(show|list|recommend|suggest|options|menu|choices|find|dikhao|available|restaurants?)\b/.test(s) ||
    (style === 'explore' && !query && !hot && !mild && !/order|add|surprise/.test(s))
  const filters = { diet, exclude_allergens: found, budget, max_eta_minutes: eta }
  const search = {
    query,
    cuisine,
    min_spice: hot ? (/extra|very/.test(s) ? 5 : 4) : undefined,
    max_spice: mild ? (/no spice|not spicy/.test(s) ? 0 : 2) : undefined,
    min_rating: rating ? +(rating[1] || rating[2]) : undefined,
    sort: /cheap|lowest|sasta/.test(s) ? 'price' : /fast|quick|jaldi|soon/.test(s) ? 'eta' : 'rating',
  }
  return {
    s,
    filters,
    search,
    query,
    restaurant,
    exact,
    style,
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

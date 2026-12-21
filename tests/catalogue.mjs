import { start, token } from './harness.mjs'
import assert from 'node:assert/strict'
import kitchens from '../data/restaurants.json' with { type: 'json' }
import dishes from '../data/dishes.json' with { type: 'json' }

const app = await start()
const auth = new Map()
async function compare(restaurant) {
  const url = app.base + '/api/restaurants/' + restaurant.id + '/menu'
  const res = await fetch(url, { headers: { Authorization: 'Bearer ' + auth.get(restaurant.city) } })
  assert.equal(res.status, 200)
  const menu = await res.json()
  for (const [key, value] of Object.entries(restaurant)) {
    if (key !== 'description') assert.deepEqual(menu[key], value, restaurant.id + ' ' + key)
  }
  assert.ok(!('description' in menu))
  assert.equal(menu.items.length, 25)
  for (const dish of dishes.filter((d) => d.restaurant_id === restaurant.id)) {
    const remote = menu.items.find((item) => item.id === dish.id)
    assert.ok(remote, dish.id)
    for (const [key, value] of Object.entries(dish)) {
      assert.deepEqual(remote[key], value, dish.id + ' ' + key)
    }
  }
}

try {
  for (const city of new Set(kitchens.map((r) => r.city))) {
    auth.set(city, await token(app.base, { city, diet: 'nonveg', budget: 100000 }))
  }
  for (let i = 0; i < kitchens.length; i += 5) {
    await Promise.all(kitchens.slice(i, i + 5).map(compare))
  }
  console.log('Verified', kitchens.length, 'restaurants and', dishes.length, 'dishes against source JSON')
} finally {
  app.close()
}

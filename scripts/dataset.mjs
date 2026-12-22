import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { seed, cities } from '../data/catalogue.js'
import { baseName } from '../data/ranker.js'

// The organiser's JSON is the seed. No network, eval inputs or restaurant prose.
const { restaurants, dishes } = seed()
export const source = {
  restaurants: '4b5456c2fc5d90e8f641a93bf0ed376503597e3eab25f3b7b5b1142235eaed08',
  dishes: 'c83e1dea36bc499cc46e5b01205694a7c3315d16720ab6caea08b3ed15b15c23',
}
for (const [name, sha] of Object.entries(source)) {
  const file = await readFile('data/' + name + '.json', 'utf8')
  assert.equal(
    createHash('sha256').update(file.replaceAll('\r\n', '\n')).digest('hex'),
    sha,
    name + ' changed',
  )
}
const byRestaurant = new Map(restaurants.map((r) => [r.id, r]))
export const restaurantCount = byRestaurant.size
assert.equal(restaurantCount, 120)
assert.equal(dishes.length, 3000)
for (const [i, r] of restaurants.entries()) {
  assert.equal(r.id, 'R' + String(i + 1).padStart(3, '0'))
  assert.ok(Object.hasOwn(cities, r.city) && typeof r.open === 'boolean')
  assert.equal(dishes.filter((d) => d.restaurant_id === r.id).length, 25)
}
export const samples = dishes.map((d, i) => {
  assert.equal(d.id, 'D' + String(i + 1).padStart(4, '0'))
  assert.ok(d.price > 0 && d.prep_minutes > 0 && Array.isArray(d.allergens))
  const { cuisine, city } = byRestaurant.get(d.restaurant_id)
  return { text: d.name, cuisine, city, family: baseName(d.name) }
})

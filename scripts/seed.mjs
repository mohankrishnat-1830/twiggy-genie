import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { seed, catalogueVersion, cities } from '../data/catalogue.js'
import { features, predict, baseName } from '../data/ranker.js'

// The organiser's JSON is the seed. No network, eval inputs or restaurant prose.
const { restaurants, dishes } = seed()
const source = {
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
assert.equal(byRestaurant.size, 120)
assert.equal(dishes.length, 3000)
for (const [i, r] of restaurants.entries()) {
  assert.equal(r.id, 'R' + String(i + 1).padStart(3, '0'))
  assert.ok(Object.hasOwn(cities, r.city) && typeof r.open === 'boolean')
  assert.equal(dishes.filter((d) => d.restaurant_id === r.id).length, 25)
}
const samples = dishes.map((d, i) => {
  assert.equal(d.id, 'D' + String(i + 1).padStart(4, '0'))
  assert.ok(d.price > 0 && d.prep_minutes > 0 && Array.isArray(d.allergens))
  const { cuisine, city } = byRestaurant.get(d.restaurant_id)
  return { text: d.name, tokens: features(d.name), cuisine, city, family: baseName(d.name) }
})
console.log(catalogueVersion, restaurants.length, 'restaurants,', samples.length, 'dishes verified')
function fit(rows) {
  const labels = [...new Set(rows.map((s) => s.cuisine))].sort()
  const classes = labels.map((name) => ({ name, rows: 0, total: 0 }))
  const counts = {}
  for (const { tokens, cuisine } of rows) {
    const i = labels.indexOf(cuisine)
    classes[i].rows++
    classes[i].total += tokens.length
    for (const t of tokens) {
      counts[t] ??= labels.map(() => 0)
      counts[t][i]++
    }
  }
  return { rows: rows.length, classes, vocabularySize: Object.keys(counts).length, counts }
}
function validate(group) {
  let correct = 0,
    tested = 0
  const folds = [...new Set(samples.map((s) => s[group]))]
  for (const key of folds) {
    const classifier = fit(samples.filter((s) => s[group] !== key))
    for (const s of samples.filter((s) => s[group] === key)) {
      tested++
      if (predict(classifier, s.text) === s.cuisine) correct++
    }
  }
  return { folds: folds.length, correct, tested, accuracy: Number((correct / tested).toFixed(5)) }
}
if (process.argv.includes('--train')) {
  const validation = { heldOutCity: validate('city'), heldOutDishFamily: validate('family') }
  const model = { dataset: catalogueVersion, source, validation, ...fit(samples) }
  await writeFile('data/model.json', JSON.stringify(model, null, 2) + '\n')
  console.log(
    'Cuisine ranker fitted on',
    model.rows,
    'rows with',
    model.classes.length,
    'classes',
    validation,
  )
}

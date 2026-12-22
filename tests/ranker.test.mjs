import test from 'node:test'
import assert from 'node:assert/strict'
import { baseName, features, predict } from '../data/ranker.js'
import model from '../data/model.json' with { type: 'json' }
import { samples, source } from '../scripts/dataset.mjs'
import { documents, fitCentroid, groupFamilies } from '../scripts/fit.mjs'
import { candidates, classify, fitAll } from '../scripts/classifiers.mjs'
import { folds, scoreFixed } from '../scripts/validation.mjs'
import comparison from '../eval/ranker.json' with { type: 'json' }
import { start, token, ask } from './harness.mjs'

test('official rows alone reproduce the saved sparse model, independent of ordering', () => {
  assert.deepEqual(model.source, source)
  assert.deepEqual(comparison.source, source)
  assert.equal(samples.length, 3000)
  assert.equal(model.families, 46)
  const refit = fitCentroid(groupFamilies([...samples].reverse()))
  for (const key of Object.keys(refit)) assert.deepEqual(refit[key], model[key])
  assert.equal(model.classes.reduce((n, c) => n + c.rows, 0), 3000)
  for (const { text, cuisine } of samples) assert.equal(predict(model, text), cuisine)
})

test('size variants stay together, and unseen or bigram-only queries abstain', () => {
  for (const suffix of ['Regular', 'Special', 'Combo', 'Large']) {
    assert.equal(baseName(' Masala Dosa (' + suffix + ') '), 'masala dosa')
  }
  assert.equal(baseName('Veg Thali (Coastal) (Regular)'), 'veg thali (coastal)')
  assert.ok(model.weights['2:^p'])
  for (const text of ['', '???', 'p', 'zzzzzzz']) assert.equal(predict(model, text), null)
  assert.equal(predict(model, 'paneer paneer'), predict(model, 'paneer'))
})

test('every row is held out once, with no overlap in the grouping key', () => {
  for (const [key, count] of [['family', 46], ['city', 6]]) {
    const seen = new Set()
    let n = 0
    for (const { train, test: held, value } of folds(samples, key)) {
      assert.ok(train.every((d) => d[key] !== value))
      assert.equal(train.length + held.length, samples.length)
      for (const row of held) {
        assert.equal(row[key], value)
        assert.ok(!seen.has(row))
        seen.add(row)
      }
      n++
    }
    assert.equal(n, count)
    assert.equal(seen.size, samples.length)
  }
})

test('vocabulary and IDF use only families in the current training partition', () => {
  for (const { train, test: held } of folds(samples, 'family')) {
    const groups = groupFamilies(train)
    const { idf } = documents(groups, true)
    const freq = new Map()
    for (const { family } of groups) {
      for (const t of new Set(features(family, true))) freq.set(t, (freq.get(t) || 0) + 1)
    }
    assert.equal(groups.length, 45)
    assert.equal(Object.keys(idf).length, freq.size)
    for (const t of features(held[0].text, true)) {
      if (freq.has(t)) assert.equal(idf[t], 1 + Math.log(46 / (1 + freq.get(t))))
      else assert.ok(!Object.hasOwn(idf, t))
    }
  }
})

test('independent raw-row scoring agrees with grouped comparison and saved validation', () => {
  assert.equal(comparison.winner, 'centroid-234')
  assert.equal(comparison.family.scores.original.correct, 1288)
  for (const [key, label] of [['family', 'heldOutDishFamily'], ['city', 'heldOutCity']]) {
    const measured = scoreFixed(samples, key)
    assert.deepEqual(measured, model.validation[label])
    const result = comparison[key]
    assert.equal(measured.correct, result.scores[comparison.winner].correct)
    assert.equal(result.nested.tested, measured.tested)
    assert.equal(Object.values(result.selections).reduce((a, b) => a + b), measured.folds)
  }
})

test('all comparison models recognize the training names and abstain without evidence', () => {
  const groups = groupFamilies(samples)
  const models = fitAll(groups)
  for (const key of candidates) {
    assert.equal(classify(key, models[key], '???'), null, key)
    for (const { family, cuisine } of groups) {
      assert.equal(classify(key, models[key], family), cuisine, key)
    }
  }
})

test('cuisine hints respect explicit ordering preferences, diet, budget and confirmation', async () => {
  const app = await start('')
  try {
    for (const [preference, sort] of [['cheapest', 'price'], ['fastest', 'eta']]) {
      const key = await token(app.base, { city: 'Mumbai', diet: 'nonveg', budget: 800 })
      const res = await fetch(app.base + '/api/restaurants?query=chicken&dish_only=true&sort=' + sort, {
        headers: { Authorization: 'Bearer ' + key },
      })
      assert.equal(res.status, 200)
      const first = (await res.json()).restaurants[0].items[0]
      const turn = await ask(app.base, key, 'Order ' + preference + ' chicken')
      assert.equal(turn.preview.items[0].id, first.id)
      assert.ok(!turn.order && !turn.calls.includes('place_order'))
    }
    for (const profile of [{ diet: 'veg' }, { diet: 'nonveg', budget: 1 }]) {
      const key = await token(app.base, { city: 'Mumbai', ...profile })
      const turn = await ask(app.base, key, 'Order chicken')
      assert.equal(turn.cart.items.length, 0)
      assert.ok(!turn.preview && !turn.order)
    }
  } finally {
    app.close()
  }
})

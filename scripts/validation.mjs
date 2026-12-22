import assert from 'node:assert/strict'
import { candidates, classify, fitAll } from './classifiers.mjs'
import { groupFamilies, fitCentroid } from './fit.mjs'
import { predict } from '../data/ranker.js'

export function* folds(rows, key) {
  for (const value of new Set(rows.map((row) => row[key]))) {
    const train = rows.filter((row) => row[key] !== value)
    const test = rows.filter((row) => row[key] === value)
    yield { train, test, value }
  }
}

const metric = () => ({ correct: 0, tested: 0, hits: 0, groups: 0, abstained: 0 })
function record(stats, predicted, group) {
  stats.tested += group.count
  stats.groups++
  if (predicted === null) stats.abstained += group.count
  if (predicted === group.cuisine) {
    stats.correct += group.count
    stats.hits++
  }
}

function findBest(scores) {
  return candidates.reduce((best, name) => scores[name].correct > scores[best].correct ? name : best)
}

const emptyScores = () => Object.fromEntries(candidates.map((name) => [name, metric()]))

// No city, evaluation prompt, outer test family or saved model enters selection.
export function select(groups) {
  const scores = emptyScores()
  for (const { train, test: [held] } of folds(groups, 'family')) {
    const models = fitAll(train)
    for (const name of candidates) {
      record(scores[name], classify(name, models[name], held.family), held)
    }
  }
  return findBest(scores)
}

// Recheck a fixed recipe using exactly the scorer bundled in the application.
// Use the raw held-out names (including any size suffix) for this independent check.
export function scoreFixed(rows, key) {
  let correct = 0, tested = 0, n = 0
  for (const { train, test } of folds(rows, key)) {
    const model = fitCentroid(groupFamilies(train))
    for (const row of test) {
      tested++
      if (predict(model, row.text) === row.cuisine) correct++
    }
    n++
  }
  assert.equal(tested, rows.length)
  return { folds: n, correct, tested, accuracy: Number((correct / tested).toFixed(5)) }
}

function validate(rows, key) {
  const scores = emptyScores()
  const nested = metric()
  const selections = {}
  const paired = { gained: 0, lost: 0, bothRight: 0, bothWrong: 0 }
  let n = 0
  for (const { train, test } of folds(rows, key)) {
    const grouped = groupFamilies(train)
    const choice = select(grouped)
    selections[choice] = (selections[choice] || 0) + 1
    const models = fitAll(grouped)
    const groups = groupFamilies(test)
    for (const held of groups) {
      const right = {}
      for (const name of candidates) {
        const predicted = classify(name, models[name], held.family)
        right[name] = predicted === held.cuisine
        record(scores[name], predicted, held)
        if (name === choice) record(nested, predicted, held)
      }
      if (right.original) paired[right['centroid-234'] ? 'bothRight' : 'lost']++
      else paired[right['centroid-234'] ? 'gained' : 'bothWrong']++
    }
    n++
  }
  for (const result of [...Object.values(scores), nested]) {
    assert.equal(result.tested, rows.length)
    result.accuracy = Number((result.correct / result.tested).toFixed(5))
  }
  return { folds: n, scores, nested, selections, paired }
}

export function compare(rows) {
  const family = validate(rows, 'family')
  const city = validate(rows, 'city')
  // The same selection rule applied to the full development data. Report the
  // nested result separately from this winning fixed recipe's comparison score.
  return { winner: findBest(family.scores), family, city }
}

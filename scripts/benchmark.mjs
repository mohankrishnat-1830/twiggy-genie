import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { samples } from './dataset.mjs'
import { groupFamilies } from './fit.mjs'
import { folds } from './validation.mjs'
import { candidates, classify, fitAll } from './classifiers.mjs'
import model from '../data/model.json' with { type: 'json' }

const groups = groupFamilies(samples)
const models = fitAll(groups)
assert.deepEqual(models['centroid-234'].weights, model.weights, 'Run npm run train before timing')
models['centroid-234'] = model
const warmup = 2
const passes = 6
function measure(cases) {
  const timings = Object.fromEntries(candidates.map((name) => [name, []]))
  // Time each name separately, including tokenization. Reverse the order between
  // passes to avoid always giving one classifier the first or last measurement.
  for (let pass = -warmup; pass < passes; pass++) {
    for (const name of pass % 2 ? [...candidates].reverse() : candidates) {
      const elapsed = timings[name]
      for (const { text, fitted } of cases) {
        const current = fitted[name]
        const start = performance.now()
        const label = classify(name, current, text)
        const micros = (performance.now() - start) * 1000
        if (label === null) throw Error('Unexpected abstention on an official v1 query in ' + name)
        if (pass >= 0) elapsed.push(micros)
      }
    }
  }

  const round = (n) => Number(n.toFixed(2))
  const results = {}
  for (const [name, values] of Object.entries(timings)) {
    values.sort((a, b) => a - b)
    const quantile = (p) => round(values[Math.ceil(p * values.length) - 1])
    results[name] = {
      n: values.length,
      mean_us: round(values.reduce((a, b) => a + b, 0) / values.length),
      p50_us: quantile(0.5),
      p95_us: quantile(0.95),
    }
  }
  console.table(results)
}

console.log('Per-call inference in microseconds', process.version, process.platform, process.arch)
console.log('Full catalogue model')
measure(samples.map(({ text }) => ({ text, fitted: models })))
// Use the very same raw queries, now scored by models which never saw that family.
const heldOut = new Map()
for (const { train, value } of folds(groups, 'family')) heldOut.set(value, fitAll(train))
console.log('Family held out')
measure(samples.map(({ text, family }) => ({ text, fitted: heldOut.get(family) })))

import assert from 'node:assert/strict'
import { features } from '../data/ranker.js'

// Call only after splitting. V1 variants have identical normalized inputs and
// labels. Each name gets one vote, while count preserves the true row support.
export function groupFamilies(rows) {
  const groups = Map.groupBy(rows, (row) => row.family)
  return [...groups.keys()].sort().map((family) => {
    const members = groups.get(family)
    const cuisine = members[0].cuisine
    assert.ok(members.every((d) => d.cuisine === cuisine), 'Inconsistent cuisine in ' + family)
    return { family, cuisine, count: members.length }
  })
}

// Construct the vocabulary, document frequencies and unit vectors from scratch
// for this training set. Binary TF prevents repeated fragments dominating a name.
export function documents(train, wide) {
  const names = [...new Set(train.map((d) => d.cuisine))].sort()
  const docs = train.map((d) => ({
    tokens: features(d.family, wide),
    count: d.count,
    label: names.indexOf(d.cuisine),
  }))
  const terms = docs.map((d) => [...new Set(d.tokens)])
  const idf = {}
  for (const doc of terms) for (const t of doc) idf[t] = (idf[t] || 0) + 1
  for (const t in idf) idf[t] = 1 + Math.log((1 + docs.length) / (1 + idf[t]))
  const index = {}
  for (const [i, doc] of terms.entries()) {
    const norm = Math.sqrt(doc.reduce((s, t) => s + idf[t] ** 2, 0))
    for (const t of doc) {
      index[t] ??= []
      index[t].push([i, idf[t] / norm])
    }
  }
  return { names, docs, idf, index }
}

export function fitCentroid(train, wide = true, vectors = documents(train, wide)) {
  const { names, docs, index, idf } = vectors
  const classes = names.map((name) => ({ name, rows: 0, families: 0 }))
  let rows = 0
  for (const { count, label } of docs) {
    rows += count
    classes[label].rows += count
    classes[label].families++
  }

  // Normalizing the sum of unit vectors gives the same direction as the mean.
  const norm2 = new Float64Array(classes.length)
  const weights = {}
  for (const t in index) {
    const sums = new Float64Array(classes.length)
    for (const [i, value] of index[t]) sums[docs[i].label] += value
    const row = []
    for (const [c, sum] of sums.entries()) {
      if (sum === 0) continue
      norm2[c] += sum * sum
      row.push(c, sum)
    }
    weights[t] = row
  }
  // Store [class index, weight, ...] only for nonzero terms. Fold query IDF
  // into these values once so the Worker needs only additions at serving time.
  for (const [t, row] of Object.entries(weights)) {
    for (let i = 0; i < row.length; i += 2) row[i + 1] *= idf[t] / Math.sqrt(norm2[row[i]])
  }
  return {
    algorithm: 'tfidf-nearest-centroid',
    wide,
    rows,
    classes,
    families: train.length,
    vocabularySize: Object.keys(weights).length,
    weights,
  }
}

import { features, predict, evidence } from '../data/ranker.js'
import { documents, fitCentroid } from './fit.mjs'

// Fixed before comparing folds. Ties favour the incumbent, then the order below.
export const candidates = [
  'original',
  'balanced-3',
  'balanced-234',
  'centroid-3',
  'centroid-234',
  'nearest-3',
  'nearest-234',
  'ridge-3',
  'ridge-234',
]

const zeros = (n) => new Float64Array(n)
const argmax = (scores) => scores.indexOf(Math.max(...scores))

// Each family is homogeneous in v1. Retain multiplicities to reproduce the old fit.
function bayes(docs, names, original, wide) {
  const classes = names.map((name) => ({ name, rows: 0, total: 0 }))
  const counts = {}
  let rows = 0
  for (const { tokens, count, label } of docs) {
    const n = original ? count : 1
    rows += n
    classes[label].rows += n
    classes[label].total += n * tokens.length
    for (const t of tokens) {
      counts[t] ??= Array(names.length).fill(0)
      counts[t][label] += n
    }
  }
  return { rows, classes, vocabularySize: Object.keys(counts).length, counts, wide }
}

// Multinomial naive Bayes with Laplace smoothing. Abstain on unseen vocabulary.
function originalPredict(model, text) {
  const tokens = features(text).filter((f) => Object.hasOwn(model.counts, f))
  if (!tokens.length) return null
  let best = -Infinity,
    label = null
  for (const [i, c] of model.classes.entries()) {
    let score = Math.log(c.rows / model.rows)
    for (const f of tokens) score += Math.log((model.counts[f][i] + 1) / (c.total + model.vocabularySize))
    if (score > best) {
      best = score
      label = c.name
    }
  }
  return label
}

function balancedPredict(model, text) {
  const tokens = features(text, model.wide).filter((t) => Object.hasOwn(model.counts, t))
  if (!tokens.some(evidence)) return null
  const scores = model.classes.map((c, i) => {
    let score = 0
    for (const t of tokens) score += Math.log((model.counts[t][i] + 1) / (c.total + model.vocabularySize))
    return score
  })
  return model.classes[argmax(scores)].name
}

function gramMatrix(index, size) {
  const gram = Array.from({ length: size }, () => zeros(size))
  for (const t in index) {
    for (const [i, x] of index[t]) for (const [j, y] of index[t]) gram[i][j] += x * y
  }
  return gram
}

// Solve (X Xᵀ + I) W = Y with a Cholesky factorization. Lambda is fixed at one.
function ridge(gram, labels, size) {
  const lower = labels.map(() => zeros(labels.length))
  const w = labels.map(() => zeros(size))
  for (let i = 0; i < labels.length; i++) {
    for (let j = 0; j <= i; j++) {
      let value = gram[i][j] + Number(i === j)
      for (let k = 0; k < j; k++) value -= lower[i][k] * lower[j][k]
      lower[i][j] = i === j ? Math.sqrt(value) : value / lower[j][j]
    }
    for (let c = 0; c < size; c++) {
      let value = Number(labels[i] === c)
      for (let j = 0; j < i; j++) value -= lower[i][j] * w[j][c]
      w[i][c] = value / lower[i][i]
    }
  }
  for (let i = labels.length - 1; i >= 0; i--) {
    for (let c = 0; c < size; c++) {
      for (let j = i + 1; j < labels.length; j++) w[i][c] -= lower[j][i] * w[j][c]
      w[i][c] /= lower[i][i]
    }
  }
  return w
}

function vectorPredict(model, text) {
  const { index, idf, labels, names, weights } = model
  const q = [...new Set(features(text, model.wide))].filter((t) => index[t])
  if (!q.some(evidence)) return null
  const scores = zeros(labels.length)
  for (const t of q) for (const [i, value] of index[t]) scores[i] += value * idf[t]
  // The query norm is constant across all scores for a given query.
  if (!weights) return names[labels[argmax(scores)]]
  const result = zeros(names.length)
  for (const [i, w] of weights.entries()) {
    for (let c = 0; c < result.length; c++) result[c] += scores[i] * w[c]
  }
  return names[argmax(result)]
}

export function fitAll(train) {
  const models = {}
  for (const wide of [false, true]) {
    const suffix = wide ? '234' : '3'
    const vectors = documents(train, wide)
    const { names, docs, index, idf } = vectors
    if (!wide) models.original = bayes(docs, names, true, false)
    models['balanced-' + suffix] = bayes(docs, names, false, wide)
    const labels = docs.map((d) => d.label)
    const gram = gramMatrix(index, docs.length)
    const shared = { names, wide, labels, index, idf }
    models['nearest-' + suffix] = shared
    models['centroid-' + suffix] = fitCentroid(train, wide, vectors)
    models['ridge-' + suffix] = { ...shared, weights: ridge(gram, labels, names.length) }
  }
  return models
}

export function classify(name, model, text) {
  if (name === 'original') return originalPredict(model, text)
  if (name.startsWith('balanced-')) return balancedPredict(model, text)
  if (name.startsWith('centroid-')) return predict(model, text)
  return vectorPredict(model, text)
}

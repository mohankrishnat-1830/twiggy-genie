// Shared by offline training and inference. Size labels carry no cuisine information.
export function baseName(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s*\((?:regular|special|large|combo)\)$/i, '')
    .trim()
}

const words = (text) => baseName(text).match(/[a-z]+/g) || []

function wordFeatures(word, wide) {
  const padded = '^' + word + '$'
  const tokens = ['word:' + word]
  for (let i = 0; i < word.length; i++) tokens.push('tri:' + padded.slice(i, i + 3))
  if (wide) {
    for (const n of [2, 4]) {
      for (let i = 0; i + n <= padded.length; i++) tokens.push(n + ':' + padded.slice(i, i + n))
    }
  }
  return tokens
}

export function features(text, wide = false) {
  return words(text).flatMap((word) => wordFeatures(word, wide))
}

// Cache only the spelling fragments of words in this model's training vocabulary.
// New input cannot grow the cache beyond that vocabulary or prime another fold.
const lexicons = new WeakMap()
function queryTerms(model, text) {
  if (!lexicons.has(model)) lexicons.set(model, new Map())
  const lexicon = lexicons.get(model)
  const terms = new Set()
  for (const word of words(text)) {
    let parts = lexicon.get(word)
    if (!parts) {
      parts = wordFeatures(word, model.wide)
      if (Object.hasOwn(model.weights, 'word:' + word)) lexicon.set(word, parts)
    }
    for (const term of parts) terms.add(term)
  }
  return terms
}

// Short fragments may help a match, but by themselves are weaker evidence
// than the old model required. Keep its abstention rule.
export const evidence = (term) => term.startsWith('word:') || term.startsWith('tri:')

// IDF and class normalization are already in the sparse weights. The query
// norm is common to every class, so it cannot change the winning cuisine.
export function predict(model, text) {
  const scores = new Float64Array(model.classes.length)
  let matched = false
  for (const t of queryTerms(model, text)) {
    const row = model.weights[t]
    if (!row) continue
    if (evidence(t)) matched = true
    for (let i = 0; i < row.length; i += 2) scores[row[i]] += row[i + 1]
  }
  if (!matched) return null
  let best = 0
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i
  return model.classes[best].name
}

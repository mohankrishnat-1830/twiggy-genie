// Shared by offline training and inference. Size labels carry no cuisine information.
export function baseName(text) {
  return text
    .toLowerCase()
    .replace(/\s*\((?:regular|special|large|combo)\)$/i, '')
    .trim()
}

export function features(text) {
  return (baseName(text).match(/[a-z]+/g) || []).flatMap((word) => {
    const padded = '^' + word + '$'
    const tokens = ['word:' + word]
    for (let i = 0; i < word.length; i++) tokens.push('tri:' + padded.slice(i, i + 3))
    return tokens
  })
}

// Multinomial naive Bayes with Laplace smoothing. Abstain on unseen vocabulary.
export function predict(model, text) {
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

import { writeFile } from 'node:fs/promises'
import { catalogueVersion } from '../data/catalogue.js'
import { samples, source } from './dataset.mjs'
import { compare } from './validation.mjs'

const result = compare(samples)
const report = { dataset: catalogueVersion, source, ...result }
await writeFile('eval/ranker.json', JSON.stringify(report, null, 2) + '\n')
console.log('Fixed candidates, leave-one-family-out')
console.table(result.family.scores)
console.log('Selected on all development families', result.winner)
for (const key of ['family', 'city']) {
  const { nested, selections, paired } = result[key]
  console.log(key, { nested, selections, centroidVsOriginal: paired })
}

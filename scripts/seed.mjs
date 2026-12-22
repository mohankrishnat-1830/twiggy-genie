import { writeFile } from 'node:fs/promises'
import { catalogueVersion } from '../data/catalogue.js'
import { samples, source, restaurantCount } from './dataset.mjs'
import { groupFamilies, fitCentroid } from './fit.mjs'
import { scoreFixed } from './validation.mjs'

console.log(catalogueVersion, restaurantCount, 'restaurants,', samples.length, 'dishes verified')
if (process.argv.includes('--train')) {
  const validation = {
    heldOutCity: scoreFixed(samples, 'city'),
    heldOutDishFamily: scoreFixed(samples, 'family'),
  }
  // Fit on all rows only after validation. Neither the saved model nor any
  // evaluation report is a training input.
  const model = { dataset: catalogueVersion, source, validation, ...fitCentroid(groupFamilies(samples)) }
  await writeFile('data/model.json', JSON.stringify(model, null, 2) + '\n')
  console.log(model.algorithm, model.rows, 'rows,', model.families, 'families', validation)
}
